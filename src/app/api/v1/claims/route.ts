import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { createClaim } from "@/domain/claims/service";
import { handleApiError } from "../_helpers";

export async function GET(req: NextRequest) {
  try {
    const session = await requireStaffPermission("claim:read");
    const db = await ensureDbReady();
    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get("status");
    const safetyOnly = searchParams.get("safety") === "1";

    const conditions = [eq(schema.claims.organizationId, session.organizationId)];
    if (statusFilter && statusFilter !== "ALL") {
      conditions.push(eq(schema.claims.status, statusFilter));
    }
    if (safetyOnly) {
      conditions.push(eq(schema.claims.safetyFlag, true));
    }

    const rows = await db
      .select()
      .from(schema.claims)
      .where(and(...conditions))
      .orderBy(desc(schema.claims.updatedAt));

    return NextResponse.json({ claims: rows });
  } catch (err) {
    return handleApiError(err);
  }
}

const createClaimSchema = z.object({
  orderId: z.string().uuid().optional().nullable(),
  orderLineId: z.string().uuid().optional().nullable(),
  quantityClaimed: z.number().int().min(1).default(1),
  customerEmail: z.string().email(),
  customerName: z.string().min(2).max(120),
  productNameFallback: z.string().max(150).optional(),
  skuFallback: z.string().max(60).optional(),
  manualOrderReference: z.string().max(80).optional(),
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
  problemDescription: z.string().min(5).max(3000),
  safetyFlag: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireStaffPermission("claim:create");
    const idempotencyKey = req.headers.get("idempotency-key") ?? undefined;
    const body = createClaimSchema.parse(await req.json());

    const result = await createClaim({
      organizationId: session.organizationId,
      idempotencyKey,
      orderId: body.orderId,
      orderLineId: body.orderLineId,
      quantityClaimed: body.quantityClaimed,
      customerEmail: body.customerEmail,
      customerName: body.customerName,
      productNameFallback: body.productNameFallback,
      skuFallback: body.skuFallback,
      manualOrderReference: body.manualOrderReference,
      claimCategory: body.claimCategory,
      defectMotif: body.defectMotif,
      problemDescription: body.problemDescription,
      safetyFlag: body.safetyFlag,
      actorType: "STAFF",
      actorUserId: session.userId,
      actorName: session.fullName,
      actorRole: session.role,
    });

    return NextResponse.json(
      {
        claim: result.claim,
        deduplicated: result.deduplicated,
        trackingToken: result.trackingToken,
      },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
