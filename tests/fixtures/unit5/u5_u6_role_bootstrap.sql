-- Disposable local/test fixture only. No production role provisioning (work order §7.1).
-- Run by the disposable-cluster bootstrap administrator after the Unit 3 and Unit 4 role fixtures and
-- before M301. Never invoked by an application or runtime port. Creates exactly the nine U5/U6-foundation
-- roles, all NOLOGIN/NOINHERIT/NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS, no credential.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY[
    'fb_evidence_audit_definer', 'fb_event_ingress_normalization_definer', 'fb_ingress_runtime',
    'fb_event_ingress_query_runtime', 'fb_evidence_access_audit_runtime',
    'fb_provider_capability_health_definer', 'fb_provider_adapters_definer',
    'fb_provider_capability_setup_runtime', 'fb_provider_adapter_runtime'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', r);
    ELSE
      EXECUTE format('ALTER ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', r);
    END IF;
  END LOOP;
END $$;
-- The only controlled memberships: fb_migration may SET ROLE to each definer to create its functions as their
-- final owner. Runtime roles receive no membership.
GRANT fb_evidence_audit_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_event_ingress_normalization_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_provider_capability_health_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT fb_provider_adapters_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
