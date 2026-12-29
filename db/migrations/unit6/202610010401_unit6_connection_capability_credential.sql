-- up migration
-- unit6_control: migration_id=202610010401; module_owner=provider-capability-health+provider-adapters; schema_version=1; purpose=U6 foundation: static local adapter registry, provider connection, credential reference, capability facts, setup ports and the N2 lifecycle-fact read.
-- unit6_control: forward_plan=assert U5 M301 and U6 roles; create freebyrd_provider_capability_health and freebyrd_provider_adapters; seed exactly the two static local adapter identities (D2 §3.1); create three setup ports and read_provider_connection_lifecycle_fact_v1 (N2) as their final owner; temporary CREATE revoked in-migration.
-- unit6_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit6_control: compatibility=additive only; frozen Unit 1-4 and U5 M301 objects unchanged; scope-spine FKs only; no endpoint, SDK, secret, network setting, real adapter or M403 callable.
-- unit6_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit6_control: local_recovery=discard synthetic database and reapply Units 2-4, role fixtures, then M301, M401, M402, M302, M303, M304.
-- unit6_control: validation=db/verification/unit5-u6-foundation-verification.sql#m401; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regprocedure('freebyrd_event_ingress_normalization.capture_raw_ingress_v1(freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1)') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_PREDECESSOR_M301_MISSING';
  END IF;
  IF to_regnamespace('freebyrd_provider_capability_health') IS NOT NULL
     OR to_regnamespace('freebyrd_provider_adapters') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_CATALOG_COLLISION';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles mr ON mr.oid=m.member
      WHERE r.rolname='fb_provider_capability_health_definer' AND mr.rolname='fb_migration' AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option)
     OR NOT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles mr ON mr.oid=m.member
      WHERE r.rolname='fb_provider_adapters_definer' AND mr.rolname='fb_migration' AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_ROLE_PRECONDITION_MEMBERSHIP';
  END IF;
END $$;

CREATE SCHEMA freebyrd_provider_capability_health AUTHORIZATION fb_migration;
CREATE SCHEMA freebyrd_provider_adapters AUTHORIZATION fb_migration;
SET ROLE fb_migration;
REVOKE ALL ON SCHEMA freebyrd_provider_capability_health FROM PUBLIC;
REVOKE ALL ON SCHEMA freebyrd_provider_adapters FROM PUBLIC;

