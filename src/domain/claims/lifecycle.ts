import type { ClaimStatus, DecisionType, ExecutionStatus, ResolutionActionType } from "./types";

const ALLOWED_TRANSITIONS: Record<ClaimStatus, ReadonlySet<ClaimStatus>> = {
  SUBMITTED: new Set(["NEEDS_INFO", "UNDER_REVIEW", "DORMANT"]),
  NEEDS_INFO: new Set(["UNDER_REVIEW", "DORMANT"]),
  UNDER_REVIEW: new Set(["NEEDS_INFO", "DECIDED", "DORMANT"]),
  DECIDED: new Set(["UNDER_REVIEW", "IN_EXECUTION", "RESOLVED", "REOPENED"]),
  IN_EXECUTION: new Set(["DECIDED", "RESOLVED", "DORMANT", "REOPENED"]),
  RESOLVED: new Set(["REOPENED"]),
  DORMANT: new Set(["REOPENED", "UNDER_REVIEW"]),
  REOPENED: new Set(["UNDER_REVIEW", "NEEDS_INFO", "DECIDED", "IN_EXECUTION"]),
};

export function canTransitionClaimStatus(from: ClaimStatus, to: ClaimStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

/**
 * SAV-06: Required execution proof type before a claim with an approved decision
 * can be marked RESOLVED.
 */
export function getRequiredExecutionProofForDecision(
  decisionType: DecisionType
): ResolutionActionType | null {
  switch (decisionType) {
    case "REFUND":
    case "GOODWILL":
      return "REFUND_EXECUTION";
    case "REPLACEMENT":
      return "REPLACEMENT_SHIPMENT";
    case "REPAIR":
    case "PAID_REPAIR_QUOTE":
      return "REPAIR_INTERVENTION";
    case "REJECT":
      return null;
  }
}

export function deriveExecutionStatusFromAction(
  actionType: ResolutionActionType,
  source: "AGENT_DECLARED" | "CONNECTOR_CONFIRMED"
): ExecutionStatus {
  switch (actionType) {
    case "RETURN_AUTHORIZATION":
      return "RETURN_AUTHORIZED";
    case "RECEIPT":
      return "PARCEL_RECEIVED";
    case "DIAGNOSTIC":
      return "DIAGNOSTIC_DONE";
    case "REPAIR_INTERVENTION":
      return "REPAIR_COMPLETED";
    case "REPLACEMENT_SHIPMENT":
      return "REPLACEMENT_SHIPPED";
    case "REFUND_EXECUTION":
      return source === "CONNECTOR_CONFIRMED" ? "REFUND_CONFIRMED" : "REFUND_DECLARED";
    case "ADDRESS_CHANGE_VERIFICATION":
      return "VERIFICATION_NEEDED";
  }
}

export function computeElapsedMinutes(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
}
