-- up migration
-- Unit 2: local/test role contracts and owned schemas only.

-- unit2_control: module_owner=platform-control; schema_version=1; purpose=assert pre-provisioned local/test role contracts and create owned schemas/metadata.
-- unit2_control: forward_plan=assert exact role preconditions before dependent DDL; lock_availability=short catalog/table locks on empty disposable synthetic baseline.
-- unit2_control: compatibility=additive Unit 2 foundation with no product records; local_recovery=discard synthetic container and rerun controlled fixture plus forward migrations.
-- unit2_control: validation=db/verification/unit2-verification.sql#control; recovery_owner=Backend Architecture & Coder-Package Lead.
DO $$
DECLARE
  role_name text;
  role_state record;
BEGIN
  FOREACH role_name IN ARRAY ARRAY[
    'fb_migration', 'fb_api_runtime', 'fb_worker_runtime',
    'fb_provider_action_runtime', 'fb_verification'
  ] LOOP
    SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
      INTO role_state
      FROM pg_roles
      WHERE rolname = role_name;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_UNIT2_ROLE_PRECONDITION_MISSING:' || role_name;
    END IF;
    IF role_state.rolcanlogin OR role_state.rolsuper OR role_state.rolcreatedb
      OR role_state.rolcreaterole OR role_state.rolreplication OR role_state.rolbypassrls THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_UNIT2_ROLE_PRECONDITION_INVALID:' || role_name;
    END IF;
  END LOOP;
END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS freebyrd_control;
CREATE SCHEMA IF NOT EXISTS freebyrd_tenant_location;
CREATE SCHEMA IF NOT EXISTS freebyrd_identity_scope;
CREATE SCHEMA IF NOT EXISTS freebyrd_evidence_audit;
CREATE SCHEMA IF NOT EXISTS freebyrd_action_ledger_delivery;
ALTER SCHEMA freebyrd_control OWNER TO fb_migration;
ALTER SCHEMA freebyrd_tenant_location OWNER TO fb_migration;
ALTER SCHEMA freebyrd_identity_scope OWNER TO fb_migration;
ALTER SCHEMA freebyrd_evidence_audit OWNER TO fb_migration;
ALTER SCHEMA freebyrd_action_ledger_delivery OWNER TO fb_migration;
SET ROLE fb_migration;

REVOKE ALL ON SCHEMA freebyrd_control FROM PUBLIC;
REVOKE ALL ON SCHEMA freebyrd_tenant_location FROM PUBLIC;
REVOKE ALL ON SCHEMA freebyrd_identity_scope FROM PUBLIC;
REVOKE ALL ON SCHEMA freebyrd_evidence_audit FROM PUBLIC;
REVOKE ALL ON SCHEMA freebyrd_action_ledger_delivery FROM PUBLIC;

GRANT USAGE ON SCHEMA freebyrd_control, freebyrd_tenant_location,
  freebyrd_identity_scope, freebyrd_evidence_audit,
  freebyrd_action_ledger_delivery
  TO fb_api_runtime, fb_worker_runtime, fb_provider_action_runtime, fb_verification;

CREATE TABLE IF NOT EXISTS freebyrd_control.unit2_migration_metadata (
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
COMMENT ON TABLE freebyrd_control.unit2_migration_metadata IS 'Unit 2 migration-control register; local/test control metadata, not an operational policy surface.';
INSERT INTO freebyrd_control.unit2_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202609300001','platform-control','Local/test pre-provisioned role assertions, owned schemas and migration-control metadata.',1,
  'Assert exact pre-provisioned NOLOGIN roles before schemas/control metadata.','Short DDL/catalog locks only in disposable empty synthetic database.',
  'Additive Unit 2 foundation; no product records.','Destroy synthetic database and reapply forward migrations; no production rollback asserted.',
  'db/verification/unit2-verification.sql#control','Backend Architecture & Coder-Package Lead'
);
REVOKE ALL ON TABLE freebyrd_control.unit2_migration_metadata FROM PUBLIC;
GRANT SELECT ON TABLE freebyrd_control.unit2_migration_metadata
  TO fb_api_runtime, fb_worker_runtime, fb_verification;
RESET ROLE;
