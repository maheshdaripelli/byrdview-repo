-- up migration
-- unit7_control: migration_id=202610010502; module_owner=agent-gateway-orchestration; schema_version=1; purpose=Unit 7 M502: closed target-route registry (four UNAVAILABLE rows), gateway request/attempt history, CSA->VGM structured decision request/fact/response, U5-consumer subscription/delivery records, AIROE trace outbox and six public ports.
-- unit7_control: forward_plan=assert M501; additive tables/types/RLS/functions only; no U3/U4/U5/U6 relation DML; no AVAILABLE route; temporary CREATE revoked in-migration.
-- unit7_control: lock_availability=short additive catalog locks in an empty disposable local/synthetic database only.
-- unit7_control: compatibility=additive only; Units 1-6 objects unchanged; U5 reached only through its three delivery ports.
-- unit7_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit7_control: local_recovery=destroy the run-owned database and reapply Units 2-6, the U7 role fixture, then M501-M503; never a production rollback plan.
-- unit7_control: validation=db/verification/unit7-verification.sql; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata WHERE migration_id = '202610010501') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_PREDECESSOR_M501_MISSING';
  END IF;
  IF to_regclass('freebyrd_agent_gateway_orchestration.gateway_target_route') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_migration;

-- §4.2/§5.4 closed target registry: exactly four rows, all UNAVAILABLE; no generic row; M501-M503 never create AVAILABLE.
CREATE TABLE freebyrd_agent_gateway_orchestration.gateway_target_route (
  route_id uuid PRIMARY KEY,
  route_code text NOT NULL UNIQUE CHECK (route_code IN ('ONBOARDING_CONFIGURATION_REQUEST','CSA_REMEDY_READ',
    'VGM_MANAGEMENT_READ','INBOUND_SHIFTFREE_SALES_PROPOSAL')),
  lane_code text NOT NULL CHECK (lane_code IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')),
  permitted_operations text[] NOT NULL CHECK (permitted_operations <@ ARRAY['INTENT','READ']::text[]
    AND cardinality(permitted_operations) >= 1),
  target_contract_name text NOT NULL,
  target_contract_version text NOT NULL,
  target_status_contract_name text NULL,
  target_status_contract_version text NULL,
  target_owner_module text NOT NULL,
  target_owner_unit text NOT NULL CHECK (target_owner_unit IN ('U3','FUTURE')),
  target_port_schema_digest bytea NOT NULL CHECK (octet_length(target_port_schema_digest) = 32),
  availability_state text NOT NULL CHECK (availability_state IN ('UNAVAILABLE','AVAILABLE')),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  route_digest bytea NOT NULL CHECK (octet_length(route_digest) = 32),
  CONSTRAINT gateway_target_route_lane_unique UNIQUE (route_code, lane_code)
);
INSERT INTO freebyrd_agent_gateway_orchestration.gateway_target_route(route_id, route_code, lane_code, permitted_operations,
  target_contract_name, target_contract_version, target_status_contract_name, target_status_contract_version,
  target_owner_module, target_owner_unit, target_port_schema_digest, availability_state, effective_from_utc, route_digest)
SELECT r.id::uuid, r.code, r.lane, r.ops, r.contract, '1', NULL, NULL, r.owner, r.unit,
  sha256(convert_to('freebyrd.u7.target-port-schema|' || r.contract || '/1|UNDEFINED', 'UTF8')), 'UNAVAILABLE',
  '2026-10-01T00:00:00Z'::timestamptz,
  sha256(convert_to('freebyrd.u7.gateway-target-route|1|' || r.id || '|' || r.code || '|' || r.lane || '|' || r.contract
    || '/1|' || r.owner || '|UNAVAILABLE', 'UTF8'))
FROM (VALUES
  ('b7000000-0000-4000-8000-000000000001', 'ONBOARDING_CONFIGURATION_REQUEST', 'ONBOARDING', ARRAY['INTENT'],
   'freebyrd.onboarding-configuration-request', 'configuration-authority', 'U3'),
  ('b7000000-0000-4000-8000-000000000002', 'CSA_REMEDY_READ', 'CSA', ARRAY['INTENT','READ'],
   'freebyrd.customer-remedy-proposal', 'policy-action', 'U3'),
  ('b7000000-0000-4000-8000-000000000003', 'VGM_MANAGEMENT_READ', 'VGM', ARRAY['INTENT','READ'],
   'freebyrd.operations-management-proposal', 'case-task-lifecycle', 'FUTURE'),
  ('b7000000-0000-4000-8000-000000000004', 'INBOUND_SHIFTFREE_SALES_PROPOSAL', 'INBOUND_SHIFTFREE_SALES', ARRAY['INTENT'],
   'freebyrd.hubspot-commercial-proposal', 'hubspot-commercial', 'FUTURE')
) AS r(id, code, lane, ops, contract, owner, unit);

-- §4.2 gateway intake history: one row per idempotent intake (intent, read or subscription operation).
CREATE TABLE freebyrd_agent_gateway_orchestration.agent_gateway_request (
  gateway_request_id uuid PRIMARY KEY,
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  agent_principal_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  lane_code text NOT NULL CHECK (lane_code IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')),
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  operation text NOT NULL CHECK (operation IN ('INTENT','READ','SUBSCRIPTION_CREATE','SUBSCRIPTION_PAUSE',
    'SUBSCRIPTION_RESUME','SUBSCRIPTION_REVOKE','SUBSCRIPTION_ACK')),
  lane_grant_ref uuid NULL,
  lane_grant_digest bytea NULL CHECK (octet_length(lane_grant_digest) = 32),
  contract_grant_ref uuid NULL,
  contract_grant_digest bytea NULL CHECK (octet_length(contract_grant_digest) = 32),
  data_scope_ref uuid NULL,
  data_scope_digest bytea NULL CHECK (octet_length(data_scope_digest) = 32),
  redaction_policy_ref uuid NULL,
  redaction_policy_digest bytea NULL CHECK (octet_length(redaction_policy_digest) = 32),
  route_code text NULL,
  target_contract_name text NOT NULL,
  target_contract_version text NOT NULL,
  target_object_type text NULL,
  target_object_ref text NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  payload_digest bytea NULL CHECK (octet_length(payload_digest) = 32),
  expected_state_version bigint NULL,
  request_state text NOT NULL CHECK (request_state IN ('RECEIVED','VALIDATED','FORWARDED','COMPLETED','REJECTED',
    'RETRYABLE_FAILURE','UNKNOWN_TARGET_OUTCOME')),
  state_version bigint NOT NULL CHECK (state_version >= 1),
  result_subject_id uuid NULL,
  result_classification text NOT NULL CHECK (result_classification IN ('SUCCESS','RESTRICTED','REJECTED','RETRYABLE_FAILURE','UNKNOWN')),
  result_state text NULL,
  reason_code text NOT NULL,
  response_digest bytea NOT NULL CHECK (octet_length(response_digest) = 32),
  target_response_ref uuid NULL,
  target_response_digest bytea NULL CHECK (octet_length(target_response_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_gateway_request_key_unique UNIQUE (agent_principal_id, idempotency_key, target_contract_name),
  CONSTRAINT agent_gateway_request_target_response_pair CHECK ((target_response_ref IS NULL) = (target_response_digest IS NULL)),
  CONSTRAINT agent_gateway_request_principal_fk FOREIGN KEY (agent_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_principal(agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE freebyrd_agent_gateway_orchestration.agent_gateway_attempt (
  attempt_id uuid PRIMARY KEY,
  gateway_request_id uuid NOT NULL REFERENCES freebyrd_agent_gateway_orchestration.agent_gateway_request(gateway_request_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  attempt_ordinal integer NOT NULL CHECK (attempt_ordinal >= 1),
  target_digest bytea NOT NULL CHECK (octet_length(target_digest) = 32),
  dispatched_at_utc timestamptz NOT NULL,
  outcome_code text NOT NULL CHECK (outcome_code IN ('COMPLETED','REJECTED','RETRYABLE_FAILURE','UNKNOWN_TARGET_OUTCOME')),
  outcome_ref uuid NULL,
  error_code text NULL,
  correlation_id uuid NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_gateway_attempt_ordinal_unique UNIQUE (gateway_request_id, attempt_ordinal)
);

-- §4.2/§4.3 CSA->named VGM structured decision request; interaction ownership never transfers.
CREATE TABLE freebyrd_agent_gateway_orchestration.structured_decision_request (
  sdr_id uuid PRIMARY KEY,
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  csa_principal_id uuid NOT NULL,
  csa_lane_grant_ref uuid NOT NULL,
  csa_contract_grant_ref uuid NOT NULL,
  csa_grant_digest bytea NOT NULL CHECK (octet_length(csa_grant_digest) = 32),
  vgm_principal_id uuid NOT NULL,
  vgm_lane_grant_ref uuid NOT NULL,
  vgm_contract_grant_ref uuid NOT NULL,
  vgm_grant_digest bytea NOT NULL CHECK (octet_length(vgm_grant_digest) = 32),
  interaction_owner_ref uuid NOT NULL,
  customer_interaction_type text NOT NULL CHECK (customer_interaction_type ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  customer_interaction_ref uuid NOT NULL,
  authority_boundary_ref uuid NOT NULL,
  policy_ref uuid NOT NULL,
  question_code text NOT NULL CHECK (question_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  options_digest bytea NOT NULL CHECK (octet_length(options_digest) = 32),
  proposed_action_digest bytea NULL CHECK (octet_length(proposed_action_digest) = 32),
  facts_digest bytea NOT NULL CHECK (octet_length(facts_digest) = 32),
  expires_at_utc timestamptz NOT NULL,
  response_deadline_utc timestamptz NOT NULL,
  sdr_state text NOT NULL CHECK (sdr_state IN ('PENDING','RESPONDED','ESCALATED','EXPIRED','CANCELLED')),
  state_version bigint NOT NULL CHECK (state_version >= 1),
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  response_digest bytea NOT NULL CHECK (octet_length(response_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT structured_decision_request_window CHECK (response_deadline_utc <= expires_at_utc),
  CONSTRAINT structured_decision_request_distinct_lanes CHECK (csa_principal_id <> vgm_principal_id),
  CONSTRAINT structured_decision_request_owner_is_csa CHECK (interaction_owner_ref = csa_principal_id),
  CONSTRAINT structured_decision_request_key_unique UNIQUE (csa_principal_id, idempotency_key),
  CONSTRAINT structured_decision_request_digest_unique UNIQUE (tenant_id, scope_location_key, csa_principal_id, request_digest),
  CONSTRAINT structured_decision_request_csa_fk FOREIGN KEY (csa_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_principal(agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT structured_decision_request_vgm_fk FOREIGN KEY (vgm_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_principal(agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE freebyrd_agent_gateway_orchestration.structured_decision_fact (
  sdr_fact_id uuid PRIMARY KEY,
  sdr_id uuid NOT NULL REFERENCES freebyrd_agent_gateway_orchestration.structured_decision_request(sdr_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  fact_ordinal integer NOT NULL CHECK (fact_ordinal >= 1),
  source_label text NOT NULL CHECK (source_label ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  fact_ref_type text NOT NULL CHECK (fact_ref_type ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  fact_ref uuid NOT NULL,
  fact_digest bytea NOT NULL CHECK (octet_length(fact_digest) = 32),
  observed_at_utc timestamptz NOT NULL,
  fact_classification text NOT NULL CHECK (fact_classification IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  appended_at_state_version bigint NOT NULL CHECK (appended_at_state_version >= 1),
  append_idempotency_key uuid NOT NULL,
  append_request_digest bytea NOT NULL CHECK (octet_length(append_request_digest) = 32),
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT structured_decision_fact_ordinal_unique UNIQUE (sdr_id, fact_ordinal)
);

CREATE TABLE freebyrd_agent_gateway_orchestration.structured_decision_response (
  sdr_response_id uuid PRIMARY KEY,
  sdr_id uuid NOT NULL REFERENCES freebyrd_agent_gateway_orchestration.structured_decision_request(sdr_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  sdr_state_version bigint NOT NULL CHECK (sdr_state_version >= 1),
  vgm_principal_id uuid NOT NULL,
  vgm_lane_grant_ref uuid NOT NULL,
  vgm_contract_grant_ref uuid NOT NULL,
  response_code text NOT NULL CHECK (response_code IN ('APPROVE','DENY','REQUEST_EVIDENCE','ESCALATE')),
  basis_digest bytea NOT NULL CHECK (octet_length(basis_digest) = 32),
  evidence_request_digest bytea NULL CHECK (octet_length(evidence_request_digest) = 32),
  resulting_sdr_state text NOT NULL CHECK (resulting_sdr_state IN ('PENDING','RESPONDED','ESCALATED')),
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  response_digest bytea NOT NULL CHECK (octet_length(response_digest) = 32),
  responded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT structured_decision_response_version_unique UNIQUE (sdr_id, sdr_state_version),
  CONSTRAINT structured_decision_response_key_unique UNIQUE (vgm_principal_id, idempotency_key),
  CONSTRAINT structured_decision_response_evidence_shape CHECK ((response_code = 'REQUEST_EVIDENCE') = (evidence_request_digest IS NOT NULL))
);

-- §4.2 U5-consumer subscription and delivery records (U5 remains the producer/subscription owner).
CREATE TABLE freebyrd_agent_gateway_orchestration.agent_event_subscription (
  subscription_id uuid PRIMARY KEY,
  agent_principal_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  lane_grant_ref uuid NOT NULL,
  contract_grant_ref uuid NOT NULL,
  data_scope_ref uuid NOT NULL,
  delivery_contract_name text NOT NULL CHECK (delivery_contract_name = 'freebyrd.canonical-delivery'),
  delivery_contract_version text NOT NULL CHECK (delivery_contract_version = '1'),
  event_type_filter text NOT NULL CHECK (event_type_filter ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  filter_digest bytea NOT NULL CHECK (octet_length(filter_digest) = 32),
  max_classification text NOT NULL CHECK (max_classification IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  redaction_policy_id uuid NOT NULL,
  redaction_policy_digest bytea NOT NULL CHECK (octet_length(redaction_policy_digest) = 32),
  source_subscription_id uuid NOT NULL,
  source_subscription_digest bytea NOT NULL CHECK (octet_length(source_subscription_digest) = 32),
  acknowledged_source_sequence bigint NOT NULL CHECK (acknowledged_source_sequence >= 0),
  subscription_state text NOT NULL CHECK (subscription_state IN ('DRAFT','ACTIVE','PAUSED','REVOKED','EXPIRED')),
  state_version bigint NOT NULL CHECK (state_version >= 1),
  expires_at_utc timestamptz NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_event_subscription_source_unique UNIQUE (source_subscription_id),
  CONSTRAINT agent_event_subscription_principal_fk FOREIGN KEY (agent_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_principal(agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX agent_event_subscription_active_unique ON freebyrd_agent_gateway_orchestration.agent_event_subscription
  (agent_principal_id, contract_grant_ref, event_type_filter) WHERE subscription_state IN ('ACTIVE','PAUSED');

CREATE TABLE freebyrd_agent_gateway_orchestration.agent_subscription_delivery (
  delivery_id uuid PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES freebyrd_agent_gateway_orchestration.agent_event_subscription(subscription_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  gateway_request_id uuid NOT NULL REFERENCES freebyrd_agent_gateway_orchestration.agent_gateway_request(gateway_request_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  source_delivery_id uuid NULL,
  source_delivery_digest bytea NULL CHECK (octet_length(source_delivery_digest) = 32),
  source_sequence bigint NULL,
  u5_delivery_status text NOT NULL CHECK (u5_delivery_status IN ('DELIVERED','GAP','REVOKED','UNAVAILABLE')),
  u5_reason_code text NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number >= 1),
  delivery_state text NOT NULL CHECK (delivery_state IN ('PENDING','DELIVERED','ACKNOWLEDGED','UNKNOWN_TARGET_OUTCOME','FAILED')),
  delivered_at_utc timestamptz NULL,
  acknowledged_at_utc timestamptz NULL,
  reason_code text NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  -- A normal delivery has both U5 ID+digest; only a U5 restrictive result may null both; never a partial pair.
  CONSTRAINT agent_subscription_delivery_source_pair CHECK ((source_delivery_id IS NULL) = (source_delivery_digest IS NULL)),
  CONSTRAINT agent_subscription_delivery_normal_shape CHECK ((u5_delivery_status = 'DELIVERED') = (source_delivery_id IS NOT NULL)),
  CONSTRAINT agent_subscription_delivery_state_shape CHECK (
    (u5_delivery_status = 'DELIVERED' AND delivery_state IN ('PENDING','DELIVERED','ACKNOWLEDGED'))
    OR (u5_delivery_status = 'GAP' AND delivery_state = 'UNKNOWN_TARGET_OUTCOME')
    OR (u5_delivery_status IN ('REVOKED','UNAVAILABLE') AND delivery_state = 'FAILED'))
);
CREATE UNIQUE INDEX agent_subscription_delivery_source_unique ON freebyrd_agent_gateway_orchestration.agent_subscription_delivery
  (subscription_id, source_delivery_id) WHERE source_delivery_id IS NOT NULL;
CREATE UNIQUE INDEX agent_subscription_delivery_restrictive_unique ON freebyrd_agent_gateway_orchestration.agent_subscription_delivery
  (subscription_id, source_sequence, u5_delivery_status, u5_reason_code) NULLS NOT DISTINCT WHERE source_delivery_id IS NULL;

-- §4.2 AIROE emission-intent boundary: non-authoritative; no U9 FK/call; never gates or retries an operation.
CREATE TABLE freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox (
  trace_outbox_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  gateway_request_id uuid NULL REFERENCES freebyrd_agent_gateway_orchestration.agent_gateway_request(gateway_request_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  sdr_id uuid NULL REFERENCES freebyrd_agent_gateway_orchestration.structured_decision_request(sdr_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  operation_code text NOT NULL,
  lane_code text NOT NULL CHECK (lane_code IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')),
  outcome_code text NOT NULL,
  operation_digest bytea NOT NULL CHECK (octet_length(operation_digest) = 32),
  redaction_digest bytea NOT NULL CHECK (octet_length(redaction_digest) = 32),
  trace_digest bytea NOT NULL CHECK (octet_length(trace_digest) = 32),
  emission_state text NOT NULL CHECK (emission_state IN ('PENDING','EMITTED','GAP')),
  trace_idempotency_key text NOT NULL UNIQUE,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_airoe_trace_outbox_one_subject CHECK (num_nonnulls(gateway_request_id, sdr_id) = 1)
);

ALTER TABLE freebyrd_agent_gateway_orchestration.gateway_target_route ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.gateway_target_route FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_gateway_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_gateway_request FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_gateway_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_gateway_attempt FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.structured_decision_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.structured_decision_request FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.structured_decision_fact ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.structured_decision_fact FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.structured_decision_response ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.structured_decision_response FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_event_subscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_event_subscription FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_subscription_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_subscription_delivery FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox FORCE ROW LEVEL SECURITY;

CREATE POLICY u7_gateway_target_route_definer_read ON freebyrd_agent_gateway_orchestration.gateway_target_route
  FOR SELECT TO fb_agent_gateway_definer USING (true);
CREATE POLICY u7_agent_gateway_request_definer_scope ON freebyrd_agent_gateway_orchestration.agent_gateway_request
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_gateway_attempt_definer_scope ON freebyrd_agent_gateway_orchestration.agent_gateway_attempt
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_structured_decision_request_definer_scope ON freebyrd_agent_gateway_orchestration.structured_decision_request
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_structured_decision_fact_definer_scope ON freebyrd_agent_gateway_orchestration.structured_decision_fact
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_structured_decision_response_definer_scope ON freebyrd_agent_gateway_orchestration.structured_decision_response
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_event_subscription_definer_scope ON freebyrd_agent_gateway_orchestration.agent_event_subscription
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_subscription_delivery_definer_scope ON freebyrd_agent_gateway_orchestration.agent_subscription_delivery
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_airoe_trace_outbox_definer_scope ON freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());

REVOKE ALL ON TABLE freebyrd_agent_gateway_orchestration.gateway_target_route,
  freebyrd_agent_gateway_orchestration.agent_gateway_request, freebyrd_agent_gateway_orchestration.agent_gateway_attempt,
  freebyrd_agent_gateway_orchestration.structured_decision_request, freebyrd_agent_gateway_orchestration.structured_decision_fact,
  freebyrd_agent_gateway_orchestration.structured_decision_response, freebyrd_agent_gateway_orchestration.agent_event_subscription,
  freebyrd_agent_gateway_orchestration.agent_subscription_delivery,
  freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox FROM PUBLIC;

-- Definer relation privileges (append-only history; only fenced state/version/cursor columns are updatable).
GRANT SELECT ON TABLE freebyrd_agent_gateway_orchestration.gateway_target_route TO fb_agent_gateway_definer;
GRANT SELECT, INSERT ON TABLE freebyrd_agent_gateway_orchestration.agent_gateway_request,
  freebyrd_agent_gateway_orchestration.agent_gateway_attempt, freebyrd_agent_gateway_orchestration.structured_decision_request,
  freebyrd_agent_gateway_orchestration.structured_decision_fact, freebyrd_agent_gateway_orchestration.structured_decision_response,
  freebyrd_agent_gateway_orchestration.agent_event_subscription, freebyrd_agent_gateway_orchestration.agent_subscription_delivery,
  freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox TO fb_agent_gateway_definer;
GRANT UPDATE (sdr_state, state_version, changed_at_utc) ON TABLE freebyrd_agent_gateway_orchestration.structured_decision_request
  TO fb_agent_gateway_definer;
GRANT UPDATE (subscription_state, state_version, acknowledged_source_sequence, changed_at_utc)
  ON TABLE freebyrd_agent_gateway_orchestration.agent_event_subscription TO fb_agent_gateway_definer;
GRANT UPDATE (delivery_state, acknowledged_at_utc) ON TABLE freebyrd_agent_gateway_orchestration.agent_subscription_delivery
  TO fb_agent_gateway_definer;

COMMENT ON TABLE freebyrd_agent_gateway_orchestration.gateway_target_route IS 'U7 closed target-route registry: exactly four rows, all UNAVAILABLE; a future route needs a separately source-effective target contract, target-owned ACL, typed status contract and successor authorization.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_gateway_request IS 'U7 idempotent gateway intake history (intent, read, subscription operation); a receipt is neither an action outcome nor verification.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_gateway_attempt IS 'U7 immutable target attempt record; a forward is never silently reissued.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.structured_decision_request IS 'U7 CSA->named VGM structured decision request; interaction_owner_ref is the immutable CSA owner; never an action or ownership transfer.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.structured_decision_fact IS 'U7 ordered source-labelled SDR facts; append-only; continuation only after REQUEST_EVIDENCE.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.structured_decision_response IS 'U7 immutable VGM response; APPROVE/DENY advisory only.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_event_subscription IS 'U7 consumer view of a U5 canonical-delivery subscription; U5 owns the producer subscription/cursor; pause/revoke are U7 consumer states.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_subscription_delivery IS 'U7 delivery record of a U5 replay row or U5 restrictive result; acknowledgement is never handled/closed.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox IS 'U7 AIROE emission-intent/gap boundary; non-authoritative; no U9 dependency; never gates or retries an operation.';

-- Request composites (universal envelope §5.1 + typed operation fields).
CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz,
  lane_code text, lane_grant_id uuid, lane_grant_version bigint, lane_grant_digest bytea,
  contract_grant_id uuid, contract_grant_version bigint, contract_grant_digest bytea,
  data_scope_id uuid, data_scope_version bigint, data_scope_digest bytea,
  redaction_policy_id uuid, redaction_policy_digest bytea,
  route_code text, target_contract_name text, target_contract_version text, target_object_type text, target_object_ref text,
  intent_type text, purpose_code text, payload_digest bytea, evidence_digest bytea, policy_claim_digest bytea,
  target_idempotency_key uuid, target_expires_at_utc timestamptz
);
CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz,
  lane_code text, lane_grant_id uuid, lane_grant_version bigint, lane_grant_digest bytea,
  contract_grant_id uuid, contract_grant_version bigint, contract_grant_digest bytea,
  data_scope_id uuid, data_scope_version bigint, data_scope_digest bytea,
  redaction_policy_id uuid, redaction_policy_digest bytea,
  route_code text, read_contract_name text, read_contract_version text, target_object_type text, target_object_ref text,
  subscription_id uuid, purpose_code text, max_deliveries integer
);
CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz,
  agent_principal_id uuid, contract_grant_id uuid, contract_grant_digest bytea, data_scope_id uuid, data_scope_digest bytea,
  export_definition_code text, purpose_code text, redaction_policy_id uuid, redaction_policy_digest bytea,
  expected_grant_version bigint
);
CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_sdr_fact_v1 AS (
  fact_ordinal integer, source_label text, fact_ref_type text, fact_ref uuid, fact_digest bytea, observed_at_utc timestamptz,
  fact_classification text
);
CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz,
  request_mode text, sdr_id uuid, expected_state_version bigint,
  csa_lane_grant_id uuid, csa_lane_grant_version bigint, csa_lane_grant_digest bytea,
  csa_contract_grant_id uuid, csa_contract_grant_version bigint, csa_contract_grant_digest bytea,
  csa_data_scope_id uuid, csa_data_scope_version bigint, csa_data_scope_digest bytea,
  redaction_policy_id uuid, redaction_policy_digest bytea,
  vgm_principal_id uuid, vgm_lane_grant_id uuid, vgm_contract_grant_id uuid,
  interaction_owner_ref uuid, customer_interaction_type text, customer_interaction_ref uuid,
  authority_boundary_ref uuid, policy_ref uuid, question_code text, options_digest bytea, proposed_action_digest bytea,
  facts freebyrd_agent_gateway_orchestration.fb_u7_sdr_fact_v1[], expires_at_utc timestamptz, response_deadline_utc timestamptz
);
CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz,
  sdr_id uuid, expected_state_version bigint,
  vgm_lane_grant_id uuid, vgm_lane_grant_version bigint, vgm_lane_grant_digest bytea,
  vgm_contract_grant_id uuid, vgm_contract_grant_version bigint, vgm_contract_grant_digest bytea,
  vgm_data_scope_id uuid, vgm_data_scope_version bigint, vgm_data_scope_digest bytea,
  redaction_policy_id uuid, redaction_policy_digest bytea,
  response_code text, basis_digest bytea, evidence_request_digest bytea
);
CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz,
  operation text, subscription_id uuid, expected_state_version bigint,
  lane_code text, lane_grant_id uuid, lane_grant_version bigint, lane_grant_digest bytea,
  contract_grant_id uuid, contract_grant_version bigint, contract_grant_digest bytea,
  data_scope_id uuid, data_scope_version bigint, data_scope_digest bytea,
  redaction_policy_id uuid, redaction_policy_digest bytea,
  delivery_contract_name text, delivery_contract_version text, event_type_filter text, purpose_code text,
  source_delivery_id uuid, source_delivery_digest bytea, expires_at_utc timestamptz
);
REVOKE ALL ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_fact_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1 FROM PUBLIC;
GRANT USAGE ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_fact_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1 TO fb_agent_gateway_definer;
GRANT CREATE ON SCHEMA freebyrd_agent_gateway_orchestration TO fb_agent_gateway_definer;
RESET ROLE;

SET ROLE fb_agent_gateway_definer;

-- §5.2 submit_agent_intent_v1: full server-side chain validation; every current route is UNAVAILABLE, so the only
-- outcome is a durable restrictive result before any target call (no U3/U4/U5-publication/U6 path exists).
CREATE FUNCTION freebyrd_agent_gateway_orchestration.submit_agent_intent_v1(
  p_request freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1
) RETURNS TABLE(request_or_subject_id uuid, classification text, state text, response_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_principal record;
  v_route record;
  v_chain boolean;
  v_detail text;
  v_reason text;
  v_id uuid := gen_random_uuid();
  v_response bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u7.agent-intent'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.lane_code, p_request.lane_grant_id,
       p_request.lane_grant_version, p_request.lane_grant_digest, p_request.contract_grant_id,
       p_request.contract_grant_version, p_request.contract_grant_digest, p_request.data_scope_id,
       p_request.data_scope_version, p_request.data_scope_digest, p_request.redaction_policy_id,
       p_request.redaction_policy_digest, p_request.route_code, p_request.target_contract_name,
       p_request.target_contract_version, p_request.target_object_type, p_request.target_object_ref,
       p_request.intent_type, p_request.purpose_code, p_request.payload_digest, p_request.target_idempotency_key,
       p_request.target_expires_at_utc) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.lane_grant_digest) <> 32 OR octet_length(p_request.contract_grant_digest) <> 32
     OR octet_length(p_request.data_scope_digest) <> 32 OR octet_length(p_request.redaction_policy_digest) <> 32
     OR octet_length(p_request.payload_digest) <> 32 OR coalesce(octet_length(p_request.evidence_digest), 32) <> 32
     OR coalesce(octet_length(p_request.policy_claim_digest), 32) <> 32
     OR p_request.classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.lane_code NOT IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')
     OR p_request.intent_type !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_request.purpose_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR p_request.target_object_type !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR p_request.target_object_ref !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u7.agent-intent|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.lane_code, p_request.lane_grant_id::text, p_request.lane_grant_version::text,
      encode(p_request.lane_grant_digest,'hex'), p_request.contract_grant_id::text,
      p_request.contract_grant_version::text, encode(p_request.contract_grant_digest,'hex'),
      p_request.data_scope_id::text, p_request.data_scope_version::text, encode(p_request.data_scope_digest,'hex'),
      p_request.redaction_policy_id::text, encode(p_request.redaction_policy_digest,'hex'), p_request.route_code,
      p_request.target_contract_name, p_request.target_contract_version, p_request.target_object_type,
      p_request.target_object_ref, p_request.intent_type, p_request.purpose_code,
      encode(p_request.payload_digest,'hex'), encode(p_request.evidence_digest,'hex'),
      encode(p_request.policy_claim_digest,'hex'), p_request.target_idempotency_key::text,
      to_char(p_request.target_expires_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_DIGEST_MISMATCH';
  END IF;
  -- Idempotency lock by (principal, idempotency_key, target_contract) before any durable decision.
  PERFORM pg_advisory_xact_lock(hashtextextended('u7-gateway|' || p_request.principal_ref::text || '|'
    || p_request.idempotency_key::text || '|' || p_request.target_contract_name, 0));
  SELECT g.gateway_request_id, g.request_digest, g.result_subject_id, g.result_classification, g.result_state,
         g.response_digest, g.reason_code INTO v_existing
    FROM freebyrd_agent_gateway_orchestration.agent_gateway_request g
    WHERE g.agent_principal_id = p_request.principal_ref AND g.idempotency_key = p_request.idempotency_key
      AND g.target_contract_name = p_request.target_contract_name;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.result_subject_id, v_existing.result_classification, v_existing.result_state,
      v_existing.response_digest, v_existing.reason_code;
    RETURN;
  END IF;
  SELECT p.agent_principal_id, p.lane_code, p.principal_state INTO v_principal
    FROM freebyrd_agent_gateway_orchestration.agent_principal p
    WHERE p.agent_principal_id = p_request.principal_ref AND p.scope_kind = p_request.scope_kind;
  IF NOT FOUND THEN
    -- Enumeration-safe: no principal in this exact scope; detail only in the audit path; no durable request row.
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_GATEWAY_REQUEST', NULL, 'U7_AGENT_INTENT_RESTRICTED',
      'U7_PRINCIPAL_NOT_FOUND_OR_OUT_OF_SCOPE', p_request.correlation_id, p_request.causation_id,
      'u7-intent-restricted:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U7_RESTRICTED'::text;
    RETURN;
  END IF;
  SELECT r.route_code, r.lane_code, r.permitted_operations, r.target_contract_name, r.target_contract_version,
         r.target_owner_unit, r.availability_state INTO v_route
    FROM freebyrd_agent_gateway_orchestration.gateway_target_route r WHERE r.route_code = p_request.route_code;
  v_chain := v_principal.principal_state = 'ACTIVE' AND v_principal.lane_code = p_request.lane_code AND EXISTS (
    SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_lane_grant lg
      JOIN freebyrd_agent_gateway_orchestration.agent_contract_grant cg
        ON cg.lane_grant_id = lg.lane_grant_id AND cg.agent_principal_id = lg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_data_scope ds
        ON ds.contract_grant_id = cg.contract_grant_id AND ds.agent_principal_id = cg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_redaction_policy rp ON rp.redaction_policy_id = ds.redaction_policy_id
    WHERE lg.lane_grant_id = p_request.lane_grant_id AND lg.agent_principal_id = p_request.principal_ref
      AND lg.lane_code = v_principal.lane_code AND lg.grant_state = 'ACTIVE'
      AND lg.grant_version = p_request.lane_grant_version AND lg.grant_digest = p_request.lane_grant_digest
      AND lg.effective_from_utc <= v_now AND (lg.effective_until_utc IS NULL OR lg.effective_until_utc > v_now)
      AND cg.contract_grant_id = p_request.contract_grant_id AND cg.grant_state = 'ACTIVE'
      AND cg.grant_version = p_request.contract_grant_version AND cg.grant_digest = p_request.contract_grant_digest
      AND cg.effective_from_utc <= v_now AND (cg.effective_until_utc IS NULL OR cg.effective_until_utc > v_now)
      AND cg.operation = 'INTENT' AND cg.contract_name = p_request.target_contract_name
      AND cg.contract_version = p_request.target_contract_version AND cg.object_type = p_request.target_object_type
      AND cg.object_key = p_request.target_object_ref AND cg.purpose_code = p_request.purpose_code
      AND ds.data_scope_id = p_request.data_scope_id AND ds.grant_state = 'ACTIVE'
      AND ds.grant_version = p_request.data_scope_version AND ds.grant_digest = p_request.data_scope_digest
      AND ds.effective_from_utc <= v_now AND (ds.effective_until_utc IS NULL OR ds.effective_until_utc > v_now)
      AND ds.purpose_code = p_request.purpose_code
      AND rp.redaction_policy_id = p_request.redaction_policy_id AND rp.redaction_policy_digest = p_request.redaction_policy_digest
      AND ds.redaction_policy_digest = rp.redaction_policy_digest
      AND rp.effective_from_utc <= v_now AND (rp.effective_until_utc IS NULL OR rp.effective_until_utc > v_now)
      AND (CASE p_request.classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END)
        <= least((CASE ds.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
                 (CASE rp.classification_ceiling WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END))
      AND NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_revocation rv
        WHERE rv.grant_id IN (lg.lane_grant_id, cg.contract_grant_id, ds.data_scope_id) AND rv.effective_at_utc <= v_now));
  IF NOT v_chain THEN
    v_reason := 'U7_RESTRICTED'; v_detail := 'U7_GRANT_CHAIN_UNAVAILABLE';
  ELSIF v_route.route_code IS NULL OR v_route.lane_code <> v_principal.lane_code
     OR NOT ('INTENT' = ANY (v_route.permitted_operations))
     OR v_route.target_contract_name <> p_request.target_contract_name
     OR v_route.target_contract_version <> p_request.target_contract_version THEN
    v_reason := 'U7_RESTRICTED'; v_detail := 'U7_ROUTE_NOT_PERMITTED_FOR_LANE';
  ELSIF p_request.target_expires_at_utc <= v_now THEN
    v_reason := 'U7_RESTRICTED'; v_detail := 'U7_TARGET_REQUEST_EXPIRED';
  ELSIF v_route.target_owner_unit = 'U3' THEN
    v_reason := 'U7_U3_TARGET_UNAVAILABLE'; v_detail := v_reason;
  ELSE
    -- UNAVAILABLE is the only seeded state; no named target contract is wired, so AVAILABLE also fails closed.
    v_reason := 'U7_TARGET_UNAVAILABLE'; v_detail := v_reason;
  END IF;
  v_response := sha256(convert_to('freebyrd.u7.agent-intent|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, 'RESTRICTED', 'REJECTED', v_reason]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_agent_gateway_orchestration.agent_gateway_request(gateway_request_id, request_id, idempotency_key,
    agent_principal_id, tenant_id, location_id, scope_kind, lane_code, correlation_id, causation_id, operation,
    lane_grant_ref, lane_grant_digest, contract_grant_ref, contract_grant_digest, data_scope_ref, data_scope_digest,
    redaction_policy_ref, redaction_policy_digest, route_code, target_contract_name, target_contract_version,
    target_object_type, target_object_ref, request_digest, payload_digest, expected_state_version, request_state,
    state_version, result_subject_id, result_classification, result_state, reason_code, response_digest,
    created_at_utc, changed_at_utc)
  VALUES (v_id, p_request.request_id, p_request.idempotency_key, p_request.principal_ref, p_request.tenant_id,
    p_request.location_id, p_request.scope_kind, v_principal.lane_code, p_request.correlation_id, p_request.causation_id,
    'INTENT', p_request.lane_grant_id, p_request.lane_grant_digest, p_request.contract_grant_id,
    p_request.contract_grant_digest, p_request.data_scope_id, p_request.data_scope_digest, p_request.redaction_policy_id,
    p_request.redaction_policy_digest, p_request.route_code, p_request.target_contract_name,
    p_request.target_contract_version, p_request.target_object_type, p_request.target_object_ref, v_digest,
    p_request.payload_digest, NULL, 'REJECTED', 1, v_id, 'RESTRICTED', 'REJECTED', v_reason, v_response, v_now, v_now);
  -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
  BEGIN
    IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
    END IF;
    INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
        gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
        trace_idempotency_key, recorded_at_utc)
      VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'INTENT', v_principal.lane_code, v_reason, v_digest,
        coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
        sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
          FROM unnest(ARRAY[(v_id)::text, ('INTENT')::text, (v_principal.lane_code)::text, (v_reason)::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
        'PENDING', 'u7-trace:' || (v_id)::text, clock_timestamp());
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
          gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
          trace_idempotency_key, recorded_at_utc)
        VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'INTENT', v_principal.lane_code, v_reason, v_digest,
          coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
          sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
            FROM unnest(ARRAY[(v_id)::text, ('INTENT')::text, (v_principal.lane_code)::text, (v_reason)::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
          'GAP', 'u7-trace-gap:' || (v_id)::text, clock_timestamp());
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_GATEWAY_REQUEST', v_id, 'U7_AGENT_INTENT_RESTRICTED',
    v_detail, p_request.correlation_id, p_request.causation_id, 'u7-intent:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_id, 'RESTRICTED'::text, 'REJECTED'::text, v_response, v_reason;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_agent_gateway_orchestration.submit_agent_intent_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_agent_gateway_orchestration.submit_agent_intent_v1(freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1)
  IS 'U7 port (freebyrd.u7.agent-intent/1): server-derived principal->lane->grant->scope->redaction->route validation; all routes UNAVAILABLE so the result is a durable RESTRICTED U7_TARGET_UNAVAILABLE|U7_U3_TARGET_UNAVAILABLE before any target call; never U3/U4/U5-publication/U6; sole grantee fb_agent_gateway_runtime.';

-- §5.2 request_agent_read_v1: scoped redacted read. For literal freebyrd.canonical-delivery/1 the only target is the
-- caller's own current U7 subscription via U5 replay from the acknowledged cursor; route reads are UNAVAILABLE.
CREATE FUNCTION freebyrd_agent_gateway_orchestration.request_agent_read_v1(
  p_request freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1
) RETURNS TABLE(request_or_subject_id uuid, classification text, state text, response_digest bytea, reason_code text,
  delivery json)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, freebyrd_event_ingress_normalization, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_principal record;
  v_route record;
  v_sub record;
  v_policy record;
  v_chain boolean;
  v_detail text;
  v_reason text;
  v_id uuid := gen_random_uuid();
  v_response bytea;
  v_is_delivery boolean;
  v_object_type text;
  v_object_key text;
  v_replay_digest bytea;
  v_row record;
  v_out json;
  v_rank integer;
  v_delivery_id uuid;
  v_delivery_state text;
  v_rows integer := 0;
  v_item_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u7.agent-read'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_CONTRACT_UNSUPPORTED';
  END IF;
  v_is_delivery := p_request.read_contract_name = 'freebyrd.canonical-delivery' AND p_request.read_contract_version = '1';
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.lane_code, p_request.lane_grant_id,
       p_request.lane_grant_version, p_request.lane_grant_digest, p_request.contract_grant_id,
       p_request.contract_grant_version, p_request.contract_grant_digest, p_request.data_scope_id,
       p_request.data_scope_version, p_request.data_scope_digest, p_request.redaction_policy_id,
       p_request.redaction_policy_digest, p_request.read_contract_name, p_request.read_contract_version,
       p_request.purpose_code) > 0
     OR (v_is_delivery AND num_nulls(p_request.subscription_id, p_request.max_deliveries) > 0)
     OR (NOT v_is_delivery AND num_nulls(p_request.route_code, p_request.target_object_type, p_request.target_object_ref) > 0) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.lane_grant_digest) <> 32 OR octet_length(p_request.contract_grant_digest) <> 32
     OR octet_length(p_request.data_scope_digest) <> 32 OR octet_length(p_request.redaction_policy_digest) <> 32
     OR p_request.classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.lane_code NOT IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')
     OR p_request.purpose_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR (v_is_delivery AND p_request.max_deliveries NOT BETWEEN 1 AND 100)
     OR (NOT v_is_delivery AND (p_request.target_object_type !~ '^[A-Z][A-Z0-9_]{2,63}$'
       OR p_request.target_object_ref !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u7.agent-read|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.lane_code, p_request.lane_grant_id::text, p_request.lane_grant_version::text,
      encode(p_request.lane_grant_digest,'hex'), p_request.contract_grant_id::text,
      p_request.contract_grant_version::text, encode(p_request.contract_grant_digest,'hex'),
      p_request.data_scope_id::text, p_request.data_scope_version::text, encode(p_request.data_scope_digest,'hex'),
      p_request.redaction_policy_id::text, encode(p_request.redaction_policy_digest,'hex'), p_request.route_code,
      p_request.read_contract_name, p_request.read_contract_version, p_request.target_object_type,
      p_request.target_object_ref, p_request.subscription_id::text, p_request.purpose_code,
      p_request.max_deliveries::text]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u7-gateway|' || p_request.principal_ref::text || '|'
    || p_request.idempotency_key::text || '|' || p_request.read_contract_name, 0));
  SELECT g.gateway_request_id, g.request_digest, g.result_subject_id, g.result_classification, g.result_state,
         g.response_digest, g.reason_code INTO v_existing
    FROM freebyrd_agent_gateway_orchestration.agent_gateway_request g
    WHERE g.agent_principal_id = p_request.principal_ref AND g.idempotency_key = p_request.idempotency_key
      AND g.target_contract_name = p_request.read_contract_name;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_IDEMPOTENCY_CONFLICT';
    END IF;
    -- Same key/digest: the original stored result identities only; never a second U5 replay or cursor change.
    RETURN QUERY SELECT v_existing.result_subject_id, v_existing.result_classification, v_existing.result_state,
      v_existing.response_digest, v_existing.reason_code, NULL::json;
    RETURN QUERY SELECT d.delivery_id,
        CASE d.delivery_state WHEN 'FAILED' THEN 'RESTRICTED' WHEN 'UNKNOWN_TARGET_OUTCOME' THEN 'UNKNOWN' ELSE 'SUCCESS' END,
        d.delivery_state::text, coalesce(d.source_delivery_digest,
          sha256(convert_to('freebyrd.u7.agent-read.restrictive|' || d.delivery_id::text, 'UTF8'))),
        d.reason_code::text, NULL::json
      FROM freebyrd_agent_gateway_orchestration.agent_subscription_delivery d
      WHERE d.gateway_request_id = v_existing.gateway_request_id ORDER BY d.source_sequence NULLS LAST, d.delivery_id;
    RETURN;
  END IF;
  SELECT p.agent_principal_id, p.lane_code, p.principal_state INTO v_principal
    FROM freebyrd_agent_gateway_orchestration.agent_principal p
    WHERE p.agent_principal_id = p_request.principal_ref AND p.scope_kind = p_request.scope_kind;
  IF NOT FOUND THEN
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_GATEWAY_REQUEST', NULL, 'U7_AGENT_READ_RESTRICTED',
      'U7_PRINCIPAL_NOT_FOUND_OR_OUT_OF_SCOPE', p_request.correlation_id, p_request.causation_id,
      'u7-read-restricted:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U7_RESTRICTED'::text,
      NULL::json;
    RETURN;
  END IF;
  IF v_is_delivery THEN
    SELECT s.subscription_id, s.agent_principal_id, s.event_type_filter, s.redaction_policy_id, s.redaction_policy_digest,
           s.source_subscription_id, s.acknowledged_source_sequence, s.subscription_state, s.expires_at_utc,
           s.contract_grant_ref
      INTO v_sub FROM freebyrd_agent_gateway_orchestration.agent_event_subscription s
      WHERE s.subscription_id = p_request.subscription_id AND s.agent_principal_id = p_request.principal_ref;
    v_object_type := 'CANONICAL_EVENT_TYPE'; v_object_key := v_sub.event_type_filter;
  ELSE
    v_object_type := p_request.target_object_type; v_object_key := p_request.target_object_ref;
  END IF;
  v_chain := v_principal.principal_state = 'ACTIVE' AND v_principal.lane_code = p_request.lane_code AND EXISTS (
    SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_lane_grant lg
      JOIN freebyrd_agent_gateway_orchestration.agent_contract_grant cg
        ON cg.lane_grant_id = lg.lane_grant_id AND cg.agent_principal_id = lg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_data_scope ds
        ON ds.contract_grant_id = cg.contract_grant_id AND ds.agent_principal_id = cg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_redaction_policy rp ON rp.redaction_policy_id = ds.redaction_policy_id
    WHERE lg.lane_grant_id = p_request.lane_grant_id AND lg.agent_principal_id = p_request.principal_ref
      AND lg.lane_code = v_principal.lane_code AND lg.grant_state = 'ACTIVE'
      AND lg.grant_version = p_request.lane_grant_version AND lg.grant_digest = p_request.lane_grant_digest
      AND lg.effective_from_utc <= v_now AND (lg.effective_until_utc IS NULL OR lg.effective_until_utc > v_now)
      AND cg.contract_grant_id = p_request.contract_grant_id AND cg.grant_state = 'ACTIVE'
      AND cg.grant_version = p_request.contract_grant_version AND cg.grant_digest = p_request.contract_grant_digest
      AND cg.effective_from_utc <= v_now AND (cg.effective_until_utc IS NULL OR cg.effective_until_utc > v_now)
      AND cg.operation = 'READ' AND cg.contract_name = p_request.read_contract_name
      AND cg.contract_version = p_request.read_contract_version AND cg.object_type = v_object_type
      AND cg.object_key = v_object_key AND cg.purpose_code = p_request.purpose_code
      AND ds.data_scope_id = p_request.data_scope_id AND ds.grant_state = 'ACTIVE'
      AND ds.grant_version = p_request.data_scope_version AND ds.grant_digest = p_request.data_scope_digest
      AND ds.effective_from_utc <= v_now AND (ds.effective_until_utc IS NULL OR ds.effective_until_utc > v_now)
      AND ds.purpose_code = p_request.purpose_code
      AND rp.redaction_policy_id = p_request.redaction_policy_id AND rp.redaction_policy_digest = p_request.redaction_policy_digest
      AND ds.redaction_policy_digest = rp.redaction_policy_digest
      AND rp.effective_from_utc <= v_now AND (rp.effective_until_utc IS NULL OR rp.effective_until_utc > v_now)
      AND (CASE p_request.classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END)
        <= least((CASE ds.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
                 (CASE rp.classification_ceiling WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END))
      AND NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_revocation rv
        WHERE rv.grant_id IN (lg.lane_grant_id, cg.contract_grant_id, ds.data_scope_id) AND rv.effective_at_utc <= v_now));
  IF NOT v_chain THEN
    v_reason := 'U7_RESTRICTED'; v_detail := 'U7_GRANT_CHAIN_UNAVAILABLE';
  ELSIF v_is_delivery THEN
    IF v_sub.subscription_id IS NULL THEN
      v_reason := 'U7_RESTRICTED'; v_detail := 'U7_SUBSCRIPTION_NOT_FOUND_OR_NOT_OWNED';
    ELSIF v_sub.redaction_policy_id <> p_request.redaction_policy_id
       OR v_sub.redaction_policy_digest <> p_request.redaction_policy_digest THEN
      v_reason := 'U7_RESTRICTED'; v_detail := 'U7_SUBSCRIPTION_REDACTION_MISMATCH';
    ELSIF v_sub.subscription_state = 'ACTIVE' AND v_sub.expires_at_utc IS NOT NULL AND v_sub.expires_at_utc <= v_now THEN
      UPDATE freebyrd_agent_gateway_orchestration.agent_event_subscription s
        SET subscription_state = 'EXPIRED', state_version = s.state_version + 1, changed_at_utc = v_now
        WHERE s.subscription_id = v_sub.subscription_id;
      v_reason := 'U7_RESTRICTED'; v_detail := 'U7_SUBSCRIPTION_EXPIRED';
    ELSIF v_sub.subscription_state <> 'ACTIVE' THEN
      v_reason := 'U7_RESTRICTED'; v_detail := 'U7_SUBSCRIPTION_NOT_ACTIVE';
    END IF;
  ELSE
    SELECT r.route_code, r.lane_code, r.permitted_operations, r.target_contract_name, r.target_contract_version,
           r.target_owner_unit INTO v_route
      FROM freebyrd_agent_gateway_orchestration.gateway_target_route r WHERE r.route_code = p_request.route_code;
    IF v_route.route_code IS NULL OR v_route.lane_code <> v_principal.lane_code
       OR NOT ('READ' = ANY (v_route.permitted_operations))
       OR v_route.target_contract_name <> p_request.read_contract_name
       OR v_route.target_contract_version <> p_request.read_contract_version THEN
      v_reason := 'U7_RESTRICTED'; v_detail := 'U7_ROUTE_NOT_PERMITTED_FOR_LANE';
    ELSIF v_route.target_owner_unit = 'U3' THEN
      v_reason := 'U7_U3_TARGET_UNAVAILABLE'; v_detail := v_reason;
    ELSE
      v_reason := 'U7_TARGET_UNAVAILABLE'; v_detail := v_reason;
    END IF;
  END IF;
  IF v_reason IS NOT NULL THEN
    v_response := sha256(convert_to('freebyrd.u7.agent-read|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_id::text, 'RESTRICTED', 'REJECTED', v_reason]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_agent_gateway_orchestration.agent_gateway_request(gateway_request_id, request_id, idempotency_key,
      agent_principal_id, tenant_id, location_id, scope_kind, lane_code, correlation_id, causation_id, operation,
      lane_grant_ref, lane_grant_digest, contract_grant_ref, contract_grant_digest, data_scope_ref, data_scope_digest,
      redaction_policy_ref, redaction_policy_digest, route_code, target_contract_name, target_contract_version,
      target_object_type, target_object_ref, request_digest, request_state, state_version, result_subject_id,
      result_classification, result_state, reason_code, response_digest, created_at_utc, changed_at_utc)
    VALUES (v_id, p_request.request_id, p_request.idempotency_key, p_request.principal_ref, p_request.tenant_id,
      p_request.location_id, p_request.scope_kind, v_principal.lane_code, p_request.correlation_id, p_request.causation_id,
      'READ', p_request.lane_grant_id, p_request.lane_grant_digest, p_request.contract_grant_id,
      p_request.contract_grant_digest, p_request.data_scope_id, p_request.data_scope_digest, p_request.redaction_policy_id,
      p_request.redaction_policy_digest, p_request.route_code, p_request.read_contract_name,
      p_request.read_contract_version, v_object_type, v_object_key, v_digest, 'REJECTED', 1, v_id, 'RESTRICTED',
      'REJECTED', v_reason, v_response, v_now, v_now);
    -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
    BEGIN
      IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
      END IF;
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
          gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
          trace_idempotency_key, recorded_at_utc)
        VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'READ', v_principal.lane_code, v_reason, v_digest,
          coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
          sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
            FROM unnest(ARRAY[(v_id)::text, ('READ')::text, (v_principal.lane_code)::text, (v_reason)::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
          'PENDING', 'u7-trace:' || (v_id)::text, clock_timestamp());
    EXCEPTION WHEN OTHERS THEN
      BEGIN
        INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
            gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
            trace_idempotency_key, recorded_at_utc)
          VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'READ', v_principal.lane_code, v_reason, v_digest,
            coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
            sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
              FROM unnest(ARRAY[(v_id)::text, ('READ')::text, (v_principal.lane_code)::text, (v_reason)::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
            'GAP', 'u7-trace-gap:' || (v_id)::text, clock_timestamp());
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END;
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_GATEWAY_REQUEST', v_id, 'U7_AGENT_READ_RESTRICTED',
      v_detail, p_request.correlation_id, p_request.causation_id, 'u7-read:' || v_id::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT v_id, 'RESTRICTED'::text, 'REJECTED'::text, v_response, v_reason,
      NULL::json;
    RETURN;
  END IF;
  -- Canonical-delivery read: bounded U5 replay from the U7 acknowledged cursor (never synthesized, never skipped).
  SELECT rp.allowed_field_codes, rp.classification_ceiling, ds.max_classification INTO v_policy
    FROM freebyrd_agent_gateway_orchestration.agent_data_scope ds
    JOIN freebyrd_agent_gateway_orchestration.agent_redaction_policy rp ON rp.redaction_policy_id = ds.redaction_policy_id
    WHERE ds.data_scope_id = p_request.data_scope_id;
  v_rank := least((CASE v_policy.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
                  (CASE v_policy.classification_ceiling WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END));
  -- U5 request values are built inline (no U5-typed declaration): the final-owner definer receives U5 schema/type
  -- USAGE only in M503, and plpgsql resolves body SQL at call time.
  v_replay_digest := sha256(convert_to('freebyrd.canonical-delivery/1|replay|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, v_sub.source_subscription_id::text, v_sub.acknowledged_source_sequence::text,
      p_request.max_deliveries::text]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  v_response := sha256(convert_to('freebyrd.u7.agent-read|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, 'SUCCESS', 'COMPLETED', 'U7_READ_COMPLETED']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_agent_gateway_orchestration.agent_gateway_request(gateway_request_id, request_id, idempotency_key,
    agent_principal_id, tenant_id, location_id, scope_kind, lane_code, correlation_id, causation_id, operation,
    lane_grant_ref, lane_grant_digest, contract_grant_ref, contract_grant_digest, data_scope_ref, data_scope_digest,
    redaction_policy_ref, redaction_policy_digest, route_code, target_contract_name, target_contract_version,
    target_object_type, target_object_ref, request_digest, request_state, state_version, result_subject_id,
    result_classification, result_state, reason_code, response_digest, created_at_utc, changed_at_utc)
  VALUES (v_id, p_request.request_id, p_request.idempotency_key, p_request.principal_ref, p_request.tenant_id,
    p_request.location_id, p_request.scope_kind, v_principal.lane_code, p_request.correlation_id, p_request.causation_id,
    'READ', p_request.lane_grant_id, p_request.lane_grant_digest, p_request.contract_grant_id,
    p_request.contract_grant_digest, p_request.data_scope_id, p_request.data_scope_digest, p_request.redaction_policy_id,
    p_request.redaction_policy_digest, NULL, p_request.read_contract_name, p_request.read_contract_version,
    v_object_type, v_object_key, v_digest, 'COMPLETED', 1, v_id, 'SUCCESS', 'COMPLETED', 'U7_READ_COMPLETED', v_response,
    v_now, v_now);
  INSERT INTO freebyrd_agent_gateway_orchestration.agent_gateway_attempt(attempt_id, gateway_request_id, tenant_id,
    location_id, attempt_ordinal, target_digest, dispatched_at_utc, outcome_code, outcome_ref, error_code, correlation_id)
  VALUES (gen_random_uuid(), v_id, p_request.tenant_id, p_request.location_id, 1, v_replay_digest, v_now,
    'COMPLETED', v_sub.source_subscription_id, NULL, p_request.correlation_id);
  RETURN QUERY SELECT v_id, 'SUCCESS'::text, 'COMPLETED'::text, v_response, 'U7_READ_COMPLETED'::text,
    NULL::json;
  FOR v_row IN SELECT * FROM freebyrd_event_ingress_normalization.replay_canonical_delivery_v1(ROW('freebyrd.canonical-delivery', '1',
      p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      p_request.principal_ref, p_request.correlation_id, p_request.causation_id, v_replay_digest,
      v_sub.source_subscription_id, v_sub.acknowledged_source_sequence, p_request.max_deliveries
    )::freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1) LOOP
    v_rows := v_rows + 1;
    IF v_row.delivery_status = 'DELIVERED' AND v_row.delivery_id IS NOT NULL AND v_row.delivery_digest IS NOT NULL
       AND v_row.tenant_id = p_request.tenant_id THEN
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_subscription_delivery(delivery_id, subscription_id, tenant_id,
        location_id, gateway_request_id, source_delivery_id, source_delivery_digest, source_sequence, u5_delivery_status,
        u5_reason_code, attempt_number, delivery_state, delivered_at_utc, reason_code)
      VALUES (gen_random_uuid(), v_sub.subscription_id, p_request.tenant_id, p_request.location_id, v_id,
        v_row.delivery_id, v_row.delivery_digest, v_row.source_sequence, 'DELIVERED', v_row.reason_code, 1, 'DELIVERED',
        v_now, 'U7_DELIVERED')
      ON CONFLICT (subscription_id, source_delivery_id) WHERE source_delivery_id IS NOT NULL DO NOTHING;
      SELECT d.delivery_id, d.delivery_state INTO v_delivery_id, v_delivery_state
        FROM freebyrd_agent_gateway_orchestration.agent_subscription_delivery d
        WHERE d.subscription_id = v_sub.subscription_id AND d.source_delivery_id = v_row.delivery_id;
      -- Allow-list redaction: only granted field codes at or below the effective classification ceiling.
      -- The returned value is the received U5 row in exact §5.3.1 field order, serialized with row_to_json; facts are
      -- filtered to the allow-list at or below the effective classification ceiling.
      v_out := (SELECT row_to_json(ROW(v_row.delivery_status, v_row.reason_code, v_row.delivery_id, v_row.subscription_id,
          v_row.source_sequence, v_row.producer_checkpoint_digest, v_row.canonical_event_id, v_row.canonical_event_digest,
          v_row.canonical_event_type, v_row.tenant_id, v_row.location_id, v_row.scope_kind, v_row.canonical_object_type,
          v_row.canonical_object_id, v_row.observed_at_utc, v_row.received_at_utc, v_row.data_classification,
          v_row.redaction_profile_version,
          ARRAY(SELECT f FROM unnest(v_row.facts) AS f
            WHERE f.field_code = ANY (v_policy.allowed_field_codes)
              AND (CASE f.field_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END) <= v_rank
            ORDER BY f.fact_ordinal),
          v_row.correlation_id, v_row.causation_id, v_row.delivery_digest
        )::freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1));
      RETURN QUERY SELECT v_delivery_id, 'SUCCESS'::text, v_delivery_state, v_row.delivery_digest, 'U7_DELIVERED'::text, v_out;
    ELSE
      -- U5 GAP is durable UNKNOWN_TARGET_OUTCOME; REVOKED/UNAVAILABLE are FAILED; reason/sequence are retained.
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_subscription_delivery(delivery_id, subscription_id, tenant_id,
        location_id, gateway_request_id, source_delivery_id, source_delivery_digest, source_sequence, u5_delivery_status,
        u5_reason_code, attempt_number, delivery_state, delivered_at_utc, reason_code)
      VALUES (gen_random_uuid(), v_sub.subscription_id, p_request.tenant_id, p_request.location_id, v_id, NULL, NULL,
        v_row.source_sequence, CASE WHEN v_row.delivery_status IN ('GAP','REVOKED','UNAVAILABLE') THEN v_row.delivery_status
          ELSE 'UNAVAILABLE' END, coalesce(v_row.reason_code, 'U5_RESULT_INDETERMINATE'), 1,
        CASE WHEN v_row.delivery_status = 'GAP' THEN 'UNKNOWN_TARGET_OUTCOME' ELSE 'FAILED' END, NULL,
        CASE WHEN v_row.delivery_status = 'GAP' THEN 'U7_U5_GAP_UNKNOWN' ELSE 'U7_U5_DELIVERY_UNAVAILABLE' END)
      ON CONFLICT (subscription_id, source_sequence, u5_delivery_status, u5_reason_code) WHERE source_delivery_id IS NULL DO NOTHING;
      SELECT d.delivery_id, d.delivery_state, d.reason_code INTO v_delivery_id, v_delivery_state, v_detail
        FROM freebyrd_agent_gateway_orchestration.agent_subscription_delivery d
        WHERE d.subscription_id = v_sub.subscription_id AND d.source_delivery_id IS NULL
          AND d.source_sequence IS NOT DISTINCT FROM v_row.source_sequence
          AND d.u5_delivery_status = CASE WHEN v_row.delivery_status IN ('GAP','REVOKED','UNAVAILABLE') THEN v_row.delivery_status
            ELSE 'UNAVAILABLE' END
          AND d.u5_reason_code = coalesce(v_row.reason_code, 'U5_RESULT_INDETERMINATE');
      v_item_digest := sha256(convert_to('freebyrd.u7.agent-read.restrictive|' || v_delivery_id::text, 'UTF8'));
      RETURN QUERY SELECT v_delivery_id, CASE WHEN v_delivery_state = 'UNKNOWN_TARGET_OUTCOME' THEN 'UNKNOWN' ELSE 'RESTRICTED' END,
        v_delivery_state, v_item_digest, coalesce(v_row.reason_code, 'U5_RESULT_INDETERMINATE'),
        NULL::json;
    END IF;
  END LOOP;
  -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
  BEGIN
    IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
    END IF;
    INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
        gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
        trace_idempotency_key, recorded_at_utc)
      VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'READ', v_principal.lane_code, 'U7_READ_COMPLETED', v_digest,
        coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
        sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
          FROM unnest(ARRAY[(v_id)::text, ('READ')::text, (v_principal.lane_code)::text, ('U7_READ_COMPLETED')::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
        'PENDING', 'u7-trace:' || (v_id)::text, clock_timestamp());
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
          gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
          trace_idempotency_key, recorded_at_utc)
        VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'READ', v_principal.lane_code, 'U7_READ_COMPLETED', v_digest,
          coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
          sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
            FROM unnest(ARRAY[(v_id)::text, ('READ')::text, (v_principal.lane_code)::text, ('U7_READ_COMPLETED')::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
          'GAP', 'u7-trace-gap:' || (v_id)::text, clock_timestamp());
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_GATEWAY_REQUEST', v_id, 'U7_AGENT_READ_COMPLETED',
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u7-read:' || v_id::text, encode(v_digest,'hex'));
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_agent_gateway_orchestration.request_agent_read_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_agent_gateway_orchestration.request_agent_read_v1(freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1)
  IS 'U7 port (freebyrd.u7.agent-read/1): scoped redacted read; canonical-delivery/1 replays only the caller''s own U7 subscription from its acknowledged cursor via U5 replay_canonical_delivery_v1, records deliveries (GAP->UNKNOWN_TARGET_OUTCOME, REVOKED|UNAVAILABLE->FAILED) and returns allow-listed facts; never moves the cursor; route reads UNAVAILABLE; sole grantee fb_agent_gateway_runtime.';

-- §5.2 read_agent_export_grant_status_v1: server-derived EXPORT_AUTHORIZE grant status facts only; no durable write,
-- no audit, no issue/revive/widen, no artifact read. No present non-owner grantee (future Unit 9 definer only).
CREATE FUNCTION freebyrd_agent_gateway_orchestration.read_agent_export_grant_status_v1(
  p_request freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1
) RETURNS TABLE(grant_status text, agent_principal_id uuid, contract_grant_id uuid, data_scope_id uuid,
  export_definition_code text, purpose_code text, redaction_policy_id uuid, redaction_policy_digest bytea,
  max_classification text, scope_kind text, effective_until_utc timestamptz, grant_version bigint, fact_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_g record;
  v_status text;
  v_until timestamptz;
  v_fact bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u7.export-grant-status'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.agent_principal_id, p_request.contract_grant_id,
       p_request.contract_grant_digest, p_request.data_scope_id, p_request.data_scope_digest,
       p_request.export_definition_code, p_request.purpose_code, p_request.redaction_policy_id,
       p_request.redaction_policy_digest, p_request.expected_grant_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.contract_grant_digest) <> 32 OR octet_length(p_request.data_scope_digest) <> 32
     OR octet_length(p_request.redaction_policy_digest) <> 32
     OR p_request.classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.export_definition_code !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'
     OR p_request.purpose_code !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_request.expected_grant_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u7.export-grant-status|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.agent_principal_id::text, p_request.contract_grant_id::text, encode(p_request.contract_grant_digest,'hex'),
      p_request.data_scope_id::text, encode(p_request.data_scope_digest,'hex'), p_request.export_definition_code,
      p_request.purpose_code, p_request.redaction_policy_id::text, encode(p_request.redaction_policy_digest,'hex'),
      p_request.expected_grant_version::text]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT cg.contract_grant_id, cg.grant_state AS cg_state, cg.grant_version AS cg_version,
         cg.effective_from_utc AS cg_from, cg.effective_until_utc AS cg_until,
         ds.data_scope_id, ds.grant_state AS ds_state, ds.effective_from_utc AS ds_from, ds.effective_until_utc AS ds_until,
         ds.max_classification, ds.scope_kind, lg.lane_grant_id, lg.grant_state AS lg_state,
         lg.effective_from_utc AS lg_from, lg.effective_until_utc AS lg_until, p.principal_state,
         rp.redaction_policy_id AS rp_id, rp.effective_from_utc AS rp_from, rp.effective_until_utc AS rp_until,
         EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_revocation rv
           WHERE rv.grant_id IN (lg.lane_grant_id, cg.contract_grant_id, ds.data_scope_id)
             AND rv.effective_at_utc <= v_now) AS revoked_now
    INTO v_g
    FROM freebyrd_agent_gateway_orchestration.agent_contract_grant cg
    JOIN freebyrd_agent_gateway_orchestration.agent_data_scope ds
      ON ds.contract_grant_id = cg.contract_grant_id AND ds.agent_principal_id = cg.agent_principal_id
    JOIN freebyrd_agent_gateway_orchestration.agent_lane_grant lg
      ON lg.lane_grant_id = cg.lane_grant_id AND lg.agent_principal_id = cg.agent_principal_id
    JOIN freebyrd_agent_gateway_orchestration.agent_principal p ON p.agent_principal_id = cg.agent_principal_id
    LEFT JOIN freebyrd_agent_gateway_orchestration.agent_redaction_policy rp
      ON rp.redaction_policy_id = ds.redaction_policy_id AND rp.redaction_policy_digest = ds.redaction_policy_digest
    WHERE cg.contract_grant_id = p_request.contract_grant_id AND cg.agent_principal_id = p_request.agent_principal_id
      AND cg.grant_digest = p_request.contract_grant_digest AND cg.operation = 'EXPORT_AUTHORIZE'
      AND cg.contract_name = 'freebyrd.u7.export-grant-status' AND cg.contract_version = '1'
      AND cg.object_type = 'EXPORT_DEFINITION' AND cg.object_key = p_request.export_definition_code
      AND cg.purpose_code = p_request.purpose_code
      AND ds.data_scope_id = p_request.data_scope_id AND ds.grant_digest = p_request.data_scope_digest
      AND ds.purpose_code = p_request.purpose_code AND ds.redaction_policy_id = p_request.redaction_policy_id
      AND ds.redaction_policy_digest = p_request.redaction_policy_digest;
  IF NOT FOUND THEN
    -- Enumeration-safe: absent, out-of-scope or mismatched grant facts are UNKNOWN with no other fact.
    v_fact := sha256(convert_to('freebyrd.u7.export-grant-status.fact|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY['UNKNOWN', p_request.request_id::text]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    RETURN QUERY SELECT 'UNKNOWN'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::uuid,
      NULL::bytea, NULL::text, NULL::text, NULL::timestamptz, NULL::bigint, v_fact;
    RETURN;
  END IF;
  v_until := (SELECT min(t) FROM unnest(ARRAY[v_g.cg_until, v_g.ds_until, v_g.lg_until, v_g.rp_until]) AS t);
  -- Deny precedence: revocation, then expiry, then the exact version fence, then the complete active chain.
  IF v_g.revoked_now OR 'REVOKED' IN (v_g.cg_state, v_g.ds_state, v_g.lg_state, v_g.principal_state) THEN
    v_status := 'REVOKED';
  ELSIF 'EXPIRED' IN (v_g.cg_state, v_g.ds_state, v_g.lg_state, v_g.principal_state)
     OR (v_until IS NOT NULL AND v_until <= v_now) THEN
    v_status := 'EXPIRED';
  ELSIF v_g.cg_version <> p_request.expected_grant_version THEN
    v_status := 'UNKNOWN';
  ELSIF v_g.cg_state = 'ACTIVE' AND v_g.ds_state = 'ACTIVE' AND v_g.lg_state = 'ACTIVE' AND v_g.principal_state = 'ACTIVE'
     AND v_g.rp_id IS NOT NULL AND v_g.cg_from <= v_now AND v_g.ds_from <= v_now AND v_g.lg_from <= v_now
     AND v_g.rp_from <= v_now THEN
    v_status := 'ACTIVE';
  ELSE
    v_status := 'UNKNOWN';
  END IF;
  v_fact := sha256(convert_to('freebyrd.u7.export-grant-status.fact|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_status, p_request.request_id::text, p_request.agent_principal_id::text,
      v_g.contract_grant_id::text, v_g.data_scope_id::text, p_request.export_definition_code, p_request.purpose_code,
      p_request.redaction_policy_id::text, encode(p_request.redaction_policy_digest,'hex'), v_g.max_classification,
      v_g.scope_kind, to_char(v_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      v_g.cg_version::text]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  RETURN QUERY SELECT v_status, p_request.agent_principal_id, v_g.contract_grant_id, v_g.data_scope_id,
    p_request.export_definition_code, p_request.purpose_code, p_request.redaction_policy_id,
    p_request.redaction_policy_digest, v_g.max_classification::text, v_g.scope_kind::text, v_until, v_g.cg_version, v_fact;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_agent_gateway_orchestration.read_agent_export_grant_status_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_agent_gateway_orchestration.read_agent_export_grant_status_v1(freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1)
  IS 'U7 port (freebyrd.u7.export-grant-status/1): server-derived ACTIVE|REVOKED|EXPIRED|UNKNOWN EXPORT_AUTHORIZE grant facts and fact digest only; no write, issue, revive, widen or artifact read; no present non-owner grantee (future Unit 9 fb_read_model_export_definer only).';

-- §4.3/§5.2 create_structured_decision_request_v1: CSA -> named VGM only, two closed modes (CREATE, APPEND_EVIDENCE).
-- Never a task, action, message, ownership transfer or U4 intent.
CREATE FUNCTION freebyrd_agent_gateway_orchestration.create_structured_decision_request_v1(
  p_request freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1
) RETURNS TABLE(request_or_subject_id uuid, classification text, state text, response_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_facts_text text;
  v_existing record;
  v_principal record;
  v_sdr record;
  v_vgm record;
  v_csa record;
  v_is_create boolean;
  v_vgm_id uuid;
  v_detail text;
  v_rank integer;
  v_start integer;
  v_new_version bigint;
  v_sdr_id uuid;
  v_response bytea;
  v_rows integer;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u7.sdr-create'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_CONTRACT_UNSUPPORTED';
  END IF;
  v_is_create := p_request.request_mode = 'CREATE';
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.request_mode, p_request.csa_lane_grant_id,
       p_request.csa_lane_grant_version, p_request.csa_lane_grant_digest, p_request.csa_contract_grant_id,
       p_request.csa_contract_grant_version, p_request.csa_contract_grant_digest, p_request.csa_data_scope_id,
       p_request.csa_data_scope_version, p_request.csa_data_scope_digest, p_request.redaction_policy_id,
       p_request.redaction_policy_digest, p_request.facts) > 0
     OR (v_is_create AND num_nulls(p_request.vgm_principal_id, p_request.vgm_lane_grant_id,
       p_request.vgm_contract_grant_id, p_request.interaction_owner_ref, p_request.customer_interaction_type,
       p_request.customer_interaction_ref, p_request.authority_boundary_ref, p_request.policy_ref,
       p_request.question_code, p_request.options_digest, p_request.expires_at_utc,
       p_request.response_deadline_utc) > 0)
     OR (NOT v_is_create AND num_nulls(p_request.sdr_id, p_request.expected_state_version) > 0) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  -- APPEND_EVIDENCE cannot carry (and so cannot alter) recipient, owner, authority/policy, question/options,
  -- proposed action, expiry or deadline; CREATE carries no SDR ID or expected version.
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.csa_lane_grant_digest) <> 32 OR octet_length(p_request.csa_contract_grant_digest) <> 32
     OR octet_length(p_request.csa_data_scope_digest) <> 32 OR octet_length(p_request.redaction_policy_digest) <> 32
     OR p_request.classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.request_mode NOT IN ('CREATE','APPEND_EVIDENCE')
     OR (v_is_create AND (num_nonnulls(p_request.sdr_id, p_request.expected_state_version) > 0
       OR octet_length(p_request.options_digest) <> 32 OR coalesce(octet_length(p_request.proposed_action_digest), 32) <> 32
       OR p_request.customer_interaction_type !~ '^[A-Z][A-Z0-9_]{2,63}$'
       OR p_request.question_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
       OR p_request.response_deadline_utc > p_request.expires_at_utc OR p_request.response_deadline_utc <= v_now))
     OR (NOT v_is_create AND (p_request.expected_state_version < 1 OR num_nonnulls(p_request.vgm_principal_id,
       p_request.vgm_lane_grant_id, p_request.vgm_contract_grant_id, p_request.interaction_owner_ref,
       p_request.customer_interaction_type, p_request.customer_interaction_ref, p_request.authority_boundary_ref,
       p_request.policy_ref, p_request.question_code, p_request.options_digest, p_request.proposed_action_digest,
       p_request.expires_at_utc, p_request.response_deadline_utc) > 0))
     OR cardinality(p_request.facts) NOT BETWEEN 1 AND 64
     OR EXISTS (SELECT 1 FROM unnest(p_request.facts) WITH ORDINALITY AS f(fact_ordinal, source_label, fact_ref_type,
          fact_ref, fact_digest, observed_at_utc, fact_classification, o)
        WHERE num_nulls(f.fact_ordinal, f.source_label, f.fact_ref_type, f.fact_ref, f.fact_digest, f.observed_at_utc,
            f.fact_classification) > 0
          OR f.source_label !~ '^[A-Z][A-Z0-9_]{2,63}$' OR f.fact_ref_type !~ '^[A-Z][A-Z0-9_]{2,63}$'
          OR octet_length(f.fact_digest) <> 32 OR f.observed_at_utc > v_now
          OR f.fact_classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
          OR f.fact_ordinal <> (SELECT min(g.fact_ordinal) FROM unnest(p_request.facts) AS g) + f.o - 1)
     OR (v_is_create AND (p_request.facts[1]).fact_ordinal <> 1) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INVALID';
  END IF;
  -- Ordered facts are one length-prefixed field: each fact is its own ordered length-prefixed tuple.
  v_facts_text := (SELECT string_agg((SELECT string_agg(
        CASE WHEN q IS NULL THEN '-1:' ELSE octet_length(q)::text || ':' || q END, '' ORDER BY qo)
      FROM unnest(ARRAY[f.fact_ordinal::text, f.source_label, f.fact_ref_type, f.fact_ref::text,
        encode(f.fact_digest,'hex'), to_char(f.observed_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        f.fact_classification]::text[]) WITH ORDINALITY AS w(q,qo)), '' ORDER BY f.o)
    FROM unnest(p_request.facts) WITH ORDINALITY AS f(fact_ordinal, source_label, fact_ref_type, fact_ref, fact_digest,
      observed_at_utc, fact_classification, o));
  v_digest := sha256(convert_to('freebyrd.u7.sdr-create|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.request_mode, p_request.sdr_id::text, p_request.expected_state_version::text,
      p_request.csa_lane_grant_id::text, p_request.csa_lane_grant_version::text, encode(p_request.csa_lane_grant_digest,'hex'),
      p_request.csa_contract_grant_id::text, p_request.csa_contract_grant_version::text,
      encode(p_request.csa_contract_grant_digest,'hex'), p_request.csa_data_scope_id::text,
      p_request.csa_data_scope_version::text, encode(p_request.csa_data_scope_digest,'hex'),
      p_request.redaction_policy_id::text, encode(p_request.redaction_policy_digest,'hex'),
      p_request.vgm_principal_id::text, p_request.vgm_lane_grant_id::text, p_request.vgm_contract_grant_id::text,
      p_request.interaction_owner_ref::text, p_request.customer_interaction_type, p_request.customer_interaction_ref::text,
      p_request.authority_boundary_ref::text, p_request.policy_ref::text, p_request.question_code,
      encode(p_request.options_digest,'hex'), encode(p_request.proposed_action_digest,'hex'), v_facts_text,
      to_char(p_request.expires_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.response_deadline_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_DIGEST_MISMATCH';
  END IF;
  -- One idempotency namespace per CSA principal across CREATE and APPEND_EVIDENCE.
  PERFORM pg_advisory_xact_lock(hashtextextended('u7-sdr-key|' || p_request.principal_ref::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT s.sdr_id, s.request_digest, s.response_digest INTO v_existing
    FROM freebyrd_agent_gateway_orchestration.structured_decision_request s
    WHERE s.csa_principal_id = p_request.principal_ref AND s.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.sdr_id, 'SUCCESS'::text, 'PENDING'::text, v_existing.response_digest,
      'U7_SDR_CREATED'::text;
    RETURN;
  END IF;
  SELECT f.sdr_id, f.append_request_digest, f.appended_at_state_version INTO v_existing
    FROM freebyrd_agent_gateway_orchestration.structured_decision_fact f
    JOIN freebyrd_agent_gateway_orchestration.structured_decision_request s ON s.sdr_id = f.sdr_id
    WHERE s.csa_principal_id = p_request.principal_ref AND f.append_idempotency_key = p_request.idempotency_key
      AND f.appended_at_state_version > 1
    ORDER BY f.fact_ordinal LIMIT 1;
  IF FOUND THEN
    IF v_existing.append_request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.sdr_id, 'SUCCESS'::text, 'PENDING'::text,
      sha256(convert_to('freebyrd.u7.sdr-create|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_existing.sdr_id::text, 'SUCCESS', 'PENDING', v_existing.appended_at_state_version::text,
        'U7_SDR_EVIDENCE_APPENDED']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')), 'U7_SDR_EVIDENCE_APPENDED'::text;
    RETURN;
  END IF;
  SELECT p.agent_principal_id, p.lane_code, p.principal_state INTO v_principal
    FROM freebyrd_agent_gateway_orchestration.agent_principal p
    WHERE p.agent_principal_id = p_request.principal_ref AND p.scope_kind = p_request.scope_kind;
  IF NOT FOUND THEN
    v_detail := 'U7_PRINCIPAL_NOT_FOUND_OR_OUT_OF_SCOPE';
  ELSIF v_principal.principal_state <> 'ACTIVE' OR v_principal.lane_code <> 'CSA' THEN
    v_detail := 'U7_SDR_ORIGIN_NOT_ACTIVE_CSA';
  END IF;
  IF v_detail IS NULL AND NOT v_is_create THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('u7-sdr|' || p_request.sdr_id::text, 0));
    SELECT s.sdr_id, s.sdr_state, s.state_version, s.vgm_principal_id, s.expires_at_utc INTO v_sdr
      FROM freebyrd_agent_gateway_orchestration.structured_decision_request s
      WHERE s.sdr_id = p_request.sdr_id AND s.csa_principal_id = p_request.principal_ref FOR UPDATE;
    IF NOT FOUND THEN
      v_detail := 'U7_SDR_NOT_FOUND_OR_NOT_OWNED';
    END IF;
  END IF;
  IF v_detail IS NULL AND NOT v_is_create THEN
    IF v_sdr.sdr_state = 'PENDING' AND v_sdr.expires_at_utc <= v_now THEN
      -- Trusted-clock expiry is a durable SDR transition with one audit; the append itself is refused.
      v_new_version := v_sdr.state_version + 1;
      UPDATE freebyrd_agent_gateway_orchestration.structured_decision_request s
        SET sdr_state = 'EXPIRED', state_version = v_new_version, changed_at_utc = v_now
        WHERE s.sdr_id = v_sdr.sdr_id AND s.state_version = v_sdr.state_version;
      -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
      BEGIN
        IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
          RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
        END IF;
        INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
            sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
            trace_idempotency_key, recorded_at_utc)
          VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr.sdr_id, 'SDR_EXPIRE', 'CSA', 'U7_SDR_EXPIRED', v_digest,
            coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
            sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
              FROM unnest(ARRAY[(v_sdr.sdr_id || '/v' || v_new_version)::text, ('SDR_EXPIRE')::text, ('CSA')::text, ('U7_SDR_EXPIRED')::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
            'PENDING', 'u7-trace:' || (v_sdr.sdr_id || '/v' || v_new_version)::text, clock_timestamp());
      EXCEPTION WHEN OTHERS THEN
        BEGIN
          INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
              sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
              trace_idempotency_key, recorded_at_utc)
            VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr.sdr_id, 'SDR_EXPIRE', 'CSA', 'U7_SDR_EXPIRED', v_digest,
              coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
              sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
                FROM unnest(ARRAY[(v_sdr.sdr_id || '/v' || v_new_version)::text, ('SDR_EXPIRE')::text, ('CSA')::text, ('U7_SDR_EXPIRED')::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
              'GAP', 'u7-trace-gap:' || (v_sdr.sdr_id || '/v' || v_new_version)::text, clock_timestamp());
        EXCEPTION WHEN OTHERS THEN
          NULL;
        END;
      END;
      PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
        p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_STRUCTURED_DECISION_REQUEST', v_sdr.sdr_id,
        'U7_SDR_EXPIRED', 'U7_SDR_EXPIRED', p_request.correlation_id, p_request.causation_id,
        'u7-sdr-expire:' || v_sdr.sdr_id::text || '/v' || v_new_version::text, encode(v_digest,'hex'));
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, 'EXPIRED'::text, NULL::bytea, 'U7_SDR_EXPIRED'::text;
      RETURN;
    END IF;
    -- Typed fences: no write and no overwrite.
    IF v_sdr.sdr_state <> 'PENDING' THEN
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, v_sdr.sdr_state::text, NULL::bytea, 'U7_SDR_STATE_CONFLICT'::text;
      RETURN;
    END IF;
    IF v_sdr.state_version <> p_request.expected_state_version THEN
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, v_sdr.sdr_state::text, NULL::bytea,
        'U7_EXPECTED_VERSION_CONFLICT'::text;
      RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.structured_decision_response r
        WHERE r.sdr_id = v_sdr.sdr_id AND r.sdr_state_version = v_sdr.state_version - 1
          AND r.response_code = 'REQUEST_EVIDENCE') THEN
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, v_sdr.sdr_state::text, NULL::bytea,
        'U7_SDR_EVIDENCE_NOT_REQUESTED'::text;
      RETURN;
    END IF;
  END IF;
  IF v_detail IS NULL THEN
    IF v_is_create THEN
      v_vgm_id := p_request.vgm_principal_id;
    ELSE
      v_vgm_id := v_sdr.vgm_principal_id;
    END IF;
    v_rank := greatest((CASE p_request.classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
      (SELECT max(CASE f.fact_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END)
         FROM unnest(p_request.facts) AS f));
    SELECT sha256(lg.grant_digest || cg.grant_digest || ds.grant_digest) AS grant_digest INTO v_csa
      FROM freebyrd_agent_gateway_orchestration.agent_lane_grant lg
      JOIN freebyrd_agent_gateway_orchestration.agent_contract_grant cg
        ON cg.lane_grant_id = lg.lane_grant_id AND cg.agent_principal_id = lg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_data_scope ds
        ON ds.contract_grant_id = cg.contract_grant_id AND ds.agent_principal_id = cg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_redaction_policy rp ON rp.redaction_policy_id = ds.redaction_policy_id
      WHERE lg.lane_grant_id = p_request.csa_lane_grant_id AND lg.agent_principal_id = p_request.principal_ref
        AND lg.lane_code = 'CSA' AND lg.grant_state = 'ACTIVE'
        AND lg.grant_version = p_request.csa_lane_grant_version AND lg.grant_digest = p_request.csa_lane_grant_digest
        AND lg.effective_from_utc <= v_now AND (lg.effective_until_utc IS NULL OR lg.effective_until_utc > v_now)
        AND cg.contract_grant_id = p_request.csa_contract_grant_id AND cg.grant_state = 'ACTIVE'
        AND cg.grant_version = p_request.csa_contract_grant_version AND cg.grant_digest = p_request.csa_contract_grant_digest
        AND cg.effective_from_utc <= v_now AND (cg.effective_until_utc IS NULL OR cg.effective_until_utc > v_now)
        AND cg.operation = 'SDR_CREATE' AND cg.contract_name = 'freebyrd.u7.sdr-create' AND cg.contract_version = '1'
        AND cg.object_type = 'SDR_RECIPIENT' AND cg.object_key = v_vgm_id::text
        AND ds.data_scope_id = p_request.csa_data_scope_id AND ds.grant_state = 'ACTIVE'
        AND ds.grant_version = p_request.csa_data_scope_version AND ds.grant_digest = p_request.csa_data_scope_digest
        AND ds.effective_from_utc <= v_now AND (ds.effective_until_utc IS NULL OR ds.effective_until_utc > v_now)
        AND ds.purpose_code = cg.purpose_code
        AND rp.redaction_policy_id = p_request.redaction_policy_id AND rp.redaction_policy_digest = p_request.redaction_policy_digest
        AND ds.redaction_policy_digest = rp.redaction_policy_digest
        AND rp.effective_from_utc <= v_now AND (rp.effective_until_utc IS NULL OR rp.effective_until_utc > v_now)
        AND v_rank <= least((CASE ds.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
                            (CASE rp.classification_ceiling WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END))
        AND NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_revocation rv
          WHERE rv.grant_id IN (lg.lane_grant_id, cg.contract_grant_id, ds.data_scope_id) AND rv.effective_at_utc <= v_now);
    IF NOT FOUND THEN
      v_detail := 'U7_GRANT_CHAIN_UNAVAILABLE';
    END IF;
  END IF;
  IF v_detail IS NULL AND v_is_create THEN
    IF p_request.interaction_owner_ref <> p_request.principal_ref THEN
      -- The interaction owner is always the originating CSA; no SDR transfers ownership.
      v_detail := 'U7_INTERACTION_OWNER_NOT_CSA';
    ELSIF p_request.vgm_principal_id = p_request.principal_ref THEN
      v_detail := 'U7_SDR_RECIPIENT_NOT_NAMED_VGM';
    ELSE
      SELECT sha256(lg.grant_digest || cg.grant_digest) AS grant_digest INTO v_vgm
        FROM freebyrd_agent_gateway_orchestration.agent_principal p
        JOIN freebyrd_agent_gateway_orchestration.agent_lane_grant lg ON lg.agent_principal_id = p.agent_principal_id
        JOIN freebyrd_agent_gateway_orchestration.agent_contract_grant cg
          ON cg.lane_grant_id = lg.lane_grant_id AND cg.agent_principal_id = lg.agent_principal_id
        WHERE p.agent_principal_id = p_request.vgm_principal_id AND p.scope_kind = p_request.scope_kind
          AND p.lane_code = 'VGM' AND p.principal_state = 'ACTIVE'
          AND lg.lane_grant_id = p_request.vgm_lane_grant_id AND lg.lane_code = 'VGM' AND lg.grant_state = 'ACTIVE'
          AND lg.effective_from_utc <= v_now AND (lg.effective_until_utc IS NULL OR lg.effective_until_utc > v_now)
          AND cg.contract_grant_id = p_request.vgm_contract_grant_id AND cg.grant_state = 'ACTIVE'
          AND cg.effective_from_utc <= v_now AND (cg.effective_until_utc IS NULL OR cg.effective_until_utc > v_now)
          AND cg.operation = 'SDR_RESPOND' AND cg.contract_name = 'freebyrd.u7.sdr-response' AND cg.contract_version = '1'
          AND cg.object_type = 'SDR_ORIGIN_PRINCIPAL' AND cg.object_key = p_request.principal_ref::text
          AND NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_revocation rv
            WHERE rv.grant_id IN (lg.lane_grant_id, cg.contract_grant_id) AND rv.effective_at_utc <= v_now);
      IF NOT FOUND THEN
        v_detail := 'U7_SDR_RECIPIENT_NOT_NAMED_VGM';
      END IF;
    END IF;
  END IF;
  IF v_detail IS NOT NULL THEN
    -- Enumeration-safe restrictive result; detail only in the audit path; no SDR row.
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_STRUCTURED_DECISION_REQUEST', NULL,
      'U7_SDR_CREATE_RESTRICTED', v_detail, p_request.correlation_id, p_request.causation_id,
      'u7-sdr-create-restricted:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U7_RESTRICTED'::text;
    RETURN;
  END IF;
  IF v_is_create THEN
    v_sdr_id := gen_random_uuid();
    v_new_version := 1;
    v_response := sha256(convert_to('freebyrd.u7.sdr-create|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_sdr_id::text, 'SUCCESS', 'PENDING', '1', 'U7_SDR_CREATED']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    INSERT INTO freebyrd_agent_gateway_orchestration.structured_decision_request(sdr_id, request_id, idempotency_key,
      tenant_id, location_id, scope_kind, correlation_id, causation_id, csa_principal_id, csa_lane_grant_ref,
      csa_contract_grant_ref, csa_grant_digest, vgm_principal_id, vgm_lane_grant_ref, vgm_contract_grant_ref,
      vgm_grant_digest, interaction_owner_ref, customer_interaction_type, customer_interaction_ref,
      authority_boundary_ref, policy_ref, question_code, options_digest, proposed_action_digest, facts_digest,
      expires_at_utc, response_deadline_utc, sdr_state, state_version, request_digest, response_digest,
      created_at_utc, changed_at_utc)
    VALUES (v_sdr_id, p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.location_id,
      p_request.scope_kind, p_request.correlation_id, p_request.causation_id, p_request.principal_ref,
      p_request.csa_lane_grant_id, p_request.csa_contract_grant_id, v_csa.grant_digest, p_request.vgm_principal_id,
      p_request.vgm_lane_grant_id, p_request.vgm_contract_grant_id, v_vgm.grant_digest, p_request.principal_ref,
      p_request.customer_interaction_type, p_request.customer_interaction_ref, p_request.authority_boundary_ref,
      p_request.policy_ref, p_request.question_code, p_request.options_digest, p_request.proposed_action_digest,
      sha256(convert_to('freebyrd.u7.sdr-facts|1|' || v_facts_text, 'UTF8')), p_request.expires_at_utc,
      p_request.response_deadline_utc, 'PENDING', 1, v_digest, v_response, v_now, v_now);
  ELSE
    v_sdr_id := v_sdr.sdr_id;
    v_new_version := v_sdr.state_version + 1;
    v_start := (SELECT coalesce(max(f.fact_ordinal), 0) + 1 FROM freebyrd_agent_gateway_orchestration.structured_decision_fact f
      WHERE f.sdr_id = v_sdr_id);
    IF (p_request.facts[1]).fact_ordinal <> v_start THEN
      RETURN QUERY SELECT v_sdr_id, 'REJECTED'::text, 'PENDING'::text, NULL::bytea, 'U7_SDR_FACT_ORDINAL_CONFLICT'::text;
      RETURN;
    END IF;
    UPDATE freebyrd_agent_gateway_orchestration.structured_decision_request s
      SET state_version = v_new_version, changed_at_utc = v_now
      WHERE s.sdr_id = v_sdr_id AND s.state_version = p_request.expected_state_version AND s.sdr_state = 'PENDING';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_EXPECTED_VERSION_CONFLICT';
    END IF;
    v_response := sha256(convert_to('freebyrd.u7.sdr-create|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_sdr_id::text, 'SUCCESS', 'PENDING', v_new_version::text, 'U7_SDR_EVIDENCE_APPENDED']::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
  END IF;
  INSERT INTO freebyrd_agent_gateway_orchestration.structured_decision_fact(sdr_fact_id, sdr_id, tenant_id, location_id,
    fact_ordinal, source_label, fact_ref_type, fact_ref, fact_digest, observed_at_utc, fact_classification,
    appended_at_state_version, append_idempotency_key, append_request_digest, recorded_at_utc)
  SELECT gen_random_uuid(), v_sdr_id, p_request.tenant_id, p_request.location_id, f.fact_ordinal, f.source_label,
    f.fact_ref_type, f.fact_ref, f.fact_digest, f.observed_at_utc, f.fact_classification, v_new_version,
    p_request.idempotency_key, v_digest, v_now
  FROM unnest(p_request.facts) AS f;
  -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
  BEGIN
    IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
    END IF;
    INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
        sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
        trace_idempotency_key, recorded_at_utc)
      VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr_id, p_request.request_mode, 'CSA', CASE WHEN v_is_create THEN 'U7_SDR_CREATED' ELSE 'U7_SDR_EVIDENCE_APPENDED' END, v_digest,
        coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
        sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
          FROM unnest(ARRAY[(v_sdr_id || '/v' || v_new_version)::text, (p_request.request_mode)::text, ('CSA')::text, (CASE WHEN v_is_create THEN 'U7_SDR_CREATED' ELSE 'U7_SDR_EVIDENCE_APPENDED' END)::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
        'PENDING', 'u7-trace:' || (v_sdr_id || '/v' || v_new_version)::text, clock_timestamp());
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
          sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
          trace_idempotency_key, recorded_at_utc)
        VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr_id, p_request.request_mode, 'CSA', CASE WHEN v_is_create THEN 'U7_SDR_CREATED' ELSE 'U7_SDR_EVIDENCE_APPENDED' END, v_digest,
          coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
          sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
            FROM unnest(ARRAY[(v_sdr_id || '/v' || v_new_version)::text, (p_request.request_mode)::text, ('CSA')::text, (CASE WHEN v_is_create THEN 'U7_SDR_CREATED' ELSE 'U7_SDR_EVIDENCE_APPENDED' END)::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
          'GAP', 'u7-trace-gap:' || (v_sdr_id || '/v' || v_new_version)::text, clock_timestamp());
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_STRUCTURED_DECISION_REQUEST', v_sdr_id,
    CASE WHEN v_is_create THEN 'U7_SDR_CREATED' ELSE 'U7_SDR_EVIDENCE_APPENDED' END, 'SUCCESS', p_request.correlation_id,
    p_request.causation_id, 'u7-sdr:' || v_sdr_id::text || '/v' || v_new_version::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_sdr_id, 'SUCCESS'::text, 'PENDING'::text, v_response,
    CASE WHEN v_is_create THEN 'U7_SDR_CREATED' ELSE 'U7_SDR_EVIDENCE_APPENDED' END::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_agent_gateway_orchestration.create_structured_decision_request_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_agent_gateway_orchestration.create_structured_decision_request_v1(freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1)
  IS 'U7 port (freebyrd.u7.sdr-create/1): current CSA -> named current VGM in the same exact scope; closed modes CREATE and APPEND_EVIDENCE (only after a VGM REQUEST_EVIDENCE at the fenced version); never a task, action, message, ownership transfer or U4 intent; sole grantee fb_agent_gateway_runtime.';

-- §4.3/§5.2 respond_to_structured_decision_request_v1: only the named current VGM, before deadline/expiry, at the
-- fenced version. APPROVE/DENY are advisory only (RESPONDED); ESCALATE -> ESCALATED; REQUEST_EVIDENCE stays PENDING.
CREATE FUNCTION freebyrd_agent_gateway_orchestration.respond_to_structured_decision_request_v1(
  p_request freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1
) RETURNS TABLE(sdr_id uuid, classification text, sdr_state text, response_id uuid, response_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_principal record;
  v_sdr record;
  v_detail text;
  v_state text;
  v_reason text;
  v_new_version bigint;
  v_id uuid := gen_random_uuid();
  v_response bytea;
  v_rows integer;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u7.sdr-response'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.sdr_id, p_request.expected_state_version,
       p_request.vgm_lane_grant_id, p_request.vgm_lane_grant_version, p_request.vgm_lane_grant_digest,
       p_request.vgm_contract_grant_id, p_request.vgm_contract_grant_version, p_request.vgm_contract_grant_digest,
       p_request.vgm_data_scope_id, p_request.vgm_data_scope_version, p_request.vgm_data_scope_digest,
       p_request.redaction_policy_id, p_request.redaction_policy_digest, p_request.response_code,
       p_request.basis_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.vgm_lane_grant_digest) <> 32 OR octet_length(p_request.vgm_contract_grant_digest) <> 32
     OR octet_length(p_request.vgm_data_scope_digest) <> 32 OR octet_length(p_request.redaction_policy_digest) <> 32
     OR octet_length(p_request.basis_digest) <> 32
     OR p_request.classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.response_code NOT IN ('APPROVE','DENY','REQUEST_EVIDENCE','ESCALATE')
     OR p_request.expected_state_version < 1
     OR (p_request.response_code = 'REQUEST_EVIDENCE') <> (p_request.evidence_request_digest IS NOT NULL)
     OR coalesce(octet_length(p_request.evidence_request_digest), 32) <> 32 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u7.sdr-response|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.sdr_id::text, p_request.expected_state_version::text,
      p_request.vgm_lane_grant_id::text, p_request.vgm_lane_grant_version::text, encode(p_request.vgm_lane_grant_digest,'hex'),
      p_request.vgm_contract_grant_id::text, p_request.vgm_contract_grant_version::text,
      encode(p_request.vgm_contract_grant_digest,'hex'), p_request.vgm_data_scope_id::text,
      p_request.vgm_data_scope_version::text, encode(p_request.vgm_data_scope_digest,'hex'),
      p_request.redaction_policy_id::text, encode(p_request.redaction_policy_digest,'hex'), p_request.response_code,
      encode(p_request.basis_digest,'hex'), encode(p_request.evidence_request_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u7-sdr-response-key|' || p_request.principal_ref::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT r.sdr_response_id, r.sdr_id, r.request_digest, r.response_digest, r.resulting_sdr_state, r.response_code
    INTO v_existing FROM freebyrd_agent_gateway_orchestration.structured_decision_response r
    WHERE r.vgm_principal_id = p_request.principal_ref AND r.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.sdr_id, 'SUCCESS'::text, v_existing.resulting_sdr_state::text,
      v_existing.sdr_response_id, v_existing.response_digest,
      CASE v_existing.response_code WHEN 'ESCALATE' THEN 'U7_SDR_ESCALATED' WHEN 'REQUEST_EVIDENCE'
        THEN 'U7_SDR_EVIDENCE_REQUESTED' ELSE 'U7_SDR_RESPONDED' END::text;
    RETURN;
  END IF;
  SELECT p.agent_principal_id, p.lane_code, p.principal_state INTO v_principal
    FROM freebyrd_agent_gateway_orchestration.agent_principal p
    WHERE p.agent_principal_id = p_request.principal_ref AND p.scope_kind = p_request.scope_kind;
  IF NOT FOUND THEN
    v_detail := 'U7_PRINCIPAL_NOT_FOUND_OR_OUT_OF_SCOPE';
  ELSIF v_principal.principal_state <> 'ACTIVE' OR v_principal.lane_code <> 'VGM' THEN
    v_detail := 'U7_SDR_RECIPIENT_NOT_ACTIVE_VGM';
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('u7-sdr|' || p_request.sdr_id::text, 0));
    SELECT s.sdr_id, s.sdr_state, s.state_version, s.csa_principal_id, s.expires_at_utc, s.response_deadline_utc INTO v_sdr
      FROM freebyrd_agent_gateway_orchestration.structured_decision_request s
      WHERE s.sdr_id = p_request.sdr_id AND s.vgm_principal_id = p_request.principal_ref FOR UPDATE;
    IF NOT FOUND THEN
      v_detail := 'U7_SDR_NOT_FOUND_OR_NOT_RECIPIENT';
    END IF;
  END IF;
  IF v_detail IS NULL THEN
    IF v_sdr.sdr_state = 'PENDING' AND v_sdr.expires_at_utc <= v_now THEN
      v_new_version := v_sdr.state_version + 1;
      UPDATE freebyrd_agent_gateway_orchestration.structured_decision_request s
        SET sdr_state = 'EXPIRED', state_version = v_new_version, changed_at_utc = v_now
        WHERE s.sdr_id = v_sdr.sdr_id AND s.state_version = v_sdr.state_version;
      -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
      BEGIN
        IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
          RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
        END IF;
        INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
            sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
            trace_idempotency_key, recorded_at_utc)
          VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr.sdr_id, 'SDR_EXPIRE', 'VGM', 'U7_SDR_EXPIRED', v_digest,
            coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
            sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
              FROM unnest(ARRAY[(v_sdr.sdr_id || '/v' || v_new_version)::text, ('SDR_EXPIRE')::text, ('VGM')::text, ('U7_SDR_EXPIRED')::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
            'PENDING', 'u7-trace:' || (v_sdr.sdr_id || '/v' || v_new_version)::text, clock_timestamp());
      EXCEPTION WHEN OTHERS THEN
        BEGIN
          INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
              sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
              trace_idempotency_key, recorded_at_utc)
            VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr.sdr_id, 'SDR_EXPIRE', 'VGM', 'U7_SDR_EXPIRED', v_digest,
              coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
              sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
                FROM unnest(ARRAY[(v_sdr.sdr_id || '/v' || v_new_version)::text, ('SDR_EXPIRE')::text, ('VGM')::text, ('U7_SDR_EXPIRED')::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
              'GAP', 'u7-trace-gap:' || (v_sdr.sdr_id || '/v' || v_new_version)::text, clock_timestamp());
        EXCEPTION WHEN OTHERS THEN
          NULL;
        END;
      END;
      PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
        p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_STRUCTURED_DECISION_REQUEST', v_sdr.sdr_id,
        'U7_SDR_EXPIRED', 'U7_SDR_EXPIRED', p_request.correlation_id, p_request.causation_id,
        'u7-sdr-expire:' || v_sdr.sdr_id::text || '/v' || v_new_version::text, encode(v_digest,'hex'));
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, 'EXPIRED'::text, NULL::uuid, NULL::bytea, 'U7_SDR_EXPIRED'::text;
      RETURN;
    END IF;
    -- Typed fences: no write and no overwrite.
    IF v_sdr.sdr_state <> 'PENDING' THEN
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, v_sdr.sdr_state::text, NULL::uuid, NULL::bytea,
        'U7_SDR_STATE_CONFLICT'::text;
      RETURN;
    END IF;
    IF v_sdr.response_deadline_utc <= v_now THEN
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, v_sdr.sdr_state::text, NULL::uuid, NULL::bytea,
        'U7_SDR_RESPONSE_DEADLINE_PASSED'::text;
      RETURN;
    END IF;
    IF v_sdr.state_version <> p_request.expected_state_version THEN
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, v_sdr.sdr_state::text, NULL::uuid, NULL::bytea,
        'U7_EXPECTED_VERSION_CONFLICT'::text;
      RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.structured_decision_response r
        WHERE r.sdr_id = v_sdr.sdr_id AND r.sdr_state_version = v_sdr.state_version - 1
          AND r.response_code = 'REQUEST_EVIDENCE') THEN
      -- A REQUEST_EVIDENCE response waits for the CSA APPEND_EVIDENCE continuation at this version.
      RETURN QUERY SELECT v_sdr.sdr_id, 'REJECTED'::text, v_sdr.sdr_state::text, NULL::uuid, NULL::bytea,
        'U7_SDR_AWAITING_EVIDENCE'::text;
      RETURN;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_lane_grant lg
        JOIN freebyrd_agent_gateway_orchestration.agent_contract_grant cg
          ON cg.lane_grant_id = lg.lane_grant_id AND cg.agent_principal_id = lg.agent_principal_id
        JOIN freebyrd_agent_gateway_orchestration.agent_data_scope ds
          ON ds.contract_grant_id = cg.contract_grant_id AND ds.agent_principal_id = cg.agent_principal_id
        JOIN freebyrd_agent_gateway_orchestration.agent_redaction_policy rp ON rp.redaction_policy_id = ds.redaction_policy_id
      WHERE lg.lane_grant_id = p_request.vgm_lane_grant_id AND lg.agent_principal_id = p_request.principal_ref
        AND lg.lane_code = 'VGM' AND lg.grant_state = 'ACTIVE'
        AND lg.grant_version = p_request.vgm_lane_grant_version AND lg.grant_digest = p_request.vgm_lane_grant_digest
        AND lg.effective_from_utc <= v_now AND (lg.effective_until_utc IS NULL OR lg.effective_until_utc > v_now)
        AND cg.contract_grant_id = p_request.vgm_contract_grant_id AND cg.grant_state = 'ACTIVE'
        AND cg.grant_version = p_request.vgm_contract_grant_version AND cg.grant_digest = p_request.vgm_contract_grant_digest
        AND cg.effective_from_utc <= v_now AND (cg.effective_until_utc IS NULL OR cg.effective_until_utc > v_now)
        AND cg.operation = 'SDR_RESPOND' AND cg.contract_name = 'freebyrd.u7.sdr-response' AND cg.contract_version = '1'
        AND cg.object_type = 'SDR_ORIGIN_PRINCIPAL' AND cg.object_key = v_sdr.csa_principal_id::text
        AND ds.data_scope_id = p_request.vgm_data_scope_id AND ds.grant_state = 'ACTIVE'
        AND ds.grant_version = p_request.vgm_data_scope_version AND ds.grant_digest = p_request.vgm_data_scope_digest
        AND ds.effective_from_utc <= v_now AND (ds.effective_until_utc IS NULL OR ds.effective_until_utc > v_now)
        AND ds.purpose_code = cg.purpose_code
        AND rp.redaction_policy_id = p_request.redaction_policy_id AND rp.redaction_policy_digest = p_request.redaction_policy_digest
        AND ds.redaction_policy_digest = rp.redaction_policy_digest
        AND rp.effective_from_utc <= v_now AND (rp.effective_until_utc IS NULL OR rp.effective_until_utc > v_now)
        AND (CASE p_request.classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END)
          <= least((CASE ds.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
                   (CASE rp.classification_ceiling WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END))
        AND NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_revocation rv
          WHERE rv.grant_id IN (lg.lane_grant_id, cg.contract_grant_id, ds.data_scope_id) AND rv.effective_at_utc <= v_now)) THEN
      v_detail := 'U7_GRANT_CHAIN_UNAVAILABLE';
    END IF;
  END IF;
  IF v_detail IS NOT NULL THEN
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_STRUCTURED_DECISION_REQUEST', NULL,
      'U7_SDR_RESPONSE_RESTRICTED', v_detail, p_request.correlation_id, p_request.causation_id,
      'u7-sdr-response-restricted:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::uuid, NULL::bytea, 'U7_RESTRICTED'::text;
    RETURN;
  END IF;
  v_state := CASE p_request.response_code WHEN 'ESCALATE' THEN 'ESCALATED' WHEN 'REQUEST_EVIDENCE' THEN 'PENDING'
    ELSE 'RESPONDED' END;
  v_reason := CASE p_request.response_code WHEN 'ESCALATE' THEN 'U7_SDR_ESCALATED' WHEN 'REQUEST_EVIDENCE'
    THEN 'U7_SDR_EVIDENCE_REQUESTED' ELSE 'U7_SDR_RESPONDED' END;
  v_new_version := v_sdr.state_version + 1;
  v_response := sha256(convert_to('freebyrd.u7.sdr-response|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, v_sdr.sdr_id::text, 'SUCCESS', v_state, v_new_version::text, v_reason]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_agent_gateway_orchestration.structured_decision_response(sdr_response_id, sdr_id, tenant_id,
    location_id, sdr_state_version, vgm_principal_id, vgm_lane_grant_ref, vgm_contract_grant_ref, response_code,
    basis_digest, evidence_request_digest, resulting_sdr_state, request_id, idempotency_key, request_digest,
    response_digest, responded_at_utc)
  VALUES (v_id, v_sdr.sdr_id, p_request.tenant_id, p_request.location_id, v_sdr.state_version, p_request.principal_ref,
    p_request.vgm_lane_grant_id, p_request.vgm_contract_grant_id, p_request.response_code, p_request.basis_digest,
    p_request.evidence_request_digest, v_state, p_request.request_id, p_request.idempotency_key, v_digest, v_response, v_now);
  UPDATE freebyrd_agent_gateway_orchestration.structured_decision_request s
    SET sdr_state = v_state, state_version = v_new_version, changed_at_utc = v_now
    WHERE s.sdr_id = v_sdr.sdr_id AND s.state_version = v_sdr.state_version AND s.sdr_state = 'PENDING';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_EXPECTED_VERSION_CONFLICT';
  END IF;
  -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
  BEGIN
    IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
    END IF;
    INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
        sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
        trace_idempotency_key, recorded_at_utc)
      VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr.sdr_id, 'SDR_RESPOND_' || p_request.response_code, 'VGM', v_reason, v_digest,
        coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
        sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
          FROM unnest(ARRAY[(v_sdr.sdr_id || '/v' || v_new_version)::text, ('SDR_RESPOND_' || p_request.response_code)::text, ('VGM')::text, (v_reason)::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
        'PENDING', 'u7-trace:' || (v_sdr.sdr_id || '/v' || v_new_version)::text, clock_timestamp());
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
          sdr_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
          trace_idempotency_key, recorded_at_utc)
        VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_sdr.sdr_id, 'SDR_RESPOND_' || p_request.response_code, 'VGM', v_reason, v_digest,
          coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
          sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
            FROM unnest(ARRAY[(v_sdr.sdr_id || '/v' || v_new_version)::text, ('SDR_RESPOND_' || p_request.response_code)::text, ('VGM')::text, (v_reason)::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
          'GAP', 'u7-trace-gap:' || (v_sdr.sdr_id || '/v' || v_new_version)::text, clock_timestamp());
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_STRUCTURED_DECISION_REQUEST', v_sdr.sdr_id, v_reason,
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u7-sdr-response:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_sdr.sdr_id, 'SUCCESS'::text, v_state, v_id, v_response, v_reason;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_agent_gateway_orchestration.respond_to_structured_decision_request_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_agent_gateway_orchestration.respond_to_structured_decision_request_v1(freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1)
  IS 'U7 port (freebyrd.u7.sdr-response/1): named current VGM only, before deadline/expiry at the fenced version; APPROVE/DENY advisory -> RESPONDED, ESCALATE -> ESCALATED, REQUEST_EVIDENCE stays PENDING; no U4 call, ActionIntent, communication or ownership transfer; sole grantee fb_agent_gateway_runtime.';

-- §4.3/§5.2 manage_agent_event_subscription_v1: the sole U7 subscription and acknowledgement port. CREATE uses only U5
-- subscribe_canonical_delivery_v1 (subscriber U7_AGENT_GATEWAY); RESUME uses only U5 status; PAUSE/REVOKE are U7
-- consumer states (U5 exposes no cancel port); ACK advances the U7 cursor only for the matching contiguous delivered row.
CREATE FUNCTION freebyrd_agent_gateway_orchestration.manage_agent_event_subscription_v1(
  p_request freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1
) RETURNS TABLE(request_or_subject_id uuid, classification text, state text, response_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, freebyrd_event_ingress_normalization, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_op text := p_request.operation;
  v_digest bytea;
  v_existing record;
  v_principal record;
  v_sub record;
  v_chain record;
  v_delivery record;
  v_u5 record;
  v_u5_digest bytea;
  v_profile text;
  v_detail text;
  v_event text;
  v_class text;
  v_req_state text;
  v_res_state text;
  v_reason text;
  v_subject uuid;
  v_object_ref text;
  v_attempt_digest bytea;
  v_attempt_outcome text;
  v_attempt_ref uuid;
  v_max_class text;
  v_new_sub uuid;
  v_id uuid := gen_random_uuid();
  v_response bytea;
  v_rows integer;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u7.subscription-manage'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.operation, p_request.lane_code,
       p_request.lane_grant_id, p_request.lane_grant_version, p_request.lane_grant_digest, p_request.contract_grant_id,
       p_request.contract_grant_version, p_request.contract_grant_digest, p_request.data_scope_id,
       p_request.data_scope_version, p_request.data_scope_digest, p_request.redaction_policy_id,
       p_request.redaction_policy_digest, p_request.delivery_contract_name, p_request.delivery_contract_version,
       p_request.purpose_code) > 0
     OR (v_op = 'CREATE' AND p_request.event_type_filter IS NULL)
     OR (v_op IN ('PAUSE','RESUME','REVOKE','ACK') AND num_nulls(p_request.subscription_id, p_request.expected_state_version) > 0)
     OR (v_op = 'ACK' AND num_nulls(p_request.source_delivery_id, p_request.source_delivery_digest) > 0) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.lane_grant_digest) <> 32 OR octet_length(p_request.contract_grant_digest) <> 32
     OR octet_length(p_request.data_scope_digest) <> 32 OR octet_length(p_request.redaction_policy_digest) <> 32
     OR p_request.classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.operation NOT IN ('CREATE','PAUSE','RESUME','REVOKE','ACK')
     OR p_request.lane_code NOT IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')
     OR p_request.delivery_contract_name <> 'freebyrd.canonical-delivery' OR p_request.delivery_contract_version <> '1'
     OR p_request.purpose_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR (v_op = 'CREATE' AND (num_nonnulls(p_request.subscription_id, p_request.expected_state_version,
       p_request.source_delivery_id, p_request.source_delivery_digest) > 0
       OR p_request.event_type_filter !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'
       OR p_request.expires_at_utc <= v_now))
     OR (v_op <> 'CREATE' AND (p_request.expected_state_version < 1
       OR num_nonnulls(p_request.event_type_filter, p_request.expires_at_utc) > 0))
     OR (v_op IN ('PAUSE','RESUME','REVOKE') AND num_nonnulls(p_request.source_delivery_id, p_request.source_delivery_digest) > 0)
     OR (v_op = 'ACK' AND octet_length(p_request.source_delivery_digest) <> 32) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u7.subscription-manage|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.operation, p_request.subscription_id::text, p_request.expected_state_version::text,
      p_request.lane_code, p_request.lane_grant_id::text, p_request.lane_grant_version::text,
      encode(p_request.lane_grant_digest,'hex'), p_request.contract_grant_id::text,
      p_request.contract_grant_version::text, encode(p_request.contract_grant_digest,'hex'),
      p_request.data_scope_id::text, p_request.data_scope_version::text, encode(p_request.data_scope_digest,'hex'),
      p_request.redaction_policy_id::text, encode(p_request.redaction_policy_digest,'hex'),
      p_request.delivery_contract_name, p_request.delivery_contract_version, p_request.event_type_filter,
      p_request.purpose_code, p_request.source_delivery_id::text, encode(p_request.source_delivery_digest,'hex'),
      to_char(p_request.expires_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_DIGEST_MISMATCH';
  END IF;
  -- Same gateway idempotency namespace as request_agent_read_v1 for the literal canonical-delivery contract.
  PERFORM pg_advisory_xact_lock(hashtextextended('u7-gateway|' || p_request.principal_ref::text || '|'
    || p_request.idempotency_key::text || '|' || p_request.delivery_contract_name, 0));
  SELECT g.gateway_request_id, g.request_digest, g.result_subject_id, g.result_classification, g.result_state,
         g.response_digest, g.reason_code INTO v_existing
    FROM freebyrd_agent_gateway_orchestration.agent_gateway_request g
    WHERE g.agent_principal_id = p_request.principal_ref AND g.idempotency_key = p_request.idempotency_key
      AND g.target_contract_name = p_request.delivery_contract_name;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.result_subject_id, v_existing.result_classification, v_existing.result_state,
      v_existing.response_digest, v_existing.reason_code;
    RETURN;
  END IF;
  SELECT p.agent_principal_id, p.lane_code, p.principal_state INTO v_principal
    FROM freebyrd_agent_gateway_orchestration.agent_principal p
    WHERE p.agent_principal_id = p_request.principal_ref AND p.scope_kind = p_request.scope_kind;
  IF NOT FOUND THEN
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_AGENT_EVENT_SUBSCRIPTION', NULL,
      'U7_SUBSCRIPTION_RESTRICTED', 'U7_PRINCIPAL_NOT_FOUND_OR_OUT_OF_SCOPE', p_request.correlation_id,
      p_request.causation_id, 'u7-subscription-restricted:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U7_RESTRICTED'::text;
    RETURN;
  END IF;
  IF v_op = 'CREATE' THEN
    v_object_ref := p_request.event_type_filter;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('u7-subscription|' || p_request.subscription_id::text, 0));
    SELECT s.subscription_id, s.event_type_filter, s.lane_grant_ref, s.contract_grant_ref, s.data_scope_ref,
           s.redaction_policy_id, s.redaction_policy_digest, s.source_subscription_id, s.acknowledged_source_sequence,
           s.subscription_state, s.state_version, s.expires_at_utc
      INTO v_sub FROM freebyrd_agent_gateway_orchestration.agent_event_subscription s
      WHERE s.subscription_id = p_request.subscription_id AND s.agent_principal_id = p_request.principal_ref FOR UPDATE;
    IF NOT FOUND THEN
      v_detail := 'U7_SUBSCRIPTION_NOT_FOUND_OR_NOT_OWNED';
    ELSE
      v_object_ref := v_sub.event_type_filter;
    END IF;
  END IF;
  -- PAUSE/REVOKE only stop consumption, so the owner may always perform them; other operations need an ACTIVE principal.
  IF v_detail IS NULL AND v_principal.lane_code <> p_request.lane_code THEN
    v_detail := 'U7_LANE_MISMATCH';
  ELSIF v_detail IS NULL AND v_op IN ('CREATE','RESUME','ACK') AND v_principal.principal_state <> 'ACTIVE' THEN
    v_detail := 'U7_PRINCIPAL_NOT_ACTIVE';
  END IF;
  IF v_detail IS NULL AND v_op <> 'CREATE' THEN
    IF v_sub.lane_grant_ref <> p_request.lane_grant_id OR v_sub.contract_grant_ref <> p_request.contract_grant_id
       OR v_sub.data_scope_ref <> p_request.data_scope_id OR v_sub.redaction_policy_id <> p_request.redaction_policy_id
       OR v_sub.redaction_policy_digest <> p_request.redaction_policy_digest THEN
      v_detail := 'U7_SUBSCRIPTION_REF_MISMATCH';
    ELSIF v_sub.subscription_state IN ('ACTIVE','PAUSED') AND v_sub.expires_at_utc IS NOT NULL
       AND v_sub.expires_at_utc <= v_now THEN
      UPDATE freebyrd_agent_gateway_orchestration.agent_event_subscription s
        SET subscription_state = 'EXPIRED', state_version = s.state_version + 1, changed_at_utc = v_now
        WHERE s.subscription_id = v_sub.subscription_id AND s.state_version = v_sub.state_version;
      v_detail := 'U7_SUBSCRIPTION_EXPIRED';
    ELSIF v_sub.state_version <> p_request.expected_state_version THEN
      -- Typed stale-writer conflict: no write and no overwrite.
      RETURN QUERY SELECT v_sub.subscription_id, 'REJECTED'::text, v_sub.subscription_state::text, NULL::bytea,
        'U7_EXPECTED_VERSION_CONFLICT'::text;
      RETURN;
    ELSIF (v_op IN ('PAUSE','ACK') AND v_sub.subscription_state <> 'ACTIVE')
       OR (v_op = 'RESUME' AND v_sub.subscription_state <> 'PAUSED')
       OR (v_op = 'REVOKE' AND v_sub.subscription_state NOT IN ('ACTIVE','PAUSED')) THEN
      RETURN QUERY SELECT v_sub.subscription_id, 'REJECTED'::text, v_sub.subscription_state::text, NULL::bytea,
        'U7_SUBSCRIPTION_STATE_CONFLICT'::text;
      RETURN;
    END IF;
  END IF;
  IF v_detail IS NULL AND v_op IN ('CREATE','RESUME') THEN
    SELECT ds.max_classification, rp.classification_ceiling, rp.policy_version INTO v_chain
      FROM freebyrd_agent_gateway_orchestration.agent_lane_grant lg
      JOIN freebyrd_agent_gateway_orchestration.agent_contract_grant cg
        ON cg.lane_grant_id = lg.lane_grant_id AND cg.agent_principal_id = lg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_data_scope ds
        ON ds.contract_grant_id = cg.contract_grant_id AND ds.agent_principal_id = cg.agent_principal_id
      JOIN freebyrd_agent_gateway_orchestration.agent_redaction_policy rp ON rp.redaction_policy_id = ds.redaction_policy_id
      WHERE lg.lane_grant_id = p_request.lane_grant_id AND lg.agent_principal_id = p_request.principal_ref
        AND lg.lane_code = v_principal.lane_code AND lg.grant_state = 'ACTIVE'
        AND lg.grant_version = p_request.lane_grant_version AND lg.grant_digest = p_request.lane_grant_digest
        AND lg.effective_from_utc <= v_now AND (lg.effective_until_utc IS NULL OR lg.effective_until_utc > v_now)
        AND cg.contract_grant_id = p_request.contract_grant_id AND cg.grant_state = 'ACTIVE'
        AND cg.grant_version = p_request.contract_grant_version AND cg.grant_digest = p_request.contract_grant_digest
        AND cg.effective_from_utc <= v_now AND (cg.effective_until_utc IS NULL OR cg.effective_until_utc > v_now)
        AND cg.operation = 'SUBSCRIBE' AND cg.contract_name = 'freebyrd.canonical-delivery' AND cg.contract_version = '1'
        AND cg.object_type = 'CANONICAL_EVENT_TYPE' AND cg.object_key = v_object_ref
        AND cg.purpose_code = p_request.purpose_code
        AND ds.data_scope_id = p_request.data_scope_id AND ds.grant_state = 'ACTIVE'
        AND ds.grant_version = p_request.data_scope_version AND ds.grant_digest = p_request.data_scope_digest
        AND ds.effective_from_utc <= v_now AND (ds.effective_until_utc IS NULL OR ds.effective_until_utc > v_now)
        AND ds.purpose_code = p_request.purpose_code
        AND rp.redaction_policy_id = p_request.redaction_policy_id AND rp.redaction_policy_digest = p_request.redaction_policy_digest
        AND ds.redaction_policy_digest = rp.redaction_policy_digest
        AND rp.effective_from_utc <= v_now AND (rp.effective_until_utc IS NULL OR rp.effective_until_utc > v_now)
        AND (CASE p_request.classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END)
          <= least((CASE ds.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
                   (CASE rp.classification_ceiling WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END))
        AND NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_revocation rv
          WHERE rv.grant_id IN (lg.lane_grant_id, cg.contract_grant_id, ds.data_scope_id) AND rv.effective_at_utc <= v_now);
    IF NOT FOUND THEN
      v_detail := 'U7_GRANT_CHAIN_UNAVAILABLE';
    END IF;
  END IF;
  IF v_detail IS NULL AND v_op = 'CREATE' AND EXISTS (
      SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_event_subscription s
      WHERE s.agent_principal_id = p_request.principal_ref AND s.contract_grant_ref = p_request.contract_grant_id
        AND s.event_type_filter = p_request.event_type_filter AND s.subscription_state IN ('ACTIVE','PAUSED')) THEN
    RETURN QUERY SELECT NULL::uuid, 'REJECTED'::text, NULL::text, NULL::bytea, 'U7_SUBSCRIPTION_ALREADY_ACTIVE'::text;
    RETURN;
  END IF;
  IF v_detail IS NULL AND v_op = 'ACK' THEN
    SELECT d.delivery_id, d.source_sequence, d.delivery_state INTO v_delivery
      FROM freebyrd_agent_gateway_orchestration.agent_subscription_delivery d
      WHERE d.subscription_id = v_sub.subscription_id AND d.source_delivery_id = p_request.source_delivery_id
        AND d.source_delivery_digest = p_request.source_delivery_digest AND d.u5_delivery_status = 'DELIVERED'
      FOR UPDATE;
    IF NOT FOUND THEN
      v_detail := 'U7_ACK_DELIVERY_NOT_FOUND';
    ELSIF v_delivery.delivery_state <> 'DELIVERED' OR v_delivery.source_sequence <= v_sub.acknowledged_source_sequence THEN
      RETURN QUERY SELECT v_delivery.delivery_id, 'REJECTED'::text, v_delivery.delivery_state::text, NULL::bytea,
        'U7_ACK_DELIVERY_STATE_CONFLICT'::text;
      RETURN;
    ELSIF EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_subscription_delivery d
        WHERE d.subscription_id = v_sub.subscription_id AND d.u5_delivery_status = 'DELIVERED'
          AND d.delivery_state IN ('PENDING','DELIVERED')
          AND d.source_sequence > v_sub.acknowledged_source_sequence AND d.source_sequence < v_delivery.source_sequence) THEN
      -- Contiguity: an earlier delivered, unacknowledged row exists; the cursor never skips.
      RETURN QUERY SELECT v_delivery.delivery_id, 'REJECTED'::text, v_delivery.delivery_state::text, NULL::bytea,
        'U7_ACK_NOT_CONTIGUOUS'::text;
      RETURN;
    END IF;
  END IF;
  IF v_detail IS NOT NULL THEN
    v_class := 'RESTRICTED'; v_req_state := 'REJECTED'; v_res_state := 'REJECTED'; v_reason := 'U7_RESTRICTED';
    v_subject := v_id; v_event := 'U7_SUBSCRIPTION_RESTRICTED';
  ELSIF v_op = 'CREATE' THEN
    v_max_class := CASE least(
        (CASE v_chain.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END),
        (CASE v_chain.classification_ceiling WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END))
      WHEN 1 THEN 'PUBLIC' WHEN 2 THEN 'INTERNAL' WHEN 3 THEN 'CONFIDENTIAL' ELSE 'RESTRICTED' END;
    -- U5 request values are built inline (no U5-typed declaration; the definer receives U5 USAGE only in M503).
    v_profile := 'u7:' || p_request.redaction_policy_id::text || ':' || v_chain.policy_version::text;
    v_u5_digest := sha256(convert_to('freebyrd.canonical-delivery/1|subscribe|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
        p_request.principal_ref::text, 'U7_AGENT_GATEWAY', v_max_class, v_profile,
        p_request.event_type_filter]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    SELECT r.subscription_id, r.classification, r.cursor_state, r.subscription_digest INTO v_u5
      FROM freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1(ROW('freebyrd.canonical-delivery', '1', p_request.request_id,
        p_request.idempotency_key, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
        p_request.principal_ref, p_request.correlation_id, p_request.causation_id, v_u5_digest, 'U7_AGENT_GATEWAY',
        v_max_class, v_profile, p_request.event_type_filter
      )::freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1) AS r;
    v_attempt_digest := v_u5_digest;
    IF v_u5.classification IN ('SUCCESS','DUPLICATE_SUCCESS') AND v_u5.subscription_id IS NOT NULL
       AND v_u5.cursor_state = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.agent_event_subscription s
         WHERE s.source_subscription_id = v_u5.subscription_id) THEN
      v_new_sub := gen_random_uuid();
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_event_subscription(subscription_id, agent_principal_id,
        tenant_id, location_id, scope_kind, lane_grant_ref, contract_grant_ref, data_scope_ref, delivery_contract_name,
        delivery_contract_version, event_type_filter, filter_digest, max_classification, redaction_policy_id,
        redaction_policy_digest, source_subscription_id, source_subscription_digest, acknowledged_source_sequence,
        subscription_state, state_version, expires_at_utc, created_at_utc, changed_at_utc)
      VALUES (v_new_sub, p_request.principal_ref, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
        p_request.lane_grant_id, p_request.contract_grant_id, p_request.data_scope_id, 'freebyrd.canonical-delivery', '1',
        p_request.event_type_filter,
        sha256(convert_to('freebyrd.u7.subscription-filter|1|CANONICAL_EVENT_TYPE|' || p_request.event_type_filter, 'UTF8')),
        v_max_class, p_request.redaction_policy_id, p_request.redaction_policy_digest, v_u5.subscription_id,
        v_u5.subscription_digest, 0, 'ACTIVE', 1, p_request.expires_at_utc, v_now, v_now);
      v_class := 'SUCCESS'; v_req_state := 'COMPLETED'; v_res_state := 'ACTIVE'; v_reason := 'U7_SUBSCRIPTION_ACTIVE';
      v_subject := v_new_sub; v_event := 'U7_SUBSCRIPTION_CREATED'; v_detail := 'SUCCESS';
      v_attempt_outcome := 'COMPLETED'; v_attempt_ref := v_u5.subscription_id;
    ELSE
      v_class := 'REJECTED'; v_req_state := 'REJECTED'; v_res_state := 'REJECTED'; v_reason := 'U7_U5_SUBSCRIBE_REJECTED';
      v_subject := v_id; v_event := 'U7_SUBSCRIPTION_RESTRICTED'; v_detail := 'U7_U5_SUBSCRIBE_REJECTED';
      v_attempt_outcome := 'REJECTED'; v_attempt_ref := NULL;
    END IF;
  ELSIF v_op = 'RESUME' THEN
    -- Resume revalidates the whole chain (above) and the U5 subscription status before any consumption.
    v_u5_digest := sha256(convert_to('freebyrd.canonical-delivery/1|status|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
        p_request.principal_ref::text, v_sub.source_subscription_id::text]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    SELECT r.subscription_id, r.classification, r.status, r.reason_code INTO v_u5
      FROM freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1(ROW('freebyrd.canonical-delivery', '1', p_request.request_id,
        p_request.idempotency_key, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
        p_request.principal_ref, p_request.correlation_id, p_request.causation_id, v_u5_digest,
        v_sub.source_subscription_id)::freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1) AS r;
    v_attempt_digest := v_u5_digest; v_attempt_ref := v_sub.source_subscription_id;
    IF v_u5.classification = 'SUCCESS' AND v_u5.status = 'ACTIVE' THEN
      UPDATE freebyrd_agent_gateway_orchestration.agent_event_subscription s
        SET subscription_state = 'ACTIVE', state_version = s.state_version + 1, changed_at_utc = v_now
        WHERE s.subscription_id = v_sub.subscription_id AND s.state_version = p_request.expected_state_version;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows <> 1 THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_EXPECTED_VERSION_CONFLICT';
      END IF;
      v_class := 'SUCCESS'; v_req_state := 'COMPLETED'; v_res_state := 'ACTIVE'; v_reason := 'U7_SUBSCRIPTION_RESUMED';
      v_subject := v_sub.subscription_id; v_event := 'U7_SUBSCRIPTION_RESUMED'; v_detail := 'SUCCESS';
      v_attempt_outcome := 'COMPLETED';
    ELSE
      v_class := 'RESTRICTED'; v_req_state := 'REJECTED'; v_res_state := 'REJECTED'; v_reason := 'U7_RESTRICTED';
      v_subject := v_id; v_event := 'U7_SUBSCRIPTION_RESTRICTED';
      v_detail := 'U7_U5_SUBSCRIPTION_' || coalesce(v_u5.status, 'UNAVAILABLE');
      v_attempt_outcome := 'REJECTED';
    END IF;
  ELSIF v_op IN ('PAUSE','REVOKE') THEN
    UPDATE freebyrd_agent_gateway_orchestration.agent_event_subscription s
      SET subscription_state = CASE v_op WHEN 'PAUSE' THEN 'PAUSED' ELSE 'REVOKED' END,
          state_version = s.state_version + 1, changed_at_utc = v_now
      WHERE s.subscription_id = v_sub.subscription_id AND s.state_version = p_request.expected_state_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_EXPECTED_VERSION_CONFLICT';
    END IF;
    v_class := 'SUCCESS'; v_req_state := 'COMPLETED';
    v_res_state := CASE v_op WHEN 'PAUSE' THEN 'PAUSED' ELSE 'REVOKED' END;
    v_reason := CASE v_op WHEN 'PAUSE' THEN 'U7_SUBSCRIPTION_PAUSED' ELSE 'U7_SUBSCRIPTION_REVOKED' END;
    v_subject := v_sub.subscription_id; v_event := v_reason; v_detail := 'SUCCESS';
  ELSE
    -- ACK: records ACKNOWLEDGED and advances the U7 cursor to exactly this delivered row; never handled/closed.
    UPDATE freebyrd_agent_gateway_orchestration.agent_subscription_delivery d
      SET delivery_state = 'ACKNOWLEDGED', acknowledged_at_utc = v_now
      WHERE d.delivery_id = v_delivery.delivery_id AND d.delivery_state = 'DELIVERED';
    UPDATE freebyrd_agent_gateway_orchestration.agent_event_subscription s
      SET acknowledged_source_sequence = v_delivery.source_sequence, state_version = s.state_version + 1,
          changed_at_utc = v_now
      WHERE s.subscription_id = v_sub.subscription_id AND s.state_version = p_request.expected_state_version
        AND s.acknowledged_source_sequence < v_delivery.source_sequence;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_EXPECTED_VERSION_CONFLICT';
    END IF;
    v_class := 'SUCCESS'; v_req_state := 'COMPLETED'; v_res_state := 'ACKNOWLEDGED';
    v_reason := 'U7_DELIVERY_ACKNOWLEDGED'; v_subject := v_delivery.delivery_id; v_event := 'U7_DELIVERY_ACKNOWLEDGED';
    v_detail := 'SUCCESS';
  END IF;
  v_response := sha256(convert_to('freebyrd.u7.subscription-manage|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, v_subject::text, v_class, v_res_state, v_reason]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_agent_gateway_orchestration.agent_gateway_request(gateway_request_id, request_id, idempotency_key,
    agent_principal_id, tenant_id, location_id, scope_kind, lane_code, correlation_id, causation_id, operation,
    lane_grant_ref, lane_grant_digest, contract_grant_ref, contract_grant_digest, data_scope_ref, data_scope_digest,
    redaction_policy_ref, redaction_policy_digest, route_code, target_contract_name, target_contract_version,
    target_object_type, target_object_ref, request_digest, payload_digest, expected_state_version, request_state,
    state_version, result_subject_id, result_classification, result_state, reason_code, response_digest,
    created_at_utc, changed_at_utc)
  VALUES (v_id, p_request.request_id, p_request.idempotency_key, p_request.principal_ref, p_request.tenant_id,
    p_request.location_id, p_request.scope_kind, v_principal.lane_code, p_request.correlation_id, p_request.causation_id,
    'SUBSCRIPTION_' || v_op, p_request.lane_grant_id, p_request.lane_grant_digest, p_request.contract_grant_id,
    p_request.contract_grant_digest, p_request.data_scope_id, p_request.data_scope_digest, p_request.redaction_policy_id,
    p_request.redaction_policy_digest, NULL, p_request.delivery_contract_name, p_request.delivery_contract_version,
    'CANONICAL_EVENT_TYPE', v_object_ref, v_digest, NULL, p_request.expected_state_version, v_req_state, 1, v_subject,
    v_class, v_res_state, v_reason, v_response, v_now, v_now);
  IF v_attempt_digest IS NOT NULL THEN
    INSERT INTO freebyrd_agent_gateway_orchestration.agent_gateway_attempt(attempt_id, gateway_request_id, tenant_id,
      location_id, attempt_ordinal, target_digest, dispatched_at_utc, outcome_code, outcome_ref, error_code, correlation_id)
    VALUES (gen_random_uuid(), v_id, p_request.tenant_id, p_request.location_id, 1, v_attempt_digest, v_now,
      v_attempt_outcome, v_attempt_ref, CASE WHEN v_attempt_outcome = 'COMPLETED' THEN NULL ELSE v_detail END,
      p_request.correlation_id);
  END IF;
  -- AIROE emission intent (non-authoritative): failure records GAP only and never gates, denies or retries the operation.
  BEGIN
    IF current_setting('app.u7_inject_trace_failure', true) = 'true' THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_INJECTED_TRACE_FAILURE';
    END IF;
    INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
        gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
        trace_idempotency_key, recorded_at_utc)
      VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'SUBSCRIPTION_' || v_op, v_principal.lane_code, v_reason, v_digest,
        coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
        sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
          FROM unnest(ARRAY[(v_id)::text, ('SUBSCRIPTION_' || v_op)::text, (v_principal.lane_code)::text, (v_reason)::text, encode(v_digest,'hex'), 'PENDING']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
        'PENDING', 'u7-trace:' || (v_id)::text, clock_timestamp());
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO freebyrd_agent_gateway_orchestration.agent_airoe_trace_outbox(trace_outbox_id, tenant_id, location_id,
          gateway_request_id, operation_code, lane_code, outcome_code, operation_digest, redaction_digest, trace_digest, emission_state,
          trace_idempotency_key, recorded_at_utc)
        VALUES (gen_random_uuid(), p_request.tenant_id, p_request.location_id, v_id, 'SUBSCRIPTION_' || v_op, v_principal.lane_code, v_reason, v_digest,
          coalesce(p_request.redaction_policy_digest, sha256(convert_to('freebyrd.u7.redaction-none', 'UTF8'))),
          sha256(convert_to('freebyrd.u7.airoe-trace|1|' || (SELECT string_agg(CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
            FROM unnest(ARRAY[(v_id)::text, ('SUBSCRIPTION_' || v_op)::text, (v_principal.lane_code)::text, (v_reason)::text, encode(v_digest,'hex'), 'GAP']::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8')),
          'GAP', 'u7-trace-gap:' || (v_id)::text, clock_timestamp());
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U7_AGENT_GATEWAY_RUNTIME', 'U7_AGENT_EVENT_SUBSCRIPTION', v_subject, v_event, v_detail,
    p_request.correlation_id, p_request.causation_id, 'u7-subscription:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_subject, v_class, v_res_state, v_response, v_reason;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_agent_gateway_orchestration.manage_agent_event_subscription_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_agent_gateway_orchestration.manage_agent_event_subscription_v1(freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1)
  IS 'U7 port (freebyrd.u7.subscription-manage/1): sole subscription/acknowledgement port; CREATE via U5 subscribe_canonical_delivery_v1 (U7_AGENT_GATEWAY) after full grant/redaction/filter validation; PAUSE/REVOKE are U7 consumer states; RESUME revalidates the chain and U5 status; ACK advances the cursor only for the matching contiguous delivered row and never means handled/closed; sole grantee fb_agent_gateway_runtime.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_agent_gateway_orchestration FROM fb_agent_gateway_definer;
INSERT INTO freebyrd_agent_gateway_orchestration.unit7_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010502', 'agent-gateway-orchestration',
  'U7 M502: closed four-row UNAVAILABLE route registry, gateway request/attempt, CSA->VGM SDR/fact/response, U5-consumer subscription/delivery, AIROE trace outbox and six public ports. LOCAL_SYNTHETIC_NO_EFFECT.', 1,
  'Assert M501; additive tables/types/functions; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable local/synthetic database only.',
  'Additive only; Units 1-6 unchanged; U5 reached only via subscribe/status/replay; no U3/U4/U6 access.',
  'Destroy the run-owned database and reapply Units 2-6, the U7 role fixture, then M501-M503 (never a production rollback).',
  'db/verification/unit7-verification.sql', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
