-- An operator may open more than one store. The account location is the
-- store they used last. Sealed migrations are not edited.

ALTER TABLE freebyrd_identity_scope.account
  ADD COLUMN IF NOT EXISTS location_id uuid;

CREATE OR REPLACE FUNCTION freebyrd_tenant_location.onboard_store_v1(
  p_tenant_id uuid,
  p_principal_id uuid,
  p_display_name text,
  p_city text,
  p_slug text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_tenant_location, freebyrd_identity_scope, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
DECLARE
  v_location uuid := gen_random_uuid();
  v_constraint text;
BEGIN
  IF char_length(btrim(p_display_name)) NOT BETWEEN 2 AND 80
     OR char_length(btrim(p_city)) NOT BETWEEN 2 AND 80
     OR p_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_STORE';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM freebyrd_identity_scope.account a
    WHERE a.tenant_id = p_tenant_id AND a.principal_id = p_principal_id AND a.account_kind = 'OPERATOR'
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_NOT_OPERATOR';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_tenant_location.store_profile WHERE slug = p_slug) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_SLUG_IN_USE';
  END IF;
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  PERFORM set_config('app.principal_id', p_principal_id::text, true);
  PERFORM set_config('app.correlation_id', gen_random_uuid()::text, true);
  PERFORM set_config('app.location_id', v_location::text, true);
  INSERT INTO freebyrd_tenant_location.location(tenant_id, location_id, lifecycle_status, schema_version)
  VALUES (p_tenant_id, v_location, 'ACTIVE', 1);
  INSERT INTO freebyrd_tenant_location.store_profile(tenant_id, location_id, display_name, city, slug)
  VALUES (p_tenant_id, v_location, btrim(p_display_name), btrim(p_city), p_slug);
  INSERT INTO freebyrd_identity_scope.principal_scope(
    principal_scope_id, tenant_id, principal_id, scope_kind, location_id, lifecycle_status
  ) VALUES (gen_random_uuid(), p_tenant_id, p_principal_id, 'LOCATION', v_location, 'ACTIVE');
  UPDATE freebyrd_identity_scope.account
     SET location_id = v_location
   WHERE tenant_id = p_tenant_id
     AND principal_id = p_principal_id
     AND location_id IS NULL;
  PERFORM freebyrd_evidence_audit.append_audit_event(
    gen_random_uuid(), p_tenant_id, v_location, p_principal_id, 'PERSON', 'LOCATION', v_location,
    'STORE_ONBOARDED', 'SUCCESS', gen_random_uuid(), NULL, 'onboard-store:' || v_location::text,
    encode(public.digest(convert_to(p_slug, 'UTF8'), 'sha256'), 'hex')
  );
  RETURN v_location;
EXCEPTION
  WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_ACCOUNT_SLUG_IN_USE';
END;
$$;

CREATE OR REPLACE FUNCTION freebyrd_identity_scope.list_stores_v1(
  p_tenant_id uuid,
  p_principal_id uuid
) RETURNS TABLE(location_id uuid, display_name text, city text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_identity_scope, freebyrd_tenant_location, pg_temp
AS $list_stores$
BEGIN
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  PERFORM set_config('app.principal_id', p_principal_id::text, true);
  PERFORM set_config('app.known_tenant', '1', true);
  PERFORM set_config('app.location_id', '', true);
  RETURN QUERY
    SELECT sp.location_id, sp.display_name, sp.city
      FROM freebyrd_identity_scope.principal_scope ps
      JOIN freebyrd_tenant_location.store_profile sp
        ON sp.tenant_id = ps.tenant_id AND sp.location_id = ps.location_id
      JOIN freebyrd_tenant_location.location l
        ON l.tenant_id = sp.tenant_id AND l.location_id = sp.location_id
     WHERE ps.tenant_id = p_tenant_id
       AND ps.principal_id = p_principal_id
       AND ps.scope_kind = 'LOCATION'
       AND ps.lifecycle_status = 'ACTIVE'
       AND l.lifecycle_status = 'ACTIVE'
     ORDER BY sp.display_name, sp.location_id;
END;
$list_stores$;

CREATE OR REPLACE FUNCTION freebyrd_identity_scope.remember_store_v1(
  p_tenant_id uuid,
  p_principal_id uuid,
  p_location_id uuid
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_identity_scope, pg_temp
AS $remember_store$
BEGIN
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  PERFORM set_config('app.principal_id', p_principal_id::text, true);
  PERFORM set_config('app.correlation_id', gen_random_uuid()::text, true);
  PERFORM set_config('app.location_id', p_location_id::text, true);
  IF NOT EXISTS (
    SELECT 1
      FROM freebyrd_identity_scope.principal_scope ps
     WHERE ps.tenant_id = p_tenant_id
       AND ps.principal_id = p_principal_id
       AND ps.scope_kind = 'LOCATION'
       AND ps.location_id = p_location_id
       AND ps.lifecycle_status = 'ACTIVE'
  ) THEN
    RETURN NULL;
  END IF;
  UPDATE freebyrd_identity_scope.account
     SET location_id = p_location_id
   WHERE tenant_id = p_tenant_id AND principal_id = p_principal_id;
  RETURN p_location_id;
END;
$remember_store$;

-- Sign-in has no tenant yet. The account read is the only place a missing
-- tenant is allowed, and only for this one statement.
CREATE OR REPLACE FUNCTION freebyrd_identity_scope.lookup_login_v1(p_email text)
RETURNS TABLE(
  tenant_id uuid,
  principal_id uuid,
  location_id uuid,
  password_verifier text,
  account_kind text,
  display_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_identity_scope, pg_temp
AS $lookup_login$
BEGIN
  PERFORM set_config('app.login_lookup', '1', true);
  RETURN QUERY
    SELECT a.tenant_id, a.principal_id, a.location_id,
           a.password_verifier, a.account_kind, a.display_name
      FROM freebyrd_identity_scope.account a
     WHERE lower(a.email) = lower(btrim(p_email));
  PERFORM set_config('app.login_lookup', '', true);
END;
$lookup_login$;

DO $account_policy$
DECLARE
  owner name;
BEGIN
  SELECT pg_get_userbyid(c.relowner) INTO owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'freebyrd_identity_scope' AND c.relname = 'account';
  IF owner IS DISTINCT FROM current_user THEN
    RETURN;
  END IF;
  EXECUTE 'DROP POLICY IF EXISTS account_scope ON freebyrd_identity_scope.account';
  EXECUTE $policy$
    CREATE POLICY account_scope ON freebyrd_identity_scope.account
    USING (
      CASE
        WHEN current_setting('app.login_lookup', true) = '1' THEN true
        ELSE tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
      END
    )
    WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  $policy$;
END
$account_policy$;

DO $store_policy$
DECLARE
  owner name;
BEGIN
  SELECT pg_get_userbyid(c.relowner) INTO owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'freebyrd_tenant_location' AND c.relname = 'store_profile';
  IF owner IS DISTINCT FROM current_user THEN
    RETURN;
  END IF;
  EXECUTE 'DROP POLICY IF EXISTS store_profile_known_tenant ON freebyrd_tenant_location.store_profile';
  EXECUTE $policy$
    CREATE POLICY store_profile_known_tenant ON freebyrd_tenant_location.store_profile
    FOR SELECT
    USING (
      current_setting('app.known_tenant', true) = '1'
      AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
    )
  $policy$;
END
$store_policy$;

DO $known_tenant_policy$
BEGIN
  IF NOT pg_has_role(current_user, 'fb_migration', 'SET') THEN
    RETURN;
  END IF;
  EXECUTE 'SET ROLE fb_migration';
  EXECUTE 'DROP POLICY IF EXISTS principal_scope_known_tenant ON freebyrd_identity_scope.principal_scope';
  EXECUTE 'CREATE POLICY principal_scope_known_tenant ON freebyrd_identity_scope.principal_scope FOR SELECT USING (current_setting(''app.known_tenant'', true) = ''1'' AND tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)';
  EXECUTE 'DROP POLICY IF EXISTS location_known_tenant ON freebyrd_tenant_location.location';
  EXECUTE 'CREATE POLICY location_known_tenant ON freebyrd_tenant_location.location FOR SELECT USING (current_setting(''app.known_tenant'', true) = ''1'' AND tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)';
  EXECUTE 'RESET ROLE';
EXCEPTION
  WHEN insufficient_privilege THEN
    BEGIN
      EXECUTE 'RESET ROLE';
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
END
$known_tenant_policy$;

REVOKE ALL ON FUNCTION freebyrd_identity_scope.lookup_login_v1(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_tenant_location.onboard_store_v1(uuid, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_identity_scope.list_stores_v1(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_identity_scope.remember_store_v1(uuid, uuid, uuid) FROM PUBLIC;

DO $grant_many_stores$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_api_runtime') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.lookup_login_v1(text) TO fb_api_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_tenant_location.onboard_store_v1(uuid, uuid, text, text, text) TO fb_api_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.list_stores_v1(uuid, uuid) TO fb_api_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.remember_store_v1(uuid, uuid, uuid) TO fb_api_runtime';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'byrdview') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.lookup_login_v1(text) TO byrdview';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_tenant_location.onboard_store_v1(uuid, uuid, text, text, text) TO byrdview';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.list_stores_v1(uuid, uuid) TO byrdview';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.remember_store_v1(uuid, uuid, uuid) TO byrdview';
  END IF;
END
$grant_many_stores$;
