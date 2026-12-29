-- up migration
-- unit6_control: migration_id=202610010402; module_owner=provider-adapters+provider-capability-health; schema_version=1; purpose=immutable crosswalk/mapping, inert cursor/inbound/observation/readback relations (D4), owner-only crosswalk registration and the sole U5 binding read.
-- unit6_control: forward_plan=assert M401; create the six D4 relations; create register_provider_crosswalk_v1 (owner-only) and read_provider_entity_crosswalk_binding_v1 (sole grantee fb_event_ingress_normalization_definer), both revalidating through N2; no M403 callable or runtime grant.
-- unit6_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit6_control: compatibility=additive only; frozen Unit 1-4 and M301/M401 objects unchanged; the adapter definer receives no capability-health relation privilege (N2 Option B).
-- unit6_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit6_control: local_recovery=discard synthetic database and reapply Units 2-4, role fixtures, then M301, M401, M402, M302, M303, M304.
-- unit6_control: validation=db/verification/unit5-u6-foundation-verification.sql#m402; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regprocedure('freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1)') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_PREDECESSOR_M401_MISSING';
  END IF;
  IF to_regclass('freebyrd_provider_adapters.provider_entity_crosswalk') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_migration;

CREATE TABLE freebyrd_provider_adapters.adapter_mapping_revision (
  adapter_mapping_revision_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  adapter_contract_version varchar(32) NOT NULL,
  inbound_schema_version varchar(64) NOT NULL,
  canonical_u5_mapping_ref uuid NOT NULL,
  canonical_u5_mapping_digest bytea NOT NULL CHECK (octet_length(canonical_u5_mapping_digest) = 32),
  mapping_digest bytea NOT NULL CHECK (octet_length(mapping_digest) = 32),
  mapping_status varchar(32) NOT NULL CHECK (mapping_status IN ('LOCAL_SYNTHETIC_ONLY','APPROVED_FOR_FUTURE_BINDING','REVOKED')),
  supersedes_mapping_revision_id uuid NULL,
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  approval_basis_ref uuid NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT adapter_mapping_revision_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT adapter_mapping_revision_supersedes_fk FOREIGN KEY (supersedes_mapping_revision_id)
    REFERENCES freebyrd_provider_adapters.adapter_mapping_revision(adapter_mapping_revision_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT adapter_mapping_revision_revocation_shape CHECK ((mapping_status = 'REVOKED') = (supersedes_mapping_revision_id IS NOT NULL)),
  CONSTRAINT adapter_mapping_revision_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT adapter_mapping_revision_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  CONSTRAINT adapter_mapping_revision_identity_unique UNIQUE (provider_connection_id, inbound_schema_version,
    adapter_contract_version, mapping_digest, mapping_status)
);
CREATE INDEX adapter_mapping_revision_supersedes_idx ON freebyrd_provider_adapters.adapter_mapping_revision (supersedes_mapping_revision_id);

CREATE TABLE freebyrd_provider_adapters.provider_entity_crosswalk (
  provider_entity_crosswalk_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  external_entity_type varchar(64) NOT NULL CHECK (external_entity_type ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  external_key_hash bytea NOT NULL CHECK (octet_length(external_key_hash) = 32),
  canonical_object_type varchar(64) NOT NULL CHECK (canonical_object_type ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  canonical_object_id uuid NOT NULL,
  canonical_object_digest bytea NOT NULL CHECK (octet_length(canonical_object_digest) = 32),
  adapter_mapping_revision_id uuid NOT NULL REFERENCES freebyrd_provider_adapters.adapter_mapping_revision(adapter_mapping_revision_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  mapping_revision_digest bytea NOT NULL CHECK (octet_length(mapping_revision_digest) = 32),
  verification_basis_ref uuid NOT NULL,
  verification_basis_digest bytea NOT NULL CHECK (octet_length(verification_basis_digest) = 32),
  registration_lifecycle_fact_digest bytea NOT NULL CHECK (octet_length(registration_lifecycle_fact_digest) = 32),
  crosswalk_digest bytea NOT NULL CHECK (octet_length(crosswalk_digest) = 32),
  registration_idempotency_key uuid NOT NULL,
  registration_request_digest bytea NOT NULL CHECK (octet_length(registration_request_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT provider_entity_crosswalk_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT provider_entity_crosswalk_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT provider_entity_crosswalk_external_unique UNIQUE (provider_connection_id, external_entity_type, external_key_hash),
  CONSTRAINT provider_entity_crosswalk_canonical_unique UNIQUE (provider_connection_id, canonical_object_type,
    canonical_object_id, external_entity_type),
  CONSTRAINT provider_entity_crosswalk_registration_key_unique UNIQUE (tenant_id, registration_idempotency_key)
);

-- D4: physical M402 relations for the later M403 adapter read/cursor/readback path. In this tranche no role has any
-- privilege on them and no callable writes them.
CREATE TABLE freebyrd_provider_adapters.adapter_read_cursor (
  adapter_read_cursor_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  adapter_mapping_revision_id uuid NOT NULL REFERENCES freebyrd_provider_adapters.adapter_mapping_revision(adapter_mapping_revision_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  cursor_partition_code varchar(64) NOT NULL,
  cursor_token_hash bytea NULL CHECK (cursor_token_hash IS NULL OR octet_length(cursor_token_hash) = 32),
  next_sequence bigint NOT NULL CHECK (next_sequence >= 0),
  lease_generation bigint NOT NULL CHECK (lease_generation >= 0),
  lease_token_hash bytea NULL CHECK (lease_token_hash IS NULL OR octet_length(lease_token_hash) = 32),
  lease_expires_at_utc timestamptz NULL,
  cursor_state varchar(16) NOT NULL CHECK (cursor_state IN ('UNINITIALIZED','ACTIVE','PAUSED','UNKNOWN','REVOKED')),
  expected_version bigint NOT NULL CHECK (expected_version >= 1),
  updated_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT adapter_read_cursor_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT adapter_read_cursor_partition_unique UNIQUE (provider_connection_id, adapter_mapping_revision_id, cursor_partition_code)
);

CREATE TABLE freebyrd_provider_adapters.adapter_inbound_verification (
  adapter_inbound_verification_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  adapter_mapping_revision_id uuid NOT NULL REFERENCES freebyrd_provider_adapters.adapter_mapping_revision(adapter_mapping_revision_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  transport_auth_claim_digest bytea NOT NULL CHECK (octet_length(transport_auth_claim_digest) = 32),
  message_digest bytea NOT NULL CHECK (octet_length(message_digest) = 32),
  verification_result varchar(16) NOT NULL CHECK (verification_result IN ('VERIFIED','REJECTED','UNKNOWN')),
  reason_code varchar(64) NOT NULL,
  verified_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT adapter_inbound_verification_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE freebyrd_provider_adapters.adapter_source_observation (
  adapter_source_observation_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  adapter_mapping_revision_id uuid NOT NULL REFERENCES freebyrd_provider_adapters.adapter_mapping_revision(adapter_mapping_revision_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  adapter_read_cursor_id uuid NOT NULL REFERENCES freebyrd_provider_adapters.adapter_read_cursor(adapter_read_cursor_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  adapter_inbound_verification_id uuid NOT NULL REFERENCES freebyrd_provider_adapters.adapter_inbound_verification(adapter_inbound_verification_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  source_sequence bigint NOT NULL CHECK (source_sequence >= 0),
  cursor_fence bigint NOT NULL CHECK (cursor_fence >= 0),
  raw_ingress_reference_id uuid NULL,
  raw_ingress_hash bytea NOT NULL CHECK (octet_length(raw_ingress_hash) = 32),
  observation_state varchar(24) NOT NULL CHECK (observation_state IN ('CAPTURED','SUBMITTED_TO_U5','DUPLICATE','QUARANTINED','RESTRICTED')),
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  observed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT adapter_source_observation_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT adapter_source_observation_sequence_unique UNIQUE (provider_connection_id, source_sequence),
  CONSTRAINT adapter_source_observation_raw_unique UNIQUE (provider_connection_id, raw_ingress_hash)
);

CREATE TABLE freebyrd_provider_capability_health.reconciliation_readback (
  reconciliation_readback_id uuid PRIMARY KEY,
  reconciliation_capability_id uuid NOT NULL REFERENCES freebyrd_provider_capability_health.reconciliation_capability(reconciliation_capability_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  related_action_ref uuid NULL,
  related_action_digest bytea NULL CHECK (related_action_digest IS NULL OR octet_length(related_action_digest) = 32),
  related_ingress_ref uuid NULL,
  related_ingress_digest bytea NULL CHECK (related_ingress_digest IS NULL OR octet_length(related_ingress_digest) = 32),
  related_source_observation_ref uuid NULL,
  related_source_observation_digest bytea NULL CHECK (related_source_observation_digest IS NULL OR octet_length(related_source_observation_digest) = 32),
  query_key_digest bytea NOT NULL CHECK (octet_length(query_key_digest) = 32),
  readback_outcome varchar(16) NOT NULL CHECK (readback_outcome IN ('FOUND','NOT_FOUND','UNAVAILABLE','STALE','CONTRADICTORY','UNKNOWN')),
  result_digest bytea NOT NULL CHECK (octet_length(result_digest) = 32),
  observed_at_utc timestamptz NOT NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT reconciliation_readback_one_related_ref CHECK (num_nonnulls(related_action_ref, related_ingress_ref, related_source_observation_ref) = 1),
  CONSTRAINT reconciliation_readback_ref_digest_pairs CHECK (
    (related_action_ref IS NULL) = (related_action_digest IS NULL)
    AND (related_ingress_ref IS NULL) = (related_ingress_digest IS NULL)
    AND (related_source_observation_ref IS NULL) = (related_source_observation_digest IS NULL)),
  CONSTRAINT reconciliation_readback_result_unique UNIQUE (reconciliation_capability_id, query_key_digest, result_digest),
  CONSTRAINT reconciliation_readback_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT reconciliation_readback_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

ALTER TABLE freebyrd_provider_adapters.adapter_mapping_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_mapping_revision FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.provider_entity_crosswalk ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.provider_entity_crosswalk FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_read_cursor ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_read_cursor FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_inbound_verification ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_inbound_verification FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_source_observation ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_source_observation FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.reconciliation_readback ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.reconciliation_readback FORCE ROW LEVEL SECURITY;
CREATE POLICY u6_adapter_mapping_revision_adapters_definer_scope ON freebyrd_provider_adapters.adapter_mapping_revision
  FOR SELECT TO fb_provider_adapters_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_provider_entity_crosswalk_adapters_definer_scope ON freebyrd_provider_adapters.provider_entity_crosswalk
  TO fb_provider_adapters_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
REVOKE ALL ON TABLE freebyrd_provider_adapters.adapter_mapping_revision, freebyrd_provider_adapters.provider_entity_crosswalk,
  freebyrd_provider_adapters.adapter_read_cursor, freebyrd_provider_adapters.adapter_inbound_verification,
  freebyrd_provider_adapters.adapter_source_observation, freebyrd_provider_capability_health.reconciliation_readback FROM PUBLIC;

COMMENT ON TABLE freebyrd_provider_adapters.adapter_mapping_revision IS 'U6: immutable adapter mapping revision; a revocation is a new REVOKED successor row, never a rewrite.';
COMMENT ON TABLE freebyrd_provider_adapters.provider_entity_crosswalk IS 'U6: immutable connection-scoped external-key to canonical-object binding; rebind/collision restrictive; registered owner-only after a fresh N2 CURRENT_LOCAL_SYNTHETIC fact.';
COMMENT ON TABLE freebyrd_provider_adapters.adapter_read_cursor IS 'U6 D4: physical M403 cursor relation; no privilege or callable in this tranche.';
COMMENT ON TABLE freebyrd_provider_adapters.adapter_inbound_verification IS 'U6 D4: physical M403 inbound-verification relation; no privilege or callable in this tranche.';
COMMENT ON TABLE freebyrd_provider_adapters.adapter_source_observation IS 'U6 D4: physical M403 source-observation relation; no privilege or callable in this tranche.';
COMMENT ON TABLE freebyrd_provider_capability_health.reconciliation_readback IS 'U6 D4: physical M403 readback relation (exactly one related reference); no privilege or callable in this tranche.';

CREATE TYPE freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  provider_connection_id uuid, expected_connection_digest bytea, expected_connection_version bigint,
  external_entity_type text, external_key_hash bytea, canonical_object_type text, canonical_object_id uuid,
  canonical_object_digest bytea, adapter_mapping_revision_id uuid, mapping_revision_digest bytea,
  verification_basis_ref uuid, verification_basis_digest bytea
);
CREATE TYPE freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid,
  correlation_id uuid, causation_id uuid,
  provider_connection_id uuid, expected_connection_digest bytea, expected_connection_version bigint,
  source_entity_type text, source_key_hash bytea, expected_canonical_object_type text, expected_canonical_object_id uuid,
  expected_canonical_object_digest bytea, adapter_mapping_revision_id uuid, mapping_revision_digest bytea
);
REVOKE ALL ON TYPE freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1,
  freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1 FROM PUBLIC;

GRANT SELECT ON TABLE freebyrd_provider_adapters.adapter_mapping_revision TO fb_provider_adapters_definer;
GRANT SELECT, INSERT ON TABLE freebyrd_provider_adapters.provider_entity_crosswalk TO fb_provider_adapters_definer;
GRANT USAGE ON TYPE freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1,
  freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1 TO fb_provider_adapters_definer;
GRANT CREATE ON SCHEMA freebyrd_provider_adapters TO fb_provider_adapters_definer;
RESET ROLE;

SET ROLE fb_provider_adapters_definer;

-- Owner-only setup-internal crosswalk registration (work order §8.2; hard M402 negative). Requires a fresh N2
-- CURRENT_LOCAL_SYNTHETIC fact before any write (N2 §5.1).
CREATE FUNCTION freebyrd_provider_adapters.register_provider_crosswalk_v1(
  p_request freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1
) RETURNS TABLE(request_id uuid, provider_entity_crosswalk_id uuid, crosswalk_digest bytea, lifecycle_fact_digest bytea,
  classification text, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_fact record;
  v_mapping record;
  v_existing record;
  v_id uuid := gen_random_uuid();
  v_crosswalk_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.provider-crosswalk-registration'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.provider_connection_id,
       p_request.expected_connection_digest, p_request.expected_connection_version, p_request.external_entity_type,
       p_request.external_key_hash, p_request.canonical_object_type, p_request.canonical_object_id,
       p_request.canonical_object_digest, p_request.adapter_mapping_revision_id, p_request.mapping_revision_digest,
       p_request.verification_basis_ref, p_request.verification_basis_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CROSSWALK_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.expected_connection_digest) <> 32
     OR octet_length(p_request.external_key_hash) <> 32 OR octet_length(p_request.canonical_object_digest) <> 32
     OR octet_length(p_request.mapping_revision_digest) <> 32 OR octet_length(p_request.verification_basis_digest) <> 32
     OR p_request.external_entity_type !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_request.canonical_object_type !~ '^[A-Z][A-Z0-9_]{2,63}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CROSSWALK_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.provider-crosswalk-registration/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.provider_connection_id::text,
      encode(p_request.expected_connection_digest,'hex'), p_request.expected_connection_version::text,
      p_request.external_entity_type, encode(p_request.external_key_hash,'hex'), p_request.canonical_object_type,
      p_request.canonical_object_id::text, encode(p_request.canonical_object_digest,'hex'),
      p_request.adapter_mapping_revision_id::text, encode(p_request.mapping_revision_digest,'hex'),
      p_request.verification_basis_ref::text, encode(p_request.verification_basis_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT * INTO v_fact FROM freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
    ROW('freebyrd.u6-provider-connection-lifecycle-fact-read/1', gen_random_uuid(), p_request.idempotency_key,
      p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
      p_request.request_id, p_request.provider_connection_id, p_request.expected_connection_digest,
      p_request.expected_connection_version)::freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1);
  IF v_fact.connection_fact_class = 'REVOKED' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='U6_PROVIDER_CONNECTION_REVOKED';
  ELSIF v_fact.connection_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='U6_PROVIDER_CONNECTION_UNAVAILABLE_OR_MISMATCH';
  END IF;
  SELECT r.adapter_mapping_revision_id, r.mapping_digest INTO v_mapping
    FROM freebyrd_provider_adapters.adapter_mapping_revision r
    WHERE r.adapter_mapping_revision_id = p_request.adapter_mapping_revision_id
      AND r.provider_connection_id = p_request.provider_connection_id
      AND r.mapping_status = 'LOCAL_SYNTHETIC_ONLY' AND r.mapping_digest = p_request.mapping_revision_digest
      AND r.effective_from_utc <= clock_timestamp() AND (r.effective_until_utc IS NULL OR r.effective_until_utc > clock_timestamp())
      AND NOT EXISTS (SELECT 1 FROM freebyrd_provider_adapters.adapter_mapping_revision s
        WHERE s.supersedes_mapping_revision_id = r.adapter_mapping_revision_id AND s.mapping_status = 'REVOKED');
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_MAPPING_REVISION_UNAVAILABLE';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u6-crosswalk|' || p_request.provider_connection_id::text || '|'
    || p_request.external_entity_type || '|' || encode(p_request.external_key_hash,'hex'), 0));
  SELECT x.provider_entity_crosswalk_id, x.crosswalk_digest, x.registration_request_digest, x.canonical_object_type,
         x.canonical_object_id, x.canonical_object_digest, x.registration_lifecycle_fact_digest
    INTO v_existing FROM freebyrd_provider_adapters.provider_entity_crosswalk x
    WHERE x.tenant_id = p_request.tenant_id AND x.registration_idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.registration_request_digest = v_digest THEN
      RETURN QUERY SELECT p_request.request_id, v_existing.provider_entity_crosswalk_id, v_existing.crosswalk_digest,
        v_fact.lifecycle_fact_digest, 'DUPLICATE_SUCCESS'::text, 'U6_CROSSWALK_ALREADY_REGISTERED'::text;
      RETURN;
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_IDEMPOTENCY_CONFLICT';
  END IF;
  SELECT x.provider_entity_crosswalk_id, x.crosswalk_digest, x.canonical_object_type, x.canonical_object_id,
         x.canonical_object_digest
    INTO v_existing FROM freebyrd_provider_adapters.provider_entity_crosswalk x
    WHERE x.provider_connection_id = p_request.provider_connection_id
      AND x.external_entity_type = p_request.external_entity_type AND x.external_key_hash = p_request.external_key_hash;
  IF FOUND THEN
    -- Immutable binding: an identical canonical target is the existing row; anything else is a prohibited rebind.
    IF v_existing.canonical_object_type = p_request.canonical_object_type
       AND v_existing.canonical_object_id = p_request.canonical_object_id
       AND v_existing.canonical_object_digest = p_request.canonical_object_digest THEN
      RETURN QUERY SELECT p_request.request_id, v_existing.provider_entity_crosswalk_id, v_existing.crosswalk_digest,
        v_fact.lifecycle_fact_digest, 'DUPLICATE_SUCCESS'::text, 'U6_CROSSWALK_ALREADY_REGISTERED'::text;
      RETURN;
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CROSSWALK_REBIND_PROHIBITED';
  END IF;
  v_crosswalk_digest := sha256(convert_to('freebyrd.u6.provider-entity-crosswalk/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, p_request.provider_connection_id::text, p_request.tenant_id::text,
      p_request.location_id::text, p_request.scope_kind, p_request.external_entity_type,
      encode(p_request.external_key_hash,'hex'), p_request.canonical_object_type, p_request.canonical_object_id::text,
      encode(p_request.canonical_object_digest,'hex'), p_request.adapter_mapping_revision_id::text,
      encode(p_request.mapping_revision_digest,'hex')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  BEGIN
    INSERT INTO freebyrd_provider_adapters.provider_entity_crosswalk(provider_entity_crosswalk_id, provider_connection_id,
      tenant_id, location_id, scope_kind, external_entity_type, external_key_hash, canonical_object_type,
      canonical_object_id, canonical_object_digest, adapter_mapping_revision_id, mapping_revision_digest,
      verification_basis_ref, verification_basis_digest, registration_lifecycle_fact_digest, crosswalk_digest,
      registration_idempotency_key, registration_request_digest)
    VALUES (v_id, p_request.provider_connection_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      p_request.external_entity_type, p_request.external_key_hash, p_request.canonical_object_type,
      p_request.canonical_object_id, p_request.canonical_object_digest, p_request.adapter_mapping_revision_id,
      p_request.mapping_revision_digest, p_request.verification_basis_ref, p_request.verification_basis_digest,
      v_fact.lifecycle_fact_digest, v_crosswalk_digest, p_request.idempotency_key, v_digest);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CROSSWALK_COLLISION';
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U6_CONTROLLED_SETUP', 'U6_PROVIDER_ENTITY_CROSSWALK', v_id,
    'U6_PROVIDER_CROSSWALK_REGISTERED', 'SUCCESS', p_request.correlation_id, p_request.causation_id,
    'u6-crosswalk:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, v_id, v_crosswalk_digest, v_fact.lifecycle_fact_digest, 'SUCCESS'::text,
    'U6_CROSSWALK_REGISTERED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_adapters.register_provider_crosswalk_v1(
  freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_adapters.register_provider_crosswalk_v1(freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1)
  IS 'U6 owner-only setup-internal immutable local/synthetic crosswalk registration; requires a fresh N2 CURRENT_LOCAL_SYNTHETIC fact; no adapter runtime can call it.';

-- Sole U5 binding read (Rev-5 §4.5.3; N2 §5.2): fresh N2 on every read; never ACTIVE after revocation/uncertainty.
CREATE FUNCTION freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1(
  p_request freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1
) RETURNS TABLE(request_id uuid, server_read_at_utc timestamptz, provider_entity_crosswalk_id uuid, crosswalk_digest bytea,
  tenant_id uuid, location_id uuid, scope_kind text, canonical_object_type text, canonical_object_id uuid,
  canonical_object_digest bytea, adapter_mapping_revision_id uuid, mapping_revision_digest bytea, binding_status text,
  reason_code text, lifecycle_fact_digest bytea, binding_result_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_fact record;
  v_x record;
  v_found boolean := false;
  v_status text;
  v_reason text;
  v_revoked boolean;
  v_result bytea;
  o_crosswalk uuid; o_crosswalk_digest bytea; o_object_type text; o_object_id uuid; o_object_digest bytea;
  o_mapping uuid; o_mapping_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.provider-entity-crosswalk-binding-read'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.causation_id, p_request.provider_connection_id,
       p_request.expected_connection_digest, p_request.expected_connection_version, p_request.source_entity_type,
       p_request.source_key_hash, p_request.expected_canonical_object_type, p_request.expected_canonical_object_id,
       p_request.expected_canonical_object_digest, p_request.adapter_mapping_revision_id,
       p_request.mapping_revision_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_BINDING_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.expected_connection_digest) <> 32 OR octet_length(p_request.source_key_hash) <> 32
     OR octet_length(p_request.expected_canonical_object_digest) <> 32 OR octet_length(p_request.mapping_revision_digest) <> 32 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_BINDING_REQUEST_INVALID';
  END IF;
  SELECT * INTO v_fact FROM freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
    ROW('freebyrd.u6-provider-connection-lifecycle-fact-read/1', gen_random_uuid(), p_request.idempotency_key,
      p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
      p_request.request_id, p_request.provider_connection_id, p_request.expected_connection_digest,
      p_request.expected_connection_version)::freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1);
  IF v_fact.connection_fact_class = 'REVOKED' THEN
    v_status := 'REVOKED'; v_reason := 'U6_PROVIDER_CONNECTION_REVOKED';
  ELSIF v_fact.connection_fact_class IS DISTINCT FROM 'CURRENT_LOCAL_SYNTHETIC' THEN
    v_status := 'UNKNOWN'; v_reason := coalesce(v_fact.reason_code, 'U6_PROVIDER_CONNECTION_FACT_UNAVAILABLE');
  ELSE
    SELECT x.provider_entity_crosswalk_id, x.crosswalk_digest, x.tenant_id, x.location_id, x.scope_kind,
           x.canonical_object_type, x.canonical_object_id, x.canonical_object_digest, x.adapter_mapping_revision_id,
           x.mapping_revision_digest
      INTO v_x FROM freebyrd_provider_adapters.provider_entity_crosswalk x
      WHERE x.provider_connection_id = p_request.provider_connection_id
        AND x.external_entity_type = p_request.source_entity_type AND x.external_key_hash = p_request.source_key_hash;
    v_found := FOUND;
    IF NOT v_found THEN
      v_status := 'UNKNOWN'; v_reason := 'U6_CROSSWALK_NOT_FOUND';
    ELSIF v_x.tenant_id <> p_request.tenant_id OR v_x.location_id IS DISTINCT FROM p_request.location_id
       OR v_x.scope_kind <> p_request.scope_kind THEN
      v_status := 'UNKNOWN'; v_reason := 'U6_CROSSWALK_CROSS_SCOPE';
    ELSIF v_x.canonical_object_type <> p_request.expected_canonical_object_type
       OR v_x.canonical_object_id <> p_request.expected_canonical_object_id
       OR v_x.canonical_object_digest <> p_request.expected_canonical_object_digest THEN
      v_status := 'UNKNOWN'; v_reason := 'U6_CROSSWALK_CANONICAL_COLLISION';
    ELSIF v_x.adapter_mapping_revision_id <> p_request.adapter_mapping_revision_id
       OR v_x.mapping_revision_digest <> p_request.mapping_revision_digest THEN
      v_status := 'UNKNOWN'; v_reason := 'U6_MAPPING_DIGEST_CONFLICT';
    ELSE
      SELECT EXISTS (SELECT 1 FROM freebyrd_provider_adapters.adapter_mapping_revision s
        WHERE s.supersedes_mapping_revision_id = v_x.adapter_mapping_revision_id AND s.mapping_status = 'REVOKED')
        INTO v_revoked;
      IF v_revoked THEN
        v_status := 'REVOKED'; v_reason := 'U6_MAPPING_REVISION_REVOKED';
      ELSE
        v_status := 'ACTIVE'; v_reason := 'U6_BINDING_ACTIVE';
      END IF;
    END IF;
  END IF;
  IF v_status = 'ACTIVE' THEN
    o_crosswalk := v_x.provider_entity_crosswalk_id; o_crosswalk_digest := v_x.crosswalk_digest;
    o_object_type := v_x.canonical_object_type; o_object_id := v_x.canonical_object_id;
    o_object_digest := v_x.canonical_object_digest; o_mapping := v_x.adapter_mapping_revision_id;
    o_mapping_digest := v_x.mapping_revision_digest;
  END IF;
  -- Restrictive results return no mapping as active (all binding fields stay NULL).
  v_result := sha256(convert_to('freebyrd.u6.provider-entity-crosswalk-binding/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text, to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      o_crosswalk::text, encode(o_crosswalk_digest,'hex'), p_request.tenant_id::text,
      p_request.location_id::text, p_request.scope_kind, o_object_type, o_object_id::text,
      encode(o_object_digest,'hex'), o_mapping::text,
      encode(o_mapping_digest,'hex'), v_status, v_reason, encode(v_fact.lifecycle_fact_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  RETURN QUERY SELECT p_request.request_id, v_now, o_crosswalk, o_crosswalk_digest,
    p_request.tenant_id, p_request.location_id, p_request.scope_kind, o_object_type, o_object_id,
    o_object_digest, o_mapping, o_mapping_digest, v_status, v_reason,
    v_fact.lifecycle_fact_digest, v_result;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1(
  freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1(
  freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1) TO fb_event_ingress_normalization_definer;
COMMENT ON FUNCTION freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1(freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1)
  IS 'U6 sole U5 binding read: server-derived ACTIVE|REVOKED|UNKNOWN with a fresh N2 fact digest folded into binding_result_digest; returns no table row, external identifier or credential.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_provider_adapters FROM fb_provider_adapters_definer;
GRANT USAGE ON SCHEMA freebyrd_provider_adapters TO fb_event_ingress_normalization_definer;
GRANT USAGE ON TYPE freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1
  TO fb_event_ingress_normalization_definer;
INSERT INTO freebyrd_provider_capability_health.unit6_foundation_migration_metadata(migration_id, module_owner, purpose,
  schema_version, forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010402', 'provider-adapters+provider-capability-health',
  'Immutable crosswalk/mapping revision, inert D4 cursor/inbound/observation/readback relations, owner-only crosswalk registration and the sole U5 binding read through N2.', 1,
  'Assert M401; additive relations/types/functions; temporary CREATE revoked in-migration; no M403 callable or runtime grant.',
  'Short additive catalog locks in an empty disposable synthetic database only.',
  'Additive only; the adapter definer receives no capability-health relation privilege (N2 Option B).',
  'Discard synthetic database and reapply Units 2-4, role fixtures, then the U5/U6 migrations in order.',
  'db/verification/unit5-u6-foundation-verification.sql#m402', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
