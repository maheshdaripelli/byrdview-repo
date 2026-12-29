-- up migration
-- unit3_control: module_owner=platform-control; schema_version=1; purpose=assert pre-provisioned local/test roles, create S2-owned schemas and exact migration-control metadata.
-- unit3_control: forward_plan=assert complete NOLOGIN role/membership contract before dependent DDL; create only S2 foundation schemas and bounded ACLs.
-- unit3_control: lock_availability=short catalog/schema locks in an empty disposable synthetic database only.
-- unit3_control: compatibility=additive Unit 3 local/test foundation; Unit 2 source bytes remain immutable and only named ACL grants are additive.
-- unit3_control: local_recovery=discard synthetic database and rerun controlled role fixture plus Unit 2 then Unit 3 S2 migrations.
-- unit3_control: validation=db/verification/unit3-verification.sql#roles-schemas; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
DECLARE
  v_role text;
  v_role_state record;
  v_member_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY[
    'fb_migration','fb_api_runtime','fb_worker_runtime','fb_provider_action_runtime','fb_verification',
    'fb_platform_control_runtime','fb_pre_scope_diagnostic_runtime','fb_pre_scope_retention_runtime',
    'fb_configuration_authority_definer','fb_canonical_lifecycle_definer','fb_platform_control_definer',
    'fb_policy_action_definer','fb_pre_scope_diagnostic_definer'
  ] LOOP
    SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
      INTO v_role_state FROM pg_roles WHERE rolname=v_role;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_ROLE_PRECONDITION_MISSING:' || v_role;
    END IF;
    IF v_role_state.rolcanlogin OR v_role_state.rolsuper OR v_role_state.rolcreatedb
      OR v_role_state.rolcreaterole OR v_role_state.rolreplication OR v_role_state.rolbypassrls THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_ROLE_PRECONDITION_INVALID:' || v_role;
    END IF;
  END LOOP;
  IF NOT has_database_privilege('fb_migration',current_database(),'CREATE') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_MIGRATION_DATABASE_CREATE_MISSING';
  END IF;
  FOREACH v_role IN ARRAY ARRAY[
    'fb_configuration_authority_definer','fb_canonical_lifecycle_definer','fb_platform_control_definer',
    'fb_policy_action_definer','fb_pre_scope_diagnostic_definer'
  ] LOOP
    IF has_database_privilege(v_role,current_database(),'CREATE') THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_ROLE_PRECONDITION_DATABASE_CREATE_PRESENT:' || v_role;
    END IF;
  END LOOP;
  IF NOT EXISTS (
    SELECT 1 FROM pg_parameter_acl p
    CROSS JOIN LATERAL aclexplode(p.paracl) a
    JOIN pg_roles r ON r.oid=a.grantee
    WHERE p.parname='app.tenant_id'
      AND r.rolname='fb_canonical_lifecycle_definer'
      AND a.privilege_type='SET'
      AND NOT a.is_grantable
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_PARAMETER_ACL_MISSING';
  END IF;
  -- PostgreSQL records parameter ACLs with mandatory bootstrap-superuser owner
  -- rows (OID 10) for SET and ALTER SYSTEM; only the third row is this exception.
  IF (SELECT count(*) FROM pg_parameter_acl) <> 1
    OR NOT EXISTS (SELECT 1 FROM pg_parameter_acl WHERE parname='app.tenant_id')
    OR (SELECT count(*) FROM pg_parameter_acl p CROSS JOIN LATERAL aclexplode(p.paracl) a WHERE p.parname='app.tenant_id') <> 3
    OR NOT EXISTS (
      SELECT 1 FROM pg_parameter_acl p CROSS JOIN LATERAL aclexplode(p.paracl) a
      WHERE p.parname='app.tenant_id' AND a.grantor=10 AND a.grantee=10
        AND a.privilege_type='SET' AND NOT a.is_grantable
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_parameter_acl p CROSS JOIN LATERAL aclexplode(p.paracl) a
      WHERE p.parname='app.tenant_id' AND a.grantor=10 AND a.grantee=10
        AND a.privilege_type='ALTER SYSTEM' AND NOT a.is_grantable
    )
    OR EXISTS (
      SELECT 1 FROM pg_parameter_acl p CROSS JOIN LATERAL aclexplode(p.paracl) a
      LEFT JOIN pg_roles r ON r.oid=a.grantee
      WHERE p.parname='app.tenant_id'
        AND NOT (
          (a.grantor=10 AND a.grantee=10 AND a.privilege_type IN ('SET','ALTER SYSTEM') AND NOT a.is_grantable)
          OR (a.grantor=10 AND r.rolname='fb_canonical_lifecycle_definer' AND a.privilege_type='SET' AND NOT a.is_grantable)
        )
    ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_PARAMETER_ACL_UNEXPECTED';
  END IF;
  FOREACH v_member_role IN ARRAY ARRAY[
    'fb_configuration_authority_definer','fb_canonical_lifecycle_definer','fb_platform_control_definer',
    'fb_policy_action_definer','fb_pre_scope_diagnostic_definer'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles r ON r.oid=m.roleid
      JOIN pg_roles member_role ON member_role.oid=m.member
      WHERE r.rolname=v_member_role AND member_role.rolname='fb_migration'
        AND m.inherit_option=false AND m.set_option=true AND m.admin_option=false
    ) THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_ROLE_PRECONDITION_MEMBERSHIP:' || v_member_role;
    END IF;
  END LOOP;
END $$;

-- `fb_migration` is the only schema creator/owner; final definers receive
-- schema USAGE, CREATE only after schema creation and create their objects by SET ROLE.
SET ROLE fb_migration;
CREATE SCHEMA IF NOT EXISTS freebyrd_configuration_authority;
CREATE SCHEMA IF NOT EXISTS freebyrd_canonical_lifecycle;
CREATE SCHEMA IF NOT EXISTS freebyrd_platform_control;
CREATE SCHEMA IF NOT EXISTS freebyrd_pre_scope_diagnostic;
CREATE SCHEMA IF NOT EXISTS freebyrd_policy_action;
REVOKE ALL ON SCHEMA freebyrd_configuration_authority,freebyrd_canonical_lifecycle,freebyrd_platform_control,freebyrd_pre_scope_diagnostic,freebyrd_policy_action FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA freebyrd_configuration_authority TO fb_configuration_authority_definer;
GRANT USAGE,CREATE ON SCHEMA freebyrd_canonical_lifecycle TO fb_canonical_lifecycle_definer;
GRANT USAGE,CREATE ON SCHEMA freebyrd_platform_control TO fb_platform_control_definer;
GRANT USAGE,CREATE ON SCHEMA freebyrd_pre_scope_diagnostic TO fb_pre_scope_diagnostic_definer;
GRANT USAGE,CREATE ON SCHEMA freebyrd_policy_action TO fb_policy_action_definer;
GRANT USAGE ON SCHEMA freebyrd_configuration_authority TO fb_api_runtime;
GRANT USAGE ON SCHEMA freebyrd_platform_control TO fb_api_runtime,fb_platform_control_runtime;
GRANT USAGE ON SCHEMA freebyrd_pre_scope_diagnostic TO fb_pre_scope_diagnostic_runtime,fb_pre_scope_retention_runtime;
DO $$
DECLARE v_schema text; v_owner text;
BEGIN
  FOREACH v_schema IN ARRAY ARRAY[
    'freebyrd_configuration_authority','freebyrd_canonical_lifecycle','freebyrd_platform_control',
    'freebyrd_pre_scope_diagnostic','freebyrd_policy_action'
  ] LOOP
    SELECT pg_get_userbyid(nspowner) INTO v_owner FROM pg_namespace WHERE nspname=v_schema;
    IF NOT FOUND OR v_owner <> 'fb_migration' THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT3_SCHEMA_OWNER_MISMATCH:' || v_schema;
    END IF;
  END LOOP;
END $$;
RESET ROLE;

-- Exact additive Unit 2 ACL allowlist. No Unit 2 DML, CREATE, membership or bypass privilege is granted.
GRANT USAGE ON SCHEMA freebyrd_control,freebyrd_tenant_location,freebyrd_identity_scope,freebyrd_evidence_audit TO fb_configuration_authority_definer;
GRANT REFERENCES (tenant_id) ON TABLE freebyrd_tenant_location.tenant TO fb_configuration_authority_definer;
GRANT REFERENCES (tenant_id,location_id) ON TABLE freebyrd_tenant_location.location TO fb_configuration_authority_definer;
GRANT REFERENCES (tenant_id,principal_id) ON TABLE freebyrd_identity_scope.principal TO fb_configuration_authority_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text),freebyrd_control.optional_location_id() TO fb_configuration_authority_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text) TO fb_configuration_authority_definer;

