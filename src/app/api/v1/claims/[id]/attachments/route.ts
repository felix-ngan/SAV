import { NextRequest, NextResponse } from "next/server";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { uploadClaimAttachment } from "@/domain/attachments/service";
import { handleApiError } from "../../../_helpers";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireStaffPermission("attachment:upload");
    const { id } = await context.params;
    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Fichier requis." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const attachment = await uploadClaimAttachment({
      organizationId: session.organizationId,
      claimId: id,
      originalFilename: file.name,
      declaredMimeType: file.type,
      buffer,
      uploadedByType: "AGENT",
      uploadedByUserId: session.userId,
      actorName: session.fullName,
    });

    return NextResponse.json({ attachment }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
