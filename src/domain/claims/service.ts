import { and, count, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { withOrgTransaction } from "@/infrastructure/db/client";
import * as schema from "@/infrastructure/db/schema";
import { createClaimTrackingToken } from "@/infrastructure/auth/portal-auth";
import { requiresSecondApproval, type StaffRole } from "@/domain/auth/rbac";
import { evaluatePlanQuotas } from "@/domain/billing/plans";
import {
  computeElapsedMinutes,
  deriveExecutionStatusFromAction,
  getRequiredExecutionProofForDecision,
} from "./lifecycle";
import { evaluateWarrantyPolicy } from "./policies";
import {
  DomainError,
  type ClaimCategory,
  type CostType,
  type DecisionType,
  type ResolutionActionType,
  type ResolutionSource,
} from "./types";

export interface CreateClaimInput {
  organizationId: string;
  idempotencyKey?: string;
  orderId?: string | null;
  orderLineId?: string | null;
  quantityClaimed: number;
  customerEmail: string;
  customerName: string;
  productNameFallback?: string;
  skuFallback?: string;
  manualOrderReference?: string;
  claimCategory: ClaimCategory;
  defectMotif: string;
  problemDescription: string;
  safetyFlag?: boolean;
  actorType: "CLIENT" | "STAFF";
  actorUserId?: string;
  actorName: string;
  actorRole?: string;
}

export async function createClaim(input: CreateClaimInput) {
  if (input.quantityClaimed < 1) {
    throw new DomainError("INVALID_QUANTITY", 400, "La quantité réclamée doit être au moins égale à 1.");
  }

  return withOrgTransaction(input.organizationId, async (tx) => {
    // SAV-02: Idempotency check inside transaction
    if (input.idempotencyKey) {
      const [existing] = await tx
        .select()
        .from(schema.claims)
        .where(
          and(
            eq(schema.claims.organizationId, input.organizationId),
            eq(schema.claims.idempotencyKey, input.idempotencyKey)
          )
        )
        .limit(1);

      if (existing) {
        return { claim: existing, deduplicated: true, trackingToken: null };
      }
    }

    // US-12: Monthly new-claim quota check (open claims remain untouched)
    const [org] = await tx
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, input.organizationId))
      .limit(1);

    if (!org) {
      throw new DomainError("ORG_NOT_FOUND", 404, "Organisation introuvable.");
    }

    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const [monthlyCountRow] = await tx
      .select({ total: count() })
      .from(schema.claims)
      .where(
        and(
          eq(schema.claims.organizationId, input.organizationId),
          gte(schema.claims.createdAt, startOfMonth)
        )
      );

    const quota = evaluatePlanQuotas({
      tier: org.planTier,
      newClaimsThisMonth: monthlyCountRow?.total ?? 0,
      activeAgents: 1,
      storageUsedBytes: 0,
      quotaExtensionApproved: org.quotaExtensionApproved,
    });

    if (quota.newClaimBlocked) {
      throw new DomainError(
        "QUOTA_EXCEEDED",
        402,
        `Quota mensuel de ${quota.plan.maxNewClaimsPerMonth} nouveaux dossiers atteint pour l'offre ${quota.plan.label}. Les dossiers ouverts restent traitables ; activez une extension approuvée dans Paramètres.`
      );
    }

    let resolvedOrder: typeof schema.orders.$inferSelect | null = null;
    let resolvedOrderLine: typeof schema.orderLines.$inferSelect | null = null;
    let resolvedProduct: typeof schema.products.$inferSelect | null = null;
    let resolvedCustomerId: string | null = null;

    if (input.orderId) {
      const [order] = await tx
        .select()
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.organizationId, input.organizationId),
            eq(schema.orders.id, input.orderId)
          )
        )
        .limit(1);

      if (!order) {
        throw new DomainError("ORDER_NOT_FOUND", 404, "Commande introuvable dans cette organisation.");
      }
      resolvedOrder = order;
      resolvedCustomerId = order.customerId;

      if (input.orderLineId) {
        // Lock the order line row to guarantee SAV-04 under concurrency
        await tx.execute(
          sql`SELECT id FROM order_lines WHERE id = ${input.orderLineId} AND organization_id = ${input.organizationId} FOR UPDATE`
        );

        const [line] = await tx
          .select()
          .from(schema.orderLines)
          .where(
            and(
              eq(schema.orderLines.organizationId, input.organizationId),
              eq(schema.orderLines.id, input.orderLineId),
              eq(schema.orderLines.orderId, order.id)
            )
          )
          .limit(1);

        if (!line) {
          throw new DomainError("ORDER_LINE_NOT_FOUND", 404, "Ligne de commande introuvable.");
        }

        // SAV-04: Validate partial return quantity against remaining available quantity on line
        const existingItems = await tx
          .select({
            qty: schema.claimItems.quantityClaimed,
            decisionStatus: schema.claims.decisionStatus,
          })
          .from(schema.claimItems)
          .innerJoin(schema.claims, eq(schema.claims.id, schema.claimItems.claimId))
          .where(
            and(
              eq(schema.claimItems.organizationId, input.organizationId),
              eq(schema.claimItems.orderLineId, line.id),
              ne(schema.claims.decisionStatus, "REJECTED")
            )
          );

        const alreadyClaimed = existingItems.reduce((sum, item) => sum + item.qty, 0);
        const available = line.quantity - alreadyClaimed;
        if (input.quantityClaimed > available) {
          throw new DomainError(
            "QUANTITY_EXCEEDS_AVAILABLE",
            422,
            `Quantité demandée (${input.quantityClaimed}) supérieure à la quantité disponible sur cette ligne de commande (${Math.max(0, available)}/${line.quantity}).`
          );
        }

        resolvedOrderLine = line;
        const [prod] = await tx
          .select()
          .from(schema.products)
          .where(
            and(
              eq(schema.products.organizationId, input.organizationId),
              eq(schema.products.id, line.productId)
            )
          )
          .limit(1);
        resolvedProduct = prod ?? null;
      }
    }

    // Select active policy version & lock it so it becomes immutable once referenced
    const [policy] = await tx
      .select()
      .from(schema.policyVersions)
      .where(
        and(
          eq(schema.policyVersions.organizationId, input.organizationId),
          eq(schema.policyVersions.isActive, true)
        )
      )
      .orderBy(desc(schema.policyVersions.createdAt))
      .limit(1);

    if (policy && !policy.lockedAt) {
      await tx
        .update(schema.policyVersions)
        .set({ lockedAt: new Date() })
        .where(eq(schema.policyVersions.id, policy.id));
    }

    const [totalOrgClaims] = await tx
      .select({ total: count() })
      .from(schema.claims)
      .where(eq(schema.claims.organizationId, input.organizationId));

    const seq = 150 + (totalOrgClaims?.total ?? 0);
    const year = new Date().getUTCFullYear();
    const claimNumber = `SAV-${year}-${String(seq).padStart(4, "0")}`;
    const isSafety = Boolean(input.safetyFlag) || input.claimCategory === "SAFETY_ESCALATION";

    // Auto-assign safety escalations to a SAV_MANAGER if present
    let assignedManagerId: string | null = null;
    if (isSafety) {
      const [mgr] = await tx
        .select()
        .from(schema.memberships)
        .where(
          and(
            eq(schema.memberships.organizationId, input.organizationId),
            inArray(schema.memberships.role, ["SAV_MANAGER", "OWNER"]),
            eq(schema.memberships.status, "ACTIVE")
          )
        )
        .limit(1);
      assignedManagerId = mgr?.userId ?? null;
    }

    const [claim] = await tx
      .insert(schema.claims)
      .values({
        organizationId: input.organizationId,
        claimNumber,
        orderId: resolvedOrder?.id ?? null,
        customerId: resolvedCustomerId,
        customerEmailSnapshot: input.customerEmail.trim().toLowerCase(),
        customerNameSnapshot: input.customerName.trim(),
        status: "SUBMITTED",
        claimCategory: isSafety ? "SAFETY_ESCALATION" : input.claimCategory,
        decisionStatus: "NONE",
        executionStatus: "NOT_STARTED",
        priority: isSafety ? "URGENT" : "NORMAL",
        nextActor: isSafety ? "MANAGER" : "AGENT",
        nextAction: isSafety
          ? "Escalade sécurité produit — revue humaine immédiate"
          : resolvedOrder
            ? "Qualifier la réclamation et vérifier les preuves"
            : "Vérifier manuellement la référence de commande",
        assignedToUserId: assignedManagerId,
        defectMotif: input.defectMotif.trim(),
        problemDescription: input.problemDescription.trim(),
        safetyFlag: isSafety,
        manualOrderReview: !resolvedOrder,
        manualOrderReference: input.manualOrderReference ?? null,
        policyVersionId: policy?.id ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
      })
      .returning();

    await tx.insert(schema.claimItems).values({
      organizationId: input.organizationId,
      claimId: claim.id,
      orderLineId: resolvedOrderLine?.id ?? null,
      productId: resolvedProduct?.id ?? null,
      productNameSnapshot: resolvedProduct?.name ?? input.productNameFallback ?? "Article à vérifier",
      skuSnapshot: resolvedProduct?.sku ?? input.skuFallback ?? "N/A",
      quantityClaimed: input.quantityClaimed,
      originalProductInstanceId: resolvedOrderLine?.productInstanceId ?? null,
    });

    // SAV-03: Automatic warranty policy assessment (never auto-refuses legal rights)
    if (policy && resolvedOrder) {
      const evaluation = evaluateWarrantyPolicy({
        purchasedAt: resolvedOrder.purchasedAt,
        deliveredAt: resolvedOrder.deliveredAt,
        evaluatedAt: new Date(),
        commercialDurationMonths: policy.commercialDurationMonths,
        countryCode: resolvedOrder.countryOfSale,
        legalWarrantyNote: policy.legalWarrantyNote,
        hasSerialNumber: resolvedProduct?.hasSerialNumber ?? false,
        serialNumberProvided: null,
        proofOfPurchaseProvided: true,
      });

      await tx.insert(schema.assessments).values({
        organizationId: input.organizationId,
        claimId: claim.id,
        policyVersionId: policy.id,
        commercialWarrantyExpired: evaluation.commercialWarrantyExpired,
        legalWarrantyNote: evaluation.legalWarrantyNote,
        requiresHumanReview: evaluation.requiresHumanReview,
        summary: evaluation.summary,
      });
    }

    await tx.insert(schema.messages).values({
      organizationId: input.organizationId,
      claimId: claim.id,
      audience: "CLIENT_VISIBLE",
      authorType: input.actorType === "CLIENT" ? "CLIENT" : "STAFF",
      authorUserId: input.actorUserId ?? null,
      authorName:
        input.actorType === "CLIENT" ? `${input.actorName} (Client · Portail)` : input.actorName,
      body: input.problemDescription.trim(),
    });

    const trackingToken = await createClaimTrackingToken({
      organizationId: input.organizationId,
      claimId: claim.id,
      orderId: resolvedOrder?.id ?? null,
      email: input.customerEmail,
      tx,
    });

    await tx.insert(schema.auditEvents).values({
      organizationId: input.organizationId,
      claimId: claim.id,
      actorType: input.actorType,
      actorUserId: input.actorUserId ?? null,
      actorName: input.actorName,
      actorRole: input.actorRole ?? (input.actorType === "CLIENT" ? "CLIENT" : null),
      action: isSafety
        ? "Dossier soumis avec alerte sécurité produit (escalade humaine)"
        : "Dossier soumis via portail",
      clientVisible: true,
      entityType: "claim",
      entityId: claim.id,
      afterJson: {
        claimNumber: claim.claimNumber,
        status: claim.status,
        quantityClaimed: input.quantityClaimed,
      },
    });

    // Transactional Outbox in the EXACT same DB transaction (Product Book p. 12)
    await tx.insert(schema.outboxEvents).values({
      organizationId: input.organizationId,
      eventType: "CLAIM_CREATED_CONFIRMATION",
      recipientEmail: input.customerEmail.trim().toLowerCase(),
      subject: `[${org.name}] Confirmation de votre dossier ${claim.claimNumber}`,
      payloadJson: {
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        indicativeSlaHours: org.indicativeSlaHours,
        trackingPath: `/portal/track/${trackingToken}`,
      },
    });

    await tx.insert(schema.analyticsEvents).values({
      organizationId: input.organizationId,
      eventName: "claim_created",
      claimId: claim.id,
      productId: resolvedProduct?.id ?? null,
      actorRole: input.actorType === "CLIENT" ? "CLIENT" : input.actorRole ?? "AGENT",
    });

    return { claim, deduplicated: false, trackingToken };
  });
}

