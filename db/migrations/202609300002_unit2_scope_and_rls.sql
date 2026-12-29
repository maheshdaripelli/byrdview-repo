-- up migration
SET ROLE fb_migration;
CREATE OR REPLACE FUNCTION freebyrd_control.require_uuid_setting(p_name text)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, freebyrd_control, pg_temp
AS $$
DECLARE raw_value text;
BEGIN
  raw_value := current_setting(p_name, true);
  IF raw_value IS NULL OR btrim(raw_value) = '' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_SCOPE_MISSING_' || upper(replace(p_name, 'app.', ''));
  END IF;
  BEGIN
    RETURN raw_value::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_SCOPE_MALFORMED_' || upper(replace(p_name, 'app.', ''));
  END;
END;
$$;

CREATE OR REPLACE FUNCTION freebyrd_control.optional_location_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, freebyrd_control, pg_temp
AS $$
DECLARE raw_value text;
BEGIN
  raw_value := current_setting('app.location_id', true);
  IF raw_value IS NULL OR btrim(raw_value) = '' THEN RETURN NULL; END IF;
  BEGIN
    RETURN raw_value::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_SCOPE_MALFORMED_LOCATION_ID';
  END;
END;
$$;

CREATE OR REPLACE FUNCTION freebyrd_control.assert_scope_context(p_scope_kind text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, freebyrd_control, pg_temp
AS $$
DECLARE v_tenant uuid;
DECLARE v_principal uuid;
DECLARE v_location uuid;
BEGIN
  IF p_scope_kind NOT IN ('TENANT', 'LOCATION') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_SCOPE_INVALID_KIND';
  END IF;
  v_tenant := freebyrd_control.require_uuid_setting('app.tenant_id');
  v_principal := freebyrd_control.require_uuid_setting('app.principal_id');
  PERFORM freebyrd_control.require_uuid_setting('app.correlation_id');
  v_location := freebyrd_control.optional_location_id();
  IF p_scope_kind = 'TENANT' AND v_location IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_SCOPE_LOCATION_PRESENT_FOR_TENANT';
  END IF;
  IF p_scope_kind = 'LOCATION' AND v_location IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'FB_SCOPE_LOCATION_REQUIRED';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION freebyrd_control.visible_location_for_context(p_tenant_id uuid, p_location_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, freebyrd_control, freebyrd_tenant_location, pg_temp
AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM freebyrd_tenant_location.location WHERE tenant_id=p_tenant_id AND location_id=p_location_id);
END;
$$;
CREATE OR REPLACE FUNCTION freebyrd_control.assert_visible_location(p_tenant_id uuid, p_location_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, freebyrd_control, freebyrd_tenant_location, pg_temp
AS $$
BEGIN
  IF NOT freebyrd_control.visible_location_for_context(p_tenant_id, p_location_id) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_SCOPE_WRONG_LOCATION';
  END IF;
END;
$$;
CREATE OR REPLACE FUNCTION freebyrd_control.assert_visible_principal(p_tenant_id uuid, p_principal_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, freebyrd_control, freebyrd_identity_scope, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM freebyrd_identity_scope.principal WHERE tenant_id=p_tenant_id AND principal_id=p_principal_id) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_SCOPE_WRONG_PRINCIPAL';
  END IF;
END;
$$;

CREATE TABLE freebyrd_tenant_location.tenant (
  tenant_id uuid PRIMARY KEY,
  lifecycle_status text NOT NULL CHECK (lifecycle_status IN ('ACTIVE', 'INACTIVE')),
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE freebyrd_tenant_location.location (
  tenant_id uuid NOT NULL REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON DELETE RESTRICT,
  location_id uuid NOT NULL,
  lifecycle_status text NOT NULL CHECK (lifecycle_status IN ('ACTIVE', 'INACTIVE')),
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, location_id),
  UNIQUE (tenant_id, location_id)
);
CREATE TABLE freebyrd_identity_scope.principal (
  tenant_id uuid NOT NULL REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON DELETE RESTRICT,
  principal_id uuid NOT NULL,
  lifecycle_status text NOT NULL CHECK (lifecycle_status IN ('ACTIVE', 'INACTIVE')),
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, principal_id)
);
CREATE TABLE freebyrd_identity_scope.principal_scope (
  principal_scope_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT', 'LOCATION')),
  location_id uuid NULL,
  lifecycle_status text NOT NULL CHECK (lifecycle_status IN ('ACTIVE', 'INACTIVE')),
  effective_from timestamptz NOT NULL DEFAULT clock_timestamp(),
  effective_until timestamptz NULL,
  schema_version integer NOT NULL DEFAULT 1,
  CONSTRAINT principal_scope_shape CHECK (
    (scope_kind = 'TENANT' AND location_id IS NULL) OR
    (scope_kind = 'LOCATION' AND location_id IS NOT NULL)
  ),
  CONSTRAINT principal_scope_principal_fk FOREIGN KEY (tenant_id, principal_id)
    REFERENCES freebyrd_identity_scope.principal(tenant_id, principal_id) ON DELETE RESTRICT,
  CONSTRAINT principal_scope_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON DELETE RESTRICT,
  CONSTRAINT principal_scope_unique UNIQUE NULLS NOT DISTINCT (tenant_id, principal_id, scope_kind, location_id)
);

ALTER TABLE freebyrd_tenant_location.tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_tenant_location.tenant FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_tenant_location.location ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_tenant_location.location FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_identity_scope.principal ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_identity_scope.principal FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_identity_scope.principal_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_identity_scope.principal_scope FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_scope_policy ON freebyrd_tenant_location.tenant
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY location_scope_policy ON freebyrd_tenant_location.location
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id = freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id = freebyrd_control.optional_location_id());
CREATE POLICY principal_scope_policy ON freebyrd_identity_scope.principal
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY principal_membership_scope_policy ON freebyrd_identity_scope.principal_scope
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND (location_id IS NULL OR location_id = freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND (location_id IS NULL OR (location_id = freebyrd_control.optional_location_id()
      AND freebyrd_control.visible_location_for_context(tenant_id, location_id))));

REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_tenant_location FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_identity_scope FROM PUBLIC;
GRANT SELECT, INSERT ON freebyrd_tenant_location.tenant,
  freebyrd_tenant_location.location, freebyrd_identity_scope.principal,
  freebyrd_identity_scope.principal_scope TO fb_api_runtime;
GRANT SELECT ON freebyrd_tenant_location.tenant,
  freebyrd_tenant_location.location, freebyrd_identity_scope.principal,
  freebyrd_identity_scope.principal_scope TO fb_worker_runtime, fb_verification;
REVOKE ALL ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(),
  freebyrd_control.assert_scope_context(text), freebyrd_control.visible_location_for_context(uuid,uuid),
  freebyrd_control.assert_visible_location(uuid,uuid), freebyrd_control.assert_visible_principal(uuid,uuid) FROM PUBLIC;
COMMENT ON TABLE freebyrd_tenant_location.tenant IS 'Unit 2 canonical tenant root; PostgreSQL scope authority only.';
COMMENT ON TABLE freebyrd_tenant_location.location IS 'Unit 2 exact tenant-location relation, protected by tenant-qualified key and RLS.';
COMMENT ON TABLE freebyrd_identity_scope.principal IS 'Unit 2 provider-neutral canonical principal shape; no identity-provider claim authority.';
COMMENT ON TABLE freebyrd_identity_scope.principal_scope IS 'Unit 2 tenant/location membership shape; no role, permission or action grant.';
INSERT INTO freebyrd_control.unit2_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202609300002','tenant-location + identity-scope','Canonical scope identifiers, transaction-local context helpers and FORCE RLS.',1,
  'Add tenant/location/principal/scope tables and RLS controls.','Short DDL/catalog locks only in disposable empty synthetic database.',
  'Additive Unit 2 foundation; no provider claim-to-authority mapping.','Destroy synthetic database and reapply forward migrations; no production rollback asserted.',
  'db/verification/unit2-verification.sql#scope','Backend Architecture & Coder-Package Lead'
);
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(),
  freebyrd_control.assert_scope_context(text), freebyrd_control.visible_location_for_context(uuid,uuid),
  freebyrd_control.assert_visible_location(uuid,uuid), freebyrd_control.assert_visible_principal(uuid,uuid)
  TO fb_api_runtime, fb_worker_runtime, fb_provider_action_runtime, fb_verification;
RESET ROLE;
