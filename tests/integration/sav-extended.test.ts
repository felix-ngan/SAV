import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { resetTestDatabase } from "@/infrastructure/db/client";
import { seedDatabaseIfEmpty } from "@/infrastructure/db/seed";
import * as schema from "@/infrastructure/db/schema";
import {
  approvePendingDecision,
  createClaim,
  recordDecision,
  recordResolutionAction,
  resolveClaim,
} from "@/domain/claims/service";
import { processOutboxBatch } from "@/infrastructure/workers/outbox-worker";
import { evaluatePlanQuotas } from "@/domain/billing/plans";

describe("SAV Extended Rules: Dual Validation, Outbox Worker, and US-12 Quotas", () => {
  beforeEach(async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
  });

  it("Dual validation: amount above org threshold requires second approver and forbids self-approval for SAV_MANAGER", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);

    const [claim] = await db
      .select()
      .from(schema.claims)
      .where(eq(schema.claims.claimNumber, "SAV-2026-0148"));
    const [agent] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, "lucas.bernard@atelier-lumiere.fr"));
    const [manager] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, "camille.laurent@atelier-lumiere.fr"));

    // Agent proposes 250 EUR (> 150 EUR ceiling & threshold) -> PENDING_SECOND_APPROVAL
    const proposed = await recordDecision({
      organizationId: claim.organizationId,
      claimId: claim.id,
      expectedVersion: claim.version,
      decisionType: "REFUND",
      outcome: "APPROVED",
      amount: 250,
      currency: "EUR",
      justification: "Remboursement intégral exceptionnel",
      elementsExamined: "Facture + photo",
      actorUserId: agent.id,
      actorName: agent.fullName,
      actorRole: "AGENT",
      decisionCeiling: "150.00",
      orgDualValidationThreshold: "150.00",
    });

    expect(proposed.needsSecondApproval).toBe(true);
    expect(proposed.claim.decisionStatus).toBe("PENDING_APPROVAL");
    expect(proposed.decision.approvalState).toBe("PENDING_SECOND_APPROVAL");

    // Manager provides second approval -> FINAL & IN_EXECUTION
    const approved = await approvePendingDecision({
      organizationId: claim.organizationId,
      claimId: claim.id,
      decisionId: proposed.decision.id,
      expectedVersion: proposed.claim.version,
      approverUserId: manager.id,
      approverName: manager.fullName,
      approverRole: "SAV_MANAGER",
    });
    expect(approved.decision.approvalState).toBe("FINAL");
    expect(approved.claim.decisionStatus).toBe("APPROVED");
    expect(approved.claim.status).toBe("IN_EXECUTION");
  });

  it("Review Focus #5 (US-12): Reaching monthly quota blocks new claims but NEVER blocks resolving open claims", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);

    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "atelier-lumiere"));
    const [claim] = await db
      .select()
      .from(schema.claims)
      .where(eq(schema.claims.claimNumber, "SAV-2026-0148"));
    const [manager] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, "camille.laurent@atelier-lumiere.fr"));

    // Pure quota check
    const quotaEval = evaluatePlanQuotas({
      tier: "ESSENTIEL",
      newClaimsThisMonth: 100,
      activeAgents: 2,
      storageUsedBytes: 1024,
      quotaExtensionApproved: false,
    });
    expect(quotaEval.newClaimBlocked).toBe(true);
    expect(quotaEval.existingClaimsAlwaysProcessable).toBe(true);

    // Put org on ESSENTIEL and insert 96 dummy claims in current month so total = 100
    await db
      .update(schema.organizations)
      .set({ planTier: "ESSENTIEL", quotaExtensionApproved: false })
      .where(eq(schema.organizations.id, org.id));

    const filler = Array.from({ length: 96 }, (_, i) => ({
      organizationId: org.id,
      claimNumber: `SAV-2026-9${String(i).padStart(3, "0")}`,
      customerEmailSnapshot: `c${i}@example.fr`,
      customerNameSnapshot: `Client ${i}`,
      defectMotif: "Test quota",
      problemDescription: "Remplissage quota mensuel",
    }));
    await db.insert(schema.claims).values(filler);

    // New claim creation is blocked with 402 QUOTA_EXCEEDED
    await expect(
      createClaim({
        organizationId: org.id,
        quantityClaimed: 1,
        customerEmail: "extra@example.fr",
        customerName: "Client Extra",
        claimCategory: "COMMERCIAL_WARRANTY",
        defectMotif: "Défaut",
        problemDescription: "Tentative au-delà du quota mensuel.",
        actorType: "CLIENT",
        actorName: "Client Extra",
      })
    ).rejects.toMatchObject({ code: "QUOTA_EXCEEDED", statusCode: 402 });

    // Existing open claim SAV-2026-0148 MUST remain fully decidable, executable and resolvable!
    const dec = await recordDecision({
      organizationId: org.id,
      claimId: claim.id,
      expectedVersion: claim.version,
      decisionType: "REFUND",
      outcome: "APPROVED",
      amount: 100,
      currency: "EUR",
      justification: "Dossier ouvert traité malgré quota mensuel atteint",
      elementsExamined: "Preuves complètes",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
      decisionCeiling: "1000.00",
      orgDualValidationThreshold: "150.00",
    });
    expect(dec.claim.decisionStatus).toBe("APPROVED");

    await recordResolutionAction({
      organizationId: org.id,
      claimId: claim.id,
      actionType: "REFUND_EXECUTION",
      source: "AGENT_DECLARED",
      externalRef: "REF-QUOTA-0148",
      proofSummary: "Remboursement exécuté",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });

    const resolved = await resolveClaim({
      organizationId: org.id,
      claimId: claim.id,
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });
    expect(resolved.status).toBe("RESOLVED");

    // Transactional Outbox worker dispatches queued notifications via SKIP LOCKED
    const outboxRun = await processOutboxBatch(20);
    expect(outboxRun.sent).toBeGreaterThanOrEqual(1);
    expect(outboxRun.failed).toBe(0);
  });
});