export async function recordDecision(params: {
  organizationId: string;
  claimId: string;
  expectedVersion: number;
  decisionType: DecisionType;
  outcome: "APPROVED" | "REJECTED";
  amount: number | null;
  currency: string;
  justification: string;
  elementsExamined: string;
  actorUserId: string;
  actorName: string;
  actorRole: StaffRole;
  decisionCeiling: string | null;
  orgDualValidationThreshold: string;
}) {
  if (!params.justification.trim() || !params.elementsExamined.trim()) {
    throw new DomainError(
      "JUSTIFICATION_REQUIRED",
      400,
      "Une justification et les éléments examinés sont obligatoires pour toute décision."
    );
  }

  const normalizedOutcome = params.decisionType === "REJECT" ? "REJECTED" : params.outcome;
  if (params.decisionType !== "REJECT" && normalizedOutcome === "REJECTED") {
    throw new DomainError(
      "INVALID_DECISION_OUTCOME",
      400,
      "Pour un refus, utilisez le type de décision REJECT."
    );
  }

  return withOrgTransaction(params.organizationId, async (tx) => {
    // SAV-07: Lock the claim row and enforce optimistic concurrency version
    await tx.execute(
      sql`SELECT id FROM claims WHERE id = ${params.claimId} AND organization_id = ${params.organizationId} FOR UPDATE`
    );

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

    if (claim.version !== params.expectedVersion) {
      throw new DomainError(
        "CONCURRENT_MODIFICATION",
        409,
        `Conflit de version détecté (version attendue ${params.expectedVersion}, actuelle ${claim.version}). Actualisez le dossier avant de valider.`
      );
    }

    const previousDecisions = await tx
      .select()
      .from(schema.decisions)
      .where(
        and(
          eq(schema.decisions.organizationId, params.organizationId),
          eq(schema.decisions.claimId, claim.id)
        )
      )
      .orderBy(desc(schema.decisions.versionNo));

    const lastDecision = previousDecisions[0] ?? null;

    const [orgRow] = await tx
      .select({ defaultCurrency: schema.organizations.defaultCurrency })
      .from(schema.organizations)
      .where(eq(schema.organizations.id, params.organizationId))
      .limit(1);

    const needsSecondApproval =
      normalizedOutcome === "APPROVED" &&
      requiresSecondApproval({
        role: params.actorRole,
        decisionCeiling: params.decisionCeiling,
        orgDualValidationThreshold: params.orgDualValidationThreshold,
        amount: params.amount,
        currency: params.currency,
        orgCurrency: orgRow?.defaultCurrency ?? "EUR",
      });

    const approvalState = needsSecondApproval ? "PENDING_SECOND_APPROVAL" : "FINAL";

    // SAV-08: Always append a new decision version preserving author, motif & replacesDecisionId
    const [decision] = await tx
      .insert(schema.decisions)
      .values({
        organizationId: params.organizationId,
        claimId: claim.id,
        versionNo: (lastDecision?.versionNo ?? 0) + 1,
        decisionType: params.decisionType,
        outcome: params.outcome,
        amount: params.amount !== null ? params.amount.toFixed(2) : null,
        currency: params.currency,
        justification: params.justification.trim(),
        elementsExamined: params.elementsExamined.trim(),
        approvalState,
        decidedByUserId: params.actorUserId,
        replacesDecisionId: lastDecision?.id ?? null,
      })
      .returning();

    const nextDecisionStatus = needsSecondApproval
      ? "PENDING_APPROVAL"
      : params.outcome === "APPROVED"
        ? "APPROVED"
        : "REJECTED";

    const nextClaimStatus = needsSecondApproval
      ? "UNDER_REVIEW"
      : params.outcome === "APPROVED"
        ? "IN_EXECUTION"
        : "DECIDED";

    const nextActor = needsSecondApproval
      ? "MANAGER"
      : params.outcome === "REJECTED"
        ? "CLIENT"
        : params.decisionType === "REPLACEMENT"
          ? "WAREHOUSE"
          : params.decisionType === "REPAIR" || params.decisionType === "PAID_REPAIR_QUOTE"
            ? "REPAIRER"
            : "AGENT";

    const nextAction = needsSecondApproval
      ? "Seconde validation requise (montant au-delà du seuil)"
      : params.outcome === "REJECTED"
        ? "Décision de refus motivé notifiée (voie de révision ouverte)"
        : `Exécuter la solution approuvée (${params.decisionType}) et enregistrer la preuve`;

    const now = new Date();
    const [updatedClaim] = await tx
      .update(schema.claims)
      .set({
        status: nextClaimStatus,
        decisionStatus: nextDecisionStatus,
        nextActor,
        nextAction,
        firstUsefulResponseAt: claim.firstUsefulResponseAt ?? now,
        version: claim.version + 1,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.claims.id, claim.id),
          eq(schema.claims.organizationId, params.organizationId),
          eq(schema.claims.version, params.expectedVersion)
        )
      )
      .returning();

    if (!updatedClaim) {
      throw new DomainError(
        "CONCURRENT_MODIFICATION",
        409,
        "Le dossier a été modifié simultanément par un autre agent."
      );
    }

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: claim.id,
      actorType: "STAFF",
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: lastDecision
        ? `Décision modifiée (v${decision.versionNo}) : ${params.decisionType}`
        : needsSecondApproval
          ? `Décision proposée (double validation requise) : ${params.decisionType}`
          : `Décision enregistrée : ${params.decisionType} (${params.outcome})`,
      clientVisible: !needsSecondApproval,
      entityType: "decision",
      entityId: decision.id,
      beforeJson: lastDecision
        ? {
            decisionId: lastDecision.id,
            decisionType: lastDecision.decisionType,
            outcome: lastDecision.outcome,
            amount: lastDecision.amount,
          }
        : null,
      afterJson: {
        decisionId: decision.id,
        decisionType: decision.decisionType,
        outcome: decision.outcome,
        amount: decision.amount,
        currency: decision.currency,
        justification: decision.justification,
        approvalState,
      },
    });

    if (!needsSecondApproval) {
      await tx.insert(schema.outboxEvents).values({
        organizationId: params.organizationId,
        eventType: "DECISION_NOTIFIED",
        recipientEmail: claim.customerEmailSnapshot,
        subject: `Mise à jour de votre dossier ${claim.claimNumber}`,
        payloadJson: {
          claimId: claim.id,
          claimNumber: claim.claimNumber,
          decisionType: decision.decisionType,
          outcome: decision.outcome,
        },
      });
    }

    await tx.insert(schema.analyticsEvents).values({
      organizationId: params.organizationId,
      eventName: "decision_recorded",
      claimId: claim.id,
      actorRole: params.actorRole,
    });

    return { claim: updatedClaim, decision, needsSecondApproval };
  });
}

