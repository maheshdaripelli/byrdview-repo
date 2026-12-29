-- up migration
-- unit5_control: migration_id=202610010302; module_owner=event-ingress-normalization; schema_version=1; purpose=per-lineage immutable scope-binding snapshot, dedup key, append-only scope resolution and quarantine.
-- unit5_control: forward_plan=assert M301 and U6 M402; create the four M302 relations with scope-spine FKs only after verified binding; no positive binding is asserted without the U6 M402 binding read (work order §4.2).
-- unit5_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit5_control: compatibility=additive only; U5 never creates, rebinds or duplicates the U6 crosswalk; frozen Unit 1-4 objects unchanged.
-- unit5_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit5_control: local_recovery=discard synthetic database and reapply Units 2-4, role fixtures, then M301, M401, M402, M302, M303, M304.
-- unit5_control: validation=db/verification/unit5-u6-foundation-verification.sql#m302; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regclass('freebyrd_event_ingress_normalization.ingress_lineage') IS NULL
     OR to_regprocedure('freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1(freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1)') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_PREDECESSOR_M301_M402_MISSING';
  END IF;
  IF to_regclass('freebyrd_event_ingress_normalization.ingress_scope_resolution') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_migration;

-- Per-lineage immutable resolution snapshot of the U6 binding-read result (typed UUID+digest references only).
CREATE TABLE freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot (
  binding_snapshot_id uuid PRIMARY KEY,
  lineage_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  binding_contract_name varchar(128) NOT NULL,
  binding_contract_version varchar(32) NOT NULL,
  binding_reference_id uuid NOT NULL,
  binding_reference_digest bytea NOT NULL CHECK (octet_length(binding_reference_digest) = 32),
  binding_result_digest bytea NOT NULL CHECK (octet_length(binding_result_digest) = 32),
  lifecycle_fact_digest bytea NOT NULL CHECK (octet_length(lifecycle_fact_digest) = 32),
  provider_connection_id uuid NOT NULL,
  source_system_code varchar(128) NOT NULL,
  source_entity_type varchar(64) NOT NULL,
  source_scope_key_hash bytea NOT NULL CHECK (octet_length(source_scope_key_hash) = 32),
  source_object_key_hash bytea NOT NULL CHECK (octet_length(source_object_key_hash) = 32),
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  canonical_object_type varchar(64) NULL,
  canonical_object_id uuid NULL,
  canonical_object_digest bytea NULL CHECK (canonical_object_digest IS NULL OR octet_length(canonical_object_digest) = 32),
  verification_basis_ref uuid NOT NULL,
  binding_observed_at_utc timestamptz NOT NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT ingress_scope_binding_snapshot_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT ingress_scope_binding_snapshot_object_pair CHECK ((canonical_object_type IS NULL) = (canonical_object_id IS NULL)),
  CONSTRAINT ingress_scope_binding_snapshot_lineage_digest_unique UNIQUE (lineage_id, binding_result_digest),
  CONSTRAINT ingress_scope_binding_snapshot_source_unique UNIQUE NULLS NOT DISTINCT (source_system_code, source_entity_type,
    source_scope_key_hash, source_object_key_hash, tenant_id, location_id),
  CONSTRAINT ingress_scope_binding_snapshot_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ingress_scope_binding_snapshot_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX ingress_scope_binding_snapshot_source_idx ON freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot
  (source_system_code, source_scope_key_hash);
CREATE INDEX ingress_scope_binding_snapshot_scope_idx ON freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot
  (tenant_id, location_id);

CREATE TABLE freebyrd_event_ingress_normalization.ingress_dedup_key (
  dedup_key_id uuid PRIMARY KEY,
  surviving_lineage_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  binding_snapshot_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot(binding_snapshot_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  source_system_code varchar(128) NOT NULL,
  source_reference_hash bytea NOT NULL CHECK (octet_length(source_reference_hash) = 32),
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT ingress_dedup_key_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT ingress_dedup_key_source_unique UNIQUE NULLS NOT DISTINCT (source_system_code, source_reference_hash,
    tenant_id, location_id, scope_kind),
  CONSTRAINT ingress_dedup_key_surviving_unique UNIQUE (surviving_lineage_id),
  CONSTRAINT ingress_dedup_key_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ingress_dedup_key_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX ingress_dedup_key_lookup_idx ON freebyrd_event_ingress_normalization.ingress_dedup_key (source_system_code, source_reference_hash);

-- Append-only resolution decisions (restrictive decisions carry reason-only diagnostics).
CREATE TABLE freebyrd_event_ingress_normalization.ingress_scope_resolution (
  resolution_id uuid PRIMARY KEY,
  lineage_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  attempt_no integer NOT NULL CHECK (attempt_no >= 1),
  binding_snapshot_id uuid NULL REFERENCES freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot(binding_snapshot_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ingress_mapping_revision_id uuid NULL,
  parsed_source_reference_hash bytea NULL CHECK (parsed_source_reference_hash IS NULL OR octet_length(parsed_source_reference_hash) = 32),
  parsed_source_schema varchar(128) NULL,
  parsed_observed_at_utc timestamptz NULL,
  parsed_provider_created_at_utc timestamptz NULL,
  binding_result_digest bytea NULL CHECK (binding_result_digest IS NULL OR octet_length(binding_result_digest) = 32),
  result_state varchar(32) NOT NULL CHECK (result_state IN ('SCOPE_RESOLVED','CANONICALIZED','DUPLICATE','QUARANTINED','RESTRICTED')),
  reason_code varchar(64) NOT NULL,
  decision_digest bytea NOT NULL CHECK (octet_length(decision_digest) = 32),
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  tenant_id uuid NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  decider_principal_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  decided_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT ingress_scope_resolution_attempt_unique UNIQUE (lineage_id, attempt_no),
  CONSTRAINT ingress_scope_resolution_decision_unique UNIQUE (lineage_id, decision_digest),
  CONSTRAINT ingress_scope_resolution_key_unique UNIQUE (idempotency_key),
  CONSTRAINT ingress_scope_resolution_positive_fields CHECK (
    result_state IN ('SCOPE_RESOLVED','CANONICALIZED','DUPLICATE')
    OR (binding_snapshot_id IS NULL AND ingress_mapping_revision_id IS NULL AND parsed_source_reference_hash IS NULL
        AND parsed_source_schema IS NULL AND parsed_observed_at_utc IS NULL AND parsed_provider_created_at_utc IS NULL)),
  CONSTRAINT ingress_scope_resolution_scope_shape CHECK ((tenant_id IS NULL AND location_id IS NULL AND scope_kind IS NULL)
    OR (tenant_id IS NOT NULL AND scope_kind = 'TENANT' AND location_id IS NULL)
    OR (tenant_id IS NOT NULL AND scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT ingress_scope_resolution_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ingress_scope_resolution_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX ingress_scope_resolution_lineage_time_idx ON freebyrd_event_ingress_normalization.ingress_scope_resolution (lineage_id, decided_at_utc);
CREATE INDEX ingress_scope_resolution_state_reason_idx ON freebyrd_event_ingress_normalization.ingress_scope_resolution (result_state, reason_code);

CREATE TABLE freebyrd_event_ingress_normalization.ingress_quarantine (
  quarantine_id uuid PRIMARY KEY,
  lineage_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  resolution_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_scope_resolution(resolution_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  raw_evidence_reference_id uuid NOT NULL REFERENCES freebyrd_evidence_audit.raw_evidence_reference(evidence_reference_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  reason_code varchar(64) NOT NULL,
  detail_code varchar(64) NOT NULL,
  data_classification varchar(16) NOT NULL CHECK (data_classification IN ('TBD','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  quarantined_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT ingress_quarantine_resolution_unique UNIQUE (resolution_id),
  CONSTRAINT ingress_quarantine_lineage_reason_unique UNIQUE (lineage_id, reason_code, resolution_id)
);
CREATE INDEX ingress_quarantine_reason_time_idx ON freebyrd_event_ingress_normalization.ingress_quarantine (reason_code, quarantined_at_utc);
CREATE INDEX ingress_quarantine_evidence_idx ON freebyrd_event_ingress_normalization.ingress_quarantine (raw_evidence_reference_id);

ALTER TABLE freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_dedup_key ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_dedup_key FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_scope_resolution ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_scope_resolution FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_quarantine ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_quarantine FORCE ROW LEVEL SECURITY;
-- Scoped rows: exact tenant + null-safe location context. Dedup lookups are tenant-scoped (a collision is per scope).
CREATE POLICY u5_ingress_scope_binding_snapshot_definer_scope ON freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u5_ingress_dedup_key_definer_scope ON freebyrd_event_ingress_normalization.ingress_dedup_key
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
-- Resolution/quarantine rows may be pre-scope (restrictive decisions): definer-only, scoped when a tenant is present.
CREATE POLICY u5_ingress_scope_resolution_definer ON freebyrd_event_ingress_normalization.ingress_scope_resolution
  TO fb_event_ingress_normalization_definer
  USING (tenant_id IS NULL OR tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id IS NULL OR tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_ingress_quarantine_definer ON freebyrd_event_ingress_normalization.ingress_quarantine
  TO fb_event_ingress_normalization_definer USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot,
  freebyrd_event_ingress_normalization.ingress_dedup_key, freebyrd_event_ingress_normalization.ingress_scope_resolution,
  freebyrd_event_ingress_normalization.ingress_quarantine FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot,
  freebyrd_event_ingress_normalization.ingress_dedup_key, freebyrd_event_ingress_normalization.ingress_scope_resolution,
  freebyrd_event_ingress_normalization.ingress_quarantine TO fb_event_ingress_normalization_definer;

COMMENT ON TABLE freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot IS 'U5: per-lineage immutable snapshot of the U6 M402 binding-read result (crosswalk UUID+digest, binding/lifecycle digests); not an external-ID map.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.ingress_dedup_key IS 'U5: one surviving lineage per source reference and scope; a collision returns the survivor as DUPLICATE and never merges.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.ingress_scope_resolution IS 'U5: append-only scope/canonicalization decision; restrictive decisions carry reason-only diagnostics.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.ingress_quarantine IS 'U5: immutable quarantine decision; copies neither raw locator nor content; never unquarantined in place.';
INSERT INTO freebyrd_event_ingress_normalization.unit5_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010302', 'event-ingress-normalization',
  'Per-lineage scope-binding snapshot, dedup key, append-only scope resolution and quarantine.', 1,
  'Assert M301 and U6 M402; additive relations with scope-spine FKs only after verified binding.',
  'Short additive catalog locks in an empty disposable synthetic database only.',
  'Additive only; U5 never creates or rebinds the U6 crosswalk.',
  'Discard synthetic database and reapply Units 2-4, role fixtures, then the U5/U6 migrations in order.',
  'db/verification/unit5-u6-foundation-verification.sql#m302', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
