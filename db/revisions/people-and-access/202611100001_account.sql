-- Additive account path for Businesses and stores and People and their access scope.
-- Sealed migrations in db/migrations are not edited.
-- Apply only after 202609300001 through 202609300004.

CREATE TABLE IF NOT EXISTS freebyrd_tenant_location.business_profile (
  tenant_id uuid PRIMARY KEY REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON DELETE RESTRICT,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80)
);

CREATE TABLE IF NOT EXISTS freebyrd_tenant_location.store_profile (
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  city text NOT NULL CHECK (char_length(city) BETWEEN 2 AND 80),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  PRIMARY KEY (tenant_id, location_id),
  UNIQUE (slug),
  FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS freebyrd_identity_scope.account (
  account_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  email text NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  password_verifier text NOT NULL CHECK (password_verifier ~ '^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$'),
  account_kind text NOT NULL CHECK (account_kind IN ('OPERATOR', 'STAFF')),
  location_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id, principal_id),
  FOREIGN KEY (tenant_id, principal_id)
    REFERENCES freebyrd_identity_scope.principal(tenant_id, principal_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS account_email
  ON freebyrd_identity_scope.account (lower(email));

ALTER TABLE freebyrd_identity_scope.account
  ADD COLUMN IF NOT EXISTS location_id uuid;

ALTER TABLE freebyrd_tenant_location.business_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_tenant_location.store_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_identity_scope.account ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS business_profile_scope ON freebyrd_tenant_location.business_profile;
CREATE POLICY business_profile_scope ON freebyrd_tenant_location.business_profile
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
DROP POLICY IF EXISTS store_profile_scope ON freebyrd_tenant_location.store_profile;
CREATE POLICY store_profile_scope ON freebyrd_tenant_location.store_profile
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id = freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id = freebyrd_control.optional_location_id());
DROP POLICY IF EXISTS account_scope ON freebyrd_identity_scope.account;
CREATE POLICY account_scope ON freebyrd_identity_scope.account
  USING (
    CASE
      WHEN current_setting('app.login_lookup', true) = '1' THEN true
      ELSE tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    END
  )
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));

REVOKE ALL ON freebyrd_tenant_location.business_profile FROM PUBLIC;
REVOKE ALL ON freebyrd_tenant_location.store_profile FROM PUBLIC;
REVOKE ALL ON freebyrd_identity_scope.account FROM PUBLIC;