export async function approvePendingDecision(params: {
  organizationId: string;
  claimId: string;
  decisionId: string;
  expectedVersion: number;
  approverUserId: string;
  approverName: string;
  approverRole: StaffRole;
}) {
  return withOrgTransaction(params.organizationId, async (tx) => {
    await tx.execute(
      sql`SELECT id FROM claims WHERE id = ${params.claimId} AND organization_id = ${params.organizationId} FOR UPDATE`
    );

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

    if (!claim) throw new DomainError("CLAIM_NOT_FOUND", 404, "Dossier introuvable.");
    if (claim.version !== params.expectedVersion) {
      throw new DomainError("CONCURRENT_MODIFICATION", 409, "Conflit de version sur le dossier.");
    }

    const [decision] = await tx
      .select()
      .from(schema.decisions)
      .where(
        and(
          eq(schema.decisions.id, params.decisionId),
          eq(schema.decisions.claimId, claim.id),
          eq(schema.decisions.organizationId, params.organizationId)
        )
      )
      .limit(1);

    if (!decision || decision.approvalState !== "PENDING_SECOND_APPROVAL") {
      throw new DomainError(
        "INVALID_DECISION_STATE",
        422,
        "Aucune décision en attente de double validation."
      );
    }

    if (decision.decidedByUserId === params.approverUserId && params.approverRole !== "OWNER") {
      throw new DomainError(
        "SELF_APPROVAL_FORBIDDEN",
        403,
        "La seconde validation doit être effectuée par un autre responsable autorisé."
      );
    }

    const [updatedDecision] = await tx
      .update(schema.decisions)
      .set({
        approvalState: "FINAL",
        secondApproverUserId: params.approverUserId,
      })
      .where(eq(schema.decisions.id, decision.id))
      .returning();

    const [updatedClaim] = await tx
      .update(schema.claims)
      .set({
        status: "IN_EXECUTION",
        decisionStatus: "APPROVED",
        nextActor: decision.decisionType === "REPLACEMENT" ? "WAREHOUSE" : "AGENT",
        nextAction: `Double validation approuvée — exécuter ${decision.decisionType}`,
        version: claim.version + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.claims.id, claim.id),
          eq(schema.claims.version, params.expectedVersion)
        )
      )
      .returning();

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: claim.id,
      actorType: "STAFF",
      actorUserId: params.approverUserId,
      actorName: params.approverName,
      actorRole: params.approverRole,
      action: "Seconde validation approuvée",
      clientVisible: true,
      entityType: "decision",
      entityId: decision.id,
      afterJson: { approvalState: "FINAL", secondApproverUserId: params.approverUserId },
    });

    return { claim: updatedClaim, decision: updatedDecision };
  });
}

