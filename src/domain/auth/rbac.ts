export type StaffRole = "OWNER" | "SAV_MANAGER" | "AGENT" | "LOGISTICS" | "VIEWER";

export type Permission =
  | "claim:read"
  | "claim:create"
  | "claim:update"
  | "claim:assign"
  | "claim:message_client"
  | "claim:note_internal"
  | "claim:request_proof"
  | "claim:reopen"
  | "claim:dormant"
  | "decision:create"
  | "decision:second_approve"
  | "execution:record_logistics"
  | "execution:record_refund"
  | "execution:verify_address"
  | "execution:resolve"
  | "cost:record"
  | "attachment:upload"
  | "attachment:download"
  | "report:read"
  | "policy:manage"
  | "team:manage"
  | "integration:manage"
  | "data:export"
  | "data:purge"
  | "billing:manage"
  | "portal_token:revoke";

const ROLE_PERMISSIONS: Record<StaffRole, ReadonlySet<Permission>> = {
  OWNER: new Set<Permission>([
    "claim:read",
    "claim:create",
    "claim:update",
    "claim:assign",
    "claim:message_client",
    "claim:note_internal",
    "claim:request_proof",
    "claim:reopen",
    "claim:dormant",
    "decision:create",
    "decision:second_approve",
    "execution:record_logistics",
    "execution:record_refund",
    "execution:verify_address",
    "execution:resolve",
    "cost:record",
    "attachment:upload",
    "attachment:download",
    "report:read",
    "policy:manage",
    "team:manage",
    "integration:manage",
    "data:export",
    "data:purge",
    "billing:manage",
    "portal_token:revoke",
  ]),
  SAV_MANAGER: new Set<Permission>([
    "claim:read",
    "claim:create",
    "claim:update",
    "claim:assign",
    "claim:message_client",
    "claim:note_internal",
    "claim:request_proof",
    "claim:reopen",
    "claim:dormant",
    "decision:create",
    "decision:second_approve",
    "execution:record_logistics",
    "execution:record_refund",
    "execution:verify_address",
    "execution:resolve",
    "cost:record",
    "attachment:upload",
    "attachment:download",
    "report:read",
    "policy:manage",
    "team:manage",
    "integration:manage",
    "data:export",
    "data:purge",
    "portal_token:revoke",
  ]),
  AGENT: new Set<Permission>([
    "claim:read",
    "claim:create",
    "claim:update",
    "claim:message_client",
    "claim:note_internal",
    "claim:request_proof",
    "claim:reopen",
    "claim:dormant",
    "decision:create",
    "execution:record_logistics",
    "execution:record_refund",
    "execution:verify_address",
    "execution:resolve",
    "cost:record",
    "attachment:upload",
    "attachment:download",
    "report:read",
    "portal_token:revoke",
  ]),
  LOGISTICS: new Set<Permission>([
    "claim:read",
    "claim:note_internal",
    "execution:record_logistics",
    "cost:record",
    "attachment:upload",
    "attachment:download",
  ]),
  VIEWER: new Set<Permission>(["claim:read", "report:read"]),
};

export function hasPermission(role: StaffRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function isStaffRole(value: string): value is StaffRole {
  return (
    value === "OWNER" ||
    value === "SAV_MANAGER" ||
    value === "AGENT" ||
    value === "LOGISTICS" ||
    value === "VIEWER"
  );
}

export function requiresSecondApproval(params: {
  role: StaffRole;
  decisionCeiling: string | null;
  orgDualValidationThreshold: string;
  amount: number | null;
  currency?: string;
  orgCurrency?: string;
}): boolean {
  if (params.amount === null || params.amount <= 0) return false;
  // Never bypass dual approval when decision currency differs from organization's threshold currency
  if (
    params.currency &&
    params.orgCurrency &&
    params.currency.toUpperCase() !== params.orgCurrency.toUpperCase()
  ) {
    return true;
  }
  const orgThreshold = Number.parseFloat(params.orgDualValidationThreshold);
  if (Number.isFinite(orgThreshold) && params.amount > orgThreshold) {
    return true;
  }
  if (params.decisionCeiling !== null) {
    const ceiling = Number.parseFloat(params.decisionCeiling);
    if (Number.isFinite(ceiling) && params.amount > ceiling) {
      return true;
    }
  }
  return false;
}
