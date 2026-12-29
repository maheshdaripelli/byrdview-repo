-- up migration
-- unit8_control: migration_id=202610010602; module_owner=migration-readiness; schema_version=1; purpose=Unit 8 M602: empty literal target registry, fixture-only local-synthetic target status, rehearsal run/checkpoint/event/gap/reconciliation/recovery/readiness-assessment relations, the sealed target reader and four workflow ports.
-- unit8_control: forward_plan=assert M601; additive tables/types/RLS/functions only; no registry row (M603 inserts it); temporary CREATE granted to the readiness and target definers and revoked in-migration.
-- unit8_control: lock_availability=short additive catalog locks in an empty disposable local/synthetic database only.
-- unit8_control: compatibility=additive only; Units 1-7 objects unchanged; scope-spine FKs only; no predecessor DML/read; no Unit 7 route touched.
-- unit8_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit8_control: local_recovery=destroy the run-owned database and reapply Units 2-7, the U8 role fixture, then M601-M603; never a production rollback plan.
-- unit8_control: validation=db/verification/unit8-verification.sql; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF (SELECT count(*) FROM freebyrd_migration_readiness.unit8_migration_metadata WHERE migration_id = '202610010601') <> 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_PREDECESSOR_M601_MISSING';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_migration_readiness.unit8_migration_metadata
             WHERE migration_id IN ('202610010602','202610010603')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_migration;

-- §5.3 literal target registry: created EMPTY here; M603 inserts its sole immutable row as fb_migration.
CREATE TABLE freebyrd_migration_readiness.rehearsal_target_registry (
  registry_code text PRIMARY KEY CHECK (registry_code = 'U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS'),
  target_module_boundary text NOT NULL CHECK (target_module_boundary = 'migration-readiness-local-synthetic-target'),
  target_contract_name text NOT NULL CHECK (target_contract_name = 'freebyrd.u8.synthetic-rehearsal-target-status'),
  target_contract_version text NOT NULL CHECK (target_contract_version = '1'),
  target_function_identity text NOT NULL CHECK (target_function_identity =
    'freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1)'),
  target_function_identity_digest bytea NOT NULL
    CHECK (target_function_identity_digest = sha256(convert_to(target_function_identity, 'UTF8'))),
  request_return_contract_digest bytea NOT NULL CHECK (octet_length(request_return_contract_digest) = 32),
  target_owner_role text NOT NULL CHECK (target_owner_role = 'fb_migration_rehearsal_target_definer'),
  evidence_classification text NOT NULL CHECK (evidence_classification = 'LOCAL_SYNTHETIC'),
  read_only boolean NOT NULL CHECK (read_only),
  availability_posture text NOT NULL CHECK (availability_posture = 'LOCAL_SYNTHETIC_ONLY'),
  registry_digest bytea NOT NULL CHECK (octet_length(registry_digest) = 32),
  registered_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION')
);

-- Fixture-only LOCAL_SYNTHETIC target status evidence: seeded by the disposable bootstrap only; no port writes it.
CREATE TABLE freebyrd_migration_readiness.synthetic_rehearsal_target_status (
  target_response_id uuid PRIMARY KEY,
  target_contract_name text NOT NULL CHECK (target_contract_name = 'freebyrd.u8.synthetic-rehearsal-target-status'),
  target_contract_version text NOT NULL CHECK (target_contract_version = '1'),
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  source_sequence bigint NOT NULL CHECK (source_sequence >= 1),
  mapping_set_digest bytea NOT NULL CHECK (octet_length(mapping_set_digest) = 32),
  target_response_digest bytea NOT NULL CHECK (octet_length(target_response_digest) = 32),
  target_status text NOT NULL CHECK (target_status IN ('CONFIRMED','REJECTED','UNKNOWN','REVOKED')),
  verified_at_utc timestamptz NOT NULL,
  target_fact_digest bytea NOT NULL CHECK (octet_length(target_fact_digest) = 32),
  evidence_classification text NOT NULL CHECK (evidence_classification = 'LOCAL_SYNTHETIC'),
  seeded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT synthetic_target_status_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL))
);

