import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";

export function verifyShopifyHmac(
  rawBody: string,
  hmacHeader: string | null,
  secret: string
): boolean {
  if (!hmacHeader || !secret) return false;
  const computed = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(hmacHeader, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface ShopifyOrderPayload {
  id: string | number;
  name?: string;
  email?: string;
  currency?: string;
  total_price?: string;
  created_at?: string;
  cancelled_at?: string | null;
  customer?: {
    email?: string;
    first_name?: string;
    last_name?: string;
  };
  shipping_address?: {
    country_code?: string;
    address1?: string;
    city?: string;
    zip?: string;
  };
  line_items?: Array<{
    id?: string | number;
    sku?: string;
    title?: string;
    quantity?: number;
    price?: string;
  }>;
}

/**
 * SAV-09: Deduplicates external integration events by (organization_id, provider, external_event_id).
 * Replaying the same webhook event ID never processes or duplicates orders/operations.
 */
export async function processShopifyWebhookEvent(params: {
  organizationId: string;
  externalEventId: string;
  topic: string;
  payload: ShopifyOrderPayload;
}): Promise<{ deduplicated: boolean; orderId?: string; status: string }> {
  return withOrgTransaction(params.organizationId, async (tx) => {
    const [existingEvent] = await tx
      .select()
      .from(schema.integrationEvents)
      .where(
        and(
          eq(schema.integrationEvents.organizationId, params.organizationId),
          eq(schema.integrationEvents.provider, "SHOPIFY"),
          eq(schema.integrationEvents.externalEventId, params.externalEventId)
        )
      )
      .limit(1);

    if (existingEvent) {
      return { deduplicated: true, status: "DUPLICATE_IGNORED" };
    }

    await tx.insert(schema.integrationEvents).values({
      organizationId: params.organizationId,
      provider: "SHOPIFY",
      externalEventId: params.externalEventId,
      topic: params.topic,
      payloadJson: params.payload as unknown as Record<string, unknown>,
      status: "PROCESSED",
    });

    const externalOrderId = `shopify_${params.payload.id}`;
    const orderNumber = (params.payload.name ?? `SHP-${params.payload.id}`)
      .replace(/^#/, "")
      .toUpperCase();
    const email = (
      params.payload.customer?.email ??
      params.payload.email ??
      `unknown-${params.payload.id}@shopify.local`
    )
      .trim()
      .toLowerCase();
    const fullName =
      [params.payload.customer?.first_name, params.payload.customer?.last_name]
        .filter(Boolean)
        .join(" ") || email;

    let [customer] = await tx
      .select()
      .from(schema.customers)
      .where(
        and(
          eq(schema.customers.organizationId, params.organizationId),
          eq(schema.customers.email, email)
        )
      )
      .limit(1);

    if (!customer) {
      [customer] = await tx
        .insert(schema.customers)
        .values({
          organizationId: params.organizationId,
          email,
          fullName,
        })
        .returning();
    }

    const orderStatus =
      params.topic === "orders/cancelled" || params.payload.cancelled_at
        ? "CANCELLED"
        : "FULFILLED";

    let [order] = await tx
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.organizationId, params.organizationId),
          eq(schema.orders.externalOrderId, externalOrderId)
        )
      )
      .limit(1);

    if (!order) {
      [order] = await tx
        .insert(schema.orders)
        .values({
          organizationId: params.organizationId,
          customerId: customer.id,
          externalOrderId,
          orderNumber,
          countryOfSale: params.payload.shipping_address?.country_code ?? "FR",
          channel: "Shopify",
          currency: (params.payload.currency ?? "EUR").toUpperCase(),
          totalAmount: Number.parseFloat(params.payload.total_price ?? "0").toFixed(2),
          status: orderStatus,
          shippingAddressJson: params.payload.shipping_address ?? null,
          purchasedAt: params.payload.created_at ? new Date(params.payload.created_at) : new Date(),
          deliveredAt: params.topic === "fulfillments/create" ? new Date() : null,
        })
        .returning();

      for (const li of params.payload.line_items ?? []) {
        const sku = (li.sku || `SKU-${li.id ?? "UNKNOWN"}`).toUpperCase();
        let [product] = await tx
          .select()
          .from(schema.products)
          .where(
            and(
              eq(schema.products.organizationId, params.organizationId),
              eq(schema.products.sku, sku)
            )
          )
          .limit(1);

        if (!product) {
          [product] = await tx
            .insert(schema.products)
            .values({
              organizationId: params.organizationId,
              sku,
              name: li.title ?? sku,
            })
            .returning();
        }

        await tx.insert(schema.orderLines).values({
          organizationId: params.organizationId,
          orderId: order.id,
          productId: product.id,
          externalLineId: li.id ? String(li.id) : null,
          quantity: Math.max(1, li.quantity ?? 1),
          unitPrice: Number.parseFloat(li.price ?? "0").toFixed(2),
          currency: (params.payload.currency ?? "EUR").toUpperCase(),
        });
      }
    } else {
      await tx
        .update(schema.orders)
        .set({
          status: orderStatus,
          deliveredAt: params.topic === "fulfillments/create" ? new Date() : order.deliveredAt,
        })
        .where(eq(schema.orders.id, order.id));
    }

    await tx
      .insert(schema.integrationConnections)
      .values({
        organizationId: params.organizationId,
        provider: "SHOPIFY",
        status: "CONNECTED",
        lastSyncAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          schema.integrationConnections.organizationId,
          schema.integrationConnections.provider,
        ],
        set: { status: "CONNECTED", lastSyncAt: new Date(), lastError: null },
      });

    return { deduplicated: false, orderId: order.id, status: orderStatus };
  });
}
