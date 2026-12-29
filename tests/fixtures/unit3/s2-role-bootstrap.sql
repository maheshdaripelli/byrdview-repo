-- Disposable local/test fixture only. No production role provisioning.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY[
    'fb_migration','fb_api_runtime','fb_worker_runtime','fb_provider_action_runtime','fb_verification',
    'fb_platform_control_runtime','fb_pre_scope_diagnostic_runtime','fb_pre_scope_retention_runtime',
    'fb_configuration_authority_definer','fb_canonical_lifecycle_definer','fb_platform_control_definer','fb_policy_action_definer','fb_pre_scope_diagnostic_definer'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',r); ELSE EXECUTE format('ALTER ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',r); END IF;
  END LOOP;
  EXECUTE format('GRANT CREATE ON DATABASE %I TO %I',current_database(),'fb_migration');
  FOREACH r IN ARRAY ARRAY['fb_u3_api_login','fb_u3_platform_login','fb_u3_diagnostic_login','fb_u3_retention_login','fb_u3_unrelated_login'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',r,'synthetic-test-only'); ELSE EXECUTE format('ALTER ROLE %I LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',r); END IF;
  END LOOP;
END $$;
-- The sole approved parameter ACL: no grant option, no runtime/login/PUBLIC grantee.
GRANT SET ON PARAMETER app.tenant_id TO fb_canonical_lifecycle_definer;
GRANT fb_configuration_authority_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_canonical_lifecycle_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_platform_control_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_policy_action_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_pre_scope_diagnostic_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_api_runtime TO fb_u3_api_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_platform_control_runtime TO fb_u3_platform_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_pre_scope_diagnostic_runtime TO fb_u3_diagnostic_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_pre_scope_retention_runtime TO fb_u3_retention_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_worker_runtime TO fb_u3_unrelated_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
