import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { verifyPortalToken } from "@/infrastructure/auth/portal-auth";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { handleApiError } from "../../../_helpers";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const portalToken = new URL(req.url).searchParams.get("portalToken");
    const db = await ensureDbReady();

    if (portalToken) {
      const tokenRow = await verifyPortalToken(portalToken, "CLAIM_TRACKING");
      if (!tokenRow || tokenRow.claimId !== id) {
        return NextResponse.json({ error: "Accès non autorisé." }, { status: 403 });
      }
      const events = await db
        .select()
        .from(schema.auditEvents)
        .where(
          and(
            eq(schema.auditEvents.organizationId, tokenRow.organizationId),
            eq(schema.auditEvents.claimId, id),
            eq(schema.auditEvents.clientVisible, true)
          )
        )
        .orderBy(desc(schema.auditEvents.createdAt));

      return NextResponse.json({ timeline: events, audience: "CLIENT" });
    }

    const session = await requireStaffPermission("claim:read");
    const events = await db
      .select()
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.organizationId, session.organizationId),
          eq(schema.auditEvents.claimId, id)
        )
      )
      .orderBy(desc(schema.auditEvents.createdAt));

    return NextResponse.json({ timeline: events, audience: session.role });
  } catch (err) {
    return handleApiError(err);
  }
}
