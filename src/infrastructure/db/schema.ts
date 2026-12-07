import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  numeric,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  defaultLocale: text("default_locale").notNull().default("fr"),
  defaultTimezone: text("default_timezone").notNull().default("Europe/Paris"),
  defaultCurrency: text("default_currency").notNull().default("EUR"),
  planTier: text("plan_tier").notNull().default("EQUIPE"),
  quotaExtensionApproved: boolean("quota_extension_approved").notNull().default(false),
  retentionDays: integer("retention_days").notNull().default(90),
  dualValidationThreshold: numeric("dual_validation_threshold", { precision: 12, scale: 2 })
    .notNull()
    .default("150.00"),
  indicativeSlaHours: integer("indicative_sla_hours").notNull().default(48),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  fullName: text("full_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  mfaEnabled: boolean("mfa_enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // OWNER | SAV_MANAGER | AGENT | LOGISTICS | VIEWER
    decisionCeiling: numeric("decision_ceiling", { precision: 12, scale: 2 }),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("memberships_org_user_uidx").on(t.organizationId, t.userId),
    index("memberships_org_role_idx").on(t.organizationId, t.role),
  ]
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)]
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone"),
    buyerType: text("buyer_type").notNull().default("B2C"), // B2C | B2B
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("customers_org_email_uidx").on(t.organizationId, t.email)]
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull().default("Accessoire maison"),
    hasSerialNumber: boolean("has_serial_number").notNull().default(false),
    unitsSoldPeriod: integer("units_sold_period"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("products_org_sku_uidx").on(t.organizationId, t.sku)]
);

export const productInstances = pgTable(
  "product_instances",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    serialNumber: text("serial_number"),
    batchCode: text("batch_code"),
    status: text("status").notNull().default("ACTIVE"), // ACTIVE | REPLACED | REPAIRED
    replacedByInstanceId: uuid("replaced_by_instance_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("product_instances_org_prod_idx").on(t.organizationId, t.productId)]
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    externalOrderId: text("external_order_id").notNull(),
    orderNumber: text("order_number").notNull(),
    countryOfSale: text("country_of_sale").notNull().default("FR"),
    seller: text("seller").notNull().default("Direct"),
    channel: text("channel").notNull().default("E-commerce"),
    buyerType: text("buyer_type").notNull().default("B2C"),
    currency: text("currency").notNull().default("EUR"),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 }).notNull(),
    status: text("status").notNull().default("FULFILLED"), // FULFILLED | CANCELLED | PARTIAL
    shippingAddressJson: jsonb("shipping_address_json"),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("orders_org_ext_uidx").on(t.organizationId, t.externalOrderId),
    index("orders_org_number_idx").on(t.organizationId, t.orderNumber),
  ]
);

export const orderLines = pgTable(
  "order_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    externalLineId: text("external_line_id"),
    quantity: integer("quantity").notNull(),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("EUR"),
    productInstanceId: uuid("product_instance_id").references(() => productInstances.id),
  },
  (t) => [index("order_lines_org_order_idx").on(t.organizationId, t.orderId)]
);

export const policyVersions = pgTable(
  "policy_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    versionLabel: text("version_label").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(), // LEGAL_WARRANTY | COMMERCIAL_WARRANTY | CONVENIENCE_RETURN | GOODWILL | PAID_REPAIR
    countryCode: text("country_code").notNull().default("FR"),
    commercialDurationMonths: integer("commercial_duration_months").notNull().default(24),
    legalWarrantyNote: text("legal_warranty_note").notNull(),
    rulesJson: jsonb("rules_json").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("policy_versions_org_active_idx").on(t.organizationId, t.isActive)]
);

