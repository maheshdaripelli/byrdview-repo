-- up migration
-- unit8_control: migration_id=202610010601; module_owner=migration-readiness; schema_version=1; purpose=Unit 8 M601: schema, Unit 8 register, source inventory/entity, field mapping, crosswalk and retention declarations, and the ports register_source_inventory_v1 and register_field_mapping_v1.
-- unit8_control: forward_plan=assert the accepted Unit 7 M501-M503 register and the four-role U8 fixture; additive schema/tables/types/RLS/functions only; temporary CREATE granted to the readiness definer and revoked in-migration.
-- unit8_control: lock_availability=short additive catalog locks in an empty disposable local/synthetic database only.
-- unit8_control: compatibility=additive only; Units 1-7 objects unchanged; scope-spine FKs only; no predecessor DML/read.
-- unit8_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit8_control: local_recovery=destroy the run-owned database and reapply Units 2-7, the U8 role fixture, then M601-M603; never a production rollback plan.
-- unit8_control: validation=db/verification/unit8-verification.sql; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regclass('freebyrd_agent_gateway_orchestration.unit7_migration_metadata') IS NULL
     OR (SELECT count(*) FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata
         WHERE migration_id IN ('202610010501','202610010502','202610010503')) <> 3
     OR to_regclass('public.freebyrd_unit7_migrations') IS NULL
     OR (SELECT string_agg(name, '|' ORDER BY id) FROM public.freebyrd_unit7_migrations)
        IS DISTINCT FROM '202610010501_unit7_agent_principal_grants|202610010502_unit7_gateway_sdr_subscription|202610010503_unit7_acl_catalog_assertions' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_PREDECESSOR_U7_MISSING';
  END IF;
  IF to_regnamespace('freebyrd_migration_readiness') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_CATALOG_COLLISION';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('fb_migration_readiness_definer','fb_migration_readiness_runtime',
        'fb_migration_readiness_recovery_authority','fb_migration_rehearsal_target_definer')
        AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls) <> 4
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_read_model_export_definer')
     OR (SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles mr ON mr.oid = m.member
         WHERE r.rolname IN ('fb_migration_readiness_definer','fb_migration_rehearsal_target_definer')
           AND mr.rolname = 'fb_migration' AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option) <> 2
     OR (SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.roleid JOIN pg_roles mr ON mr.oid = m.member
         WHERE r.rolname IN ('fb_migration_readiness_definer','fb_migration_readiness_runtime',
                 'fb_migration_readiness_recovery_authority','fb_migration_rehearsal_target_definer')
            OR mr.rolname IN ('fb_migration_readiness_definer','fb_migration_readiness_runtime',
                 'fb_migration_readiness_recovery_authority','fb_migration_rehearsal_target_definer')) <> 2 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ROLE_PRECONDITION';
  END IF;
END $$;

CREATE SCHEMA freebyrd_migration_readiness AUTHORIZATION fb_migration;
SET ROLE fb_migration;
REVOKE ALL ON SCHEMA freebyrd_migration_readiness FROM PUBLIC;

