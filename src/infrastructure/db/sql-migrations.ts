export const INITIAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  default_locale text NOT NULL DEFAULT 'fr',
  default_timezone text NOT NULL DEFAULT 'Europe/Paris',
  default_currency text NOT NULL DEFAULT 'EUR',
  plan_tier text NOT NULL DEFAULT 'EQUIPE',
  quota_extension_approved boolean NOT NULL DEFAULT false,
  retention_days integer NOT NULL DEFAULT 90,
  dual_validation_threshold numeric(12,2) NOT NULL DEFAULT 150.00,
  indicative_sla_hours integer NOT NULL DEFAULT 48,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  password_hash text NOT NULL,
  mfa_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL,
  decision_ceiling numeric(12,2),
  status text NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS memberships_org_user_uidx ON memberships (organization_id, user_id);
CREATE INDEX IF NOT EXISTS memberships_org_role_idx ON memberships (organization_id, role);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  mfa_verified_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL,
  phone text,
  buyer_type text NOT NULL DEFAULT 'B2C',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_org_email_uidx ON customers (organization_id, email);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sku text NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Accessoire maison',
  has_serial_number boolean NOT NULL DEFAULT false,
  units_sold_period integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS products_org_sku_uidx ON products (organization_id, sku);

CREATE TABLE IF NOT EXISTS product_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  serial_number text,
  batch_code text,
  status text NOT NULL DEFAULT 'ACTIVE',
  replaced_by_instance_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_instances_org_prod_idx ON product_instances (organization_id, product_id);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  external_order_id text NOT NULL,
  order_number text NOT NULL,
  country_of_sale text NOT NULL DEFAULT 'FR',
  seller text NOT NULL DEFAULT 'Direct',
  channel text NOT NULL DEFAULT 'E-commerce',
  buyer_type text NOT NULL DEFAULT 'B2C',
  currency text NOT NULL DEFAULT 'EUR',
  total_amount numeric(12,2) NOT NULL,
  status text NOT NULL DEFAULT 'FULFILLED',
  shipping_address_json jsonb,
  purchased_at timestamptz NOT NULL,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_org_ext_uidx ON orders (organization_id, external_order_id);
CREATE INDEX IF NOT EXISTS orders_org_number_idx ON orders (organization_id, order_number);

CREATE TABLE IF NOT EXISTS order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  external_line_id text,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL,
  currency text NOT NULL DEFAULT 'EUR',
  product_instance_id uuid REFERENCES product_instances(id)
);
CREATE INDEX IF NOT EXISTS order_lines_org_order_idx ON order_lines (organization_id, order_id);

CREATE TABLE IF NOT EXISTS policy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  version_label text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  country_code text NOT NULL DEFAULT 'FR',
  commercial_duration_months integer NOT NULL DEFAULT 24,
  legal_warranty_note text NOT NULL,
  rules_json jsonb NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS policy_versions_org_active_idx ON policy_versions (organization_id, is_active);

CREATE TABLE IF NOT EXISTS claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_number text NOT NULL,
  order_id uuid REFERENCES orders(id),
  customer_id uuid REFERENCES customers(id),
  customer_email_snapshot text NOT NULL,
  customer_name_snapshot text NOT NULL,
  status text NOT NULL DEFAULT 'SUBMITTED',
  claim_category text NOT NULL DEFAULT 'COMMERCIAL_WARRANTY',
  decision_status text NOT NULL DEFAULT 'NONE',
  execution_status text NOT NULL DEFAULT 'NOT_STARTED',
  priority text NOT NULL DEFAULT 'NORMAL',
  next_actor text NOT NULL DEFAULT 'AGENT',
  next_action text NOT NULL DEFAULT 'Qualifier la demande',
  assigned_to_user_id uuid REFERENCES users(id),
  defect_motif text NOT NULL,
  problem_description text NOT NULL,
  safety_flag boolean NOT NULL DEFAULT false,
  fraud_review_flag boolean NOT NULL DEFAULT false,
  manual_order_review boolean NOT NULL DEFAULT false,
  manual_order_reference text,
  policy_version_id uuid REFERENCES policy_versions(id),
  idempotency_key text,
  version integer NOT NULL DEFAULT 1,
  required_proof_requested boolean NOT NULL DEFAULT false,
  reminder_count integer NOT NULL DEFAULT 0,
  shipping_address_changed boolean NOT NULL DEFAULT false,
  shipping_address_verified_at timestamptz,
  first_useful_response_at timestamptz,
  resolved_at timestamptz,
  dormant_at timestamptz,
  reopened_count integer NOT NULL DEFAULT 0,
  accumulated_delay_minutes integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS claims_org_number_uidx ON claims (organization_id, claim_number);
