import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { ensureDbReady, withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { markClaimDormant, reopenClaim } from "@/domain/claims/service";
import { handleApiError } from "../../_helpers";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireStaffPermission("claim:read");
    const { id } = await context.params;
    const db = await ensureDbReady();

    const [claim] = await db
      .select()
      .from(schema.claims)
      .where(
        and(
          eq(schema.claims.id, id),
          eq(schema.claims.organizationId, session.organizationId)
        )
      )
      .limit(1);

    if (!claim) {
      return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
    }

    const orgId = session.organizationId;
    const [
      items,
      orderRows,
      policyRows,
      claimAttachments,
      claimMessages,
      claimDecisions,
      actions,
      costs,
      claimAssessments,
      timeline,
    ] = await Promise.all([
      db
        .select()
        .from(schema.claimItems)
        .where(and(eq(schema.claimItems.claimId, claim.id), eq(schema.claimItems.organizationId, orgId))),
      claim.orderId
        ? db
            .select()
            .from(schema.orders)
            .where(and(eq(schema.orders.id, claim.orderId), eq(schema.orders.organizationId, orgId)))
            .limit(1)
        : Promise.resolve([]),
      claim.policyVersionId
        ? db
            .select()
            .from(schema.policyVersions)
            .where(
              and(
                eq(schema.policyVersions.id, claim.policyVersionId),
                eq(schema.policyVersions.organizationId, orgId)
              )
            )
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(schema.attachments)
        .where(and(eq(schema.attachments.claimId, claim.id), eq(schema.attachments.organizationId, orgId)))
        .orderBy(desc(schema.attachments.createdAt)),
      db
        .select()
        .from(schema.messages)
        .where(and(eq(schema.messages.claimId, claim.id), eq(schema.messages.organizationId, orgId)))
        .orderBy(asc(schema.messages.createdAt)),
      db
        .select()
        .from(schema.decisions)
        .where(and(eq(schema.decisions.claimId, claim.id), eq(schema.decisions.organizationId, orgId)))
        .orderBy(desc(schema.decisions.versionNo)),
      db
        .select()
        .from(schema.resolutionActions)
        .where(
          and(
            eq(schema.resolutionActions.claimId, claim.id),
            eq(schema.resolutionActions.organizationId, orgId)
          )
        )
        .orderBy(desc(schema.resolutionActions.createdAt)),
      db
        .select()
        .from(schema.claimCosts)
        .where(and(eq(schema.claimCosts.claimId, claim.id), eq(schema.claimCosts.organizationId, orgId)))
        .orderBy(desc(schema.claimCosts.createdAt)),
      db
        .select()
        .from(schema.assessments)
        .where(and(eq(schema.assessments.claimId, claim.id), eq(schema.assessments.organizationId, orgId)))
        .orderBy(desc(schema.assessments.createdAt)),
      db
        .select()
        .from(schema.auditEvents)
        .where(and(eq(schema.auditEvents.claimId, claim.id), eq(schema.auditEvents.organizationId, orgId)))
        .orderBy(desc(schema.auditEvents.createdAt)),
    ]);

    return NextResponse.json({
      claim,
      items,
      order: orderRows[0] ?? null,
      policy: policyRows[0] ?? null,
      attachments: claimAttachments,
      messages: claimMessages,
      decisions: claimDecisions,
      resolutionActions: actions,
      costs,
      assessments: claimAssessments,
      timeline,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("ASSIGN"),
    assignedToUserId: z.string().uuid().nullable(),
  }),
  z.object({
    action: z.literal("REQUEST_PROOF"),
    requestMessage: z.string().min(5).max(1000),
  }),
  z.object({
    action: z.literal("MOVE_TO_REVIEW"),
  }),
  z.object({
    action: z.literal("MARK_DORMANT"),
  }),
  z.object({
    action: z.literal("REOPEN"),
    reason: z.string().min(3).max(500),
  }),
  z.object({
    action: z.literal("FLAG_ADDRESS_CHANGE"),
  }),
  z.object({
    action: z.literal("TOGGLE_FRAUD_REVIEW"),
    enabled: z.boolean(),
    note: z.string().max(500).optional(),
  }),
]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = patchSchema.parse(await req.json());

    if (body.action === "MARK_DORMANT") {
      const session = await requireStaffPermission("claim:dormant");
      const updated = await markClaimDormant({
        organizationId: session.organizationId,
        claimId: id,
        actorUserId: session.userId,
        actorName: session.fullName,
        actorRole: session.role,
      });
      return NextResponse.json({ claim: updated });
    }

    if (body.action === "REOPEN") {
      const session = await requireStaffPermission("claim:reopen");
      const updated = await reopenClaim({
        organizationId: session.organizationId,
        claimId: id,
        reason: body.reason,
        actorUserId: session.userId,
        actorName: session.fullName,
        actorRole: session.role,
        actorType: "STAFF",
      });
      return NextResponse.json({ claim: updated });
    }

    const requiredPerm =
      body.action === "ASSIGN"
        ? "claim:assign"
        : body.action === "REQUEST_PROOF"
          ? "claim:request_proof"
          : "claim:update";
    const session = await requireStaffPermission(requiredPerm);

    const updated = await withOrgTransaction(session.organizationId, async (tx) => {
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
      const now = new Date();

      if (body.action === "ASSIGN") {
        if (body.assignedToUserId) {
          const [member] = await tx
            .select({ id: schema.memberships.id })
            .from(schema.memberships)
            .where(
              and(
                eq(schema.memberships.organizationId, session.organizationId),
                eq(schema.memberships.userId, body.assignedToUserId),
                eq(schema.memberships.status, "ACTIVE")
              )
            )
            .limit(1);
          if (!member) {
            return { invalidAssignee: true as const };
          }
        }
        const [res] = await tx
          .update(schema.claims)
          .set({
            assignedToUserId: body.assignedToUserId,
            version: claim.version + 1,
            updatedAt: now,
          })
          .where(eq(schema.claims.id, claim.id))
          .returning();

        await tx.insert(schema.auditEvents).values({
          organizationId: session.organizationId,
          claimId: claim.id,
          actorType: "STAFF",
          actorUserId: session.userId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "Affectation du dossier mise à jour",
          clientVisible: false,
          entityType: "claim",
          entityId: claim.id,
          afterJson: { assignedToUserId: body.assignedToUserId },
        });
        return res;
      }

      if (body.action === "REQUEST_PROOF") {
        const [res] = await tx
          .update(schema.claims)
          .set({
            status: "NEEDS_INFO",
            nextActor: "CLIENT",
            nextAction: body.requestMessage,
            requiredProofRequested: true,
            firstUsefulResponseAt: claim.firstUsefulResponseAt ?? now,
            version: claim.version + 1,
            updatedAt: now,
          })
          .where(eq(schema.claims.id, claim.id))
          .returning();

        await tx.insert(schema.messages).values({
          organizationId: session.organizationId,
          claimId: claim.id,
          audience: "CLIENT_VISIBLE",
          authorType: "STAFF",
          authorUserId: session.userId,
          authorName: session.fullName,
          body: `[Demande de preuve ciblée] ${body.requestMessage}`,
        });

        await tx.insert(schema.auditEvents).values({
          organizationId: session.organizationId,
          claimId: claim.id,
          actorType: "STAFF",
          actorUserId: session.userId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "Preuve complémentaire demandée au client",
          clientVisible: true,
          entityType: "claim",
          entityId: claim.id,
        });

        await tx.insert(schema.outboxEvents).values({
          organizationId: session.organizationId,
          eventType: "PROOF_REQUESTED",
          recipientEmail: claim.customerEmailSnapshot,
          subject: `Pièce complémentaire demandée — Dossier ${claim.claimNumber}`,
          payloadJson: { claimId: claim.id, claimNumber: claim.claimNumber },
        });
        return res;
      }

      if (body.action === "MOVE_TO_REVIEW") {
        const [res] = await tx
          .update(schema.claims)
          .set({
            status: "UNDER_REVIEW",
            nextActor: "AGENT",
            nextAction: "Examiner les éléments et statuer sur la décision",
            firstUsefulResponseAt: claim.firstUsefulResponseAt ?? now,
            version: claim.version + 1,
            updatedAt: now,
          })
          .where(eq(schema.claims.id, claim.id))
          .returning();

        await tx.insert(schema.auditEvents).values({
          organizationId: session.organizationId,
          claimId: claim.id,
          actorType: "STAFF",
          actorUserId: session.userId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "Dossier passé en examen",
          clientVisible: true,
          entityType: "claim",
          entityId: claim.id,
        });
        return res;
      }

      if (body.action === "FLAG_ADDRESS_CHANGE") {
        const [res] = await tx
          .update(schema.claims)
          .set({
            shippingAddressChanged: true,
            shippingAddressVerifiedAt: null,
            executionStatus: "VERIFICATION_NEEDED",
            nextAction: "Nouvelle vérification d'adresse obligatoire avant expédition",
            version: claim.version + 1,
            updatedAt: now,
          })
          .where(eq(schema.claims.id, claim.id))
          .returning();

        await tx.insert(schema.auditEvents).values({
          organizationId: session.organizationId,
          claimId: claim.id,
          actorType: "STAFF",
          actorUserId: session.userId,
          actorName: session.fullName,
          actorRole: session.role,
          action: "Changement d'adresse signalé post-approbation (revérification imposée)",
          clientVisible: false,
          entityType: "claim",
          entityId: claim.id,
        });
        return res;
      }

      // TOGGLE_FRAUD_REVIEW: creates a human review flag, never an automatic accusation (p. 6)
      const [res] = await tx
        .update(schema.claims)
        .set({
          fraudReviewFlag: body.enabled,
          version: claim.version + 1,
          updatedAt: now,
        })
        .where(eq(schema.claims.id, claim.id))
        .returning();

      await tx.insert(schema.auditEvents).values({
        organizationId: session.organizationId,
        claimId: claim.id,
        actorType: "STAFF",
        actorUserId: session.userId,
        actorName: session.fullName,
        actorRole: session.role,
        action: body.enabled
          ? "Revue manuelle d'intégrité activée (aucune accusation automatique)"
          : "Revue manuelle d'intégrité levée",
        clientVisible: false,
        entityType: "claim",
        entityId: claim.id,
        afterJson: { fraudReviewFlag: body.enabled, note: body.note },
      });
      return res;
    });

    if (!updated) {
      return NextResponse.json({ error: "Dossier introuvable." }, { status: 404 });
    }
    if ("invalidAssignee" in updated) {
      return NextResponse.json(
        { error: "L'utilisateur assigné n'appartient pas à cette organisation." },
        { status: 400 }
      );
    }
    return NextResponse.json({ claim: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
