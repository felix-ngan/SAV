import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { recordClaimCost } from "@/domain/claims/service";
import { handleApiError } from "../../../_helpers";

const costSchema = z.object({
  costType: z.enum(["SHIPPING", "PARTS", "LABOR_ESTIMATED", "REPLACEMENT", "REFUNDED"]),
  kind: z.enum(["DECLARED", "CALCULATED"]).default("DECLARED"),
  amount: z.number().min(0),
  currency: z.string().length(3).default("EUR"),
  note: z.string().max(500).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireStaffPermission("cost:record");
    const { id } = await context.params;
    const body = costSchema.parse(await req.json());

    const cost = await recordClaimCost({
      organizationId: session.organizationId,
      claimId: id,
      costType: body.costType,
      kind: body.kind,
      amount: body.amount,
      currency: body.currency,
      note: body.note,
      actorUserId: session.userId,
      actorName: session.fullName,
      actorRole: session.role,
    });

    return NextResponse.json({ cost }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
