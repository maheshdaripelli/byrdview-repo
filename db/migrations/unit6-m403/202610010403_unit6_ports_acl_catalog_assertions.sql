-- up migration
-- unit6_control: migration_id=202610010403; module_owner=provider-adapters+provider-capability-health; schema_version=1; purpose=Unit 6 M403: four closed runtime ports (inbound verification, adapter read-result submit, reconciliation readback, U4 restrictive capability fact), the internal adapter-registry fact port, M403-owned additive replay columns/constraints on the M402 relations, FORCE-RLS owner policies, exact ACLs and fail-closed catalog assertions.
-- unit6_control: forward_plan=assert M401/M402 metadata and the U5 M304 capture predecessor; additive columns/constraints/policies/types/functions only; temporary CREATE revoked in-migration; no M401/M402 catalog object is altered, replaced or dropped.
-- unit6_control: lock_availability=short additive catalog locks in an empty disposable local/synthetic database only.
-- unit6_control: compatibility=additive only; M401/M402, Unit 5 M301-M304 and Units 1-4 unchanged; M403 issues no U5 grant.
-- unit6_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit6_control: local_recovery=destroy the run-owned database and reapply Units 2-5, M401, M402, then M403; never a production rollback plan.
-- unit6_control: validation=db/verification/unit6-m403-verification.sql; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regclass('freebyrd_provider_capability_health.unit6_foundation_migration_metadata') IS NULL
     OR (SELECT count(*) FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata
         WHERE migration_id IN ('202610010401','202610010402')) <> 2 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_PREDECESSOR_M401_M402_MISSING';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata WHERE migration_id = '202610010403') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_CATALOG_COLLISION';
  END IF;
  IF to_regprocedure('freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1)') IS NULL
     OR NOT has_function_privilege('fb_provider_adapters_definer',
       'freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1)', 'EXECUTE') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_PREDECESSOR_N2_MISSING';
  END IF;
  -- Verified M304 predecessor fact: the adapters definer already holds U5 schema/type USAGE and capture EXECUTE.
  IF to_regprocedure('freebyrd_event_ingress_normalization.capture_raw_ingress_v1(freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1)') IS NULL
     OR NOT has_function_privilege('fb_provider_adapters_definer',
       'freebyrd_event_ingress_normalization.capture_raw_ingress_v1(freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1)', 'EXECUTE')
     OR NOT has_schema_privilege('fb_provider_adapters_definer', 'freebyrd_event_ingress_normalization', 'USAGE')
     OR NOT has_type_privilege('fb_provider_adapters_definer', 'freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1', 'USAGE') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_PREDECESSOR_U5_CAPTURE_GRANT_MISSING';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname IN ('freebyrd_provider_adapters','freebyrd_provider_capability_health')
               AND p.proname IN ('record_adapter_inbound_verification_v1','submit_adapter_read_result_v1',
                 'record_reconciliation_readback_v1','read_u4_restrictive_capability_fact_v1','read_adapter_registry_fact_v1')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_migration;

-- §3.3 M403-owned additive replay/acknowledgement columns and constraints (the M402 relations are empty).
ALTER TABLE freebyrd_provider_adapters.adapter_inbound_verification
  ADD COLUMN request_id uuid NOT NULL,
  ADD COLUMN idempotency_key uuid NOT NULL,
  ADD COLUMN request_digest bytea NOT NULL CONSTRAINT adapter_inbound_verification_m403_request_digest_ck CHECK (octet_length(request_digest) = 32),
  ADD COLUMN verification_record_digest bytea NOT NULL CONSTRAINT adapter_inbound_verification_m403_record_digest_ck CHECK (octet_length(verification_record_digest) = 32),
  ADD CONSTRAINT adapter_inbound_verification_m403_key_unique UNIQUE (tenant_id, idempotency_key);
ALTER TABLE freebyrd_provider_adapters.adapter_source_observation
  ADD COLUMN request_id uuid NOT NULL,
  ADD COLUMN idempotency_key uuid NOT NULL,
  ADD COLUMN request_digest bytea NOT NULL CONSTRAINT adapter_source_observation_m403_request_digest_ck CHECK (octet_length(request_digest) = 32),
  ADD COLUMN raw_evidence_reference_id uuid NULL,
  ADD COLUMN raw_evidence_reference_digest bytea NULL CONSTRAINT adapter_source_observation_m403_evidence_digest_ck CHECK (octet_length(raw_evidence_reference_digest) = 32),
  ADD COLUMN u5_lineage_state text NULL,
  ADD COLUMN u5_capture_result_digest bytea NULL CONSTRAINT adapter_source_observation_m403_u5_result_digest_ck CHECK (octet_length(u5_capture_result_digest) = 32),
  ADD COLUMN source_observation_digest bytea NOT NULL CONSTRAINT adapter_source_observation_m403_observation_digest_ck CHECK (octet_length(source_observation_digest) = 32),
  ADD CONSTRAINT adapter_source_observation_m403_key_unique UNIQUE (tenant_id, idempotency_key),
  ADD CONSTRAINT adapter_source_observation_m403_u5_ack_ck CHECK ((observation_state IN ('SUBMITTED_TO_U5','DUPLICATE')) = (
    raw_ingress_reference_id IS NOT NULL AND raw_evidence_reference_id IS NOT NULL AND raw_evidence_reference_digest IS NOT NULL
    AND u5_lineage_state IS NOT NULL AND u5_capture_result_digest IS NOT NULL));
ALTER TABLE freebyrd_provider_capability_health.reconciliation_readback
  ADD COLUMN request_id uuid NOT NULL,
  ADD COLUMN idempotency_key uuid NOT NULL,
  ADD COLUMN request_digest bytea NOT NULL CONSTRAINT reconciliation_readback_m403_request_digest_ck CHECK (octet_length(request_digest) = 32),
  ADD COLUMN readback_record_digest bytea NOT NULL CONSTRAINT reconciliation_readback_m403_record_digest_ck CHECK (octet_length(readback_record_digest) = 32),
  ADD CONSTRAINT reconciliation_readback_m403_key_unique UNIQUE (tenant_id, idempotency_key);

-- §4.7 owner policies: exact transaction tenant and null-safe location (FORCE RLS already enabled by M401/M402).
CREATE POLICY u6_m403_adapter_read_cursor_adapters_definer_scope ON freebyrd_provider_adapters.adapter_read_cursor
  TO fb_provider_adapters_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_m403_adapter_inbound_verification_adapters_definer_scope ON freebyrd_provider_adapters.adapter_inbound_verification
  TO fb_provider_adapters_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_m403_adapter_source_observation_adapters_definer_scope ON freebyrd_provider_adapters.adapter_source_observation
  TO fb_provider_adapters_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_m403_reconciliation_readback_health_definer_scope ON freebyrd_provider_capability_health.reconciliation_readback
  TO fb_provider_capability_health_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_m403_capability_certification_health_definer_read ON freebyrd_provider_capability_health.capability_certification
  FOR SELECT TO fb_provider_capability_health_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_m403_reconciliation_capability_health_definer_read ON freebyrd_provider_capability_health.reconciliation_capability
  FOR SELECT TO fb_provider_capability_health_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());

-- Minimum owner relation privileges (verification/observation append-only; cursor updates limited to its state columns).
GRANT SELECT, INSERT ON TABLE freebyrd_provider_adapters.adapter_inbound_verification,
  freebyrd_provider_adapters.adapter_source_observation TO fb_provider_adapters_definer;
GRANT SELECT ON TABLE freebyrd_provider_adapters.adapter_read_cursor TO fb_provider_adapters_definer;
GRANT UPDATE (next_sequence, expected_version, cursor_state, lease_generation, lease_token_hash, lease_expires_at_utc, updated_at_utc)
  ON TABLE freebyrd_provider_adapters.adapter_read_cursor TO fb_provider_adapters_definer;
GRANT SELECT ON TABLE freebyrd_provider_capability_health.capability_certification,
  freebyrd_provider_capability_health.reconciliation_capability TO fb_provider_capability_health_definer;
GRANT SELECT, INSERT ON TABLE freebyrd_provider_capability_health.reconciliation_readback TO fb_provider_capability_health_definer;

-- Typed request composites (§4.2-§4.6; registry request field order per the bound ruling §2.2).
CREATE TYPE freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  provider_connection_id uuid, expected_connection_digest bytea, expected_connection_version bigint,
  adapter_registry_id uuid, adapter_implementation_digest bytea, adapter_mapping_revision_id uuid, mapping_revision_digest bytea,
  transport_auth_claim_digest bytea, message_digest bytea, local_fixture_digest bytea
);
CREATE TYPE freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  provider_connection_id uuid, expected_connection_digest bytea, expected_connection_version bigint,
  adapter_registry_id uuid, adapter_implementation_digest bytea, adapter_mapping_revision_id uuid, mapping_revision_digest bytea,
  adapter_read_cursor_id uuid, cursor_partition_code text, expected_cursor_version bigint, expected_next_sequence bigint,
  lease_generation bigint, lease_token_hash bytea, source_sequence bigint,
  adapter_inbound_verification_id uuid, verification_record_digest bytea,
  raw_ingress_envelope freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1,
  local_fixture_digest bytea, rate_window_reference_digest bytea
);
CREATE TYPE freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_id uuid, correlation_id uuid, causation_id uuid,
  request_digest bytea, adapter_registry_id uuid, expected_implementation_digest bytea
);
CREATE TYPE freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  provider_connection_id uuid, expected_connection_digest bytea, expected_connection_version bigint,
  reconciliation_capability_id uuid, readback_contract_name text, readback_contract_version text,
  capability_manifest_id uuid, capability_manifest_digest bytea,
  related_action_ref uuid, related_action_digest bytea, related_ingress_ref uuid, related_ingress_digest bytea,
  related_source_observation_ref uuid, related_source_observation_digest bytea,
  query_key_digest bytea, result_digest bytea, readback_outcome text, observed_at_utc timestamptz,
  local_fixture_digest bytea, evidence_digest bytea, expected_capability_version bigint, freshness_deadline_utc timestamptz
);
CREATE TYPE freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_id uuid, correlation_id uuid, causation_id uuid,
  request_digest bytea, action_id uuid, action_intent_digest bytea,
  u6_capability_reference_id uuid, u6_capability_reference_digest bytea,
  provider_connection_id uuid, expected_connection_digest bytea, expected_connection_version bigint,
  expected_adapter_registry_id uuid, expected_adapter_implementation_digest bytea,
  capability_manifest_id uuid, capability_descriptor_digest bytea, target_digest bytea,
  capability_certification_id uuid, certification_evidence_digest bytea,
  reconciliation_readback_id uuid, readback_result_digest bytea,
  required_freshness_deadline_utc timestamptz, local_profile_code text, local_profile_digest bytea
);
REVOKE ALL ON TYPE freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1,
  freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1,
  freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1,
  freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1,
  freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1 FROM PUBLIC;
GRANT USAGE ON TYPE freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1,
  freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1,
  freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1 TO fb_provider_adapters_definer;
GRANT USAGE ON TYPE freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1,
  freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1 TO fb_provider_capability_health_definer;
COMMENT ON TYPE freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1 IS 'U6 M403 request for record_adapter_inbound_verification_v1 (freebyrd.u6.adapter-inbound-verification/1).';
COMMENT ON TYPE freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1 IS 'U6 M403 request for submit_adapter_read_result_v1 (freebyrd.u6.adapter-read-result/1) with the complete nested U5 raw-ingress envelope.';
COMMENT ON TYPE freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1 IS 'U6 M403 internal request for read_adapter_registry_fact_v1 (freebyrd.u6.adapter-registry-fact-read/1).';
COMMENT ON TYPE freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1 IS 'U6 M403 request for record_reconciliation_readback_v1 (freebyrd.u6.reconciliation-readback/1).';
COMMENT ON TYPE freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1 IS 'U6 M403 request for read_u4_restrictive_capability_fact_v1 (freebyrd.u6-u4-capability-fact-read/1).';
COMMENT ON CONSTRAINT adapter_source_observation_m403_u5_ack_ck ON freebyrd_provider_adapters.adapter_source_observation IS 'U6 M403: SUBMITTED_TO_U5|DUPLICATE require the complete U5 acknowledgement fields; M402 observation-state check unchanged.';

