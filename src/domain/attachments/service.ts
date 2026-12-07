import crypto from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { ensureDbReady, withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { getStorageAdapter } from "@/infrastructure/storage/adapter";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_CLAIM,
  scanAttachmentBuffer,
} from "@/infrastructure/security/file-scanner";
import { DomainError } from "@/domain/claims/types";

export function sanitizeDisplayFilename(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? "piece";
  return base.replace(/[^\w.\-() ]+/g, "_").slice(0, 120) || "piece";
}

/**
 * Uploads a file strictly into QUARANTINE first with an opaque key.
 * If `autoScan` is true (default), runs the antimalware/magic-byte scanner right away;
 * tests can set `autoScan: false` to explicitly assert SAV-05 while QUARANTINED.
 */
export async function uploadClaimAttachment(params: {
  organizationId: string;
  claimId: string;
  originalFilename: string;
  declaredMimeType: string;
  buffer: Buffer;
  uploadedByType: "CLIENT" | "AGENT";
  uploadedByUserId?: string;
  actorName: string;
  autoScan?: boolean;
}) {
  if (params.buffer.length === 0) {
    throw new DomainError("EMPTY_FILE", 400, "Fichier vide refusé.");
  }
  if (params.buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new DomainError(
      "FILE_TOO_LARGE",
      413,
      "La taille maximale d'une pièce jointe est de 15 Mo."
    );
  }

  const storage = getStorageAdapter();
  const attachmentId = crypto.randomUUID();
  const quarantineKey = `quarantine/${params.organizationId}/${attachmentId}`;
  const safeName = sanitizeDisplayFilename(params.originalFilename);

  const created = await withOrgTransaction(params.organizationId, async (tx) => {
    const [claim] = await tx
      .select()
      .from(schema.claims)
      .where(
        and(
          eq(schema.claims.id, params.claimId),
          eq(schema.claims.organizationId, params.organizationId)
        )
      )
      .limit(1);

    if (!claim) {
      throw new DomainError("CLAIM_NOT_FOUND", 404, "Dossier introuvable.");
    }

    const [existingCount] = await tx
      .select({ total: count() })
      .from(schema.attachments)
      .where(
        and(
          eq(schema.attachments.organizationId, params.organizationId),
          eq(schema.attachments.claimId, params.claimId)
        )
      );

    if ((existingCount?.total ?? 0) >= MAX_ATTACHMENTS_PER_CLAIM) {
      throw new DomainError(
        "ATTACHMENT_LIMIT_REACHED",
        422,
        `Limite de ${MAX_ATTACHMENTS_PER_CLAIM} pièces jointes par dossier atteinte.`
      );
    }

    await storage.putObject(quarantineKey, params.buffer, "application/octet-stream");

    const [row] = await tx
      .insert(schema.attachments)
      .values({
        id: attachmentId,
        organizationId: params.organizationId,
        claimId: params.claimId,
        originalFilename: safeName,
        opaqueStorageKey: quarantineKey,
        declaredMimeType: params.declaredMimeType || "application/octet-stream",
        sizeBytes: params.buffer.length,
        scanStatus: "QUARANTINED",
        scanDetail: "En attente d'analyse antimalware",
        uploadedByType: params.uploadedByType,
        uploadedByUserId: params.uploadedByUserId ?? null,
      })
      .returning();

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: params.claimId,
      actorType: params.uploadedByType === "CLIENT" ? "CLIENT" : "STAFF",
      actorUserId: params.uploadedByUserId ?? null,
      actorName: params.actorName,
      action: `Pièce déposée en quarantaine : ${safeName}`,
      clientVisible: true,
      entityType: "attachment",
      entityId: row.id,
    });

    return row;
  });

  if (params.autoScan === false) {
    return created;
  }

  return scanQuarantinedAttachment(params.organizationId, created.id);
}