CREATE TABLE freebyrd_provider_capability_health.unit6_foundation_migration_metadata (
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
ALTER TABLE freebyrd_provider_capability_health.unit6_foundation_migration_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.unit6_foundation_migration_metadata FORCE ROW LEVEL SECURITY;
CREATE POLICY unit6_foundation_migration_metadata_owner_all ON freebyrd_provider_capability_health.unit6_foundation_migration_metadata
  TO fb_migration USING (true) WITH CHECK (true);
REVOKE ALL ON TABLE freebyrd_provider_capability_health.unit6_foundation_migration_metadata FROM PUBLIC;
COMMENT ON TABLE freebyrd_provider_capability_health.unit6_foundation_migration_metadata IS 'U6 foundation migration-control register (M401-M402); local/test control metadata, not capability authority.';

-- D2 §3.1: exactly two static, immutable, migration-owned local adapter identities. The identity CHECK forbids any
-- other row and any mutation of either identity into a real/provider-enabled adapter.
CREATE TABLE freebyrd_provider_adapters.adapter_registry (
  adapter_registry_id uuid PRIMARY KEY,
  adapter_code varchar(64) NOT NULL,
  adapter_version varchar(32) NOT NULL,
  implementation_digest bytea NOT NULL CHECK (octet_length(implementation_digest) = 32),
  adapter_class varchar(40) NOT NULL CHECK (adapter_class IN ('NULL_READ_ADAPTER','LOCAL_SYNTHETIC_READ_ADAPTER','FUTURE_REAL_READ_ADAPTER')),
  contract_name varchar(128) NOT NULL,
  contract_version varchar(32) NOT NULL,
  supported_capability_digest bytea NOT NULL CHECK (octet_length(supported_capability_digest) = 32),
  registry_state varchar(16) NOT NULL CHECK (registry_state IN ('REGISTERED','REVOKED')),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at_utc timestamptz NULL,
  revocation_reason_code varchar(64) NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT adapter_registry_code_version_unique UNIQUE (adapter_code, adapter_version),
  CONSTRAINT adapter_registry_implementation_unique UNIQUE (implementation_digest),
  CONSTRAINT adapter_registry_static_local_identity CHECK (
    registry_state = 'REGISTERED' AND revoked_at_utc IS NULL AND revocation_reason_code IS NULL AND (
      (adapter_registry_id = 'b6000000-0000-4000-8000-000000000001' AND adapter_code = 'NULL_READ_ADAPTER'
        AND adapter_class = 'NULL_READ_ADAPTER')
      OR (adapter_registry_id = 'b6000000-0000-4000-8000-000000000002' AND adapter_code = 'LOCAL_SYNTHETIC_READ_ADAPTER'
        AND adapter_class = 'LOCAL_SYNTHETIC_READ_ADAPTER')))
);
INSERT INTO freebyrd_provider_adapters.adapter_registry(adapter_registry_id, adapter_code, adapter_version,
  implementation_digest, adapter_class, contract_name, contract_version, supported_capability_digest, registry_state)
VALUES
  ('b6000000-0000-4000-8000-000000000001', 'NULL_READ_ADAPTER', '1',
   sha256(convert_to('freebyrd.u6.adapter-implementation/NULL_READ_ADAPTER/1','UTF8')), 'NULL_READ_ADAPTER',
   'freebyrd.u6.provider-read-adapter', '1', sha256(convert_to('freebyrd.u6.capabilities/NONE','UTF8')), 'REGISTERED'),
  ('b6000000-0000-4000-8000-000000000002', 'LOCAL_SYNTHETIC_READ_ADAPTER', '1',
   sha256(convert_to('freebyrd.u6.adapter-implementation/LOCAL_SYNTHETIC_READ_ADAPTER/1','UTF8')), 'LOCAL_SYNTHETIC_READ_ADAPTER',
   'freebyrd.u6.provider-read-adapter', '1',
   sha256(convert_to('freebyrd.u6.capabilities/LOCAL_SYNTHETIC_READ|LOCAL_SYNTHETIC_READBACK|LOCAL_SYNTHETIC_INBOUND','UTF8')), 'REGISTERED');

-- N2 §3.1: the nine literal source fields are named exactly; the health definer may SELECT only those nine.
CREATE TABLE freebyrd_provider_capability_health.provider_connection (
  provider_connection_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  adapter_registry_id uuid NOT NULL REFERENCES freebyrd_provider_adapters.adapter_registry(adapter_registry_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  connection_kind text NOT NULL CHECK (connection_kind IN ('LOCAL_SYNTHETIC','NULL','FUTURE_REAL')),
  connection_lifecycle text NOT NULL CHECK (connection_lifecycle IN ('DRAFT','OBSERVING','CERTIFIED','SUSPENDED','REVOKED')),
  connection_configuration_digest bytea NOT NULL CHECK (octet_length(connection_configuration_digest) = 32),
  connection_version bigint NOT NULL CHECK (connection_version >= 1),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  provider_family_code varchar(64) NOT NULL CHECK (provider_family_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  credential_reference_id uuid NULL,
  registration_idempotency_key uuid NOT NULL,
  registration_request_digest bytea NOT NULL CHECK (octet_length(registration_request_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT provider_connection_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT provider_connection_kind_registry CHECK (
    (connection_kind = 'LOCAL_SYNTHETIC' AND adapter_registry_id = 'b6000000-0000-4000-8000-000000000002')
    OR (connection_kind = 'NULL' AND adapter_registry_id = 'b6000000-0000-4000-8000-000000000001')
    OR (connection_kind = 'FUTURE_REAL' AND adapter_registry_id NOT IN
      ('b6000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000002'))),
  CONSTRAINT provider_connection_scope_key_unique UNIQUE (provider_connection_id, tenant_id, scope_location_key),
  CONSTRAINT provider_connection_identity_unique UNIQUE NULLS NOT DISTINCT
    (tenant_id, location_id, provider_family_code, connection_configuration_digest),
  CONSTRAINT provider_connection_registration_key_unique UNIQUE (tenant_id, registration_idempotency_key),
  CONSTRAINT provider_connection_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT provider_connection_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX provider_connection_one_active_local_unique ON freebyrd_provider_capability_health.provider_connection
  (tenant_id, scope_location_key, provider_family_code) WHERE connection_kind = 'LOCAL_SYNTHETIC' AND connection_lifecycle <> 'REVOKED';
CREATE INDEX provider_connection_registry_idx ON freebyrd_provider_capability_health.provider_connection (adapter_registry_id);

CREATE TABLE freebyrd_provider_capability_health.provider_credential_reference (
  credential_reference_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  broker_lease_locator_digest bytea NOT NULL CHECK (octet_length(broker_lease_locator_digest) = 32),
  credential_version integer NOT NULL CHECK (credential_version >= 1),
  permitted_adapter_code varchar(64) NOT NULL,
  permitted_adapter_version varchar(32) NOT NULL,
  lease_not_after_utc timestamptz NOT NULL,
  reference_state varchar(16) NOT NULL CHECK (reference_state IN ('REGISTERED','REVOKED','EXPIRED')),
  evidence_reference_id uuid NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT provider_credential_reference_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT provider_credential_reference_version_unique UNIQUE (provider_connection_id, credential_version)
);

CREATE TABLE freebyrd_provider_capability_health.capability_manifest (
  capability_manifest_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  capability_code varchar(64) NOT NULL CHECK (capability_code IN ('LOCAL_SYNTHETIC_READ','LOCAL_SYNTHETIC_READBACK','LOCAL_SYNTHETIC_INBOUND')),
  target_type varchar(64) NOT NULL,
  target_id uuid NOT NULL,
  target_digest bytea NOT NULL CHECK (octet_length(target_digest) = 32),
  contract_name varchar(128) NOT NULL,
  contract_version varchar(32) NOT NULL,
  descriptor_digest bytea NOT NULL CHECK (octet_length(descriptor_digest) = 32),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  manifest_state varchar(16) NOT NULL CHECK (manifest_state IN ('DECLARED','CERTIFIED','REVOKED')),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT capability_manifest_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT capability_manifest_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  CONSTRAINT capability_manifest_exact_unique UNIQUE (provider_connection_id, capability_code, target_type, target_id,
    contract_version, descriptor_digest)
);

CREATE TABLE freebyrd_provider_capability_health.capability_health_observation (
  capability_health_observation_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  capability_manifest_id uuid NOT NULL REFERENCES freebyrd_provider_capability_health.capability_manifest(capability_manifest_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  health_state varchar(16) NOT NULL CHECK (health_state IN ('UNKNOWN','HEALTHY','DEGRADED','STALE','UNAVAILABLE')),
  observed_at_utc timestamptz NOT NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  freshness_deadline_utc timestamptz NOT NULL,
  evidence_digest bytea NOT NULL CHECK (octet_length(evidence_digest) = 32),
  fixture_digest bytea NOT NULL CHECK (octet_length(fixture_digest) = 32),
  observer_kind varchar(32) NOT NULL CHECK (observer_kind = 'LOCAL_SYNTHETIC_FIXTURE'),
  correlation_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT capability_health_observation_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT capability_health_observation_fresh CHECK (freshness_deadline_utc > observed_at_utc),
  CONSTRAINT capability_health_observation_digest_unique UNIQUE (provider_connection_id, capability_manifest_id, evidence_digest),
  CONSTRAINT capability_health_observation_key_unique UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX capability_health_observation_current_idx ON freebyrd_provider_capability_health.capability_health_observation
  (provider_connection_id, capability_manifest_id, recorded_at_utc DESC);

CREATE TABLE freebyrd_provider_capability_health.capability_certification (
  capability_certification_id uuid PRIMARY KEY,
  capability_manifest_id uuid NOT NULL REFERENCES freebyrd_provider_capability_health.capability_manifest(capability_manifest_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  certification_contract_name varchar(128) NOT NULL,
  certification_contract_version varchar(32) NOT NULL,
  verifier_reference_id uuid NOT NULL,
  evidence_digest bytea NOT NULL CHECK (octet_length(evidence_digest) = 32),
  certification_status varchar(16) NOT NULL CHECK (certification_status IN ('VALID','EXPIRED','REVOKED','UNSUPPORTED','UNKNOWN')),
  effective_from_utc timestamptz NOT NULL,
  expires_at_utc timestamptz NOT NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT capability_certification_window CHECK (expires_at_utc > effective_from_utc),
  CONSTRAINT capability_certification_digest_unique UNIQUE (capability_manifest_id, evidence_digest),
  CONSTRAINT capability_certification_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT capability_certification_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX capability_certification_status_idx ON freebyrd_provider_capability_health.capability_certification
  (capability_manifest_id, certification_status, effective_from_utc);

CREATE TABLE freebyrd_provider_capability_health.capability_revocation (
  capability_revocation_id uuid PRIMARY KEY,
  provider_connection_id uuid NOT NULL,
  capability_manifest_id uuid NULL REFERENCES freebyrd_provider_capability_health.capability_manifest(capability_manifest_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  reason_code varchar(64) NOT NULL CHECK (reason_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  evidence_digest bytea NOT NULL CHECK (octet_length(evidence_digest) = 32),
  effective_at_utc timestamptz NOT NULL,
  revoked_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_principal_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  prior_connection_version bigint NOT NULL,
  resulting_connection_version bigint NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT capability_revocation_connection_fk FOREIGN KEY (provider_connection_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT capability_revocation_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT capability_revocation_version_step CHECK (resulting_connection_version = prior_connection_version + 1)
);

CREATE TABLE freebyrd_provider_capability_health.reconciliation_capability (
  reconciliation_capability_id uuid PRIMARY KEY,
  capability_manifest_id uuid NOT NULL REFERENCES freebyrd_provider_capability_health.capability_manifest(capability_manifest_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  readback_contract_name varchar(128) NOT NULL,
  readback_contract_version varchar(32) NOT NULL,
  query_key_schema_digest bytea NOT NULL CHECK (octet_length(query_key_schema_digest) = 32),
  max_age_seconds integer NOT NULL CHECK (max_age_seconds > 0),
  rate_window_seconds integer NOT NULL CHECK (rate_window_seconds > 0),
  capability_certification_id uuid NULL REFERENCES freebyrd_provider_capability_health.capability_certification(capability_certification_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  capability_state varchar(16) NOT NULL CHECK (capability_state IN ('DECLARED','VALID','REVOKED')),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT reconciliation_capability_contract_unique UNIQUE (capability_manifest_id, readback_contract_name, readback_contract_version),
  CONSTRAINT reconciliation_capability_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT reconciliation_capability_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

ALTER TABLE freebyrd_provider_adapters.adapter_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_adapters.adapter_registry FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.provider_connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.provider_connection FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.provider_credential_reference ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.provider_credential_reference FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_manifest ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_manifest FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_health_observation ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_health_observation FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_certification ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_certification FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_revocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.capability_revocation FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.reconciliation_capability ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_provider_capability_health.reconciliation_capability FORCE ROW LEVEL SECURITY;

CREATE POLICY u6_adapter_registry_adapters_definer_read ON freebyrd_provider_adapters.adapter_registry
  FOR SELECT TO fb_provider_adapters_definer USING (true);
-- N2 §4.2: health-definer-only, exact tenant + null-safe location + scope-kind equality with the transaction context.
CREATE POLICY u6_provider_connection_health_definer_scope ON freebyrd_provider_capability_health.provider_connection
  TO fb_provider_capability_health_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id()
    AND scope_kind = CASE WHEN freebyrd_control.optional_location_id() IS NULL THEN 'TENANT' ELSE 'LOCATION' END)
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id()
    AND scope_kind = CASE WHEN freebyrd_control.optional_location_id() IS NULL THEN 'TENANT' ELSE 'LOCATION' END);
CREATE POLICY u6_capability_manifest_health_definer_scope ON freebyrd_provider_capability_health.capability_manifest
  FOR SELECT TO fb_provider_capability_health_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_capability_health_observation_health_definer_scope ON freebyrd_provider_capability_health.capability_health_observation
  TO fb_provider_capability_health_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u6_capability_revocation_health_definer_scope ON freebyrd_provider_capability_health.capability_revocation
  TO fb_provider_capability_health_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());

REVOKE ALL ON TABLE freebyrd_provider_adapters.adapter_registry, freebyrd_provider_capability_health.provider_connection,
  freebyrd_provider_capability_health.provider_credential_reference, freebyrd_provider_capability_health.capability_manifest,
  freebyrd_provider_capability_health.capability_health_observation, freebyrd_provider_capability_health.capability_certification,
  freebyrd_provider_capability_health.capability_revocation, freebyrd_provider_capability_health.reconciliation_capability FROM PUBLIC;

COMMENT ON TABLE freebyrd_provider_adapters.adapter_registry IS 'U6 provider-adapters: exactly two static migration-owned local adapter identities (NULL_READ_ADAPTER, LOCAL_SYNTHETIC_READ_ADAPTER); no endpoint, SDK, secret or network setting; immutable.';
COMMENT ON TABLE freebyrd_provider_capability_health.provider_connection IS 'U6 provider-capability-health: scoped connection identity/lifecycle; current lifecycle/version mutable only through U6 setup ports; read cross-module only via read_provider_connection_lifecycle_fact_v1 (N2).';
COMMENT ON TABLE freebyrd_provider_capability_health.provider_credential_reference IS 'U6: opaque credential lease locator digest only; never a secret, token, URI, environment key or account ID; unavailable to every runtime.';
COMMENT ON TABLE freebyrd_provider_capability_health.capability_manifest IS 'U6: immutable exact-target capability declaration; a generic capability never satisfies an exact target.';
COMMENT ON TABLE freebyrd_provider_capability_health.capability_health_observation IS 'U6: immutable synthetic health observation; never self-certifies capability.';
COMMENT ON TABLE freebyrd_provider_capability_health.capability_certification IS 'U6: immutable certification fact; not consulted by N2 or the M402 binding read (N2 B2).';
COMMENT ON TABLE freebyrd_provider_capability_health.capability_revocation IS 'U6: append-only connection/capability revocation history.';
COMMENT ON TABLE freebyrd_provider_capability_health.reconciliation_capability IS 'U6: immutable readback capability declaration; no mutation capability.';

-- Typed requests.
CREATE TYPE freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  adapter_registry_id uuid, provider_family_code text, connection_kind text, configuration_input_digest bytea,
  credential_reference_id uuid, expected_absence_digest bytea
);
CREATE TYPE freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  provider_connection_id uuid, expected_connection_version bigint, capability_manifest_id uuid, capability_code text,
  target_type text, target_id uuid, target_digest bytea, health_state text, observed_at_utc timestamptz,
  freshness_deadline_utc timestamptz, evidence_digest bytea, fixture_digest bytea
);
CREATE TYPE freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  provider_connection_id uuid, expected_connection_version bigint, reason_code text, evidence_digest bytea,
  effective_at_utc timestamptz
);
-- N2 §3.2: exact request contract (no caller lifecycle/revocation/eligibility/fact assertion).
CREATE TYPE freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1 AS (
  contract_name text, request_id uuid, idempotency_key uuid, tenant_id uuid, location_id uuid, scope_kind text,
  principal_id uuid, correlation_id uuid, causation_id uuid, provider_connection_id uuid,
  expected_connection_digest bytea, expected_connection_version bigint
);
REVOKE ALL ON TYPE freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1,
  freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1,
  freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1,
  freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1 FROM PUBLIC;

-- D1 predecessor surface for both U6 definers (no grant option; no table-backed helper, no predecessor table).
GRANT USAGE ON SCHEMA freebyrd_control, freebyrd_evidence_audit
  TO fb_provider_capability_health_definer, fb_provider_adapters_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(),
  freebyrd_control.assert_scope_context(text) TO fb_provider_capability_health_definer, fb_provider_adapters_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)
  TO fb_provider_capability_health_definer, fb_provider_adapters_definer;
GRANT USAGE ON SCHEMA freebyrd_provider_capability_health TO fb_provider_capability_health_definer;
GRANT USAGE ON SCHEMA freebyrd_provider_adapters TO fb_provider_adapters_definer;
-- Module-internal relation access. N2 §4.2: the health definer SELECTs only the nine literal provider_connection fields.
GRANT SELECT (provider_connection_id, tenant_id, location_id, scope_kind, adapter_registry_id, connection_kind,
  connection_lifecycle, connection_configuration_digest, connection_version)
  ON TABLE freebyrd_provider_capability_health.provider_connection TO fb_provider_capability_health_definer;
GRANT INSERT ON TABLE freebyrd_provider_capability_health.provider_connection TO fb_provider_capability_health_definer;
GRANT UPDATE (connection_lifecycle, connection_version, changed_at_utc)
  ON TABLE freebyrd_provider_capability_health.provider_connection TO fb_provider_capability_health_definer;
GRANT SELECT ON TABLE freebyrd_provider_capability_health.capability_manifest TO fb_provider_capability_health_definer;
GRANT SELECT, INSERT ON TABLE freebyrd_provider_capability_health.capability_health_observation,
  freebyrd_provider_capability_health.capability_revocation TO fb_provider_capability_health_definer;
GRANT SELECT ON TABLE freebyrd_provider_adapters.adapter_registry TO fb_provider_adapters_definer;
GRANT USAGE ON TYPE freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1,
  freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1,
  freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1,
  freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1
  TO fb_provider_capability_health_definer;
GRANT CREATE ON SCHEMA freebyrd_provider_capability_health TO fb_provider_capability_health_definer;
RESET ROLE;

SET ROLE fb_provider_capability_health_definer;

-- N2 sealed lifecycle-fact read (pure current-fact read; no write, no audit, no replay cache).
CREATE FUNCTION freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
  p_request freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1
) RETURNS TABLE(request_id uuid, server_read_at_utc timestamptz, tenant_id uuid, location_id uuid, scope_kind text,
  provider_connection_id uuid, connection_digest bytea, connection_version bigint, adapter_registry_id uuid,
  adapter_identity_code text, connection_lifecycle text, connection_fact_class text, reason_code text,
  lifecycle_fact_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_capability_health, freebyrd_control, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_row record;
  v_found boolean;
  v_identity text;
  v_class text;
  v_reason text;
  v_tenant uuid; v_location uuid; v_scope text; v_conn uuid; v_digest bytea; v_version bigint; v_registry uuid; v_lifecycle text;
  v_fact_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6-provider-connection-lifecycle-fact-read/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_N2_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_id, p_request.correlation_id, p_request.causation_id, p_request.provider_connection_id,
       p_request.expected_connection_digest, p_request.expected_connection_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_N2_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_N2_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.expected_connection_digest) <> 32 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_N2_DIGEST_INVALID';
  END IF;
  SELECT c.provider_connection_id, c.tenant_id, c.location_id, c.scope_kind, c.adapter_registry_id, c.connection_kind,
         c.connection_lifecycle, c.connection_configuration_digest, c.connection_version
    INTO v_row FROM freebyrd_provider_capability_health.provider_connection c
    WHERE c.provider_connection_id = p_request.provider_connection_id
      AND c.tenant_id = p_request.tenant_id
      AND c.location_id IS NOT DISTINCT FROM p_request.location_id
      AND c.scope_kind = p_request.scope_kind;
  v_found := FOUND;
  IF NOT v_found THEN
    v_tenant := p_request.tenant_id; v_location := p_request.location_id; v_scope := p_request.scope_kind;
    v_conn := p_request.provider_connection_id; v_class := 'UNKNOWN'; v_reason := 'U6_CONNECTION_NOT_FOUND_OR_OUT_OF_SCOPE';
  ELSE
    v_tenant := v_row.tenant_id; v_location := v_row.location_id; v_scope := v_row.scope_kind;
    v_conn := v_row.provider_connection_id; v_digest := v_row.connection_configuration_digest;
    v_version := v_row.connection_version; v_registry := v_row.adapter_registry_id; v_lifecycle := v_row.connection_lifecycle;
    v_identity := CASE v_row.adapter_registry_id
      WHEN 'b6000000-0000-4000-8000-000000000002'::uuid THEN 'LOCAL_SYNTHETIC_READ_ADAPTER'
      WHEN 'b6000000-0000-4000-8000-000000000001'::uuid THEN 'NULL_READ_ADAPTER'
      ELSE 'FUTURE_NON_LOCAL_ADAPTER' END;
    IF v_lifecycle = 'REVOKED' THEN
      v_class := 'REVOKED'; v_reason := 'U6_PROVIDER_CONNECTION_REVOKED';
    ELSIF v_digest <> p_request.expected_connection_digest THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CONNECTION_DIGEST_MISMATCH';
    ELSIF v_version <> p_request.expected_connection_version THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CONNECTION_VERSION_MISMATCH';
    ELSIF v_identity <> 'LOCAL_SYNTHETIC_READ_ADAPTER' OR v_row.connection_kind <> 'LOCAL_SYNTHETIC' THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CONNECTION_NOT_LOCAL_SYNTHETIC';
    ELSIF v_lifecycle = 'SUSPENDED' THEN
      v_class := 'UNKNOWN'; v_reason := 'U6_CONNECTION_SUSPENDED';
    ELSIF v_lifecycle IN ('DRAFT','OBSERVING','CERTIFIED') THEN
      v_class := 'CURRENT_LOCAL_SYNTHETIC'; v_reason := 'U6_CONNECTION_CURRENT_LOCAL_SYNTHETIC';
    ELSE
      v_class := 'UNKNOWN'; v_reason := 'U6_CONNECTION_STATE_UNEXPECTED';
    END IF;
  END IF;
  v_fact_digest := sha256(convert_to('freebyrd.u6.provider-connection-lifecycle-fact/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.request_id::text,
      to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), v_tenant::text, v_location::text, v_scope,
      v_conn::text, encode(v_digest,'hex'), v_version::text, v_registry::text, v_identity, v_lifecycle, v_class,
      v_reason]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  RETURN QUERY SELECT p_request.request_id, v_now, v_tenant, v_location, v_scope, v_conn, v_digest, v_version,
    v_registry, v_identity, v_lifecycle, v_class, v_reason, v_fact_digest;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
  freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1)
  IS 'U6 N2 sealed server-derived provider-connection lifecycle fact; sole non-owner grantee fb_provider_adapters_definer; CURRENT_LOCAL_SYNTHETIC derives only from registry identity plus lifecycle and fence equality.';

-- Setup port: register a LOCAL_SYNTHETIC or NULL connection (future-real is runtime-restricted).
CREATE FUNCTION freebyrd_provider_capability_health.register_provider_connection_v1(
  p_request freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1
) RETURNS TABLE(request_id uuid, provider_connection_id uuid, connection_configuration_digest bytea,
  connection_version bigint, connection_lifecycle text, classification text, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_absence bytea;
  v_config bytea;
  v_existing record;
  v_id uuid := gen_random_uuid();
  v_constraint text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.provider-connection-registration'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.adapter_registry_id,
       p_request.provider_family_code, p_request.connection_kind, p_request.configuration_input_digest,
       p_request.expected_absence_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REGISTRATION_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.configuration_input_digest) <> 32
     OR octet_length(p_request.expected_absence_digest) <> 32
     OR p_request.provider_family_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR p_request.connection_kind NOT IN ('LOCAL_SYNTHETIC','NULL','FUTURE_REAL') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REGISTRATION_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.provider-connection-registration/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.adapter_registry_id::text,
      p_request.provider_family_code, p_request.connection_kind, encode(p_request.configuration_input_digest,'hex'),
      p_request.credential_reference_id::text, encode(p_request.expected_absence_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  v_absence := sha256(convert_to('freebyrd.u6.connection-absence/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.provider_family_code]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_absence <> p_request.expected_absence_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_ABSENCE_DIGEST_MISMATCH';
  END IF;
  IF p_request.connection_kind = 'FUTURE_REAL' THEN
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, NULL::bytea, NULL::bigint, NULL::text, 'RESTRICTED'::text,
      'U6_FUTURE_REAL_REGISTRATION_UNAVAILABLE'::text;
    RETURN;
  END IF;
  IF p_request.credential_reference_id IS NOT NULL THEN
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, NULL::bytea, NULL::bigint, NULL::text, 'RESTRICTED'::text,
      'U6_CREDENTIAL_REFERENCE_UNAVAILABLE'::text;
    RETURN;
  END IF;
  IF (p_request.connection_kind = 'LOCAL_SYNTHETIC' AND p_request.adapter_registry_id <> 'b6000000-0000-4000-8000-000000000002')
     OR (p_request.connection_kind = 'NULL' AND p_request.adapter_registry_id <> 'b6000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REGISTRY_IDENTITY_MISMATCH';
  END IF;
  v_config := sha256(convert_to('freebyrd.u6.provider-connection-configuration/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.adapter_registry_id::text, p_request.provider_family_code, p_request.connection_kind,
      encode(p_request.configuration_input_digest,'hex')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  PERFORM pg_advisory_xact_lock(hashtextextended('u6-connection|' || p_request.tenant_id::text || '|'
    || coalesce(p_request.location_id::text,'-') || '|' || p_request.provider_family_code, 0));
  SELECT c.provider_connection_id, c.connection_configuration_digest, c.connection_version, c.connection_lifecycle
    INTO v_existing FROM freebyrd_provider_capability_health.provider_connection c
    WHERE c.tenant_id = p_request.tenant_id AND c.location_id IS NOT DISTINCT FROM p_request.location_id
      AND c.connection_configuration_digest = v_config;
  IF FOUND THEN
    RETURN QUERY SELECT p_request.request_id, v_existing.provider_connection_id, v_existing.connection_configuration_digest,
      v_existing.connection_version, v_existing.connection_lifecycle, 'DUPLICATE_SUCCESS'::text,
      'U6_CONNECTION_ALREADY_REGISTERED'::text;
    RETURN;
  END IF;
  BEGIN
    INSERT INTO freebyrd_provider_capability_health.provider_connection(provider_connection_id, tenant_id, location_id,
      scope_kind, adapter_registry_id, connection_kind, connection_lifecycle, connection_configuration_digest,
      connection_version, provider_family_code, credential_reference_id, registration_idempotency_key,
      registration_request_digest)
    VALUES (v_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.adapter_registry_id,
      p_request.connection_kind, 'DRAFT', v_config, 1, p_request.provider_family_code, NULL,
      p_request.idempotency_key, v_digest);
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, NULL::bytea, NULL::bigint, NULL::text, 'REJECTED'::text,
      CASE v_constraint WHEN 'provider_connection_registration_key_unique' THEN 'IDEMPOTENCY_CONFLICT'
        ELSE 'U6_ACTIVE_CONNECTION_CONFLICT' END;
    RETURN;
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U6_SETUP_RUNTIME', 'U6_PROVIDER_CONNECTION', v_id, 'U6_PROVIDER_CONNECTION_REGISTERED',
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u6-connection:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, v_id, v_config, 1::bigint, 'DRAFT'::text, 'SUCCESS'::text,
    'U6_CONNECTION_REGISTERED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_capability_health.register_provider_connection_v1(
  freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_capability_health.register_provider_connection_v1(freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1)
  IS 'U6 setup port: registers only LOCAL_SYNTHETIC or NULL connections; future-real is restricted; no credential, endpoint or provider effect.';

-- Setup port: immutable synthetic health observation for a current local synthetic connection (never certification).
CREATE FUNCTION freebyrd_provider_capability_health.record_synthetic_capability_snapshot_v1(
  p_request freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1
) RETURNS TABLE(request_id uuid, capability_health_observation_id uuid, classification text, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_conn record;
  v_manifest record;
  v_existing record;
  v_id uuid := gen_random_uuid();
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.synthetic-capability-snapshot'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.provider_connection_id,
       p_request.expected_connection_version, p_request.capability_manifest_id, p_request.capability_code,
       p_request.target_type, p_request.target_id, p_request.target_digest, p_request.health_state,
       p_request.observed_at_utc, p_request.freshness_deadline_utc, p_request.evidence_digest, p_request.fixture_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SNAPSHOT_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.target_digest) <> 32
     OR octet_length(p_request.evidence_digest) <> 32 OR octet_length(p_request.fixture_digest) <> 32
     OR p_request.health_state NOT IN ('UNKNOWN','HEALTHY','DEGRADED','STALE','UNAVAILABLE')
     OR p_request.freshness_deadline_utc <= p_request.observed_at_utc THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SNAPSHOT_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.synthetic-capability-snapshot/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.provider_connection_id::text,
      p_request.expected_connection_version::text, p_request.capability_manifest_id::text, p_request.capability_code,
      p_request.target_type, p_request.target_id::text, encode(p_request.target_digest,'hex'), p_request.health_state,
      to_char(p_request.observed_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.freshness_deadline_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      encode(p_request.evidence_digest,'hex'), encode(p_request.fixture_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT o.capability_health_observation_id, o.request_digest INTO v_existing
    FROM freebyrd_provider_capability_health.capability_health_observation o
    WHERE o.tenant_id = p_request.tenant_id AND o.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest = v_digest THEN
      RETURN QUERY SELECT p_request.request_id, v_existing.capability_health_observation_id, 'DUPLICATE_SUCCESS'::text,
        'U6_SNAPSHOT_ALREADY_RECORDED'::text;
    ELSE
      RETURN QUERY SELECT p_request.request_id, NULL::uuid, 'REJECTED'::text, 'IDEMPOTENCY_CONFLICT'::text;
    END IF;
    RETURN;
  END IF;
  SELECT c.provider_connection_id, c.connection_kind, c.connection_lifecycle, c.connection_version INTO v_conn
    FROM freebyrd_provider_capability_health.provider_connection c
    WHERE c.provider_connection_id = p_request.provider_connection_id AND c.tenant_id = p_request.tenant_id
      AND c.location_id IS NOT DISTINCT FROM p_request.location_id;
  IF NOT FOUND OR v_conn.connection_kind <> 'LOCAL_SYNTHETIC' OR v_conn.connection_lifecycle IN ('REVOKED','SUSPENDED')
     OR v_conn.connection_version <> p_request.expected_connection_version THEN
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, 'RESTRICTED'::text, 'U6_CONNECTION_NOT_CURRENT_LOCAL_SYNTHETIC'::text;
    RETURN;
  END IF;
  SELECT m.capability_manifest_id INTO v_manifest FROM freebyrd_provider_capability_health.capability_manifest m
    WHERE m.capability_manifest_id = p_request.capability_manifest_id
      AND m.provider_connection_id = p_request.provider_connection_id AND m.capability_code = p_request.capability_code
      AND m.target_type = p_request.target_type AND m.target_id = p_request.target_id
      AND m.target_digest = p_request.target_digest AND m.manifest_state <> 'REVOKED';
  IF NOT FOUND THEN
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, 'RESTRICTED'::text, 'U6_EXACT_CAPABILITY_MANIFEST_UNAVAILABLE'::text;
    RETURN;
  END IF;
  BEGIN
    INSERT INTO freebyrd_provider_capability_health.capability_health_observation(capability_health_observation_id,
      provider_connection_id, capability_manifest_id, tenant_id, location_id, health_state, observed_at_utc,
      freshness_deadline_utc, evidence_digest, fixture_digest, observer_kind, correlation_id, idempotency_key, request_digest)
    VALUES (v_id, p_request.provider_connection_id, p_request.capability_manifest_id, p_request.tenant_id,
      p_request.location_id, p_request.health_state, p_request.observed_at_utc, p_request.freshness_deadline_utc,
      p_request.evidence_digest, p_request.fixture_digest, 'LOCAL_SYNTHETIC_FIXTURE', p_request.correlation_id,
      p_request.idempotency_key, v_digest);
  EXCEPTION WHEN unique_violation THEN
    RETURN QUERY SELECT p_request.request_id, NULL::uuid, 'REJECTED'::text, 'U6_SNAPSHOT_EVIDENCE_DUPLICATE'::text;
    RETURN;
  END;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U6_SETUP_RUNTIME', 'U6_CAPABILITY_HEALTH_OBSERVATION', v_id,
    'U6_SYNTHETIC_CAPABILITY_SNAPSHOT_RECORDED', 'SUCCESS', p_request.correlation_id, p_request.causation_id,
    'u6-snapshot:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, v_id, 'SUCCESS'::text, 'U6_SNAPSHOT_RECORDED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_capability_health.record_synthetic_capability_snapshot_v1(
  freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_capability_health.record_synthetic_capability_snapshot_v1(freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1)
  IS 'U6 setup port: immutable synthetic health observation for a current local synthetic connection and exact manifest; never certification or self-certification.';

-- Setup authority port: forward-only revocation with version fence.
CREATE FUNCTION freebyrd_provider_capability_health.revoke_provider_connection_v1(
  p_request freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1
) RETURNS TABLE(request_id uuid, provider_connection_id uuid, capability_revocation_id uuid, connection_version bigint,
  connection_lifecycle text, classification text, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_conn record;
  v_existing record;
  v_id uuid := gen_random_uuid();
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u6.provider-connection-revocation'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.provider_connection_id,
       p_request.expected_connection_version, p_request.reason_code, p_request.evidence_digest,
       p_request.effective_at_utc) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REVOCATION_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.evidence_digest) <> 32
     OR p_request.reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REVOCATION_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u6.provider-connection-revocation/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.provider_connection_id::text,
      p_request.expected_connection_version::text, p_request.reason_code, encode(p_request.evidence_digest,'hex'),
      to_char(p_request.effective_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT r.capability_revocation_id, r.request_digest, r.resulting_connection_version INTO v_existing
    FROM freebyrd_provider_capability_health.capability_revocation r
    WHERE r.tenant_id = p_request.tenant_id AND r.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest = v_digest THEN
      RETURN QUERY SELECT p_request.request_id, p_request.provider_connection_id, v_existing.capability_revocation_id,
        v_existing.resulting_connection_version, 'REVOKED'::text, 'DUPLICATE_SUCCESS'::text, 'U6_CONNECTION_REVOKED'::text;
    ELSE
      RETURN QUERY SELECT p_request.request_id, p_request.provider_connection_id, NULL::uuid, NULL::bigint, NULL::text,
        'REJECTED'::text, 'IDEMPOTENCY_CONFLICT'::text;
    END IF;
    RETURN;
  END IF;
  SELECT c.provider_connection_id, c.connection_lifecycle, c.connection_version INTO v_conn
    FROM freebyrd_provider_capability_health.provider_connection c
    WHERE c.provider_connection_id = p_request.provider_connection_id AND c.tenant_id = p_request.tenant_id
      AND c.location_id IS NOT DISTINCT FROM p_request.location_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT p_request.request_id, p_request.provider_connection_id, NULL::uuid, NULL::bigint, NULL::text,
      'RESTRICTED'::text, 'U6_CONNECTION_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF v_conn.connection_lifecycle = 'REVOKED' THEN
    RETURN QUERY SELECT p_request.request_id, p_request.provider_connection_id, NULL::uuid, v_conn.connection_version,
      'REVOKED'::text, 'RESTRICTED'::text, 'U6_CONNECTION_ALREADY_REVOKED'::text;
    RETURN;
  END IF;
  IF v_conn.connection_version <> p_request.expected_connection_version THEN
    RETURN QUERY SELECT p_request.request_id, p_request.provider_connection_id, NULL::uuid, v_conn.connection_version,
      v_conn.connection_lifecycle, 'RESTRICTED'::text, 'U6_CONNECTION_VERSION_FENCE'::text;
    RETURN;
  END IF;
  INSERT INTO freebyrd_provider_capability_health.capability_revocation(capability_revocation_id, provider_connection_id,
    capability_manifest_id, tenant_id, location_id, reason_code, evidence_digest, effective_at_utc, actor_principal_ref,
    correlation_id, idempotency_key, request_digest, prior_connection_version, resulting_connection_version)
  VALUES (v_id, p_request.provider_connection_id, NULL, p_request.tenant_id, p_request.location_id, p_request.reason_code,
    p_request.evidence_digest, p_request.effective_at_utc, p_request.principal_ref, p_request.correlation_id,
    p_request.idempotency_key, v_digest, v_conn.connection_version, v_conn.connection_version + 1);
  UPDATE freebyrd_provider_capability_health.provider_connection c
    SET connection_lifecycle = 'REVOKED', connection_version = v_conn.connection_version + 1, changed_at_utc = clock_timestamp()
    WHERE c.provider_connection_id = p_request.provider_connection_id AND c.connection_version = v_conn.connection_version;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U6_SETUP_RUNTIME', 'U6_PROVIDER_CONNECTION', p_request.provider_connection_id,
    'U6_PROVIDER_CONNECTION_REVOKED', 'SUCCESS', p_request.correlation_id, p_request.causation_id,
    'u6-revocation:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, p_request.provider_connection_id, v_id, v_conn.connection_version + 1,
    'REVOKED'::text, 'SUCCESS'::text, 'U6_CONNECTION_REVOKED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_provider_capability_health.revoke_provider_connection_v1(
  freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_provider_capability_health.revoke_provider_connection_v1(freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1)
  IS 'U6 setup authority port: forward-only revocation with version fence; never rewrites prior facts or upgrades another connection; no provider effect.';

-- N2 §4.1 exact non-owner edge (resolution only) and the setup-runtime grants (work order §8.2).
GRANT EXECUTE ON FUNCTION freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1(
  freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1) TO fb_provider_adapters_definer;
GRANT EXECUTE ON FUNCTION freebyrd_provider_capability_health.register_provider_connection_v1(
  freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1) TO fb_provider_capability_setup_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_provider_capability_health.record_synthetic_capability_snapshot_v1(
  freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1) TO fb_provider_capability_setup_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_provider_capability_health.revoke_provider_connection_v1(
  freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1) TO fb_provider_capability_setup_runtime;
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_provider_capability_health FROM fb_provider_capability_health_definer;
GRANT USAGE ON SCHEMA freebyrd_provider_capability_health TO fb_provider_adapters_definer;
GRANT USAGE ON TYPE freebyrd_provider_capability_health.fb_u6_provider_connection_lifecycle_fact_read_request_v1
  TO fb_provider_adapters_definer;
GRANT USAGE ON SCHEMA freebyrd_provider_capability_health TO fb_provider_capability_setup_runtime;
GRANT USAGE ON TYPE freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1,
  freebyrd_provider_capability_health.fb_u6_synthetic_capability_snapshot_request_v1,
  freebyrd_provider_capability_health.fb_u6_provider_connection_revocation_request_v1 TO fb_provider_capability_setup_runtime;
INSERT INTO freebyrd_provider_capability_health.unit6_foundation_migration_metadata(migration_id, module_owner, purpose,
  schema_version, forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010401', 'provider-capability-health+provider-adapters',
  'U6 foundation: static local adapter registry, provider connection/credential reference/capability facts, three setup ports and the N2 lifecycle-fact read.', 1,
  'Assert M301 and U6 roles; additive schemas/tables/types/functions; two static adapter identities; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable synthetic database only.',
  'Additive only; frozen Unit 1-4 and U5 M301 objects unchanged; no M403 callable or runtime capability read.',
  'Discard synthetic database and reapply Units 2-4, role fixtures, then the U5/U6 migrations in order.',
  'db/verification/unit5-u6-foundation-verification.sql#m401', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