-- Temporary CREATE so each definer creates its functions as final owner (revoked below).
GRANT CREATE ON SCHEMA freebyrd_provider_adapters TO fb_provider_adapters_definer;
GRANT CREATE ON SCHEMA freebyrd_provider_capability_health TO fb_provider_capability_health_definer;
RESET ROLE;

SET ROLE fb_provider_adapters_definer;

-- §4.6 internal capability-composition port: pure adapter-registry fact (no write, audit or replay cache).
CREATE FUNCTION freebyrd_provider_adapters.read_adapter_registry_fact_v1(
  p_request freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1
) RETURNS TABLE(request_id uuid, server_read_at_utc timestamptz, adapter_registry_id uuid, adapter_code text,
  adapter_version text, adapter_class text, contract_name text, contract_version text, implementation_digest bytea,
  supported_capability_digest bytea, registry_state text, registry_fact_class text, reason_code text,
  registry_fact_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_adapters, freebyrd_control, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_row record;
  v_found boolean;
  v_class text;
  v_reason text;
  v_fact_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.adapter-registry-fact-read'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_id, p_request.correlation_id, p_request.causation_id, p_request.request_digest,
       p_request.adapter_registry_id, p_request.expected_implementation_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.expected_implementation_digest) <> 32 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.adapter-registry-fact-read|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_id::text, p_request.correlation_id::text, p_request.causation_id::text,
      p_request.adapter_registry_id::text, encode(p_request.expected_implementation_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT r.adapter_registry_id, r.adapter_code::text AS adapter_code, r.adapter_version::text AS adapter_version,
         r.adapter_class::text AS adapter_class, r.contract_name::text AS contract_name,
         r.contract_version::text AS contract_version, r.implementation_digest, r.supported_capability_digest,
         r.registry_state::text AS registry_state
    INTO v_row FROM freebyrd_provider_adapters.adapter_registry r
    WHERE r.adapter_registry_id = p_request.adapter_registry_id;
  v_found := FOUND;
  IF NOT v_found THEN
    v_class := 'UNKNOWN'; v_reason := 'U6_ADAPTER_REGISTRY_NOT_FOUND';
  ELSIF v_row.registry_state = 'REVOKED' THEN
    v_class := 'REVOKED'; v_reason := 'U6_ADAPTER_REGISTRY_REVOKED';
  ELSIF v_row.adapter_registry_id <> 'b6000000-0000-4000-8000-000000000002'::uuid
     OR v_row.adapter_code <> 'LOCAL_SYNTHETIC_READ_ADAPTER' OR v_row.adapter_class <> 'LOCAL_SYNTHETIC_READ_ADAPTER' THEN
    v_class := 'UNKNOWN'; v_reason := 'U6_ADAPTER_REGISTRY_NOT_LOCAL_SYNTHETIC';
  ELSIF v_row.implementation_digest <> p_request.expected_implementation_digest THEN
    v_class := 'UNKNOWN'; v_reason := 'U6_ADAPTER_IMPLEMENTATION_DIGEST_MISMATCH';
  ELSIF v_row.registry_state <> 'REGISTERED' THEN
    v_class := 'UNKNOWN'; v_reason := 'U6_ADAPTER_REGISTRY_STATE_UNEXPECTED';
  ELSE
    v_class := 'CURRENT_LOCAL_SYNTHETIC'; v_reason := 'U6_ADAPTER_REGISTRY_CURRENT_LOCAL_SYNTHETIC';
  END IF;
  v_fact_digest := sha256(convert_to('freebyrd.u6.adapter-registry-fact-read|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text, to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.adapter_registry_id::text, v_row.adapter_code, v_row.adapter_version, v_row.adapter_class,
      v_row.contract_name, v_row.contract_version, encode(v_row.implementation_digest,'hex'),
      encode(v_row.supported_capability_digest,'hex'), v_row.registry_state, v_class, v_reason]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  RETURN QUERY SELECT p_request.request_id, v_now, p_request.adapter_registry_id, v_row.adapter_code,
    v_row.adapter_version, v_row.adapter_class, v_row.contract_name, v_row.contract_version, v_row.implementation_digest,
    v_row.supported_capability_digest, v_row.registry_state, v_class, v_reason, v_fact_digest;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_adapters.read_adapter_registry_fact_v1(
  freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_adapters.read_adapter_registry_fact_v1(freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1)
  IS 'U6 M403 internal capability-composition port (freebyrd.u6.adapter-registry-fact-read/1): pure server-derived CURRENT_LOCAL_SYNTHETIC|REVOKED|UNKNOWN registry fact; sole non-owner grantee fb_provider_capability_health_definer; no write or audit.';

-- §4.2 durable, separately idempotent inbound verification (server-derived VERIFIED|REJECTED|UNKNOWN).
CREATE FUNCTION freebyrd_provider_adapters.record_adapter_inbound_verification_v1(
  p_request freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1
) RETURNS TABLE(request_id uuid, adapter_inbound_verification_id uuid, verification_record_digest bytea,
  verification_result text, classification text, reason_code text, recorded_at_utc timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_fact record;
  v_registry record;
  v_mapping record;
  v_result text;
  v_reason text;
  v_class text;
  v_persist boolean := true;
  v_id uuid;
  v_record_digest bytea;
  v_constraint text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.adapter-inbound-verification'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.causation_id,
       p_request.request_digest, p_request.provider_connection_id, p_request.expected_connection_digest,
       p_request.expected_connection_version, p_request.adapter_registry_id, p_request.adapter_implementation_digest,
       p_request.adapter_mapping_revision_id, p_request.mapping_revision_digest, p_request.transport_auth_claim_digest,
       p_request.message_digest, p_request.local_fixture_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.expected_connection_digest) <> 32
     OR octet_length(p_request.adapter_implementation_digest) <> 32 OR octet_length(p_request.mapping_revision_digest) <> 32
     OR octet_length(p_request.transport_auth_claim_digest) <> 32 OR octet_length(p_request.message_digest) <> 32
     OR octet_length(p_request.local_fixture_digest) <> 32 OR p_request.expected_connection_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.adapter-inbound-verification|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.provider_connection_id::text,
      encode(p_request.expected_connection_digest,'hex'), p_request.expected_connection_version::text,
      p_request.adapter_registry_id::text, encode(p_request.adapter_implementation_digest,'hex'),
      p_request.adapter_mapping_revision_id::text, encode(p_request.mapping_revision_digest,'hex'),
      encode(p_request.transport_auth_claim_digest,'hex'), encode(p_request.message_digest,'hex'),
      encode(p_request.local_fixture_digest,'hex')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u6-inbound-verification|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT v.request_id, v.adapter_inbound_verification_id, v.verification_record_digest,
         v.verification_result::text AS verification_result, v.reason_code::text AS reason_code, v.verified_at_utc,
         v.request_digest
    INTO v_existing FROM freebyrd_provider_adapters.adapter_inbound_verification v
    WHERE v.tenant_id = p_request.tenant_id AND v.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.request_id, v_existing.adapter_inbound_verification_id,
      v_existing.verification_record_digest, v_existing.verification_result,
      CASE WHEN v_existing.verification_result = 'VERIFIED' THEN 'SUCCESS' ELSE 'RESTRICTED' END,
      v_existing.reason_code, v_existing.verified_at_utc;
    RETURN;
  END IF;
  -- Server derivation: fresh N2 fact, persisted registry identity, effective mapping, sealed fixture/transport claim.
  SELECT * INTO v_fact FROM freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
    ROW('freebyrd.u6-provider-connection-lifecycle-fact-read/1', gen_random_uuid(), p_request.idempotency_key,
      p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
      p_request.request_id, p_request.provider_connection_id, p_request.expected_connection_digest,
      p_request.expected_connection_version)::freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1);
  SELECT r.adapter_registry_id, r.adapter_class::text AS adapter_class, r.registry_state::text AS registry_state,
         r.implementation_digest
    INTO v_registry FROM freebyrd_provider_adapters.adapter_registry r
    WHERE r.adapter_registry_id = p_request.adapter_registry_id;
  SELECT r.adapter_mapping_revision_id, r.provider_connection_id, r.mapping_digest, r.mapping_status::text AS mapping_status,
         (r.effective_from_utc <= v_now AND (r.effective_until_utc IS NULL OR r.effective_until_utc > v_now)) AS effective,
         EXISTS (SELECT 1 FROM freebyrd_provider_adapters.adapter_mapping_revision s
           WHERE s.supersedes_mapping_revision_id = r.adapter_mapping_revision_id AND s.mapping_status = 'REVOKED') AS revoked
    INTO v_mapping FROM freebyrd_provider_adapters.adapter_mapping_revision r
    WHERE r.adapter_mapping_revision_id = p_request.adapter_mapping_revision_id;
  IF NOT FOUND THEN
    v_persist := false;
  END IF;
  IF v_fact.reason_code = 'U6_CONNECTION_NOT_FOUND_OR_OUT_OF_SCOPE' THEN
    v_persist := false;
  END IF;
  IF v_fact.connection_fact_class = 'REVOKED' THEN
    v_result := 'REJECTED'; v_reason := 'U6_PROVIDER_CONNECTION_REVOKED';
  ELSIF v_fact.connection_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC'
     AND v_fact.reason_code IN ('U6_CONNECTION_SUSPENDED','U6_CONNECTION_STATE_UNEXPECTED') THEN
    v_result := 'UNKNOWN'; v_reason := v_fact.reason_code;
  ELSIF v_fact.connection_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC' THEN
    v_result := 'REJECTED'; v_reason := coalesce(v_fact.reason_code, 'U6_PROVIDER_CONNECTION_FACT_UNAVAILABLE');
  ELSIF v_registry.adapter_registry_id IS NULL THEN
    v_result := 'UNKNOWN'; v_reason := 'U6_ADAPTER_REGISTRY_UNAVAILABLE';
  ELSIF v_fact.adapter_registry_id IS DISTINCT FROM p_request.adapter_registry_id
     OR v_registry.adapter_class <> 'LOCAL_SYNTHETIC_READ_ADAPTER' OR v_registry.registry_state <> 'REGISTERED' THEN
    v_result := 'REJECTED'; v_reason := 'U6_ADAPTER_REGISTRY_MISMATCH';
  ELSIF v_registry.implementation_digest <> p_request.adapter_implementation_digest THEN
    v_result := 'REJECTED'; v_reason := 'U6_ADAPTER_IMPLEMENTATION_MISMATCH';
  ELSIF v_mapping.adapter_mapping_revision_id IS NULL THEN
    v_result := 'REJECTED'; v_reason := 'U6_MAPPING_REVISION_NOT_FOUND_OR_OUT_OF_SCOPE';
  ELSIF v_mapping.provider_connection_id <> p_request.provider_connection_id
     OR v_mapping.mapping_digest <> p_request.mapping_revision_digest THEN
    v_result := 'REJECTED'; v_reason := 'U6_MAPPING_REVISION_MISMATCH';
  ELSIF v_mapping.revoked OR v_mapping.mapping_status = 'REVOKED' THEN
    v_result := 'REJECTED'; v_reason := 'U6_MAPPING_REVISION_REVOKED';
  ELSIF v_mapping.mapping_status <> 'LOCAL_SYNTHETIC_ONLY' THEN
    v_result := 'REJECTED'; v_reason := 'U6_MAPPING_NOT_LOCAL_SYNTHETIC';
  ELSIF NOT v_mapping.effective THEN
    v_result := 'UNKNOWN'; v_reason := 'U6_MAPPING_REVISION_NOT_EFFECTIVE';
  ELSIF p_request.local_fixture_digest <> sha256(convert_to('freebyrd.u6.m403.local-synthetic-adapter-fixture/1','UTF8')) THEN
    v_result := 'REJECTED'; v_reason := 'U6_LOCAL_FIXTURE_MISMATCH';
  ELSIF p_request.transport_auth_claim_digest <> sha256(convert_to('freebyrd.u6.m403.local-synthetic-transport-claim/1','UTF8')) THEN
    v_result := 'REJECTED'; v_reason := 'U6_TRANSPORT_CLAIM_MISMATCH';
  ELSE
    v_result := 'VERIFIED'; v_reason := 'U6_INBOUND_VERIFIED';
  END IF;
  v_class := CASE WHEN v_result = 'VERIFIED' THEN 'SUCCESS' ELSE 'RESTRICTED' END;
  IF NOT v_persist THEN
    -- No in-scope connection/mapping to bind: restrictive reply, no row and no audit.
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, NULL::bytea, v_result, v_class, v_reason, v_now;
    RETURN;
  END IF;
  v_id := gen_random_uuid();
  v_record_digest := sha256(convert_to('freebyrd.u6.adapter-inbound-verification|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text, v_id::text, v_result, v_class, v_reason,
      to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  BEGIN
    INSERT INTO freebyrd_provider_adapters.adapter_inbound_verification(adapter_inbound_verification_id,
      provider_connection_id, adapter_mapping_revision_id, tenant_id, location_id, transport_auth_claim_digest,
      message_digest, verification_result, reason_code, verified_at_utc, request_id, idempotency_key, request_digest,
      verification_record_digest)
    VALUES (v_id, p_request.provider_connection_id, p_request.adapter_mapping_revision_id, p_request.tenant_id,
      p_request.location_id, p_request.transport_auth_claim_digest, p_request.message_digest, v_result, v_reason, v_now,
      p_request.request_id, p_request.idempotency_key, v_digest, v_record_digest);
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_IDEMPOTENCY_CONFLICT';
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U6_PROVIDER_ADAPTER_RUNTIME', 'U6_ADAPTER_INBOUND_VERIFICATION', v_id,
    'U6_ADAPTER_INBOUND_VERIFICATION_RECORDED', v_class, p_request.correlation_id, p_request.causation_id,
    'u6-inbound-verification:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, v_id, v_record_digest, v_result, v_class, v_reason, v_now;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_adapters.record_adapter_inbound_verification_v1(
  freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_adapters.record_adapter_inbound_verification_v1(freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1)
  IS 'U6 M403 runtime port (freebyrd.u6.adapter-inbound-verification/1): server-derived VERIFIED|REJECTED|UNKNOWN from fresh N2, persisted local registry, effective mapping and sealed fixture; one immutable row and one audit; same-key replay; never calls U5 or advances a cursor.';

-- §4.3 + ruling §3: local atomic adapter read-result submit through the existing U5 capture port.
CREATE FUNCTION freebyrd_provider_adapters.submit_adapter_read_result_v1(
  p_request freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1
) RETURNS TABLE(request_id uuid, adapter_source_observation_id uuid, source_observation_digest bytea,
  adapter_inbound_verification_id uuid, verification_record_digest bytea, lineage_id uuid, evidence_reference_id uuid,
  evidence_reference_digest bytea, lineage_state text, classification text, reason_code text,
  recorded_at_utc timestamptz, cursor_next_sequence bigint, cursor_expected_version bigint, cursor_state text,
  server_result_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  e freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1;
  v_digest bytea;
  v_nested_digest bytea;
  v_existing record;
  v_fact record;
  v_registry record;
  v_mapping record;
  v_verification record;
  v_cursor record;
  v_u5 record;
  v_rows integer := 0;
  v_reason text;
  v_state text;
  v_obs uuid;
  v_u5_digest bytea;
  v_obs_digest bytea;
  v_server_digest bytea;
  o_next bigint; o_version bigint; o_cursor_state text;
  c record;
  v_candidate_obs bytea;
  v_matched boolean := false;
  r_class text; r_reason text; r_state text; r_next bigint; r_version bigint;
  r_lineage uuid; r_evidence uuid; r_evidence_digest bytea; r_lineage_state text; r_recorded timestamptz;
  r_verification_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.adapter-read-result'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.causation_id,
       p_request.request_digest, p_request.provider_connection_id, p_request.expected_connection_digest,
       p_request.expected_connection_version, p_request.adapter_registry_id, p_request.adapter_implementation_digest,
       p_request.adapter_mapping_revision_id, p_request.mapping_revision_digest, p_request.adapter_read_cursor_id,
       p_request.cursor_partition_code, p_request.expected_cursor_version, p_request.expected_next_sequence,
       p_request.lease_generation, p_request.lease_token_hash, p_request.source_sequence,
       p_request.adapter_inbound_verification_id, p_request.verification_record_digest, p_request.raw_ingress_envelope,
       p_request.local_fixture_digest, p_request.rate_window_reference_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.expected_connection_digest) <> 32
     OR octet_length(p_request.adapter_implementation_digest) <> 32 OR octet_length(p_request.mapping_revision_digest) <> 32
     OR octet_length(p_request.lease_token_hash) <> 32 OR octet_length(p_request.verification_record_digest) <> 32
     OR octet_length(p_request.local_fixture_digest) <> 32 OR octet_length(p_request.rate_window_reference_digest) <> 32
     OR p_request.expected_connection_version < 1 OR p_request.expected_cursor_version < 1
     OR p_request.expected_next_sequence < 0 OR p_request.lease_generation < 0 OR p_request.source_sequence < 0
     OR p_request.cursor_partition_code !~ '^[A-Z][A-Z0-9_]{0,63}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INVALID';
  END IF;
  -- Complete nested U5 envelope: literal contract, U5-valid fields, equality with the outer request, recomputed digest.
  e := p_request.raw_ingress_envelope;
  IF e.contract_name IS DISTINCT FROM 'freebyrd.u5.raw-ingress-envelope' OR e.contract_version IS DISTINCT FROM '1'
     OR num_nulls(e.request_id, e.idempotency_key, e.tenant_id, e.scope_kind, e.principal_ref, e.actor_ref,
       e.correlation_id, e.causation_id, e.request_digest, e.provenance_digest, e.classification, e.occurred_at_utc,
       e.received_at_utc, e.source_kind, e.source_system_code, e.source_delivery_key_hash, e.opaque_reference_class,
       e.opaque_storage_reference, e.content_sha256, e.content_byte_length, e.redaction_profile_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_NESTED_U5_ENVELOPE_INCOMPLETE';
  END IF;
  IF e.request_id <> p_request.request_id OR e.idempotency_key <> p_request.idempotency_key
     OR e.tenant_id <> p_request.tenant_id OR e.location_id IS DISTINCT FROM p_request.location_id
     OR e.scope_kind <> p_request.scope_kind OR e.principal_ref <> p_request.principal_ref
     OR e.actor_ref <> p_request.actor_ref OR e.correlation_id <> p_request.correlation_id
     OR e.causation_id <> p_request.causation_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_NESTED_U5_ENVELOPE_MISMATCH';
  END IF;
  IF octet_length(e.request_digest) <> 32 OR octet_length(e.provenance_digest) <> 32
     OR octet_length(e.source_delivery_key_hash) <> 32 OR octet_length(e.content_sha256) <> 32
     OR e.content_byte_length < 0
     OR e.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR e.source_kind <> 'LOCAL_SYNTHETIC'
     OR e.source_system_code !~ '^[A-Z][A-Z0-9_]{2,127}$'
     OR e.opaque_reference_class <> 'LOCAL_SYNTHETIC_OPAQUE_REFERENCE'
     OR e.opaque_storage_reference !~ '^opaque:[0-9a-f]{64}$'
     OR length(e.claimed_source_reference) > 256 OR length(e.claimed_source_schema) > 128
     OR length(e.claimed_source_time_text) > 64 OR e.claimed_source_reference ~ '(://|@|\s)' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_NESTED_U5_ENVELOPE_INVALID';
  END IF;
  v_nested_digest := sha256(convert_to('freebyrd.u5.raw-ingress-envelope/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[e.tenant_id::text, e.location_id::text, e.scope_kind,
      e.principal_ref::text, e.actor_ref::text, encode(e.provenance_digest,'hex'), e.classification,
      to_char(e.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(e.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      e.source_kind, e.source_system_code, encode(e.source_delivery_key_hash,'hex'),
      e.claimed_source_reference, e.claimed_source_schema, e.claimed_source_time_text,
      e.opaque_reference_class, e.opaque_storage_reference, encode(e.content_sha256,'hex'),
      e.content_byte_length::text, e.redaction_profile_version]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_nested_digest <> e.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_NESTED_U5_DIGEST_MISMATCH';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.adapter-read-result|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.provider_connection_id::text,
      encode(p_request.expected_connection_digest,'hex'), p_request.expected_connection_version::text,
      p_request.adapter_registry_id::text, encode(p_request.adapter_implementation_digest,'hex'),
      p_request.adapter_mapping_revision_id::text, encode(p_request.mapping_revision_digest,'hex'),
      p_request.adapter_read_cursor_id::text, p_request.cursor_partition_code,
      p_request.expected_cursor_version::text, p_request.expected_next_sequence::text,
      p_request.lease_generation::text, encode(p_request.lease_token_hash,'hex'), p_request.source_sequence::text,
      p_request.adapter_inbound_verification_id::text, encode(p_request.verification_record_digest,'hex'),
      encode(e.request_digest,'hex'), encode(p_request.local_fixture_digest,'hex'),
      encode(p_request.rate_window_reference_digest,'hex')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  -- Deterministic lock order: cursor partition, verification record, idempotency key.
  PERFORM pg_advisory_xact_lock(hashtextextended('u6-adapter-cursor|' || p_request.provider_connection_id::text || '|'
    || p_request.adapter_read_cursor_id::text || '|' || p_request.cursor_partition_code, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('u6-adapter-verification|'
    || p_request.adapter_inbound_verification_id::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('u6-adapter-read-result|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  -- Durable same-key replay (no U5 call, observation, cursor step or audit).
  SELECT s.adapter_source_observation_id, s.request_id, s.request_digest, s.source_observation_digest,
         s.adapter_inbound_verification_id, s.raw_ingress_reference_id, s.raw_evidence_reference_id,
         s.raw_evidence_reference_digest, s.u5_lineage_state, s.u5_capture_result_digest,
         s.observation_state::text AS observation_state, s.source_sequence, s.cursor_fence, s.observed_at_utc
    INTO v_existing FROM freebyrd_provider_adapters.adapter_source_observation s
    WHERE s.tenant_id = p_request.tenant_id AND s.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_IDEMPOTENCY_CONFLICT';
    END IF;
    SELECT v.verification_record_digest INTO r_verification_digest
      FROM freebyrd_provider_adapters.adapter_inbound_verification v
      WHERE v.adapter_inbound_verification_id = v_existing.adapter_inbound_verification_id;
    r_lineage := v_existing.raw_ingress_reference_id; r_evidence := v_existing.raw_evidence_reference_id;
    r_evidence_digest := v_existing.raw_evidence_reference_digest; r_lineage_state := v_existing.u5_lineage_state;
    r_recorded := v_existing.observed_at_utc;
    -- Reconstruct the stored typed result: the closed U5 outcome set and cursor outcome are bound by stored digests.
    FOR c IN SELECT * FROM (VALUES
        ('SUCCESS','RAW_RECORDED'), ('DUPLICATE_SUCCESS','CAPTURE_ALREADY_RECORDED'),
        ('RESTRICTED','SOURCE_KIND_NOT_EXECUTABLE'), ('RESTRICTED','SOURCE_DELIVERY_KEY_COLLISION'),
        ('REJECTED','IDEMPOTENCY_CONFLICT'), ('RESTRICTED','RAW_EVIDENCE_PUBLIC_PROHIBITED'),
        ('RESTRICTED','EVIDENCE_METADATA_COLLISION')) AS k(cls, rsn),
      (VALUES ('UNINITIALIZED'), ('ACTIVE')) AS s(st)
    LOOP
      IF v_matched THEN EXIT; END IF;
      IF sha256(convert_to('freebyrd.u6.u5-capture-result|1|' || (SELECT string_agg(
          CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
        FROM unnest(ARRAY[v_existing.request_id::text, r_lineage::text, r_evidence::text, encode(r_evidence_digest,'hex'),
          r_lineage_state, c.cls, c.rsn, to_char(r_recorded AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
        WITH ORDINALITY AS u(p,o)), 'UTF8')) IS DISTINCT FROM v_existing.u5_capture_result_digest THEN
        CONTINUE;
      END IF;
      IF v_existing.observation_state = 'SUBMITTED_TO_U5' THEN
        r_next := v_existing.source_sequence + 1; r_version := v_existing.cursor_fence + 1; r_state := 'ACTIVE';
        IF c.st <> 'ACTIVE' THEN CONTINUE; END IF;
      ELSE
        r_next := v_existing.source_sequence; r_version := v_existing.cursor_fence; r_state := c.st;
      END IF;
      v_candidate_obs := sha256(convert_to('freebyrd.u6.adapter-source-observation|1|' || (SELECT string_agg(
          CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
        FROM unnest(ARRAY[v_existing.request_id::text, v_existing.adapter_source_observation_id::text,
          v_existing.adapter_inbound_verification_id::text, encode(r_verification_digest,'hex'), r_lineage::text,
          r_evidence::text, encode(r_evidence_digest,'hex'), r_lineage_state, c.cls, c.rsn,
          to_char(r_recorded AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), r_next::text, r_version::text,
          r_state]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
      IF v_candidate_obs = v_existing.source_observation_digest THEN
        v_matched := true; r_class := c.cls; r_reason := c.rsn;
      END IF;
    END LOOP;
    IF NOT v_matched THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REPLAY_RESULT_UNRECONSTRUCTABLE';
    END IF;
    v_server_digest := sha256(convert_to('freebyrd.u6.adapter-read-result|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_existing.request_id::text, v_existing.adapter_source_observation_id::text,
        encode(v_existing.source_observation_digest,'hex'), v_existing.adapter_inbound_verification_id::text,
        encode(r_verification_digest,'hex'), r_lineage::text, r_evidence::text, encode(r_evidence_digest,'hex'),
        r_lineage_state, r_class, r_reason, to_char(r_recorded AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        r_next::text, r_version::text, r_state]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    RETURN QUERY SELECT v_existing.request_id, v_existing.adapter_source_observation_id,
      v_existing.source_observation_digest, v_existing.adapter_inbound_verification_id, r_verification_digest,
      r_lineage, r_evidence, r_evidence_digest, r_lineage_state, r_class, r_reason, r_recorded, r_next, r_version,
      r_state, v_server_digest;
    RETURN;
  END IF;
  -- Server-derived preconditions; any failure restricts with no U5 call, observation, cursor step or audit.
  IF p_request.local_fixture_digest <> sha256(convert_to('freebyrd.u6.m403.local-synthetic-adapter-fixture/1','UTF8')) THEN
    v_reason := 'U6_LOCAL_FIXTURE_MISMATCH';
  ELSIF p_request.rate_window_reference_digest <> sha256(convert_to('freebyrd.u6.m403.local-synthetic-rate-window/1','UTF8')) THEN
    v_reason := 'U6_RATE_WINDOW_MISMATCH';
  END IF;
  IF v_reason IS NULL THEN
    SELECT r.adapter_registry_id, r.adapter_class::text AS adapter_class, r.registry_state::text AS registry_state,
           r.implementation_digest
      INTO v_registry FROM freebyrd_provider_adapters.adapter_registry r
      WHERE r.adapter_registry_id = p_request.adapter_registry_id;
    IF NOT FOUND OR v_registry.adapter_registry_id <> 'b6000000-0000-4000-8000-000000000002'::uuid
       OR v_registry.adapter_class <> 'LOCAL_SYNTHETIC_READ_ADAPTER' OR v_registry.registry_state <> 'REGISTERED'
       OR v_registry.implementation_digest <> p_request.adapter_implementation_digest THEN
      v_reason := 'U6_ADAPTER_REGISTRY_NOT_CURRENT_LOCAL_SYNTHETIC';
    END IF;
  END IF;
  IF v_reason IS NULL THEN
    SELECT * INTO v_fact FROM freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
      ROW('freebyrd.u6-provider-connection-lifecycle-fact-read/1', gen_random_uuid(), p_request.idempotency_key,
        p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
        p_request.request_id, p_request.provider_connection_id, p_request.expected_connection_digest,
        p_request.expected_connection_version)::freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1);
    IF v_fact.connection_fact_class = 'REVOKED' THEN
      v_reason := 'U6_PROVIDER_CONNECTION_REVOKED';
    ELSIF v_fact.connection_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC' THEN
      v_reason := coalesce(v_fact.reason_code, 'U6_PROVIDER_CONNECTION_FACT_UNAVAILABLE');
    ELSIF v_fact.adapter_registry_id IS DISTINCT FROM p_request.adapter_registry_id THEN
      v_reason := 'U6_ADAPTER_REGISTRY_MISMATCH';
    END IF;
  END IF;
  IF v_reason IS NULL THEN
    SELECT r.adapter_mapping_revision_id INTO v_mapping FROM freebyrd_provider_adapters.adapter_mapping_revision r
      WHERE r.adapter_mapping_revision_id = p_request.adapter_mapping_revision_id
        AND r.provider_connection_id = p_request.provider_connection_id
        AND r.mapping_status = 'LOCAL_SYNTHETIC_ONLY' AND r.mapping_digest = p_request.mapping_revision_digest
        AND r.effective_from_utc <= v_now AND (r.effective_until_utc IS NULL OR r.effective_until_utc > v_now)
        AND NOT EXISTS (SELECT 1 FROM freebyrd_provider_adapters.adapter_mapping_revision s
          WHERE s.supersedes_mapping_revision_id = r.adapter_mapping_revision_id AND s.mapping_status = 'REVOKED');
    IF NOT FOUND THEN
      v_reason := 'U6_MAPPING_REVISION_UNAVAILABLE';
    END IF;
  END IF;
  IF v_reason IS NULL THEN
    SELECT v.adapter_inbound_verification_id, v.verification_record_digest INTO v_verification
      FROM freebyrd_provider_adapters.adapter_inbound_verification v
      WHERE v.adapter_inbound_verification_id = p_request.adapter_inbound_verification_id
        AND v.verification_result = 'VERIFIED' AND v.verification_record_digest = p_request.verification_record_digest
        AND v.provider_connection_id = p_request.provider_connection_id
        AND v.adapter_mapping_revision_id = p_request.adapter_mapping_revision_id
        AND v.message_digest = e.content_sha256;
    IF NOT FOUND THEN
      v_reason := 'U6_INBOUND_VERIFICATION_NOT_VERIFIED_OR_MISMATCH';
    ELSIF EXISTS (SELECT 1 FROM freebyrd_provider_adapters.adapter_source_observation s
        WHERE s.adapter_inbound_verification_id = p_request.adapter_inbound_verification_id) THEN
      v_reason := 'U6_INBOUND_VERIFICATION_ALREADY_CONSUMED';
    END IF;
  END IF;
  IF v_reason IS NULL THEN
    SELECT k.adapter_read_cursor_id, k.provider_connection_id, k.adapter_mapping_revision_id,
           k.cursor_partition_code::text AS cursor_partition_code, k.next_sequence, k.lease_generation,
           k.lease_token_hash, k.lease_expires_at_utc, k.cursor_state::text AS cursor_state, k.expected_version
      INTO v_cursor FROM freebyrd_provider_adapters.adapter_read_cursor k
      WHERE k.adapter_read_cursor_id = p_request.adapter_read_cursor_id
      FOR UPDATE;
    IF NOT FOUND OR v_cursor.provider_connection_id <> p_request.provider_connection_id
       OR v_cursor.adapter_mapping_revision_id <> p_request.adapter_mapping_revision_id
       OR v_cursor.cursor_partition_code <> p_request.cursor_partition_code THEN
      v_reason := 'U6_CURSOR_UNAVAILABLE_OR_MISMATCH';
    ELSIF v_cursor.cursor_state NOT IN ('UNINITIALIZED','ACTIVE') THEN
      v_reason := 'U6_CURSOR_NOT_ACTIVE';
    ELSIF v_cursor.expected_version <> p_request.expected_cursor_version THEN
      v_reason := 'U6_CURSOR_VERSION_FENCE';
    ELSIF v_cursor.next_sequence <> p_request.expected_next_sequence
       OR p_request.source_sequence <> p_request.expected_next_sequence THEN
      v_reason := 'U6_CURSOR_SEQUENCE_GAP';
    ELSIF v_cursor.lease_generation <> p_request.lease_generation
       OR v_cursor.lease_token_hash IS DISTINCT FROM p_request.lease_token_hash
       OR v_cursor.lease_expires_at_utc IS NULL OR v_cursor.lease_expires_at_utc <= v_now THEN
      v_reason := 'U6_CURSOR_LEASE_STALE';
    ELSIF EXISTS (SELECT 1 FROM freebyrd_provider_adapters.adapter_source_observation s
        WHERE s.provider_connection_id = p_request.provider_connection_id
          AND (s.source_sequence = p_request.source_sequence OR s.raw_ingress_hash = e.request_digest)) THEN
      v_reason := 'U6_SOURCE_OBSERVATION_COLLISION';
    END IF;
  END IF;
  IF v_reason IS NOT NULL THEN
    v_server_digest := sha256(convert_to('freebyrd.u6.adapter-read-result|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[p_request.request_id::text, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'RESTRICTED',
        v_reason, to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), NULL, NULL, NULL]::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, NULL::bytea, NULL::uuid, NULL::bytea, NULL::uuid, NULL::uuid,
      NULL::bytea, NULL::text, 'RESTRICTED'::text, v_reason, v_now, NULL::bigint, NULL::bigint, NULL::text, v_server_digest;
    RETURN;
  END IF;
  -- The only U5 call: complete nested envelope; exactly one determinate typed row or the transaction rolls back.
  FOR c IN SELECT * FROM freebyrd_event_ingress_normalization.capture_raw_ingress_v1(e) LOOP
    v_rows := v_rows + 1;
    v_u5 := c;
  END LOOP;
  IF v_rows <> 1 OR v_u5.request_id IS DISTINCT FROM p_request.request_id OR v_u5.recorded_at_utc IS NULL
     OR (v_u5.classification, v_u5.reason_code) NOT IN (('SUCCESS','RAW_RECORDED'),
       ('DUPLICATE_SUCCESS','CAPTURE_ALREADY_RECORDED'), ('RESTRICTED','SOURCE_KIND_NOT_EXECUTABLE'),
       ('RESTRICTED','SOURCE_DELIVERY_KEY_COLLISION'), ('REJECTED','IDEMPOTENCY_CONFLICT'),
       ('RESTRICTED','RAW_EVIDENCE_PUBLIC_PROHIBITED'), ('RESTRICTED','EVIDENCE_METADATA_COLLISION'))
     OR (v_u5.classification IN ('SUCCESS','DUPLICATE_SUCCESS')
       AND num_nulls(v_u5.lineage_id, v_u5.evidence_reference_id, v_u5.evidence_reference_digest, v_u5.lineage_state) > 0) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_U5_CAPTURE_RESULT_INDETERMINATE';
  END IF;
  v_obs := gen_random_uuid();
  IF v_u5.classification IN ('SUCCESS','DUPLICATE_SUCCESS') THEN
    v_state := 'SUBMITTED_TO_U5';
    o_next := v_cursor.next_sequence + 1; o_version := v_cursor.expected_version + 1; o_cursor_state := 'ACTIVE';
  ELSE
    v_state := 'RESTRICTED';
    o_next := v_cursor.next_sequence; o_version := v_cursor.expected_version; o_cursor_state := v_cursor.cursor_state;
  END IF;
  v_u5_digest := sha256(convert_to('freebyrd.u6.u5-capture-result|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_u5.request_id::text, v_u5.lineage_id::text, v_u5.evidence_reference_id::text,
      encode(v_u5.evidence_reference_digest,'hex'), v_u5.lineage_state, v_u5.classification, v_u5.reason_code,
      to_char(v_u5.recorded_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  v_obs_digest := sha256(convert_to('freebyrd.u6.adapter-source-observation|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text, v_obs::text, p_request.adapter_inbound_verification_id::text,
      encode(v_verification.verification_record_digest,'hex'), v_u5.lineage_id::text, v_u5.evidence_reference_id::text,
      encode(v_u5.evidence_reference_digest,'hex'), v_u5.lineage_state, v_u5.classification, v_u5.reason_code,
      to_char(v_u5.recorded_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), o_next::text, o_version::text,
      o_cursor_state]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  v_server_digest := sha256(convert_to('freebyrd.u6.adapter-read-result|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text, v_obs::text, encode(v_obs_digest,'hex'),
      p_request.adapter_inbound_verification_id::text, encode(v_verification.verification_record_digest,'hex'),
      v_u5.lineage_id::text, v_u5.evidence_reference_id::text, encode(v_u5.evidence_reference_digest,'hex'),
      v_u5.lineage_state, v_u5.classification, v_u5.reason_code,
      to_char(v_u5.recorded_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), o_next::text, o_version::text,
      o_cursor_state]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  BEGIN
    INSERT INTO freebyrd_provider_adapters.adapter_source_observation(adapter_source_observation_id,
      provider_connection_id, adapter_mapping_revision_id, adapter_read_cursor_id, adapter_inbound_verification_id,
      tenant_id, location_id, source_sequence, cursor_fence, raw_ingress_reference_id, raw_ingress_hash,
      observation_state, correlation_id, causation_id, observed_at_utc, request_id, idempotency_key, request_digest,
      raw_evidence_reference_id, raw_evidence_reference_digest, u5_lineage_state, u5_capture_result_digest,
      source_observation_digest)
    VALUES (v_obs, p_request.provider_connection_id, p_request.adapter_mapping_revision_id,
      p_request.adapter_read_cursor_id, p_request.adapter_inbound_verification_id, p_request.tenant_id,
      p_request.location_id, p_request.source_sequence, p_request.expected_cursor_version, v_u5.lineage_id,
      e.request_digest, v_state, p_request.correlation_id, p_request.causation_id, v_u5.recorded_at_utc,
      p_request.request_id, p_request.idempotency_key, v_digest, v_u5.evidence_reference_id,
      v_u5.evidence_reference_digest, v_u5.lineage_state, v_u5_digest, v_obs_digest);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_IDEMPOTENCY_CONFLICT';
  END;
  IF v_state = 'SUBMITTED_TO_U5' THEN
    UPDATE freebyrd_provider_adapters.adapter_read_cursor k
      SET next_sequence = o_next, expected_version = o_version, cursor_state = 'ACTIVE', updated_at_utc = v_now
      WHERE k.adapter_read_cursor_id = p_request.adapter_read_cursor_id
        AND k.expected_version = p_request.expected_cursor_version AND k.next_sequence = p_request.expected_next_sequence;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CURSOR_ADVANCE_FENCE_LOST';
    END IF;
  END IF;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U6_PROVIDER_ADAPTER_RUNTIME', 'U6_ADAPTER_SOURCE_OBSERVATION', v_obs,
    'U6_ADAPTER_READ_RESULT_SUBMITTED', v_u5.classification, p_request.correlation_id, p_request.causation_id,
    'u6-adapter-read-result:' || v_obs::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, v_obs, v_obs_digest, p_request.adapter_inbound_verification_id,
    v_verification.verification_record_digest, v_u5.lineage_id, v_u5.evidence_reference_id,
    v_u5.evidence_reference_digest, v_u5.lineage_state, v_u5.classification, v_u5.reason_code, v_u5.recorded_at_utc,
    o_next, o_version, o_cursor_state, v_server_digest;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_adapters.submit_adapter_read_result_v1(
  freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_adapters.submit_adapter_read_result_v1(freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1)
  IS 'U6 M403 runtime port (freebyrd.u6.adapter-read-result/1): consumes one durable VERIFIED record and the exact cursor fence, calls only U5 capture_raw_ingress_v1 with the complete nested envelope in the same transaction, returns its typed row verbatim; one observation, at most one cursor step and one audit; same-key replay.';

GRANT EXECUTE ON FUNCTION freebyrd_provider_adapters.read_adapter_registry_fact_v1(
  freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1) TO fb_provider_capability_health_definer;
GRANT EXECUTE ON FUNCTION freebyrd_provider_adapters.record_adapter_inbound_verification_v1(
  freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1) TO fb_provider_adapter_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_provider_adapters.submit_adapter_read_result_v1(
  freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1) TO fb_provider_adapter_runtime;
RESET ROLE;

SET ROLE fb_migration;
-- §4.6 sole non-owner path to the registry fact port: namespace + exact type usage for the health definer.
GRANT USAGE ON SCHEMA freebyrd_provider_adapters TO fb_provider_capability_health_definer;
GRANT USAGE ON TYPE freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1 TO fb_provider_capability_health_definer;
RESET ROLE;

SET ROLE fb_provider_capability_health_definer;

-- §4.4 immutable, non-settling reconciliation readback evidence.
CREATE FUNCTION freebyrd_provider_capability_health.record_reconciliation_readback_v1(
  p_request freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1
) RETURNS TABLE(request_id uuid, reconciliation_readback_id uuid, readback_record_digest bytea, readback_outcome text,
  classification text, reason_code text, recorded_at_utc timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_fact record;
  v_capability record;
  v_reason text;
  v_class text;
  v_id uuid;
  v_record_digest bytea;
  v_constraint text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.reconciliation-readback'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.causation_id,
       p_request.request_digest, p_request.provider_connection_id, p_request.expected_connection_digest,
       p_request.expected_connection_version, p_request.reconciliation_capability_id, p_request.readback_contract_name,
       p_request.readback_contract_version, p_request.capability_manifest_id, p_request.capability_manifest_digest,
       p_request.query_key_digest, p_request.result_digest, p_request.readback_outcome, p_request.observed_at_utc,
       p_request.local_fixture_digest, p_request.evidence_digest, p_request.expected_capability_version,
       p_request.freshness_deadline_utc) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INCOMPLETE';
  END IF;
  IF num_nonnulls(p_request.related_action_ref, p_request.related_ingress_ref, p_request.related_source_observation_ref) <> 1
     OR (p_request.related_action_ref IS NULL) <> (p_request.related_action_digest IS NULL)
     OR (p_request.related_ingress_ref IS NULL) <> (p_request.related_ingress_digest IS NULL)
     OR (p_request.related_source_observation_ref IS NULL) <> (p_request.related_source_observation_digest IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_READBACK_RELATED_REFERENCE_INVALID';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.expected_connection_digest) <> 32
     OR octet_length(p_request.capability_manifest_digest) <> 32 OR octet_length(p_request.query_key_digest) <> 32
     OR octet_length(p_request.result_digest) <> 32 OR octet_length(p_request.local_fixture_digest) <> 32
     OR octet_length(p_request.evidence_digest) <> 32
     OR coalesce(octet_length(p_request.related_action_digest), 32) <> 32
     OR coalesce(octet_length(p_request.related_ingress_digest), 32) <> 32
     OR coalesce(octet_length(p_request.related_source_observation_digest), 32) <> 32
     OR p_request.readback_outcome NOT IN ('FOUND','NOT_FOUND','UNAVAILABLE','STALE','CONTRADICTORY','UNKNOWN')
     OR p_request.expected_connection_version < 1 OR p_request.expected_capability_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.reconciliation-readback|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.provider_connection_id::text,
      encode(p_request.expected_connection_digest,'hex'), p_request.expected_connection_version::text,
      p_request.reconciliation_capability_id::text, p_request.readback_contract_name, p_request.readback_contract_version,
      p_request.capability_manifest_id::text, encode(p_request.capability_manifest_digest,'hex'),
      p_request.related_action_ref::text, encode(p_request.related_action_digest,'hex'),
      p_request.related_ingress_ref::text, encode(p_request.related_ingress_digest,'hex'),
      p_request.related_source_observation_ref::text, encode(p_request.related_source_observation_digest,'hex'),
      encode(p_request.query_key_digest,'hex'), encode(p_request.result_digest,'hex'), p_request.readback_outcome,
      to_char(p_request.observed_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      encode(p_request.local_fixture_digest,'hex'), encode(p_request.evidence_digest,'hex'),
      p_request.expected_capability_version::text,
      to_char(p_request.freshness_deadline_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u6-readback|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT b.request_id, b.reconciliation_readback_id, b.readback_record_digest, b.readback_outcome::text AS readback_outcome,
         b.recorded_at_utc, b.request_digest
    INTO v_existing FROM freebyrd_provider_capability_health.reconciliation_readback b
    WHERE b.tenant_id = p_request.tenant_id AND b.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.request_id, v_existing.reconciliation_readback_id, v_existing.readback_record_digest,
      v_existing.readback_outcome, CASE WHEN v_existing.readback_outcome = 'FOUND' THEN 'SUCCESS' ELSE 'RESTRICTED' END,
      'U6_READBACK_' || v_existing.readback_outcome, v_existing.recorded_at_utc;
    RETURN;
  END IF;
  -- Fresh N2 lifecycle fact, exact capability contract/effective interval, manifest binding, sealed fixture, freshness.
  SELECT * INTO v_fact FROM freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
    ROW('freebyrd.u6-provider-connection-lifecycle-fact-read/1', gen_random_uuid(), p_request.idempotency_key,
      p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
      p_request.request_id, p_request.provider_connection_id, p_request.expected_connection_digest,
      p_request.expected_connection_version)::freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1);
  SELECT rc.reconciliation_capability_id, rc.max_age_seconds INTO v_capability
    FROM freebyrd_provider_capability_health.reconciliation_capability rc
    JOIN freebyrd_provider_capability_health.capability_manifest m ON m.capability_manifest_id = rc.capability_manifest_id
    WHERE rc.reconciliation_capability_id = p_request.reconciliation_capability_id
      AND rc.capability_manifest_id = p_request.capability_manifest_id
      AND rc.readback_contract_name = p_request.readback_contract_name
      AND rc.readback_contract_version = p_request.readback_contract_version
      AND rc.capability_state = 'VALID'
      AND rc.effective_from_utc <= v_now AND (rc.effective_until_utc IS NULL OR rc.effective_until_utc > v_now)
      AND m.provider_connection_id = p_request.provider_connection_id
      AND m.descriptor_digest = p_request.capability_manifest_digest AND m.manifest_state <> 'REVOKED'
      AND m.effective_from_utc <= v_now AND (m.effective_until_utc IS NULL OR m.effective_until_utc > v_now);
  IF v_fact.connection_fact_class = 'REVOKED' THEN
    v_reason := 'U6_PROVIDER_CONNECTION_REVOKED';
  ELSIF v_fact.connection_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC' THEN
    v_reason := coalesce(v_fact.reason_code, 'U6_PROVIDER_CONNECTION_FACT_UNAVAILABLE');
  ELSIF v_capability.reconciliation_capability_id IS NULL THEN
    v_reason := 'U6_RECONCILIATION_CAPABILITY_UNAVAILABLE';
  ELSIF p_request.expected_capability_version <> 1 THEN
    v_reason := 'U6_RECONCILIATION_CAPABILITY_VERSION_MISMATCH';
  ELSIF p_request.local_fixture_digest <> sha256(convert_to('freebyrd.u6.m403.local-synthetic-readback-fixture/1','UTF8')) THEN
    v_reason := 'U6_LOCAL_FIXTURE_MISMATCH';
  ELSIF p_request.observed_at_utc > v_now OR p_request.freshness_deadline_utc <= v_now
     OR p_request.freshness_deadline_utc <= p_request.observed_at_utc
     OR v_now - p_request.observed_at_utc > make_interval(secs => v_capability.max_age_seconds) THEN
    v_reason := 'U6_READBACK_FACT_STALE';
  END IF;
  IF v_reason IS NOT NULL THEN
    -- Precondition failure: restrictive reply only; no row and no audit.
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, NULL::bytea, p_request.readback_outcome, 'RESTRICTED'::text,
      v_reason, v_now;
    RETURN;
  END IF;
  v_class := CASE WHEN p_request.readback_outcome = 'FOUND' THEN 'SUCCESS' ELSE 'RESTRICTED' END;
  v_id := gen_random_uuid();
  v_record_digest := sha256(convert_to('freebyrd.u6.reconciliation-readback|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text, v_id::text, p_request.readback_outcome, v_class,
      'U6_READBACK_' || p_request.readback_outcome,
      to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  BEGIN
    INSERT INTO freebyrd_provider_capability_health.reconciliation_readback(reconciliation_readback_id,
      reconciliation_capability_id, tenant_id, location_id, related_action_ref, related_action_digest,
      related_ingress_ref, related_ingress_digest, related_source_observation_ref, related_source_observation_digest,
      query_key_digest, readback_outcome, result_digest, observed_at_utc, recorded_at_utc, correlation_id, causation_id,
      request_id, idempotency_key, request_digest, readback_record_digest)
    VALUES (v_id, p_request.reconciliation_capability_id, p_request.tenant_id, p_request.location_id,
      p_request.related_action_ref, p_request.related_action_digest, p_request.related_ingress_ref,
      p_request.related_ingress_digest, p_request.related_source_observation_ref,
      p_request.related_source_observation_digest, p_request.query_key_digest, p_request.readback_outcome,
      p_request.result_digest, p_request.observed_at_utc, v_now, p_request.correlation_id, p_request.causation_id,
      p_request.request_id, p_request.idempotency_key, v_digest, v_record_digest);
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'reconciliation_readback_result_unique' THEN
      RETURN QUERY SELECT p_request.request_id, NULL::uuid, NULL::bytea, p_request.readback_outcome, 'RESTRICTED'::text,
        'U6_READBACK_RESULT_ALREADY_RECORDED'::text, v_now;
      RETURN;
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_IDEMPOTENCY_CONFLICT';
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U6_VERIFICATION_RUNTIME', 'U6_RECONCILIATION_READBACK', v_id,
    'U6_RECONCILIATION_READBACK_RECORDED', v_class, p_request.correlation_id, p_request.causation_id,
    'u6-readback:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, v_id, v_record_digest, p_request.readback_outcome, v_class,
    'U6_READBACK_' || p_request.readback_outcome, v_now;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_capability_health.record_reconciliation_readback_v1(
  freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_capability_health.record_reconciliation_readback_v1(freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1)
  IS 'U6 M403 runtime port (freebyrd.u6.reconciliation-readback/1): one immutable readback row and one audit after fresh N2 and exact capability checks; FOUND is evidence only and never settles, resolves, advances or closes anything.';

-- §4.5 pure server-derived restrictive U4 capability fact (no write, audit, replay cache or transition).
CREATE FUNCTION freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1(
  p_request freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1
) RETURNS TABLE(request_id uuid, server_read_at_utc timestamptz, action_id uuid, action_intent_digest bytea,
  provider_connection_id uuid, connection_lifecycle_fact_digest bytea, adapter_registry_fact_digest bytea,
  capability_manifest_id uuid, capability_descriptor_digest bytea, capability_certification_id uuid,
  certification_evidence_digest bytea, capability_health_observation_id uuid, health_evidence_digest bytea,
  freshness_deadline_utc timestamptz, reconciliation_readback_id uuid, readback_result_digest bytea, fact_class text,
  reason_code text, result_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_capability_health, freebyrd_provider_adapters, freebyrd_control, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_fact record;
  v_registry_request freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1;
  v_registry record;
  v_manifest record;
  v_certification record;
  v_health record;
  v_readback record;
  v_class text;
  v_reason text;
  v_registry_digest bytea;
  v_result bytea;
  o_manifest uuid; o_descriptor bytea; o_certification uuid; o_cert_evidence bytea; o_health uuid;
  o_health_evidence bytea; o_deadline timestamptz; o_readback uuid; o_readback_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6-u4-capability-fact-read'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_id, p_request.correlation_id, p_request.causation_id, p_request.request_digest,
       p_request.action_id, p_request.action_intent_digest, p_request.u6_capability_reference_id,
       p_request.u6_capability_reference_digest, p_request.provider_connection_id, p_request.expected_connection_digest,
       p_request.expected_connection_version, p_request.expected_adapter_registry_id,
       p_request.expected_adapter_implementation_digest, p_request.capability_manifest_id,
       p_request.capability_descriptor_digest, p_request.target_digest, p_request.capability_certification_id,
       p_request.certification_evidence_digest, p_request.required_freshness_deadline_utc, p_request.local_profile_code,
       p_request.local_profile_digest) > 0
     OR (p_request.reconciliation_readback_id IS NULL) <> (p_request.readback_result_digest IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.action_intent_digest) <> 32
     OR octet_length(p_request.u6_capability_reference_digest) <> 32 OR octet_length(p_request.expected_connection_digest) <> 32
     OR octet_length(p_request.expected_adapter_implementation_digest) <> 32
     OR octet_length(p_request.capability_descriptor_digest) <> 32 OR octet_length(p_request.target_digest) <> 32
     OR octet_length(p_request.certification_evidence_digest) <> 32 OR octet_length(p_request.local_profile_digest) <> 32
     OR coalesce(octet_length(p_request.readback_result_digest), 32) <> 32
     OR p_request.expected_connection_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6-u4-capability-fact-read|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_id::text, p_request.correlation_id::text, p_request.causation_id::text,
      p_request.action_id::text, encode(p_request.action_intent_digest,'hex'),
      p_request.u6_capability_reference_id::text, encode(p_request.u6_capability_reference_digest,'hex'),
      p_request.provider_connection_id::text, encode(p_request.expected_connection_digest,'hex'),
      p_request.expected_connection_version::text, p_request.expected_adapter_registry_id::text,
      encode(p_request.expected_adapter_implementation_digest,'hex'), p_request.capability_manifest_id::text,
      encode(p_request.capability_descriptor_digest,'hex'), encode(p_request.target_digest,'hex'),
      p_request.capability_certification_id::text, encode(p_request.certification_evidence_digest,'hex'),
      p_request.reconciliation_readback_id::text, encode(p_request.readback_result_digest,'hex'),
      to_char(p_request.required_freshness_deadline_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.local_profile_code, encode(p_request.local_profile_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  -- 1. Fresh N2 connection fact.
  SELECT * INTO v_fact FROM freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
    ROW('freebyrd.u6-provider-connection-lifecycle-fact-read/1', gen_random_uuid(), p_request.idempotency_key,
      p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
      p_request.request_id, p_request.provider_connection_id, p_request.expected_connection_digest,
      p_request.expected_connection_version)::freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1);
  IF v_fact.connection_fact_class = 'REVOKED' THEN
    v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_REVOKED';
  ELSIF v_fact.connection_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC' THEN
    IF v_fact.reason_code IN ('U6_CONNECTION_SUSPENDED','U6_CONNECTION_STATE_UNEXPECTED') THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_fact.reason_code = 'U6_CONNECTION_NOT_LOCAL_SYNTHETIC' THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNSUPPORTED';
    ELSE
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    END IF;
  ELSIF v_fact.adapter_registry_id IS DISTINCT FROM p_request.expected_adapter_registry_id THEN
    v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
  END IF;
  -- 2. Registry fact through the sole typed port, keyed only by N2's server-returned registry UUID.
  IF v_class IS NULL THEN
    v_registry_request := ROW('freebyrd.u6.adapter-registry-fact-read', '1', gen_random_uuid(), p_request.idempotency_key,
      p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
      p_request.request_id, NULL::bytea, v_fact.adapter_registry_id,
      p_request.expected_adapter_implementation_digest)::freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1;
    v_registry_request.request_digest := sha256(convert_to('freebyrd.u6.adapter-registry-fact-read|1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[v_registry_request.contract_name, v_registry_request.contract_version,
        v_registry_request.request_id::text, v_registry_request.idempotency_key::text, v_registry_request.tenant_id::text,
        v_registry_request.location_id::text, v_registry_request.scope_kind, v_registry_request.principal_id::text,
        v_registry_request.correlation_id::text, v_registry_request.causation_id::text,
        v_registry_request.adapter_registry_id::text,
        encode(v_registry_request.expected_implementation_digest,'hex')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
    SELECT * INTO v_registry FROM freebyrd_provider_adapters.read_adapter_registry_fact_v1(v_registry_request);
    v_registry_digest := v_registry.registry_fact_digest;
    IF v_registry.registry_fact_class = 'REVOKED' THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_REVOKED';
    ELSIF v_registry.registry_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC' THEN
      IF v_registry.reason_code = 'U6_ADAPTER_REGISTRY_NOT_LOCAL_SYNTHETIC' THEN
        v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNSUPPORTED';
      ELSIF v_registry.reason_code = 'U6_ADAPTER_IMPLEMENTATION_DIGEST_MISMATCH' THEN
        v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
      ELSE
        v_class := 'UNKNOWN'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
      END IF;
    END IF;
  END IF;
  -- 3. Profile and the declared U6 capability reference (the exact capability manifest).
  IF v_class IS NULL AND (p_request.local_profile_code <> 'U6_LOCAL_SYNTHETIC_CAPABILITY_PROFILE_V1'
     OR p_request.local_profile_digest <> sha256(convert_to('freebyrd.u6.m403.local-synthetic-capability-profile/1','UTF8'))) THEN
    v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNSUPPORTED';
  END IF;
  IF v_class IS NULL AND (p_request.u6_capability_reference_id <> p_request.capability_manifest_id
     OR p_request.u6_capability_reference_digest <> p_request.capability_descriptor_digest) THEN
    v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
  END IF;
  -- 4. Exact effective target manifest.
  IF v_class IS NULL THEN
    SELECT m.capability_manifest_id, m.descriptor_digest, m.manifest_state::text AS manifest_state,
           m.effective_from_utc, m.effective_until_utc
      INTO v_manifest FROM freebyrd_provider_capability_health.capability_manifest m
      WHERE m.capability_manifest_id = p_request.capability_manifest_id
        AND m.provider_connection_id = p_request.provider_connection_id
        AND m.descriptor_digest = p_request.capability_descriptor_digest AND m.target_digest = p_request.target_digest;
    IF NOT FOUND THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_manifest.manifest_state = 'REVOKED' THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_REVOKED';
    ELSIF v_manifest.effective_from_utc > v_now THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_manifest.effective_until_utc IS NOT NULL AND v_manifest.effective_until_utc <= v_now THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_STALE';
    END IF;
  END IF;
  -- 5. No effective connection/capability revocation.
  IF v_class IS NULL AND EXISTS (SELECT 1 FROM freebyrd_provider_capability_health.capability_revocation r
      WHERE r.provider_connection_id = p_request.provider_connection_id
        AND (r.capability_manifest_id IS NULL OR r.capability_manifest_id = p_request.capability_manifest_id)
        AND r.effective_at_utc <= v_now) THEN
    v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_REVOKED';
  END IF;
  -- 6. Valid unexpired exact certification.
  IF v_class IS NULL THEN
    SELECT c.capability_certification_id, c.evidence_digest, c.certification_status::text AS certification_status,
           c.effective_from_utc, c.expires_at_utc
      INTO v_certification FROM freebyrd_provider_capability_health.capability_certification c
      WHERE c.capability_certification_id = p_request.capability_certification_id
        AND c.capability_manifest_id = p_request.capability_manifest_id
        AND c.evidence_digest = p_request.certification_evidence_digest;
    IF NOT FOUND THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_certification.certification_status = 'REVOKED' THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_REVOKED';
    ELSIF v_certification.certification_status = 'UNSUPPORTED' THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNSUPPORTED';
    ELSIF v_certification.certification_status = 'UNKNOWN' THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_certification.certification_status = 'EXPIRED' OR v_certification.expires_at_utc <= v_now THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_STALE';
    ELSIF v_certification.certification_status <> 'VALID' OR v_certification.effective_from_utc > v_now THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    END IF;
  END IF;
  -- 7. Latest health observation must be HEALTHY and fresh through the required deadline.
  IF v_class IS NULL THEN
    SELECT h.capability_health_observation_id, h.evidence_digest, h.health_state::text AS health_state,
           h.freshness_deadline_utc
      INTO v_health FROM freebyrd_provider_capability_health.capability_health_observation h
      WHERE h.provider_connection_id = p_request.provider_connection_id
        AND h.capability_manifest_id = p_request.capability_manifest_id
      ORDER BY h.recorded_at_utc DESC, h.capability_health_observation_id DESC LIMIT 1;
    IF NOT FOUND THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_health.health_state = 'UNKNOWN' THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_health.health_state = 'STALE' OR v_health.freshness_deadline_utc <= v_now
       OR v_health.freshness_deadline_utc < p_request.required_freshness_deadline_utc THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_STALE';
    ELSIF v_health.health_state <> 'HEALTHY' THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    END IF;
  END IF;
  -- 8. Optional readback: exact, FOUND, within the capability max age.
  IF v_class IS NULL AND p_request.reconciliation_readback_id IS NOT NULL THEN
    SELECT b.reconciliation_readback_id, b.result_digest, b.readback_outcome::text AS readback_outcome,
           (v_now - b.observed_at_utc) <= make_interval(secs => rc.max_age_seconds) AS fresh
      INTO v_readback FROM freebyrd_provider_capability_health.reconciliation_readback b
      JOIN freebyrd_provider_capability_health.reconciliation_capability rc
        ON rc.reconciliation_capability_id = b.reconciliation_capability_id
      WHERE b.reconciliation_readback_id = p_request.reconciliation_readback_id
        AND b.result_digest = p_request.readback_result_digest
        AND rc.capability_manifest_id = p_request.capability_manifest_id;
    IF NOT FOUND THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_readback.readback_outcome = 'STALE' OR NOT v_readback.fresh THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_STALE';
    ELSIF v_readback.readback_outcome = 'UNKNOWN' THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    ELSIF v_readback.readback_outcome <> 'FOUND' THEN
      v_class := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
    END IF;
  END IF;
  IF v_class IS NULL THEN
    v_class := 'LOCAL_CAPABILITY_ELIGIBLE'; v_reason := 'U6_LOCAL_CAPABILITY_ELIGIBLE';
    o_manifest := v_manifest.capability_manifest_id; o_descriptor := v_manifest.descriptor_digest;
    o_certification := v_certification.capability_certification_id; o_cert_evidence := v_certification.evidence_digest;
    o_health := v_health.capability_health_observation_id; o_health_evidence := v_health.evidence_digest;
    o_deadline := v_health.freshness_deadline_utc;
    IF p_request.reconciliation_readback_id IS NOT NULL THEN
      o_readback := v_readback.reconciliation_readback_id; o_readback_digest := v_readback.result_digest;
    END IF;
  END IF;
  v_result := sha256(convert_to('freebyrd.u6-u4-capability-fact-read|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text, to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.action_id::text, encode(p_request.action_intent_digest,'hex'), p_request.provider_connection_id::text,
      encode(v_fact.lifecycle_fact_digest,'hex'), encode(v_registry_digest,'hex'), o_manifest::text,
      encode(o_descriptor,'hex'), o_certification::text, encode(o_cert_evidence,'hex'), o_health::text,
      encode(o_health_evidence,'hex'), to_char(o_deadline AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      o_readback::text, encode(o_readback_digest,'hex'), v_class, v_reason]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  RETURN QUERY SELECT p_request.request_id, v_now, p_request.action_id, p_request.action_intent_digest,
    p_request.provider_connection_id, v_fact.lifecycle_fact_digest, v_registry_digest, o_manifest, o_descriptor,
    o_certification, o_cert_evidence, o_health, o_health_evidence, o_deadline, o_readback, o_readback_digest, v_class,
    v_reason, v_result;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1(
  freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1(freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1)
  IS 'U6 M403 runtime port (freebyrd.u6-u4-capability-fact-read/1): pure server-derived LOCAL_CAPABILITY_ELIGIBLE|BLOCKED|UNKNOWN from fresh N2 plus read_adapter_registry_fact_v1 keyed by N2 registry; restrictive recheck input only, never action authority; no write or audit.';

GRANT EXECUTE ON FUNCTION freebyrd_provider_capability_health.record_reconciliation_readback_v1(
  freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1) TO fb_verification;
GRANT EXECUTE ON FUNCTION freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1(
  freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1) TO fb_action_ledger_delivery_definer;
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_provider_adapters FROM fb_provider_adapters_definer;
REVOKE CREATE ON SCHEMA freebyrd_provider_capability_health FROM fb_provider_capability_health_definer;
-- §5 namespace/type usage for the literal runtime grantees (namespace-only; no relation access).
GRANT USAGE ON SCHEMA freebyrd_provider_adapters TO fb_provider_adapter_runtime;
GRANT USAGE ON TYPE freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1,
  freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1 TO fb_provider_adapter_runtime;
GRANT USAGE ON SCHEMA freebyrd_provider_capability_health TO fb_verification, fb_action_ledger_delivery_definer;
GRANT USAGE ON TYPE freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1 TO fb_verification;
GRANT USAGE ON TYPE freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1 TO fb_action_ledger_delivery_definer;
INSERT INTO freebyrd_provider_capability_health.unit6_foundation_migration_metadata(migration_id, module_owner, purpose,
  schema_version, forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010403', 'provider-adapters+provider-capability-health',
  'Unit 6 M403: four closed runtime ports, the internal adapter-registry fact port, M403-owned replay columns, FORCE-RLS owner policies, exact ACLs and fail-closed catalog assertions. LOCAL_SYNTHETIC_NO_EFFECT.', 1,
  'Assert M401/M402 and the M304 capture predecessor; additive columns/constraints/policies/types/functions only; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable local/synthetic database only.',
  'Additive only; no M401/M402 catalog object altered; M403 issues no U5 grant.',
  'Destroy the run-owned database and reapply Units 2-5, M401, M402, then M403 (discard-and-reapply; never a production rollback).',
  'db/verification/unit6-m403-verification.sql', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;

-- §5/§8.6 fail-closed M403 catalog assertions (pre-existing predecessor objects unchanged; only enumerated additions).
DO $$
DECLARE
  v_bad text;
  v_schemas text[] := ARRAY['freebyrd_provider_capability_health','freebyrd_provider_adapters'];
  v_runtimes text[] := ARRAY['fb_ingress_runtime','fb_event_ingress_query_runtime','fb_evidence_access_audit_runtime',
    'fb_provider_capability_setup_runtime','fb_provider_adapter_runtime'];
  v_m403_callers text[] := ARRAY['fb_provider_adapter_runtime','fb_verification','fb_action_ledger_delivery_definer'];
  v_sp_verify text := 'search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_submit text := 'search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_registry text := 'search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_control, pg_temp';
  v_sp_readback text := 'search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_u4 text := 'search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_provider_adapters, freebyrd_control, pg_temp';
  v_sp_health text := 'search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_n2 text := 'search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, pg_temp';
  v_sp_xwalk text := 'search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_bind text := 'search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, pg_temp';
BEGIN
  -- 1. Exactly eleven Unit 6 callables: six accepted foundation functions, four M403 runtime ports, one internal port.
  CREATE TEMP TABLE fb_u6_m403_expected_fn(fn text, arg text, owner text, sp text, grantees text) ON COMMIT DROP;
  INSERT INTO fb_u6_m403_expected_fn VALUES
    ('freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1','freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1','fb_provider_capability_health_definer',v_sp_n2,'fb_provider_adapters_definer'),
    ('freebyrd_provider_capability_health.register_provider_connection_v1','freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1','fb_provider_capability_health_definer',v_sp_health,'fb_provider_capability_setup_runtime'),
    ('freebyrd_provider_capability_health.record_synthetic_capability_snapshot_v1','freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1','fb_provider_capability_health_definer',v_sp_health,'fb_provider_capability_setup_runtime'),
    ('freebyrd_provider_capability_health.revoke_provider_connection_v1','freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1','fb_provider_capability_health_definer',v_sp_health,'fb_provider_capability_setup_runtime'),
    ('freebyrd_provider_adapters.register_provider_crosswalk_v1','freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1','fb_provider_adapters_definer',v_sp_xwalk,''),
    ('freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1','freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1','fb_provider_adapters_definer',v_sp_bind,'fb_event_ingress_normalization_definer'),
    ('freebyrd_provider_adapters.record_adapter_inbound_verification_v1','freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1','fb_provider_adapters_definer',v_sp_verify,'fb_provider_adapter_runtime'),
    ('freebyrd_provider_adapters.submit_adapter_read_result_v1','freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1','fb_provider_adapters_definer',v_sp_submit,'fb_provider_adapter_runtime'),
    ('freebyrd_provider_adapters.read_adapter_registry_fact_v1','freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1','fb_provider_adapters_definer',v_sp_registry,'fb_provider_capability_health_definer'),
    ('freebyrd_provider_capability_health.record_reconciliation_readback_v1','freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1','fb_provider_capability_health_definer',v_sp_readback,'fb_verification'),
    ('freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1','freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1','fb_provider_capability_health_definer',v_sp_u4,'fb_action_ledger_delivery_definer');
  SELECT string_agg(x, '; ') INTO v_bad FROM (
    SELECT n.nspname || '.' || p.proname AS x FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = ANY (v_schemas)
    EXCEPT SELECT fn FROM fb_u6_m403_expected_fn
    UNION ALL
    SELECT e.fn || ':missing_or_overloaded' FROM fb_u6_m403_expected_fn e
      WHERE (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname || '.' || p.proname = e.fn) <> 1
  ) s;
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                           WHERE n.nspname = ANY (v_schemas)) <> 11 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_FUNCTION_ROSTER', DETAIL=v_bad;
  END IF;
  SELECT string_agg(e.fn, '; ') INTO v_bad
    FROM fb_u6_m403_expected_fn e
    JOIN pg_proc p ON (SELECT n.nspname FROM pg_namespace n WHERE n.oid = p.pronamespace) || '.' || p.proname = e.fn
    WHERE pg_get_userbyid(p.proowner) <> e.owner OR NOT p.prosecdef OR p.prokind <> 'f'
       OR p.proconfig IS DISTINCT FROM ARRAY[e.sp] OR p.pronargs <> 1 OR p.pronargdefaults <> 0
       OR p.provariadic <> 0 OR p.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
       OR p.proargtypes[0] <> e.arg::regtype
       OR coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
                      FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner), '') <> e.grantees
       OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 OR a.is_grantable OR a.privilege_type <> 'EXECUTE')
       OR p.proacl IS NULL
       OR obj_description(p.oid, 'pg_proc') IS NULL;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_FUNCTION_ACL', DETAIL=v_bad;
  END IF;

  -- 2. U5 capture grantees exactly as M304 (M403 issues no U5 grant); no adapter-runtime U5 path.
  IF (SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
        FROM pg_proc p, aclexplode(p.proacl) a
        WHERE p.oid = 'freebyrd_event_ingress_normalization.capture_raw_ingress_v1(freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1)'::regprocedure
          AND a.grantee <> p.proowner) <> 'fb_ingress_runtime,fb_provider_adapters_definer'
     OR has_schema_privilege('fb_provider_adapter_runtime', 'freebyrd_event_ingress_normalization', 'USAGE')
     OR has_type_privilege('fb_provider_adapter_runtime', 'freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1', 'USAGE') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_U5_GRANT_DRIFT';
  END IF;

  -- 3. Tables: RLS enabled+forced, owner fb_migration; no PUBLIC, grant option or runtime/caller relation privilege.
  SELECT string_agg(n.nspname || '.' || c.relname, '; ') INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p') AND n.nspname = ANY (v_schemas)
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'fb_migration'
           OR EXISTS (SELECT 1 FROM aclexplode(c.relacl) a
                      WHERE a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_runtimes || v_m403_callers))
           OR EXISTS (SELECT 1 FROM pg_attribute at, aclexplode(at.attacl) a
                      WHERE at.attrelid = c.oid AND at.attacl IS NOT NULL
                        AND (a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_runtimes || v_m403_callers))));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_TABLE_ACL_RLS', DETAIL=v_bad;
  END IF;

  -- 4. Exact relation privilege roster for the U6 relations (table-level and column-level).
  SELECT string_agg(x, '; ') INTO v_bad FROM (
    (SELECT c.relname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type AS x
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
       WHERE c.relkind = 'r' AND n.nspname = ANY (v_schemas) AND a.grantee <> c.relowner
     UNION ALL
     SELECT c.relname || '.' || at.attname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute at ON at.attrelid = c.oid,
         aclexplode(at.attacl) a
       WHERE c.relkind = 'r' AND n.nspname = ANY (v_schemas) AND at.attacl IS NOT NULL AND a.grantee <> c.relowner)
    EXCEPT
    SELECT * FROM (VALUES
      ('adapter_registry:fb_provider_adapters_definer:SELECT'),
      ('provider_connection:fb_provider_capability_health_definer:INSERT'),
      ('provider_connection.provider_connection_id:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.tenant_id:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.location_id:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.scope_kind:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.adapter_registry_id:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.connection_kind:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.connection_lifecycle:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.connection_configuration_digest:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.connection_version:fb_provider_capability_health_definer:SELECT'),
      ('provider_connection.connection_lifecycle:fb_provider_capability_health_definer:UPDATE'),
      ('provider_connection.connection_version:fb_provider_capability_health_definer:UPDATE'),
      ('provider_connection.changed_at_utc:fb_provider_capability_health_definer:UPDATE'),
      ('capability_manifest:fb_provider_capability_health_definer:SELECT'),
      ('capability_health_observation:fb_provider_capability_health_definer:SELECT'),
      ('capability_health_observation:fb_provider_capability_health_definer:INSERT'),
      ('capability_revocation:fb_provider_capability_health_definer:SELECT'),
      ('capability_revocation:fb_provider_capability_health_definer:INSERT'),
      ('capability_certification:fb_provider_capability_health_definer:SELECT'),
      ('reconciliation_capability:fb_provider_capability_health_definer:SELECT'),
      ('reconciliation_readback:fb_provider_capability_health_definer:SELECT'),
      ('reconciliation_readback:fb_provider_capability_health_definer:INSERT'),
      ('adapter_mapping_revision:fb_provider_adapters_definer:SELECT'),
      ('provider_entity_crosswalk:fb_provider_adapters_definer:SELECT'),
      ('provider_entity_crosswalk:fb_provider_adapters_definer:INSERT'),
      ('adapter_read_cursor:fb_provider_adapters_definer:SELECT'),
      ('adapter_read_cursor.next_sequence:fb_provider_adapters_definer:UPDATE'),
      ('adapter_read_cursor.expected_version:fb_provider_adapters_definer:UPDATE'),
      ('adapter_read_cursor.cursor_state:fb_provider_adapters_definer:UPDATE'),
      ('adapter_read_cursor.lease_generation:fb_provider_adapters_definer:UPDATE'),
      ('adapter_read_cursor.lease_token_hash:fb_provider_adapters_definer:UPDATE'),
      ('adapter_read_cursor.lease_expires_at_utc:fb_provider_adapters_definer:UPDATE'),
      ('adapter_read_cursor.updated_at_utc:fb_provider_adapters_definer:UPDATE'),
      ('adapter_inbound_verification:fb_provider_adapters_definer:SELECT'),
      ('adapter_inbound_verification:fb_provider_adapters_definer:INSERT'),
      ('adapter_source_observation:fb_provider_adapters_definer:SELECT'),
      ('adapter_source_observation:fb_provider_adapters_definer:INSERT')) v(x)
  ) s;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_RELATION_PRIVILEGE_ROSTER', DETAIL=v_bad;
  END IF;
  -- Cross-module negatives: no health-definer adapter relation privilege; no adapters-definer health relation privilege.
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind = 'r' AND n.nspname = 'freebyrd_provider_adapters'
               AND (has_table_privilege('fb_provider_capability_health_definer', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                    OR has_any_column_privilege('fb_provider_capability_health_definer', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')))
     OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind = 'r' AND n.nspname = 'freebyrd_provider_capability_health'
               AND (has_table_privilege('fb_provider_adapters_definer', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                    OR has_any_column_privilege('fb_provider_adapters_definer', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_CROSS_MODULE_RELATION';
  END IF;

  -- 5. Exact owner policies on the M403 relations.
  SELECT string_agg(x, '; ') INTO v_bad FROM (
    (SELECT c.relname || ':' || pol.polname || ':' || pol.polcmd::text || ':' ||
            (SELECT string_agg(pg_get_userbyid(r), ',' ORDER BY pg_get_userbyid(r)) FROM unnest(pol.polroles) r) AS x
       FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = ANY (v_schemas) AND pol.polname LIKE 'u6\_m403\_%')
    EXCEPT SELECT * FROM (VALUES
      ('adapter_read_cursor:u6_m403_adapter_read_cursor_adapters_definer_scope:*:fb_provider_adapters_definer'),
      ('adapter_inbound_verification:u6_m403_adapter_inbound_verification_adapters_definer_scope:*:fb_provider_adapters_definer'),
      ('adapter_source_observation:u6_m403_adapter_source_observation_adapters_definer_scope:*:fb_provider_adapters_definer'),
      ('reconciliation_readback:u6_m403_reconciliation_readback_health_definer_scope:*:fb_provider_capability_health_definer'),
      ('capability_certification:u6_m403_capability_certification_health_definer_read:r:fb_provider_capability_health_definer'),
      ('reconciliation_capability:u6_m403_reconciliation_capability_health_definer_read:r:fb_provider_capability_health_definer')) v(x)
  ) s;
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid
                           JOIN pg_namespace n ON n.oid = c.relnamespace
                           WHERE n.nspname = ANY (v_schemas) AND pol.polname LIKE 'u6\_m403\_%') <> 6
     OR (SELECT count(*) FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ANY (v_schemas)) <> 14 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_POLICIES', DETAIL=v_bad;
  END IF;

  -- 6. M402 observation-state check unchanged; M403 acknowledgement check present.
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
        WHERE conrelid = 'freebyrd_provider_adapters.adapter_source_observation'::regclass
          AND conname = 'adapter_source_observation_observation_state_check')
     IS DISTINCT FROM 'CHECK (((observation_state)::text = ANY ((ARRAY[''CAPTURED''::character varying, ''SUBMITTED_TO_U5''::character varying, ''DUPLICATE''::character varying, ''QUARANTINED''::character varying, ''RESTRICTED''::character varying])::text[])))'
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'adapter_source_observation_m403_u5_ack_ck'
        AND conrelid = 'freebyrd_provider_adapters.adapter_source_observation'::regclass) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_OBSERVATION_STATE_CHECK';
  END IF;

  -- 7. No CREATE for U6 definers, runtimes, M403 callers or PUBLIC on any freebyrd schema; no schema grant option; exact schema USAGE.
  SELECT string_agg(n.nspname || ':' || pg_get_userbyid(a.grantee), '; ') INTO v_bad
    FROM pg_namespace n, aclexplode(n.nspacl) a
    WHERE n.nspname LIKE 'freebyrd%'
      AND ((a.privilege_type = 'CREATE' AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) = ANY (v_runtimes || v_m403_callers
             || ARRAY['fb_provider_capability_health_definer','fb_provider_adapters_definer'])))
           OR (a.is_grantable AND n.nspname = ANY (v_schemas)));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_SCHEMA_CREATE', DETAIL=v_bad;
  END IF;
  IF (SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type, ',' ORDER BY pg_get_userbyid(a.grantee))
        FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = 'freebyrd_provider_capability_health' AND a.grantee <> n.nspowner)
       <> 'fb_action_ledger_delivery_definer=USAGE,fb_provider_adapters_definer=USAGE,fb_provider_capability_health_definer=USAGE,fb_provider_capability_setup_runtime=USAGE,fb_verification=USAGE'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type, ',' ORDER BY pg_get_userbyid(a.grantee))
        FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = 'freebyrd_provider_adapters' AND a.grantee <> n.nspowner)
       <> 'fb_event_ingress_normalization_definer=USAGE,fb_provider_adapter_runtime=USAGE,fb_provider_adapters_definer=USAGE,fb_provider_capability_health_definer=USAGE' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_SCHEMA_USAGE';
  END IF;

  -- 8. Exact M403 type USAGE grantees; no PUBLIC or grant option on any U6 type; comments present.
  SELECT string_agg(x, '; ') INTO v_bad FROM (
    (SELECT t.typname || ':' || coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
        FROM aclexplode(t.typacl) a WHERE a.grantee <> t.typowner), '') AS x
       FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = ANY (v_schemas) AND t.typtype = 'c' AND t.typname LIKE 'fb\_u6\_%' AND t.typrelid IN (
         SELECT c.oid FROM pg_class c WHERE c.relkind = 'c'))
    EXCEPT SELECT * FROM (VALUES
      ('fb_u6_provider_connection_registration_request_v1:fb_provider_capability_health_definer,fb_provider_capability_setup_runtime'),
      ('fb_u6_synthetic_capability_snapshot_request_v1:fb_provider_capability_health_definer,fb_provider_capability_setup_runtime'),
      ('fb_u6_provider_connection_revocation_request_v1:fb_provider_capability_health_definer,fb_provider_capability_setup_runtime'),
      ('fb_u6_provider_connection_lifecycle_fact_read_request_v1:fb_provider_adapters_definer,fb_provider_capability_health_definer'),
      ('fb_u6_provider_crosswalk_registration_request_v1:fb_provider_adapters_definer'),
      ('fb_u6_provider_entity_crosswalk_binding_read_request_v1:fb_event_ingress_normalization_definer,fb_provider_adapters_definer'),
      ('fb_u6_adapter_inbound_verification_request_v1:fb_provider_adapter_runtime,fb_provider_adapters_definer'),
      ('fb_u6_adapter_read_result_request_v1:fb_provider_adapter_runtime,fb_provider_adapters_definer'),
      ('fb_u6_adapter_registry_fact_read_request_v1:fb_provider_adapters_definer,fb_provider_capability_health_definer'),
      ('fb_u6_reconciliation_readback_request_v1:fb_provider_capability_health_definer,fb_verification'),
      ('fb_u6_u4_capability_fact_read_request_v1:fb_action_ledger_delivery_definer,fb_provider_capability_health_definer')) v(x)
  ) s;
  IF v_bad IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                WHERE n.nspname = ANY (v_schemas) AND t.typname LIKE 'fb\_u6\_%' AND t.typtype = 'c'
                  AND (t.typacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(t.typacl) a WHERE a.grantee = 0 OR a.is_grantable)))
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1',
                  'freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1',
                  'freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1',
                  'freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1',
                  'freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1']) ty
                WHERE obj_description(ty::regtype::oid, 'pg_type') IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_TYPE_ACL', DETAIL=v_bad;
  END IF;

  -- 9. Role attributes/memberships of every U6 and M403 grantee role unchanged.
  IF EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = ANY (v_runtimes || ARRAY['fb_provider_capability_health_definer','fb_provider_adapters_definer'])
             AND (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolinherit))
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE pg_get_userbyid(m.member) = ANY (v_runtimes ||
                ARRAY['fb_provider_capability_health_definer','fb_provider_adapters_definer']))
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE pg_get_userbyid(m.roleid) = 'fb_provider_adapter_runtime') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_M403_ASSERT_ROLE_ATTRIBUTES';
  END IF;
END $$;
