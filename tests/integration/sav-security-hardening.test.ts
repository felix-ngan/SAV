import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { resetTestDatabase } from "@/infrastructure/db/client";
import { seedDatabaseIfEmpty } from "@/infrastructure/db/seed";
import * as schema from "@/infrastructure/db/schema";
import {
  recordClaimCost,
  recordDecision,
  recordResolutionAction,
  reopenClaim,
  resolveClaim,
} from "@/domain/claims/service";
import { scanAttachmentBuffer } from "@/infrastructure/security/file-scanner";
import { requiresSecondApproval } from "@/domain/auth/rbac";

describe("Security Hardening Regression Tests (Review Findings)", () => {
  beforeEach(async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
  });

  it("Finding #2: Cross-org IDOR in recordClaimCost is rejected with 404 CLAIM_NOT_FOUND", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
    const [claimOrg1] = await db
      .select()
      .from(schema.claims)
      .where(eq(schema.claims.claimNumber, "SAV-2026-0148"));
    const [org2] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "maison-nord"));
    const [org2Owner] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, "admin@maison-nord.fr"));

    await expect(
      recordClaimCost({
        organizationId: org2.id,
        claimId: claimOrg1.id,
        costType: "SHIPPING",
        kind: "DECLARED",
        amount: 20,
        currency: "EUR",
        actorUserId: org2Owner.id,
        actorName: org2Owner.fullName,
        actorRole: "OWNER",
      })
    ).rejects.toMatchObject({ code: "CLAIM_NOT_FOUND", statusCode: 404 });
  });

  it("Finding #3 & #5: Scanner rejects post-4KB EICAR, PDF JavaScript, disallowed MIME mismatch, and fails closed on unreachable ClamAV", async () => {
    // 1. EICAR placed after 5KB of JPEG padding
    const paddedEicar = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(5000, 0x41),
      Buffer.from(
        "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
      ),
    ]);
    const res1 = await scanAttachmentBuffer(paddedEicar, "image/jpeg");
    expect(res1.status).toBe("REJECTED");

    // 2. Active PDF JavaScript
    const activePdf = Buffer.from("%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF");
    const res2 = await scanAttachmentBuffer(activePdf, "application/pdf");
    expect(res2.status).toBe("REJECTED");

    // 3. Disallowed declared MIME (text/html) on valid JPEG magic bytes
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const res3 = await scanAttachmentBuffer(validJpeg, "text/html");
    expect(res3.status).toBe("REJECTED");

    // 4. Unreachable ClamAV fails closed (REJECTED, never CLEAN)
    process.env.CLAMD_HOST = "127.0.0.1";
    process.env.CLAMD_PORT = "1";
    try {
      const res4 = await scanAttachmentBuffer(validJpeg, "image/jpeg");
      expect(res4.status).toBe("REJECTED");
    } finally {
      delete process.env.CLAMD_HOST;
      delete process.env.CLAMD_PORT;
    }
  });

  it("Finding #6: Reopened claim with new decision cannot resolve using stale execution proof from cycle 1", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
    const [claim] = await db
      .select()
      .from(schema.claims)
      .where(eq(schema.claims.claimNumber, "SAV-2026-0148"));
    const [manager] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, "camille.laurent@atelier-lumiere.fr"));

    // Cycle 1: approve replacement, ship, resolve
    const dec1 = await recordDecision({
      organizationId: claim.organizationId,
      claimId: claim.id,
      expectedVersion: claim.version,
      decisionType: "REPLACEMENT",
      outcome: "APPROVED",
      amount: 100,
      currency: "EUR",
      justification: "Premier remplacement",
      elementsExamined: "Photo",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
      decisionCeiling: "1000.00",
      orgDualValidationThreshold: "150.00",
    });

    await recordResolutionAction({
      organizationId: claim.organizationId,
      claimId: claim.id,
      actionType: "REPLACEMENT_SHIPMENT",
      source: "AGENT_DECLARED",
      externalRef: "SHIP-CYCLE-1",
      proofSummary: "Expédition cycle 1",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });

    await resolveClaim({
      organizationId: claim.organizationId,
      claimId: claim.id,
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });

    // Reopen and record a NEW replacement decision (v2)
    const reopened = await reopenClaim({
      organizationId: claim.organizationId,
      claimId: claim.id,
      reason: "Second article défectueux",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
      actorType: "STAFF",
    });

    await recordDecision({
      organizationId: claim.organizationId,
      claimId: claim.id,
      expectedVersion: reopened.version,
      decisionType: "REPLACEMENT",
      outcome: "APPROVED",
      amount: 100,
      currency: "EUR",
      justification: "Second remplacement",
      elementsExamined: "Photo 2",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
      decisionCeiling: "1000.00",
      orgDualValidationThreshold: "150.00",
    });

    // MUST NOT resolve using SHIP-CYCLE-1 from decision v1!
    expect(dec1.decision.versionNo).toBe(1);
    await expect(
      resolveClaim({
        organizationId: claim.organizationId,
        claimId: claim.id,
        actorUserId: manager.id,
        actorName: manager.fullName,
        actorRole: "SAV_MANAGER",
      })
    ).rejects.toMatchObject({ code: "EXECUTION_PROOF_REQUIRED", statusCode: 422 });
  });

  it("Finding #10: Cross-currency decision amount conservatively triggers dual approval", () => {
    expect(
      requiresSecondApproval({
        role: "AGENT",
        decisionCeiling: "150.00",
        orgDualValidationThreshold: "150.00",
        amount: 140,
        currency: "GBP",
        orgCurrency: "EUR",
      })
    ).toBe(true);
  });
});
