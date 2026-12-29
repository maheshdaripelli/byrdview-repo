-- up migration
-- unit4_control: migration_id=202610010201; module_owner=action-ledger-delivery; schema_version=1; purpose=typed ActionIntent/action root and immutable intent lineage.
-- unit4_control: forward_plan=assert controlled U4 definer role and M107 predecessor; create U4 composite input types, controlled_action and insert-only intent snapshot/subject/parameter/outcome-plan relations with FORCE RLS.
-- unit4_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit4_control: compatibility=additive only; Unit 2/3 bytes, relations, keys, indexes, policies and ACLs unchanged; scope-spine FKs declared from new relation only (Rev-5 §4.3); Unit 2 reservation/outbox/audit and Unit 3 facts are typed references, never FKs.
-- unit4_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit4_control: local_recovery=discard synthetic database and reapply Unit 2, Unit 3, M107, then M201-M205.
-- unit4_control: validation=db/verification/unit4-verification.sql#action-root; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
DECLARE v_role record; v_membership_count integer;
BEGIN
  SELECT rolcanlogin,rolsuper,rolinherit,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
    INTO v_role FROM pg_roles WHERE rolname='fb_action_ledger_delivery_definer';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_ROLE_PRECONDITION_MISSING:fb_action_ledger_delivery_definer';
  END IF;
  IF v_role.rolcanlogin OR v_role.rolsuper OR v_role.rolinherit OR v_role.rolcreatedb
     OR v_role.rolcreaterole OR v_role.rolreplication OR v_role.rolbypassrls THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_ROLE_PRECONDITION_INVALID:fb_action_ledger_delivery_definer';
  END IF;
  SELECT count(*) INTO v_membership_count FROM pg_auth_members m
    JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles member_role ON member_role.oid=m.member
    WHERE r.rolname='fb_action_ledger_delivery_definer' OR member_role.rolname='fb_action_ledger_delivery_definer';
  IF v_membership_count <> 1 OR NOT EXISTS (
    SELECT 1 FROM pg_auth_members m
      JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles member_role ON member_role.oid=m.member
      WHERE r.rolname='fb_action_ledger_delivery_definer' AND member_role.rolname='fb_migration'
        AND m.admin_option=false AND m.inherit_option=false AND m.set_option=true
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_ROLE_PRECONDITION_MEMBERSHIP:fb_action_ledger_delivery_definer';
  END IF;
  IF to_regprocedure('freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_PREDECESSOR_M107_MISSING';
  END IF;
  IF to_regclass('freebyrd_action_ledger_delivery.controlled_action') IS NOT NULL
     OR to_regclass('freebyrd_control.unit4_migration_metadata') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_migration;

CREATE TABLE freebyrd_control.unit4_migration_metadata (
  migration_id text PRIMARY KEY,
  module_owner text NOT NULL,
  purpose text NOT NULL,
  schema_version integer NOT NULL,
  forward_plan text NOT NULL,
  lock_availability_notes text NOT NULL,
  compatibility_notes text NOT NULL,
  local_recovery_plan text NOT NULL,
  validation_ref text NOT NULL,
  recovery_owner text NOT NULL,
  checksum_algorithm text NOT NULL DEFAULT 'SHA-256',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE freebyrd_control.unit4_migration_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_control.unit4_migration_metadata FORCE ROW LEVEL SECURITY;
CREATE POLICY unit4_migration_metadata_owner_all ON freebyrd_control.unit4_migration_metadata
  TO fb_migration USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE freebyrd_control.unit4_migration_metadata FROM PUBLIC;
COMMENT ON TABLE freebyrd_control.unit4_migration_metadata IS 'Unit 4 migration-control register (M107 additive predecessor plus M201-M205); local/test control metadata, not action authority.';

-- Closed U4 composite input types. PUBLIC USAGE is revoked; M205 grants USAGE only to the definer and the one runtime per port.
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_action_subject_v1 AS (
  subject_ordinal integer,
  subject_type text,
  subject_id uuid,
  subject_reference_hash text
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_bound_parameter_v1 AS (
  parameter_code text,
  value_kind text,
  text_value text,
  uuid_value uuid,
  integer_value bigint,
  minor_amount_value bigint,
  currency_code text,
  duration_seconds integer,
  use_count integer,
  boolean_value boolean
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1 AS (
  contract_version text,
  intent_id uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  actor_principal_id uuid,
  correlation_id uuid,
  case_reference_hash text,
  event_reference_hash text,
  causation_id uuid,
  action_code text,
  capability_code text,
  workflow_code text,
  purpose_code text,
  stable_action_key text,
  normalized_consequence_key text,
  decision_reference_hash text,
  restriction_reference_hash text,
  policy_decision_id uuid,
  configuration_revision_id uuid,
  configuration_state_event_id uuid,
  authority_assignment_id uuid,
  authority_reference_hash text,
  evidence_reference_hash text,
  synthetic_capability_reference_hash text,
  f_level text,
  result_classification text,
  approval_reference_hash text,
  cap_reference_hash text,
  recipient_reference_hash text,
  subjects freebyrd_action_ledger_delivery.fb_u4_action_subject_v1[],
  parameters freebyrd_action_ledger_delivery.fb_u4_bound_parameter_v1[],
  expected_outcome_code text,
  verification_mode text,
  stability_reference_hash text,
  fallback_reference_hash text,
  classification_reference_hash text,
  capability_profile_code text,
  capability_profile_digest text,
  recheck_profile_digest text,
  u6_capability_reference_id uuid,
  u6_capability_reference_digest text,
  normalized_consequence_id uuid,
  action_reservation_id uuid,
  reservation_audit_event_id uuid,
  canonical_event_id uuid,
  intent_digest text
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1 AS (
  contract_version text,
  request_id uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  worker_id uuid,
  lease_seconds integer
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1 AS (
  contract_version text,
  request_id uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  action_id uuid,
  attempt_id uuid,
  claim_token uuid,
  lease_generation bigint,
  adapter_code text
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1 AS (
  contract_version text,
  request_id uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  action_id uuid,
  attempt_id uuid,
  claim_token uuid,
  lease_generation bigint,
  result_class text,
  origin text,
  claim_ceiling text,
  authoritativeness text,
  protocol_version text,
  fixture_version text,
  redaction_version text,
  simulator_digest text,
  run_reference uuid
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1 AS (
  contract_version text,
  request_id uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  action_id uuid,
  request_kind text,
  disposition_code text,
  evidence_reference_hash text
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1 AS (
  contract_version text,
  request_id uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  action_id uuid,
  handoff_kind text,
  evidence_origin text,
  evidence_result_id uuid,
  evidence_digest text
);
CREATE TYPE freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1 AS (
  contract_version text,
  request_id uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  action_id uuid,
  lease_generation bigint,
  worker_id uuid
);

CREATE TABLE freebyrd_action_ledger_delivery.controlled_action (
  action_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  actor_principal_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  intent_id uuid NOT NULL,
  intent_digest text NOT NULL CHECK (intent_digest ~ '^[0-9a-f]{64}$'),
  action_code text NOT NULL CHECK (action_code IN ('U4_SYNTHETIC_LOCAL_ACTION','U4_SYNTHETIC_LOCAL_FOLLOW_UP')),
  normalized_consequence_key text NOT NULL CHECK (normalized_consequence_key ~ '^[A-Za-z0-9._:-]{1,200}$'),
  stable_action_key text NOT NULL CHECK (stable_action_key ~ '^[A-Za-z0-9._:-]{1,200}$'),
  lane_key text NOT NULL,
  normalized_consequence_id uuid NOT NULL,
  action_reservation_id uuid NOT NULL,
  reservation_audit_event_id uuid NOT NULL,
  canonical_event_id uuid NOT NULL,
  reservation_contract text NOT NULL CHECK (reservation_contract='freebyrd.u2.reserve-synthetic-action/1'),
  accepted_audit_event_id uuid NOT NULL,
  claim_ceiling text NOT NULL DEFAULT 'SIMULATOR_TEST_ONLY' CHECK (claim_ceiling='SIMULATOR_TEST_ONLY'),
  retention_disposition text NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION' CHECK (retention_disposition='PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version=1),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT controlled_action_scope_shape CHECK ((scope_kind='TENANT' AND location_id IS NULL) OR (scope_kind='LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT controlled_action_tenant_fk FOREIGN KEY (tenant_id) REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT controlled_action_location_fk FOREIGN KEY (tenant_id,location_id) REFERENCES freebyrd_tenant_location.location(tenant_id,location_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT controlled_action_actor_principal_fk FOREIGN KEY (tenant_id,actor_principal_id) REFERENCES freebyrd_identity_scope.principal(tenant_id,principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT controlled_action_tenant_action_unique UNIQUE (tenant_id,action_id),
  CONSTRAINT controlled_action_tenant_intent_unique UNIQUE (tenant_id,intent_id),
  CONSTRAINT controlled_action_tenant_reservation_unique UNIQUE (tenant_id,action_reservation_id),
  CONSTRAINT controlled_action_tenant_outbox_unique UNIQUE (tenant_id,canonical_event_id),
  CONSTRAINT controlled_action_consequence_unique UNIQUE NULLS NOT DISTINCT (tenant_id,location_id,normalized_consequence_key,action_code)
);
CREATE INDEX controlled_action_lane_idx ON freebyrd_action_ledger_delivery.controlled_action(tenant_id,lane_key,accepted_at);

CREATE TABLE freebyrd_action_ledger_delivery.action_intent_snapshot (
  intent_snapshot_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  contract_version text NOT NULL CHECK (contract_version='freebyrd.u4.action-intent/1'),
  intent_id uuid NOT NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  actor_principal_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  case_reference_hash text NULL CHECK (case_reference_hash ~ '^[0-9a-f]{64}$'),
  event_reference_hash text NULL CHECK (event_reference_hash ~ '^[0-9a-f]{64}$'),
  causation_id uuid NULL,
  action_code text NOT NULL,
  capability_code text NOT NULL CHECK (capability_code='U4_LOCAL_SIMULATOR'),
  workflow_code text NOT NULL CHECK (workflow_code='U4_SYNTHETIC_WORKFLOW'),
  purpose_code text NOT NULL CHECK (purpose_code='U4_SYNTHETIC_ACCEPTANCE_TEST'),
  stable_action_key text NOT NULL,
  normalized_consequence_key text NOT NULL,
  decision_reference_hash text NOT NULL CHECK (decision_reference_hash ~ '^[0-9a-f]{64}$'),
  restriction_reference_hash text NOT NULL CHECK (restriction_reference_hash ~ '^[0-9a-f]{64}$'),
  policy_decision_id uuid NOT NULL,
  configuration_revision_id uuid NOT NULL,
  configuration_state_event_id uuid NOT NULL,
  authority_assignment_id uuid NOT NULL,
  authority_reference_hash text NOT NULL CHECK (authority_reference_hash ~ '^[0-9a-f]{64}$'),
  evidence_reference_hash text NOT NULL CHECK (evidence_reference_hash ~ '^[0-9a-f]{64}$'),
  synthetic_capability_reference_hash text NOT NULL CHECK (synthetic_capability_reference_hash ~ '^[0-9a-f]{64}$'),
  f_level text NOT NULL CHECK (f_level='F0'),
  result_classification text NOT NULL CHECK (result_classification='SYNTHETIC_LOCAL_ONLY'),
  approval_reference_hash text NULL CHECK (approval_reference_hash ~ '^[0-9a-f]{64}$'),
  cap_reference_hash text NULL CHECK (cap_reference_hash ~ '^[0-9a-f]{64}$'),
  recipient_reference_hash text NOT NULL CHECK (recipient_reference_hash ~ '^[0-9a-f]{64}$'),
  capability_profile_code text NOT NULL CHECK (capability_profile_code='U4_LOCAL_SIMULATOR_SEALED_V1'),
  capability_profile_digest text NOT NULL CHECK (capability_profile_digest ~ '^[0-9a-f]{64}$'),
  recheck_profile_digest text NOT NULL CHECK (recheck_profile_digest ~ '^[0-9a-f]{64}$'),
  u6_capability_reference_id uuid NULL,
  u6_capability_reference_digest text NULL CHECK (u6_capability_reference_digest ~ '^[0-9a-f]{64}$'),
  normalized_consequence_id uuid NOT NULL,
  action_reservation_id uuid NOT NULL,
  reservation_audit_event_id uuid NOT NULL,
  canonical_event_id uuid NOT NULL,
  intent_digest text NOT NULL CHECK (intent_digest ~ '^[0-9a-f]{64}$'),
  subject_count integer NOT NULL CHECK (subject_count BETWEEN 1 AND 16),
  parameter_count integer NOT NULL CHECK (parameter_count BETWEEN 0 AND 16),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_intent_snapshot_scope_shape CHECK ((scope_kind='TENANT' AND location_id IS NULL) OR (scope_kind='LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT action_intent_snapshot_u6_pair CHECK ((u6_capability_reference_id IS NULL)=(u6_capability_reference_digest IS NULL)),
  CONSTRAINT action_intent_snapshot_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_intent_snapshot_one_per_action UNIQUE (tenant_id,action_id),
  CONSTRAINT action_intent_snapshot_tenant_intent_unique UNIQUE (tenant_id,intent_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_intent_subject (
  intent_subject_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  subject_ordinal integer NOT NULL CHECK (subject_ordinal BETWEEN 1 AND 16),
  subject_type text NOT NULL CHECK (subject_type='SYNTHETIC_SUBJECT'),
  subject_id uuid NOT NULL,
  subject_reference_hash text NOT NULL CHECK (subject_reference_hash ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_intent_subject_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_intent_subject_ordinal_unique UNIQUE (tenant_id,action_id,subject_ordinal),
  CONSTRAINT action_intent_subject_identity_unique UNIQUE (tenant_id,action_id,subject_type,subject_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_bound_parameter (
  bound_parameter_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  parameter_code text NOT NULL,
  value_kind text NOT NULL,
  text_value text NULL CHECK (text_value ~ '^[A-Z0-9_]{1,64}$'),
  uuid_value uuid NULL,
  integer_value bigint NULL CHECK (integer_value BETWEEN 0 AND 1000000),
  minor_amount_value bigint NULL CHECK (minor_amount_value BETWEEN 0 AND 100000000),
  currency_code text NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  duration_seconds integer NULL CHECK (duration_seconds BETWEEN 1 AND 86400),
  use_count integer NULL CHECK (use_count BETWEEN 1 AND 100),
  boolean_value boolean NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_bound_parameter_code_kind CHECK ((parameter_code,value_kind) IN (
    ('SYNTHETIC_LABEL','TEXT'),('SYNTHETIC_REFERENCE','UUID'),('SYNTHETIC_COUNT','INTEGER'),
    ('SYNTHETIC_AMOUNT','MINOR_AMOUNT'),('SYNTHETIC_DURATION','DURATION'),('SYNTHETIC_USE_COUNT','USE_COUNT'),
    ('SYNTHETIC_FLAG','BOOLEAN'))),
  CONSTRAINT action_bound_parameter_one_branch CHECK (
    (value_kind='TEXT' AND text_value IS NOT NULL AND num_nonnulls(uuid_value,integer_value,minor_amount_value,currency_code,duration_seconds,use_count,boolean_value)=0)
    OR (value_kind='UUID' AND uuid_value IS NOT NULL AND num_nonnulls(text_value,integer_value,minor_amount_value,currency_code,duration_seconds,use_count,boolean_value)=0)
    OR (value_kind='INTEGER' AND integer_value IS NOT NULL AND num_nonnulls(text_value,uuid_value,minor_amount_value,currency_code,duration_seconds,use_count,boolean_value)=0)
    OR (value_kind='MINOR_AMOUNT' AND minor_amount_value IS NOT NULL AND currency_code IS NOT NULL AND num_nonnulls(text_value,uuid_value,integer_value,duration_seconds,use_count,boolean_value)=0)
    OR (value_kind='DURATION' AND duration_seconds IS NOT NULL AND num_nonnulls(text_value,uuid_value,integer_value,minor_amount_value,currency_code,use_count,boolean_value)=0)
    OR (value_kind='USE_COUNT' AND use_count IS NOT NULL AND num_nonnulls(text_value,uuid_value,integer_value,minor_amount_value,currency_code,duration_seconds,boolean_value)=0)
    OR (value_kind='BOOLEAN' AND boolean_value IS NOT NULL AND num_nonnulls(text_value,uuid_value,integer_value,minor_amount_value,currency_code,duration_seconds,use_count)=0)
  ),
  CONSTRAINT action_bound_parameter_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_bound_parameter_code_unique UNIQUE (tenant_id,action_id,parameter_code)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_outcome_plan_snapshot (
  outcome_plan_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  expected_outcome_code text NOT NULL CHECK (expected_outcome_code IN ('SUBMISSION_SHAPE','SIMULATED_ACCEPTANCE_SHAPE')),
  verification_mode text NOT NULL CHECK (verification_mode IN ('VERIFICATION','RECONCILIATION')),
  stability_reference_hash text NOT NULL CHECK (stability_reference_hash ~ '^[0-9a-f]{64}$'),
  fallback_reference_hash text NOT NULL CHECK (fallback_reference_hash ~ '^[0-9a-f]{64}$'),
  classification_reference_hash text NOT NULL CHECK (classification_reference_hash ~ '^[0-9a-f]{64}$'),
  claim_ceiling text NOT NULL DEFAULT 'SIMULATOR_TEST_ONLY' CHECK (claim_ceiling='SIMULATOR_TEST_ONLY'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_outcome_plan_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_outcome_plan_one_per_action UNIQUE (tenant_id,action_id)
);

ALTER TABLE freebyrd_action_ledger_delivery.controlled_action ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.controlled_action FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_intent_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_intent_snapshot FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_intent_subject ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_intent_subject FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_bound_parameter ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_bound_parameter FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_outcome_plan_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_outcome_plan_snapshot FORCE ROW LEVEL SECURITY;
CREATE POLICY u4_controlled_action_definer_scope ON freebyrd_action_ledger_delivery.controlled_action TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_intent_snapshot_definer_scope ON freebyrd_action_ledger_delivery.action_intent_snapshot TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_intent_subject_definer_scope ON freebyrd_action_ledger_delivery.action_intent_subject TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_bound_parameter_definer_scope ON freebyrd_action_ledger_delivery.action_bound_parameter TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_outcome_plan_definer_scope ON freebyrd_action_ledger_delivery.action_outcome_plan_snapshot TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));

REVOKE ALL ON TABLE freebyrd_action_ledger_delivery.controlled_action, freebyrd_action_ledger_delivery.action_intent_snapshot,
  freebyrd_action_ledger_delivery.action_intent_subject, freebyrd_action_ledger_delivery.action_bound_parameter,
  freebyrd_action_ledger_delivery.action_outcome_plan_snapshot FROM PUBLIC;
REVOKE ALL ON TYPE freebyrd_action_ledger_delivery.fb_u4_action_subject_v1, freebyrd_action_ledger_delivery.fb_u4_bound_parameter_v1,
  freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1, freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1,
  freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1, freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1,
  freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1, freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1,
  freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1 FROM PUBLIC;

COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_action_subject_v1 IS 'U4 closed ActionIntent subject: ordinal/type/id/reference hash only; no provider-native field.';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_bound_parameter_v1 IS 'U4 closed bounded parameter: exactly one value branch per value_kind; no free-form JSON, credential, endpoint or recipient.';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1 IS 'U4 ActionIntentV1 ordered typed request with canonical intent_digest; references are evidence, not authority.';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1 IS 'U4 worker causal-lane head claim request; local/synthetic only.';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1 IS 'U4 provider-action recheck/begin request; carries no health, revocation or other fixture field (fixtures are server-side, harness/migration-installed only).';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1 IS 'U4 provider-action local simulator result; fixed LOCAL_SIMULATOR/NON_AUTHORITATIVE/SIMULATOR_TEST_ONLY truth markers.';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1 IS 'U4 verification-runtime reconciliation request/disposition; no reissue or simulator invocation.';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1 IS 'U4 verification-runtime synthetic handoff; cannot close or resolve a case.';
COMMENT ON TYPE freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1 IS 'U4 worker expired-claim recovery request; pre-attempt release or post-attempt UNKNOWN only.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.controlled_action IS 'U4 action root (insert-only): one typed ActionIntent lineage per Unit 2 reservation. Scope-spine FKs only; reservation/outbox/audit are typed references. LOCAL_SYNTHETIC_NO_EFFECT; owner fb_migration; writes only through U4 SECURITY DEFINER ports; recovery owner Backend Architecture & Coder-Package Lead.';
COMMENT ON COLUMN freebyrd_action_ledger_delivery.controlled_action.lane_key IS 'Tenant-qualified normalized-consequence causal lane; no global or tenant-wide FIFO.';
COMMENT ON COLUMN freebyrd_action_ledger_delivery.controlled_action.intent_digest IS 'Server-recomputed SHA-256 (hex) of the ordered canonical ActionIntentV1 serialization.';
COMMENT ON COLUMN freebyrd_action_ledger_delivery.controlled_action.action_reservation_id IS 'Typed reference to Unit 2 action_reservation created by reserve_synthetic_action in the same transaction; no physical FK.';
COMMENT ON COLUMN freebyrd_action_ledger_delivery.controlled_action.canonical_event_id IS 'Typed reference to the Unit 2 PENDING outbox row created in the same transaction; durable evidence only.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_intent_snapshot IS 'U4 immutable ActionIntentV1 snapshot (insert-only); typed columns, no JSON authority.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_intent_subject IS 'U4 immutable ordered ActionIntent subjects (insert-only).';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_bound_parameter IS 'U4 immutable bounded parameters (insert-only); exactly one typed value branch.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_outcome_plan_snapshot IS 'U4 immutable expected-outcome/verification/stability/fallback/classification plan (insert-only).';
COMMENT ON CONSTRAINT controlled_action_tenant_fk ON freebyrd_action_ledger_delivery.controlled_action IS 'Rev-5 §4.3 scope-spine FK declared from the new relation only.';
COMMENT ON CONSTRAINT controlled_action_location_fk ON freebyrd_action_ledger_delivery.controlled_action IS 'Rev-5 §4.3 scope-spine FK; MATCH SIMPLE leaves tenant-scope rows (NULL location) unconstrained.';
COMMENT ON CONSTRAINT controlled_action_actor_principal_fk ON freebyrd_action_ledger_delivery.controlled_action IS 'Rev-5 §4.3 scope-spine principal FK.';
COMMENT ON POLICY u4_controlled_action_definer_scope ON freebyrd_action_ledger_delivery.controlled_action IS 'FORCE RLS: definer sees only SET LOCAL tenant and tenant-or-current-location rows.';

INSERT INTO freebyrd_control.unit4_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202610010107','policy-action','Rev-5 D2 narrow additive Unit 3 current-fact read for the U4 recheck (Founder-approved unit3-additive placement).',1,
  'One typed request composite and one SECURITY DEFINER read; sole grantee fb_action_ledger_delivery_definer.','Short catalog locks in disposable empty synthetic database.',
  'M101-M106 unchanged; no table/sequence/DML/ownership/CREATE/membership/grant option added.','Discard synthetic database and reapply ordered migrations.',
  'db/verification/unit4-verification.sql#m107','Backend Architecture & Coder-Package Lead'
), (
  '202610010201','action-ledger-delivery','Typed ActionIntent/action root and immutable intent lineage.',1,
  'Assert controlled role and M107; add U4 types and insert-only root/snapshot/subject/parameter/plan relations.','Short additive catalog locks in disposable empty synthetic database.',
  'Additive; scope-spine FKs only; Unit 2/3 objects unchanged.','Discard synthetic database and reapply ordered migrations.',
  'db/verification/unit4-verification.sql#action-root','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;
