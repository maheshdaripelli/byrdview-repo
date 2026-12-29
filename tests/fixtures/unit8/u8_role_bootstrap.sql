-- Disposable local/test fixture only (Unit 8 work order §3.1). No production role provisioning.
-- Run by the disposable-cluster bootstrap administrator after the accepted U7 role fixture and Units 2-7, before M601.
-- Never invoked by an application or runtime port. Creates exactly the four Unit 8 roles, all
-- NOLOGIN/NOINHERIT/NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS, with no credential.
-- fb_read_model_export_definer is a future Unit 9 role and is deliberately NOT created here.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['fb_migration_readiness_definer', 'fb_migration_readiness_runtime',
      'fb_migration_readiness_recovery_authority', 'fb_migration_rehearsal_target_definer'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', r);
    ELSE
      EXECUTE format('ALTER ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', r);
    END IF;
  END LOOP;
END $$;
-- The only controlled memberships: fb_migration may SET ROLE to each U8 definer to create its functions as their final
-- owner. Runtime and recovery roles receive no membership.
GRANT fb_migration_readiness_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_migration_rehearsal_target_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