export const claims = pgTable(
  "claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimNumber: text("claim_number").notNull(),
    orderId: uuid("order_id").references(() => orders.id),
    customerId: uuid("customer_id").references(() => customers.id),
    customerEmailSnapshot: text("customer_email_snapshot").notNull(),
    customerNameSnapshot: text("customer_name_snapshot").notNull(),
    status: text("status").notNull().default("SUBMITTED"),
    claimCategory: text("claim_category").notNull().default("COMMERCIAL_WARRANTY"),
    decisionStatus: text("decision_status").notNull().default("NONE"),
    executionStatus: text("execution_status").notNull().default("NOT_STARTED"),
    priority: text("priority").notNull().default("NORMAL"), // LOW | NORMAL | HIGH | URGENT
    nextActor: text("next_actor").notNull().default("AGENT"), // CLIENT | AGENT | WAREHOUSE | REPAIRER | MANAGER
    nextAction: text("next_action").notNull().default("Qualifier la demande"),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id),
    defectMotif: text("defect_motif").notNull(),
    problemDescription: text("problem_description").notNull(),
    safetyFlag: boolean("safety_flag").notNull().default(false),
    fraudReviewFlag: boolean("fraud_review_flag").notNull().default(false),
    manualOrderReview: boolean("manual_order_review").notNull().default(false),
    manualOrderReference: text("manual_order_reference"),
    policyVersionId: uuid("policy_version_id").references(() => policyVersions.id),
    idempotencyKey: text("idempotency_key"),
    version: integer("version").notNull().default(1),
    requiredProofRequested: boolean("required_proof_requested").notNull().default(false),
    reminderCount: integer("reminder_count").notNull().default(0),
    shippingAddressChanged: boolean("shipping_address_changed").notNull().default(false),
    shippingAddressVerifiedAt: timestamp("shipping_address_verified_at", { withTimezone: true }),
    firstUsefulResponseAt: timestamp("first_useful_response_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    dormantAt: timestamp("dormant_at", { withTimezone: true }),
    reopenedCount: integer("reopened_count").notNull().default(0),
    accumulatedDelayMinutes: integer("accumulated_delay_minutes").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("claims_org_number_uidx").on(t.organizationId, t.claimNumber),
    index("claims_org_status_idx").on(t.organizationId, t.status),
    index("claims_org_assigned_idx").on(t.organizationId, t.assignedToUserId),
  ]
);

export const claimItems = pgTable(
  "claim_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    orderLineId: uuid("order_line_id").references(() => orderLines.id),
    productId: uuid("product_id").references(() => products.id),
    productNameSnapshot: text("product_name_snapshot").notNull(),
    skuSnapshot: text("sku_snapshot").notNull(),
    quantityClaimed: integer("quantity_claimed").notNull().default(1),
    originalProductInstanceId: uuid("original_product_instance_id").references(
      () => productInstances.id
    ),
    replacementProductInstanceId: uuid("replacement_product_instance_id").references(
      () => productInstances.id
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("claim_items_org_claim_idx").on(t.organizationId, t.claimId),
    index("claim_items_org_order_line_idx").on(t.organizationId, t.orderLineId),
  ]
);

export const assessments = pgTable(
  "assessments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    policyVersionId: uuid("policy_version_id")
      .notNull()
      .references(() => policyVersions.id),
    commercialWarrantyExpired: boolean("commercial_warranty_expired").notNull().default(false),
    legalWarrantyNote: text("legal_warranty_note").notNull(),
    requiresHumanReview: boolean("requires_human_review").notNull().default(true),
    summary: text("summary").notNull(),
    evaluatedByUserId: uuid("evaluated_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assessments_org_claim_idx").on(t.organizationId, t.claimId)]
);