GRANT USAGE ON SCHEMA freebyrd_control,freebyrd_tenant_location,freebyrd_identity_scope TO fb_canonical_lifecycle_definer;
GRANT SELECT ON TABLE freebyrd_tenant_location.tenant,freebyrd_tenant_location.location,freebyrd_identity_scope.principal TO fb_canonical_lifecycle_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text),freebyrd_control.optional_location_id() TO fb_canonical_lifecycle_definer;

GRANT USAGE ON SCHEMA freebyrd_tenant_location,freebyrd_evidence_audit TO fb_platform_control_definer;
GRANT REFERENCES (tenant_id) ON TABLE freebyrd_tenant_location.tenant TO fb_platform_control_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text) TO fb_platform_control_definer;

GRANT USAGE ON SCHEMA freebyrd_control,freebyrd_tenant_location,freebyrd_identity_scope,freebyrd_evidence_audit TO fb_policy_action_definer;
GRANT REFERENCES (tenant_id) ON TABLE freebyrd_tenant_location.tenant TO fb_policy_action_definer;
GRANT REFERENCES (tenant_id,location_id) ON TABLE freebyrd_tenant_location.location TO fb_policy_action_definer;
GRANT REFERENCES (tenant_id,principal_id) ON TABLE freebyrd_identity_scope.principal TO fb_policy_action_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text),freebyrd_control.optional_location_id() TO fb_policy_action_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text) TO fb_policy_action_definer;

-- Migration-control metadata is owned and written by the migration role only.
SET ROLE fb_migration;
CREATE TABLE freebyrd_control.unit3_migration_metadata (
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
ALTER TABLE freebyrd_control.unit3_migration_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_control.unit3_migration_metadata FORCE ROW LEVEL SECURITY;
CREATE POLICY unit3_migration_metadata_owner_all ON freebyrd_control.unit3_migration_metadata
  TO fb_migration USING (true) WITH CHECK (true);
COMMENT ON TABLE freebyrd_control.unit3_migration_metadata IS 'Unit 3 migration-control register; local/test control metadata, not configuration or policy authority.';
INSERT INTO freebyrd_control.unit3_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202609300101','platform-control','Assert Unit 3 pre-provisioned role graph; create bounded schemas, exact ACL allowlist and migration metadata.',1,
  'Assert roles before dependent DDL; establish final-owner schemas and no-grant-option ACLs.','Short catalog/schema locks in disposable empty synthetic database.',
  'Additive S2 foundation; Unit 2 source bytes immutable; no runtime DML path.','Discard synthetic database and reapply Unit 2 then S2 Unit 3 migrations.',
  'db/verification/unit3-verification.sql#roles-schemas','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;