export async function recordResolutionAction(params: {
  organizationId: string;
  claimId: string;
  actionType: ResolutionActionType;
  source: ResolutionSource;
  externalRef?: string | null;
  proofSummary: string;
  trackingNumber?: string | null;
  amount?: number | null;
  currency?: string | null;
  replacementSerialNumber?: string | null;
  actorUserId?: string;
  actorName: string;
  actorRole?: string;
}) {
  return withOrgTransaction(params.organizationId, async (tx) => {
    await tx.execute(
      sql`SELECT id FROM claims WHERE id = ${params.claimId} AND organization_id = ${params.organizationId} FOR UPDATE`
    );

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

    if (!claim) throw new DomainError("CLAIM_NOT_FOUND", 404, "Dossier introuvable.");

    // Review Focus #4: Address change after replacement approval blocks shipment until re-verified
    if (
      params.actionType === "REPLACEMENT_SHIPMENT" &&
      claim.shippingAddressChanged &&
      !claim.shippingAddressVerifiedAt
    ) {
      throw new DomainError(
        "ADDRESS_REVERIFICATION_REQUIRED",
        422,
        "L'adresse de livraison a été modifiée après approbation du remplacement : une nouvelle vérification d'adresse est obligatoire avant l'expédition."
      );
    }

    // Deduplicate external operation ref (Product Book p. 9)
    const normalizedRef = params.externalRef?.trim() || null;
    if (normalizedRef) {
      const [existingRef] = await tx
        .select()
        .from(schema.resolutionActions)
        .where(
          and(
            eq(schema.resolutionActions.organizationId, params.organizationId),
            eq(schema.resolutionActions.actionType, params.actionType),
            eq(schema.resolutionActions.externalRef, normalizedRef)
          )
        )
        .limit(1);

      if (existingRef) {
        return { claim, action: existingRef, deduplicated: true };
      }
    }

    const [latestDecision] = await tx
      .select()
      .from(schema.decisions)
      .where(
        and(
          eq(schema.decisions.organizationId, params.organizationId),
          eq(schema.decisions.claimId, claim.id),
          eq(schema.decisions.approvalState, "FINAL")
        )
      )
      .orderBy(desc(schema.decisions.versionNo))
      .limit(1);

    const [action] = await tx
      .insert(schema.resolutionActions)
      .values({
        organizationId: params.organizationId,
        claimId: claim.id,
        decisionId: latestDecision?.id ?? null,
        actionType: params.actionType,
        source: params.source,
        externalRef: normalizedRef,
        proofSummary: params.proofSummary.trim(),
        trackingNumber: params.trackingNumber?.trim() || null,
        amount: params.amount !== null && params.amount !== undefined ? params.amount.toFixed(2) : null,
        currency: params.currency ?? null,
        createdByUserId: params.actorUserId ?? null,
      })
      .returning();

    // Link replacement product instance while preserving original instance history (Product Book p. 9)
    if (params.actionType === "REPLACEMENT_SHIPMENT") {
      const [item] = await tx
        .select()
        .from(schema.claimItems)
        .where(eq(schema.claimItems.claimId, claim.id))
        .limit(1);

      if (item && item.productId) {
        const [replacementInst] = await tx
          .insert(schema.productInstances)
          .values({
            organizationId: params.organizationId,
            productId: item.productId,
            serialNumber: params.replacementSerialNumber?.trim() || null,
            status: "ACTIVE",
          })
          .returning();

        await tx
          .update(schema.claimItems)
          .set({ replacementProductInstanceId: replacementInst.id })
          .where(eq(schema.claimItems.id, item.id));

        if (item.originalProductInstanceId) {
          await tx
            .update(schema.productInstances)
            .set({ status: "REPLACED", replacedByInstanceId: replacementInst.id })
            .where(eq(schema.productInstances.id, item.originalProductInstanceId));
        }
      }
    }

    const now = new Date();
    const nextExecutionStatus =
      params.actionType === "ADDRESS_CHANGE_VERIFICATION"
        ? claim.executionStatus
        : deriveExecutionStatusFromAction(params.actionType, params.source);

    const [updatedClaim] = await tx
      .update(schema.claims)
      .set({
        executionStatus: nextExecutionStatus,
        shippingAddressVerifiedAt:
          params.actionType === "ADDRESS_CHANGE_VERIFICATION"
            ? now
            : claim.shippingAddressVerifiedAt,
        nextAction:
          params.actionType === "ADDRESS_CHANGE_VERIFICATION"
            ? "Adresse vérifiée — procéder à l'expédition du remplacement"
            : `Étape d'exécution enregistrée : ${params.actionType}`,
        version: claim.version + 1,
        updatedAt: now,
      })
      .where(eq(schema.claims.id, claim.id))
      .returning();

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: claim.id,
      actorType: params.source === "CONNECTOR_CONFIRMED" ? "CONNECTOR" : "STAFF",
      actorUserId: params.actorUserId ?? null,
      actorName: params.actorName,
      actorRole: params.actorRole ?? null,
      action: `Exécution enregistrée : ${params.actionType} (${params.source})`,
      clientVisible: true,
      entityType: "resolution_action",
      entityId: action.id,
      afterJson: {
        actionType: action.actionType,
        source: action.source,
        externalRef: action.externalRef,
        proofSummary: action.proofSummary,
      },
    });

    await tx.insert(schema.analyticsEvents).values({
      organizationId: params.organizationId,
      eventName: "execution_recorded",
      claimId: claim.id,
      actorRole: params.actorRole ?? "AGENT",
    });

    return { claim: updatedClaim, action, deduplicated: false };
  });
}

