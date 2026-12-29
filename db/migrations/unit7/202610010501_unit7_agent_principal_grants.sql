-- up migration
-- unit7_control: migration_id=202610010501; module_owner=agent-gateway-orchestration; schema_version=1; purpose=Unit 7 M501: schema, agent principal, exact lane/contract/data-scope grants, immutable redaction policy, append-only revocation and the sole M501 port revoke_agent_grant_v1.
-- unit7_control: forward_plan=assert accepted U6 M403 and the U7 role fixture; additive schema/tables/types/RLS/function only; no issuance, registration, activation or status port; temporary CREATE revoked in-migration.
-- unit7_control: lock_availability=short additive catalog locks in an empty disposable local/synthetic database only.
-- unit7_control: compatibility=additive only; Units 1-6 objects unchanged; scope-spine FKs only; no predecessor DML/read.
-- unit7_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit7_control: local_recovery=destroy the run-owned database and reapply Units 2-6, the U7 role fixture, then M501-M503; never a production rollback plan.
-- unit7_control: validation=db/verification/unit7-verification.sql; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regclass('freebyrd_provider_capability_health.unit6_foundation_migration_metadata') IS NULL
     OR NOT EXISTS (SELECT 1 FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata
                    WHERE migration_id = '202610010403') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_PREDECESSOR_U6_M403_MISSING';
  END IF;
  IF to_regnamespace('freebyrd_agent_gateway_orchestration') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_CATALOG_COLLISION';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('fb_agent_gateway_definer','fb_agent_gateway_runtime',
        'fb_agent_grant_authority_runtime') AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb
        AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) <> 3
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_read_model_export_definer')
     OR NOT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles mr ON mr.oid = m.member
        WHERE r.rolname = 'fb_agent_gateway_definer' AND mr.rolname = 'fb_migration'
          AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option)
     OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles mr ON mr.oid = m.member
        WHERE (r.rolname IN ('fb_agent_gateway_definer','fb_agent_gateway_runtime','fb_agent_grant_authority_runtime')
               AND mr.rolname <> 'fb_migration')
           OR mr.rolname IN ('fb_agent_gateway_definer','fb_agent_gateway_runtime','fb_agent_grant_authority_runtime')
           OR (r.rolname IN ('fb_agent_gateway_runtime','fb_agent_grant_authority_runtime'))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ROLE_PRECONDITION';
  END IF;
END $$;

CREATE SCHEMA freebyrd_agent_gateway_orchestration AUTHORIZATION fb_migration;
SET ROLE fb_migration;
REVOKE ALL ON SCHEMA freebyrd_agent_gateway_orchestration FROM PUBLIC;

