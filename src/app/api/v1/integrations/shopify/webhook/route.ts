import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import {
  processShopifyWebhookEvent,
  verifyShopifyHmac,
  type ShopifyOrderPayload,
} from "@/domain/integrations/shopify";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { handleApiError } from "../../../_helpers";

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const hmacHeader = req.headers.get("x-shopify-hmac-sha256");
    const topic = req.headers.get("x-shopify-topic") ?? "orders/create";
    const externalEventId =
      req.headers.get("x-shopify-webhook-id") ?? req.headers.get("x-event-id");
    const orgSlug = new URL(req.url).searchParams.get("org");

    if (!externalEventId) {
      return NextResponse.json(
        { error: "En-tête X-Shopify-Webhook-Id requis pour la déduplication." },
        { status: 400 }
      );
    }

    let organizationId: string;
    const configuredSecret = process.env.SHOPIFY_WEBHOOK_SECRET;

    if (hmacHeader && configuredSecret) {
      if (!verifyShopifyHmac(rawBody, hmacHeader, configuredSecret)) {
        return NextResponse.json({ error: "Signature HMAC Shopify invalide." }, { status: 401 });
      }
      const db = await ensureDbReady();
      const [org] = orgSlug
        ? await db
            .select()
            .from(schema.organizations)
            .where(eq(schema.organizations.slug, orgSlug))
            .limit(1)
        : await db.select().from(schema.organizations).limit(1);
      if (!org) {
        return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 });
      }
      organizationId = org.id;
    } else {
      // Allow authenticated managers to simulate/replay a webhook in Settings
      const session = await requireStaffPermission("integration:manage");
      organizationId = session.organizationId;
    }

    const payload = JSON.parse(rawBody) as ShopifyOrderPayload;
    const result = await processShopifyWebhookEvent({
      organizationId,
      externalEventId,
      topic,
      payload,
    });

    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
