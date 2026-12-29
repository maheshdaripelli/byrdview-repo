-- up migration
-- unit4_control: migration_id=202610010204; module_owner=action-ledger-delivery; schema_version=1; purpose=separate attempt/receipt/result, UNKNOWN reconciliation and non-closing verification handoff.
-- unit4_control: forward_plan=create insert-only receipt, result, reconciliation request/event and verification/unresolved handoff relations; only NULL_ADAPTER and LOCAL_SIMULATOR source classes exist.
-- unit4_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit4_control: compatibility=additive only; every simulator fact is LOCAL_SIMULATOR/NON_AUTHORITATIVE/SIMULATOR_TEST_ONLY; no case closure, resolution, notification or lifecycle mutation exists.
-- unit4_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit4_control: local_recovery=discard synthetic database and reapply Unit 2, Unit 3, M107, then M201-M205.
-- unit4_control: validation=db/verification/unit4-verification.sql#receipt-result-reconciliation; recovery_owner=Backend Architecture & Coder-Package Lead.

SET ROLE fb_migration;

CREATE TABLE freebyrd_action_ledger_delivery.action_execution_receipt (
  receipt_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  source_class text NOT NULL CHECK (source_class IN ('NULL_ADAPTER','LOCAL_SIMULATOR')),
  receipt_shape text NOT NULL CHECK (receipt_shape IN ('SUBMISSION_SHAPE','SIMULATED_ACCEPTANCE_SHAPE')),
  origin text NOT NULL CHECK (origin='LOCAL_SIMULATOR'),
  claim_ceiling text NOT NULL CHECK (claim_ceiling='SIMULATOR_TEST_ONLY'),
  authoritativeness text NOT NULL CHECK (authoritativeness='NON_AUTHORITATIVE'),
  simulator_digest text NOT NULL CHECK (simulator_digest ~ '^[0-9a-f]{64}$'),
  run_reference uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_execution_receipt_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_execution_receipt_attempt_fk FOREIGN KEY (tenant_id,attempt_id) REFERENCES freebyrd_action_ledger_delivery.action_delivery_attempt(tenant_id,attempt_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_execution_receipt_one_per_attempt UNIQUE (tenant_id,attempt_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_execution_result (
  result_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  lease_generation bigint NOT NULL CHECK (lease_generation >= 1),
  source_class text NOT NULL CHECK (source_class IN ('NULL_ADAPTER','LOCAL_SIMULATOR')),
  result_class text NOT NULL CHECK (result_class IN ('SUBMISSION_SHAPE','SIMULATED_ACCEPTANCE_SHAPE','REJECTED','TIMEOUT','PARTIAL','CONTRADICTORY')),
  origin text NOT NULL CHECK (origin='LOCAL_SIMULATOR'),
  claim_ceiling text NOT NULL CHECK (claim_ceiling='SIMULATOR_TEST_ONLY'),
  authoritativeness text NOT NULL CHECK (authoritativeness='NON_AUTHORITATIVE'),
  protocol_version text NOT NULL CHECK (protocol_version ~ '^[a-z0-9./-]{1,64}$'),
  fixture_version text NOT NULL CHECK (fixture_version ~ '^[a-z0-9./-]{1,64}$'),
  redaction_version text NOT NULL CHECK (redaction_version ~ '^[a-z0-9./-]{1,64}$'),
  simulator_digest text NOT NULL CHECK (simulator_digest ~ '^[0-9a-f]{64}$'),
  run_reference uuid NOT NULL,
  resulting_state text NOT NULL CHECK (resulting_state IN ('SUBMITTED','SIMULATED_ACCEPTANCE_SHAPE','REJECTED','UNKNOWN')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_execution_result_state_map CHECK (
    (result_class='SUBMISSION_SHAPE' AND resulting_state='SUBMITTED')
    OR (result_class='SIMULATED_ACCEPTANCE_SHAPE' AND resulting_state='SIMULATED_ACCEPTANCE_SHAPE')
    OR (result_class='REJECTED' AND resulting_state='REJECTED')
    OR (result_class IN ('TIMEOUT','PARTIAL','CONTRADICTORY') AND resulting_state='UNKNOWN')),
  CONSTRAINT action_execution_result_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_execution_result_attempt_fk FOREIGN KEY (tenant_id,attempt_id) REFERENCES freebyrd_action_ledger_delivery.action_delivery_attempt(tenant_id,attempt_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_execution_result_one_per_attempt UNIQUE (tenant_id,attempt_id),
  CONSTRAINT action_execution_result_tenant_unique UNIQUE (tenant_id,result_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_reconciliation_request (
  reconciliation_request_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  origin_code text NOT NULL CHECK (origin_code IN ('SIMULATOR_TIMEOUT','SIMULATOR_PARTIAL','SIMULATOR_CONTRADICTORY','CLAIM_EXPIRED_POST_ATTEMPT','RECHECK_UNKNOWN_HOLD','VERIFICATION_REQUEST')),
  fallback_reference_hash text NOT NULL CHECK (fallback_reference_hash ~ '^[0-9a-f]{64}$'),
  reissue_permitted boolean NOT NULL DEFAULT false CHECK (reissue_permitted=false),
  audit_event_id uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_reconciliation_request_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_reconciliation_request_one_per_action UNIQUE (tenant_id,action_id),
  CONSTRAINT action_reconciliation_request_tenant_unique UNIQUE (tenant_id,reconciliation_request_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_reconciliation_event (
  reconciliation_event_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  reconciliation_request_id uuid NOT NULL,
  event_sequence integer NOT NULL CHECK (event_sequence >= 1),
  disposition_code text NOT NULL CHECK (disposition_code IN ('HOLD_UNKNOWN','EVIDENCE_PENDING','FALLBACK_REQUESTED','SYNTHETIC_CONFIRMED_NEGATIVE')),
  evidence_reference_hash text NOT NULL CHECK (evidence_reference_hash ~ '^[0-9a-f]{64}$'),
  prior_state text NOT NULL,
  resulting_state text NOT NULL,
  audit_event_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_reconciliation_event_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_reconciliation_event_request_fk FOREIGN KEY (tenant_id,reconciliation_request_id) REFERENCES freebyrd_action_ledger_delivery.action_reconciliation_request(tenant_id,reconciliation_request_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_reconciliation_event_sequence_unique UNIQUE (tenant_id,reconciliation_request_id,event_sequence)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_verification_handoff (
  handoff_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  handoff_kind text NOT NULL CHECK (handoff_kind IN ('SYNTHETIC_VERIFIED','UNRESOLVED')),
  evidence_result_id uuid NULL,
  evidence_digest text NOT NULL CHECK (evidence_digest ~ '^[0-9a-f]{64}$'),
  evidence_origin text NOT NULL CHECK (evidence_origin='LOCAL_SIMULATOR'),
  claim_ceiling text NOT NULL DEFAULT 'SIMULATOR_TEST_ONLY' CHECK (claim_ceiling='SIMULATOR_TEST_ONLY'),
  authoritativeness text NOT NULL DEFAULT 'NON_AUTHORITATIVE' CHECK (authoritativeness='NON_AUTHORITATIVE'),
  closes_case boolean NOT NULL DEFAULT false CHECK (closes_case=false),
  audit_event_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_verification_handoff_evidence_shape CHECK ((handoff_kind='SYNTHETIC_VERIFIED' AND evidence_result_id IS NOT NULL) OR handoff_kind='UNRESOLVED'),
  CONSTRAINT action_verification_handoff_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_verification_handoff_result_fk FOREIGN KEY (tenant_id,evidence_result_id) REFERENCES freebyrd_action_ledger_delivery.action_execution_result(tenant_id,result_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_verification_handoff_kind_unique UNIQUE (tenant_id,action_id,handoff_kind)
);

ALTER TABLE freebyrd_action_ledger_delivery.action_execution_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_execution_receipt FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_execution_result ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_execution_result FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_reconciliation_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_reconciliation_request FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_reconciliation_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_reconciliation_event FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_verification_handoff ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_verification_handoff FORCE ROW LEVEL SECURITY;
CREATE POLICY u4_action_execution_receipt_definer_scope ON freebyrd_action_ledger_delivery.action_execution_receipt TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_execution_result_definer_scope ON freebyrd_action_ledger_delivery.action_execution_result TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_reconciliation_request_definer_scope ON freebyrd_action_ledger_delivery.action_reconciliation_request TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_reconciliation_event_definer_scope ON freebyrd_action_ledger_delivery.action_reconciliation_event TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_verification_handoff_definer_scope ON freebyrd_action_ledger_delivery.action_verification_handoff TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));

REVOKE ALL ON TABLE freebyrd_action_ledger_delivery.action_execution_receipt, freebyrd_action_ledger_delivery.action_execution_result,
  freebyrd_action_ledger_delivery.action_reconciliation_request, freebyrd_action_ledger_delivery.action_reconciliation_event,
  freebyrd_action_ledger_delivery.action_verification_handoff FROM PUBLIC;

COMMENT ON TABLE freebyrd_action_ledger_delivery.action_execution_receipt IS 'U4 append-only local simulator receipt shape; never a provider receipt or acceptance.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_execution_result IS 'U4 append-only local simulator result (one per attempt); origin LOCAL_SIMULATOR, NON_AUTHORITATIVE, SIMULATOR_TEST_ONLY; cannot prove real acceptance, outcome, resolution or closure.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_reconciliation_request IS 'U4 immutable reconciliation/fallback request (one per action) for UNKNOWN outcomes; reissue is structurally impossible.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_reconciliation_event IS 'U4 append-only reconciliation dispositions; history preserved; never resets UNKNOWN to a dispatchable state.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_verification_handoff IS 'U4 append-only synthetic verification or unresolved handoff reference; closes_case is constrained false; no case/notification/lifecycle mutation.';

INSERT INTO freebyrd_control.unit4_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202610010204','action-ledger-delivery','Attempt/receipt/result separation, UNKNOWN reconciliation and non-closing verification handoff.',1,
  'Create insert-only receipt, result, reconciliation request/event and handoff relations.','Short additive catalog locks in disposable empty synthetic database.',
  'Additive; simulator truth markers fixed; no closure/resolution path.','Discard synthetic database and reapply ordered migrations.',
  'db/verification/unit4-verification.sql#receipt-result-reconciliation','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;