CREATE UNIQUE INDEX IF NOT EXISTS claims_org_idempotency_uidx ON claims (organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS claims_org_status_idx ON claims (organization_id, status);
CREATE INDEX IF NOT EXISTS claims_org_assigned_idx ON claims (organization_id, assigned_to_user_id);

CREATE TABLE IF NOT EXISTS claim_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  order_line_id uuid REFERENCES order_lines(id),
  product_id uuid REFERENCES products(id),
  product_name_snapshot text NOT NULL,
  sku_snapshot text NOT NULL,
  quantity_claimed integer NOT NULL DEFAULT 1 CHECK (quantity_claimed > 0),
  original_product_instance_id uuid REFERENCES product_instances(id),
  replacement_product_instance_id uuid REFERENCES product_instances(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS claim_items_org_claim_idx ON claim_items (organization_id, claim_id);
CREATE INDEX IF NOT EXISTS claim_items_org_order_line_idx ON claim_items (organization_id, order_line_id);

CREATE TABLE IF NOT EXISTS assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  policy_version_id uuid NOT NULL REFERENCES policy_versions(id),
  commercial_warranty_expired boolean NOT NULL DEFAULT false,
  legal_warranty_note text NOT NULL,
  requires_human_review boolean NOT NULL DEFAULT true,
  summary text NOT NULL,
  evaluated_by_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assessments_org_claim_idx ON assessments (organization_id, claim_id);

CREATE TABLE IF NOT EXISTS decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  version_no integer NOT NULL DEFAULT 1,
  decision_type text NOT NULL,
  outcome text NOT NULL,
  amount numeric(12,2),
  currency text NOT NULL DEFAULT 'EUR',
  justification text NOT NULL,
  elements_examined text NOT NULL,
  approval_state text NOT NULL DEFAULT 'FINAL',
  decided_by_user_id uuid NOT NULL REFERENCES users(id),
  second_approver_user_id uuid REFERENCES users(id),
  replaces_decision_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS decisions_org_claim_idx ON decisions (organization_id, claim_id);

CREATE TABLE IF NOT EXISTS resolution_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  decision_id uuid REFERENCES decisions(id),
  action_type text NOT NULL,
  source text NOT NULL DEFAULT 'AGENT_DECLARED',
  external_ref text,
  proof_summary text NOT NULL,
  tracking_number text,
  amount numeric(12,2),
  currency text,
  created_by_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resolution_actions_org_claim_idx ON resolution_actions (organization_id, claim_id);
CREATE UNIQUE INDEX IF NOT EXISTS resolution_actions_org_ext_ref_uidx
  ON resolution_actions (organization_id, action_type, external_ref)
  WHERE external_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS claim_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  cost_type text NOT NULL,
  kind text NOT NULL DEFAULT 'DECLARED',
  amount numeric(12,2) NOT NULL,
  currency text NOT NULL DEFAULT 'EUR',
  note text,
  created_by_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS claim_costs_org_claim_idx ON claim_costs (organization_id, claim_id);

CREATE TABLE IF NOT EXISTS attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  original_filename text NOT NULL,
  opaque_storage_key text NOT NULL UNIQUE,
  declared_mime_type text NOT NULL,
  detected_mime_type text,
  size_bytes integer NOT NULL,
  scan_status text NOT NULL DEFAULT 'QUARANTINED',
  scan_detail text,
  uploaded_by_type text NOT NULL DEFAULT 'CLIENT',
  uploaded_by_user_id uuid REFERENCES users(id),
  retention_expires_at timestamptz,
  legal_hold boolean NOT NULL DEFAULT false,
  purged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_org_claim_idx ON attachments (organization_id, claim_id);
CREATE INDEX IF NOT EXISTS attachments_scan_status_idx ON attachments (scan_status);

CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  audience text NOT NULL,
  author_type text NOT NULL,
  author_user_id uuid REFERENCES users(id),
  author_name text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_org_claim_idx ON messages (organization_id, claim_id);

CREATE TABLE IF NOT EXISTS portal_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  order_id uuid REFERENCES orders(id),
  email text NOT NULL,
  order_number text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_verifications_org_email_idx ON portal_verifications (organization_id, email);

CREATE TABLE IF NOT EXISTS portal_access_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid REFERENCES claims(id) ON DELETE CASCADE,
  order_id uuid REFERENCES orders(id) ON DELETE CASCADE,
  email text NOT NULL,
  scope text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_tokens_org_claim_idx ON portal_access_tokens (organization_id, claim_id);

CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  claim_id uuid REFERENCES claims(id) ON DELETE CASCADE,
  actor_type text NOT NULL,
  actor_user_id uuid REFERENCES users(id),
  actor_name text NOT NULL,
  actor_role text,
  action text NOT NULL,
  client_visible boolean NOT NULL DEFAULT false,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  before_json jsonb,
  after_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_events_org_claim_idx ON audit_events (organization_id, claim_id, created_at);

CREATE TABLE IF NOT EXISTS outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  recipient_email text,
  subject text,
  payload_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'PENDING',
  attempts integer NOT NULL DEFAULT 0,
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outbox_status_retry_idx ON outbox_events (status, next_retry_at);

CREATE TABLE IF NOT EXISTS integration_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider text NOT NULL,
  status text NOT NULL DEFAULT 'DISCONNECTED',
  store_domain text,
  webhook_secret_hash text,
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS integration_conn_org_provider_uidx ON integration_connections (organization_id, provider);

CREATE TABLE IF NOT EXISTS integration_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider text NOT NULL,
  external_event_id text NOT NULL,
  topic text NOT NULL,
  payload_json jsonb NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'PROCESSED'
);
CREATE UNIQUE INDEX IF NOT EXISTS integration_events_org_provider_ext_uidx
  ON integration_events (organization_id, provider, external_event_id);

CREATE TABLE IF NOT EXISTS analytics_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  event_name text NOT NULL,
  claim_id uuid,
  product_id uuid,
  actor_role text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS analytics_events_org_name_idx ON analytics_events (organization_id, event_name);
`;

export const RLS_POLICIES_SQL = `
DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'memberships','customers','products','product_instances','orders','order_lines',
    'policy_versions','claims','claim_items','assessments','decisions',
    'resolution_actions','claim_costs','attachments','messages',
    'portal_verifications','portal_access_tokens','audit_events','outbox_events',
    'integration_connections','integration_events','analytics_events'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS org_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY org_isolation_policy ON %I USING (
        NULLIF(current_setting(''app.current_org_id'', true), '''') IS NULL
        OR organization_id = current_setting(''app.current_org_id'', true)::uuid
      ) WITH CHECK (
        NULLIF(current_setting(''app.current_org_id'', true), '''') IS NULL
        OR organization_id = current_setting(''app.current_org_id'', true)::uuid
      )',
      tbl
    );
  END LOOP;
END $$;
`;
