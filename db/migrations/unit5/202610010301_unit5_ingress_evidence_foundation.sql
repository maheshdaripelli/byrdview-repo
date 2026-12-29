-- up migration
-- unit5_control: migration_id=202610010301; module_owner=event-ingress-normalization+evidence-audit; schema_version=1; purpose=raw-first opaque evidence reference, access audit, ingress lineage and capture.
-- unit5_control: forward_plan=assert controlled U5 roles; create freebyrd_event_ingress_normalization; add new evidence tables to existing freebyrd_evidence_audit (work order §7.2); create record_raw_evidence_reference_v1 and record_evidence_access_v1 (evidence-audit definer, temporary CREATE revoked below) and capture_raw_ingress_v1 (ingress definer).
-- unit5_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit5_control: compatibility=additive only; frozen Unit 1-4 relations, functions, policies and grants unchanged; raw-first rows carry no scope FK (work order §4.1/§4.2); D1 internal evidence port replaces any cross-module table DML.
-- unit5_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit5_control: local_recovery=discard synthetic database and reapply Units 2-4, the U5/U6 role fixture, then M301-M402-M304 in work-order order.
-- unit5_control: validation=db/verification/unit5-u6-foundation-verification.sql#m301; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
DECLARE v_role text; v_attr record; v_count integer;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['fb_evidence_audit_definer','fb_event_ingress_normalization_definer','fb_ingress_runtime',
    'fb_event_ingress_query_runtime','fb_evidence_access_audit_runtime','fb_provider_capability_health_definer',
    'fb_provider_adapters_definer','fb_provider_capability_setup_runtime','fb_provider_adapter_runtime'] LOOP
    SELECT rolcanlogin,rolsuper,rolinherit,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls INTO v_attr
      FROM pg_roles WHERE rolname=v_role;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ROLE_PRECONDITION_MISSING:' || v_role;
    END IF;
    IF v_attr.rolcanlogin OR v_attr.rolsuper OR v_attr.rolinherit OR v_attr.rolcreatedb OR v_attr.rolcreaterole
       OR v_attr.rolreplication OR v_attr.rolbypassrls THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ROLE_PRECONDITION_INVALID:' || v_role;
    END IF;
    SELECT count(*) INTO v_count FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles mr ON mr.oid=m.member
      WHERE r.rolname=v_role OR mr.rolname=v_role;
    IF v_role LIKE '%\_definer' ESCAPE '\' THEN
      IF v_count <> 1 OR NOT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
          JOIN pg_roles mr ON mr.oid=m.member WHERE r.rolname=v_role AND mr.rolname='fb_migration'
          AND m.admin_option=false AND m.inherit_option=false AND m.set_option=true) THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ROLE_PRECONDITION_MEMBERSHIP:' || v_role;
      END IF;
    ELSIF v_count <> 0 THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ROLE_PRECONDITION_MEMBERSHIP:' || v_role;
    END IF;
  END LOOP;
  IF to_regclass('freebyrd_action_ledger_delivery.controlled_action') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_PREDECESSOR_UNIT4_MISSING';
  END IF;
  IF to_regnamespace('freebyrd_event_ingress_normalization') IS NOT NULL
     OR to_regclass('freebyrd_evidence_audit.raw_evidence_reference') IS NOT NULL
     OR to_regclass('freebyrd_evidence_audit.evidence_access_audit') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_CATALOG_COLLISION';
  END IF;
END $$;

CREATE SCHEMA freebyrd_event_ingress_normalization AUTHORIZATION fb_migration;
SET ROLE fb_migration;
REVOKE ALL ON SCHEMA freebyrd_event_ingress_normalization FROM PUBLIC;

CREATE TABLE freebyrd_event_ingress_normalization.unit5_migration_metadata (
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
ALTER TABLE freebyrd_event_ingress_normalization.unit5_migration_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.unit5_migration_metadata FORCE ROW LEVEL SECURITY;
CREATE POLICY unit5_migration_metadata_owner_all ON freebyrd_event_ingress_normalization.unit5_migration_metadata
  TO fb_migration USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE freebyrd_event_ingress_normalization.unit5_migration_metadata FROM PUBLIC;
COMMENT ON TABLE freebyrd_event_ingress_normalization.unit5_migration_metadata IS 'Unit 5 migration-control register (M301-M304); local/test control metadata, not ingress authority.';

-- Typed internal evidence write request (D1 / P1 annex §2.1).
CREATE TYPE freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea, provenance_digest bytea, classification text,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  source_kind text, source_system_code text, source_delivery_key_hash bytea,
  opaque_reference_class text, opaque_storage_reference text, content_sha256 bytea, content_byte_length bigint,
  redaction_profile_version text
);
CREATE TYPE freebyrd_evidence_audit.fb_u5_evidence_access_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  evidence_reference_id uuid, purpose_code text, requested_redaction_profile_version text,
  requested_disclosure text, access_result text, reason_code text
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea, provenance_digest bytea, classification text,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  source_kind text, source_system_code text, source_delivery_key_hash bytea,
  claimed_source_reference text, claimed_source_schema text, claimed_source_time_text text,
  opaque_reference_class text, opaque_storage_reference text, content_sha256 bytea, content_byte_length bigint,
  redaction_profile_version text
);
REVOKE ALL ON TYPE freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1,
  freebyrd_evidence_audit.fb_u5_evidence_access_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1 FROM PUBLIC;

