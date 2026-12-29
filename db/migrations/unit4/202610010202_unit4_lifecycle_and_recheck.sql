-- up migration
-- unit4_control: migration_id=202610010202; module_owner=action-ledger-delivery; schema_version=1; purpose=fixed lifecycle vocabulary, current projection, append-only transitions and execution-time recheck evidence.
-- unit4_control: forward_plan=create migration-owned action_state_catalog with the exact twelve-state vocabulary, mutable action_state_current (expected-version ports only), insert-only action_state_transition and action_execution_recheck.
-- unit4_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit4_control: compatibility=additive only; SUBMITTED/SIMULATED_ACCEPTANCE_SHAPE are local simulator facts; VERIFIED_SYNTHETIC_EVIDENCE is synthetic/non-authoritative and never VERIFIED, RESOLVED or CLOSED.
-- unit4_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit4_control: local_recovery=discard synthetic database and reapply Unit 2, Unit 3, M107, then M201-M205.
-- unit4_control: validation=db/verification/unit4-verification.sql#lifecycle; recovery_owner=Backend Architecture & Coder-Package Lead.

SET ROLE fb_migration;

CREATE TABLE freebyrd_action_ledger_delivery.action_state_catalog (
  state_code text PRIMARY KEY,
  is_lane_open boolean NOT NULL,
  is_terminal boolean NOT NULL,
  truth_class text NOT NULL CHECK (truth_class IN ('LOCAL_LIFECYCLE','LOCAL_SIMULATOR_FACT','UNRESOLVED','RESTRICTIVE_TERMINAL','SYNTHETIC_NON_AUTHORITATIVE')),
  description text NOT NULL,
  CONSTRAINT action_state_catalog_vocabulary CHECK (state_code IN (
    'RESERVED','DISPATCH_ELIGIBLE','ATTEMPTED','SUBMITTED','SIMULATED_ACCEPTANCE_SHAPE','PENDING',
    'UNKNOWN','REJECTED','BLOCKED','CANCELLED','EXPIRED','VERIFIED_SYNTHETIC_EVIDENCE'))
);
INSERT INTO freebyrd_action_ledger_delivery.action_state_catalog(state_code,is_lane_open,is_terminal,truth_class,description) VALUES
  ('RESERVED',true,false,'LOCAL_LIFECYCLE','Unit 2 reservation, audit and PENDING outbox exist; U4 inbox materialized; not yet claimed.'),
  ('DISPATCH_ELIGIBLE',true,false,'LOCAL_LIFECYCLE','Claimed at least once as causal-lane head; awaiting fresh execution-time recheck. A claim is not authority.'),
  ('ATTEMPTED',true,false,'LOCAL_LIFECYCLE','Fresh recheck allowed exactly one local simulator attempt; no result recorded yet.'),
  ('SUBMITTED',false,false,'LOCAL_SIMULATOR_FACT','Local simulator returned SUBMISSION_SHAPE; never a provider receipt.'),
  ('SIMULATED_ACCEPTANCE_SHAPE',false,false,'LOCAL_SIMULATOR_FACT','Local simulator returned SIMULATED_ACCEPTANCE_SHAPE; never provider acceptance.'),
  ('PENDING',true,false,'UNRESOLVED','UNKNOWN outcome with reconciliation evidence pending; restrictive; never auto-reissued.'),
  ('UNKNOWN',true,false,'UNRESOLVED','Timeout, partial, contradictory or missing post-attempt result; durable restrictive state with one reconciliation/fallback request.'),
  ('REJECTED',false,true,'RESTRICTIVE_TERMINAL','Local simulator rejection or synthetic reconciliation negative confirmation.'),
  ('BLOCKED',false,true,'RESTRICTIVE_TERMINAL','Execution-time recheck blocked before any simulator invocation.'),
  ('CANCELLED',false,true,'RESTRICTIVE_TERMINAL','Reserved vocabulary; no V1 U4 port produces it.'),
  ('EXPIRED',false,true,'RESTRICTIVE_TERMINAL','Reserved vocabulary; no V1 U4 port produces it.'),
  ('VERIFIED_SYNTHETIC_EVIDENCE',false,true,'SYNTHETIC_NON_AUTHORITATIVE','Exact local simulator evidence produced a synthetic handoff; never VERIFIED provider outcome, RESOLVED, CLOSED, readiness or activation.');

