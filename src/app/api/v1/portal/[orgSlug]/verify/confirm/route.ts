import { NextRequest, NextResponse } from "next/server";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { confirmOrderVerificationOtp } from "@/infrastructure/auth/portal-auth";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { checkRateLimit } from "@/infrastructure/security/rate-limit";
import { handleApiError } from "../../../../_helpers";

const confirmOtpSchema = z.object({
  orderNumber: z.string().min(2),
  email: z.string().email(),
  code: z.string().length(6),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orgSlug: string }> }
) {
  try {
    const { orgSlug } = await context.params;
    const ip = req.headers.get("x-forwarded-for") ?? "local";
    const limit = checkRateLimit(`otp-confirm:${orgSlug}:${ip}`, 10, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Trop de tentatives de validation de code." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }
    const body = confirmOtpSchema.parse(await req.json());

    const confirmed = await confirmOrderVerificationOtp({
      orgSlug,
      orderNumber: body.orderNumber,
      email: body.email,
      code: body.code,
    });

    if (!confirmed) {
      return NextResponse.json(
        { error: "Code invalide ou expiré. Vérifiez votre email ou demandez un nouveau code." },
        { status: 401 }
      );
    }

    const db = await ensureDbReady();
    const [order] = await db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.id, confirmed.orderId),
          eq(schema.orders.organizationId, confirmed.organizationId)
        )
      )
      .limit(1);

    const [customer] = order
      ? await db
          .select()
          .from(schema.customers)
          .where(eq(schema.customers.id, order.customerId))
          .limit(1)
      : [];

    const lines = await db
      .select({
        line: schema.orderLines,
        product: schema.products,
      })
      .from(schema.orderLines)
      .innerJoin(schema.products, eq(schema.products.id, schema.orderLines.productId))
      .where(
        and(
          eq(schema.orderLines.orderId, confirmed.orderId),
          eq(schema.orderLines.organizationId, confirmed.organizationId)
        )
      );

    // Check remaining quantity & existing claims per line (Product Book p. 7)
    const enrichedLines = await Promise.all(
      lines.map(async ({ line, product }) => {
        const existingItems = await db
          .select({
            qty: schema.claimItems.quantityClaimed,
            claimId: schema.claims.id,
            claimNumber: schema.claims.claimNumber,
            claimStatus: schema.claims.status,
          })
          .from(schema.claimItems)
          .innerJoin(schema.claims, eq(schema.claims.id, schema.claimItems.claimId))
          .where(
            and(
              eq(schema.claimItems.organizationId, confirmed.organizationId),
              eq(schema.claimItems.orderLineId, line.id),
              ne(schema.claims.decisionStatus, "REJECTED")
            )
          );

        const claimedQty = existingItems.reduce((sum, i) => sum + i.qty, 0);
        return {
          orderLineId: line.id,
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          quantityOrdered: line.quantity,
          quantityAvailable: Math.max(0, line.quantity - claimedQty),
          unitPrice: line.unitPrice,
          currency: line.currency,
          existingClaims: existingItems.map((i) => ({
            claimId: i.claimId,
            claimNumber: i.claimNumber,
            status: i.claimStatus,
            quantityClaimed: i.qty,
          })),
        };
      })
    );

    return NextResponse.json({
      orderToken: confirmed.orderToken,
      order: order
        ? {
            id: order.id,
            orderNumber: order.orderNumber,
            purchasedAt: order.purchasedAt,
            deliveredAt: order.deliveredAt,
            countryOfSale: order.countryOfSale,
            currency: order.currency,
            totalAmount: order.totalAmount,
          }
        : null,
      customerName: customer?.fullName ?? body.email,
      lines: enrichedLines,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