/**
 * SAV-06: Transition to RESOLVED strictly requires the execution proof
 * matching the approved decision type.
 */
export async function resolveClaim(params: {
  organizationId: string;
  claimId: string;
  actorUserId: string;
  actorName: string;
  actorRole: StaffRole;
}) {
  return withOrgTransaction(params.organizationId, async (tx) => {
    await tx.execute(
      sql`SELECT id FROM claims WHERE id = ${params.claimId} AND organization_id = ${params.organizationId} FOR UPDATE`
    );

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

    if (!claim) throw new DomainError("CLAIM_NOT_FOUND", 404, "Dossier introuvable.");

    const [latestDecision] = await tx
      .select()
      .from(schema.decisions)
      .where(
        and(
          eq(schema.decisions.organizationId, params.organizationId),
          eq(schema.decisions.claimId, claim.id),
          eq(schema.decisions.approvalState, "FINAL")
        )
      )
      .orderBy(desc(schema.decisions.versionNo))
      .limit(1);

    if (!latestDecision) {
      throw new DomainError(
        "DECISION_REQUIRED",
        422,
        "Impossible de clôturer comme résolu sans une décision finale approuvée."
      );
    }

    const requiredProof =
      latestDecision.outcome === "APPROVED"
        ? getRequiredExecutionProofForDecision(latestDecision.decisionType as DecisionType)
        : null;

    if (
      latestDecision.outcome === "APPROVED" &&
      latestDecision.decisionType === "REPLACEMENT" &&
      claim.shippingAddressChanged &&
      !claim.shippingAddressVerifiedAt
    ) {
      throw new DomainError(
        "ADDRESS_REVERIFICATION_REQUIRED",
        422,
        "Impossible de clôturer le remplacement tant que le changement d'adresse n'est pas revérifié."
      );
    }

    if (requiredProof) {
      const [proof] = await tx
        .select()
        .from(schema.resolutionActions)
        .where(
          and(
            eq(schema.resolutionActions.organizationId, params.organizationId),
            eq(schema.resolutionActions.claimId, claim.id),
            eq(schema.resolutionActions.decisionId, latestDecision.id),
            eq(schema.resolutionActions.actionType, requiredProof)
          )
        )
        .limit(1);

      if (!proof) {
        throw new DomainError(
          "EXECUTION_PROOF_REQUIRED",
          422,
          `Preuve d'exécution (${requiredProof}) liée à la décision courante obligatoire avant de marquer ce dossier comme résolu.`
        );
      }
    }

    const [org] = await tx
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, params.organizationId))
      .limit(1);

    const now = new Date();
    const retentionDays = org?.retentionDays ?? 90;
    const retentionExpiresAt = new Date(now.getTime() + retentionDays * 24 * 60 * 60 * 1000);

    // Set attachment retention expiry (default 90 days after resolution, Product Book p. 13)
    await tx
      .update(schema.attachments)
      .set({ retentionExpiresAt })
      .where(
        and(
          eq(schema.attachments.organizationId, params.organizationId),
          eq(schema.attachments.claimId, claim.id)
        )
      );

    const [updatedClaim] = await tx
      .update(schema.claims)
      .set({
        status: "RESOLVED",
        nextAction: "Dossier résolu et clôturé",
        resolvedAt: now,
        version: claim.version + 1,
        updatedAt: now,
      })
      .where(eq(schema.claims.id, claim.id))
      .returning();

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: claim.id,
      actorType: "STAFF",
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: "Dossier clôturé comme résolu",
      clientVisible: true,
      entityType: "claim",
      entityId: claim.id,
      afterJson: {
        status: "RESOLVED",
        executionStatus: claim.executionStatus,
        retentionExpiresAt: retentionExpiresAt.toISOString(),
      },
    });

    await tx.insert(schema.outboxEvents).values({
      organizationId: params.organizationId,
      eventType: "CLAIM_RESOLVED",
      recipientEmail: claim.customerEmailSnapshot,
      subject: `Votre dossier ${claim.claimNumber} est résolu`,
      payloadJson: {
        claimId: claim.id,
        claimNumber: claim.claimNumber,
      },
    });

    await tx.insert(schema.analyticsEvents).values({
      organizationId: params.organizationId,
      eventName: "claim_resolved",
      claimId: claim.id,
      actorRole: params.actorRole,
    });

    return updatedClaim;
  });
}