CREATE TABLE freebyrd_migration_readiness.unit8_migration_metadata (
  migration_id text PRIMARY KEY CHECK (migration_id IN ('202610010601','202610010602','202610010603')),
  module_owner text NOT NULL CHECK (module_owner = 'migration-readiness'),
  purpose text NOT NULL,
  schema_version integer NOT NULL,
  forward_plan text NOT NULL,
  lock_availability_notes text NOT NULL,
  compatibility_notes text NOT NULL,
  local_recovery_plan text NOT NULL,
  validation_ref text NOT NULL,
  recovery_owner text NOT NULL,
  manifest_stage text NOT NULL CHECK (manifest_stage = 'U8_MIGRATION_READINESS_V1'),
  checksum_algorithm text NOT NULL DEFAULT 'SHA-256',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE freebyrd_migration_readiness.unit8_migration_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.unit8_migration_metadata FORCE ROW LEVEL SECURITY;
CREATE POLICY unit8_migration_metadata_owner_all ON freebyrd_migration_readiness.unit8_migration_metadata
  TO fb_migration USING (true) WITH CHECK (true);
COMMENT ON TABLE freebyrd_migration_readiness.unit8_migration_metadata IS 'U8 migration-control register (M601-M603 only); local/test control metadata, not authority. Predecessor registers never receive a Unit 8 row.';

-- Work order §4: metadata-only source inventory. No locator, credential, sample or real source value is representable.
CREATE TABLE freebyrd_migration_readiness.source_inventory (
  source_inventory_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  source_system_code text NOT NULL CHECK (source_system_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  source_owner_ref uuid NULL,
  source_owner_digest bytea NULL CHECK (source_owner_digest IS NULL OR octet_length(source_owner_digest) = 32),
  system_of_record text NOT NULL CHECK (system_of_record IN ('YES','NO','UNKNOWN')),
  source_contract_name text NULL CHECK (source_contract_name IS NULL OR source_contract_name ~ '^[a-z][a-z0-9]*([.-][a-z0-9]+)*$'),
  source_contract_version text NULL CHECK (source_contract_version IS NULL OR source_contract_version ~ '^[0-9]{1,8}$'),
  source_kind text NOT NULL CHECK (source_kind IN ('RELATIONAL_EXPORT','FILE_EXPORT','API_EXPORT','SPREADSHEET',
    'MANUAL_RECORD','UNKNOWN')),
  sensitivity_classification text NOT NULL CHECK (sensitivity_classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  access_certification_digest bytea NULL CHECK (access_certification_digest IS NULL OR octet_length(access_certification_digest) = 32),
  profile_digest bytea NULL CHECK (profile_digest IS NULL OR octet_length(profile_digest) = 32),
  inventory_digest bytea NOT NULL CHECK (octet_length(inventory_digest) = 32),
  inventory_version integer NOT NULL CHECK (inventory_version >= 1),
  inventory_state text NOT NULL CHECK (inventory_state IN ('TBD','PENDING','BLOCKED','NOT_APPLICABLE')),
  evidence_scope text NOT NULL CHECK (evidence_scope = 'LOCAL_SYNTHETIC'),
  principal_ref uuid NOT NULL,
  correlation_id uuid NOT NULL,
  first_request_id uuid NOT NULL,
  audit_event_id uuid NOT NULL,
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT source_inventory_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  -- Unknown owner/contract/access/profile is never inferred: it can only be TBD, BLOCKED or NOT_APPLICABLE.
  CONSTRAINT source_inventory_unknown_not_pending CHECK (inventory_state <> 'PENDING' OR (system_of_record <> 'UNKNOWN'
    AND source_owner_digest IS NOT NULL AND source_contract_name IS NOT NULL AND source_contract_version IS NOT NULL
    AND access_certification_digest IS NOT NULL AND profile_digest IS NOT NULL)),
  CONSTRAINT source_inventory_identity_unique UNIQUE (tenant_id, scope_location_key, source_system_code, inventory_version),
  CONSTRAINT source_inventory_scope_key_unique UNIQUE (source_inventory_id, tenant_id, scope_location_key),
  CONSTRAINT source_inventory_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT source_inventory_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT source_inventory_principal_fk FOREIGN KEY (tenant_id, principal_ref)
    REFERENCES freebyrd_identity_scope.principal(tenant_id, principal_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE freebyrd_migration_readiness.source_entity_inventory (
  source_entity_id uuid PRIMARY KEY,
  source_inventory_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  source_entity_code text NOT NULL CHECK (source_entity_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  entity_schema_digest bytea NOT NULL CHECK (octet_length(entity_schema_digest) = 32),
  key_strategy_code text NOT NULL CHECK (key_strategy_code IN ('NATURAL_KEY','SURROGATE_KEY','COMPOSITE_KEY')),
  key_strategy_digest bytea NOT NULL CHECK (octet_length(key_strategy_digest) = 32),
  cardinality_lower bigint NOT NULL CHECK (cardinality_lower >= 0),
  cardinality_upper bigint NOT NULL,
  volume_upper_bound bigint NOT NULL CHECK (volume_upper_bound >= 0),
  change_frequency_code text NOT NULL CHECK (change_frequency_code IN ('STATIC','DAILY','HOURLY','CONTINUOUS','UNKNOWN')),
  scope_resolution_method text NOT NULL CHECK (scope_resolution_method IN ('EXPLICIT_TENANT','EXPLICIT_LOCATION','UNRESOLVED')),
  entity_classification text NOT NULL CHECK (entity_classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  sample_profile_digest bytea NULL CHECK (sample_profile_digest IS NULL OR octet_length(sample_profile_digest) = 32),
  entity_state text NOT NULL CHECK (entity_state IN ('INVENTORIED','PROFILED','BLOCKED')),
  entity_evidence_digest bytea NOT NULL CHECK (octet_length(entity_evidence_digest) = 32),
  current_assessment_id uuid NULL,
  current_assessment_version bigint NOT NULL DEFAULT 0 CHECK (current_assessment_version >= 0),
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
  changed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  audit_event_id uuid NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT source_entity_cardinality_range CHECK (cardinality_upper >= cardinality_lower),
  CONSTRAINT source_entity_profiled_has_profile CHECK (entity_state <> 'PROFILED' OR sample_profile_digest IS NOT NULL),
  CONSTRAINT source_entity_unresolved_blocked CHECK (scope_resolution_method <> 'UNRESOLVED' OR entity_state = 'BLOCKED'),
  CONSTRAINT source_entity_scope_resolution_shape CHECK (scope_resolution_method = 'UNRESOLVED'
    OR (scope_resolution_method = 'EXPLICIT_TENANT' AND scope_kind = 'TENANT')
    OR (scope_resolution_method = 'EXPLICIT_LOCATION' AND scope_kind = 'LOCATION')),
  CONSTRAINT source_entity_identity_unique UNIQUE (source_inventory_id, source_entity_code, entity_schema_digest),
  CONSTRAINT source_entity_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT source_entity_scope_key_unique UNIQUE (source_entity_id, tenant_id, scope_location_key),
  CONSTRAINT source_entity_inventory_fk FOREIGN KEY (source_inventory_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.source_inventory(source_inventory_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- Append-only mapping revisions: a successor (including REVOKED) is a new revision; nothing is altered in place.
CREATE TABLE freebyrd_migration_readiness.field_mapping (
  field_mapping_id uuid PRIMARY KEY,
  source_entity_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  source_field_code text NOT NULL CHECK (source_field_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  source_field_type_code text NOT NULL CHECK (source_field_type_code IN ('TEXT','INTEGER','DECIMAL','BOOLEAN','DATE',
    'TIMESTAMP','UUID','BINARY','UNKNOWN')),
  source_nullable boolean NOT NULL,
  target_module_code text NOT NULL CHECK (target_module_code ~ '^[a-z][a-z0-9-]{2,63}$'),
  target_contract_name text NOT NULL CHECK (target_contract_name ~ '^freebyrd\.[a-z0-9]+([.-][a-z0-9]+)*$'),
  target_contract_version text NOT NULL CHECK (target_contract_version ~ '^[0-9]{1,8}$'),
  target_entity_code text NOT NULL CHECK (target_entity_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  target_field_code text NOT NULL CHECK (target_field_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  target_typed_ref_digest bytea NOT NULL CHECK (octet_length(target_typed_ref_digest) = 32),
  transform_rule_code text NOT NULL CHECK (transform_rule_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  transform_rule_digest bytea NOT NULL CHECK (octet_length(transform_rule_digest) = 32),
  null_policy text NOT NULL CHECK (null_policy IN ('REQUIRED','ALLOW_NULL','QUARANTINE')),
  default_policy text NOT NULL CHECK (default_policy IN ('NO_DEFAULT','LITERAL_VERSIONED_DEFAULT')),
  default_literal_digest bytea NULL CHECK (default_literal_digest IS NULL OR octet_length(default_literal_digest) = 32),
  default_version integer NULL CHECK (default_version IS NULL OR default_version >= 1),
  unknown_handling text NOT NULL CHECK (unknown_handling IN ('RESTRICT','QUARANTINE','NOT_APPLICABLE')),
  mapping_classification text NOT NULL CHECK (mapping_classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  mapping_revision integer NOT NULL CHECK (mapping_revision >= 1),
  mapping_state text NOT NULL CHECK (mapping_state IN ('DRAFT','VALIDATED','REVOKED')),
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  approval_evidence_digest bytea NULL CHECK (approval_evidence_digest IS NULL OR octet_length(approval_evidence_digest) = 32),
  mapping_digest bytea NOT NULL CHECK (octet_length(mapping_digest) = 32),
  mapping_evidence_digest bytea NOT NULL CHECK (octet_length(mapping_evidence_digest) = 32),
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
  CONSTRAINT field_mapping_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  -- No implicit default: a literal default is versioned and digest-bound, otherwise none is recorded.
  CONSTRAINT field_mapping_default_shape CHECK ((default_policy = 'NO_DEFAULT' AND default_literal_digest IS NULL
      AND default_version IS NULL)
    OR (default_policy = 'LITERAL_VERSIONED_DEFAULT' AND default_literal_digest IS NOT NULL AND default_version IS NOT NULL)),
  -- A nullable source input always has an explicit non-REQUIRED disposition.
  CONSTRAINT field_mapping_nullable_disposition CHECK (NOT source_nullable OR null_policy <> 'REQUIRED'),
  CONSTRAINT field_mapping_validated_shape CHECK (mapping_state <> 'VALIDATED' OR (approval_evidence_digest IS NOT NULL
    AND mapping_classification <> 'TBD' AND source_field_type_code <> 'UNKNOWN')),
  CONSTRAINT field_mapping_revision_unique UNIQUE (source_entity_id, source_field_code, target_contract_name,
    target_contract_version, target_field_code, mapping_revision),
  CONSTRAINT field_mapping_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT field_mapping_scope_key_unique UNIQUE (field_mapping_id, tenant_id, scope_location_key),
  CONSTRAINT field_mapping_entity_fk FOREIGN KEY (source_entity_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.source_entity_inventory(source_entity_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- Declarative only: never a U6 external identity binding or a real crosswalk.
CREATE TABLE freebyrd_migration_readiness.mapping_crosswalk_rule (
  crosswalk_rule_id uuid PRIMARY KEY,
  field_mapping_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  rule_kind text NOT NULL CHECK (rule_kind IN ('EXACT_HASH','COMPOSITE_HASH','MANUAL_EVIDENCE','UNRESOLVED')),
  source_key_field_set_digest bytea NOT NULL CHECK (octet_length(source_key_field_set_digest) = 32),
  target_typed_ref_kind text NOT NULL CHECK (target_typed_ref_kind ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  collision_disposition text NOT NULL CHECK (collision_disposition IN ('BLOCK','QUARANTINE')),
  rule_state text NOT NULL CHECK (rule_state IN ('DECLARED','BLOCKED')),
  rule_evidence_digest bytea NULL CHECK (rule_evidence_digest IS NULL OR octet_length(rule_evidence_digest) = 32),
  rule_digest bytea NOT NULL CHECK (octet_length(rule_digest) = 32),
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT mapping_crosswalk_unresolved_blocked CHECK (rule_kind <> 'UNRESOLVED' OR rule_state = 'BLOCKED'),
  CONSTRAINT mapping_crosswalk_manual_evidence CHECK (rule_kind <> 'MANUAL_EVIDENCE' OR rule_evidence_digest IS NOT NULL),
  CONSTRAINT mapping_crosswalk_mapping_unique UNIQUE (field_mapping_id),
  CONSTRAINT mapping_crosswalk_mapping_fk FOREIGN KEY (field_mapping_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.field_mapping(field_mapping_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- A classification declaration, never a retention disposition or legal approval; unknown retention never permits deletion.
CREATE TABLE freebyrd_migration_readiness.retention_classification (
  retention_classification_id uuid PRIMARY KEY,
  field_mapping_id uuid NOT NULL,
  source_entity_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid GENERATED ALWAYS AS (COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  source_field_code text NOT NULL CHECK (source_field_code ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  data_classification text NOT NULL CHECK (data_classification IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  declared_retention_code varchar(64) NOT NULL
    CHECK (declared_retention_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  legal_hold_state text NOT NULL CHECK (legal_hold_state IN ('UNKNOWN','PENDING')),
  policy_evidence_digest bytea NULL CHECK (policy_evidence_digest IS NULL OR octet_length(policy_evidence_digest) = 32),
  classification_digest bytea NOT NULL CHECK (octet_length(classification_digest) = 32),
  recorded_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT retention_classification_mapping_unique UNIQUE (field_mapping_id),
  CONSTRAINT retention_classification_mapping_fk FOREIGN KEY (field_mapping_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.field_mapping(field_mapping_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT retention_classification_entity_fk FOREIGN KEY (source_entity_id, tenant_id, scope_location_key)
    REFERENCES freebyrd_migration_readiness.source_entity_inventory(source_entity_id, tenant_id, scope_location_key)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);

ALTER TABLE freebyrd_migration_readiness.source_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.source_inventory FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.source_entity_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.source_entity_inventory FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.field_mapping ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.field_mapping FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.mapping_crosswalk_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.mapping_crosswalk_rule FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.retention_classification ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_migration_readiness.retention_classification FORCE ROW LEVEL SECURITY;

-- Definer-only policies: exact transaction tenant and null-safe location.
CREATE POLICY u8_source_inventory_definer_scope ON freebyrd_migration_readiness.source_inventory
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_source_entity_inventory_definer_scope ON freebyrd_migration_readiness.source_entity_inventory
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_field_mapping_definer_scope ON freebyrd_migration_readiness.field_mapping
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_mapping_crosswalk_rule_definer_scope ON freebyrd_migration_readiness.mapping_crosswalk_rule
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u8_retention_classification_definer_scope ON freebyrd_migration_readiness.retention_classification
  TO fb_migration_readiness_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());

REVOKE ALL ON TABLE freebyrd_migration_readiness.unit8_migration_metadata, freebyrd_migration_readiness.source_inventory,
  freebyrd_migration_readiness.source_entity_inventory, freebyrd_migration_readiness.field_mapping,
  freebyrd_migration_readiness.mapping_crosswalk_rule, freebyrd_migration_readiness.retention_classification FROM PUBLIC;

-- §3.4 readiness-definer relation roster for the M601 relations: SELECT+INSERT; one fenced pointer update on entities.
GRANT SELECT, INSERT ON TABLE freebyrd_migration_readiness.source_inventory,
  freebyrd_migration_readiness.source_entity_inventory, freebyrd_migration_readiness.field_mapping,
  freebyrd_migration_readiness.mapping_crosswalk_rule, freebyrd_migration_readiness.retention_classification
  TO fb_migration_readiness_definer;
GRANT UPDATE (current_assessment_id, current_assessment_version, changed_at_utc)
  ON TABLE freebyrd_migration_readiness.source_entity_inventory TO fb_migration_readiness_definer;

COMMENT ON TABLE freebyrd_migration_readiness.source_inventory IS 'U8: metadata-only source inventory declaration (TBD|PENDING|BLOCKED|NOT_APPLICABLE); unknown owner/contract/access/profile is never inferred; no locator, credential, sample or real source data.';
COMMENT ON TABLE freebyrd_migration_readiness.source_entity_inventory IS 'U8: source entity/schema/key-strategy/profile digests (INVENTORIED|PROFILED|BLOCKED); only the current-assessment pointer moves, with a version fence.';
COMMENT ON TABLE freebyrd_migration_readiness.field_mapping IS 'U8: append-only typed mapping revisions (DRAFT|VALIDATED|REVOKED) with explicit null/default/unknown treatment; never writes a target.';
COMMENT ON TABLE freebyrd_migration_readiness.mapping_crosswalk_rule IS 'U8: declarative crosswalk rule; never a U6 external identity binding; UNRESOLVED is BLOCKED.';
COMMENT ON TABLE freebyrd_migration_readiness.retention_classification IS 'U8: retention classification declaration; not a retention disposition, deletion or legal approval.';

CREATE TYPE freebyrd_migration_readiness.fb_u8_source_inventory_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  evidence_scope text, source_system_code text, source_owner_ref uuid, source_owner_digest bytea, system_of_record text,
  source_contract_name text, source_contract_version text, source_kind text, sensitivity_classification text,
  access_certification_digest bytea, profile_digest bytea, inventory_digest bytea, inventory_version integer,
  inventory_state text, source_entity_code text, entity_schema_digest bytea, key_strategy_code text,
  key_strategy_digest bytea, cardinality_lower bigint, cardinality_upper bigint, volume_upper_bound bigint,
  change_frequency_code text, scope_resolution_method text, entity_classification text, sample_profile_digest bytea,
  entity_state text
);
CREATE TYPE freebyrd_migration_readiness.fb_u8_field_mapping_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  evidence_scope text, source_entity_id uuid, expected_prior_revision integer, source_field_code text,
  source_field_type_code text, source_nullable boolean, target_module_code text, target_contract_name text,
  target_contract_version text, target_entity_code text, target_field_code text, target_typed_ref_digest bytea,
  transform_rule_code text, transform_rule_digest bytea, null_policy text, default_policy text,
  default_literal_digest bytea, default_version integer, unknown_handling text, mapping_classification text,
  mapping_state text, effective_from_utc timestamptz, effective_until_utc timestamptz, approval_evidence_digest bytea,
  mapping_digest bytea, crosswalk_rule_kind text, crosswalk_key_field_set_digest bytea, crosswalk_target_ref_kind text,
  crosswalk_collision_disposition text, crosswalk_evidence_digest bytea, retention_data_classification text,
  retention_legal_hold_state text, retention_policy_evidence_digest bytea
);
REVOKE ALL ON TYPE freebyrd_migration_readiness.fb_u8_source_inventory_request_v1,
  freebyrd_migration_readiness.fb_u8_field_mapping_request_v1 FROM PUBLIC;
GRANT USAGE ON SCHEMA freebyrd_migration_readiness TO fb_migration_readiness_definer;
GRANT USAGE ON TYPE freebyrd_migration_readiness.fb_u8_source_inventory_request_v1,
  freebyrd_migration_readiness.fb_u8_field_mapping_request_v1 TO fb_migration_readiness_definer;
GRANT CREATE ON SCHEMA freebyrd_migration_readiness TO fb_migration_readiness_definer;
RESET ROLE;

SET ROLE fb_migration_readiness_definer;

-- §5.2 register_source_inventory_v1: one immutable inventory (shared by identity) plus one immutable entity per call.
CREATE FUNCTION freebyrd_migration_readiness.register_source_inventory_v1(
  p_request freebyrd_migration_readiness.fb_u8_source_inventory_request_v1
) RETURNS TABLE(subject_id uuid, classification text, state text, evidence_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
  v_digest bytea;
  v_existing record;
  v_inventory record;
  v_inventory_id uuid;
  v_entity_id uuid;
  v_audit uuid;
  v_evidence bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.source-inventory-register'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.evidence_scope, p_request.source_system_code,
       p_request.system_of_record, p_request.source_kind, p_request.sensitivity_classification,
       p_request.inventory_digest, p_request.inventory_version, p_request.inventory_state, p_request.source_entity_code,
       p_request.entity_schema_digest, p_request.key_strategy_code, p_request.key_strategy_digest,
       p_request.cardinality_lower, p_request.cardinality_upper, p_request.volume_upper_bound,
       p_request.change_frequency_code, p_request.scope_resolution_method, p_request.entity_classification,
       p_request.entity_state) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF p_request.evidence_scope <> 'LOCAL_SYNTHETIC' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_NON_LOCAL_CLASSIFICATION';
  END IF;
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.inventory_digest) <> 32 OR octet_length(p_request.entity_schema_digest) <> 32
     OR octet_length(p_request.key_strategy_digest) <> 32
     OR (p_request.source_owner_digest IS NOT NULL AND octet_length(p_request.source_owner_digest) <> 32)
     OR (p_request.access_certification_digest IS NOT NULL AND octet_length(p_request.access_certification_digest) <> 32)
     OR (p_request.profile_digest IS NOT NULL AND octet_length(p_request.profile_digest) <> 32)
     OR (p_request.sample_profile_digest IS NOT NULL AND octet_length(p_request.sample_profile_digest) <> 32)
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.inventory_state NOT IN ('TBD','PENDING','BLOCKED','NOT_APPLICABLE')
     OR p_request.entity_state NOT IN ('INVENTORIED','PROFILED','BLOCKED')
     OR p_request.inventory_version < 1 OR p_request.cardinality_lower < 0
     OR p_request.cardinality_upper < p_request.cardinality_lower OR p_request.volume_upper_bound < 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.source-inventory-register|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.evidence_scope, p_request.source_system_code, p_request.source_owner_ref::text,
      encode(p_request.source_owner_digest,'hex'), p_request.system_of_record, p_request.source_contract_name,
      p_request.source_contract_version, p_request.source_kind, p_request.sensitivity_classification,
      encode(p_request.access_certification_digest,'hex'), encode(p_request.profile_digest,'hex'),
      encode(p_request.inventory_digest,'hex'), p_request.inventory_version::text, p_request.inventory_state,
      p_request.source_entity_code, encode(p_request.entity_schema_digest,'hex'), p_request.key_strategy_code,
      encode(p_request.key_strategy_digest,'hex'), p_request.cardinality_lower::text, p_request.cardinality_upper::text,
      p_request.volume_upper_bound::text, p_request.change_frequency_code, p_request.scope_resolution_method,
      p_request.entity_classification, encode(p_request.sample_profile_digest,'hex'), p_request.entity_state]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-inventory-key|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT e.source_entity_id, e.request_digest, e.entity_state, e.entity_evidence_digest INTO v_existing
    FROM freebyrd_migration_readiness.source_entity_inventory e
    WHERE e.tenant_id = p_request.tenant_id AND e.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.source_entity_id, 'SUCCESS'::text, v_existing.entity_state::text,
      v_existing.entity_evidence_digest, 'U8_SOURCE_INVENTORY_REGISTERED'::text;
    RETURN;
  END IF;
  -- Inventory identity: tenant/scope/system code/version. Same identity with a changed declaration digest conflicts.
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-inventory|' || p_request.tenant_id::text || '|'
    || coalesce(p_request.location_id::text, '-') || '|' || p_request.source_system_code || '|'
    || p_request.inventory_version::text, 0));
  SELECT i.source_inventory_id, i.inventory_digest, i.inventory_state INTO v_inventory
    FROM freebyrd_migration_readiness.source_inventory i
    WHERE i.tenant_id = p_request.tenant_id AND i.location_id IS NOT DISTINCT FROM p_request.location_id
      AND i.source_system_code = p_request.source_system_code AND i.inventory_version = p_request.inventory_version;
  IF FOUND AND v_inventory.inventory_digest <> p_request.inventory_digest THEN
    RETURN QUERY SELECT v_inventory.source_inventory_id, 'REJECTED'::text, v_inventory.inventory_state::text,
      NULL::bytea, 'U8_INVENTORY_DIGEST_CONFLICT'::text;
    RETURN;
  END IF;
  -- Unknown owner/contract/access/profile can never be declared PENDING (never inferred).
  IF p_request.inventory_state = 'PENDING' AND (p_request.system_of_record = 'UNKNOWN'
       OR p_request.source_owner_digest IS NULL OR p_request.source_contract_name IS NULL
       OR p_request.source_contract_version IS NULL OR p_request.access_certification_digest IS NULL
       OR p_request.profile_digest IS NULL) THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, 'TBD'::text, NULL::bytea, 'U8_UNKNOWN_NOT_INFERRED'::text;
    RETURN;
  END IF;
  IF (p_request.entity_state = 'PROFILED' AND p_request.sample_profile_digest IS NULL)
     OR (p_request.scope_resolution_method = 'UNRESOLVED' AND p_request.entity_state <> 'BLOCKED')
     OR (p_request.scope_resolution_method = 'EXPLICIT_TENANT' AND p_request.scope_kind <> 'TENANT')
     OR (p_request.scope_resolution_method = 'EXPLICIT_LOCATION' AND p_request.scope_kind <> 'LOCATION') THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, 'BLOCKED'::text, NULL::bytea, 'U8_ENTITY_DECLARATION_RESTRICTED'::text;
    RETURN;
  END IF;
  v_audit := gen_random_uuid();
  IF v_inventory.source_inventory_id IS NULL THEN
    v_inventory_id := gen_random_uuid();
    INSERT INTO freebyrd_migration_readiness.source_inventory(source_inventory_id, tenant_id, location_id, scope_kind,
      source_system_code, source_owner_ref, source_owner_digest, system_of_record, source_contract_name,
      source_contract_version, source_kind, sensitivity_classification, access_certification_digest, profile_digest,
      inventory_digest, inventory_version, inventory_state, evidence_scope, principal_ref, correlation_id,
      first_request_id, audit_event_id, recorded_at_utc)
    VALUES (v_inventory_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      p_request.source_system_code, p_request.source_owner_ref, p_request.source_owner_digest, p_request.system_of_record,
      p_request.source_contract_name, p_request.source_contract_version, p_request.source_kind,
      p_request.sensitivity_classification, p_request.access_certification_digest, p_request.profile_digest,
      p_request.inventory_digest, p_request.inventory_version, p_request.inventory_state, p_request.evidence_scope,
      p_request.principal_ref, p_request.correlation_id, p_request.request_id, v_audit, v_now);
  ELSE
    v_inventory_id := v_inventory.source_inventory_id;
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_migration_readiness.source_entity_inventory e
             WHERE e.source_inventory_id = v_inventory_id AND e.source_entity_code = p_request.source_entity_code
               AND e.entity_schema_digest = p_request.entity_schema_digest) THEN
    RETURN QUERY SELECT NULL::uuid, 'REJECTED'::text, NULL::text, NULL::bytea, 'U8_ENTITY_ALREADY_REGISTERED'::text;
    RETURN;
  END IF;
  v_entity_id := gen_random_uuid();
  v_evidence := sha256(convert_to('freebyrd.u8.source-entity-evidence|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_entity_id::text, v_inventory_id::text, encode(p_request.inventory_digest,'hex'),
      p_request.source_entity_code, encode(p_request.entity_schema_digest,'hex'), p_request.key_strategy_code,
      encode(p_request.key_strategy_digest,'hex'), encode(p_request.sample_profile_digest,'hex'),
      p_request.entity_classification, p_request.entity_state]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_migration_readiness.source_entity_inventory(source_entity_id, source_inventory_id, tenant_id,
    location_id, scope_kind, source_entity_code, entity_schema_digest, key_strategy_code, key_strategy_digest,
    cardinality_lower, cardinality_upper, volume_upper_bound, change_frequency_code, scope_resolution_method,
    entity_classification, sample_profile_digest, entity_state, entity_evidence_digest, request_id, idempotency_key,
    request_digest, principal_ref, actor_ref, correlation_id, causation_id, classification, provenance_digest,
    occurred_at_utc, received_at_utc, recorded_at_utc, changed_at_utc, audit_event_id)
  VALUES (v_entity_id, v_inventory_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
    p_request.source_entity_code, p_request.entity_schema_digest, p_request.key_strategy_code,
    p_request.key_strategy_digest, p_request.cardinality_lower, p_request.cardinality_upper,
    p_request.volume_upper_bound, p_request.change_frequency_code, p_request.scope_resolution_method,
    p_request.entity_classification, p_request.sample_profile_digest, p_request.entity_state, v_evidence,
    p_request.request_id, p_request.idempotency_key, v_digest, p_request.principal_ref, p_request.actor_ref,
    p_request.correlation_id, p_request.causation_id, p_request.classification, p_request.provenance_digest,
    p_request.occurred_at_utc, p_request.received_at_utc, v_now, v_now, v_audit);
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U8_MIGRATION_READINESS', 'U8_SOURCE_ENTITY', v_entity_id, 'U8_SOURCE_INVENTORY_REGISTERED',
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u8-inventory:' || v_entity_id::text,
    encode(v_digest,'hex'));
  RETURN QUERY SELECT v_entity_id, 'SUCCESS'::text, p_request.entity_state::text, v_evidence,
    'U8_SOURCE_INVENTORY_REGISTERED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.register_source_inventory_v1(
  freebyrd_migration_readiness.fb_u8_source_inventory_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.register_source_inventory_v1(freebyrd_migration_readiness.fb_u8_source_inventory_request_v1)
  IS 'U8 M601 port (freebyrd.u8.source-inventory-register/1): immutable LOCAL_SYNTHETIC inventory/entity declaration at TBD|PENDING|BLOCKED|NOT_APPLICABLE; changed digest conflicts; never tests real access; sole grantee fb_migration_readiness_runtime.';

-- §5.2 register_field_mapping_v1: one append-only mapping revision with its crosswalk and retention declarations.
CREATE FUNCTION freebyrd_migration_readiness.register_field_mapping_v1(
  p_request freebyrd_migration_readiness.fb_u8_field_mapping_request_v1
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
  v_prior record;
  v_revision integer;
  v_mapping_id uuid;
  v_audit uuid;
  v_evidence bytea;
  v_rule_state text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.field-mapping-register'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.evidence_scope, p_request.source_entity_id,
       p_request.expected_prior_revision, p_request.source_field_code, p_request.source_field_type_code,
       p_request.source_nullable, p_request.target_module_code, p_request.target_contract_name,
       p_request.target_contract_version, p_request.target_entity_code, p_request.target_field_code,
       p_request.target_typed_ref_digest, p_request.transform_rule_code, p_request.transform_rule_digest,
       p_request.null_policy, p_request.default_policy, p_request.unknown_handling, p_request.mapping_classification,
       p_request.mapping_state, p_request.effective_from_utc, p_request.mapping_digest, p_request.crosswalk_rule_kind,
       p_request.crosswalk_key_field_set_digest, p_request.crosswalk_target_ref_kind,
       p_request.crosswalk_collision_disposition, p_request.retention_data_classification,
       p_request.retention_legal_hold_state) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF p_request.evidence_scope <> 'LOCAL_SYNTHETIC' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_NON_LOCAL_CLASSIFICATION';
  END IF;
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR octet_length(p_request.target_typed_ref_digest) <> 32 OR octet_length(p_request.transform_rule_digest) <> 32
     OR octet_length(p_request.mapping_digest) <> 32 OR octet_length(p_request.crosswalk_key_field_set_digest) <> 32
     OR (p_request.default_literal_digest IS NOT NULL AND octet_length(p_request.default_literal_digest) <> 32)
     OR (p_request.approval_evidence_digest IS NOT NULL AND octet_length(p_request.approval_evidence_digest) <> 32)
     OR (p_request.crosswalk_evidence_digest IS NOT NULL AND octet_length(p_request.crosswalk_evidence_digest) <> 32)
     OR (p_request.retention_policy_evidence_digest IS NOT NULL
         AND octet_length(p_request.retention_policy_evidence_digest) <> 32)
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.mapping_state NOT IN ('DRAFT','VALIDATED','REVOKED') OR p_request.expected_prior_revision < 0
     -- Closed literal grammar only: no free transform syntax and no target/prod/provider/cutover/live claim.
     OR p_request.transform_rule_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR p_request.target_module_code !~ '^[a-z][a-z0-9-]{2,63}$'
     OR p_request.target_contract_name !~ '^freebyrd\.[a-z0-9]+([.-][a-z0-9]+)*$'
     OR p_request.target_contract_version !~ '^[0-9]{1,8}$'
     OR p_request.target_entity_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR p_request.target_field_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR lower(concat_ws('|', p_request.target_module_code, p_request.target_contract_name, p_request.target_entity_code,
          p_request.target_field_code, p_request.transform_rule_code))
        ~ '(^|[^a-z])(prod|production|provider|providers|cutover|live|activate|activation|deploy|deployment)([^a-z]|$)' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.field-mapping-register|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.evidence_scope, p_request.source_entity_id::text, p_request.expected_prior_revision::text,
      p_request.source_field_code, p_request.source_field_type_code, p_request.source_nullable::text,
      p_request.target_module_code, p_request.target_contract_name, p_request.target_contract_version,
      p_request.target_entity_code, p_request.target_field_code, encode(p_request.target_typed_ref_digest,'hex'),
      p_request.transform_rule_code, encode(p_request.transform_rule_digest,'hex'), p_request.null_policy,
      p_request.default_policy, encode(p_request.default_literal_digest,'hex'), p_request.default_version::text,
      p_request.unknown_handling, p_request.mapping_classification, p_request.mapping_state,
      to_char(p_request.effective_from_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.effective_until_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      encode(p_request.approval_evidence_digest,'hex'), encode(p_request.mapping_digest,'hex'),
      p_request.crosswalk_rule_kind, encode(p_request.crosswalk_key_field_set_digest,'hex'),
      p_request.crosswalk_target_ref_kind, p_request.crosswalk_collision_disposition,
      encode(p_request.crosswalk_evidence_digest,'hex'), p_request.retention_data_classification,
      p_request.retention_legal_hold_state, encode(p_request.retention_policy_evidence_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_DIGEST_MISMATCH';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-mapping-key|' || p_request.tenant_id::text || '|'
    || p_request.idempotency_key::text, 0));
  SELECT m.field_mapping_id, m.request_digest, m.mapping_state, m.mapping_evidence_digest INTO v_existing
    FROM freebyrd_migration_readiness.field_mapping m
    WHERE m.tenant_id = p_request.tenant_id AND m.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest <> v_digest THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.field_mapping_id, 'SUCCESS'::text, v_existing.mapping_state::text,
      v_existing.mapping_evidence_digest, 'U8_FIELD_MAPPING_REGISTERED'::text;
    RETURN;
  END IF;
  -- Lineage: the entity must be visible in this exact scope (RLS) and not BLOCKED for a VALIDATED mapping.
  SELECT e.source_entity_id, e.entity_state, e.entity_classification INTO v_entity
    FROM freebyrd_migration_readiness.source_entity_inventory e WHERE e.source_entity_id = p_request.source_entity_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  -- Explicit treatment of nullable/default/unknown/crosswalk/retention inputs; a missing or unsafe one restricts.
  IF (p_request.source_nullable AND p_request.null_policy = 'REQUIRED')
     OR p_request.null_policy NOT IN ('REQUIRED','ALLOW_NULL','QUARANTINE')
     OR p_request.default_policy NOT IN ('NO_DEFAULT','LITERAL_VERSIONED_DEFAULT')
     OR (p_request.default_policy = 'NO_DEFAULT' AND (p_request.default_literal_digest IS NOT NULL
         OR p_request.default_version IS NOT NULL))
     OR (p_request.default_policy = 'LITERAL_VERSIONED_DEFAULT' AND (p_request.default_literal_digest IS NULL
         OR p_request.default_version IS NULL OR p_request.default_version < 1))
     OR p_request.unknown_handling NOT IN ('RESTRICT','QUARANTINE','NOT_APPLICABLE')
     OR p_request.source_field_type_code NOT IN ('TEXT','INTEGER','DECIMAL','BOOLEAN','DATE','TIMESTAMP','UUID','BINARY','UNKNOWN')
     OR p_request.mapping_classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.crosswalk_rule_kind NOT IN ('EXACT_HASH','COMPOSITE_HASH','MANUAL_EVIDENCE','UNRESOLVED')
     OR p_request.crosswalk_collision_disposition NOT IN ('BLOCK','QUARANTINE')
     OR p_request.crosswalk_target_ref_kind !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR (p_request.crosswalk_rule_kind = 'MANUAL_EVIDENCE' AND p_request.crosswalk_evidence_digest IS NULL)
     OR p_request.retention_data_classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.retention_legal_hold_state NOT IN ('UNKNOWN','PENDING')
     OR (p_request.effective_until_utc IS NOT NULL AND p_request.effective_until_utc <= p_request.effective_from_utc)
     OR (p_request.mapping_state = 'VALIDATED' AND (p_request.approval_evidence_digest IS NULL
         OR p_request.mapping_classification = 'TBD' OR p_request.source_field_type_code = 'UNKNOWN'
         OR p_request.crosswalk_rule_kind = 'UNRESOLVED' OR v_entity.entity_state = 'BLOCKED')) THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_MAPPING_TREATMENT_RESTRICTED'::text;
    RETURN;
  END IF;
  -- Revision fence: a revision is appended only on top of the expected prior revision; REVOKED needs a prior revision.
  PERFORM pg_advisory_xact_lock(hashtextextended('u8-mapping|' || p_request.source_entity_id::text || '|'
    || p_request.source_field_code || '|' || p_request.target_contract_name || '|' || p_request.target_contract_version
    || '|' || p_request.target_field_code, 0));
  SELECT coalesce(max(m.mapping_revision), 0) AS revision INTO v_prior
    FROM freebyrd_migration_readiness.field_mapping m
    WHERE m.source_entity_id = p_request.source_entity_id AND m.source_field_code = p_request.source_field_code
      AND m.target_contract_name = p_request.target_contract_name
      AND m.target_contract_version = p_request.target_contract_version
      AND m.target_field_code = p_request.target_field_code;
  IF v_prior.revision <> p_request.expected_prior_revision
     OR (p_request.mapping_state = 'REVOKED' AND v_prior.revision = 0) THEN
    RETURN QUERY SELECT NULL::uuid, 'REJECTED'::text, NULL::text, NULL::bytea, 'U8_EXPECTED_VERSION_CONFLICT'::text;
    RETURN;
  END IF;
  v_revision := v_prior.revision + 1;
  v_mapping_id := gen_random_uuid();
  v_audit := gen_random_uuid();
  v_rule_state := CASE WHEN p_request.crosswalk_rule_kind = 'UNRESOLVED' THEN 'BLOCKED' ELSE 'DECLARED' END;
  v_evidence := sha256(convert_to('freebyrd.u8.field-mapping-evidence|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_mapping_id::text, p_request.source_entity_id::text, p_request.source_field_code,
      p_request.target_contract_name, p_request.target_contract_version, p_request.target_field_code,
      v_revision::text, p_request.mapping_state, encode(p_request.mapping_digest,'hex'),
      p_request.crosswalk_rule_kind, v_rule_state, p_request.retention_legal_hold_state]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_migration_readiness.field_mapping(field_mapping_id, source_entity_id, tenant_id, location_id,
    scope_kind, source_field_code, source_field_type_code, source_nullable, target_module_code, target_contract_name,
    target_contract_version, target_entity_code, target_field_code, target_typed_ref_digest, transform_rule_code,
    transform_rule_digest, null_policy, default_policy, default_literal_digest, default_version, unknown_handling,
    mapping_classification, mapping_revision, mapping_state, effective_from_utc, effective_until_utc,
    approval_evidence_digest, mapping_digest, mapping_evidence_digest, request_id, idempotency_key, request_digest,
    principal_ref, actor_ref, correlation_id, causation_id, classification, provenance_digest, occurred_at_utc,
    received_at_utc, recorded_at_utc, audit_event_id)
  VALUES (v_mapping_id, p_request.source_entity_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
    p_request.source_field_code, p_request.source_field_type_code, p_request.source_nullable,
    p_request.target_module_code, p_request.target_contract_name, p_request.target_contract_version,
    p_request.target_entity_code, p_request.target_field_code, p_request.target_typed_ref_digest,
    p_request.transform_rule_code, p_request.transform_rule_digest, p_request.null_policy, p_request.default_policy,
    p_request.default_literal_digest, p_request.default_version, p_request.unknown_handling,
    p_request.mapping_classification, v_revision, p_request.mapping_state, p_request.effective_from_utc,
    p_request.effective_until_utc, p_request.approval_evidence_digest, p_request.mapping_digest, v_evidence,
    p_request.request_id, p_request.idempotency_key, v_digest, p_request.principal_ref, p_request.actor_ref,
    p_request.correlation_id, p_request.causation_id, p_request.classification, p_request.provenance_digest,
    p_request.occurred_at_utc, p_request.received_at_utc, v_now, v_audit);
  INSERT INTO freebyrd_migration_readiness.mapping_crosswalk_rule(crosswalk_rule_id, field_mapping_id, tenant_id,
    location_id, scope_kind, rule_kind, source_key_field_set_digest, target_typed_ref_kind, collision_disposition,
    rule_state, rule_evidence_digest, rule_digest, recorded_at_utc)
  VALUES (gen_random_uuid(), v_mapping_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
    p_request.crosswalk_rule_kind, p_request.crosswalk_key_field_set_digest, p_request.crosswalk_target_ref_kind,
    p_request.crosswalk_collision_disposition, v_rule_state, p_request.crosswalk_evidence_digest,
    sha256(convert_to('freebyrd.u8.crosswalk-rule|1|' || v_mapping_id::text || '|' || p_request.crosswalk_rule_kind
      || '|' || encode(p_request.crosswalk_key_field_set_digest,'hex') || '|' || p_request.crosswalk_target_ref_kind
      || '|' || p_request.crosswalk_collision_disposition, 'UTF8')), v_now);
  INSERT INTO freebyrd_migration_readiness.retention_classification(retention_classification_id, field_mapping_id,
    source_entity_id, tenant_id, location_id, scope_kind, source_field_code, data_classification,
    declared_retention_code, legal_hold_state, policy_evidence_digest, classification_digest, recorded_at_utc)
  VALUES (gen_random_uuid(), v_mapping_id, p_request.source_entity_id, p_request.tenant_id, p_request.location_id,
    p_request.scope_kind, p_request.source_field_code, p_request.retention_data_classification,
    'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION', p_request.retention_legal_hold_state,
    p_request.retention_policy_evidence_digest,
    sha256(convert_to('freebyrd.u8.retention-classification|1|' || v_mapping_id::text || '|'
      || p_request.retention_data_classification || '|' || p_request.retention_legal_hold_state, 'UTF8')), v_now);
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit, p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U8_MIGRATION_READINESS', 'U8_FIELD_MAPPING', v_mapping_id, 'U8_FIELD_MAPPING_REGISTERED',
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u8-mapping:' || v_mapping_id::text,
    encode(v_digest,'hex'));
  RETURN QUERY SELECT v_mapping_id, 'SUCCESS'::text, p_request.mapping_state::text, v_evidence,
    'U8_FIELD_MAPPING_REGISTERED'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.register_field_mapping_v1(
  freebyrd_migration_readiness.fb_u8_field_mapping_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.register_field_mapping_v1(freebyrd_migration_readiness.fb_u8_field_mapping_request_v1)
  IS 'U8 M601 port (freebyrd.u8.field-mapping-register/1): appends one fenced mapping revision with explicit null/default/unknown/crosswalk/retention treatment; never writes target data; sole grantee fb_migration_readiness_runtime.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_migration_readiness FROM fb_migration_readiness_definer;
INSERT INTO freebyrd_migration_readiness.unit8_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner,
  manifest_stage)
VALUES ('202610010601', 'migration-readiness',
  'U8 M601: source inventory/entity, field mapping, crosswalk and retention declarations; register_source_inventory_v1 and register_field_mapping_v1. LOCAL_SYNTHETIC_NO_EFFECT.', 1,
  'Assert the Unit 7 register and the four-role U8 fixture; additive schema/tables/types/functions; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable local/synthetic database only.',
  'Additive only; Units 1-7 unchanged; scope-spine FKs only; no predecessor DML/read.',
  'Destroy the run-owned database and reapply Units 2-7, the U8 role fixture, then M601-M603 (never a production rollback).',
  'db/verification/unit8-verification.sql', 'Backend Architecture & Coder-Package Lead', 'U8_MIGRATION_READINESS_V1');
RESET ROLE;
