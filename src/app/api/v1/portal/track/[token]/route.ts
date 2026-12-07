import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { verifyPortalToken } from "@/infrastructure/auth/portal-auth";
import { ensureDbReady, withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { handleApiError } from "../../../_helpers";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const tokenRow = await verifyPortalToken(token, "CLAIM_TRACKING");
    if (!tokenRow || !tokenRow.claimId) {
      return NextResponse.json(
        { error: "Lien de suivi invalide, expiré ou révoqué." },
        { status: 401 }
      );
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

    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, tokenRow.organizationId))
      .limit(1);

    const [items, clientMessages, claimAttachments, timeline, decisionsList] = await Promise.all([
      db.select().from(schema.claimItems).where(eq(schema.claimItems.claimId, claim.id)),
      // SAV-01: STRICTLY filter out INTERNAL_ONLY messages for clients!
      db
        .select()
        .from(schema.messages)
        .where(
          and(
            eq(schema.messages.claimId, claim.id),
            eq(schema.messages.organizationId, tokenRow.organizationId),
            eq(schema.messages.audience, "CLIENT_VISIBLE")
          )
        )
        .orderBy(asc(schema.messages.createdAt)),
      db
        .select({
          id: schema.attachments.id,
          originalFilename: schema.attachments.originalFilename,
          sizeBytes: schema.attachments.sizeBytes,
          scanStatus: schema.attachments.scanStatus,
          scanDetail: schema.attachments.scanDetail,
          createdAt: schema.attachments.createdAt,
        })
        .from(schema.attachments)
        .where(
          and(
            eq(schema.attachments.claimId, claim.id),
            eq(schema.attachments.organizationId, tokenRow.organizationId)
          )
        ),
      db
        .select()
        .from(schema.auditEvents)
        .where(
          and(
            eq(schema.auditEvents.claimId, claim.id),
            eq(schema.auditEvents.organizationId, tokenRow.organizationId),
            eq(schema.auditEvents.clientVisible, true)
          )
        )
        .orderBy(desc(schema.auditEvents.createdAt)),
      db
        .select({
          id: schema.decisions.id,
          versionNo: schema.decisions.versionNo,
          decisionType: schema.decisions.decisionType,
          outcome: schema.decisions.outcome,
          amount: schema.decisions.amount,
          currency: schema.decisions.currency,
          justification: schema.decisions.justification,
          approvalState: schema.decisions.approvalState,
          createdAt: schema.decisions.createdAt,
        })
        .from(schema.decisions)
        .where(
          and(
            eq(schema.decisions.claimId, claim.id),
            eq(schema.decisions.organizationId, tokenRow.organizationId),
            eq(schema.decisions.approvalState, "FINAL")
          )
        )
        .orderBy(desc(schema.decisions.versionNo)),
    ]);

    return NextResponse.json({
      organization: org
        ? {
            name: org.name,
            slug: org.slug,
            indicativeSlaHours: org.indicativeSlaHours,
            defaultTimezone: org.defaultTimezone,
          }
        : null,
      claim: {
        id: claim.id,
        claimNumber: claim.claimNumber,
        status: claim.status,
        claimCategory: claim.claimCategory,
        decisionStatus: claim.decisionStatus,
        executionStatus: claim.executionStatus,
        nextActor: claim.nextActor,
        nextAction: claim.nextAction,
        defectMotif: claim.defectMotif,
        createdAt: claim.createdAt,
        updatedAt: claim.updatedAt,
      },
      items,
      messages: clientMessages,
      attachments: claimAttachments,
      decisions: decisionsList,
      timeline,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const portalPostSchema = z.object({
  action: z.enum(["MESSAGE", "REQUEST_REVISION"]),
  body: z.string().min(2).max(2000),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const tokenRow = await verifyPortalToken(token, "CLAIM_TRACKING");
    if (!tokenRow || !tokenRow.claimId) {
      return NextResponse.json(
        { error: "Lien de suivi invalide, expiré ou révoqué." },
        { status: 401 }
      );
    }

    const input = portalPostSchema.parse(await req.json());

    const result = await withOrgTransaction(tokenRow.organizationId, async (tx) => {
      const [claim] = await tx
        .select()
        .from(schema.claims)
        .where(
          and(
            eq(schema.claims.id, tokenRow.claimId!),
            eq(schema.claims.organizationId, tokenRow.organizationId)
          )
        )
        .limit(1);

      if (!claim) return null;

      const [message] = await tx
        .insert(schema.messages)
        .values({
          organizationId: tokenRow.organizationId,
          claimId: claim.id,
          audience: "CLIENT_VISIBLE",
          authorType: "CLIENT",
          authorName: `${claim.customerNameSnapshot} (Client · Portail)`,
          body:
            input.action === "REQUEST_REVISION"
              ? `[Demande de révision] ${input.body.trim()}`
              : input.body.trim(),
        })
        .returning();

      if (input.action === "REQUEST_REVISION") {
        await tx
          .update(schema.claims)
          .set({
            status: "UNDER_REVIEW",
            decisionStatus: "REVISION_REQUESTED",
            nextActor: "MANAGER",
            nextAction: "Examiner la demande de révision du client",
            updatedAt: new Date(),
          })
          .where(eq(schema.claims.id, claim.id));
      } else if (claim.status === "NEEDS_INFO" || claim.status === "DORMANT") {
        await tx
          .update(schema.claims)
          .set({
            status: "UNDER_REVIEW",
            nextActor: "AGENT",
            nextAction: "Examiner la réponse du client",
            updatedAt: new Date(),
          })
          .where(eq(schema.claims.id, claim.id));
      }

      await tx.insert(schema.auditEvents).values({
        organizationId: tokenRow.organizationId,
        claimId: claim.id,
        actorType: "CLIENT",
        actorName: claim.customerNameSnapshot,
        actorRole: "CLIENT",
        action:
          input.action === "REQUEST_REVISION"
            ? "Demande de révision soumise par le client"
            : "Message envoyé par le client via le portail",
        clientVisible: true,
        entityType: "message",
        entityId: message.id,
      });

      return message;
    });

    if (!result) {
      return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
    }

    return NextResponse.json({ message: result }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