export const decisions = pgTable(
  "decisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull().default(1),
    decisionType: text("decision_type").notNull(), // REPAIR | REPLACEMENT | REFUND | GOODWILL | PAID_REPAIR_QUOTE | REJECT
    outcome: text("outcome").notNull(), // APPROVED | REJECTED
    amount: numeric("amount", { precision: 12, scale: 2 }),
    currency: text("currency").notNull().default("EUR"),
    justification: text("justification").notNull(),
    elementsExamined: text("elements_examined").notNull(),
    approvalState: text("approval_state").notNull().default("FINAL"), // PENDING_SECOND_APPROVAL | FINAL
    decidedByUserId: uuid("decided_by_user_id")
      .notNull()
      .references(() => users.id),
    secondApproverUserId: uuid("second_approver_user_id").references(() => users.id),
    replacesDecisionId: uuid("replaces_decision_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("decisions_org_claim_idx").on(t.organizationId, t.claimId)]
);

export const resolutionActions = pgTable(
  "resolution_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    decisionId: uuid("decision_id").references(() => decisions.id),
    actionType: text("action_type").notNull(), // RETURN_AUTHORIZATION | RECEIPT | DIAGNOSTIC | REPAIR_INTERVENTION | REPLACEMENT_SHIPMENT | REFUND_EXECUTION | ADDRESS_CHANGE_VERIFICATION
    source: text("source").notNull().default("AGENT_DECLARED"), // AGENT_DECLARED | CONNECTOR_CONFIRMED
    externalRef: text("external_ref"),
    proofSummary: text("proof_summary").notNull(),
    trackingNumber: text("tracking_number"),
    amount: numeric("amount", { precision: 12, scale: 2 }),
    currency: text("currency"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("resolution_actions_org_claim_idx").on(t.organizationId, t.claimId)]
);

export const claimCosts = pgTable(
  "claim_costs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    costType: text("cost_type").notNull(), // SHIPPING | PARTS | LABOR_ESTIMATED | REPLACEMENT | REFUNDED
    kind: text("kind").notNull().default("DECLARED"), // DECLARED | CALCULATED
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    currency: text("currency").notNull().default("EUR"),
    note: text("note"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("claim_costs_org_claim_idx").on(t.organizationId, t.claimId)]
);

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    originalFilename: text("original_filename").notNull(),
    opaqueStorageKey: text("opaque_storage_key").notNull().unique(),
    declaredMimeType: text("declared_mime_type").notNull(),
    detectedMimeType: text("detected_mime_type"),
    sizeBytes: integer("size_bytes").notNull(),
    scanStatus: text("scan_status").notNull().default("QUARANTINED"), // QUARANTINED | CLEAN | REJECTED
    scanDetail: text("scan_detail"),
    uploadedByType: text("uploaded_by_type").notNull().default("CLIENT"), // CLIENT | AGENT
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id),
    retentionExpiresAt: timestamp("retention_expires_at", { withTimezone: true }),
    legalHold: boolean("legal_hold").notNull().default(false),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("attachments_org_claim_idx").on(t.organizationId, t.claimId),
    index("attachments_scan_status_idx").on(t.scanStatus),
  ]
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    audience: text("audience").notNull(), // CLIENT_VISIBLE | INTERNAL_ONLY
    authorType: text("author_type").notNull(), // CLIENT | STAFF | SYSTEM
    authorUserId: uuid("author_user_id").references(() => users.id),
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_org_claim_idx").on(t.organizationId, t.claimId)]
);

export const portalVerifications = pgTable(
  "portal_verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id),
    email: text("email").notNull(),
    orderNumber: text("order_number").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("portal_verifications_org_email_idx").on(t.organizationId, t.email)]
);

export const portalAccessTokens = pgTable(
  "portal_access_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id").references(() => claims.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    scope: text("scope").notNull(), // ORDER_SUBMISSION | CLAIM_TRACKING
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("portal_tokens_org_claim_idx").on(t.organizationId, t.claimId)]
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id").references(() => claims.id, { onDelete: "cascade" }),
    actorType: text("actor_type").notNull(), // STAFF | CLIENT | SYSTEM | CONNECTOR
    actorUserId: uuid("actor_user_id").references(() => users.id),
    actorName: text("actor_name").notNull(),
    actorRole: text("actor_role"),
    action: text("action").notNull(),
    clientVisible: boolean("client_visible").notNull().default(false),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeJson: jsonb("before_json"),
    afterJson: jsonb("after_json"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_events_org_claim_idx").on(t.organizationId, t.claimId, t.createdAt),
  ]
);

export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    recipientEmail: text("recipient_email"),
    subject: text("subject"),
    payloadJson: jsonb("payload_json").notNull(),
    status: text("status").notNull().default("PENDING"), // PENDING | PROCESSING | SENT | FAILED
    attempts: integer("attempts").notNull().default(0),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outbox_status_retry_idx").on(t.status, t.nextRetryAt)]
);

export const integrationConnections = pgTable(
  "integration_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // SHOPIFY | CSV
    status: text("status").notNull().default("DISCONNECTED"), // CONNECTED | DISCONNECTED | ERROR
    storeDomain: text("store_domain"),
    webhookSecretHash: text("webhook_secret_hash"),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("integration_conn_org_provider_uidx").on(t.organizationId, t.provider)]
);

export const integrationEvents = pgTable(
  "integration_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    externalEventId: text("external_event_id").notNull(),
    topic: text("topic").notNull(),
    payloadJson: jsonb("payload_json").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
    status: text("status").notNull().default("PROCESSED"),
  },
  (t) => [
    uniqueIndex("integration_events_org_provider_ext_uidx").on(
      t.organizationId,
      t.provider,
      t.externalEventId
    ),
  ]
);

export const analyticsEvents = pgTable(
  "analytics_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    eventName: text("event_name").notNull(),
    claimId: uuid("claim_id"),
    productId: uuid("product_id"),
    actorRole: text("actor_role"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("analytics_events_org_name_idx").on(t.organizationId, t.eventName)]
);