CREATE TABLE freebyrd_migration_readiness.migration_rehearsal_run (
  run_id uuid PRIMARY KEY,
  source_inventory_id uuid NOT NULL,
  source_entity_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  mapping_ids uuid[] NOT NULL CHECK (cardinality(mapping_ids) BETWEEN 1 AND 256 AND array_position(mapping_ids, NULL) IS NULL),
  mapping_set_digest bytea NOT NULL CHECK (octet_length(mapping_set_digest) = 32),
  fixture_dataset_digest bytea NOT NULL CHECK (octet_length(fixture_dataset_digest) = 32),
  fixture_classification text NOT NULL CHECK (fixture_classification = 'LOCAL_SYNTHETIC'),
  plan_digest bytea NOT NULL CHECK (octet_length(plan_digest) = 32),
  checkpoint_partition_digest bytea NOT NULL CHECK (octet_length(checkpoint_partition_digest) = 32),
  expected_target_contract_name text NOT NULL CHECK (expected_target_contract_name = 'freebyrd.u8.synthetic-rehearsal-target-status'),
  expected_target_contract_version text NOT NULL CHECK (expected_target_contract_version = '1'),
  run_state text NOT NULL CHECK (run_state IN ('PLANNED','EXPANDED','BACKFILLING','RECONCILING','ADOPTED','OBSERVING',
    'CONTRACTING','COMPLETED','FAILED','RECOVERY_REQUIRED')),
  state_version bigint NOT NULL CHECK (state_version >= 1),
  run_evidence_digest bytea NOT NULL CHECK (octet_length(run_evidence_digest) = 32),
  started_at_utc timestamptz NOT NULL,
  ended_at_utc timestamptz NULL,
  changed_at_utc timestamptz NOT NULL,
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  principal_ref uuid NOT NULL,
  actor_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  classification text NOT NULL CHECK (classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  provenance_digest bytea NOT NULL CHECK (octet_length(provenance_digest) = 32),
  occurred_at_utc timestamptz NULL,
  received_at_utc timestamptz NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  audit_event_id uuid NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT migration_rehearsal_run_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT migration_rehearsal_run_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT migration_rehearsal_run_plan_unique UNIQUE (tenant_id, scope_location_key, plan_digest),
  CONSTRAINT migration_rehearsal_run_scope_key_unique UNIQUE (run_id, tenant_id, scope_location_key),
  CONSTRAINT migration_rehearsal_run_entity_fk FOREIGN KEY (source_entity_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.source_entity_inventory(source_entity_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_rehearsal_run_inventory_fk FOREIGN KEY (source_inventory_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.source_inventory(source_inventory_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_rehearsal_run_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_rehearsal_run_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_rehearsal_run_principal_fk FOREIGN KEY (tenant_id, principal_ref)
    REFERENCES freebyrd_identity_scope.principal(tenant_id, principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE freebyrd_migration_readiness.migration_checkpoint (
  checkpoint_id uuid PRIMARY KEY,
  run_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  partition_code text NOT NULL CHECK (partition_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  checkpoint_sequence bigint NOT NULL CHECK (checkpoint_sequence >= 1),
  source_position_digest bytea NOT NULL CHECK (octet_length(source_position_digest) = 32),
  content_digest bytea NOT NULL CHECK (octet_length(content_digest) = 32),
  mapping_set_digest bytea NOT NULL CHECK (octet_length(mapping_set_digest) = 32),
  input_count bigint NOT NULL CHECK (input_count >= 0),
  output_count bigint NOT NULL CHECK (output_count >= 0),
  checkpoint_state text NOT NULL CHECK (checkpoint_state IN ('PENDING','APPLIED','RECONCILED','BLOCKED')),
  state_version bigint NOT NULL CHECK (state_version >= 1),
  target_evidence_digest bytea NULL CHECK (target_evidence_digest IS NULL OR octet_length(target_evidence_digest) = 32),
  blocked_reason_code text NULL CHECK (blocked_reason_code IS NULL OR blocked_reason_code IN ('UNKNOWN_TARGET_CONTRACT',
    'U8_TARGET_STATUS_UNKNOWN','U8_TARGET_STATUS_REJECTED','U8_TARGET_STATUS_REVOKED','U8_TARGET_STATUS_STALE',
    'U8_TARGET_BINDING_MISMATCH','U8_RECONCILIATION_MISMATCH','U8_RECONCILIATION_UNKNOWN')),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT migration_checkpoint_blocked_reason CHECK ((checkpoint_state = 'BLOCKED') = (blocked_reason_code IS NOT NULL)),
  CONSTRAINT migration_checkpoint_applied_evidence CHECK (checkpoint_state NOT IN ('APPLIED','RECONCILED')
    OR target_evidence_digest IS NOT NULL),
  CONSTRAINT migration_checkpoint_position_unique UNIQUE (run_id, partition_code, checkpoint_sequence),
  CONSTRAINT migration_checkpoint_scope_key_unique UNIQUE (checkpoint_id, tenant_id, scope_location_key),
  CONSTRAINT migration_checkpoint_run_fk FOREIGN KEY (run_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_rehearsal_run(run_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE freebyrd_migration_readiness.migration_recovery_plan (
  recovery_plan_id uuid PRIMARY KEY,
  run_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  affected_checkpoint_set_digest bytea NOT NULL CHECK (octet_length(affected_checkpoint_set_digest) = 32),
  gap_set_digest bytea NOT NULL CHECK (octet_length(gap_set_digest) = 32),
  recovery_strategy text NOT NULL CHECK (recovery_strategy IN ('FORWARD_FIX','REPLAY_FROM_CHECKPOINT','ABANDON_SYNTHETIC_RUN')),
  successor_mapping_set_digest bytea NULL CHECK (successor_mapping_set_digest IS NULL OR octet_length(successor_mapping_set_digest) = 32),
  successor_plan_digest bytea NULL CHECK (successor_plan_digest IS NULL OR octet_length(successor_plan_digest) = 32),
  replay_from_checkpoint_id uuid NULL,
  approval_evidence_digest bytea NULL CHECK (approval_evidence_digest IS NULL OR octet_length(approval_evidence_digest) = 32),
  recovery_state text NOT NULL CHECK (recovery_state IN ('PROPOSED','EVIDENCED','EXECUTED','REJECTED')),
  state_version bigint NOT NULL CHECK (state_version >= 1),
  plan_evidence_digest bytea NOT NULL CHECK (octet_length(plan_evidence_digest) = 32),
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  principal_ref uuid NOT NULL,
  actor_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  classification text NOT NULL CHECK (classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  provenance_digest bytea NOT NULL CHECK (octet_length(provenance_digest) = 32),
  occurred_at_utc timestamptz NULL,
  received_at_utc timestamptz NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL,
  audit_event_id uuid NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  -- Forward-only: an abandoned run names no successor; a fix or replay names a successor plan; a replay names its
  -- confirmed checkpoint.
  CONSTRAINT migration_recovery_plan_strategy_shape CHECK (
    (recovery_strategy = 'ABANDON_SYNTHETIC_RUN' AND successor_mapping_set_digest IS NULL AND successor_plan_digest IS NULL
      AND replay_from_checkpoint_id IS NULL)
    OR (recovery_strategy = 'FORWARD_FIX' AND successor_mapping_set_digest IS NOT NULL AND successor_plan_digest IS NOT NULL
      AND replay_from_checkpoint_id IS NULL)
    OR (recovery_strategy = 'REPLAY_FROM_CHECKPOINT' AND successor_mapping_set_digest IS NOT NULL
      AND successor_plan_digest IS NOT NULL AND replay_from_checkpoint_id IS NOT NULL)),
  CONSTRAINT migration_recovery_plan_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT migration_recovery_plan_scope_key_unique UNIQUE (recovery_plan_id, tenant_id, scope_location_key),
  CONSTRAINT migration_recovery_plan_run_fk FOREIGN KEY (run_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_rehearsal_run(run_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- Append-only rehearsal event ledger: every run, checkpoint and recovery-plan state edge with its fence and request.
CREATE TABLE freebyrd_migration_readiness.migration_checkpoint_event (
  event_id uuid PRIMARY KEY,
  run_id uuid NOT NULL,
  checkpoint_id uuid NULL,
  recovery_plan_id uuid NULL,
  successor_run_id uuid NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  origin_port text NOT NULL CHECK (origin_port IN ('ADVANCE','RECONCILIATION','RECOVERY')),
  subject_kind text NOT NULL CHECK (subject_kind IN ('RUN','CHECKPOINT','RECOVERY_PLAN')),
  from_state text NULL,
  to_state text NOT NULL,
  from_version bigint NOT NULL CHECK (from_version >= 0),
  to_version bigint NOT NULL,
  result_classification text NOT NULL CHECK (result_classification IN ('SUCCESS','BLOCKED')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  event_evidence_digest bytea NULL CHECK (event_evidence_digest IS NULL OR octet_length(event_evidence_digest) = 32),
  event_digest bytea NOT NULL CHECK (octet_length(event_digest) = 32),
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  principal_ref uuid NOT NULL,
  actor_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  classification text NOT NULL CHECK (classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  provenance_digest bytea NOT NULL CHECK (octet_length(provenance_digest) = 32),
  occurred_at_utc timestamptz NULL,
  received_at_utc timestamptz NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  audit_event_id uuid NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT migration_checkpoint_event_version_step CHECK (to_version = from_version + 1),
  CONSTRAINT migration_checkpoint_event_subject_shape CHECK (
    (subject_kind = 'RUN' AND checkpoint_id IS NULL AND recovery_plan_id IS NULL)
    OR (subject_kind = 'CHECKPOINT' AND checkpoint_id IS NOT NULL AND recovery_plan_id IS NULL)
    OR (subject_kind = 'RECOVERY_PLAN' AND checkpoint_id IS NULL AND recovery_plan_id IS NOT NULL)),
  CONSTRAINT migration_checkpoint_event_key_unique UNIQUE (tenant_id, origin_port, idempotency_key),
  CONSTRAINT migration_checkpoint_event_run_fk FOREIGN KEY (run_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_rehearsal_run(run_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_checkpoint_event_checkpoint_fk FOREIGN KEY (checkpoint_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_checkpoint(checkpoint_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_checkpoint_event_plan_fk FOREIGN KEY (recovery_plan_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_recovery_plan(recovery_plan_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX migration_checkpoint_event_run_idx ON freebyrd_migration_readiness.migration_checkpoint_event (run_id, recorded_at_utc);

-- Gaps preserve evidence and are never deleted or reinterpreted; target reasons are the closed §5.3 set.
CREATE TABLE freebyrd_migration_readiness.migration_gap (
  gap_id uuid PRIMARY KEY,
  run_id uuid NOT NULL,
  checkpoint_id uuid NULL,
  origin_event_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  gap_kind text NOT NULL CHECK (gap_kind IN ('TARGET','RECONCILIATION')),
  severity text NOT NULL CHECK (severity IN ('BLOCKING','WARNING')),
  reason_code text NOT NULL,
  source_ref_kind text NOT NULL CHECK (source_ref_kind IN ('CHECKPOINT_POSITION','RECONCILIATION_RESULT')),
  source_ref_digest bytea NOT NULL CHECK (octet_length(source_ref_digest) = 32),
  target_contract_name text NULL,
  target_response_id uuid NULL,
  target_ref_digest bytea NULL CHECK (target_ref_digest IS NULL OR octet_length(target_ref_digest) = 32),
  gap_classification text NOT NULL CHECK (gap_classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  detected_evidence_digest bytea NOT NULL CHECK (octet_length(detected_evidence_digest) = 32),
  detected_at_utc timestamptz NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT migration_gap_reason_closed CHECK (
    (gap_kind = 'TARGET' AND reason_code IN ('UNKNOWN_TARGET_CONTRACT','U8_TARGET_STATUS_UNKNOWN',
      'U8_TARGET_STATUS_REJECTED','U8_TARGET_STATUS_REVOKED','U8_TARGET_STATUS_STALE','U8_TARGET_BINDING_MISMATCH'))
    OR (gap_kind = 'RECONCILIATION' AND reason_code IN ('U8_RECONCILIATION_MISMATCH','U8_RECONCILIATION_UNKNOWN'))),
  CONSTRAINT migration_gap_run_fk FOREIGN KEY (run_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_rehearsal_run(run_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_gap_checkpoint_fk FOREIGN KEY (checkpoint_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_checkpoint(checkpoint_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX migration_gap_run_idx ON freebyrd_migration_readiness.migration_gap (run_id, severity);

CREATE TABLE freebyrd_migration_readiness.migration_reconciliation_result (
  reconciliation_result_id uuid PRIMARY KEY,
  run_id uuid NOT NULL,
  checkpoint_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  mapping_set_digest bytea NOT NULL CHECK (octet_length(mapping_set_digest) = 32),
  expected_count bigint NOT NULL CHECK (expected_count >= 0),
  observed_count bigint NULL CHECK (observed_count IS NULL OR observed_count >= 0),
  expected_digest bytea NOT NULL CHECK (octet_length(expected_digest) = 32),
  observed_digest bytea NULL CHECK (observed_digest IS NULL OR octet_length(observed_digest) = 32),
  outcome text NOT NULL CHECK (outcome IN ('MATCH','MISMATCH','UNKNOWN','NOT_APPLICABLE')),
  outcome_evidence_digest bytea NOT NULL CHECK (octet_length(outcome_evidence_digest) = 32),
  gap_set_digest bytea NULL CHECK (gap_set_digest IS NULL OR octet_length(gap_set_digest) = 32),
  signoff_evidence_digest bytea NULL CHECK (signoff_evidence_digest IS NULL OR octet_length(signoff_evidence_digest) = 32),
  result_classification text NOT NULL CHECK (result_classification IN ('SUCCESS','BLOCKED')),
  checkpoint_state_after text NOT NULL CHECK (checkpoint_state_after IN ('PENDING','APPLIED','RECONCILED','BLOCKED')),
  result_reason_code text NOT NULL CHECK (result_reason_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  result_digest bytea NOT NULL CHECK (octet_length(result_digest) = 32),
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  principal_ref uuid NOT NULL,
  actor_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  classification text NOT NULL CHECK (classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  provenance_digest bytea NOT NULL CHECK (octet_length(provenance_digest) = 32),
  occurred_at_utc timestamptz NULL,
  received_at_utc timestamptz NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  audit_event_id uuid NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT migration_reconciliation_match_shape CHECK (outcome <> 'MATCH' OR (observed_count = expected_count
    AND observed_digest = expected_digest)),
  CONSTRAINT migration_reconciliation_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT migration_reconciliation_run_fk FOREIGN KEY (run_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_rehearsal_run(run_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_reconciliation_checkpoint_fk FOREIGN KEY (checkpoint_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_checkpoint(checkpoint_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- Append-only readiness assessments; a new assessment only moves the entity's current-assessment pointer.
CREATE TABLE freebyrd_migration_readiness.migration_readiness_assessment (
  assessment_id uuid PRIMARY KEY,
  source_entity_id uuid NOT NULL,
  source_inventory_id uuid NOT NULL,
  run_id uuid NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  assessment_version bigint NOT NULL CHECK (assessment_version >= 1),
  prior_readiness_state text NOT NULL CHECK (prior_readiness_state IN ('TBD','PENDING','BLOCKED','EVIDENCED','READY','NOT_APPLICABLE')),
  readiness_state text NOT NULL CHECK (readiness_state IN ('TBD','PENDING','BLOCKED','EVIDENCED','READY','NOT_APPLICABLE')),
  required_evidence_bitmap integer NOT NULL CHECK (required_evidence_bitmap BETWEEN 0 AND 255),
  required_evidence_digest bytea NOT NULL CHECK (octet_length(required_evidence_digest) = 32),
  known_gap_digest bytea NOT NULL CHECK (octet_length(known_gap_digest) = 32),
  mapping_set_digest bytea NULL CHECK (mapping_set_digest IS NULL OR octet_length(mapping_set_digest) = 32),
  trigger_code text NOT NULL CHECK (trigger_code IN ('RECONCILIATION_MATCH','RECONCILIATION_RESTRICTIVE',
    'RECONCILIATION_NOT_APPLICABLE','RUN_ADOPTED','RUN_COMPLETED','RUN_FAILED','TARGET_RESTRICTIVE')),
  origin_ref uuid NOT NULL,
  assessor_ref uuid NOT NULL,
  supersedes_assessment_id uuid NULL,
  assessment_digest bytea NOT NULL CHECK (octet_length(assessment_digest) = 32),
  assessed_at_utc timestamptz NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  -- §4.1 closed readiness edges; TBD->READY and READY->anything-but-BLOCKED are unrepresentable.
  CONSTRAINT migration_readiness_edge CHECK (
    (prior_readiness_state = 'TBD' AND readiness_state IN ('PENDING','BLOCKED','NOT_APPLICABLE'))
    OR (prior_readiness_state = 'PENDING' AND readiness_state IN ('BLOCKED','EVIDENCED'))
    OR (prior_readiness_state = 'BLOCKED' AND readiness_state IN ('PENDING','EVIDENCED'))
    OR (prior_readiness_state = 'EVIDENCED' AND readiness_state IN ('READY','BLOCKED'))
    OR (prior_readiness_state = 'READY' AND readiness_state = 'BLOCKED')),
  CONSTRAINT migration_readiness_ready_complete CHECK (readiness_state <> 'READY' OR required_evidence_bitmap = 255),
  CONSTRAINT migration_readiness_version_unique UNIQUE (source_entity_id, assessment_version),
  CONSTRAINT migration_readiness_entity_fk FOREIGN KEY (source_entity_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.source_entity_inventory(source_entity_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT migration_readiness_run_fk FOREIGN KEY (run_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.migration_rehearsal_run(run_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

ALTER TABLE freebyrd_migration_readiness.rehearsal_target_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.rehearsal_target_registry FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.synthetic_rehearsal_target_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.synthetic_rehearsal_target_status FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_rehearsal_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_rehearsal_run FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_checkpoint ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_checkpoint FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_recovery_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_recovery_plan FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_checkpoint_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_checkpoint_event FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_gap ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_gap FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_reconciliation_result ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_reconciliation_result FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_readiness_assessment ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.migration_readiness_assessment FORCE ROW LEVEL SECURITY;

-- §3.2 named registry/target-status policies: migration owner all; one read-only reader each.
CREATE POLICY u8_rehearsal_target_registry_migration_owner_all ON freebyrd_migration_readiness.rehearsal_target_registry
  TO fb_migration USING (true) WITH CHECK (true);
CREATE POLICY u8_rehearsal_target_registry_definer_read ON freebyrd_migration_readiness.rehearsal_target_registry
  FOR SELECT TO fb_migration_readiness_definer USING (true);
CREATE POLICY u8_synthetic_target_status_migration_owner_all ON freebyrd_migration_readiness.synthetic_rehearsal_target_status
  TO fb_migration USING (true) WITH CHECK (true);
-- The target owner holds no predecessor grant, so its policy reads the transaction settings directly (fail closed).
CREATE POLICY u8_synthetic_target_status_target_owner_read ON freebyrd_migration_readiness.synthetic_rehearsal_target_status
  FOR SELECT TO fb_migration_rehearsal_target_definer
  USING (tenant_id = nullif(btrim(current_setting('app.tenant_id', true)), '')::uuid
    AND location_id IS NOT DISTINCT FROM nullif(btrim(current_setting('app.location_id', true)), '')::uuid);
CREATE POLICY u8_migration_rehearsal_run_definer_scope ON freebyrd_migration_readiness.migration_rehearsal_run
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_migration_checkpoint_definer_scope ON freebyrd_migration_readiness.migration_checkpoint
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_migration_recovery_plan_definer_scope ON freebyrd_migration_readiness.migration_recovery_plan
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_migration_checkpoint_event_definer_scope ON freebyrd_migration_readiness.migration_checkpoint_event
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_migration_gap_definer_scope ON freebyrd_migration_readiness.migration_gap
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_migration_reconciliation_result_definer_scope ON freebyrd_migration_readiness.migration_reconciliation_result
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_migration_readiness_assessment_definer_scope ON freebyrd_migration_readiness.migration_readiness_assessment
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());

REVOKE ALL ON TABLE freebyrd_migration_readiness.rehearsal_target_registry,
  freebyrd_migration_readiness.synthetic_rehearsal_target_status, freebyrd_migration_readiness.migration_rehearsal_run,
  freebyrd_migration_readiness.migration_checkpoint, freebyrd_migration_readiness.migration_recovery_plan,
  freebyrd_migration_readiness.migration_checkpoint_event, freebyrd_migration_readiness.migration_gap,
  freebyrd_migration_readiness.migration_reconciliation_result,
  freebyrd_migration_readiness.migration_readiness_assessment FROM PUBLIC;

-- §3.4 relation roster for the M602 relations. Registry: readiness-definer SELECT only. Target status: target owner
-- SELECT only. Every other relation: readiness-definer SELECT+INSERT plus the listed fenced update columns.
GRANT SELECT ON TABLE freebyrd_migration_readiness.rehearsal_target_registry TO fb_migration_readiness_definer;
GRANT SELECT ON TABLE freebyrd_migration_readiness.synthetic_rehearsal_target_status TO fb_migration_rehearsal_target_definer;
GRANT SELECT, INSERT ON TABLE freebyrd_migration_readiness.migration_rehearsal_run,
  freebyrd_migration_readiness.migration_checkpoint, freebyrd_migration_readiness.migration_recovery_plan,
  freebyrd_migration_readiness.migration_checkpoint_event, freebyrd_migration_readiness.migration_gap,
  freebyrd_migration_readiness.migration_reconciliation_result,
  freebyrd_migration_readiness.migration_readiness_assessment TO fb_migration_readiness_definer;
GRANT UPDATE (run_state, state_version, changed_at_utc, ended_at_utc)
  ON TABLE freebyrd_migration_readiness.migration_rehearsal_run TO fb_migration_readiness_definer;
GRANT UPDATE (checkpoint_state, state_version, target_evidence_digest, blocked_reason_code, changed_at_utc)
  ON TABLE freebyrd_migration_readiness.migration_checkpoint TO fb_migration_readiness_definer;
GRANT UPDATE (recovery_state, state_version, changed_at_utc)
  ON TABLE freebyrd_migration_readiness.migration_recovery_plan TO fb_migration_readiness_definer;

COMMENT ON TABLE freebyrd_migration_readiness.rehearsal_target_registry IS 'U8: literal one-row LOCAL_SYNTHETIC target registry (U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS); created empty in M602; its sole row is inserted by fb_migration in M603; no generic, U7, provider or product target.';
COMMENT ON TABLE freebyrd_migration_readiness.synthetic_rehearsal_target_status IS 'U8: fixture-only LOCAL_SYNTHETIC target status evidence (CONFIRMED|REJECTED|UNKNOWN|REVOKED); seeded by the disposable bootstrap only; read only by the sealed target reader; never a predecessor, provider or product target.';
COMMENT ON TABLE freebyrd_migration_readiness.migration_rehearsal_run IS 'U8: LOCAL_SYNTHETIC rehearsal run (PLANNED..COMPLETED, FAILED->RECOVERY_REQUIRED); only state/version/time move with a fence; no source or target DML.';
COMMENT ON TABLE freebyrd_migration_readiness.migration_checkpoint IS 'U8: checkpoint (PENDING->APPLIED->RECONCILED, BLOCKED); no cursor skip; APPLIED requires exact fresh CONFIRMED target evidence.';
COMMENT ON TABLE freebyrd_migration_readiness.migration_recovery_plan IS 'U8: forward-only recovery evidence (PROPOSED|EVIDENCED|EXECUTED|REJECTED); never executes a destructive rollback.';
COMMENT ON TABLE freebyrd_migration_readiness.migration_checkpoint_event IS 'U8: append-only rehearsal event ledger for every run, checkpoint and recovery-plan state edge (expected version, request digest, audit).';
COMMENT ON TABLE freebyrd_migration_readiness.migration_gap IS 'U8: append-only gap evidence; target reasons are the closed §5.3 set; never deleted or reinterpreted.';
COMMENT ON TABLE freebyrd_migration_readiness.migration_reconciliation_result IS 'U8: append-only reconciliation evidence (MATCH|MISMATCH|UNKNOWN|NOT_APPLICABLE); MISMATCH/UNKNOWN block; no canonical data change.';
COMMENT ON TABLE freebyrd_migration_readiness.migration_readiness_assessment IS 'U8: append-only readiness assessment (closed §4.1 edges); READY is evidence-only and never activation.';

CREATE TYPE freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  source_entity_id uuid, mapping_ids uuid[], mapping_set_digest bytea, fixture_dataset_digest bytea,
  fixture_classification text, plan_digest bytea, checkpoint_partition_digest bytea, expected_target_contract_name text,
  expected_target_contract_version text
);
CREATE TYPE freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1 AS (
  target_contract_name text, target_contract_version text, target_response_id uuid, target_response_digest bytea,
  source_sequence bigint, tenant_id uuid, location_id uuid, scope_kind text, mapping_set_digest bytea,
  verification_timestamp_utc timestamptz
);
CREATE TYPE freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  run_id uuid, expected_run_version bigint, subject_kind text, requested_state text, checkpoint_id uuid,
  expected_checkpoint_version bigint, partition_code text, checkpoint_sequence bigint, source_position_digest bytea,
  content_digest bytea, mapping_set_digest bytea, input_count bigint, output_count bigint,
  target_evidence_ref freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1, gap_set_digest bytea,
  transition_reason_code text
);
CREATE TYPE freebyrd_migration_readiness.fb_u8_reconciliation_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  run_id uuid, checkpoint_id uuid, expected_checkpoint_version bigint, mapping_set_digest bytea, expected_count bigint,
  observed_count bigint, expected_digest bytea, observed_digest bytea, outcome text, outcome_evidence_digest bytea,
  gap_set_digest bytea, signoff_evidence_digest bytea
);
CREATE TYPE freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  plan_operation text, recovery_plan_id uuid, expected_plan_version bigint, run_id uuid,
  affected_checkpoint_set_digest bytea, gap_set_digest bytea, recovery_strategy text,
  successor_mapping_set_digest bytea, successor_plan_digest bytea, replay_from_checkpoint_id uuid,
  approval_evidence_digest bytea, successor_run_id uuid
);
CREATE TYPE freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid, tenant_id uuid, location_id uuid,
  scope_kind text, principal_ref uuid, correlation_id uuid, target_response_id uuid,
  expected_target_response_digest bytea, source_sequence bigint, mapping_set_digest bytea,
  verification_not_before_utc timestamptz, request_digest bytea
);
REVOKE ALL ON TYPE freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1,
  freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1,
  freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1,
  freebyrd_migration_readiness.fb_u8_reconciliation_request_v1,
  freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1,
  freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1 FROM PUBLIC;
GRANT USAGE ON TYPE freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1,
  freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1,
  freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1,
  freebyrd_migration_readiness.fb_u8_reconciliation_request_v1,
  freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1,
  freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1 TO fb_migration_readiness_definer;
-- The sealed reader's owner: schema and its own request-type USAGE only (no predecessor grant of any kind).
GRANT USAGE ON SCHEMA freebyrd_migration_readiness TO fb_migration_rehearsal_target_definer;
GRANT USAGE ON TYPE freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1
  TO fb_migration_rehearsal_target_definer;
GRANT CREATE ON SCHEMA freebyrd_migration_readiness TO fb_migration_rehearsal_target_definer, fb_migration_readiness_definer;
RESET ROLE;

SET ROLE fb_migration_rehearsal_target_definer;

-- §5.3 sealed LOCAL_SYNTHETIC target status reader (not a public port): static, read-only, no external mechanism.
CREATE FUNCTION freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(
  p_request freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1
) RETURNS TABLE(target_response_id uuid, target_contract_name text, target_contract_version text, tenant_id uuid,
  location_id uuid, scope_kind text, source_sequence bigint, mapping_set_digest bytea, target_response_digest bytea,
  target_status text, verified_at_utc timestamptz, target_fact_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_row record;
  v_fact bytea;
  v_reason text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.synthetic-rehearsal-target-status'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_TARGET_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.target_response_id,
       p_request.expected_target_response_digest, p_request.source_sequence, p_request.mapping_set_digest,
       p_request.verification_not_before_utc, p_request.request_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_TARGET_REQUEST_INCOMPLETE';
  END IF;
  -- Typed SET LOCAL context equality, read directly from the transaction settings (no predecessor helper grant).
  IF p_request.tenant_id IS DISTINCT FROM nullif(btrim(current_setting('app.tenant_id', true)), '')::uuid
     OR p_request.principal_ref IS DISTINCT FROM nullif(btrim(current_setting('app.principal_id', true)), '')::uuid
     OR p_request.correlation_id IS DISTINCT FROM nullif(btrim(current_setting('app.correlation_id', true)), '')::uuid
     OR p_request.location_id IS DISTINCT FROM nullif(btrim(current_setting('app.location_id', true)), '')::uuid
     OR p_request.scope_kind NOT IN ('TENANT','LOCATION')
     OR (p_request.scope_kind = 'TENANT') <> (p_request.location_id IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_TARGET_SCOPE_CONTEXT_MISMATCH';
  END IF;
  IF octet_length(p_request.expected_target_response_digest) <> 32 OR octet_length(p_request.mapping_set_digest) <> 32
     OR octet_length(p_request.request_digest) <> 32 OR p_request.source_sequence < 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_TARGET_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.synthetic-rehearsal-target-status|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.correlation_id::text, p_request.target_response_id::text,
      encode(p_request.expected_target_response_digest,'hex'), p_request.source_sequence::text,
      encode(p_request.mapping_set_digest,'hex'),
      to_char(p_request.verification_not_before_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_TARGET_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT s.target_response_id, s.target_contract_name, s.target_contract_version, s.tenant_id, s.location_id,
         s.scope_kind, s.source_sequence, s.mapping_set_digest, s.target_response_digest, s.target_status,
         s.verified_at_utc, s.target_fact_digest
    INTO v_row
    FROM freebyrd_migration_readiness.synthetic_rehearsal_target_status s
    WHERE s.target_response_id = p_request.target_response_id;
  IF NOT FOUND THEN
    -- Absent (or out-of-scope) response: one restrictive, payload-free binding result.
    v_fact := sha256(convert_to('freebyrd.u8.synthetic-rehearsal-target-fact|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[NULL, 'freebyrd.u8.synthetic-rehearsal-target-status', '1', NULL, NULL, NULL, NULL, NULL,
        NULL, 'UNKNOWN', NULL]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    RETURN QUERY SELECT NULL::uuid, 'freebyrd.u8.synthetic-rehearsal-target-status'::text, '1'::text, NULL::uuid,
      NULL::uuid, NULL::text, NULL::bigint, NULL::bytea, NULL::bytea, 'UNKNOWN'::text, NULL::timestamptz, v_fact,
      'U8_TARGET_BINDING_MISMATCH'::text;
    RETURN;
  END IF;
  v_fact := sha256(convert_to('freebyrd.u8.synthetic-rehearsal-target-fact|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_row.target_response_id::text, v_row.target_contract_name, v_row.target_contract_version,
      v_row.tenant_id::text, v_row.location_id::text, v_row.scope_kind, v_row.source_sequence::text,
      encode(v_row.mapping_set_digest,'hex'), encode(v_row.target_response_digest,'hex'), v_row.target_status,
      to_char(v_row.verified_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_row.target_fact_digest <> v_fact OR v_row.tenant_id <> p_request.tenant_id
     OR v_row.location_id IS DISTINCT FROM p_request.location_id OR v_row.scope_kind <> p_request.scope_kind
     OR v_row.target_response_digest <> p_request.expected_target_response_digest
     OR v_row.source_sequence <> p_request.source_sequence OR v_row.mapping_set_digest <> p_request.mapping_set_digest THEN
    v_reason := 'U8_TARGET_BINDING_MISMATCH';
  ELSIF v_row.target_status = 'UNKNOWN' THEN
    v_reason := 'U8_TARGET_STATUS_UNKNOWN';
  ELSIF v_row.target_status = 'REJECTED' THEN
    v_reason := 'U8_TARGET_STATUS_REJECTED';
  ELSIF v_row.target_status = 'REVOKED' THEN
    v_reason := 'U8_TARGET_STATUS_REVOKED';
  ELSIF v_row.verified_at_utc < p_request.verification_not_before_utc OR v_row.verified_at_utc > clock_timestamp() THEN
    v_reason := 'U8_TARGET_STATUS_STALE';
  ELSE
    v_reason := NULL;
  END IF;
  RETURN QUERY SELECT v_row.target_response_id, v_row.target_contract_name, v_row.target_contract_version,
    v_row.tenant_id, v_row.location_id, v_row.scope_kind, v_row.source_sequence, v_row.mapping_set_digest,
    v_row.target_response_digest, v_row.target_status, v_row.verified_at_utc, v_fact, v_reason;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(
  freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1)
  IS 'U8 sealed LOCAL_SYNTHETIC target status reader (freebyrd.u8.synthetic-rehearsal-target-status/1); read-only; owner fb_migration_rehearsal_target_definer; sole non-owner caller fb_migration_readiness_definer; not a public port and never a target write.';
RESET ROLE;

SET ROLE fb_migration_readiness_definer;

-- §5.2 start_synthetic_rehearsal_v1: validated mapping revision set + LOCAL_SYNTHETIC fixture metadata -> PLANNED run.
CREATE FUNCTION freebyrd_migration_readiness.start_synthetic_rehearsal_v1(
  p_request freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1
) RETURNS TABLE(subject_id uuid, classification text, state text, evidence_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_entity record;
  v_set_digest bytea;
  v_run_id uuid;
  v_audit uuid;
  v_evidence bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.rehearsal-start'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.source_entity_id, p_request.mapping_ids,
       p_request.mapping_set_digest, p_request.fixture_dataset_digest, p_request.fixture_classification,
       p_request.plan_digest, p_request.checkpoint_partition_digest, p_request.expected_target_contract_name,
       p_request.expected_target_contract_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF p_request.fixture_classification <> 'LOCAL_SYNTHETIC' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_NON_LOCAL_CLASSIFICATION';
  END IF;
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.mapping_set_digest) <> 32 OR octet_length(p_request.fixture_dataset_digest) <> 32
     OR octet_length(p_request.plan_digest) <> 32 OR octet_length(p_request.checkpoint_partition_digest) <> 32
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR cardinality(p_request.mapping_ids) NOT BETWEEN 1 AND 256 OR array_position(p_request.mapping_ids, NULL) IS NOT NULL
     OR (SELECT count(DISTINCT m) FROM unnest(p_request.mapping_ids) m) <> cardinality(p_request.mapping_ids) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.rehearsal-start|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.source_entity_id::text, array_to_string(p_request.mapping_ids, ','),
      encode(p_request.mapping_set_digest,'hex'), encode(p_request.fixture_dataset_digest,'hex'),
      p_request.fixture_classification, encode(p_request.plan_digest,'hex'),
      encode(p_request.checkpoint_partition_digest,'hex'), p_request.expected_target_contract_name,
      p_request.expected_target_contract_version]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-run-key|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT r.run_id, r.request_digest, r.run_evidence_digest INTO v_existing
    FROM freebyrd_migration_readiness.migration_rehearsal_run r
    WHERE r.tenant_id = p_request.tenant_id AND r.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.run_id, 'SUCCESS'::text, 'PLANNED'::text, v_existing.run_evidence_digest,
      'U8_REHEARSAL_PLANNED'::text;
    RETURN;
  END IF;
  -- Only the literal registered synthetic target contract may be expected; anything else is an unknown contract.
  IF p_request.expected_target_contract_name <> 'freebyrd.u8.synthetic-rehearsal-target-status'
     OR p_request.expected_target_contract_version <> '1' THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'UNKNOWN_TARGET_CONTRACT'::text;
    RETURN;
  END IF;
  SELECT e.source_entity_id, e.source_inventory_id, e.entity_state INTO v_entity
    FROM freebyrd_migration_readiness.source_entity_inventory e WHERE e.source_entity_id = p_request.source_entity_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF v_entity.entity_state = 'BLOCKED' THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, 'BLOCKED'::text, NULL::bytea, 'U8_ENTITY_BLOCKED'::text;
    RETURN;
  END IF;
  -- Every mapping: visible, this entity, latest revision, VALIDATED, effective now, crosswalk DECLARED.
  IF EXISTS (SELECT 1 FROM unnest(p_request.mapping_ids) AS want(id)
             WHERE NOT EXISTS (
               SELECT 1 FROM freebyrd_migration_readiness.field_mapping m
                 JOIN freebyrd_migration_readiness.mapping_crosswalk_rule c ON c.field_mapping_id = m.field_mapping_id
                WHERE m.field_mapping_id = want.id AND m.source_entity_id = p_request.source_entity_id
                  AND m.mapping_state = 'VALIDATED' AND c.rule_state = 'DECLARED'
                  AND m.effective_from_utc <= v_now AND (m.effective_until_utc IS NULL OR m.effective_until_utc > v_now)
                  AND NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.field_mapping n
                                  WHERE n.source_entity_id = m.source_entity_id AND n.source_field_code = m.source_field_code
                                    AND n.target_contract_name = m.target_contract_name
                                    AND n.target_contract_version = m.target_contract_version
                                    AND n.target_field_code = m.target_field_code
                                    AND n.mapping_revision > m.mapping_revision))) THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_MAPPING_SET_NOT_VALIDATED'::text;
    RETURN;
  END IF;
  -- Server recomputation of the mapping revision-set digest: ids ascending with their declared mapping digests.
  v_set_digest := sha256(convert_to('freebyrd.u8.mapping-set|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM (SELECT p, row_number() OVER (ORDER BY k COLLATE "C", n) AS o
            FROM (SELECT m.field_mapping_id::text AS k, 1 AS n, m.field_mapping_id::text AS p
                    FROM freebyrd_migration_readiness.field_mapping m WHERE m.field_mapping_id = ANY (p_request.mapping_ids)
                  UNION ALL
                  SELECT m.field_mapping_id::text, 2, encode(m.mapping_digest,'hex')
                    FROM freebyrd_migration_readiness.field_mapping m WHERE m.field_mapping_id = ANY (p_request.mapping_ids)) parts
         ) ordered), 'UTF8'));
  IF v_set_digest <> p_request.mapping_set_digest THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_MAPPING_DIGEST_MISMATCH'::text;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_rehearsal_run r
             WHERE r.tenant_id = p_request.tenant_id AND r.location_id IS NOT DISTINCT FROM p_request.location_id
               AND r.plan_digest = p_request.plan_digest) THEN
    RETURN QUERY SELECT NULL::uuid, 'REJECTED'::text, NULL::text, NULL::bytea, 'U8_PLAN_ALREADY_STARTED'::text;
    RETURN;
  END IF;
  v_run_id := gen_random_uuid();
  v_audit := gen_random_uuid();
  v_evidence := sha256(convert_to('freebyrd.u8.rehearsal-run-evidence|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_run_id::text, p_request.source_entity_id::text, encode(p_request.mapping_set_digest,'hex'),
      encode(p_request.fixture_dataset_digest,'hex'), 'LOCAL_SYNTHETIC', encode(p_request.plan_digest,'hex'),
      encode(p_request.checkpoint_partition_digest,'hex'), 'PLANNED']::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_migration_readiness.migration_rehearsal_run(run_id, source_inventory_id, source_entity_id,
    tenant_id, location_id, scope_kind, mapping_ids, mapping_set_digest, fixture_dataset_digest, fixture_classification,
    plan_digest, checkpoint_partition_digest, expected_target_contract_name, expected_target_contract_version, run_state,
    state_version, run_evidence_digest, started_at_utc, changed_at_utc, request_id, idempotency_key, request_digest,
    principal_ref, actor_ref, correlation_id, causation_id, classification, provenance_digest, occurred_at_utc,
    received_at_utc, recorded_at_utc, audit_event_id)
  VALUES (v_run_id, v_entity.source_inventory_id, p_request.source_entity_id, p_request.tenant_id, p_request.location_id,
    p_request.scope_kind, p_request.mapping_ids, p_request.mapping_set_digest, p_request.fixture_dataset_digest,
    'LOCAL_SYNTHETIC', p_request.plan_digest, p_request.checkpoint_partition_digest,
    p_request.expected_target_contract_name, p_request.expected_target_contract_version, 'PLANNED', 1, v_evidence,
    v_now, v_now, p_request.request_id, p_request.idempotency_key, v_digest, p_request.principal_ref,
    p_request.actor_ref, p_request.correlation_id, p_request.causation_id, p_request.classification,
    p_request.provenance_digest, p_request.occurred_at_utc, p_request.received_at_utc, v_now, v_audit);
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U8_MIGRATION_READINESS', 'U8_REHEARSAL_RUN', v_run_id, 'U8_REHEARSAL_PLANNED',
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u8-run:' || v_run_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_run_id, 'SUCCESS'::text, 'PLANNED'::text, v_evidence, 'U8_REHEARSAL_PLANNED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.start_synthetic_rehearsal_v1(
  freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.start_synthetic_rehearsal_v1(freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1)
  IS 'U8 M602 port (freebyrd.u8.rehearsal-start/1): LOCAL_SYNTHETIC only; validated, current, digest-bound mapping set; PLANNED run, not a source import; same key/digest returns the run; sole grantee fb_migration_readiness_runtime.';

-- §5.2/§5.3 advance_rehearsal_checkpoint_v1: fenced run edges, checkpoint open, and checkpoint APPLIED only on an exact
-- fresh CONFIRMED sealed target read; every closed restrictive outcome atomically appends a gap and BLOCKs.
CREATE FUNCTION freebyrd_migration_readiness.advance_rehearsal_checkpoint_v1(
  p_request freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1
) RETURNS TABLE(subject_id uuid, classification text, state text, evidence_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_floor timestamptz := clock_timestamp() - interval '1 hour';
  v_digest bytea;
  v_existing record;
  v_run record;
  v_cp record;
  v_reg record;
  v_reg_found boolean;
  v_reg_count integer;
  v_t record;
  v_t_rows integer := 0;
  v_ref freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1;
  v_tr_digest bytea;
  v_tr_request_id uuid;
  v_tr_key uuid;
  v_fact bytea;
  v_reason text;
  v_next text;
  v_event_id uuid;
  v_event_digest bytea;
  v_audit uuid;
  v_cp_id uuid;
  v_seq bigint;
  v_rows integer;
  v_target_evidence bytea;
  v_trigger text;
  v_ent record;
  v_inv record;
  v_from text;
  v_goal text;
  v_to text;
  v_bitmap integer;
  v_gap_count integer;
  v_assessment_id uuid;
  v_req_evidence bytea;
  v_known_gap bytea;
  v_assessment_digest bytea;
  v_fn constant text := 'freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1)';
  v_rr constant text := 'freebyrd.u8.synthetic-rehearsal-target-status/1|request:contract_name,contract_version,request_id,idempotency_key,tenant_id,location_id,scope_kind,principal_ref,correlation_id,target_response_id,expected_target_response_digest,source_sequence,mapping_set_digest,verification_not_before_utc,request_digest|return:target_response_id,target_contract_name,target_contract_version,tenant_id,location_id,scope_kind,source_sequence,mapping_set_digest,target_response_digest,target_status,verified_at_utc,target_fact_digest,reason_code';
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.checkpoint-advance'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.run_id, p_request.expected_run_version,
       p_request.subject_kind, p_request.requested_state) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  v_ref := p_request.target_evidence_ref;
  -- Closed request shapes: RUN edge | CHECKPOINT open (PENDING) | CHECKPOINT apply (APPLIED).
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.expected_run_version < 1
     OR (p_request.gap_set_digest IS NOT NULL AND octet_length(p_request.gap_set_digest) <> 32)
     OR (p_request.transition_reason_code IS NOT NULL AND p_request.transition_reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$')
     OR NOT (
       (p_request.subject_kind = 'RUN' AND p_request.requested_state IN ('EXPANDED','BACKFILLING','RECONCILING','ADOPTED',
          'OBSERVING','CONTRACTING','COMPLETED','FAILED','RECOVERY_REQUIRED')
        AND num_nulls(p_request.checkpoint_id, p_request.expected_checkpoint_version, p_request.partition_code,
          p_request.checkpoint_sequence, p_request.source_position_digest, p_request.content_digest,
          p_request.mapping_set_digest, p_request.input_count, p_request.output_count) = 9
        AND v_ref IS NULL)
       OR (p_request.subject_kind = 'CHECKPOINT' AND p_request.requested_state = 'PENDING'
        AND p_request.checkpoint_id IS NULL AND p_request.expected_checkpoint_version IS NULL AND v_ref IS NULL
        AND num_nulls(p_request.partition_code, p_request.checkpoint_sequence, p_request.source_position_digest,
          p_request.content_digest, p_request.mapping_set_digest, p_request.input_count, p_request.output_count) = 0
        AND p_request.partition_code ~ '^[A-Z][A-Z0-9_]{2,63}$' AND p_request.checkpoint_sequence >= 1
        AND p_request.input_count >= 0 AND p_request.output_count >= 0
        AND octet_length(p_request.source_position_digest) = 32 AND octet_length(p_request.content_digest) = 32
        AND octet_length(p_request.mapping_set_digest) = 32)
       OR (p_request.subject_kind = 'CHECKPOINT' AND p_request.requested_state = 'APPLIED'
        AND num_nulls(p_request.checkpoint_id, p_request.expected_checkpoint_version, p_request.source_position_digest,
          p_request.content_digest, p_request.mapping_set_digest) = 0 AND NOT (v_ref IS NULL)
        AND p_request.expected_checkpoint_version >= 1 AND octet_length(p_request.source_position_digest) = 32
        AND octet_length(p_request.content_digest) = 32 AND octet_length(p_request.mapping_set_digest) = 32)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  -- The evidence reference is a typed locator only: complete and well-formed, never itself evidence. (A composite is
  -- "IS NULL" only when every field is NULL; NOT (x IS NULL) is used because a TENANT ref has a NULL location_id.)
  IF NOT (v_ref IS NULL) AND (num_nulls(v_ref.target_contract_name, v_ref.target_contract_version, v_ref.target_response_id,
       v_ref.target_response_digest, v_ref.source_sequence, v_ref.tenant_id, v_ref.scope_kind, v_ref.mapping_set_digest,
       v_ref.verification_timestamp_utc) > 0
     OR octet_length(v_ref.target_response_digest) <> 32 OR octet_length(v_ref.mapping_set_digest) <> 32) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.checkpoint-advance|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.run_id::text, p_request.expected_run_version::text, p_request.subject_kind, p_request.requested_state,
      p_request.checkpoint_id::text, p_request.expected_checkpoint_version::text, p_request.partition_code,
      p_request.checkpoint_sequence::text, encode(p_request.source_position_digest,'hex'),
      encode(p_request.content_digest,'hex'), encode(p_request.mapping_set_digest,'hex'), p_request.input_count::text,
      p_request.output_count::text, v_ref.target_contract_name, v_ref.target_contract_version,
      v_ref.target_response_id::text, encode(v_ref.target_response_digest,'hex'), v_ref.source_sequence::text,
      v_ref.tenant_id::text, v_ref.location_id::text, v_ref.scope_kind, encode(v_ref.mapping_set_digest,'hex'),
      to_char(v_ref.verification_timestamp_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      encode(p_request.gap_set_digest,'hex'), p_request.transition_reason_code]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-advance-key|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT ev.event_id, ev.request_digest, ev.subject_kind, ev.run_id, ev.checkpoint_id, ev.result_classification,
         ev.to_state, ev.event_digest, ev.reason_code
    INTO v_existing
    FROM freebyrd_migration_readiness.migration_checkpoint_event ev
    WHERE ev.tenant_id = p_request.tenant_id AND ev.origin_port = 'ADVANCE' AND ev.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT coalesce(v_existing.checkpoint_id, v_existing.run_id), v_existing.result_classification::text,
      v_existing.to_state::text, v_existing.event_digest, v_existing.reason_code::text;
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-run|' || p_request.run_id::text, 0));
  SELECT r.run_id, r.source_inventory_id, r.source_entity_id, r.mapping_ids, r.mapping_set_digest, r.run_state,
         r.state_version
    INTO v_run
    FROM freebyrd_migration_readiness.migration_rehearsal_run r WHERE r.run_id = p_request.run_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF v_run.state_version <> p_request.expected_run_version THEN
    RETURN QUERY SELECT v_run.run_id, 'REJECTED'::text, v_run.run_state::text, NULL::bytea, 'U8_EXPECTED_VERSION_CONFLICT'::text;
    RETURN;
  END IF;
  v_gap_count := (SELECT count(*) FROM freebyrd_migration_readiness.migration_gap g
                  WHERE g.run_id = v_run.run_id AND g.severity = 'BLOCKING');
  v_audit := gen_random_uuid();
  v_event_id := gen_random_uuid();

  IF p_request.subject_kind = 'RUN' THEN
    -- §4.1 rehearsal edges: the fixed forward chain (OBSERVING mandatory), FAILED from any non-terminal state,
    -- and FAILED -> RECOVERY_REQUIRED.
    v_next := CASE v_run.run_state WHEN 'PLANNED' THEN 'EXPANDED' WHEN 'EXPANDED' THEN 'BACKFILLING'
      WHEN 'BACKFILLING' THEN 'RECONCILING' WHEN 'RECONCILING' THEN 'ADOPTED' WHEN 'ADOPTED' THEN 'OBSERVING'
      WHEN 'OBSERVING' THEN 'CONTRACTING' WHEN 'CONTRACTING' THEN 'COMPLETED' ELSE NULL END;
    IF NOT ((v_next IS NOT NULL AND p_request.requested_state = v_next)
            OR (p_request.requested_state = 'FAILED'
                AND v_run.run_state NOT IN ('COMPLETED','FAILED','RECOVERY_REQUIRED'))
            OR (p_request.requested_state = 'RECOVERY_REQUIRED' AND v_run.run_state = 'FAILED')) THEN
      RETURN QUERY SELECT v_run.run_id, 'REJECTED'::text, v_run.run_state::text, NULL::bytea,
        'U8_STATE_TRANSITION_NOT_ALLOWED'::text;
      RETURN;
    END IF;
    IF p_request.requested_state = 'FAILED' AND p_request.transition_reason_code IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
    END IF;
    IF p_request.requested_state NOT IN ('FAILED','RECOVERY_REQUIRED') THEN
      IF v_gap_count > 0 THEN
        RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea, 'U8_RUN_BLOCKED_BY_GAP'::text;
        RETURN;
      END IF;
      IF (p_request.requested_state = 'RECONCILING'
          AND (NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c WHERE c.run_id = v_run.run_id)
               OR EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c
                          WHERE c.run_id = v_run.run_id AND c.checkpoint_state NOT IN ('APPLIED','RECONCILED'))))
         OR (p_request.requested_state = 'ADOPTED'
          AND EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c
                      WHERE c.run_id = v_run.run_id AND c.checkpoint_state <> 'RECONCILED')) THEN
        RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea,
          'U8_RUN_PRECONDITION_UNMET'::text;
        RETURN;
      END IF;
    END IF;
    UPDATE freebyrd_migration_readiness.migration_rehearsal_run r
      SET run_state = p_request.requested_state, state_version = r.state_version + 1, changed_at_utc = v_now,
          ended_at_utc = CASE WHEN p_request.requested_state IN ('COMPLETED','FAILED') THEN v_now ELSE r.ended_at_utc END
      WHERE r.run_id = v_run.run_id AND r.state_version = p_request.expected_run_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_EXPECTED_VERSION_CONFLICT';
    END IF;
    v_event_digest := sha256(convert_to('freebyrd.u8.rehearsal-event|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_event_id::text, v_run.run_id::text, NULL, NULL, 'RUN', v_run.run_state,
        p_request.requested_state, v_run.state_version::text, (v_run.state_version + 1)::text,
        coalesce(p_request.transition_reason_code, 'U8_RUN_STATE_ADVANCED'), encode(v_digest,'hex')]::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_migration_readiness.migration_checkpoint_event(event_id, run_id, tenant_id, location_id,
      scope_kind, origin_port, subject_kind, from_state, to_state, from_version, to_version, result_classification,
      reason_code, event_evidence_digest, event_digest, request_id, idempotency_key, request_digest, principal_ref,
      actor_ref, correlation_id, causation_id, classification, provenance_digest, occurred_at_utc, received_at_utc,
      recorded_at_utc, audit_event_id)
    VALUES (v_event_id, v_run.run_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind, 'ADVANCE', 'RUN',
      v_run.run_state, p_request.requested_state, v_run.state_version, v_run.state_version + 1, 'SUCCESS',
      coalesce(p_request.transition_reason_code, 'U8_RUN_STATE_ADVANCED'), p_request.gap_set_digest, v_event_digest,
      p_request.request_id, p_request.idempotency_key, v_digest, p_request.principal_ref, p_request.actor_ref,
      p_request.correlation_id, p_request.causation_id, p_request.classification, p_request.provenance_digest,
      p_request.occurred_at_utc, p_request.received_at_utc, v_now, v_audit);
    v_trigger := CASE p_request.requested_state WHEN 'ADOPTED' THEN 'RUN_ADOPTED' WHEN 'COMPLETED' THEN 'RUN_COMPLETED'
      WHEN 'FAILED' THEN 'RUN_FAILED' ELSE NULL END;
    v_run.run_state := p_request.requested_state;
  ELSIF p_request.requested_state = 'PENDING' THEN
    IF v_run.run_state <> 'BACKFILLING' THEN
      RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea,
        'U8_RUN_STATE_DOES_NOT_ADMIT_CHECKPOINT'::text;
      RETURN;
    END IF;
    IF v_gap_count > 0 THEN
      RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea, 'U8_RUN_BLOCKED_BY_GAP'::text;
      RETURN;
    END IF;
    IF p_request.mapping_set_digest <> v_run.mapping_set_digest THEN
      RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea, 'U8_MAPPING_DIGEST_MISMATCH'::text;
      RETURN;
    END IF;
    -- No cursor skip or reorder: the next sequence in the partition only.
    v_seq := (SELECT coalesce(max(c.checkpoint_sequence), 0) FROM freebyrd_migration_readiness.migration_checkpoint c
              WHERE c.run_id = v_run.run_id AND c.partition_code = p_request.partition_code);
    IF p_request.checkpoint_sequence <> v_seq + 1 THEN
      RETURN QUERY SELECT v_run.run_id, 'REJECTED'::text, v_run.run_state::text, NULL::bytea,
        'U8_CHECKPOINT_SEQUENCE_CONFLICT'::text;
      RETURN;
    END IF;
    v_cp_id := gen_random_uuid();
    INSERT INTO freebyrd_migration_readiness.migration_checkpoint(checkpoint_id, run_id, tenant_id, location_id,
      scope_kind, partition_code, checkpoint_sequence, source_position_digest, content_digest, mapping_set_digest,
      input_count, output_count, checkpoint_state, state_version, created_at_utc, changed_at_utc)
    VALUES (v_cp_id, v_run.run_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      p_request.partition_code, p_request.checkpoint_sequence, p_request.source_position_digest, p_request.content_digest,
      p_request.mapping_set_digest, p_request.input_count, p_request.output_count, 'PENDING', 1, v_now, v_now);
    v_event_digest := sha256(convert_to('freebyrd.u8.rehearsal-event|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_event_id::text, v_run.run_id::text, v_cp_id::text, NULL, 'CHECKPOINT', NULL, 'PENDING',
        '0', '1', 'U8_CHECKPOINT_OPENED', encode(v_digest,'hex')]::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_migration_readiness.migration_checkpoint_event(event_id, run_id, checkpoint_id, tenant_id,
      location_id, scope_kind, origin_port, subject_kind, from_state, to_state, from_version, to_version,
      result_classification, reason_code, event_evidence_digest, event_digest, request_id, idempotency_key,
      request_digest, principal_ref, actor_ref, correlation_id, causation_id, classification, provenance_digest,
      occurred_at_utc, received_at_utc, recorded_at_utc, audit_event_id)
    VALUES (v_event_id, v_run.run_id, v_cp_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      'ADVANCE', 'CHECKPOINT', NULL, 'PENDING', 0, 1, 'SUCCESS', 'U8_CHECKPOINT_OPENED', p_request.gap_set_digest,
      v_event_digest, p_request.request_id, p_request.idempotency_key, v_digest, p_request.principal_ref,
      p_request.actor_ref, p_request.correlation_id, p_request.causation_id, p_request.classification,
      p_request.provenance_digest, p_request.occurred_at_utc, p_request.received_at_utc, v_now, v_audit);
    PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U8_MIGRATION_READINESS', 'U8_MIGRATION_CHECKPOINT', v_cp_id, 'U8_CHECKPOINT_OPENED',
      'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u8-advance:' || v_event_id::text,
      encode(v_digest,'hex'));
    RETURN QUERY SELECT v_cp_id, 'SUCCESS'::text, 'PENDING'::text, v_event_digest, 'U8_CHECKPOINT_OPENED'::text;
    RETURN;
  ELSE
    -- CHECKPOINT -> APPLIED.
    IF v_run.run_state <> 'BACKFILLING' THEN
      RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea,
        'U8_RUN_STATE_DOES_NOT_ADMIT_CHECKPOINT'::text;
      RETURN;
    END IF;
    IF v_gap_count > 0 THEN
      RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea, 'U8_RUN_BLOCKED_BY_GAP'::text;
      RETURN;
    END IF;
    SELECT c.checkpoint_id, c.checkpoint_sequence, c.partition_code, c.source_position_digest, c.content_digest,
           c.mapping_set_digest, c.checkpoint_state, c.state_version
      INTO v_cp
      FROM freebyrd_migration_readiness.migration_checkpoint c
      WHERE c.checkpoint_id = p_request.checkpoint_id AND c.run_id = v_run.run_id FOR UPDATE;
    IF NOT FOUND THEN
      RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
      RETURN;
    END IF;
    IF v_cp.state_version <> p_request.expected_checkpoint_version THEN
      RETURN QUERY SELECT v_cp.checkpoint_id, 'REJECTED'::text, v_cp.checkpoint_state::text, NULL::bytea,
        'U8_EXPECTED_VERSION_CONFLICT'::text;
      RETURN;
    END IF;
    IF v_cp.checkpoint_state <> 'PENDING' THEN
      RETURN QUERY SELECT v_cp.checkpoint_id, 'REJECTED'::text, v_cp.checkpoint_state::text, NULL::bytea,
        'U8_STATE_TRANSITION_NOT_ALLOWED'::text;
      RETURN;
    END IF;
    IF p_request.mapping_set_digest <> v_cp.mapping_set_digest OR p_request.mapping_set_digest <> v_run.mapping_set_digest
       OR p_request.source_position_digest <> v_cp.source_position_digest
       OR p_request.content_digest <> v_cp.content_digest THEN
      RETURN QUERY SELECT v_cp.checkpoint_id, 'RESTRICTED'::text, v_cp.checkpoint_state::text, NULL::bytea,
        'U8_MAPPING_DIGEST_MISMATCH'::text;
      RETURN;
    END IF;

    -- (1) literal one-row registry, exact function identity/owner, and the literal evidence-reference contract.
    SELECT g.registry_code, g.target_contract_name, g.target_contract_version, g.target_function_identity,
           g.target_function_identity_digest, g.request_return_contract_digest, g.target_owner_role,
           g.evidence_classification, g.read_only, g.availability_posture
      INTO v_reg
      FROM freebyrd_migration_readiness.rehearsal_target_registry g
      WHERE g.registry_code = 'U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS';
    v_reg_found := FOUND;
    v_reg_count := (SELECT count(*) FROM freebyrd_migration_readiness.rehearsal_target_registry);
    v_reason := NULL;
    IF NOT v_reg_found OR v_reg_count <> 1 THEN
      v_reason := 'UNKNOWN_TARGET_CONTRACT';
    ELSIF v_reg.target_contract_name <> 'freebyrd.u8.synthetic-rehearsal-target-status'
       OR v_reg.target_contract_version <> '1' OR v_reg.target_function_identity <> v_fn
       OR v_reg.target_function_identity_digest <> sha256(convert_to(v_fn, 'UTF8'))
       OR v_reg.request_return_contract_digest <> sha256(convert_to(v_rr, 'UTF8'))
       OR v_reg.target_owner_role <> 'fb_migration_rehearsal_target_definer'
       OR v_reg.evidence_classification <> 'LOCAL_SYNTHETIC' OR NOT v_reg.read_only
       OR v_reg.availability_posture <> 'LOCAL_SYNTHETIC_ONLY'
       OR to_regprocedure(v_fn) IS NULL
       OR (SELECT pg_get_userbyid(pr.proowner) FROM pg_catalog.pg_proc pr WHERE pr.oid = to_regprocedure(v_fn))
          IS DISTINCT FROM 'fb_migration_rehearsal_target_definer'
       OR v_ref.target_contract_name <> v_reg.target_contract_name
       OR v_ref.target_contract_version <> v_reg.target_contract_version THEN
      v_reason := 'UNKNOWN_TARGET_CONTRACT';
    ELSIF v_ref.tenant_id <> p_request.tenant_id OR v_ref.location_id IS DISTINCT FROM p_request.location_id
       OR v_ref.scope_kind <> p_request.scope_kind OR v_ref.source_sequence <> v_cp.checkpoint_sequence
       OR v_ref.mapping_set_digest <> v_cp.mapping_set_digest THEN
      v_reason := 'U8_TARGET_BINDING_MISMATCH';
    END IF;

    -- (2) build the read request from the locator plus server-derived scope/fence, and call the sealed reader.
    IF v_reason IS NULL THEN
      v_tr_request_id := gen_random_uuid();
      v_tr_key := gen_random_uuid();
      v_tr_digest := sha256(convert_to('freebyrd.u8.synthetic-rehearsal-target-status|1|' || (SELECT string_agg(
          CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
        FROM unnest(ARRAY['freebyrd.u8.synthetic-rehearsal-target-status', '1', v_tr_request_id::text, v_tr_key::text,
          p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind, p_request.principal_ref::text,
          p_request.correlation_id::text, v_ref.target_response_id::text, encode(v_ref.target_response_digest,'hex'),
          v_cp.checkpoint_sequence::text, encode(v_cp.mapping_set_digest,'hex'),
          to_char(v_floor AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
        WITH ORDINALITY AS u(p,o)), 'UTF8'));
      BEGIN
        FOR v_t IN
          SELECT * FROM freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(
            ROW('freebyrd.u8.synthetic-rehearsal-target-status', '1', v_tr_request_id, v_tr_key, p_request.tenant_id,
                p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
                v_ref.target_response_id, v_ref.target_response_digest, v_cp.checkpoint_sequence,
                v_cp.mapping_set_digest, v_floor, v_tr_digest
            )::freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1)
        LOOP
          v_t_rows := v_t_rows + 1;
        END LOOP;
      EXCEPTION WHEN OTHERS THEN
        -- Unavailable function, type/ACL/path failure or reader error: post-call uncertainty, restrictive.
        v_reason := 'UNKNOWN_TARGET_CONTRACT';
      END;
      IF v_reason IS NULL AND v_t_rows <> 1 THEN
        v_reason := 'UNKNOWN_TARGET_CONTRACT';
      END IF;
    END IF;

    -- (3) compare every returned binding and recompute the target fact digest; only exact fresh CONFIRMED proceeds.
    IF v_reason IS NULL THEN
      v_fact := sha256(convert_to('freebyrd.u8.synthetic-rehearsal-target-fact|1|' || (SELECT string_agg(
          CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
        FROM unnest(ARRAY[v_t.target_response_id::text, v_t.target_contract_name, v_t.target_contract_version,
          v_t.tenant_id::text, v_t.location_id::text, v_t.scope_kind, v_t.source_sequence::text,
          encode(v_t.mapping_set_digest,'hex'), encode(v_t.target_response_digest,'hex'), v_t.target_status,
          to_char(v_t.verified_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
        WITH ORDINALITY AS u(p,o)), 'UTF8'));
      IF v_t.target_contract_name IS DISTINCT FROM v_reg.target_contract_name
         OR v_t.target_contract_version IS DISTINCT FROM v_reg.target_contract_version
         OR v_t.target_response_id IS DISTINCT FROM v_ref.target_response_id
         OR v_t.target_response_digest IS DISTINCT FROM v_ref.target_response_digest
         OR v_t.tenant_id IS DISTINCT FROM p_request.tenant_id OR v_t.location_id IS DISTINCT FROM p_request.location_id
         OR v_t.scope_kind IS DISTINCT FROM p_request.scope_kind
         OR v_t.source_sequence IS DISTINCT FROM v_cp.checkpoint_sequence
         OR v_t.mapping_set_digest IS DISTINCT FROM v_cp.mapping_set_digest
         OR v_t.verified_at_utc IS DISTINCT FROM v_ref.verification_timestamp_utc
         OR v_t.target_fact_digest IS DISTINCT FROM v_fact
         OR v_t.reason_code IS NOT DISTINCT FROM 'U8_TARGET_BINDING_MISMATCH' THEN
        v_reason := 'U8_TARGET_BINDING_MISMATCH';
      ELSIF v_t.target_status = 'UNKNOWN' THEN
        v_reason := 'U8_TARGET_STATUS_UNKNOWN';
      ELSIF v_t.target_status = 'REJECTED' THEN
        v_reason := 'U8_TARGET_STATUS_REJECTED';
      ELSIF v_t.target_status = 'REVOKED' THEN
        v_reason := 'U8_TARGET_STATUS_REVOKED';
      ELSIF v_t.target_status IS DISTINCT FROM 'CONFIRMED' THEN
        v_reason := 'UNKNOWN_TARGET_CONTRACT';
      ELSIF v_t.verified_at_utc < v_floor OR v_t.verified_at_utc > clock_timestamp()
         OR v_t.reason_code IS NOT DISTINCT FROM 'U8_TARGET_STATUS_STALE' THEN
        v_reason := 'U8_TARGET_STATUS_STALE';
      ELSIF v_t.reason_code IS NOT NULL THEN
        v_reason := 'UNKNOWN_TARGET_CONTRACT';
      END IF;
    END IF;

    IF v_reason IS NULL THEN
      v_target_evidence := sha256(convert_to('freebyrd.u8.target-evidence|1|' || v_cp.checkpoint_id::text || '|'
        || encode(v_fact,'hex') || '|' || encode(v_t.target_response_digest,'hex'), 'UTF8'));
      v_next := 'APPLIED';
      UPDATE freebyrd_migration_readiness.migration_checkpoint c
        SET checkpoint_state = 'APPLIED', state_version = c.state_version + 1, target_evidence_digest = v_target_evidence,
            changed_at_utc = v_now
        WHERE c.checkpoint_id = v_cp.checkpoint_id AND c.state_version = p_request.expected_checkpoint_version;
    ELSE
      v_next := 'BLOCKED';
      UPDATE freebyrd_migration_readiness.migration_checkpoint c
        SET checkpoint_state = 'BLOCKED', state_version = c.state_version + 1, blocked_reason_code = v_reason,
            changed_at_utc = v_now
        WHERE c.checkpoint_id = v_cp.checkpoint_id AND c.state_version = p_request.expected_checkpoint_version;
    END IF;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_EXPECTED_VERSION_CONFLICT';
    END IF;
    v_event_digest := sha256(convert_to('freebyrd.u8.rehearsal-event|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_event_id::text, v_run.run_id::text, v_cp.checkpoint_id::text, NULL, 'CHECKPOINT', 'PENDING',
        v_next, v_cp.state_version::text, (v_cp.state_version + 1)::text, coalesce(v_reason, 'U8_CHECKPOINT_APPLIED'),
        encode(v_digest,'hex')]::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_migration_readiness.migration_checkpoint_event(event_id, run_id, checkpoint_id, tenant_id,
      location_id, scope_kind, origin_port, subject_kind, from_state, to_state, from_version, to_version,
      result_classification, reason_code, event_evidence_digest, event_digest, request_id, idempotency_key,
      request_digest, principal_ref, actor_ref, correlation_id, causation_id, classification, provenance_digest,
      occurred_at_utc, received_at_utc, recorded_at_utc, audit_event_id)
    VALUES (v_event_id, v_run.run_id, v_cp.checkpoint_id, p_request.tenant_id, p_request.location_id,
      p_request.scope_kind, 'ADVANCE', 'CHECKPOINT', 'PENDING', v_next, v_cp.state_version, v_cp.state_version + 1,
      CASE WHEN v_reason IS NULL THEN 'SUCCESS' ELSE 'BLOCKED' END, coalesce(v_reason, 'U8_CHECKPOINT_APPLIED'),
      v_target_evidence, v_event_digest, p_request.request_id, p_request.idempotency_key, v_digest,
      p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.causation_id,
      p_request.classification, p_request.provenance_digest, p_request.occurred_at_utc, p_request.received_at_utc,
      v_now, v_audit);
    IF v_reason IS NOT NULL THEN
      -- Atomic restrictive outcome: durable gap evidence; no target write and no retry.
      INSERT INTO freebyrd_migration_readiness.migration_gap(gap_id, run_id, checkpoint_id, origin_event_id, tenant_id,
        location_id, scope_kind, gap_kind, severity, reason_code, source_ref_kind, source_ref_digest,
        target_contract_name, target_response_id, target_ref_digest, gap_classification, detected_evidence_digest,
        detected_at_utc)
      VALUES (gen_random_uuid(), v_run.run_id, v_cp.checkpoint_id, v_event_id, p_request.tenant_id, p_request.location_id,
        p_request.scope_kind, 'TARGET', 'BLOCKING', v_reason, 'CHECKPOINT_POSITION', v_cp.source_position_digest,
        v_ref.target_contract_name, v_ref.target_response_id, v_ref.target_response_digest, p_request.classification,
        v_event_digest, v_now);
      v_trigger := 'TARGET_RESTRICTIVE';
    END IF;
  END IF;

  -- §4.1 readiness evaluation: at most one allowed edge; a new append-only assessment and a fenced pointer move.
  IF v_trigger IS NOT NULL THEN
    SELECT e.current_assessment_id, e.current_assessment_version, e.sample_profile_digest INTO v_ent
      FROM freebyrd_migration_readiness.source_entity_inventory e WHERE e.source_entity_id = v_run.source_entity_id
      FOR UPDATE;
    SELECT i.system_of_record, i.source_owner_digest, i.source_contract_name, i.source_contract_version,
           i.profile_digest, i.access_certification_digest
      INTO v_inv
      FROM freebyrd_migration_readiness.source_inventory i WHERE i.source_inventory_id = v_run.source_inventory_id;
    v_from := coalesce((SELECT a.readiness_state FROM freebyrd_migration_readiness.migration_readiness_assessment a
                        WHERE a.assessment_id = v_ent.current_assessment_id), 'TBD');
    v_gap_count := (SELECT count(*) FROM freebyrd_migration_readiness.migration_gap g
                    WHERE g.run_id = v_run.run_id AND g.severity = 'BLOCKING');
    v_bitmap := (CASE WHEN v_inv.system_of_record <> 'UNKNOWN' AND v_inv.source_owner_digest IS NOT NULL THEN 1 ELSE 0 END)
      + (CASE WHEN v_inv.source_contract_name IS NOT NULL AND v_inv.source_contract_version IS NOT NULL THEN 2 ELSE 0 END)
      + (CASE WHEN v_inv.profile_digest IS NOT NULL AND v_ent.sample_profile_digest IS NOT NULL THEN 4 ELSE 0 END)
      + (CASE WHEN v_inv.access_certification_digest IS NOT NULL THEN 8 ELSE 0 END)
      + (CASE WHEN NOT EXISTS (SELECT 1 FROM unnest(v_run.mapping_ids) AS want(id)
                               WHERE NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.field_mapping m
                                   JOIN freebyrd_migration_readiness.mapping_crosswalk_rule c
                                     ON c.field_mapping_id = m.field_mapping_id
                                  WHERE m.field_mapping_id = want.id AND m.mapping_state = 'VALIDATED'
                                    AND c.rule_state = 'DECLARED')) THEN 16 ELSE 0 END)
      + (CASE WHEN v_run.run_state = 'COMPLETED' THEN 32 ELSE 0 END)
      + (CASE WHEN EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c WHERE c.run_id = v_run.run_id)
               AND NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c
                               WHERE c.run_id = v_run.run_id AND c.checkpoint_state <> 'RECONCILED') THEN 64 ELSE 0 END)
      + (CASE WHEN EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_reconciliation_result r
                           WHERE r.run_id = v_run.run_id AND r.outcome = 'MATCH'
                             AND r.signoff_evidence_digest IS NOT NULL) THEN 128 ELSE 0 END);
    IF v_trigger IN ('TARGET_RESTRICTIVE','RUN_FAILED') OR v_gap_count > 0 THEN
      v_goal := 'BLOCKED';
    ELSIF v_bitmap = 255 THEN
      v_goal := 'READY';
    ELSIF (v_bitmap & 64) = 64 THEN
      v_goal := 'EVIDENCED';
    ELSE
      v_goal := 'PENDING';
    END IF;
    v_to := NULL;
    IF v_goal = 'BLOCKED' THEN
      IF v_from IN ('TBD','PENDING','EVIDENCED','READY') THEN v_to := 'BLOCKED'; END IF;
    ELSIF v_from = 'TBD' THEN
      v_to := 'PENDING';
    ELSIF v_from = 'PENDING' AND v_goal IN ('EVIDENCED','READY') THEN
      v_to := 'EVIDENCED';
    ELSIF v_from = 'BLOCKED' THEN
      v_to := CASE WHEN v_goal IN ('EVIDENCED','READY') THEN 'EVIDENCED' ELSE 'PENDING' END;
    ELSIF v_from = 'EVIDENCED' AND v_goal = 'READY' THEN
      v_to := 'READY';
    END IF;
    IF v_to IS NOT NULL THEN
      v_assessment_id := gen_random_uuid();
      v_req_evidence := sha256(convert_to('freebyrd.u8.required-evidence|1|' || v_bitmap::text || '|'
        || v_run.run_id::text || '|' || encode(v_run.mapping_set_digest,'hex'), 'UTF8'));
      v_known_gap := sha256(convert_to('freebyrd.u8.known-gaps|1|' || coalesce((SELECT string_agg(g.gap_id::text || ':'
        || g.reason_code, ',' ORDER BY g.gap_id) FROM freebyrd_migration_readiness.migration_gap g
        WHERE g.run_id = v_run.run_id), ''), 'UTF8'));
      v_assessment_digest := sha256(convert_to('freebyrd.u8.readiness-assessment|1|' || (SELECT string_agg(
          CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
        FROM unnest(ARRAY[v_assessment_id::text, v_run.source_entity_id::text, v_run.run_id::text,
          (v_ent.current_assessment_version + 1)::text, v_from, v_to, v_bitmap::text, encode(v_req_evidence,'hex'),
          encode(v_known_gap,'hex'), v_trigger, v_event_id::text]::text[])
        WITH ORDINALITY AS u(p,o)), 'UTF8'));
      INSERT INTO freebyrd_migration_readiness.migration_readiness_assessment(assessment_id, source_entity_id,
        source_inventory_id, run_id, tenant_id, location_id, scope_kind, assessment_version, prior_readiness_state,
        readiness_state, required_evidence_bitmap, required_evidence_digest, known_gap_digest, mapping_set_digest,
        trigger_code, origin_ref, assessor_ref, supersedes_assessment_id, assessment_digest, assessed_at_utc)
      VALUES (v_assessment_id, v_run.source_entity_id, v_run.source_inventory_id, v_run.run_id, p_request.tenant_id,
        p_request.location_id, p_request.scope_kind, v_ent.current_assessment_version + 1, v_from, v_to, v_bitmap,
        v_req_evidence, v_known_gap, v_run.mapping_set_digest, v_trigger, v_event_id, p_request.principal_ref,
        v_ent.current_assessment_id, v_assessment_digest, v_now);
      UPDATE freebyrd_migration_readiness.source_entity_inventory e
        SET current_assessment_id = v_assessment_id, current_assessment_version = e.current_assessment_version + 1,
            changed_at_utc = v_now
        WHERE e.source_entity_id = v_run.source_entity_id
          AND e.current_assessment_version = v_ent.current_assessment_version;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_EXPECTED_VERSION_CONFLICT';
      END IF;
    END IF;
  END IF;

  IF p_request.subject_kind = 'RUN' THEN
    PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U8_MIGRATION_READINESS', 'U8_REHEARSAL_RUN', v_run.run_id, 'U8_RUN_STATE_ADVANCED',
      'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u8-advance:' || v_event_id::text,
      encode(v_digest,'hex'));
    RETURN QUERY SELECT v_run.run_id, 'SUCCESS'::text, p_request.requested_state::text, v_event_digest,
      coalesce(p_request.transition_reason_code, 'U8_RUN_STATE_ADVANCED')::text;
    RETURN;
  END IF;
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U8_MIGRATION_READINESS', 'U8_MIGRATION_CHECKPOINT', v_cp.checkpoint_id,
    CASE WHEN v_reason IS NULL THEN 'U8_CHECKPOINT_APPLIED' ELSE 'U8_CHECKPOINT_BLOCKED' END,
    CASE WHEN v_reason IS NULL THEN 'SUCCESS' ELSE v_reason END, p_request.correlation_id, p_request.causation_id,
    'u8-advance:' || v_event_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_cp.checkpoint_id, CASE WHEN v_reason IS NULL THEN 'SUCCESS' ELSE 'BLOCKED' END::text,
    v_next::text, v_event_digest, coalesce(v_reason, 'U8_CHECKPOINT_APPLIED')::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.advance_rehearsal_checkpoint_v1(
  freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.advance_rehearsal_checkpoint_v1(freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1)
  IS 'U8 M602 port (freebyrd.u8.checkpoint-advance/1): fenced run edges and checkpoint open/apply; APPLIED only on an exact fresh CONFIRMED sealed target read; every closed §5.3 restrictive reason atomically appends a gap and BLOCKs; no target write or retry; sole grantee fb_migration_readiness_runtime.';

-- §5.2 record_reconciliation_result_v1: append-only evidence; MATCH reconciles, MISMATCH/UNKNOWN block with a gap.
CREATE FUNCTION freebyrd_migration_readiness.record_reconciliation_result_v1(
  p_request freebyrd_migration_readiness.fb_u8_reconciliation_request_v1
) RETURNS TABLE(subject_id uuid, classification text, state text, evidence_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_run record;
  v_cp record;
  v_result_id uuid;
  v_event_id uuid;
  v_event_digest bytea;
  v_result_digest bytea;
  v_audit uuid;
  v_next text;
  v_reason text;
  v_class text;
  v_rows integer;
  v_trigger text;
  v_ent record;
  v_inv record;
  v_from text;
  v_goal text;
  v_to text;
  v_bitmap integer;
  v_gap_count integer;
  v_assessment_id uuid;
  v_req_evidence bytea;
  v_known_gap bytea;
  v_assessment_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.reconciliation-record'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.run_id, p_request.checkpoint_id,
       p_request.expected_checkpoint_version, p_request.mapping_set_digest, p_request.expected_count,
       p_request.expected_digest, p_request.outcome, p_request.outcome_evidence_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.mapping_set_digest) <> 32 OR octet_length(p_request.expected_digest) <> 32
     OR octet_length(p_request.outcome_evidence_digest) <> 32
     OR (p_request.observed_digest IS NOT NULL AND octet_length(p_request.observed_digest) <> 32)
     OR (p_request.gap_set_digest IS NOT NULL AND octet_length(p_request.gap_set_digest) <> 32)
     OR (p_request.signoff_evidence_digest IS NOT NULL AND octet_length(p_request.signoff_evidence_digest) <> 32)
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.outcome NOT IN ('MATCH','MISMATCH','UNKNOWN','NOT_APPLICABLE')
     OR p_request.expected_count < 0 OR p_request.observed_count < 0 OR p_request.expected_checkpoint_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  -- The declared outcome must be consistent with the evidence; it is never reinterpreted.
  IF (p_request.outcome = 'MATCH' AND (p_request.observed_count IS DISTINCT FROM p_request.expected_count
        OR p_request.observed_digest IS DISTINCT FROM p_request.expected_digest))
     OR (p_request.outcome = 'MISMATCH' AND (p_request.observed_count IS NULL OR p_request.observed_digest IS NULL
        OR (p_request.observed_count = p_request.expected_count AND p_request.observed_digest = p_request.expected_digest)))
     OR (p_request.outcome <> 'MATCH' AND p_request.signoff_evidence_digest IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_RECONCILIATION_INCONSISTENT';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.reconciliation-record|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.run_id::text, p_request.checkpoint_id::text, p_request.expected_checkpoint_version::text,
      encode(p_request.mapping_set_digest,'hex'), p_request.expected_count::text, p_request.observed_count::text,
      encode(p_request.expected_digest,'hex'), encode(p_request.observed_digest,'hex'), p_request.outcome,
      encode(p_request.outcome_evidence_digest,'hex'), encode(p_request.gap_set_digest,'hex'),
      encode(p_request.signoff_evidence_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-reconciliation-key|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT r.reconciliation_result_id, r.request_digest, r.result_classification, r.checkpoint_state_after,
         r.result_digest, r.result_reason_code
    INTO v_existing
    FROM freebyrd_migration_readiness.migration_reconciliation_result r
    WHERE r.tenant_id = p_request.tenant_id AND r.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.reconciliation_result_id, v_existing.result_classification::text,
      v_existing.checkpoint_state_after::text, v_existing.result_digest, v_existing.result_reason_code::text;
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-run|' || p_request.run_id::text, 0));
  SELECT r.run_id, r.source_inventory_id, r.source_entity_id, r.mapping_ids, r.mapping_set_digest, r.run_state,
         r.state_version
    INTO v_run
    FROM freebyrd_migration_readiness.migration_rehearsal_run r WHERE r.run_id = p_request.run_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF v_run.run_state NOT IN ('BACKFILLING','RECONCILING') THEN
    RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea,
      'U8_RUN_STATE_DOES_NOT_ADMIT_RECONCILIATION'::text;
    RETURN;
  END IF;
  SELECT c.checkpoint_id, c.checkpoint_state, c.state_version, c.mapping_set_digest, c.source_position_digest INTO v_cp
    FROM freebyrd_migration_readiness.migration_checkpoint c
    WHERE c.checkpoint_id = p_request.checkpoint_id AND c.run_id = v_run.run_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF v_cp.state_version <> p_request.expected_checkpoint_version THEN
    RETURN QUERY SELECT v_cp.checkpoint_id, 'REJECTED'::text, v_cp.checkpoint_state::text, NULL::bytea,
      'U8_EXPECTED_VERSION_CONFLICT'::text;
    RETURN;
  END IF;
  IF p_request.outcome <> 'NOT_APPLICABLE' AND v_cp.checkpoint_state <> 'APPLIED' THEN
    RETURN QUERY SELECT v_cp.checkpoint_id, 'REJECTED'::text, v_cp.checkpoint_state::text, NULL::bytea,
      'U8_STATE_TRANSITION_NOT_ALLOWED'::text;
    RETURN;
  END IF;
  IF p_request.mapping_set_digest <> v_cp.mapping_set_digest THEN
    RETURN QUERY SELECT v_cp.checkpoint_id, 'RESTRICTED'::text, v_cp.checkpoint_state::text, NULL::bytea,
      'U8_MAPPING_DIGEST_MISMATCH'::text;
    RETURN;
  END IF;
  v_result_id := gen_random_uuid();
  v_event_id := gen_random_uuid();
  v_audit := gen_random_uuid();
  IF p_request.outcome = 'MATCH' THEN
    v_next := 'RECONCILED'; v_reason := 'U8_RECONCILIATION_MATCHED'; v_class := 'SUCCESS'; v_trigger := 'RECONCILIATION_MATCH';
  ELSIF p_request.outcome = 'MISMATCH' THEN
    v_next := 'BLOCKED'; v_reason := 'U8_RECONCILIATION_MISMATCH'; v_class := 'BLOCKED'; v_trigger := 'RECONCILIATION_RESTRICTIVE';
  ELSIF p_request.outcome = 'UNKNOWN' THEN
    v_next := 'BLOCKED'; v_reason := 'U8_RECONCILIATION_UNKNOWN'; v_class := 'BLOCKED'; v_trigger := 'RECONCILIATION_RESTRICTIVE';
  ELSE
    v_next := v_cp.checkpoint_state; v_reason := 'U8_RECONCILIATION_NOT_APPLICABLE'; v_class := 'SUCCESS';
    v_trigger := 'RECONCILIATION_NOT_APPLICABLE';
  END IF;
  v_result_digest := sha256(convert_to('freebyrd.u8.reconciliation-result|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_result_id::text, v_run.run_id::text, v_cp.checkpoint_id::text,
      encode(p_request.mapping_set_digest,'hex'), p_request.expected_count::text, p_request.observed_count::text,
      encode(p_request.expected_digest,'hex'), encode(p_request.observed_digest,'hex'), p_request.outcome,
      encode(p_request.outcome_evidence_digest,'hex'), v_next]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_migration_readiness.migration_reconciliation_result(reconciliation_result_id, run_id,
    checkpoint_id, tenant_id, location_id, scope_kind, mapping_set_digest, expected_count, observed_count,
    expected_digest, observed_digest, outcome, outcome_evidence_digest, gap_set_digest, signoff_evidence_digest,
    result_classification, checkpoint_state_after, result_reason_code, result_digest, request_id, idempotency_key,
    request_digest, principal_ref, actor_ref, correlation_id, causation_id, classification, provenance_digest,
    occurred_at_utc, received_at_utc, recorded_at_utc, audit_event_id)
  VALUES (v_result_id, v_run.run_id, v_cp.checkpoint_id, p_request.tenant_id, p_request.location_id,
    p_request.scope_kind, p_request.mapping_set_digest, p_request.expected_count, p_request.observed_count,
    p_request.expected_digest, p_request.observed_digest, p_request.outcome, p_request.outcome_evidence_digest,
    p_request.gap_set_digest, p_request.signoff_evidence_digest, v_class, v_next, v_reason, v_result_digest,
    p_request.request_id, p_request.idempotency_key, v_digest, p_request.principal_ref, p_request.actor_ref,
    p_request.correlation_id, p_request.causation_id, p_request.classification, p_request.provenance_digest,
    p_request.occurred_at_utc, p_request.received_at_utc, v_now, v_audit);
  IF p_request.outcome <> 'NOT_APPLICABLE' THEN
    UPDATE freebyrd_migration_readiness.migration_checkpoint c
      SET checkpoint_state = v_next, state_version = c.state_version + 1,
          blocked_reason_code = CASE WHEN v_next = 'BLOCKED' THEN v_reason ELSE NULL END, changed_at_utc = v_now
      WHERE c.checkpoint_id = v_cp.checkpoint_id AND c.state_version = p_request.expected_checkpoint_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_EXPECTED_VERSION_CONFLICT';
    END IF;
    v_event_digest := sha256(convert_to('freebyrd.u8.rehearsal-event|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_event_id::text, v_run.run_id::text, v_cp.checkpoint_id::text, NULL, 'CHECKPOINT', 'APPLIED',
        v_next, v_cp.state_version::text, (v_cp.state_version + 1)::text, v_reason, encode(v_digest,'hex')]::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_migration_readiness.migration_checkpoint_event(event_id, run_id, checkpoint_id, tenant_id,
      location_id, scope_kind, origin_port, subject_kind, from_state, to_state, from_version, to_version,
      result_classification, reason_code, event_evidence_digest, event_digest, request_id, idempotency_key,
      request_digest, principal_ref, actor_ref, correlation_id, causation_id, classification, provenance_digest,
      occurred_at_utc, received_at_utc, recorded_at_utc, audit_event_id)
    VALUES (v_event_id, v_run.run_id, v_cp.checkpoint_id, p_request.tenant_id, p_request.location_id,
      p_request.scope_kind, 'RECONCILIATION', 'CHECKPOINT', 'APPLIED', v_next, v_cp.state_version,
      v_cp.state_version + 1, v_class, v_reason, v_result_digest, v_event_digest, p_request.request_id,
      p_request.idempotency_key, v_digest, p_request.principal_ref, p_request.actor_ref, p_request.correlation_id,
      p_request.causation_id, p_request.classification, p_request.provenance_digest, p_request.occurred_at_utc,
      p_request.received_at_utc, v_now, v_audit);
    IF v_next = 'BLOCKED' THEN
      INSERT INTO freebyrd_migration_readiness.migration_gap(gap_id, run_id, checkpoint_id, origin_event_id, tenant_id,
        location_id, scope_kind, gap_kind, severity, reason_code, source_ref_kind, source_ref_digest,
        gap_classification, detected_evidence_digest, detected_at_utc)
      VALUES (gen_random_uuid(), v_run.run_id, v_cp.checkpoint_id, v_event_id, p_request.tenant_id,
        p_request.location_id, p_request.scope_kind, 'RECONCILIATION', 'BLOCKING', v_reason, 'RECONCILIATION_RESULT',
        v_result_digest, p_request.classification, p_request.outcome_evidence_digest, v_now);
    END IF;
  END IF;

  -- §4.1 readiness evaluation (identical rule to advance_rehearsal_checkpoint_v1). A NOT_APPLICABLE outcome is
  -- recorded evidence only and never moves entity readiness (NOT_APPLICABLE has no outgoing edge).
  IF v_trigger <> 'RECONCILIATION_NOT_APPLICABLE' THEN
  SELECT e.current_assessment_id, e.current_assessment_version, e.sample_profile_digest INTO v_ent
    FROM freebyrd_migration_readiness.source_entity_inventory e WHERE e.source_entity_id = v_run.source_entity_id
    FOR UPDATE;
  SELECT i.system_of_record, i.source_owner_digest, i.source_contract_name, i.source_contract_version,
         i.profile_digest, i.access_certification_digest
    INTO v_inv
    FROM freebyrd_migration_readiness.source_inventory i WHERE i.source_inventory_id = v_run.source_inventory_id;
  v_from := coalesce((SELECT a.readiness_state FROM freebyrd_migration_readiness.migration_readiness_assessment a
                      WHERE a.assessment_id = v_ent.current_assessment_id), 'TBD');
  v_gap_count := (SELECT count(*) FROM freebyrd_migration_readiness.migration_gap g
                  WHERE g.run_id = v_run.run_id AND g.severity = 'BLOCKING');
  v_bitmap := (CASE WHEN v_inv.system_of_record <> 'UNKNOWN' AND v_inv.source_owner_digest IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN v_inv.source_contract_name IS NOT NULL AND v_inv.source_contract_version IS NOT NULL THEN 2 ELSE 0 END)
    + (CASE WHEN v_inv.profile_digest IS NOT NULL AND v_ent.sample_profile_digest IS NOT NULL THEN 4 ELSE 0 END)
    + (CASE WHEN v_inv.access_certification_digest IS NOT NULL THEN 8 ELSE 0 END)
    + (CASE WHEN NOT EXISTS (SELECT 1 FROM unnest(v_run.mapping_ids) AS want(id)
                             WHERE NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.field_mapping m
                                 JOIN freebyrd_migration_readiness.mapping_crosswalk_rule c
                                   ON c.field_mapping_id = m.field_mapping_id
                                WHERE m.field_mapping_id = want.id AND m.mapping_state = 'VALIDATED'
                                  AND c.rule_state = 'DECLARED')) THEN 16 ELSE 0 END)
    + (CASE WHEN v_run.run_state = 'COMPLETED' THEN 32 ELSE 0 END)
    + (CASE WHEN EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c WHERE c.run_id = v_run.run_id)
             AND NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c
                             WHERE c.run_id = v_run.run_id AND c.checkpoint_state <> 'RECONCILED') THEN 64 ELSE 0 END)
    + (CASE WHEN EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_reconciliation_result r
                         WHERE r.run_id = v_run.run_id AND r.outcome = 'MATCH'
                           AND r.signoff_evidence_digest IS NOT NULL) THEN 128 ELSE 0 END);
  IF v_trigger = 'RECONCILIATION_RESTRICTIVE' OR v_gap_count > 0 THEN
    v_goal := 'BLOCKED';
  ELSIF v_bitmap = 255 THEN
    v_goal := 'READY';
  ELSIF (v_bitmap & 64) = 64 THEN
    v_goal := 'EVIDENCED';
  ELSE
    v_goal := 'PENDING';
  END IF;
  v_to := NULL;
  IF v_goal = 'BLOCKED' THEN
    IF v_from IN ('TBD','PENDING','EVIDENCED','READY') THEN v_to := 'BLOCKED'; END IF;
  ELSIF v_from = 'TBD' THEN
    v_to := 'PENDING';
  ELSIF v_from = 'PENDING' AND v_goal IN ('EVIDENCED','READY') THEN
    v_to := 'EVIDENCED';
  ELSIF v_from = 'BLOCKED' THEN
    v_to := CASE WHEN v_goal IN ('EVIDENCED','READY') THEN 'EVIDENCED' ELSE 'PENDING' END;
  ELSIF v_from = 'EVIDENCED' AND v_goal = 'READY' THEN
    v_to := 'READY';
  END IF;
  IF v_to IS NOT NULL THEN
    v_assessment_id := gen_random_uuid();
    v_req_evidence := sha256(convert_to('freebyrd.u8.required-evidence|1|' || v_bitmap::text || '|'
      || v_run.run_id::text || '|' || encode(v_run.mapping_set_digest,'hex'), 'UTF8'));
    v_known_gap := sha256(convert_to('freebyrd.u8.known-gaps|1|' || coalesce((SELECT string_agg(g.gap_id::text || ':'
      || g.reason_code, ',' ORDER BY g.gap_id) FROM freebyrd_migration_readiness.migration_gap g
      WHERE g.run_id = v_run.run_id), ''), 'UTF8'));
    v_assessment_digest := sha256(convert_to('freebyrd.u8.readiness-assessment|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_assessment_id::text, v_run.source_entity_id::text, v_run.run_id::text,
        (v_ent.current_assessment_version + 1)::text, v_from, v_to, v_bitmap::text, encode(v_req_evidence,'hex'),
        encode(v_known_gap,'hex'), v_trigger, v_result_id::text]::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_migration_readiness.migration_readiness_assessment(assessment_id, source_entity_id,
      source_inventory_id, run_id, tenant_id, location_id, scope_kind, assessment_version, prior_readiness_state,
      readiness_state, required_evidence_bitmap, required_evidence_digest, known_gap_digest, mapping_set_digest,
      trigger_code, origin_ref, assessor_ref, supersedes_assessment_id, assessment_digest, assessed_at_utc)
    VALUES (v_assessment_id, v_run.source_entity_id, v_run.source_inventory_id, v_run.run_id, p_request.tenant_id,
      p_request.location_id, p_request.scope_kind, v_ent.current_assessment_version + 1, v_from, v_to, v_bitmap,
      v_req_evidence, v_known_gap, v_run.mapping_set_digest, v_trigger, v_result_id, p_request.principal_ref,
      v_ent.current_assessment_id, v_assessment_digest, v_now);
    UPDATE freebyrd_migration_readiness.source_entity_inventory e
      SET current_assessment_id = v_assessment_id, current_assessment_version = e.current_assessment_version + 1,
          changed_at_utc = v_now
      WHERE e.source_entity_id = v_run.source_entity_id AND e.current_assessment_version = v_ent.current_assessment_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_EXPECTED_VERSION_CONFLICT';
    END IF;
  END IF;
  END IF;
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U8_MIGRATION_READINESS', 'U8_RECONCILIATION_RESULT', v_result_id,
    'U8_RECONCILIATION_RECORDED', CASE WHEN v_class = 'SUCCESS' THEN 'SUCCESS' ELSE v_reason END,
    p_request.correlation_id, p_request.causation_id, 'u8-reconciliation:' || v_result_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_result_id, v_class::text, v_next::text, v_result_digest, v_reason::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.record_reconciliation_result_v1(
  freebyrd_migration_readiness.fb_u8_reconciliation_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.record_reconciliation_result_v1(freebyrd_migration_readiness.fb_u8_reconciliation_request_v1)
  IS 'U8 M602 port (freebyrd.u8.reconciliation-record/1): append-only typed reconciliation evidence; only MATCH reconciles the checkpoint; MISMATCH/UNKNOWN block it and record a gap; no canonical data change; sole grantee fb_migration_readiness_runtime.';

-- §5.2 record_migration_recovery_plan_v1: forward-only recovery evidence; it never executes recovery itself.
CREATE FUNCTION freebyrd_migration_readiness.record_migration_recovery_plan_v1(
  p_request freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1
) RETURNS TABLE(subject_id uuid, classification text, state text, evidence_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_run record;
  v_plan record;
  v_successor record;
  v_plan_id uuid;
  v_event_id uuid;
  v_event_digest bytea;
  v_evidence bytea;
  v_audit uuid;
  v_next text;
  v_rows integer;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.recovery-plan-record'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.plan_operation, p_request.run_id) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR (p_request.affected_checkpoint_set_digest IS NOT NULL AND octet_length(p_request.affected_checkpoint_set_digest) <> 32)
     OR (p_request.gap_set_digest IS NOT NULL AND octet_length(p_request.gap_set_digest) <> 32)
     OR (p_request.successor_mapping_set_digest IS NOT NULL AND octet_length(p_request.successor_mapping_set_digest) <> 32)
     OR (p_request.successor_plan_digest IS NOT NULL AND octet_length(p_request.successor_plan_digest) <> 32)
     OR (p_request.approval_evidence_digest IS NOT NULL AND octet_length(p_request.approval_evidence_digest) <> 32)
     OR NOT (
       (p_request.plan_operation = 'PROPOSE' AND p_request.recovery_strategy IS NOT NULL AND p_request.recovery_plan_id IS NULL
        AND p_request.expected_plan_version IS NULL AND p_request.successor_run_id IS NULL
        AND p_request.affected_checkpoint_set_digest IS NOT NULL AND p_request.gap_set_digest IS NOT NULL
        AND p_request.recovery_strategy IN ('FORWARD_FIX','REPLAY_FROM_CHECKPOINT','ABANDON_SYNTHETIC_RUN'))
       OR (p_request.plan_operation IN ('EVIDENCE','MARK_EXECUTED','REJECT') AND p_request.recovery_plan_id IS NOT NULL
        AND p_request.expected_plan_version IS NOT NULL AND p_request.expected_plan_version >= 1
        AND p_request.recovery_strategy IS NULL
        AND p_request.affected_checkpoint_set_digest IS NULL AND p_request.gap_set_digest IS NULL
        AND p_request.successor_mapping_set_digest IS NULL AND p_request.successor_plan_digest IS NULL
        AND p_request.replay_from_checkpoint_id IS NULL
        AND (p_request.plan_operation <> 'EVIDENCE' OR p_request.approval_evidence_digest IS NOT NULL)
        AND (p_request.plan_operation = 'MARK_EXECUTED' OR p_request.successor_run_id IS NULL))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.recovery-plan-record|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.plan_operation, p_request.recovery_plan_id::text, p_request.expected_plan_version::text,
      p_request.run_id::text, encode(p_request.affected_checkpoint_set_digest,'hex'),
      encode(p_request.gap_set_digest,'hex'), p_request.recovery_strategy,
      encode(p_request.successor_mapping_set_digest,'hex'), encode(p_request.successor_plan_digest,'hex'),
      p_request.replay_from_checkpoint_id::text, encode(p_request.approval_evidence_digest,'hex'),
      p_request.successor_run_id::text]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-recovery-key|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  IF p_request.plan_operation = 'PROPOSE' THEN
    SELECT pl.recovery_plan_id, pl.request_digest, pl.plan_evidence_digest INTO v_existing
      FROM freebyrd_migration_readiness.migration_recovery_plan pl
      WHERE pl.tenant_id = p_request.tenant_id AND pl.idempotency_key = p_request.idempotency_key;
    IF FOUND THEN
      IF v_existing.request_digest <> v_digest THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_IDEMPOTENCY_CONFLICT';
      END IF;
      RETURN QUERY SELECT v_existing.recovery_plan_id, 'SUCCESS'::text, 'PROPOSED'::text, v_existing.plan_evidence_digest,
        'U8_RECOVERY_PLAN_PROPOSED'::text;
      RETURN;
    END IF;
  ELSE
    SELECT ev.request_digest, ev.recovery_plan_id, ev.to_state, ev.event_digest, ev.reason_code INTO v_existing
      FROM freebyrd_migration_readiness.migration_checkpoint_event ev
      WHERE ev.tenant_id = p_request.tenant_id AND ev.origin_port = 'RECOVERY'
        AND ev.idempotency_key = p_request.idempotency_key;
    IF FOUND THEN
      IF v_existing.request_digest <> v_digest THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_IDEMPOTENCY_CONFLICT';
      END IF;
      RETURN QUERY SELECT v_existing.recovery_plan_id, 'SUCCESS'::text, v_existing.to_state::text, v_existing.event_digest,
        v_existing.reason_code::text;
      RETURN;
    END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-run|' || p_request.run_id::text, 0));
  SELECT r.run_id, r.run_state, r.plan_digest, r.mapping_set_digest, r.source_entity_id INTO v_run
    FROM freebyrd_migration_readiness.migration_rehearsal_run r WHERE r.run_id = p_request.run_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  v_audit := gen_random_uuid();

  IF p_request.plan_operation = 'PROPOSE' THEN
    IF v_run.run_state NOT IN ('FAILED','RECOVERY_REQUIRED') THEN
      RETURN QUERY SELECT v_run.run_id, 'RESTRICTED'::text, v_run.run_state::text, NULL::bytea,
        'U8_RUN_STATE_DOES_NOT_ADMIT_RECOVERY'::text;
      RETURN;
    END IF;
    -- Forward-only: no reuse of the failed plan/mapping; replay only from a confirmed (RECONCILED) checkpoint.
    IF (p_request.recovery_strategy = 'ABANDON_SYNTHETIC_RUN' AND (p_request.successor_mapping_set_digest IS NOT NULL
          OR p_request.successor_plan_digest IS NOT NULL OR p_request.replay_from_checkpoint_id IS NOT NULL))
       OR (p_request.recovery_strategy IN ('FORWARD_FIX','REPLAY_FROM_CHECKPOINT')
          AND (p_request.successor_mapping_set_digest IS NULL OR p_request.successor_plan_digest IS NULL
               OR p_request.successor_plan_digest = v_run.plan_digest))
       OR (p_request.recovery_strategy = 'FORWARD_FIX' AND (p_request.replay_from_checkpoint_id IS NOT NULL
          OR p_request.successor_mapping_set_digest = v_run.mapping_set_digest))
       OR (p_request.recovery_strategy = 'REPLAY_FROM_CHECKPOINT' AND (p_request.replay_from_checkpoint_id IS NULL
          OR NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_checkpoint c
                         WHERE c.checkpoint_id = p_request.replay_from_checkpoint_id AND c.run_id = v_run.run_id
                           AND c.checkpoint_state = 'RECONCILED' AND c.target_evidence_digest IS NOT NULL))) THEN
      RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_RECOVERY_NOT_FORWARD_ONLY'::text;
      RETURN;
    END IF;
    v_plan_id := gen_random_uuid();
    v_evidence := sha256(convert_to('freebyrd.u8.recovery-plan-evidence|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_plan_id::text, v_run.run_id::text, encode(p_request.affected_checkpoint_set_digest,'hex'),
        encode(p_request.gap_set_digest,'hex'), p_request.recovery_strategy,
        encode(p_request.successor_mapping_set_digest,'hex'), encode(p_request.successor_plan_digest,'hex'),
        p_request.replay_from_checkpoint_id::text, 'PROPOSED']::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_migration_readiness.migration_recovery_plan(recovery_plan_id, run_id, tenant_id, location_id,
      scope_kind, affected_checkpoint_set_digest, gap_set_digest, recovery_strategy, successor_mapping_set_digest,
      successor_plan_digest, replay_from_checkpoint_id, approval_evidence_digest, recovery_state, state_version,
      plan_evidence_digest, request_id, idempotency_key, request_digest, principal_ref, actor_ref, correlation_id,
      causation_id, classification, provenance_digest, occurred_at_utc, received_at_utc, recorded_at_utc,
      changed_at_utc, audit_event_id)
    VALUES (v_plan_id, v_run.run_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      p_request.affected_checkpoint_set_digest, p_request.gap_set_digest, p_request.recovery_strategy,
      p_request.successor_mapping_set_digest, p_request.successor_plan_digest, p_request.replay_from_checkpoint_id,
      p_request.approval_evidence_digest, 'PROPOSED', 1, v_evidence, p_request.request_id, p_request.idempotency_key,
      v_digest, p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.causation_id,
      p_request.classification, p_request.provenance_digest, p_request.occurred_at_utc, p_request.received_at_utc,
      v_now, v_now, v_audit);
    PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U8_RECOVERY_AUTHORITY', 'U8_RECOVERY_PLAN', v_plan_id, 'U8_RECOVERY_PLAN_PROPOSED',
      'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u8-recovery:' || v_plan_id::text,
      encode(v_digest,'hex'));
    RETURN QUERY SELECT v_plan_id, 'SUCCESS'::text, 'PROPOSED'::text, v_evidence, 'U8_RECOVERY_PLAN_PROPOSED'::text;
    RETURN;
  END IF;

  SELECT pl.recovery_plan_id, pl.run_id, pl.recovery_state, pl.state_version, pl.recovery_strategy,
         pl.successor_mapping_set_digest, pl.successor_plan_digest, pl.recorded_at_utc
    INTO v_plan
    FROM freebyrd_migration_readiness.migration_recovery_plan pl
    WHERE pl.recovery_plan_id = p_request.recovery_plan_id AND pl.run_id = v_run.run_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF v_plan.state_version <> p_request.expected_plan_version THEN
    RETURN QUERY SELECT v_plan.recovery_plan_id, 'REJECTED'::text, v_plan.recovery_state::text, NULL::bytea,
      'U8_EXPECTED_VERSION_CONFLICT'::text;
    RETURN;
  END IF;
  v_next := CASE
    WHEN p_request.plan_operation = 'EVIDENCE' AND v_plan.recovery_state = 'PROPOSED' THEN 'EVIDENCED'
    WHEN p_request.plan_operation = 'MARK_EXECUTED' AND v_plan.recovery_state = 'EVIDENCED' THEN 'EXECUTED'
    WHEN p_request.plan_operation = 'REJECT' AND v_plan.recovery_state IN ('PROPOSED','EVIDENCED') THEN 'REJECTED'
    ELSE NULL END;
  IF v_next IS NULL THEN
    RETURN QUERY SELECT v_plan.recovery_plan_id, 'REJECTED'::text, v_plan.recovery_state::text, NULL::bytea,
      'U8_STATE_TRANSITION_NOT_ALLOWED'::text;
    RETURN;
  END IF;
  -- EXECUTED records that a distinct successor synthetic run under the successor plan already exists; abandon names none.
  IF v_next = 'EXECUTED' THEN
    IF v_plan.recovery_strategy = 'ABANDON_SYNTHETIC_RUN' THEN
      IF p_request.successor_run_id IS NOT NULL THEN
        RETURN QUERY SELECT v_plan.recovery_plan_id, 'RESTRICTED'::text, v_plan.recovery_state::text, NULL::bytea,
          'U8_RECOVERY_NOT_FORWARD_ONLY'::text;
        RETURN;
      END IF;
    ELSE
      SELECT r.run_id, r.plan_digest, r.mapping_set_digest, r.recorded_at_utc INTO v_successor
        FROM freebyrd_migration_readiness.migration_rehearsal_run r WHERE r.run_id = p_request.successor_run_id;
      IF p_request.successor_run_id IS NULL OR NOT FOUND OR v_successor.run_id = v_run.run_id
         OR v_successor.plan_digest <> v_plan.successor_plan_digest
         OR v_successor.mapping_set_digest <> v_plan.successor_mapping_set_digest
         OR v_successor.recorded_at_utc < v_plan.recorded_at_utc THEN
        RETURN QUERY SELECT v_plan.recovery_plan_id, 'RESTRICTED'::text, v_plan.recovery_state::text, NULL::bytea,
          'U8_RECOVERY_SUCCESSOR_NOT_BOUND'::text;
        RETURN;
      END IF;
    END IF;
  END IF;
  UPDATE freebyrd_migration_readiness.migration_recovery_plan pl
    SET recovery_state = v_next, state_version = pl.state_version + 1, changed_at_utc = v_now
    WHERE pl.recovery_plan_id = v_plan.recovery_plan_id AND pl.state_version = p_request.expected_plan_version;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_EXPECTED_VERSION_CONFLICT';
  END IF;
  v_event_id := gen_random_uuid();
  v_event_digest := sha256(convert_to('freebyrd.u8.rehearsal-event|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_event_id::text, v_run.run_id::text, NULL, v_plan.recovery_plan_id::text, 'RECOVERY_PLAN',
      v_plan.recovery_state, v_next, v_plan.state_version::text, (v_plan.state_version + 1)::text,
      'U8_RECOVERY_PLAN_' || v_next, encode(v_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_migration_readiness.migration_checkpoint_event(event_id, run_id, recovery_plan_id,
    successor_run_id, tenant_id, location_id, scope_kind, origin_port, subject_kind, from_state, to_state,
    from_version, to_version, result_classification, reason_code, event_evidence_digest, event_digest, request_id,
    idempotency_key, request_digest, principal_ref, actor_ref, correlation_id, causation_id, classification,
    provenance_digest, occurred_at_utc, received_at_utc, recorded_at_utc, audit_event_id)
  VALUES (v_event_id, v_run.run_id, v_plan.recovery_plan_id, p_request.successor_run_id, p_request.tenant_id,
    p_request.location_id, p_request.scope_kind, 'RECOVERY', 'RECOVERY_PLAN', v_plan.recovery_state, v_next,
    v_plan.state_version, v_plan.state_version + 1, 'SUCCESS', 'U8_RECOVERY_PLAN_' || v_next,
    p_request.approval_evidence_digest, v_event_digest, p_request.request_id, p_request.idempotency_key, v_digest,
    p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.causation_id,
    p_request.classification, p_request.provenance_digest, p_request.occurred_at_utc, p_request.received_at_utc,
    v_now, v_audit);
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U8_RECOVERY_AUTHORITY', 'U8_RECOVERY_PLAN', v_plan.recovery_plan_id,
    'U8_RECOVERY_PLAN_' || v_next, 'SUCCESS', p_request.correlation_id, p_request.causation_id,
    'u8-recovery:' || v_event_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_plan.recovery_plan_id, 'SUCCESS'::text, v_next::text, v_event_digest,
    ('U8_RECOVERY_PLAN_' || v_next)::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.record_migration_recovery_plan_v1(
  freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.record_migration_recovery_plan_v1(freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1)
  IS 'U8 M602 port (freebyrd.u8.recovery-plan-record/1): forward-only recovery evidence for a successor synthetic run or replay from a confirmed checkpoint; never executes or rolls back; sole grantee fb_migration_readiness_recovery_authority.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_migration_readiness FROM fb_migration_rehearsal_target_definer, fb_migration_readiness_definer;
INSERT INTO freebyrd_migration_readiness.unit8_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner,
  manifest_stage)
VALUES ('202610010602', 'migration-readiness',
  'U8 M602: empty literal target registry, fixture-only target status, rehearsal/checkpoint/event/gap/reconciliation/recovery/readiness relations, the sealed target reader and four workflow ports. LOCAL_SYNTHETIC_NO_EFFECT.', 1,
  'Assert M601; additive tables/types/functions; no registry row; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable local/synthetic database only.',
  'Additive only; Units 1-7 unchanged; no Unit 7 route touched; no predecessor DML/read.',
  'Destroy the run-owned database and reapply Units 2-7, the U8 role fixture, then M601-M603 (never a production rollback).',
  'db/verification/unit8-verification.sql', 'Backend Architecture & Coder-Package Lead', 'U8_MIGRATION_READINESS_V1');
RESET ROLE;
