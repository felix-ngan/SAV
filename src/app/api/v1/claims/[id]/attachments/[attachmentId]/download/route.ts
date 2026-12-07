import { NextRequest, NextResponse } from "next/server";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { verifyPortalToken } from "@/infrastructure/auth/portal-auth";
import { getAuthorizedAttachmentContent } from "@/domain/attachments/service";
import { handleApiError } from "../../../../../_helpers";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string; attachmentId: string }> }
) {
  try {
    const { id, attachmentId } = await context.params;
    const portalToken = new URL(req.url).searchParams.get("portalToken");

    let organizationId: string;
    if (portalToken) {
      const tokenRow = await verifyPortalToken(portalToken, "CLAIM_TRACKING");
      if (!tokenRow || tokenRow.claimId !== id) {
        return NextResponse.json({ error: "Accès non autorisé." }, { status: 403 });
      }
      organizationId = tokenRow.organizationId;
    } else {
      const session = await requireStaffPermission("attachment:download");
      organizationId = session.organizationId;
    }

    const { attachment, content } = await getAuthorizedAttachmentContent({
      organizationId,
      claimId: id,
      attachmentId,
    });

    if (!content) {
      return NextResponse.json(
        { error: "Contenu de démonstration non présent sur disque (métadonnées vérifiées)." },
        { status: 404 }
      );
    }

    return new NextResponse(new Uint8Array(content), {
      status: 200,
      headers: {
        "Content-Type": attachment.detectedMimeType ?? "application/octet-stream",
        "Content-Disposition": `attachment; filename="${attachment.originalFilename}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
