import crypto from "node:crypto";
import { count } from "drizzle-orm";
import type { SavDatabase } from "./client";
import * as schema from "./schema";
import { hashPassword } from "../auth/password";

export const DEMO_PASSWORD = "SavDemo2026!";

export async function seedDatabaseIfEmpty(db: SavDatabase): Promise<void> {
  const existing = await db.select({ total: count() }).from(schema.organizations);
  if ((existing[0]?.total ?? 0) > 0) {
    return;
  }

  const passwordHash = hashPassword(DEMO_PASSWORD);

  // Organization 1: Atelier Lumière (exact match to Stitch mockup)
  const [org1] = await db
    .insert(schema.organizations)
    .values({
      name: "Atelier Lumière",
      slug: "atelier-lumiere",
      defaultLocale: "fr",
      defaultTimezone: "Europe/Paris",
      defaultCurrency: "EUR",
      planTier: "EQUIPE",
      retentionDays: 90,
      dualValidationThreshold: "150.00",
      indicativeSlaHours: 48,
    })
    .returning();

  // Organization 2: Maison Nord (multi-tenant isolation demo & verification)
  const [org2] = await db
    .insert(schema.organizations)
    .values({
      name: "Maison Nord",
      slug: "maison-nord",
      defaultLocale: "fr",
      defaultTimezone: "Europe/Paris",
      defaultCurrency: "EUR",
      planTier: "ESSENTIEL",
      retentionDays: 90,
      dualValidationThreshold: "200.00",
      indicativeSlaHours: 24,
    })
    .returning();

  // Staff users for Atelier Lumière (covering all 5 roles from Product Book)
  const [owner, manager, agent, logistics, viewer, org2Owner] = await db
    .insert(schema.users)
    .values([
      {
        email: "felix@atelier-lumiere.fr",
        fullName: "Félix Ngankam",
        passwordHash,
        mfaEnabled: true,
      },
      {
        email: "camille.laurent@atelier-lumiere.fr",
        fullName: "Camille Laurent",
        passwordHash,
        mfaEnabled: true,
      },
      {
        email: "lucas.bernard@atelier-lumiere.fr",
        fullName: "Lucas Bernard",
        passwordHash,
        mfaEnabled: false,
      },
      {
        email: "nina.roche@atelier-lumiere.fr",
        fullName: "Nina Roche",
        passwordHash,
        mfaEnabled: false,
      },
      {
        email: "direction@atelier-lumiere.fr",
        fullName: "Marc Delacroix",
        passwordHash,
        mfaEnabled: false,
      },
      {
        email: "admin@maison-nord.fr",
        fullName: "Sophie Valois",
        passwordHash,
        mfaEnabled: true,
      },
    ])
    .returning();

  await db.insert(schema.memberships).values([
    { organizationId: org1.id, userId: owner.id, role: "OWNER", decisionCeiling: null },
    { organizationId: org1.id, userId: manager.id, role: "SAV_MANAGER", decisionCeiling: "1000.00" },
    { organizationId: org1.id, userId: agent.id, role: "AGENT", decisionCeiling: "150.00" },
    { organizationId: org1.id, userId: logistics.id, role: "LOGISTICS", decisionCeiling: "0.00" },
    { organizationId: org1.id, userId: viewer.id, role: "VIEWER", decisionCeiling: "0.00" },
    { organizationId: org2.id, userId: org2Owner.id, role: "OWNER", decisionCeiling: null },
  ]);

  // Policies (versioned, immutable once locked)
  const [policyCommV21, policyLegalFr] = await db
    .insert(schema.policyVersions)
    .values([
      {
        organizationId: org1.id,
        versionLabel: "v2.1",
        name: "Garantie comm. v2.1 (24 mois)",
        category: "COMMERCIAL_WARRANTY",
        countryCode: "FR",
        commercialDurationMonths: 24,
        legalWarrantyNote:
          "Garantie légale de conformité (24 mois minimum UE/FR) distincte de la garantie commerciale : une expiration commerciale n'entraîne jamais un refus juridique automatique.",
        rulesJson: {
          requiresPhotoForDefect: true,
          allowPartialReturn: true,
          replacementRestartsWarranty: false,
          maxClientReminders: 2,
        },
        isActive: true,
        lockedAt: new Date("2026-11-01T09:00:00Z"),
      },
      {
        organizationId: org1.id,
        versionLabel: "v1.0",
        name: "Garantie légale FR — Cadre UE",
        category: "LEGAL_WARRANTY",
        countryCode: "FR",
        commercialDurationMonths: 24,
        legalWarrantyNote:
          "Toute demande invoquant un défaut de conformité fait l'objet d'un examen humain documenté selon le pays de vente.",
        rulesJson: {
          humanReviewMandatory: true,
        },
        isActive: true,
        lockedAt: new Date("2026-10-01T09:00:00Z"),
      },
    ])
    .returning();

  // Products
  const [prodLamp, prodCarafe, prodKettle] = await db
    .insert(schema.products)
    .values([
      {
        organizationId: org1.id,
        sku: "LTB-042",
        name: "Lampe de table Brass",
        category: "Luminaires",
        hasSerialNumber: true,
        unitsSoldPeriod: 420,
      },
      {
        organizationId: org1.id,
        sku: "CRF-108",
        name: "Carafe Thermique Céramique",
        category: "Arts de la table",
        hasSerialNumber: false,
        unitsSoldPeriod: 310,
      },
      {
        organizationId: org1.id,
        sku: "BLR-210",
        name: "Bouilloire Inox Mat 1.2L",
        category: "Petit électroménager",
        hasSerialNumber: true,
        unitsSoldPeriod: 185,
      },
    ])
    .returning();

  const [instLamp1, instLamp2, instKettle1] = await db
    .insert(schema.productInstances)
    .values([
      {
        organizationId: org1.id,
        productId: prodLamp.id,
        serialNumber: "SN-LTB-2026-8841",
        batchCode: "LTB-042-B",
        status: "ACTIVE",
      },
      {
        organizationId: org1.id,
        productId: prodLamp.id,
        serialNumber: "SN-LTB-2026-8902",
        batchCode: "LTB-042-B",
        status: "ACTIVE",
      },
      {
        organizationId: org1.id,
        productId: prodKettle.id,
        serialNumber: "SN-BLR-2026-3301",
        batchCode: "BLR-210-A",
        status: "ACTIVE",
      },
    ])
    .returning();

  // Customers
  const [claire, thomas, amelia, julien] = await db
    .insert(schema.customers)
    .values([
      {
        organizationId: org1.id,
        email: "claire.moreau@example.fr",
        fullName: "Claire Moreau",
        phone: "+33 6 12 34 56 78",
        buyerType: "B2C",
      },
      {
        organizationId: org1.id,
        email: "thomas.girard@example.fr",
        fullName: "Thomas Girard",
        buyerType: "B2C",
      },
      {
        organizationId: org1.id,
        email: "amelia.roux@example.fr",
        fullName: "Amélia Roux",
        buyerType: "B2C",
      },
      {
        organizationId: org1.id,
        email: "julien.petit@example.fr",
        fullName: "Julien Petit",
        buyerType: "B2B",
      },
    ])
    .returning();

  // Orders
  const [order4821, order4790, order4612, order4905] = await db
    .insert(schema.orders)
    .values([
      {
        organizationId: org1.id,
        customerId: claire.id,
        externalOrderId: "shopify_4821",
        orderNumber: "CMD-4821",
        countryOfSale: "FR",
        seller: "Atelier Lumière",
        channel: "Shopify",
        buyerType: "B2C",
        currency: "EUR",
        totalAmount: "149.00",
        status: "FULFILLED",
        shippingAddressJson: {
          street: "18 rue des Archives",
          city: "Paris",
          postalCode: "75004",
          country: "FR",
        },
        purchasedAt: new Date("2026-11-10T09:30:00Z"),
        deliveredAt: new Date("2026-11-14T14:20:00Z"),
      },
      {
        organizationId: org1.id,
        customerId: thomas.id,
        externalOrderId: "shopify_4790",
        orderNumber: "CMD-4790",
        countryOfSale: "FR",
        seller: "Atelier Lumière",
        channel: "Shopify",
        buyerType: "B2C",
        currency: "EUR",
        totalAmount: "118.00",
        status: "FULFILLED",
        shippingAddressJson: {
          street: "42 cours Lafayette",
          city: "Lyon",
          postalCode: "69003",
          country: "FR",
        },
        purchasedAt: new Date("2026-10-18T11:00:00Z"),
        deliveredAt: new Date("2026-10-21T10:15:00Z"),
      },
      {
        organizationId: org1.id,
        customerId: amelia.id,
        externalOrderId: "shopify_4612",
        orderNumber: "CMD-4612",
        countryOfSale: "FR",
        seller: "Atelier Lumière",
        channel: "Shopify",
        buyerType: "B2C",
        currency: "EUR",
        totalAmount: "195.00",
        status: "FULFILLED",
        shippingAddressJson: {
          street: "7 quai de la Fosse",
          city: "Nantes",
          postalCode: "44000",
          country: "FR",
        },
        purchasedAt: new Date("2026-09-02T08:45:00Z"),
        deliveredAt: new Date("2026-09-05T15:00:00Z"),
      },
      {
        organizationId: org1.id,
        customerId: julien.id,
        externalOrderId: "csv_4905",
        orderNumber: "CMD-4905",
        countryOfSale: "FR",
        seller: "Atelier Lumière",
        channel: "CSV",
        buyerType: "B2B",
        currency: "EUR",
        totalAmount: "298.00",
        status: "FULFILLED",
        shippingAddressJson: {
          street: "12 rue Sainte-Catherine",
          city: "Bordeaux",
          postalCode: "33000",
          country: "FR",
        },
        purchasedAt: new Date("2026-11-28T13:10:00Z"),
        deliveredAt: new Date("2026-12-01T09:00:00Z"),
      },
    ])
    .returning();

  const [line4821, line4790, line4612, line4905] = await db
    .insert(schema.orderLines)
    .values([
      {
        organizationId: org1.id,
        orderId: order4821.id,
        productId: prodLamp.id,
        externalLineId: "line_4821_1",
        quantity: 1,
        unitPrice: "149.00",
        currency: "EUR",
        productInstanceId: instLamp1.id,
      },
      {
        organizationId: org1.id,
        orderId: order4790.id,
        productId: prodCarafe.id,
        externalLineId: "line_4790_1",
        quantity: 2,
        unitPrice: "59.00",
        currency: "EUR",
      },
      {
        organizationId: org1.id,
        orderId: order4612.id,
        productId: prodKettle.id,
        externalLineId: "line_4612_1",
        quantity: 1,
        unitPrice: "195.00",
        currency: "EUR",
        productInstanceId: instKettle1.id,
      },
      {
        organizationId: org1.id,
        orderId: order4905.id,
        productId: prodLamp.id,
        externalLineId: "line_4905_1",
        quantity: 2,
        unitPrice: "149.00",
        currency: "EUR",
        productInstanceId: instLamp2.id,
      },
    ])
    .returning();

  // Claim 1: SAV-2026-0148 (EXACT match to Stitch mockup)
  const [claim0148, claim0149, claim0145, claim0142] = await db
    .insert(schema.claims)
    .values([
      {
        organizationId: org1.id,
        claimNumber: "SAV-2026-0148",
        orderId: order4821.id,
        customerId: claire.id,
        customerEmailSnapshot: claire.email,
        customerNameSnapshot: claire.fullName,
        status: "UNDER_REVIEW",
        claimCategory: "COMMERCIAL_WARRANTY",
        decisionStatus: "NONE",
        executionStatus: "NOT_STARTED",
        priority: "HIGH",
        nextActor: "MANAGER",
        nextAction: "Statuer sur la décision de remplacement",
        assignedToUserId: manager.id,
        defectMotif: "Interrupteur défectueux",
        problemDescription:
          "L'interrupteur bascule dans le vide et ne maintient plus le contact électrique.",
        policyVersionId: policyCommV21.id,
        firstUsefulResponseAt: new Date("2026-12-05T10:02:00Z"),
        createdAt: new Date("2026-12-05T09:14:00Z"),
        updatedAt: new Date("2026-12-05T10:02:00Z"),
      },
      {
        organizationId: org1.id,
        claimNumber: "SAV-2026-0149",
        orderId: order4790.id,
        customerId: thomas.id,
        customerEmailSnapshot: thomas.email,
        customerNameSnapshot: thomas.fullName,
        status: "NEEDS_INFO",
        claimCategory: "COMMERCIAL_WARRANTY",
        decisionStatus: "NONE",
        executionStatus: "NOT_STARTED",
        priority: "NORMAL",
        nextActor: "CLIENT",
        nextAction: "Transmettre une photo du joint du couvercle",
        assignedToUserId: agent.id,
        defectMotif: "Fuite thermique couvercle",
        problemDescription: "Une des deux carafes laisse passer de la condensation au niveau du joint.",
        policyVersionId: policyCommV21.id,
        requiredProofRequested: true,
        firstUsefulResponseAt: new Date("2026-12-06T09:30:00Z"),
        createdAt: new Date("2026-12-06T08:10:00Z"),
        updatedAt: new Date("2026-12-06T09:30:00Z"),
      },
      {
        organizationId: org1.id,
        claimNumber: "SAV-2026-0145",
        orderId: order4612.id,
        customerId: amelia.id,
        customerEmailSnapshot: amelia.email,
        customerNameSnapshot: amelia.fullName,
        status: "IN_EXECUTION",
        claimCategory: "LEGAL_WARRANTY",
        decisionStatus: "APPROVED",
        executionStatus: "PARCEL_RECEIVED",
        priority: "URGENT",
        nextActor: "WAREHOUSE",
        nextAction: "Confirmer le diagnostic et expédier le remplacement",
        assignedToUserId: manager.id,
        defectMotif: "Surchauffe base électrique",
        problemDescription: "La base chauffe anormalement après arrêt automatique. Produit débranché.",
        safetyFlag: true,
        policyVersionId: policyLegalFr.id,
        firstUsefulResponseAt: new Date("2026-12-03T11:20:00Z"),
        createdAt: new Date("2026-12-03T10:50:00Z"),
        updatedAt: new Date("2026-12-06T14:00:00Z"),
      },
      {
        organizationId: org1.id,
        claimNumber: "SAV-2026-0142",
        orderId: order4905.id,
        customerId: julien.id,
        customerEmailSnapshot: julien.email,
        customerNameSnapshot: julien.fullName,
        status: "RESOLVED",
        claimCategory: "COMMERCIAL_WARRANTY",
        decisionStatus: "APPROVED",
        executionStatus: "REFUND_CONFIRMED",
        priority: "NORMAL",
        nextActor: "AGENT",
        nextAction: "Dossier clôturé",
        assignedToUserId: agent.id,
        defectMotif: "Abat-jour rayé au déballage",
        problemDescription: "Un des deux luminaires reçus présente une rayure profonde sur le laiton.",
        policyVersionId: policyCommV21.id,
        firstUsefulResponseAt: new Date("2026-12-02T10:15:00Z"),
        resolvedAt: new Date("2026-12-04T16:40:00Z"),
        createdAt: new Date("2026-12-02T09:00:00Z"),
        updatedAt: new Date("2026-12-04T16:40:00Z"),
      },
    ])
    .returning();

  await db.insert(schema.claimItems).values([
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      orderLineId: line4821.id,
      productId: prodLamp.id,
      productNameSnapshot: prodLamp.name,
      skuSnapshot: prodLamp.sku,
      quantityClaimed: 1,
      originalProductInstanceId: instLamp1.id,
    },
    {
      organizationId: org1.id,
      claimId: claim0149.id,
      orderLineId: line4790.id,
      productId: prodCarafe.id,
      productNameSnapshot: prodCarafe.name,
      skuSnapshot: prodCarafe.sku,
      quantityClaimed: 1,
    },
    {
      organizationId: org1.id,
      claimId: claim0145.id,
      orderLineId: line4612.id,
      productId: prodKettle.id,
      productNameSnapshot: prodKettle.name,
      skuSnapshot: prodKettle.sku,
      quantityClaimed: 1,
      originalProductInstanceId: instKettle1.id,
    },
    {
      organizationId: org1.id,
      claimId: claim0142.id,
      orderLineId: line4905.id,
      productId: prodLamp.id,
      productNameSnapshot: prodLamp.name,
      skuSnapshot: prodLamp.sku,
      quantityClaimed: 1,
      originalProductInstanceId: instLamp2.id,
    },
  ]);

  // Assessments
  await db.insert(schema.assessments).values([
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      policyVersionId: policyCommV21.id,
      commercialWarrantyExpired: false,
      legalWarrantyNote: policyCommV21.legalWarrantyNote,
      requiresHumanReview: true,
      summary: "Achat livré le 14 nov. 2026 (France). Dans la période de 24 mois de garantie commerciale v2.1 et garantie légale de conformité.",
      evaluatedByUserId: manager.id,
    },
    {
      organizationId: org1.id,
      claimId: claim0145.id,
      policyVersionId: policyLegalFr.id,
      commercialWarrantyExpired: false,
      legalWarrantyNote: policyLegalFr.legalWarrantyNote,
      requiresHumanReview: true,
      summary: "Signalement sécurité produit — escalade humaine obligatoire validée par le Responsable SAV.",
      evaluatedByUserId: manager.id,
    },
  ]);

  // Decisions & execution proofs for claim0145 and claim0142
  const [dec0145, dec0142] = await db
    .insert(schema.decisions)
    .values([
      {
        organizationId: org1.id,
        claimId: claim0145.id,
        versionNo: 1,
        decisionType: "REPLACEMENT",
        outcome: "APPROVED",
        amount: "195.00",
        currency: "EUR",
        justification: "Remplacement prioritaire suite à surchauffe confirmée sur la série BLR-210-A.",
        elementsExamined: "Photo base + facture CMD-4612 + contrôle sécurité lot BLR-210-A",
        approvalState: "FINAL",
        decidedByUserId: manager.id,
        secondApproverUserId: owner.id,
      },
      {
        organizationId: org1.id,
        claimId: claim0142.id,
        versionNo: 1,
        decisionType: "REFUND",
        outcome: "APPROVED",
        amount: "149.00",
        currency: "EUR",
        justification: "Remboursement d'une unité endommagée au transport (retour partiel 1/2).",
        elementsExamined: "Photo rayure abat-jour + bordereau livraison CMD-4905",
        approvalState: "FINAL",
        decidedByUserId: agent.id,
      },
    ])
    .returning();

  await db.insert(schema.resolutionActions).values([
    {
      organizationId: org1.id,
      claimId: claim0145.id,
      decisionId: dec0145.id,
      actionType: "RETURN_AUTHORIZATION",
      source: "AGENT_DECLARED",
      externalRef: "RMA-2026-0145",
      proofSummary: "Bon de retour prépayé envoyé à la cliente avec consigne d'isolation du produit.",
      createdByUserId: manager.id,
    },
    {
      organizationId: org1.id,
      claimId: claim0145.id,
      decisionId: dec0145.id,
      actionType: "RECEIPT",
      source: "AGENT_DECLARED",
      externalRef: "REC-LYON-884",
      proofSummary: "Colis reçu à l'entrepôt de Lyon — en attente de diagnostic atelier.",
      createdByUserId: logistics.id,
    },
    {
      organizationId: org1.id,
      claimId: claim0142.id,
      decisionId: dec0142.id,
      actionType: "REFUND_EXECUTION",
      source: "CONNECTOR_CONFIRMED",
      externalRef: "re_3Q9savRefund4905",
      proofSummary: "Remboursement Stripe confirmé via connecteur boutique (149,00 EUR).",
      amount: "149.00",
      currency: "EUR",
      createdByUserId: agent.id,
    },
  ]);

  // Operational costs
  await db.insert(schema.claimCosts).values([
    {
      organizationId: org1.id,
      claimId: claim0142.id,
      costType: "REFUNDED",
      kind: "CALCULATED",
      amount: "149.00",
      currency: "EUR",
      note: "Remboursement partiel 1 unité CMD-4905",
      createdByUserId: agent.id,
    },
    {
      organizationId: org1.id,
      claimId: claim0142.id,
      costType: "SHIPPING",
      kind: "DECLARED",
      amount: "11.50",
      currency: "EUR",
      note: "Affranchissement retour Colissimo",
      createdByUserId: logistics.id,
    },
    {
      organizationId: org1.id,
      claimId: claim0145.id,
      costType: "SHIPPING",
      kind: "DECLARED",
      amount: "14.20",
      currency: "EUR",
      note: "Retour sécurisé entrepôt Lyon",
      createdByUserId: logistics.id,
    },
  ]);

  // Attachments for claim0148 (verified demo assets)
  await db.insert(schema.attachments).values([
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      originalFilename: "interrupteur_socle.jpg",
      opaqueStorageKey: `verified/${org1.id}/demo-interrupteur-socle`,
      declaredMimeType: "image/jpeg",
      detectedMimeType: "image/jpeg",
      sizeBytes: 2_516_582,
      scanStatus: "CLEAN",
      scanDetail: "Scanné sain (magic bytes JPEG + antimalware)",
      uploadedByType: "CLIENT",
      createdAt: new Date("2026-12-05T09:14:30Z"),
    },
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      originalFilename: "facture_cmd_4821.pdf",
      opaqueStorageKey: `verified/${org1.id}/demo-facture-4821`,
      declaredMimeType: "application/pdf",
      detectedMimeType: "application/pdf",
      sizeBytes: 317_440,
      scanStatus: "CLEAN",
      scanDetail: "Importée via boutique · Scannée saine",
      uploadedByType: "AGENT",
      uploadedByUserId: manager.id,
      createdAt: new Date("2026-12-05T09:15:00Z"),
    },
  ]);

  // Messages for claim0148 (exact match to Stitch mockup)
  await db.insert(schema.messages).values([
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      audience: "CLIENT_VISIBLE",
      authorType: "CLIENT",
      authorName: "Claire Moreau (Client · Portail)",
      body: "Bonjour, ma lampe achetée le mois dernier ne s'allume plus, l'interrupteur semble desserré. Je vous joins la photo.",
      createdAt: new Date("2026-12-05T09:14:00Z"),
    },
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      audience: "INTERNAL_ONLY",
      authorType: "STAFF",
      authorUserId: manager.id,
      authorName: "Camille Laurent",
      body: "Défaut conforme au lot LTB-042-B. Stock de remplacement disponible à l'entrepôt de Lyon.",
      createdAt: new Date("2026-12-05T10:02:00Z"),
    },
  ]);

  // Audit events for claim0148 (exact match to Stitch mockup)
  await db.insert(schema.auditEvents).values([
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      actorType: "CLIENT",
      actorName: "Claire Moreau",
      actorRole: "CLIENT",
      action: "Dossier soumis via portail",
      clientVisible: true,
      entityType: "claim",
      entityId: claim0148.id,
      createdAt: new Date("2026-12-05T09:14:00Z"),
    },
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      actorType: "SYSTEM",
      actorName: "Système",
      action: "Preuve scannée (saine)",
      clientVisible: true,
      entityType: "attachment",
      entityId: "demo-interrupteur-socle",
      createdAt: new Date("2026-12-05T09:15:00Z"),
    },
    {
      organizationId: org1.id,
      claimId: claim0148.id,
      actorType: "STAFF",
      actorUserId: manager.id,
      actorName: "Camille Laurent",
      actorRole: "SAV_MANAGER",
      action: "Note interne ajoutée",
      clientVisible: false,
      entityType: "message",
      entityId: claim0148.id,
      createdAt: new Date("2026-12-05T10:02:00Z"),
    },
  ]);

  // Demo tracking link token for Claire Moreau
  const demoTrackHash = crypto.createHash("sha256").update("demo-track-sav-2026-0148").digest("hex");
  await db.insert(schema.portalAccessTokens).values({
    organizationId: org1.id,
    claimId: claim0148.id,
    orderId: order4821.id,
    email: claire.email,
    scope: "CLAIM_TRACKING",
    tokenHash: demoTrackHash,
    expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
  });

  // Integration connection status
  await db.insert(schema.integrationConnections).values([
    {
      organizationId: org1.id,
      provider: "SHOPIFY",
      status: "CONNECTED",
      storeDomain: "atelier-lumiere.myshopify.com",
      lastSyncAt: new Date("2026-12-07T07:30:00Z"),
    },
    {
      organizationId: org1.id,
      provider: "CSV",
      status: "CONNECTED",
      lastSyncAt: new Date("2026-12-06T18:00:00Z"),
    },
  ]);

  // Privacy-safe analytics events
  await db.insert(schema.analyticsEvents).values([
    { organizationId: org1.id, eventName: "claim_created", claimId: claim0148.id, productId: prodLamp.id, actorRole: "CLIENT" },
    { organizationId: org1.id, eventName: "claim_created", claimId: claim0149.id, productId: prodCarafe.id, actorRole: "CLIENT" },
    { organizationId: org1.id, eventName: "claim_created", claimId: claim0145.id, productId: prodKettle.id, actorRole: "CLIENT" },
    { organizationId: org1.id, eventName: "claim_resolved", claimId: claim0142.id, productId: prodLamp.id, actorRole: "AGENT" },
  ]);
}