CREATE TABLE freebyrd_action_ledger_delivery.action_state_current (
  action_state_current_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  state_code text NOT NULL REFERENCES freebyrd_action_ledger_delivery.action_state_catalog(state_code) ON UPDATE RESTRICT ON DELETE RESTRICT,
  state_version bigint NOT NULL CHECK (state_version >= 1),
  last_transition_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_state_current_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_state_current_one_per_action UNIQUE (tenant_id,action_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_state_transition (
  transition_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  from_state text NULL REFERENCES freebyrd_action_ledger_delivery.action_state_catalog(state_code) ON UPDATE RESTRICT ON DELETE RESTRICT,
  to_state text NOT NULL REFERENCES freebyrd_action_ledger_delivery.action_state_catalog(state_code) ON UPDATE RESTRICT ON DELETE RESTRICT,
  from_version bigint NULL CHECK (from_version >= 1),
  to_version bigint NOT NULL CHECK (to_version >= 1),
  transition_code text NOT NULL,
  port_code text NOT NULL CHECK (port_code IN (
    'accept_authorized_action_intent_v1','claim_local_dispatch_v1','recheck_and_begin_simulated_attempt_v1',
    'record_simulator_result_v1','request_reconciliation_v1','record_synthetic_verification_handoff_v1','release_expired_local_claim_v1')),
  audit_event_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_state_transition_version_step CHECK ((from_version IS NULL AND to_version=1) OR (from_version IS NOT NULL AND to_version=from_version+1)),
  CONSTRAINT action_state_transition_allowed CHECK (COALESCE((from_state,to_state) IN (
    ('RESERVED','DISPATCH_ELIGIBLE'),
    ('DISPATCH_ELIGIBLE','ATTEMPTED'),('DISPATCH_ELIGIBLE','BLOCKED'),('DISPATCH_ELIGIBLE','UNKNOWN'),
    ('ATTEMPTED','SUBMITTED'),('ATTEMPTED','SIMULATED_ACCEPTANCE_SHAPE'),('ATTEMPTED','REJECTED'),('ATTEMPTED','UNKNOWN'),
    ('UNKNOWN','PENDING'),('UNKNOWN','REJECTED'),('PENDING','REJECTED'),
    ('SUBMITTED','VERIFIED_SYNTHETIC_EVIDENCE'),('SIMULATED_ACCEPTANCE_SHAPE','VERIFIED_SYNTHETIC_EVIDENCE')),false)
    OR (from_state IS NULL AND to_state='RESERVED')),
  CONSTRAINT action_state_transition_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_state_transition_version_unique UNIQUE (tenant_id,action_id,to_version)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_execution_recheck (
  recheck_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  lease_generation bigint NOT NULL CHECK (lease_generation >= 1),
  outcome text NOT NULL CHECK (outcome IN ('ALLOW_LOCAL_SIMULATOR','BLOCKED','UNKNOWN_HOLD')),
  reason_code text NOT NULL,
  adapter_code text NOT NULL CHECK (adapter_code IN ('NULL_ADAPTER','LOCAL_SIMULATOR')),
  intent_digest text NOT NULL CHECK (intent_digest ~ '^[0-9a-f]{64}$'),
  state_version_at_recheck bigint NOT NULL CHECK (state_version_at_recheck >= 1),
  current_fact_disposition text NULL CHECK (current_fact_disposition IN ('LOCAL_SYNTHETIC_ELIGIBLE','BLOCKED','UNKNOWN')),
  current_fact_reason_code text NULL,
  current_fact_digest text NULL CHECK (current_fact_digest ~ '^[0-9a-f]{64}$'),
  current_fact_read_at timestamptz NULL,
  audit_event_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_execution_recheck_allow_requires_fact CHECK (outcome <> 'ALLOW_LOCAL_SIMULATOR' OR (adapter_code='LOCAL_SIMULATOR' AND current_fact_disposition='LOCAL_SYNTHETIC_ELIGIBLE' AND current_fact_digest IS NOT NULL)),
  CONSTRAINT action_execution_recheck_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_execution_recheck_tenant_unique UNIQUE (tenant_id,recheck_id)
);
CREATE INDEX action_execution_recheck_action_idx ON freebyrd_action_ledger_delivery.action_execution_recheck(tenant_id,action_id,recorded_at);

-- Sealed server-side local-simulator fixture (Architecture §6 item 7): keyed by the exact sealed profile;
-- installed only by this migration (HEALTHY default) or the disposable test harness; never runtime input.
CREATE TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture (
  capability_profile_code text PRIMARY KEY CHECK (capability_profile_code='U4_LOCAL_SIMULATOR_SEALED_V1'),
  health_state text NOT NULL CHECK (health_state IN ('HEALTHY','DEGRADED')),
  health_digest text NOT NULL CHECK (health_digest ~ '^[0-9a-f]{64}$'),
  fixture_version text NOT NULL CHECK (fixture_version ~ '^[a-z0-9./-]{1,64}$'),
  installed_by text NOT NULL CHECK (installed_by IN ('MIGRATION','TEST_HARNESS')),
  installed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_local_simulator_fixture_health_binding CHECK (
    health_digest = encode(sha256(convert_to('freebyrd.u4.local-simulator.health/' || health_state || '/1','UTF8')),'hex'))
);
INSERT INTO freebyrd_action_ledger_delivery.action_local_simulator_fixture(capability_profile_code,health_state,health_digest,fixture_version,installed_by)
VALUES ('U4_LOCAL_SIMULATOR_SEALED_V1','HEALTHY',encode(sha256(convert_to('freebyrd.u4.local-simulator.health/HEALTHY/1','UTF8')),'hex'),'fixture/1','MIGRATION');

CREATE TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation (
  fixture_revocation_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  capability_profile_code text NOT NULL,
  revoked_reference_hash text NOT NULL CHECK (revoked_reference_hash ~ '^[0-9a-f]{64}$'),
  installed_by text NOT NULL CHECK (installed_by='TEST_HARNESS'),
  installed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_local_simulator_fixture_revocation_profile_fk FOREIGN KEY (capability_profile_code) REFERENCES freebyrd_action_ledger_delivery.action_local_simulator_fixture(capability_profile_code) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_local_simulator_fixture_revocation_unique UNIQUE (tenant_id,capability_profile_code,revoked_reference_hash)
);

ALTER TABLE freebyrd_action_ledger_delivery.action_state_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_state_catalog FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_state_current ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_state_current FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_state_transition ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_state_transition FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_execution_recheck ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_execution_recheck FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation FORCE ROW LEVEL SECURITY;
CREATE POLICY u4_local_simulator_fixture_definer_read ON freebyrd_action_ledger_delivery.action_local_simulator_fixture FOR SELECT TO fb_action_ledger_delivery_definer USING (true);
CREATE POLICY u4_local_simulator_fixture_revocation_definer_read ON freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation FOR SELECT TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u4_action_state_catalog_definer_read ON freebyrd_action_ledger_delivery.action_state_catalog FOR SELECT TO fb_action_ledger_delivery_definer USING (true);
CREATE POLICY u4_action_state_current_definer_scope ON freebyrd_action_ledger_delivery.action_state_current TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_state_transition_definer_scope ON freebyrd_action_ledger_delivery.action_state_transition TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_execution_recheck_definer_scope ON freebyrd_action_ledger_delivery.action_execution_recheck TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));

REVOKE ALL ON TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture, freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation FROM PUBLIC;
REVOKE ALL ON TABLE freebyrd_action_ledger_delivery.action_state_catalog, freebyrd_action_ledger_delivery.action_state_current,
  freebyrd_action_ledger_delivery.action_state_transition, freebyrd_action_ledger_delivery.action_execution_recheck FROM PUBLIC;

COMMENT ON TABLE freebyrd_action_ledger_delivery.action_state_catalog IS 'U4 migration-owned fixed twelve-state vocabulary; read-only to the definer; no port mutates it.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_state_current IS 'U4 mutable current-state projection; changed only by named expected-version ports that append a matching transition and one canonical audit event in the same transaction.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_state_transition IS 'U4 append-only lifecycle transition history with a closed allowed-pair constraint; no destructive reset.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture IS 'U4 sealed server-side local-simulator health fixture keyed by the exact sealed profile; installed only by M202 (HEALTHY) or the disposable test harness; read-only to the definer; no runtime write or request field can select, suppress or modify it.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation IS 'U4 sealed server-side restrictive revocation fixture (tenant-scoped reference hashes); harness-installed only; can only block a recheck, never allow one.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_execution_recheck IS 'U4 append-only execution-time recheck evidence (ALLOW_LOCAL_SIMULATOR | BLOCKED | UNKNOWN_HOLD). ALLOW_LOCAL_SIMULATOR is single-use, lease/revision/adapter scoped and never maps to ALLOW_F2 or an external-effect allow.';
COMMENT ON CONSTRAINT action_state_transition_allowed ON freebyrd_action_ledger_delivery.action_state_transition IS 'Closed allowed transition pairs; UNKNOWN/PENDING never return to a dispatchable state.';

INSERT INTO freebyrd_control.unit4_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202610010202','action-ledger-delivery','Fixed lifecycle vocabulary, current projection, append-only transitions and execution-time recheck evidence.',1,
  'Create state catalog, expected-version current projection, insert-only transition/recheck relations and the sealed server-side local-simulator fixture.','Short additive catalog locks in disposable empty synthetic database.',
  'Additive; simulator states are local facts only; no closure state.','Discard synthetic database and reapply ordered migrations.',
  'db/verification/unit4-verification.sql#lifecycle','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;