export async function reopenClaim(params: {
  organizationId: string;
  claimId: string;
  reason: string;
  actorUserId?: string;
  actorName: string;
  actorRole: string;
  actorType: "STAFF" | "CLIENT";
}) {
  if (!params.reason.trim()) {
    throw new DomainError("REASON_REQUIRED", 400, "Un motif de réouverture est obligatoire.");
  }

  return withOrgTransaction(params.organizationId, async (tx) => {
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

    if (!claim) throw new DomainError("CLAIM_NOT_FOUND", 404, "Dossier introuvable.");

    const now = new Date();
    // Preserve previous delays without erasing them (Product Book p. 9)
    const addedMinutes = computeElapsedMinutes(
      claim.createdAt,
      claim.resolvedAt ?? claim.dormantAt ?? now
    );

    const [updated] = await tx
      .update(schema.claims)
      .set({
        status: "REOPENED",
        nextActor: "AGENT",
        nextAction: "Nouvelle qualification suite à réouverture",
        reopenedCount: claim.reopenedCount + 1,
        accumulatedDelayMinutes: Math.max(claim.accumulatedDelayMinutes, addedMinutes),
        version: claim.version + 1,
        updatedAt: now,
      })
      .where(eq(schema.claims.id, claim.id))
      .returning();

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: claim.id,
      actorType: params.actorType,
      actorUserId: params.actorUserId ?? null,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: `Dossier réouvert : ${params.reason.trim()}`,
      clientVisible: true,
      entityType: "claim",
      entityId: claim.id,
      beforeJson: { status: claim.status, reopenedCount: claim.reopenedCount },
      afterJson: {
        status: "REOPENED",
        reopenedCount: updated.reopenedCount,
        accumulatedDelayMinutes: updated.accumulatedDelayMinutes,
      },
    });

    await tx.insert(schema.analyticsEvents).values({
      organizationId: params.organizationId,
      eventName: "claim_reopened",
      claimId: claim.id,
      actorRole: params.actorRole,
    });

    return updated;
  });
}

