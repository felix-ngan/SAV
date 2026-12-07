import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { handleApiError } from "../../../_helpers";

const messageSchema = z.object({
  audience: z.enum(["CLIENT_VISIBLE", "INTERNAL_ONLY"]),
  body: z.string().min(1).max(4000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const input = messageSchema.parse(await req.json());
    const session = await requireStaffPermission(
      input.audience === "CLIENT_VISIBLE" ? "claim:message_client" : "claim:note_internal"
    );

    const created = await withOrgTransaction(session.organizationId, async (tx) => {
      const [claim] = await tx
        .select()
        .from(schema.claims)
        .where(
          and(
            eq(schema.claims.id, id),
            eq(schema.claims.organizationId, session.organizationId)
          )
        )
        .limit(1);

      if (!claim) return null;

      const [msg] = await tx
        .insert(schema.messages)
        .values({
          organizationId: session.organizationId,
          claimId: claim.id,
          audience: input.audience,
          authorType: "STAFF",
          authorUserId: session.userId,
          authorName: session.fullName,
          body: input.body.trim(),
        })
        .returning();

      const now = new Date();
      if (input.audience === "CLIENT_VISIBLE" && !claim.firstUsefulResponseAt) {
        await tx
          .update(schema.claims)
          .set({ firstUsefulResponseAt: now, updatedAt: now })
          .where(eq(schema.claims.id, claim.id));
      }

      await tx.insert(schema.auditEvents).values({
        organizationId: session.organizationId,
        claimId: claim.id,
        actorType: "STAFF",
        actorUserId: session.userId,
        actorName: session.fullName,
        actorRole: session.role,
        action:
          input.audience === "INTERNAL_ONLY"
            ? "Note interne ajoutée"
            : "Réponse envoyée au client",
        clientVisible: input.audience === "CLIENT_VISIBLE",
        entityType: "message",
        entityId: msg.id,
      });

      if (input.audience === "CLIENT_VISIBLE") {
        await tx.insert(schema.outboxEvents).values({
          organizationId: session.organizationId,
          eventType: "NEW_CLIENT_MESSAGE",
          recipientEmail: claim.customerEmailSnapshot,
          subject: `Nouvelle réponse sur votre dossier ${claim.claimNumber}`,
          payloadJson: { claimId: claim.id, claimNumber: claim.claimNumber },
        });
      }

      return msg;
    });

    if (!created) {
      return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
    }

    return NextResponse.json({ message: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
