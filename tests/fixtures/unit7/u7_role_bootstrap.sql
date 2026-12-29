-- Disposable local/test fixture only (Unit 7 work order §3.3). No production role provisioning.
-- Run by the disposable-cluster bootstrap administrator after the accepted U5/U6 role fixture and before M501.
-- Never invoked by an application or runtime port. Creates exactly the three Unit 7 roles, all
-- NOLOGIN/NOINHERIT/NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS, with no credential.
-- fb_read_model_export_definer is a future Unit 9 role and is deliberately NOT created here.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['fb_agent_gateway_definer', 'fb_agent_gateway_runtime', 'fb_agent_grant_authority_runtime'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', r);
    ELSE
      EXECUTE format('ALTER ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', r);
    END IF;
  END LOOP;
END $$;
-- The only controlled membership: fb_migration may SET ROLE to the U7 definer to create its functions as their final
-- owner. Runtime roles receive no membership.
GRANT fb_agent_gateway_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
