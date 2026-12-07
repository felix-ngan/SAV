import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { ensureDbReady } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { sendTransactionalEmail } from "@/infrastructure/email/adapter";
import { scanQuarantinedAttachment } from "@/domain/attachments/service";
import { getStorageAdapter } from "@/infrastructure/storage/adapter";

function buildEmailBody(eventType: string, payload: Record<string, unknown>): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  if (eventType === "PORTAL_OTP_CODE") {
    return [
      `Votre code de vérification à usage unique : ${payload.otpCode}`,
      `Commande concernée : #${payload.orderNumber}`,
      "Ce code expire dans 15 minutes. Ne le partagez pas.",
    ].join("\n\n");
  }
  if (eventType === "CLAIM_CREATED_CONFIRMATION") {
    const link = payload.trackingPath ? `${appUrl}${payload.trackingPath}` : appUrl;
    return [
      `Votre dossier SAV ${payload.claimNumber} a bien été enregistré.`,
      `Délai indicatif configuré par la marque : ${payload.indicativeSlaHours ?? 48} heures ouvrées.`,
      `Suivez votre dossier et ajoutez des pièces en toute sécurité sur le portail : ${link}`,
      "(Pour votre sécurité, aucune pièce jointe n'est envoyée directement par email.)",
    ].join("\n\n");
  }
  return [
    `Mise à jour concernant votre dossier SAV ${payload.claimNumber ?? ""}.`,
    `Événement : ${eventType}`,
    `Consultez votre espace de suivi sur le portail : ${appUrl}`,
  ].join("\n\n");
}

/**
 * Atomic non-blocking Outbox processor using PostgreSQL FOR UPDATE SKIP LOCKED.
 */
export async function processOutboxBatch(
  limit = 20,
  organizationId?: string
): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  const db = await ensureDbReady();
  const claimed = organizationId
    ? await db.execute(sql`
        UPDATE outbox_events
        SET status = 'PROCESSING', attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM outbox_events
          WHERE status = 'PENDING'
            AND next_retry_at <= now()
            AND organization_id = ${organizationId}::uuid
          ORDER BY created_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id, event_type, recipient_email, subject, payload_json, attempts
      `)
    : await db.execute(sql`
        UPDATE outbox_events
        SET status = 'PROCESSING', attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM outbox_events
          WHERE status = 'PENDING' AND next_retry_at <= now()
          ORDER BY created_at ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id, event_type, recipient_email, subject, payload_json, attempts
      `);

  const rows = (claimed.rows ?? []) as Array<{
    id: string;
    event_type: string;
    recipient_email: string | null;
    subject: string | null;
    payload_json: Record<string, unknown>;
    attempts: number;
  }>;

  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    if (!row.recipient_email) {
      await db
        .update(schema.outboxEvents)
        .set({ status: "SENT", sentAt: new Date() })
        .where(eq(schema.outboxEvents.id, row.id));
      sent += 1;
      continue;
    }

    const res = await sendTransactionalEmail({
      to: row.recipient_email,
      subject: row.subject ?? "Notification SAV",
      text: buildEmailBody(row.event_type, row.payload_json ?? {}),
    });

    if (res.delivered) {
      await db
        .update(schema.outboxEvents)
        .set({ status: "SENT", sentAt: new Date(), lastError: null })
        .where(eq(schema.outboxEvents.id, row.id));
      sent += 1;
    } else {
      const retryDelayMs = Math.min(60, Math.pow(2, row.attempts)) * 60 * 1000;
      const terminal = row.attempts >= 5;
      await db
        .update(schema.outboxEvents)
        .set({
          status: terminal ? "FAILED" : "PENDING",
          nextRetryAt: new Date(Date.now() + retryDelayMs),
          lastError: res.error ?? "Delivery failed",
        })
        .where(eq(schema.outboxEvents.id, row.id));
      failed += 1;
    }
  }

  return { processed: rows.length, sent, failed };
}

export async function processQuarantinedAttachments(limit = 20): Promise<number> {
  const db = await ensureDbReady();
  const pending = await db
    .select()
    .from(schema.attachments)
    .where(eq(schema.attachments.scanStatus, "QUARANTINED"))
    .limit(limit);

  let scanned = 0;
  for (const item of pending) {
    try {
      await scanQuarantinedAttachment(item.organizationId, item.id);
      scanned += 1;
    } catch {
      // keep in quarantine on transient error
    }
  }
  return scanned;
}

/**
 * SAV-10: Organization-scoped retention purge respecting legal_hold.
 */
export async function purgeExpiredAttachmentsForOrg(params: {
  organizationId: string;
  dryRun?: boolean;
  asOf?: Date;
}) {
  const db = await ensureDbReady();
  const now = params.asOf ?? new Date();

  const candidates = await db
    .select()
    .from(schema.attachments)
    .where(
      and(
        eq(schema.attachments.organizationId, params.organizationId),
        eq(schema.attachments.legalHold, false),
        isNull(schema.attachments.purgedAt),
        lte(schema.attachments.retentionExpiresAt, now)
      )
    );

  if (params.dryRun) {
    return {
      dryRun: true,
      eligibleCount: candidates.length,
      purgedIds: candidates.map((c) => c.id),
    };
  }

  const storage = getStorageAdapter();
  for (const att of candidates) {
    await storage.deleteObject(att.opaqueStorageKey);
    await db
      .update(schema.attachments)
      .set({ purgedAt: now })
      .where(
        and(
          eq(schema.attachments.id, att.id),
          eq(schema.attachments.organizationId, params.organizationId)
        )
      );
  }

  return {
    dryRun: false,
    eligibleCount: candidates.length,
    purgedIds: candidates.map((c) => c.id),
  };
}
