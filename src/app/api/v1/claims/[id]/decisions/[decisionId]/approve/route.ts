import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { approvePendingDecision } from "@/domain/claims/service";
import { handleApiError } from "../../../../../_helpers";

const approveSchema = z.object({
  expectedVersion: z.number().int().min(1),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; decisionId: string }> }
) {
  try {
    const session = await requireStaffPermission("decision:second_approve");
    const { id, decisionId } = await context.params;
    const body = approveSchema.parse(await req.json());

    const result = await approvePendingDecision({
      organizationId: session.organizationId,
      claimId: id,
      decisionId,
      expectedVersion: body.expectedVersion,
      approverUserId: session.userId,
      approverName: session.fullName,
      approverRole: session.role,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
