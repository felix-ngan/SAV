export type ClaimStatus =
  | "SUBMITTED"
  | "NEEDS_INFO"
  | "UNDER_REVIEW"
  | "DECIDED"
  | "IN_EXECUTION"
  | "RESOLVED"
  | "DORMANT"
  | "REOPENED";

export type ClaimCategory =
  | "LEGAL_WARRANTY"
  | "COMMERCIAL_WARRANTY"
  | "CONVENIENCE_RETURN"
  | "GOODWILL"
  | "PAID_REPAIR"
  | "SAFETY_ESCALATION";

export type DecisionStatus =
  | "NONE"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "REVISION_REQUESTED";

export type ExecutionStatus =
  | "NOT_STARTED"
  | "RETURN_AUTHORIZED"
  | "PARCEL_RECEIVED"
  | "DIAGNOSTIC_DONE"
  | "REPLACEMENT_SHIPPED"
  | "REFUND_DECLARED"
  | "REFUND_CONFIRMED"
  | "REPAIR_COMPLETED"
  | "VERIFICATION_NEEDED";

export type DecisionType =
  | "REPAIR"
  | "REPLACEMENT"
  | "REFUND"
  | "GOODWILL"
  | "PAID_REPAIR_QUOTE"
  | "REJECT";

export type ResolutionActionType =
  | "RETURN_AUTHORIZATION"
  | "RECEIPT"
  | "DIAGNOSTIC"
  | "REPAIR_INTERVENTION"
  | "REPLACEMENT_SHIPMENT"
  | "REFUND_EXECUTION"
  | "ADDRESS_CHANGE_VERIFICATION";

export type ResolutionSource = "AGENT_DECLARED" | "CONNECTOR_CONFIRMED";

export type CostType = "SHIPPING" | "PARTS" | "LABOR_ESTIMATED" | "REPLACEMENT" | "REFUNDED";

export class DomainError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = "DomainError";
  }
}