CREATE TABLE freebyrd_agent_gateway_orchestration.unit7_migration_metadata (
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
ALTER TABLE freebyrd_agent_gateway_orchestration.unit7_migration_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.unit7_migration_metadata FORCE ROW LEVEL SECURITY;
CREATE POLICY unit7_migration_metadata_owner_all ON freebyrd_agent_gateway_orchestration.unit7_migration_metadata
  TO fb_migration USING (true) WITH CHECK (true);
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.unit7_migration_metadata IS 'U7 migration-control register (M501-M503); local/test control metadata, not authority.';

-- Immutable allow-list redaction rule (§4.1). No implicit field or classification expansion.
CREATE TABLE freebyrd_agent_gateway_orchestration.agent_redaction_policy (
  redaction_policy_id uuid PRIMARY KEY,
  policy_version integer NOT NULL CHECK (policy_version >= 1),
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  allowed_field_codes text[] NOT NULL CHECK (cardinality(allowed_field_codes) BETWEEN 1 AND 256
    AND array_position(allowed_field_codes, NULL) IS NULL),
  field_code_set_digest bytea NOT NULL CHECK (octet_length(field_code_set_digest) = 32),
  classification_ceiling text NOT NULL CHECK (classification_ceiling IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  purpose_code text NOT NULL CHECK (purpose_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  evidence_digest bytea NOT NULL CHECK (octet_length(evidence_digest) = 32),
  redaction_policy_digest bytea NOT NULL CHECK (octet_length(redaction_policy_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_redaction_policy_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT agent_redaction_policy_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  CONSTRAINT agent_redaction_policy_scope_key_unique UNIQUE (redaction_policy_id, tenant_id, scope_location_key),
  CONSTRAINT agent_redaction_policy_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT agent_redaction_policy_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- §4.1 agent principal: the principal UUID is the Unit 2 identity principal (scope-spine FK); one fixed lane per principal.
CREATE TABLE freebyrd_agent_gateway_orchestration.agent_principal (
  agent_principal_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  external_identity_digest bytea NOT NULL CHECK (octet_length(external_identity_digest) = 32),
  lane_code text NOT NULL CHECK (lane_code IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')),
  principal_contract_version text NOT NULL CHECK (principal_contract_version ~ '^[0-9]{1,8}$'),
  configuration_basis_ref uuid NOT NULL,
  configuration_digest bytea NOT NULL CHECK (octet_length(configuration_digest) = 32),
  principal_state text NOT NULL CHECK (principal_state IN ('REGISTERED','ACTIVE','SUSPENDED','REVOKED','EXPIRED')),
  state_version bigint NOT NULL CHECK (state_version >= 1),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_principal_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT agent_principal_identity_unique UNIQUE NULLS NOT DISTINCT (external_identity_digest, lane_code, tenant_id, location_id),
  CONSTRAINT agent_principal_scope_key_unique UNIQUE (agent_principal_id, tenant_id, scope_location_key),
  CONSTRAINT agent_principal_identity_fk FOREIGN KEY (tenant_id, agent_principal_id)
    REFERENCES freebyrd_identity_scope.principal(tenant_id, principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT agent_principal_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- §4.1 exact grants. DRAFT->ACTIVE->SUSPENDED|REVOKED|EXPIRED; revoked/expired never reactivate; a successor is new.
CREATE TABLE freebyrd_agent_gateway_orchestration.agent_lane_grant (
  lane_grant_id uuid PRIMARY KEY,
  agent_principal_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  lane_code text NOT NULL CHECK (lane_code IN ('ONBOARDING','CSA','VGM','INBOUND_SHIFTFREE_SALES')),
  issuer_ref uuid NOT NULL,
  issuer_digest bytea NOT NULL CHECK (octet_length(issuer_digest) = 32),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  grant_version bigint NOT NULL CHECK (grant_version >= 1),
  grant_state text NOT NULL CHECK (grant_state IN ('DRAFT','ACTIVE','SUSPENDED','REVOKED','EXPIRED')),
  grant_digest bytea NOT NULL CHECK (octet_length(grant_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_lane_grant_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  CONSTRAINT agent_lane_grant_principal_fk FOREIGN KEY (agent_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_principal(agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT agent_lane_grant_scope_key_unique UNIQUE (lane_grant_id, agent_principal_id, tenant_id, scope_location_key)
);
CREATE UNIQUE INDEX agent_lane_grant_active_unique ON freebyrd_agent_gateway_orchestration.agent_lane_grant
  (agent_principal_id, lane_code) WHERE grant_state = 'ACTIVE';

CREATE TABLE freebyrd_agent_gateway_orchestration.agent_contract_grant (
  contract_grant_id uuid PRIMARY KEY,
  agent_principal_id uuid NOT NULL,
  lane_grant_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  contract_name text NOT NULL CHECK (contract_name ~ '^freebyrd\.[a-z0-9]+([.-][a-z0-9]+)*$'),
  contract_version text NOT NULL CHECK (contract_version ~ '^[0-9]{1,8}$'),
  operation text NOT NULL CHECK (operation IN ('INTENT','READ','SUBSCRIBE','SDR_CREATE','SDR_RESPOND','EXPORT_AUTHORIZE')),
  object_type text NOT NULL CHECK (object_type ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  object_key text NOT NULL CHECK (object_key ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'),
  purpose_code text NOT NULL CHECK (purpose_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  issuer_ref uuid NOT NULL,
  issuer_digest bytea NOT NULL CHECK (octet_length(issuer_digest) = 32),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  grant_version bigint NOT NULL CHECK (grant_version >= 1),
  grant_state text NOT NULL CHECK (grant_state IN ('DRAFT','ACTIVE','SUSPENDED','REVOKED','EXPIRED')),
  grant_digest bytea NOT NULL CHECK (octet_length(grant_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_contract_grant_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  CONSTRAINT agent_contract_grant_lane_fk FOREIGN KEY (lane_grant_id, agent_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_lane_grant(lane_grant_id, agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT agent_contract_grant_scope_key_unique UNIQUE (contract_grant_id, agent_principal_id, tenant_id, scope_location_key)
);
CREATE UNIQUE INDEX agent_contract_grant_active_unique ON freebyrd_agent_gateway_orchestration.agent_contract_grant
  (agent_principal_id, contract_name, contract_version, operation, object_type, object_key, purpose_code)
  WHERE grant_state = 'ACTIVE';

CREATE TABLE freebyrd_agent_gateway_orchestration.agent_data_scope (
  data_scope_id uuid PRIMARY KEY,
  agent_principal_id uuid NOT NULL,
  contract_grant_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  max_classification text NOT NULL CHECK (max_classification IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  purpose_code text NOT NULL CHECK (purpose_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  redaction_policy_id uuid NOT NULL,
  redaction_policy_digest bytea NOT NULL CHECK (octet_length(redaction_policy_digest) = 32),
  issuer_ref uuid NOT NULL,
  issuer_digest bytea NOT NULL CHECK (octet_length(issuer_digest) = 32),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  grant_version bigint NOT NULL CHECK (grant_version >= 1),
  grant_state text NOT NULL CHECK (grant_state IN ('DRAFT','ACTIVE','SUSPENDED','REVOKED','EXPIRED')),
  grant_digest bytea NOT NULL CHECK (octet_length(grant_digest) = 32),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_data_scope_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  CONSTRAINT agent_data_scope_contract_fk FOREIGN KEY (contract_grant_id, agent_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_contract_grant(contract_grant_id, agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT agent_data_scope_redaction_fk FOREIGN KEY (redaction_policy_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_redaction_policy(redaction_policy_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE UNIQUE INDEX agent_data_scope_active_unique ON freebyrd_agent_gateway_orchestration.agent_data_scope
  (contract_grant_id) WHERE grant_state = 'ACTIVE';

-- §4.1 append-only revocation; never rewrites history or revives a grant.
CREATE TABLE freebyrd_agent_gateway_orchestration.agent_revocation (
  revocation_id uuid PRIMARY KEY,
  agent_principal_id uuid NOT NULL,
  grant_kind text NOT NULL CHECK (grant_kind IN ('LANE','CONTRACT','DATA_SCOPE')),
  grant_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  reason_code text NOT NULL CHECK (reason_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  evidence_digest bytea NOT NULL CHECK (octet_length(evidence_digest) = 32),
  effective_at_utc timestamptz NOT NULL,
  actor_ref uuid NOT NULL,
  prior_grant_version bigint NOT NULL,
  resulting_grant_version bigint NOT NULL,
  revocation_digest bytea NOT NULL CHECK (octet_length(revocation_digest) = 32),
  audit_event_id uuid NOT NULL,
  request_id uuid NOT NULL,
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT agent_revocation_version_step CHECK (resulting_grant_version = prior_grant_version + 1),
  CONSTRAINT agent_revocation_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT agent_revocation_grant_unique UNIQUE (grant_kind, grant_id),
  CONSTRAINT agent_revocation_principal_fk FOREIGN KEY (agent_principal_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_agent_gateway_orchestration.agent_principal(agent_principal_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX agent_revocation_grant_idx ON freebyrd_agent_gateway_orchestration.agent_revocation (grant_id, effective_at_utc);

ALTER TABLE freebyrd_agent_gateway_orchestration.agent_redaction_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_redaction_policy FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_principal ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_principal FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_lane_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_lane_grant FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_contract_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_contract_grant FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_data_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_data_scope FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_revocation ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_agent_gateway_orchestration.agent_revocation FORCE ROW LEVEL SECURITY;

-- Owner-definer policies: exact transaction tenant and null-safe location.
CREATE POLICY u7_agent_redaction_policy_definer_scope ON freebyrd_agent_gateway_orchestration.agent_redaction_policy
  FOR SELECT TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_principal_definer_scope ON freebyrd_agent_gateway_orchestration.agent_principal
  FOR SELECT TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_lane_grant_definer_scope ON freebyrd_agent_gateway_orchestration.agent_lane_grant
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_contract_grant_definer_scope ON freebyrd_agent_gateway_orchestration.agent_contract_grant
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_data_scope_definer_scope ON freebyrd_agent_gateway_orchestration.agent_data_scope
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u7_agent_revocation_definer_scope ON freebyrd_agent_gateway_orchestration.agent_revocation
  TO fb_agent_gateway_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());

REVOKE ALL ON TABLE freebyrd_agent_gateway_orchestration.unit7_migration_metadata,
  freebyrd_agent_gateway_orchestration.agent_redaction_policy, freebyrd_agent_gateway_orchestration.agent_principal,
  freebyrd_agent_gateway_orchestration.agent_lane_grant, freebyrd_agent_gateway_orchestration.agent_contract_grant,
  freebyrd_agent_gateway_orchestration.agent_data_scope, freebyrd_agent_gateway_orchestration.agent_revocation FROM PUBLIC;

-- Definer relation privileges: read the chain; revocation appends and moves only grant state/version/change time.
GRANT SELECT ON TABLE freebyrd_agent_gateway_orchestration.agent_redaction_policy,
  freebyrd_agent_gateway_orchestration.agent_principal TO fb_agent_gateway_definer;
GRANT SELECT ON TABLE freebyrd_agent_gateway_orchestration.agent_lane_grant,
  freebyrd_agent_gateway_orchestration.agent_contract_grant, freebyrd_agent_gateway_orchestration.agent_data_scope
  TO fb_agent_gateway_definer;
GRANT UPDATE (grant_state, grant_version, changed_at_utc) ON TABLE freebyrd_agent_gateway_orchestration.agent_lane_grant,
  freebyrd_agent_gateway_orchestration.agent_contract_grant, freebyrd_agent_gateway_orchestration.agent_data_scope
  TO fb_agent_gateway_definer;
GRANT SELECT, INSERT ON TABLE freebyrd_agent_gateway_orchestration.agent_revocation TO fb_agent_gateway_definer;

COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_redaction_policy IS 'U7: immutable allow-list redaction rule (field-code set digest, classification ceiling, purpose); no implicit expansion.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_principal IS 'U7: agent principal bound to a Unit 2 identity principal; exactly one of four lanes; starts REGISTERED; REVOKED terminal; no lane mutation; no issuance port in M501-M503 (AGENT-01 deferred).';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_lane_grant IS 'U7: exact lane grant; DRAFT->ACTIVE->SUSPENDED|REVOKED|EXPIRED; revocation precedence; never revived.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_contract_grant IS 'U7: exact literal contract/version/operation/object/purpose grant; no wildcard.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_data_scope IS 'U7: exact data scope with classification ceiling, purpose and redaction-policy binding.';
COMMENT ON TABLE freebyrd_agent_gateway_orchestration.agent_revocation IS 'U7: append-only revocation history; precedence over every grant use.';

CREATE TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz,
  agent_principal_id uuid, grant_kind text, grant_id uuid, expected_grant_version bigint, reason_code text,
  evidence_digest bytea, effective_at_utc timestamptz
);
REVOKE ALL ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1 FROM PUBLIC;
GRANT USAGE ON SCHEMA freebyrd_agent_gateway_orchestration TO fb_agent_gateway_definer;
GRANT USAGE ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1 TO fb_agent_gateway_definer;
GRANT CREATE ON SCHEMA freebyrd_agent_gateway_orchestration TO fb_agent_gateway_definer;
RESET ROLE;

SET ROLE fb_agent_gateway_definer;

-- §4.1/§5.2 the only M501 public port.
CREATE FUNCTION freebyrd_agent_gateway_orchestration.revoke_agent_grant_v1(
  p_request freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1
) RETURNS TABLE(request_or_subject_id uuid, classification text, state text, response_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_grant record;
  v_id uuid;
  v_audit uuid;
  v_revocation_digest bytea;
  v_rows integer;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u7.agent-grant-revoke'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.agent_principal_id, p_request.grant_kind,
       p_request.grant_id, p_request.expected_grant_version, p_request.reason_code, p_request.evidence_digest,
       p_request.effective_at_utc) > 0 THEN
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
     OR octet_length(p_request.evidence_digest) <> 32
     OR p_request.classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.grant_kind NOT IN ('LANE','CONTRACT','DATA_SCOPE') OR p_request.expected_grant_version < 1
     OR p_request.reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u7.agent-grant-revoke|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.agent_principal_id::text, p_request.grant_kind, p_request.grant_id::text,
      p_request.expected_grant_version::text, p_request.reason_code, encode(p_request.evidence_digest,'hex'),
      to_char(p_request.effective_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u7-revoke-key|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT r.revocation_id, r.request_digest, r.revocation_digest INTO v_existing
    FROM freebyrd_agent_gateway_orchestration.agent_revocation r
    WHERE r.tenant_id = p_request.tenant_id AND r.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.revocation_id, 'SUCCESS'::text, 'REVOKED'::text, v_existing.revocation_digest,
      'U7_GRANT_REVOKED'::text;
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u7-grant|' || p_request.grant_id::text, 0));
  IF p_request.grant_kind = 'LANE' THEN
    SELECT g.agent_principal_id, g.grant_state, g.grant_version INTO v_grant
      FROM freebyrd_agent_gateway_orchestration.agent_lane_grant g WHERE g.lane_grant_id = p_request.grant_id FOR UPDATE;
  ELSIF p_request.grant_kind = 'CONTRACT' THEN
    SELECT g.agent_principal_id, g.grant_state, g.grant_version INTO v_grant
      FROM freebyrd_agent_gateway_orchestration.agent_contract_grant g WHERE g.contract_grant_id = p_request.grant_id FOR UPDATE;
  ELSE
    SELECT g.agent_principal_id, g.grant_state, g.grant_version INTO v_grant
      FROM freebyrd_agent_gateway_orchestration.agent_data_scope g WHERE g.data_scope_id = p_request.grant_id FOR UPDATE;
  END IF;
  -- Enumeration-safe: absent, out-of-scope or principal-mismatched grants share one restrictive reply.
  IF NOT FOUND OR v_grant.agent_principal_id <> p_request.agent_principal_id THEN
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_GRANT_AUTHORITY', 'U7_AGENT_GRANT', NULL, 'U7_AGENT_GRANT_REVOCATION_RESTRICTED',
      'U7_GRANT_NOT_FOUND_OR_OUT_OF_SCOPE', p_request.correlation_id, p_request.causation_id,
      'u7-revoke-restricted:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U7_RESTRICTED'::text;
    RETURN;
  END IF;
  IF v_grant.grant_state IN ('REVOKED','EXPIRED') THEN
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U7_GRANT_AUTHORITY', 'U7_AGENT_GRANT', p_request.grant_id,
      'U7_AGENT_GRANT_REVOCATION_RESTRICTED', 'U7_GRANT_ALREADY_TERMINAL', p_request.correlation_id,
      p_request.causation_id, 'u7-revoke-restricted:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, v_grant.grant_state::text, NULL::bytea, 'U7_RESTRICTED'::text;
    RETURN;
  END IF;
  IF v_grant.grant_version <> p_request.expected_grant_version THEN
    -- Typed stale-writer conflict: no write and no overwrite.
    RETURN QUERY SELECT NULL::uuid, 'REJECTED'::text, v_grant.grant_state::text, NULL::bytea,
      'U7_EXPECTED_VERSION_CONFLICT'::text;
    RETURN;
  END IF;
  v_id := gen_random_uuid();
  v_audit := gen_random_uuid();
  v_revocation_digest := sha256(convert_to('freebyrd.u7.agent-revocation|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, p_request.agent_principal_id::text, p_request.grant_kind, p_request.grant_id::text,
      p_request.tenant_id::text, p_request.location_id::text, p_request.reason_code,
      encode(p_request.evidence_digest,'hex'),
      to_char(p_request.effective_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.principal_ref::text, v_grant.grant_version::text, (v_grant.grant_version + 1)::text]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_agent_gateway_orchestration.agent_revocation(revocation_id, agent_principal_id, grant_kind, grant_id,
    tenant_id, location_id, reason_code, evidence_digest, effective_at_utc, actor_ref, prior_grant_version,
    resulting_grant_version, revocation_digest, audit_event_id, request_id, idempotency_key, request_digest, recorded_at_utc)
  VALUES (v_id, p_request.agent_principal_id, p_request.grant_kind, p_request.grant_id, p_request.tenant_id,
    p_request.location_id, p_request.reason_code, p_request.evidence_digest, p_request.effective_at_utc,
    p_request.principal_ref, v_grant.grant_version, v_grant.grant_version + 1, v_revocation_digest, v_audit,
    p_request.request_id, p_request.idempotency_key, v_digest, v_now);
  -- The grant becomes REVOKED now; a future-dated revocation still takes precedence from its effective time in every
  -- chain check (deny precedence), so the current-state flip happens immediately and never reverses.
  IF p_request.grant_kind = 'LANE' THEN
    UPDATE freebyrd_agent_gateway_orchestration.agent_lane_grant g
      SET grant_state = 'REVOKED', grant_version = g.grant_version + 1, changed_at_utc = v_now
      WHERE g.lane_grant_id = p_request.grant_id AND g.grant_version = p_request.expected_grant_version;
  ELSIF p_request.grant_kind = 'CONTRACT' THEN
    UPDATE freebyrd_agent_gateway_orchestration.agent_contract_grant g
      SET grant_state = 'REVOKED', grant_version = g.grant_version + 1, changed_at_utc = v_now
      WHERE g.contract_grant_id = p_request.grant_id AND g.grant_version = p_request.expected_grant_version;
  ELSE
    UPDATE freebyrd_agent_gateway_orchestration.agent_data_scope g
      SET grant_state = 'REVOKED', grant_version = g.grant_version + 1, changed_at_utc = v_now
      WHERE g.data_scope_id = p_request.grant_id AND g.grant_version = p_request.expected_grant_version;
  END IF;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U7_EXPECTED_VERSION_CONFLICT';
  END IF;
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U7_GRANT_AUTHORITY', 'U7_AGENT_GRANT', p_request.grant_id, 'U7_AGENT_GRANT_REVOKED',
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u7-revoke:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_id, 'SUCCESS'::text, 'REVOKED'::text, v_revocation_digest, 'U7_GRANT_REVOKED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_agent_gateway_orchestration.revoke_agent_grant_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_agent_gateway_orchestration.revoke_agent_grant_v1(freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1)
  IS 'U7 M501 sole port (freebyrd.u7.agent-grant-revoke/1): appends one revocation, makes the grant REVOKED with a version fence and one audit; never cancels a target action by assumption; sole grantee fb_agent_grant_authority_runtime.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_agent_gateway_orchestration FROM fb_agent_gateway_definer;
INSERT INTO freebyrd_agent_gateway_orchestration.unit7_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010501', 'agent-gateway-orchestration',
  'U7 M501: agent principal, exact lane/contract/data-scope grants, redaction policy, append-only revocation and revoke_agent_grant_v1. LOCAL_SYNTHETIC_NO_EFFECT.', 1,
  'Assert U6 M403 and the U7 role fixture; additive schema/tables/type/function; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable local/synthetic database only.',
  'Additive only; Units 1-6 unchanged; no issuance/registration/activation port.',
  'Destroy the run-owned database and reapply Units 2-6, the U7 role fixture, then M501-M503 (never a production rollback).',
  'db/verification/unit7-verification.sql', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