CREATE OR REPLACE FUNCTION freebyrd_identity_scope.register_operator_v1(
  p_email text,
  p_display_name text,
  p_business_name text,
  p_password_verifier text
) RETURNS TABLE(tenant_id uuid, principal_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_identity_scope, freebyrd_tenant_location, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_principal uuid := gen_random_uuid();
  v_email text := lower(btrim(p_email));
  v_constraint text;
BEGIN
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 254 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_EMAIL';
  END IF;
  IF char_length(btrim(p_display_name)) NOT BETWEEN 2 AND 80
     OR char_length(btrim(p_business_name)) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_NAME';
  END IF;
  IF p_password_verifier !~ '^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_VERIFIER';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_identity_scope.account a WHERE lower(a.email) = v_email) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_EMAIL_IN_USE';
  END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true);
  PERFORM set_config('app.principal_id', v_principal::text, true);
  PERFORM set_config('app.correlation_id', gen_random_uuid()::text, true);
  PERFORM set_config('app.location_id', '', true);
  INSERT INTO freebyrd_tenant_location.tenant(tenant_id, lifecycle_status, schema_version)
  VALUES (v_tenant, 'ACTIVE', 1);
  INSERT INTO freebyrd_tenant_location.business_profile(tenant_id, display_name)
  VALUES (v_tenant, btrim(p_business_name));
  INSERT INTO freebyrd_identity_scope.principal(tenant_id, principal_id, lifecycle_status, schema_version)
  VALUES (v_tenant, v_principal, 'ACTIVE', 1);
  INSERT INTO freebyrd_identity_scope.principal_scope(
    principal_scope_id, tenant_id, principal_id, scope_kind, location_id, lifecycle_status
  ) VALUES (gen_random_uuid(), v_tenant, v_principal, 'TENANT', NULL, 'ACTIVE');
  INSERT INTO freebyrd_identity_scope.account(
    account_id, tenant_id, principal_id, email, display_name, password_verifier, account_kind
  ) VALUES (
    gen_random_uuid(), v_tenant, v_principal, v_email, btrim(p_display_name), p_password_verifier, 'OPERATOR'
  );
  PERFORM freebyrd_evidence_audit.append_audit_event(
    gen_random_uuid(), v_tenant, NULL, v_principal, 'PERSON', 'PRINCIPAL', v_principal,
    'PERSON_REGISTERED', 'SUCCESS', gen_random_uuid(), NULL, 'register-operator:' || v_principal::text,
    encode(public.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex')
  );
  RETURN QUERY SELECT v_tenant, v_principal;
EXCEPTION
  WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_ACCOUNT_EMAIL_IN_USE';
END;
$$;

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
  IF EXISTS (
    SELECT 1 FROM freebyrd_tenant_location.store_profile
    WHERE tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_STORE_EXISTS';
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
   WHERE tenant_id = p_tenant_id AND principal_id = p_principal_id;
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

CREATE OR REPLACE FUNCTION freebyrd_identity_scope.register_staff_v1(
  p_tenant_id uuid,
  p_operator_id uuid,
  p_location_id uuid,
  p_email text,
  p_display_name text,
  p_password_verifier text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_identity_scope, freebyrd_tenant_location, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
DECLARE
  v_principal uuid := gen_random_uuid();
  v_email text := lower(btrim(p_email));
  v_constraint text;
BEGIN
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 254 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_EMAIL';
  END IF;
  IF char_length(btrim(p_display_name)) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_NAME';
  END IF;
  IF p_password_verifier !~ '^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_VERIFIER';
  END IF;
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  PERFORM set_config('app.principal_id', p_operator_id::text, true);
  PERFORM set_config('app.correlation_id', gen_random_uuid()::text, true);
  PERFORM set_config('app.location_id', p_location_id::text, true);
  IF NOT EXISTS (
    SELECT 1 FROM freebyrd_identity_scope.account a
    WHERE a.tenant_id = p_tenant_id AND a.principal_id = p_operator_id AND a.account_kind = 'OPERATOR'
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_NOT_OPERATOR';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM freebyrd_tenant_location.location
    WHERE tenant_id = p_tenant_id AND location_id = p_location_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_UNKNOWN_STORE';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_identity_scope.account a WHERE lower(a.email) = v_email) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_ACCOUNT_EMAIL_IN_USE';
  END IF;
  INSERT INTO freebyrd_identity_scope.principal(tenant_id, principal_id, lifecycle_status, schema_version)
  VALUES (p_tenant_id, v_principal, 'ACTIVE', 1);
  INSERT INTO freebyrd_identity_scope.principal_scope(
    principal_scope_id, tenant_id, principal_id, scope_kind, location_id, lifecycle_status
  ) VALUES (gen_random_uuid(), p_tenant_id, v_principal, 'LOCATION', p_location_id, 'ACTIVE');
  INSERT INTO freebyrd_identity_scope.account(
    account_id, tenant_id, principal_id, email, display_name, password_verifier, account_kind, location_id
  ) VALUES (
    gen_random_uuid(), p_tenant_id, v_principal, v_email, btrim(p_display_name), p_password_verifier, 'STAFF', p_location_id
  );
  PERFORM freebyrd_evidence_audit.append_audit_event(
    gen_random_uuid(), p_tenant_id, p_location_id, p_operator_id, 'PERSON', 'PRINCIPAL', v_principal,
    'STAFF_REGISTERED', 'SUCCESS', gen_random_uuid(), NULL, 'register-staff:' || v_principal::text,
    encode(public.digest(convert_to(v_email, 'UTF8'), 'sha256'), 'hex')
  );
  RETURN v_principal;
EXCEPTION
  WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_ACCOUNT_EMAIL_IN_USE';
END;
$$;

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

REVOKE ALL ON FUNCTION freebyrd_identity_scope.register_operator_v1(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_tenant_location.onboard_store_v1(uuid, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_identity_scope.register_staff_v1(uuid, uuid, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_identity_scope.lookup_login_v1(text) FROM PUBLIC;

DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_api_runtime') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA freebyrd_identity_scope, freebyrd_tenant_location TO fb_api_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.register_operator_v1(text, text, text, text) TO fb_api_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_tenant_location.onboard_store_v1(uuid, uuid, text, text, text) TO fb_api_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.register_staff_v1(uuid, uuid, uuid, text, text, text) TO fb_api_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.lookup_login_v1(text) TO fb_api_runtime';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'byrdview') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA freebyrd_identity_scope, freebyrd_tenant_location TO byrdview';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.register_operator_v1(text, text, text, text) TO byrdview';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_tenant_location.onboard_store_v1(uuid, uuid, text, text, text) TO byrdview';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.register_staff_v1(uuid, uuid, uuid, text, text, text) TO byrdview';
    EXECUTE 'GRANT EXECUTE ON FUNCTION freebyrd_identity_scope.lookup_login_v1(text) TO byrdview';
  END IF;
END
$grant$;
