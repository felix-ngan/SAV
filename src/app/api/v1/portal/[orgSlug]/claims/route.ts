import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { verifyPortalToken } from "@/infrastructure/auth/portal-auth";
import { createClaim } from "@/domain/claims/service";
import { checkRateLimit } from "@/infrastructure/security/rate-limit";
import { handleApiError } from "../../../_helpers";

const portalClaimSchema = z.object({
  orderToken: z.string().optional(),
  manualOrderReview: z.boolean().optional(),
  manualOrderReference: z.string().max(80).optional(),
  orderLineId: z.string().uuid().optional(),
  quantityClaimed: z.number().int().min(1).default(1),
  customerName: z.string().min(2).max(120),
  customerEmail: z.string().email(),
  productNameFallback: z.string().max(150).optional(),
  claimCategory: z
    .enum([
      "LEGAL_WARRANTY",
      "COMMERCIAL_WARRANTY",
      "CONVENIENCE_RETURN",
      "GOODWILL",
      "PAID_REPAIR",
      "SAFETY_ESCALATION",
    ])
    .default("COMMERCIAL_WARRANTY"),
  defectMotif: z.string().min(3).max(150),
  problemDescription: z.string().min(10).max(3000),
  safetyFlag: z.boolean().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orgSlug: string }> }
) {
  try {
    const { orgSlug } = await context.params;
    const idempotencyKey = req.headers.get("idempotency-key") ?? undefined;
    const body = portalClaimSchema.parse(await req.json());

    const db = await ensureDbReady();
    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, orgSlug))
      .limit(1);

    if (!org) {
      return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 });
    }

    let verifiedOrderId: string | null = null;
    let effectiveCustomerEmail = body.customerEmail;

    if (!body.manualOrderReview) {
      if (!body.orderToken) {
        return NextResponse.json(
          { error: "Vérification de commande requise avant dépôt." },
          { status: 401 }
        );
      }
      if (!body.orderLineId) {
        return NextResponse.json(
          { error: "Sélection de la ligne d'article obligatoire pour une commande vérifiée." },
          { status: 400 }
        );
      }
      const tokenRow = await verifyPortalToken(body.orderToken, "ORDER_SUBMISSION");
      if (!tokenRow || tokenRow.organizationId !== org.id || !tokenRow.orderId) {
        return NextResponse.json(
          { error: "Jeton de vérification invalide ou expiré." },
          { status: 401 }
        );
      }
      verifiedOrderId = tokenRow.orderId;
      // Bind claim email strictly to the OTP-verified email
      effectiveCustomerEmail = tokenRow.email;
    } else {
      const ip = req.headers.get("x-forwarded-for") ?? "local";
      const limit = checkRateLimit(`portal-manual:${org.id}:${ip}`, 5, 10 * 60_000);
      if (!limit.allowed) {
        return NextResponse.json(
          { error: "Trop de demandes manuelles. Veuillez patienter avant de réessayer." },
          { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
        );
      }
    }

    const result = await createClaim({
      organizationId: org.id,
      idempotencyKey,
      orderId: verifiedOrderId,
      orderLineId: verifiedOrderId ? body.orderLineId! : null,
      quantityClaimed: body.quantityClaimed,
      customerEmail: effectiveCustomerEmail,
      customerName: body.customerName,
      productNameFallback: body.productNameFallback,
      manualOrderReference: body.manualOrderReview ? body.manualOrderReference : undefined,
      claimCategory: body.claimCategory,
      defectMotif: body.defectMotif,
      problemDescription: body.problemDescription,
      safetyFlag: body.safetyFlag,
      actorType: "CLIENT",
      actorName: body.customerName,
      actorRole: "CLIENT",
    });

    return NextResponse.json(
      {
        claim: result.claim,
        deduplicated: result.deduplicated,
        trackingToken: result.trackingToken,
        indicativeSlaHours: org.indicativeSlaHours,
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