-- Pre-scope immutable opaque evidence reference (no tenant FK, no bytes/JSON/URI/credential/external ID).
CREATE TABLE freebyrd_evidence_audit.raw_evidence_reference (
  evidence_reference_id uuid PRIMARY KEY,
  source_kind varchar(32) NOT NULL CHECK (source_kind IN ('LOCAL_SYNTHETIC','FUTURE_ADAPTER')),
  source_system_code varchar(128) NOT NULL CHECK (source_system_code ~ '^[A-Z][A-Z0-9_]{2,127}$'),
  source_delivery_key_hash bytea NOT NULL CHECK (octet_length(source_delivery_key_hash) = 32),
  opaque_reference_class varchar(48) NOT NULL CHECK (opaque_reference_class = 'LOCAL_SYNTHETIC_OPAQUE_REFERENCE'),
  opaque_storage_reference varchar(512) NOT NULL CHECK (opaque_storage_reference ~ '^opaque:[0-9a-f]{64}$'),
  content_sha256 bytea NOT NULL CHECK (octet_length(content_sha256) = 32),
  content_byte_length bigint NOT NULL CHECK (content_byte_length >= 0),
  data_classification varchar(16) NOT NULL CHECK (data_classification IN ('TBD','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  redaction_profile_version varchar(64) NOT NULL,
  provenance_digest bytea NOT NULL CHECK (octet_length(provenance_digest) = 32),
  evidence_reference_digest bytea NOT NULL CHECK (octet_length(evidence_reference_digest) = 32),
  captured_by_principal_ref uuid NOT NULL,
  received_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT raw_evidence_reference_source_content_unique UNIQUE (source_system_code, content_sha256)
);
CREATE INDEX raw_evidence_reference_content_idx ON freebyrd_evidence_audit.raw_evidence_reference (content_sha256);
CREATE INDEX raw_evidence_reference_source_time_idx ON freebyrd_evidence_audit.raw_evidence_reference (source_system_code, received_at_utc);

CREATE TABLE freebyrd_evidence_audit.evidence_access_audit (
  evidence_access_audit_id uuid PRIMARY KEY,
  evidence_reference_id uuid NOT NULL REFERENCES freebyrd_evidence_audit.raw_evidence_reference(evidence_reference_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  principal_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  tenant_id uuid NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  purpose_code varchar(64) NOT NULL,
  requested_disclosure varchar(32) NOT NULL CHECK (requested_disclosure IN ('REDACTED_REFERENCE_ONLY','RAW_CONTENT')),
  access_result varchar(16) NOT NULL CHECK (access_result IN ('RECORDED','DENIED')),
  reason_code varchar(64) NOT NULL,
  redaction_profile_version varchar(64) NOT NULL,
  accessed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT evidence_access_audit_request_unique UNIQUE (request_id, evidence_reference_id, principal_ref),
  CONSTRAINT evidence_access_audit_scope_shape CHECK (
    (tenant_id IS NULL AND location_id IS NULL AND scope_kind IS NULL)
    OR (tenant_id IS NOT NULL AND scope_kind = 'TENANT' AND location_id IS NULL)
    OR (tenant_id IS NOT NULL AND scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT evidence_access_audit_raw_never_recorded CHECK (requested_disclosure <> 'RAW_CONTENT' OR access_result = 'DENIED'),
  CONSTRAINT evidence_access_audit_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT evidence_access_audit_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX evidence_access_audit_evidence_time_idx ON freebyrd_evidence_audit.evidence_access_audit (evidence_reference_id, accessed_at_utc);
CREATE INDEX evidence_access_audit_scope_time_idx ON freebyrd_evidence_audit.evidence_access_audit (tenant_id, location_id, accessed_at_utc);
CREATE INDEX evidence_access_audit_principal_time_idx ON freebyrd_evidence_audit.evidence_access_audit (principal_ref, accessed_at_utc);

-- Pre-scope ingress lineage (U5-owned). Only the current state fields are mutable, and only through U5 ports.
CREATE TABLE freebyrd_event_ingress_normalization.ingress_lineage (
  lineage_id uuid PRIMARY KEY,
  root_lineage_id uuid NOT NULL,
  raw_evidence_reference_id uuid NOT NULL REFERENCES freebyrd_evidence_audit.raw_evidence_reference(evidence_reference_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  evidence_reference_digest bytea NOT NULL CHECK (octet_length(evidence_reference_digest) = 32),
  source_kind varchar(32) NOT NULL CHECK (source_kind IN ('LOCAL_SYNTHETIC','FUTURE_ADAPTER')),
  source_system_code varchar(128) NOT NULL,
  source_delivery_key_hash bytea NOT NULL CHECK (octet_length(source_delivery_key_hash) = 32),
  content_sha256 bytea NOT NULL CHECK (octet_length(content_sha256) = 32),
  claimed_source_reference varchar(256) NULL,
  claimed_source_schema varchar(128) NULL,
  claimed_source_time_text varchar(64) NULL,
  data_classification varchar(16) NOT NULL CHECK (data_classification IN ('TBD','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  redaction_profile_version varchar(64) NOT NULL,
  capture_idempotency_key uuid NOT NULL,
  capture_request_digest bytea NOT NULL CHECK (octet_length(capture_request_digest) = 32),
  captured_by_principal_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  current_state varchar(32) NOT NULL CHECK (current_state IN ('RECEIVED','RAW_RECORDED','SCOPE_RESOLVED','CANONICALIZED',
    'PUBLICATION_REQUESTED','PUBLICATION_UNCONFIRMED','DUPLICATE','QUARANTINED','RESTRICTED')),
  state_version integer NOT NULL CHECK (state_version >= 1),
  state_entered_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  terminal_reason_code varchar(64) NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT ingress_lineage_root_fk FOREIGN KEY (root_lineage_id)
    REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ingress_lineage_root_self CHECK (root_lineage_id = lineage_id),
  CONSTRAINT ingress_lineage_reason_state CHECK (
    (current_state IN ('DUPLICATE','QUARANTINED','RESTRICTED')) = (terminal_reason_code IS NOT NULL)),
  CONSTRAINT ingress_lineage_capture_idempotency_unique UNIQUE (capture_idempotency_key)
);
CREATE UNIQUE INDEX ingress_lineage_root_delivery_unique ON freebyrd_event_ingress_normalization.ingress_lineage
  (source_system_code, source_delivery_key_hash) WHERE root_lineage_id = lineage_id;
CREATE INDEX ingress_lineage_state_time_idx ON freebyrd_event_ingress_normalization.ingress_lineage (current_state, state_entered_at_utc);
CREATE INDEX ingress_lineage_raw_ref_idx ON freebyrd_event_ingress_normalization.ingress_lineage (raw_evidence_reference_id);
CREATE INDEX ingress_lineage_correlation_idx ON freebyrd_event_ingress_normalization.ingress_lineage (correlation_id);

ALTER TABLE freebyrd_evidence_audit.raw_evidence_reference ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_evidence_audit.raw_evidence_reference FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_evidence_audit.evidence_access_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_evidence_audit.evidence_access_audit FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_lineage ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_lineage FORCE ROW LEVEL SECURITY;
-- Pre-scope rows are visible only to their owning definer (no runtime/table grant exists).
CREATE POLICY u5_raw_evidence_reference_definer ON freebyrd_evidence_audit.raw_evidence_reference
  TO fb_evidence_audit_definer USING (true) WITH CHECK (true);
CREATE POLICY u5_evidence_access_audit_definer_scope ON freebyrd_evidence_audit.evidence_access_audit
  TO fb_evidence_audit_definer
  USING (tenant_id IS NULL OR tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id IS NULL OR tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_ingress_lineage_definer ON freebyrd_event_ingress_normalization.ingress_lineage
  TO fb_event_ingress_normalization_definer USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE freebyrd_evidence_audit.raw_evidence_reference, freebyrd_evidence_audit.evidence_access_audit,
  freebyrd_event_ingress_normalization.ingress_lineage FROM PUBLIC;

COMMENT ON TABLE freebyrd_evidence_audit.raw_evidence_reference IS 'U5 evidence-audit: immutable pre-scope opaque raw-evidence reference; no raw bytes, JSON, URI, credential, external ID or scope FK. Written only by record_raw_evidence_reference_v1.';
COMMENT ON TABLE freebyrd_evidence_audit.evidence_access_audit IS 'U5 evidence-audit: append-only purpose-bound access decision; RECORDED neither retrieves nor releases private content.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.ingress_lineage IS 'U5 event-ingress-normalization: pre-scope raw-first lineage; current state mutable only through U5 ports.';

-- D1 predecessor surface for the two U5 definers (no grant option; no table-backed helper, no predecessor table).
GRANT USAGE ON SCHEMA freebyrd_control, freebyrd_evidence_audit
  TO fb_evidence_audit_definer, fb_event_ingress_normalization_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(),
  freebyrd_control.assert_scope_context(text) TO fb_evidence_audit_definer, fb_event_ingress_normalization_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)
  TO fb_evidence_audit_definer, fb_event_ingress_normalization_definer;
GRANT USAGE ON SCHEMA freebyrd_event_ingress_normalization TO fb_event_ingress_normalization_definer;
-- Module-internal relation access: each definer only on its own module's relations.
GRANT SELECT, INSERT ON TABLE freebyrd_evidence_audit.raw_evidence_reference, freebyrd_evidence_audit.evidence_access_audit
  TO fb_evidence_audit_definer;
GRANT SELECT, INSERT, UPDATE ON TABLE freebyrd_event_ingress_normalization.ingress_lineage TO fb_event_ingress_normalization_definer;
GRANT USAGE ON TYPE freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1,
  freebyrd_evidence_audit.fb_u5_evidence_access_request_v1 TO fb_evidence_audit_definer;
GRANT USAGE ON TYPE freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1 TO fb_event_ingress_normalization_definer;
GRANT USAGE ON TYPE freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1 TO fb_event_ingress_normalization_definer;
-- Temporary CREATE so each definer creates its functions as final owner (revoked below, before the M301 assertion).
GRANT CREATE ON SCHEMA freebyrd_evidence_audit TO fb_evidence_audit_definer;
GRANT CREATE ON SCHEMA freebyrd_event_ingress_normalization TO fb_event_ingress_normalization_definer;
RESET ROLE;

SET ROLE fb_evidence_audit_definer;

-- D1 sealed internal raw-evidence write (P1 annex tenth U5 function). Sole non-owner grantee: the ingress definer.
CREATE FUNCTION freebyrd_evidence_audit.record_raw_evidence_reference_v1(
  p_request freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1
) RETURNS TABLE(evidence_reference_id uuid, evidence_reference_digest bytea, recorded_at_utc timestamptz, disposition text, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_existing record;
  v_id uuid := gen_random_uuid();
  v_ref_digest bytea;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_request IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_EVIDENCE_REQUEST_REQUIRED';
  END IF;
  IF p_request.contract_name IS DISTINCT FROM 'freebyrd.u5.raw-evidence-reference-write'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.provenance_digest,
       p_request.classification, p_request.source_kind, p_request.source_system_code, p_request.source_delivery_key_hash,
       p_request.opaque_reference_class, p_request.opaque_storage_reference, p_request.content_sha256,
       p_request.content_byte_length, p_request.redaction_profile_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_EVIDENCE_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.provenance_digest) <> 32
     OR octet_length(p_request.source_delivery_key_hash) <> 32 OR octet_length(p_request.content_sha256) <> 32
     OR p_request.content_byte_length < 0
     OR p_request.opaque_reference_class <> 'LOCAL_SYNTHETIC_OPAQUE_REFERENCE'
     OR p_request.opaque_storage_reference !~ '^opaque:[0-9a-f]{64}$'
     OR p_request.source_system_code !~ '^[A-Z][A-Z0-9_]{2,127}$'
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.source_kind NOT IN ('LOCAL_SYNTHETIC','FUTURE_ADAPTER') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_EVIDENCE_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u5.raw-evidence-reference-write/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, encode(p_request.provenance_digest,'hex'),
      p_request.classification, p_request.source_kind, p_request.source_system_code,
      encode(p_request.source_delivery_key_hash,'hex'), p_request.opaque_reference_class,
      p_request.opaque_storage_reference, encode(p_request.content_sha256,'hex'),
      p_request.content_byte_length::text, p_request.redaction_profile_version]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_REQUEST_DIGEST_MISMATCH';
  END IF;
  IF p_request.source_kind <> 'LOCAL_SYNTHETIC' THEN
    RETURN QUERY SELECT NULL::uuid, NULL::bytea, v_now, 'RESTRICTED'::text, 'SOURCE_KIND_NOT_EXECUTABLE'::text;
    RETURN;
  END IF;
  IF p_request.classification = 'PUBLIC' THEN
    RETURN QUERY SELECT NULL::uuid, NULL::bytea, v_now, 'RESTRICTED'::text, 'RAW_EVIDENCE_PUBLIC_PROHIBITED'::text;
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u5-raw-evidence|' || p_request.source_system_code || '|'
    || encode(p_request.content_sha256,'hex'), 0));
  SELECT r.evidence_reference_id, r.evidence_reference_digest, r.created_at_utc, r.content_byte_length,
         r.data_classification, r.redaction_profile_version, r.opaque_storage_reference
    INTO v_existing FROM freebyrd_evidence_audit.raw_evidence_reference r
    WHERE r.source_system_code = p_request.source_system_code AND r.content_sha256 = p_request.content_sha256;
  IF FOUND THEN
    IF v_existing.content_byte_length = p_request.content_byte_length
       AND v_existing.data_classification = p_request.classification
       AND v_existing.redaction_profile_version = p_request.redaction_profile_version
       AND v_existing.opaque_storage_reference = p_request.opaque_storage_reference THEN
      RETURN QUERY SELECT v_existing.evidence_reference_id, v_existing.evidence_reference_digest,
        v_existing.created_at_utc, 'DUPLICATE_SUCCESS'::text, 'EVIDENCE_REFERENCE_EXISTS'::text;
    ELSE
      RETURN QUERY SELECT NULL::uuid, NULL::bytea, v_now, 'RESTRICTED'::text, 'EVIDENCE_METADATA_COLLISION'::text;
    END IF;
    RETURN;
  END IF;
  v_ref_digest := sha256(convert_to('freebyrd.u5.evidence-reference/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, p_request.source_kind, p_request.source_system_code,
      p_request.opaque_reference_class, p_request.opaque_storage_reference, encode(p_request.content_sha256,'hex'),
      p_request.content_byte_length::text, p_request.classification, p_request.redaction_profile_version]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_evidence_audit.raw_evidence_reference(evidence_reference_id, source_kind, source_system_code,
    source_delivery_key_hash, opaque_reference_class, opaque_storage_reference, content_sha256, content_byte_length,
    data_classification, redaction_profile_version, provenance_digest, evidence_reference_digest,
    captured_by_principal_ref, received_at_utc, created_at_utc)
  VALUES (v_id, p_request.source_kind, p_request.source_system_code, p_request.source_delivery_key_hash,
    p_request.opaque_reference_class, p_request.opaque_storage_reference, p_request.content_sha256,
    p_request.content_byte_length, p_request.classification, p_request.redaction_profile_version,
    p_request.provenance_digest, v_ref_digest, p_request.principal_ref, v_now, v_now);
  RETURN QUERY SELECT v_id, v_ref_digest, v_now, 'SUCCESS'::text, 'EVIDENCE_REFERENCE_RECORDED'::text;
END;
$$;

-- Purpose-bound access audit (runtime port; M304 adds the sole internal grant to the ingress definer).
CREATE FUNCTION freebyrd_evidence_audit.record_evidence_access_v1(
  p_request freebyrd_evidence_audit.fb_u5_evidence_access_request_v1
) RETURNS TABLE(request_id uuid, evidence_access_audit_id uuid, access_result text, reason_code text, classification text, recorded_at_utc timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_evidence record;
  v_existing record;
  v_result text;
  v_reason text;
  v_id uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_request IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_ACCESS_REQUEST_REQUIRED';
  END IF;
  IF p_request.contract_name IS DISTINCT FROM 'freebyrd.u5.evidence-access'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.evidence_reference_id,
       p_request.purpose_code, p_request.requested_redaction_profile_version, p_request.requested_disclosure,
       p_request.access_result, p_request.reason_code) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_ACCESS_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32
     OR p_request.requested_disclosure NOT IN ('REDACTED_REFERENCE_ONLY','RAW_CONTENT')
     OR p_request.access_result NOT IN ('RECORDED','DENIED')
     OR p_request.reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_request.purpose_code !~ '^[A-Z][A-Z0-9_]{2,63}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_ACCESS_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u5.evidence-access/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.evidence_reference_id::text,
      p_request.purpose_code, p_request.requested_redaction_profile_version, p_request.requested_disclosure,
      p_request.access_result, p_request.reason_code]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT a.evidence_access_audit_id, a.access_result, a.reason_code, a.accessed_at_utc INTO v_existing
    FROM freebyrd_evidence_audit.evidence_access_audit a
    WHERE a.request_id = p_request.request_id AND a.evidence_reference_id = p_request.evidence_reference_id
      AND a.principal_ref = p_request.principal_ref;
  IF FOUND THEN
    RETURN QUERY SELECT p_request.request_id, v_existing.evidence_access_audit_id, v_existing.access_result::text,
      v_existing.reason_code::text, 'DUPLICATE_SUCCESS'::text, v_existing.accessed_at_utc;
    RETURN;
  END IF;
  SELECT r.redaction_profile_version INTO v_evidence FROM freebyrd_evidence_audit.raw_evidence_reference r
    WHERE r.evidence_reference_id = p_request.evidence_reference_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_EVIDENCE_REFERENCE_UNKNOWN';
  END IF;
  -- The caller may record a denial; it can never upgrade a denial. Raw content is never released.
  IF p_request.requested_disclosure = 'RAW_CONTENT' THEN
    v_result := 'DENIED'; v_reason := 'RAW_CONTENT_NEVER_RELEASED';
  ELSIF p_request.purpose_code NOT IN ('U5_SYNTHETIC_DISPOSITION_REVIEW','U5_SYNTHETIC_EVIDENCE_AUDIT_TEST') THEN
    v_result := 'DENIED'; v_reason := 'PURPOSE_NOT_PERMITTED';
  ELSIF p_request.requested_redaction_profile_version <> v_evidence.redaction_profile_version THEN
    v_result := 'DENIED'; v_reason := 'REDACTION_PROFILE_MISMATCH';
  ELSIF p_request.access_result = 'DENIED' THEN
    v_result := 'DENIED'; v_reason := p_request.reason_code;
  ELSE
    v_result := 'RECORDED'; v_reason := p_request.reason_code;
  END IF;
  INSERT INTO freebyrd_evidence_audit.evidence_access_audit(evidence_access_audit_id, evidence_reference_id, request_id,
    principal_ref, correlation_id, tenant_id, location_id, scope_kind, purpose_code, requested_disclosure,
    access_result, reason_code, redaction_profile_version, accessed_at_utc)
  VALUES (v_id, p_request.evidence_reference_id, p_request.request_id, p_request.principal_ref,
    p_request.correlation_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
    p_request.purpose_code, p_request.requested_disclosure, v_result, v_reason,
    p_request.requested_redaction_profile_version, v_now);
  RETURN QUERY SELECT p_request.request_id, v_id, v_result, v_reason,
    CASE WHEN v_result = 'RECORDED' THEN 'SUCCESS' ELSE 'RESTRICTED' END, v_now;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_evidence_audit.record_raw_evidence_reference_v1(
  freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_evidence_audit.record_evidence_access_v1(
  freebyrd_evidence_audit.fb_u5_evidence_access_request_v1) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.record_raw_evidence_reference_v1(
  freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1) TO fb_event_ingress_normalization_definer;
COMMENT ON FUNCTION freebyrd_evidence_audit.record_raw_evidence_reference_v1(freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1)
  IS 'U5 D1 sealed internal raw-evidence-reference write; sole non-owner grantee fb_event_ingress_normalization_definer; no raw content, scope binding or effect.';
COMMENT ON FUNCTION freebyrd_evidence_audit.record_evidence_access_v1(freebyrd_evidence_audit.fb_u5_evidence_access_request_v1)
  IS 'U5 purpose-bound evidence-access audit; records a decision only and never returns or releases raw evidence.';
RESET ROLE;

SET ROLE fb_event_ingress_normalization_definer;

-- Raw-first capture: evidence reference (through the sealed D1 port) + lineage RAW_RECORDED + one frozen audit
-- append, in one outer transaction. No parse, scope resolution, U6 call or canonicalization.
CREATE FUNCTION freebyrd_event_ingress_normalization.capture_raw_ingress_v1(
  p_envelope freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1
) RETURNS TABLE(request_id uuid, lineage_id uuid, evidence_reference_id uuid, evidence_reference_digest bytea,
  lineage_state text, classification text, reason_code text, recorded_at_utc timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_existing record;
  v_by_key record;
  v_evidence record;
  v_write freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1;
  v_lineage uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_envelope IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CAPTURE_REQUEST_REQUIRED';
  END IF;
  IF p_envelope.contract_name IS DISTINCT FROM 'freebyrd.u5.raw-ingress-envelope'
     OR p_envelope.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_envelope.request_id, p_envelope.idempotency_key, p_envelope.tenant_id, p_envelope.scope_kind,
       p_envelope.principal_ref, p_envelope.correlation_id, p_envelope.request_digest, p_envelope.provenance_digest,
       p_envelope.classification, p_envelope.source_kind, p_envelope.source_system_code,
       p_envelope.source_delivery_key_hash, p_envelope.opaque_reference_class, p_envelope.opaque_storage_reference,
       p_envelope.content_sha256, p_envelope.content_byte_length, p_envelope.redaction_profile_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CAPTURE_REQUEST_INCOMPLETE';
  END IF;
  IF p_envelope.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_envelope.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_envelope.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_envelope.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_envelope.scope_kind);
  IF octet_length(p_envelope.request_digest) <> 32 OR octet_length(p_envelope.provenance_digest) <> 32
     OR octet_length(p_envelope.source_delivery_key_hash) <> 32 OR octet_length(p_envelope.content_sha256) <> 32
     OR p_envelope.content_byte_length < 0
     OR p_envelope.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_envelope.source_kind NOT IN ('LOCAL_SYNTHETIC','FUTURE_ADAPTER')
     OR p_envelope.source_system_code !~ '^[A-Z][A-Z0-9_]{2,127}$'
     OR p_envelope.opaque_reference_class <> 'LOCAL_SYNTHETIC_OPAQUE_REFERENCE'
     OR p_envelope.opaque_storage_reference !~ '^opaque:[0-9a-f]{64}$'
     OR length(p_envelope.claimed_source_reference) > 256 OR length(p_envelope.claimed_source_schema) > 128
     OR length(p_envelope.claimed_source_time_text) > 64
     OR p_envelope.claimed_source_reference ~ '(://|@|\s)' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CAPTURE_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u5.raw-ingress-envelope/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_envelope.tenant_id::text, p_envelope.location_id::text, p_envelope.scope_kind,
      p_envelope.principal_ref::text, p_envelope.actor_ref::text, encode(p_envelope.provenance_digest,'hex'),
      p_envelope.classification,
      to_char(p_envelope.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_envelope.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_envelope.source_kind, p_envelope.source_system_code, encode(p_envelope.source_delivery_key_hash,'hex'),
      p_envelope.claimed_source_reference, p_envelope.claimed_source_schema, p_envelope.claimed_source_time_text,
      p_envelope.opaque_reference_class, p_envelope.opaque_storage_reference, encode(p_envelope.content_sha256,'hex'),
      p_envelope.content_byte_length::text, p_envelope.redaction_profile_version]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_envelope.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_REQUEST_DIGEST_MISMATCH';
  END IF;
  IF p_envelope.source_kind <> 'LOCAL_SYNTHETIC' THEN
    RETURN QUERY SELECT p_envelope.request_id, NULL::uuid, NULL::uuid, NULL::bytea, NULL::text,
      'RESTRICTED'::text, 'SOURCE_KIND_NOT_EXECUTABLE'::text, v_now;
    RETURN;
  END IF;
  -- Idempotency domain: source system + delivery hash (Rev-5 §5.3); the capture key is also unique.
  PERFORM pg_advisory_xact_lock(hashtextextended('u5-capture|' || p_envelope.source_system_code || '|'
    || encode(p_envelope.source_delivery_key_hash,'hex'), 0));
  SELECT l.lineage_id, l.raw_evidence_reference_id, l.evidence_reference_digest, l.current_state, l.content_sha256,
         l.capture_request_digest, l.capture_idempotency_key
    INTO v_existing FROM freebyrd_event_ingress_normalization.ingress_lineage l
    WHERE l.source_system_code = p_envelope.source_system_code
      AND l.source_delivery_key_hash = p_envelope.source_delivery_key_hash AND l.root_lineage_id = l.lineage_id;
  IF FOUND THEN
    IF v_existing.content_sha256 = p_envelope.content_sha256 AND v_existing.capture_request_digest = v_digest THEN
      RETURN QUERY SELECT p_envelope.request_id, v_existing.lineage_id, v_existing.raw_evidence_reference_id,
        v_existing.evidence_reference_digest, v_existing.current_state::text, 'DUPLICATE_SUCCESS'::text,
        'CAPTURE_ALREADY_RECORDED'::text, v_now;
    ELSE
      RETURN QUERY SELECT p_envelope.request_id, NULL::uuid, NULL::uuid, NULL::bytea, NULL::text,
        'RESTRICTED'::text, 'SOURCE_DELIVERY_KEY_COLLISION'::text, v_now;
    END IF;
    RETURN;
  END IF;
  SELECT l.lineage_id INTO v_by_key FROM freebyrd_event_ingress_normalization.ingress_lineage l
    WHERE l.capture_idempotency_key = p_envelope.idempotency_key;
  IF FOUND THEN
    RETURN QUERY SELECT p_envelope.request_id, NULL::uuid, NULL::uuid, NULL::bytea, NULL::text,
      'REJECTED'::text, 'IDEMPOTENCY_CONFLICT'::text, v_now;
    RETURN;
  END IF;
  v_write := ROW('freebyrd.u5.raw-evidence-reference-write', '1', p_envelope.request_id, p_envelope.idempotency_key,
    p_envelope.tenant_id, p_envelope.location_id, p_envelope.scope_kind, p_envelope.principal_ref, p_envelope.actor_ref,
    p_envelope.correlation_id, p_envelope.causation_id, NULL::bytea, p_envelope.provenance_digest,
    p_envelope.classification, p_envelope.occurred_at_utc, p_envelope.received_at_utc, p_envelope.source_kind,
    p_envelope.source_system_code, p_envelope.source_delivery_key_hash, p_envelope.opaque_reference_class,
    p_envelope.opaque_storage_reference, p_envelope.content_sha256, p_envelope.content_byte_length,
    p_envelope.redaction_profile_version)::freebyrd_evidence_audit.fb_u5_raw_evidence_reference_write_request_v1;
  v_write.request_digest := sha256(convert_to('freebyrd.u5.raw-evidence-reference-write/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_write.tenant_id::text, v_write.location_id::text, v_write.scope_kind,
      v_write.principal_ref::text, v_write.actor_ref::text, encode(v_write.provenance_digest,'hex'),
      v_write.classification, v_write.source_kind, v_write.source_system_code,
      encode(v_write.source_delivery_key_hash,'hex'), v_write.opaque_reference_class,
      v_write.opaque_storage_reference, encode(v_write.content_sha256,'hex'),
      v_write.content_byte_length::text, v_write.redaction_profile_version]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  SELECT * INTO v_evidence FROM freebyrd_evidence_audit.record_raw_evidence_reference_v1(v_write);
  IF v_evidence.disposition NOT IN ('SUCCESS','DUPLICATE_SUCCESS') THEN
    RETURN QUERY SELECT p_envelope.request_id, NULL::uuid, NULL::uuid, NULL::bytea, NULL::text,
      v_evidence.disposition, v_evidence.reason_code, v_now;
    RETURN;
  END IF;
  INSERT INTO freebyrd_event_ingress_normalization.ingress_lineage(lineage_id, root_lineage_id,
    raw_evidence_reference_id, evidence_reference_digest, source_kind, source_system_code, source_delivery_key_hash,
    content_sha256, claimed_source_reference, claimed_source_schema, claimed_source_time_text, data_classification,
    redaction_profile_version, capture_idempotency_key, capture_request_digest, captured_by_principal_ref,
    correlation_id, causation_id, current_state, state_version, state_entered_at_utc, created_at_utc)
  VALUES (v_lineage, v_lineage, v_evidence.evidence_reference_id, v_evidence.evidence_reference_digest,
    p_envelope.source_kind, p_envelope.source_system_code, p_envelope.source_delivery_key_hash,
    p_envelope.content_sha256, p_envelope.claimed_source_reference, p_envelope.claimed_source_schema,
    p_envelope.claimed_source_time_text, p_envelope.classification, p_envelope.redaction_profile_version,
    p_envelope.idempotency_key, v_digest, p_envelope.principal_ref, p_envelope.correlation_id,
    p_envelope.causation_id, 'RAW_RECORDED', 1, v_now, v_now);
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_envelope.tenant_id, p_envelope.location_id,
    p_envelope.principal_ref, 'U5_INGRESS_RUNTIME', 'U5_INGRESS_LINEAGE', v_lineage, 'U5_RAW_INGRESS_CAPTURED',
    'SUCCESS', p_envelope.correlation_id, p_envelope.causation_id, 'u5-capture:' || v_lineage::text,
    encode(v_digest,'hex'));
  RETURN QUERY SELECT p_envelope.request_id, v_lineage, v_evidence.evidence_reference_id,
    v_evidence.evidence_reference_digest, 'RAW_RECORDED'::text, 'SUCCESS'::text, 'RAW_RECORDED'::text, v_now;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.capture_raw_ingress_v1(
  freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.capture_raw_ingress_v1(freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1)
  IS 'U5 raw-first LOCAL_SYNTHETIC capture: one evidence reference, one RAW_RECORDED lineage, one frozen audit append; no parse or canonicalization.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_evidence_audit FROM fb_evidence_audit_definer;
REVOKE CREATE ON SCHEMA freebyrd_event_ingress_normalization FROM fb_event_ingress_normalization_definer;
INSERT INTO freebyrd_event_ingress_normalization.unit5_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010301', 'event-ingress-normalization+evidence-audit',
  'Raw-first opaque evidence reference, access audit, ingress lineage, record_raw_evidence_reference_v1, record_evidence_access_v1 and capture_raw_ingress_v1.', 1,
  'Assert U5/U6 role fixture; additive schema/tables/types/functions; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable synthetic database only.',
  'Additive only; frozen Unit 1-4 objects unchanged; evidence-audit extended with new tables only.',
  'Discard synthetic database and reapply Units 2-4, role fixtures, then the U5/U6 migrations in order.',
  'db/verification/unit5-u6-foundation-verification.sql#m301', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
