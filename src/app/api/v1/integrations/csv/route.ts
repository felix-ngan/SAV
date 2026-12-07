import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { commitOrdersCsv, previewOrdersCsv } from "@/domain/integrations/csv-import";
import { handleApiError } from "../../_helpers";

const csvSchema = z.object({
  mode: z.enum(["PREVIEW", "COMMIT"]),
  csvText: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const session = await requireStaffPermission("integration:manage");
    const body = csvSchema.parse(await req.json());

    if (body.mode === "PREVIEW") {
      const preview = previewOrdersCsv(body.csvText);
      return NextResponse.json({ preview });
    }

    const result = await commitOrdersCsv({
      organizationId: session.organizationId,
      csvText: body.csvText,
      actorUserId: session.userId,
      actorName: session.fullName,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