export async function markClaimDormant(params: {
  organizationId: string;
  claimId: string;
  actorUserId: string;
  actorName: string;
  actorRole: StaffRole;
}) {
  return withOrgTransaction(params.organizationId, async (tx) => {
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
    if (!claim) throw new DomainError("CLAIM_NOT_FOUND", 404, "Dossier introuvable.");

    const now = new Date();
    // Product Book p. 7 & 9: Dormant NEVER alters decisionStatus into an automatic rejection
    const [updated] = await tx
      .update(schema.claims)
      .set({
        status: "DORMANT",
        nextActor: "CLIENT",
        nextAction: "Dossier en sommeil — reprise possible à tout moment par le client",
        dormantAt: now,
        version: claim.version + 1,
        updatedAt: now,
      })
      .where(eq(schema.claims.id, claim.id))
      .returning();

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: claim.id,
      actorType: "STAFF",
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: "Dossier passé en état dormant (sans refus des droits)",
      clientVisible: true,
      entityType: "claim",
      entityId: claim.id,
    });

    return updated;
  });
}

export async function recordClaimCost(params: {
  organizationId: string;
  claimId: string;
  costType: CostType;
  kind: "DECLARED" | "CALCULATED";
  amount: number;
  currency: string;
  note?: string;
  actorUserId: string;
  actorName: string;
  actorRole: StaffRole;
}) {
  if (!Number.isFinite(params.amount) || params.amount < 0) {
    throw new DomainError("INVALID_AMOUNT", 400, "Montant de coût invalide.");
  }

  return withOrgTransaction(params.organizationId, async (tx) => {
    const [claim] = await tx
      .select({ id: schema.claims.id })
      .from(schema.claims)
      .where(
        and(
          eq(schema.claims.id, params.claimId),
          eq(schema.claims.organizationId, params.organizationId)
        )
      )
      .limit(1);

    if (!claim) {
      throw new DomainError("CLAIM_NOT_FOUND", 404, "Dossier introuvable dans cette organisation.");
    }

    const [cost] = await tx
      .insert(schema.claimCosts)
      .values({
        organizationId: params.organizationId,
        claimId: params.claimId,
        costType: params.costType,
        kind: params.kind,
        amount: params.amount.toFixed(2),
        currency: params.currency.toUpperCase(),
        note: params.note?.trim() || null,
        createdByUserId: params.actorUserId,
      })
      .returning();

    await tx.insert(schema.auditEvents).values({
      organizationId: params.organizationId,
      claimId: params.claimId,
      actorType: "STAFF",
      actorUserId: params.actorUserId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: `Coût enregistré (${params.costType} · ${params.kind})`,
      clientVisible: false,
      entityType: "claim_cost",
      entityId: cost.id,
      afterJson: { amount: cost.amount, currency: cost.currency, costType: cost.costType },
    });

    return cost;
  });
}
