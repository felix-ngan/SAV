import { eq } from "drizzle-orm";
import { withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";

/**
 * SAV-10 & Product Book p. 15 (Réversibilité):
 * Exports organization-scoped claims, messages, decisions, execution references,
 * costs, and authorized attachment metadata with an exploitable index.
 */
export async function exportOrganizationDataBundle(params: {
  organizationId: string;
  actorUserId: string;
  actorName: string;
  actorRole: string;
}) {
  return withOrgTransaction(params.organizationId, async (tx) => {
    const [
      orgRows,
      claims,
      claimItems,
      decisions,
      resolutionActions,
      claimCosts,
      messages,
      attachments,
      auditEvents,
      policyVersions,
    ] = await Promise.all([
      tx.select().from(schema.organizations).where(eq(schema.organizations.id, params.organizationId)),
      tx.select().from(schema.claims).where(eq(schema.claims.organizationId, params.organizationId)),
      tx.select().from(schema.claimItems).where(eq(schema.claimItems.organizationId, params.organizationId)),
      tx.select().from(schema.decisions).where(eq(schema.decisions.organizationId, params.organizationId)),
      tx.select().from(schema.resolutionActions).where(eq(schema.resolutionActions.organizationId, params.organizationId)),
      tx.select().from(schema.claimCosts).where(eq(schema.claimCosts.organizationId, params.organizationId)),
      tx.select().from(schema.messages).where(eq(schema.messages.organizationId, params.organizationId)),
      tx.select().from(schema.attachments).where(eq(schema.attachments.organizationId, params.organizationId)),
      tx.select().from(schema.auditEvents).where(eq(schema.auditEvents.organizationId, params.organizationId)),
      tx.select().from(schema.policyVersions).where(eq(schema.policyVersions.organizationId, params.organizationId)),
    ]);

    // Only expose clean, non-purged attachments in the reversible export index
    const authorizedAttachments = attachments
      .filter((a) => a.scanStatus === "CLEAN" && !a.purgedAt)
      .map((a) => ({
        id: a.id,
        claimId: a.claimId,
        originalFilename: a.originalFilename,
        detectedMimeType: a.detectedMimeType,
        sizeBytes: a.sizeBytes,
        retentionExpiresAt: a.retentionExpiresAt,
        legalHold: a.legalHold,
      }));

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      actorType: "STAFF",
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: "Export complet des données de l'organisation généré",
      clientVisible: false,
      entityType: "organization",
      entityId: params.organizationId,
    });

    return {
      exportedAt: new Date().toISOString(),
      organization: orgRows[0] ?? null,
      index: {
        claimsCount: claims.length,
        decisionsCount: decisions.length,
        resolutionActionsCount: resolutionActions.length,
        messagesCount: messages.length,
        authorizedAttachmentsCount: authorizedAttachments.length,
      },
      data: {
        policyVersions,
        claims,
        claimItems,
        decisions,
        resolutionActions,
        claimCosts,
        messages,
        authorizedAttachments,
        auditEvents,
      },
    };
  });
}
