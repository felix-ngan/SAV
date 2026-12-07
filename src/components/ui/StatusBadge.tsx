import React from "react";

type Variant =
  | "neutral"
  | "primary"
  | "success"
  | "warning"
  | "error"
  | "tertiary";

const VARIANT_CLASSES: Record<Variant, string> = {
  neutral: "bg-surface-container text-on-surface border border-outline-variant",
  primary: "bg-primary-container text-on-primary-container border border-primary/20",
  success: "bg-secondary-container text-on-secondary-container border border-secondary/20",
  warning: "bg-warning-container text-on-warning-container border border-warning/25",
  error: "bg-error-container text-on-error-container border border-error/25",
  tertiary: "bg-tertiary-container text-on-tertiary-container border border-tertiary/20",
};

export function StatusBadge({
  icon,
  label,
  variant = "neutral",
  className = "",
}: {
  icon: string;
  label: string;
  variant?: Variant;
  className?: string;
}) {
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-label-md font-body whitespace-nowrap ${VARIANT_CLASSES[variant]} ${className}`}
    >
      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
    </span>
  );
}

export function claimStatusMeta(status: string): { icon: string; variant: Variant } {
  switch (status) {
    case "SUBMITTED":
      return { icon: "mark_email_unread", variant: "neutral" };
    case "NEEDS_INFO":
      return { icon: "pending_actions", variant: "warning" };
    case "UNDER_REVIEW":
      return { icon: "hourglass_top", variant: "neutral" };
    case "DECIDED":
      return { icon: "gavel", variant: "primary" };
    case "IN_EXECUTION":
      return { icon: "local_shipping", variant: "tertiary" };
    case "RESOLVED":
      return { icon: "verified", variant: "success" };
    case "DORMANT":
      return { icon: "bedtime", variant: "neutral" };
    case "REOPENED":
      return { icon: "replay", variant: "warning" };
    default:
      return { icon: "info", variant: "neutral" };
  }
}

export function decisionStatusMeta(status: string): { icon: string; variant: Variant } {
  switch (status) {
    case "APPROVED":
      return { icon: "check_circle", variant: "success" };
    case "REJECTED":
      return { icon: "cancel", variant: "error" };
    case "PENDING_APPROVAL":
      return { icon: "approval", variant: "warning" };
    case "REVISION_REQUESTED":
      return { icon: "rate_review", variant: "warning" };
    default:
      return { icon: "schedule", variant: "neutral" };
  }
}

export function executionStatusMeta(status: string): { icon: string; variant: Variant } {
  switch (status) {
    case "REFUND_CONFIRMED":
    case "REPLACEMENT_SHIPPED":
    case "REPAIR_COMPLETED":
      return { icon: "task_alt", variant: "success" };
    case "REFUND_DECLARED":
    case "PARCEL_RECEIVED":
    case "RETURN_AUTHORIZED":
    case "DIAGNOSTIC_DONE":
      return { icon: "sync", variant: "tertiary" };
    case "VERIFICATION_NEEDED":
      return { icon: "warning", variant: "warning" };
    default:
      return { icon: "radio_button_unchecked", variant: "neutral" };
  }
}
