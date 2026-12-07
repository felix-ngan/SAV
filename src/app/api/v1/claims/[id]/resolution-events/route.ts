import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { recordResolutionAction, resolveClaim } from "@/domain/claims/service";
import { handleApiError } from "../../../_helpers";

const resolutionSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("RECORD_EVENT"),
    actionType: z.enum([
      "RETURN_AUTHORIZATION",
      "RECEIPT",
      "DIAGNOSTIC",
      "REPAIR_INTERVENTION",
      "REPLACEMENT_SHIPMENT",
      "REFUND_EXECUTION",
      "ADDRESS_CHANGE_VERIFICATION",
    ]),
    source: z.enum(["AGENT_DECLARED", "CONNECTOR_CONFIRMED"]).default("AGENT_DECLARED"),
    externalRef: z.string().max(120).optional().nullable(),
    proofSummary: z.string().min(3).max(2000),
    trackingNumber: z.string().max(120).optional().nullable(),
    amount: z.number().min(0).optional().nullable(),
    currency: z.string().length(3).optional().nullable(),
    replacementSerialNumber: z.string().max(120).optional().nullable(),
  }),
  z.object({
    mode: z.literal("RESOLVE"),
  }),
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = resolutionSchema.parse(await req.json());

    if (body.mode === "RESOLVE") {
      const session = await requireStaffPermission("execution:resolve");
      const claim = await resolveClaim({
        organizationId: session.organizationId,
        claimId: id,
        actorUserId: session.userId,
        actorName: session.fullName,
        actorRole: session.role,
      });
      return NextResponse.json({ claim });
    }

    const permission =
      body.actionType === "REFUND_EXECUTION"
        ? "execution:record_refund"
        : body.actionType === "ADDRESS_CHANGE_VERIFICATION"
          ? "execution:verify_address"
          : "execution:record_logistics";

    const session = await requireStaffPermission(permission);
    const result = await recordResolutionAction({
      organizationId: session.organizationId,
      claimId: id,
      actionType: body.actionType,
      source: body.source,
      externalRef: body.externalRef,
      proofSummary: body.proofSummary,
      trackingNumber: body.trackingNumber,
      amount: body.amount ?? null,
      currency: body.currency ?? null,
      replacementSerialNumber: body.replacementSerialNumber,
      actorUserId: session.userId,
      actorName: session.fullName,
      actorRole: session.role,
    });

    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
