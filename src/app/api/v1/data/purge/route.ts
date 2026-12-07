import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { purgeExpiredAttachmentsForOrg } from "@/infrastructure/workers/outbox-worker";
import { handleApiError } from "../../_helpers";

const purgeSchema = z.object({
  dryRun: z.boolean().default(true),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireStaffPermission("data:purge");
    const body = purgeSchema.parse(await req.json());
    const result = await purgeExpiredAttachmentsForOrg({
      organizationId: session.organizationId,
      dryRun: body.dryRun,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
