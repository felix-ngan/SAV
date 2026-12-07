export type PlanTier = "ESSENTIEL" | "EQUIPE" | "CROISSANCE";

export interface PlanDefinition {
  tier: PlanTier;
  label: string;
  monthlyPriceUsd: number;
  maxAgents: number;
  maxNewClaimsPerMonth: number;
  maxStorageGb: number;
}

export const PLAN_DEFINITIONS: Record<PlanTier, PlanDefinition> = {
  ESSENTIEL: {
    tier: "ESSENTIEL",
    label: "Essentiel",
    monthlyPriceUsd: 39,
    maxAgents: 2,
    maxNewClaimsPerMonth: 100,
    maxStorageGb: 5,
  },
  EQUIPE: {
    tier: "EQUIPE",
    label: "Équipe",
    monthlyPriceUsd: 99,
    maxAgents: 5,
    maxNewClaimsPerMonth: 500,
    maxStorageGb: 25,
  },
  CROISSANCE: {
    tier: "CROISSANCE",
    label: "Croissance",
    monthlyPriceUsd: 249,
    maxAgents: 10,
    maxNewClaimsPerMonth: 2000,
    maxStorageGb: 100,
  },
};

export function getPlanDefinition(tier: string): PlanDefinition {
  if (tier === "ESSENTIEL" || tier === "EQUIPE" || tier === "CROISSANCE") {
    return PLAN_DEFINITIONS[tier];
  }
  return PLAN_DEFINITIONS.EQUIPE;
}

export interface QuotaCheckResult {
  plan: PlanDefinition;
  newClaimsThisMonth: number;
  activeAgents: number;
  storageUsedBytes: number;
  warningThresholdReached: boolean;
  newClaimBlocked: boolean;
  existingClaimsAlwaysProcessable: true;
}

/**
 * Product Book p. 16 & US-12:
 * Quotas apply ONLY to creating new monthly claims (unless extension approved).
 * Already-open claims ALWAYS remain fully processable.
 */
export function evaluatePlanQuotas(params: {
  tier: string;
  newClaimsThisMonth: number;
  activeAgents: number;
  storageUsedBytes: number;
  quotaExtensionApproved: boolean;
}): QuotaCheckResult {
  const plan = getPlanDefinition(params.tier);
  const ratio = params.newClaimsThisMonth / plan.maxNewClaimsPerMonth;
  const warningThresholdReached = ratio >= 0.8;
  const newClaimBlocked =
    !params.quotaExtensionApproved && params.newClaimsThisMonth >= plan.maxNewClaimsPerMonth;

  return {
    plan,
    newClaimsThisMonth: params.newClaimsThisMonth,
    activeAgents: params.activeAgents,
    storageUsedBytes: params.storageUsedBytes,
    warningThresholdReached,
    newClaimBlocked,
    existingClaimsAlwaysProcessable: true,
  };
}
