-- Disposable local/test fixture only. No production role provisioning.
-- Run by the disposable-cluster bootstrap administrator after tests/fixtures/unit3/s2-role-bootstrap.sql
-- and before M107/M201 (Rev-5 §3.2.1 item 1). Never invoked by an application or runtime port.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='fb_action_ledger_delivery_definer') THEN
    CREATE ROLE fb_action_ledger_delivery_definer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  ELSE
    ALTER ROLE fb_action_ledger_delivery_definer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;
-- The sole controlled membership: fb_migration may SET ROLE to create the U4 functions as their final owner.
GRANT fb_action_ledger_delivery_definer TO fb_migration WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
