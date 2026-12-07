import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { verifyPortalToken } from "@/infrastructure/auth/portal-auth";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { uploadClaimAttachment } from "@/domain/attachments/service";
import { handleApiError } from "../../../../_helpers";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const tokenRow = await verifyPortalToken(token, "CLAIM_TRACKING");
    if (!tokenRow || !tokenRow.claimId) {
      return NextResponse.json({ error: "Lien de suivi invalide ou expiré." }, { status: 401 });
    }

    const db = await ensureDbReady();
    const [claim] = await db
      .select()
      .from(schema.claims)
      .where(
        and(
          eq(schema.claims.id, tokenRow.claimId),
          eq(schema.claims.organizationId, tokenRow.organizationId)
        )
      )
      .limit(1);

    if (!claim) {
      return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Aucun fichier transmis." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const attachment = await uploadClaimAttachment({
      organizationId: tokenRow.organizationId,
      claimId: claim.id,
      originalFilename: file.name,
      declaredMimeType: file.type,
      buffer,
      uploadedByType: "CLIENT",
      actorName: claim.customerNameSnapshot,
    });

    return NextResponse.json({ attachment }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
