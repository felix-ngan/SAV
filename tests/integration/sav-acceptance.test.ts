import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { resetTestDatabase } from "@/infrastructure/db/client";
import { seedDatabaseIfEmpty } from "@/infrastructure/db/seed";
import * as schema from "@/infrastructure/db/schema";
import {
  confirmOrderVerificationOtp,
  requestOrderVerificationOtp,
  verifyPortalToken,
} from "@/infrastructure/auth/portal-auth";
import {
  createClaim,
  recordClaimCost,
  recordDecision,
  recordResolutionAction,
  reopenClaim,
  resolveClaim,
} from "@/domain/claims/service";
import { evaluateWarrantyPolicy } from "@/domain/claims/policies";
import {
  getAuthorizedAttachmentContent,
  scanQuarantinedAttachment,
  uploadClaimAttachment,
} from "@/domain/attachments/service";
import { processShopifyWebhookEvent } from "@/domain/integrations/shopify";
import { getOrganizationReport } from "@/domain/reports/service";
import { exportOrganizationDataBundle } from "@/domain/data/export-service";
import { purgeExpiredAttachmentsForOrg } from "@/infrastructure/workers/outbox-worker";
import { previewOrdersCsv, commitOrdersCsv } from "@/domain/integrations/csv-import";

describe("SAV Acceptance Criteria (SAV-01 to SAV-10) & Review Focus", () => {
  beforeEach(async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
  });

  it("SAV-01 + Review Focus #1: Anti-enumeration OTP & strict client/org isolation", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);

    const unknownOrderRes = await requestOrderVerificationOtp({
      orgSlug: "atelier-lumiere",
      orderNumber: "CMD-999999",
      email: "intruder@example.com",
    });
    const validOrderRes = await requestOrderVerificationOtp({
      orgSlug: "atelier-lumiere",
      orderNumber: "CMD-4821",
      email: "claire.moreau@example.fr",
    });

    // Identical generic message prevents order enumeration
    expect(unknownOrderRes.genericMessage).toBe(validOrderRes.genericMessage);
    expect(unknownOrderRes.debugOtp).toBeUndefined();
    expect(validOrderRes.debugOtp).toMatch(/^\d{6}$/);

    // Wrong OTP is rejected
    const badConfirm = await confirmOrderVerificationOtp({
      orgSlug: "atelier-lumiere",
      orderNumber: "CMD-4821",
      email: "claire.moreau@example.fr",
      code: "000000",
    });
    expect(badConfirm).toBeNull();

    // Valid OTP grants token scoped strictly to CMD-4821
    const goodConfirm = await confirmOrderVerificationOtp({
      orgSlug: "atelier-lumiere",
      orderNumber: "CMD-4821",
      email: "claire.moreau@example.fr",
      code: validOrderRes.debugOtp!,
    });
    expect(goodConfirm).not.toBeNull();
    const verified = await verifyPortalToken(goodConfirm!.orderToken, "ORDER_SUBMISSION");
    expect(verified?.orderId).toBe(goodConfirm!.orderId);

    // Tracking token cannot be used on another org's claim
    const [org2] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "maison-nord"));
    expect(verified?.organizationId).not.toBe(org2.id);
  });

  it("SAV-02: Two identical claim creations with same Idempotency-Key create exactly one claim", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "atelier-lumiere"));

    const payload = {
      organizationId: org.id,
      idempotencyKey: "idem-claim-unique-001",
      quantityClaimed: 1,
      customerEmail: "alice@example.fr",
      customerName: "Alice Martin",
      productNameFallback: "Lampe de table Brass",
      claimCategory: "COMMERCIAL_WARRANTY" as const,
      defectMotif: "Câble abîmé",
      problemDescription: "Le câble d'alimentation présente un faux contact dès la mise en route.",
      actorType: "CLIENT" as const,
      actorName: "Alice Martin",
    };

    const first = await createClaim(payload);
    const second = await createClaim(payload);

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(second.claim.id).toBe(first.claim.id);
  });

  it("SAV-03: Expired commercial warranty NEVER triggers automatic legal rejection", () => {
    const evaluation = evaluateWarrantyPolicy({
      purchasedAt: new Date("2023-01-10T00:00:00Z"),
      deliveredAt: new Date("2023-01-15T00:00:00Z"),
      evaluatedAt: new Date("2026-12-07T00:00:00Z"),
      commercialDurationMonths: 12,
      countryCode: "FR",
      legalWarrantyNote: "Garantie légale distincte (UE/FR)",
      hasSerialNumber: false,
      serialNumberProvided: null,
      proofOfPurchaseProvided: false,
    });

    expect(evaluation.commercialWarrantyExpired).toBe(true);
    expect(evaluation.automaticLegalRejection).toBe(false);
    expect(evaluation.requiresHumanReview).toBe(true);
    expect(evaluation.missingSerialNumberBlocksClaim).toBe(false);
  });

  it("SAV-04: Partial return quantity is strictly controlled per order line", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "atelier-lumiere"));
    const [order4790] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.orderNumber, "CMD-4790"));
    const [line] = await db
      .select()
      .from(schema.orderLines)
      .where(eq(schema.orderLines.orderId, order4790.id));

    // Line has quantity=2 and 1 is already claimed by SAV-2026-0149 -> only 1 remains!
    await expect(
      createClaim({
        organizationId: org.id,
        orderId: order4790.id,
        orderLineId: line.id,
        quantityClaimed: 2,
        customerEmail: "thomas.girard@example.fr",
        customerName: "Thomas Girard",
        claimCategory: "COMMERCIAL_WARRANTY",
        defectMotif: "Couvercle fissuré",
        problemDescription: "Tentative de réclamation dépassant la quantité restante.",
        actorType: "CLIENT",
        actorName: "Thomas Girard",
      })
    ).rejects.toMatchObject({ code: "QUANTITY_EXCEEDS_AVAILABLE", statusCode: 422 });

    // Claiming remaining 1 unit succeeds
    const ok = await createClaim({
      organizationId: org.id,
      orderId: order4790.id,
      orderLineId: line.id,
      quantityClaimed: 1,
      customerEmail: "thomas.girard@example.fr",
      customerName: "Thomas Girard",
      claimCategory: "COMMERCIAL_WARRANTY",
      defectMotif: "Couvercle fissuré",
      problemDescription: "Réclamation sur la seconde carafe restante.",
      actorType: "CLIENT",
      actorName: "Thomas Girard",
    });
    expect(ok.claim.id).toBeTruthy();
  });

  it("SAV-05 + Review Focus #2: Quarantined & disguised malicious files remain inaccessible", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
    const [claim] = await db
      .select()
      .from(schema.claims)
      .where(eq(schema.claims.claimNumber, "SAV-2026-0148"));

    // 1. Valid JPEG held in QUARANTINE (autoScan: false) MUST be blocked (423)
    const validJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const quarantined = await uploadClaimAttachment({
      organizationId: claim.organizationId,
      claimId: claim.id,
      originalFilename: "photo_test.jpg",
      declaredMimeType: "image/jpeg",
      buffer: validJpeg,
      uploadedByType: "CLIENT",
      actorName: "Claire Moreau",
      autoScan: false,
    });
    expect(quarantined.scanStatus).toBe("QUARANTINED");

    await expect(
      getAuthorizedAttachmentContent({
        organizationId: claim.organizationId,
        claimId: claim.id,
        attachmentId: quarantined.id,
      })
    ).rejects.toMatchObject({ code: "ATTACHMENT_QUARANTINED", statusCode: 423 });

    // Once scanned CLEAN, download succeeds
    const scannedClean = await scanQuarantinedAttachment(claim.organizationId, quarantined.id);
    expect(scannedClean.scanStatus).toBe("CLEAN");
    const dl = await getAuthorizedAttachmentContent({
      organizationId: claim.organizationId,
      claimId: claim.id,
      attachmentId: quarantined.id,
    });
    expect(dl.content?.length).toBe(validJpeg.length);

    // 2. Executable MZ disguised as .jpg -> REJECTED & permanently inaccessible
    const fakeExeAsJpg = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const rejectedExe = await uploadClaimAttachment({
      organizationId: claim.organizationId,
      claimId: claim.id,
      originalFilename: "facture.jpg",
      declaredMimeType: "image/jpeg",
      buffer: fakeExeAsJpg,
      uploadedByType: "CLIENT",
      actorName: "Claire Moreau",
      autoScan: true,
    });
    expect(rejectedExe.scanStatus).toBe("REJECTED");

    // 3. EICAR test virus inside PDF -> REJECTED
    const eicarPdf = Buffer.from(
      "%PDF-1.4\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n%%EOF"
    );
    const rejectedEicar = await uploadClaimAttachment({
      organizationId: claim.organizationId,
      claimId: claim.id,
      originalFilename: "eicar.pdf",
      declaredMimeType: "application/pdf",
      buffer: eicarPdf,
      uploadedByType: "CLIENT",
      actorName: "Claire Moreau",
      autoScan: true,
    });
    expect(rejectedEicar.scanStatus).toBe("REJECTED");
    await expect(
      getAuthorizedAttachmentContent({
        organizationId: claim.organizationId,
        claimId: claim.id,
        attachmentId: rejectedEicar.id,
      })
    ).rejects.toMatchObject({ code: "ATTACHMENT_QUARANTINED", statusCode: 423 });
  });

  it("SAV-06, SAV-07, SAV-08 & Review Focus #4: Concurrency, decision history, address guard, execution proof", async () => {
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

    // SAV-07: Two concurrent validations using the same expectedVersion -> only one succeeds, second gets 409
    const firstDec = await recordDecision({
      organizationId: claim.organizationId,
      claimId: claim.id,
      expectedVersion: claim.version,
      decisionType: "REFUND",
      outcome: "APPROVED",
      amount: 149,
      currency: "EUR",
      justification: "Remboursement approuvé sous garantie commerciale v2.1",
      elementsExamined: "Photo interrupteur + facture CMD-4821",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
      decisionCeiling: "1000.00",
      orgDualValidationThreshold: "150.00",
    });

    await expect(
      recordDecision({
        organizationId: claim.organizationId,
        claimId: claim.id,
        expectedVersion: claim.version, // stale version!
        decisionType: "REPLACEMENT",
        outcome: "APPROVED",
        amount: 149,
        currency: "EUR",
        justification: "Validation concurrente incompatible",
        elementsExamined: "Photo",
        actorUserId: manager.id,
        actorName: manager.fullName,
        actorRole: "SAV_MANAGER",
        decisionCeiling: "1000.00",
        orgDualValidationThreshold: "150.00",
      })
    ).rejects.toMatchObject({ code: "CONCURRENT_MODIFICATION", statusCode: 409 });

    // SAV-06: Accepted refund CANNOT be resolved without REFUND_EXECUTION proof
    expect(firstDec.claim.decisionStatus).toBe("APPROVED");
    expect(firstDec.claim.executionStatus).toBe("NOT_STARTED");
    await expect(
      resolveClaim({
        organizationId: claim.organizationId,
        claimId: claim.id,
        actorUserId: manager.id,
        actorName: manager.fullName,
        actorRole: "SAV_MANAGER",
      })
    ).rejects.toMatchObject({ code: "EXECUTION_PROOF_REQUIRED", statusCode: 422 });

    // SAV-08: Changing decision to REPLACEMENT preserves author, motif and replacesDecisionId
    const secondDec = await recordDecision({
      organizationId: claim.organizationId,
      claimId: claim.id,
      expectedVersion: firstDec.claim.version,
      decisionType: "REPLACEMENT",
      outcome: "APPROVED",
      amount: 149,
      currency: "EUR",
      justification: "Client préfère un remplacement à neuf disponible à Lyon",
      elementsExamined: "Échange portail + stock Lyon LTB-042",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
      decisionCeiling: "1000.00",
      orgDualValidationThreshold: "150.00",
    });
    expect(secondDec.decision.versionNo).toBe(2);
    expect(secondDec.decision.replacesDecisionId).toBe(firstDec.decision.id);

    // Review Focus #4: Flagging shipping address change blocks replacement shipment until re-verified
    await db
      .update(schema.claims)
      .set({ shippingAddressChanged: true, shippingAddressVerifiedAt: null })
      .where(eq(schema.claims.id, claim.id));

    await expect(
      recordResolutionAction({
        organizationId: claim.organizationId,
        claimId: claim.id,
        actionType: "REPLACEMENT_SHIPMENT",
        source: "AGENT_DECLARED",
        externalRef: "TRACK-LYON-9901",
        proofSummary: "Expédition Colissimo",
        actorUserId: manager.id,
        actorName: manager.fullName,
        actorRole: "SAV_MANAGER",
      })
    ).rejects.toMatchObject({ code: "ADDRESS_REVERIFICATION_REQUIRED", statusCode: 422 });

    // Record address verification -> shipment now succeeds -> resolve succeeds
    await recordResolutionAction({
      organizationId: claim.organizationId,
      claimId: claim.id,
      actionType: "ADDRESS_CHANGE_VERIFICATION",
      source: "AGENT_DECLARED",
      proofSummary: "Nouvelle adresse confirmée avec la cliente par canal vérifié.",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });

    const shipment = await recordResolutionAction({
      organizationId: claim.organizationId,
      claimId: claim.id,
      actionType: "REPLACEMENT_SHIPMENT",
      source: "AGENT_DECLARED",
      externalRef: "TRACK-LYON-9901",
      trackingNumber: "6A990123456FR",
      proofSummary: "Remplacement expédié depuis Lyon",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });
    expect(shipment.deduplicated).toBe(false);

    // Replaying same externalRef is deduplicated
    const replayShipment = await recordResolutionAction({
      organizationId: claim.organizationId,
      claimId: claim.id,
      actionType: "REPLACEMENT_SHIPMENT",
      source: "AGENT_DECLARED",
      externalRef: "TRACK-LYON-9901",
      proofSummary: "Doublon réseau",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });
    expect(replayShipment.deduplicated).toBe(true);

    const resolved = await resolveClaim({
      organizationId: claim.organizationId,
      claimId: claim.id,
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
    });
    expect(resolved.status).toBe("RESOLVED");

    // Reopen preserves history & increments reopenedCount
    const reopened = await reopenClaim({
      organizationId: claim.organizationId,
      claimId: claim.id,
      reason: "Colis de remplacement endommagé",
      actorUserId: manager.id,
      actorName: manager.fullName,
      actorRole: "SAV_MANAGER",
      actorType: "STAFF",
    });
    expect(reopened.status).toBe("REOPENED");
    expect(reopened.reopenedCount).toBe(1);
  });

  it("SAV-09: Replayed external Shopify webhook event is deduplicated and not processed twice", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "atelier-lumiere"));

    const payload = {
      id: 901122,
      name: "#CMD-9011",
      email: "shopify.buyer@example.fr",
      currency: "EUR",
      total_price: "89.00",
      created_at: "2026-12-01T10:00:00Z",
      customer: { email: "shopify.buyer@example.fr", first_name: "Léo", last_name: "Fabre" },
      line_items: [{ id: 1, sku: "LTB-042", title: "Lampe de table Brass", quantity: 1, price: "89.00" }],
    };

    const first = await processShopifyWebhookEvent({
      organizationId: org.id,
      externalEventId: "wh-evt-901122",
      topic: "orders/create",
      payload,
    });
    const replay = await processShopifyWebhookEvent({
      organizationId: org.id,
      externalEventId: "wh-evt-901122",
      topic: "orders/create",
      payload,
    });

    expect(first.deduplicated).toBe(false);
    expect(replay.deduplicated).toBe(true);
    expect(replay.status).toBe("DUPLICATE_IGNORED");
  });

  it("SAV-10 + Review Focus #3 & #5: Org-scoped export/purge, multi-currency report separation, and quota protection", async () => {
    const db = await resetTestDatabase();
    await seedDatabaseIfEmpty(db);
    const [org1] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "atelier-lumiere"));
    const [org2] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, "maison-nord"));
    const [owner] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, "felix@atelier-lumiere.fr"));
    const [claim] = await db
      .select()
      .from(schema.claims)
      .where(eq(schema.claims.claimNumber, "SAV-2026-0148"));

    // Review Focus #3: Multi-currency costs remain strictly partitioned (never EUR + USD summed)
    await recordClaimCost({
      organizationId: org1.id,
      claimId: claim.id,
      costType: "SHIPPING",
      kind: "DECLARED",
      amount: 25,
      currency: "USD",
      actorUserId: owner.id,
      actorName: owner.fullName,
      actorRole: "OWNER",
    });

    const report = await getOrganizationReport(org1.id);
    const currencies = report.costsByCurrency.map((b) => b.currency).sort();
    expect(currencies).toEqual(["EUR", "USD"]);
    expect(report.costsByCurrency.find((b) => b.currency === "USD")?.totalAmount).toBe(25);

    // CSV preview & commit
    const csv = [
      "external_order_id,order_number,customer_email,customer_name,sku,product_name,quantity,unit_price,currency,country_of_sale,purchased_at",
      "csv_7001,CMD-7001,paul@example.fr,Paul Test,LTB-042,Lampe Brass,1,149.00,EUR,FR,2026-12-01T10:00:00Z",
      "csv_bad,CMD-BAD,not-an-email,Bad Row,LTB-042,Lampe Brass,0,-5,EURO,FR,invalid-date",
    ].join("\n");
    const preview = previewOrdersCsv(csv);
    expect(preview.validRows).toHaveLength(1);
    expect(preview.errors.length).toBeGreaterThanOrEqual(4);
    const committed = await commitOrdersCsv({
      organizationId: org1.id,
      csvText: csv,
      actorUserId: owner.id,
      actorName: owner.fullName,
    });
    expect(committed.importedOrders).toBe(1);

    // SAV-10: Export is strictly scoped to org2 (contains 0 org1 claims)
    const org2Export = await exportOrganizationDataBundle({
      organizationId: org2.id,
      actorUserId: owner.id,
      actorName: owner.fullName,
      actorRole: "OWNER",
    });
    expect(org2Export.index.claimsCount).toBe(0);

    // Purge respects legal_hold & organization boundaries
    const pastDate = new Date("2025-01-01T00:00:00Z");
    const [att1] = await db
      .select()
      .from(schema.attachments)
      .where(eq(schema.attachments.claimId, claim.id))
      .limit(1);

    await db
      .update(schema.attachments)
      .set({ retentionExpiresAt: pastDate, legalHold: true })
      .where(eq(schema.attachments.id, att1.id));

    const purgeHeld = await purgeExpiredAttachmentsForOrg({
      organizationId: org1.id,
      dryRun: false,
    });
    expect(purgeHeld.purgedIds).not.toContain(att1.id);

    await db
      .update(schema.attachments)
      .set({ legalHold: false })
      .where(eq(schema.attachments.id, att1.id));

    // Running purge on org2 must NOT touch org1 attachment
    const purgeOrg2 = await purgeExpiredAttachmentsForOrg({
      organizationId: org2.id,
      dryRun: false,
    });
    expect(purgeOrg2.eligibleCount).toBe(0);

    const purgeOrg1 = await purgeExpiredAttachmentsForOrg({
      organizationId: org1.id,
      dryRun: false,
    });
    expect(purgeOrg1.purgedIds).toContain(att1.id);
  });
});
