import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { recordDecision } from "@/domain/claims/service";
import { handleApiError } from "../../../_helpers";

const decisionSchema = z.object({
  expectedVersion: z.number().int().min(1),
  decisionType: z.enum([
    "REPAIR",
    "REPLACEMENT",
    "REFUND",
    "GOODWILL",
    "PAID_REPAIR_QUOTE",
    "REJECT",
  ]),
  outcome: z.enum(["APPROVED", "REJECTED"]),
  amount: z.number().min(0).nullable().optional(),
  currency: z.string().length(3).default("EUR"),
  justification: z.string().min(5).max(3000),
  elementsExamined: z.string().min(3).max(2000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireStaffPermission("decision:create");
    const { id } = await context.params;
    const body = decisionSchema.parse(await req.json());

    const result = await recordDecision({
      organizationId: session.organizationId,
      claimId: id,
      expectedVersion: body.expectedVersion,
      decisionType: body.decisionType,
      outcome: body.outcome,
      amount: body.amount ?? null,
      currency: body.currency.toUpperCase(),
      justification: body.justification,
      elementsExamined: body.elementsExamined,
      actorUserId: session.userId,
      actorName: session.fullName,
      actorRole: session.role,
      decisionCeiling: session.decisionCeiling,
      orgDualValidationThreshold: session.dualValidationThreshold,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