export async function scanQuarantinedAttachment(organizationId: string, attachmentId: string) {
  const storage = getStorageAdapter();
  const db = await ensureDbReady();

  const [attachment] = await db
    .select()
    .from(schema.attachments)
    .where(
      and(
        eq(schema.attachments.id, attachmentId),
        eq(schema.attachments.organizationId, organizationId)
      )
    )
    .limit(1);

  if (!attachment) {
    throw new DomainError("ATTACHMENT_NOT_FOUND", 404, "Pièce introuvable.");
  }

  const buffer = await storage.getObject(attachment.opaqueStorageKey);
  if (!buffer) {
    throw new DomainError("STORAGE_OBJECT_MISSING", 500, "Fichier introuvable en quarantaine.");
  }

  const result = await scanAttachmentBuffer(buffer, attachment.declaredMimeType);

  let finalKey = attachment.opaqueStorageKey;
  if (result.status === "CLEAN") {
    finalKey = `verified/${organizationId}/${attachment.id}`;
    await storage.putObject(finalKey, buffer, result.detectedMimeType ?? "application/octet-stream");
    await storage.deleteObject(attachment.opaqueStorageKey);
  } else {
    // Rejected files are purged from object storage immediately
    await storage.deleteObject(attachment.opaqueStorageKey);
  }

  return withOrgTransaction(organizationId, async (tx) => {
    const [updated] = await tx
      .update(schema.attachments)
      .set({
        opaqueStorageKey: finalKey,
        detectedMimeType: result.detectedMimeType,
        scanStatus: result.status,
        scanDetail: result.detail,
      })
      .where(
        and(
          eq(schema.attachments.id, attachment.id),
          eq(schema.attachments.organizationId, organizationId)
        )
      )
      .returning();

    // If client supplied requested proof cleanly, move NEEDS_INFO back to UNDER_REVIEW
    if (result.status === "CLEAN" && attachment.uploadedByType === "CLIENT") {
      const [claim] = await tx
        .select()
        .from(schema.claims)
        .where(eq(schema.claims.id, attachment.claimId))
        .limit(1);

      if (claim && claim.status === "NEEDS_INFO") {
        await tx
          .update(schema.claims)
          .set({
            status: "UNDER_REVIEW",
            nextActor: "AGENT",
            nextAction: "Examiner la nouvelle preuve transmise",
            updatedAt: new Date(),
          })
          .where(eq(schema.claims.id, claim.id));
      }
    }

    await tx.insert(schema.auditEvents).values({
      organizationId,
      claimId: attachment.claimId,
      actorType: "SYSTEM",
      actorName: "Système",
      action:
        result.status === "CLEAN"
          ? `Preuve scannée (saine) : ${attachment.originalFilename}`
          : `Preuve rejetée par l'analyse : ${attachment.originalFilename}`,
      clientVisible: true,
      entityType: "attachment",
      entityId: attachment.id,
      afterJson: { scanStatus: result.status, scanDetail: result.detail },
    });

    return updated;
  });
}

/**
 * SAV-05: Strict server-side check ensuring QUARANTINED or REJECTED files
 * can NEVER be downloaded or previewed by either clients or agents.
 */
export async function getAuthorizedAttachmentContent(params: {
  organizationId: string;
  claimId: string;
  attachmentId: string;
}) {
  const db = await ensureDbReady();
  const [attachment] = await db
    .select()
    .from(schema.attachments)
    .where(
      and(
        eq(schema.attachments.id, params.attachmentId),
        eq(schema.attachments.claimId, params.claimId),
        eq(schema.attachments.organizationId, params.organizationId)
      )
    )
    .limit(1);

  if (!attachment || attachment.purgedAt) {
    throw new DomainError("ATTACHMENT_NOT_FOUND", 404, "Pièce introuvable.");
  }

  if (attachment.scanStatus !== "CLEAN") {
    throw new DomainError(
      "ATTACHMENT_QUARANTINED",
      423,
      attachment.scanStatus === "QUARANTINED"
        ? "Fichier en quarantaine : inaccessible tant que l'analyse de sécurité n'est pas validée."
        : "Fichier rejeté par l'analyse de sécurité : téléchargement interdit."
    );
  }

  const storage = getStorageAdapter();
  const content = await storage.getObject(attachment.opaqueStorageKey);
  return { attachment, content };
}
