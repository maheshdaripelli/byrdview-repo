-- up migration
-- unit3_control: module_owner=configuration-authority + canonical-lifecycle; schema_version=1; purpose=immutable assignment/configuration tables and non-data lifecycle/assignment ports.
-- unit3_control: forward_plan=create tenant-scoped FORCE-RLS foundations before platform/control mutators exist.
-- unit3_control: lock_availability=short additive DDL locks in disposable synthetic database only.
-- unit3_control: compatibility=append-only Unit 3 foundations; no provider/case/reservation/outbox/action effect.
-- unit3_control: local_recovery=discard synthetic database and reapply controlled Unit 2 + Unit 3 S2 sequence.
-- unit3_control: validation=db/verification/unit3-verification.sql#configuration-authority; recovery_owner=Backend Architecture & Coder-Package Lead.

SET ROLE fb_configuration_authority_definer;
CREATE TABLE freebyrd_configuration_authority.authority_assignment (
  authority_assignment_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  authority_code text NOT NULL CHECK (authority_code IN ('OWNER_EFFECTIVE_STATE','CONFIGURATION_DRAFTER','PLATFORM_RESTRICTION_OWNER')),
  assignment_origin text NOT NULL CHECK (assignment_origin IN ('EXTERNAL_BOOTSTRAP','OWNER_DRAFTER_ASSIGNMENT')),
  source_reference_hash text NOT NULL CHECK (source_reference_hash ~ '^[0-9a-f]{64}$'),
  evidence_reference_hash text NOT NULL CHECK (evidence_reference_hash ~ '^[0-9a-f]{64}$'),
  bootstrap_audit_reference_kind text NULL CHECK (bootstrap_audit_reference_kind IN ('EXTERNAL_AUTHORITATIVE_ONBOARDING_AUDIT','SYNTHETIC_TEST_FIXTURE')),
  bootstrap_audit_reference_hash text NULL CHECK (bootstrap_audit_reference_hash ~ '^[0-9a-f]{64}$'),
  is_synthetic boolean NOT NULL DEFAULT false,
  effective_from timestamptz NOT NULL,
  effective_until timestamptz NULL,
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT authority_assignment_principal_fk FOREIGN KEY (tenant_id,principal_id) REFERENCES freebyrd_identity_scope.principal(tenant_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT authority_assignment_effective_range CHECK (effective_until IS NULL OR effective_until > effective_from),
  CONSTRAINT authority_assignment_tenant_assignment_unique UNIQUE (tenant_id,authority_assignment_id),
  CONSTRAINT authority_assignment_tenant_assignment_principal_unique UNIQUE (tenant_id,authority_assignment_id,principal_id),
  CONSTRAINT authority_assignment_platform_tenant_ck CHECK (authority_code <> 'PLATFORM_RESTRICTION_OWNER' OR tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid),
  CONSTRAINT authority_assignment_non_platform_tenant_ck CHECK (tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid OR authority_code <> 'PLATFORM_RESTRICTION_OWNER'),
  CONSTRAINT authority_assignment_origin_ck CHECK ((authority_code IN ('OWNER_EFFECTIVE_STATE','PLATFORM_RESTRICTION_OWNER') AND assignment_origin='EXTERNAL_BOOTSTRAP') OR (authority_code='CONFIGURATION_DRAFTER' AND assignment_origin='OWNER_DRAFTER_ASSIGNMENT')),
  CONSTRAINT authority_assignment_bootstrap_audit_ck CHECK (
    (assignment_origin='OWNER_DRAFTER_ASSIGNMENT' AND bootstrap_audit_reference_kind IS NULL AND bootstrap_audit_reference_hash IS NULL AND is_synthetic=false)
    OR (assignment_origin='EXTERNAL_BOOTSTRAP' AND is_synthetic=false AND bootstrap_audit_reference_kind='EXTERNAL_AUTHORITATIVE_ONBOARDING_AUDIT' AND bootstrap_audit_reference_hash IS NOT NULL)
    OR (assignment_origin='EXTERNAL_BOOTSTRAP' AND is_synthetic=true AND bootstrap_audit_reference_kind='SYNTHETIC_TEST_FIXTURE' AND bootstrap_audit_reference_hash IS NOT NULL)
  ),
  CONSTRAINT authority_assignment_unique UNIQUE NULLS NOT DISTINCT (tenant_id,principal_id,authority_code,effective_from)
);
CREATE INDEX authority_assignment_active_lookup_idx ON freebyrd_configuration_authority.authority_assignment(tenant_id,principal_id,authority_code,effective_from,effective_until);
COMMENT ON TABLE freebyrd_configuration_authority.authority_assignment IS 'Unit 3 configuration-authority immutable tenant-only assignment facts; no Unit 3 initial owner or platform-owner bootstrap command.';

CREATE TABLE freebyrd_configuration_authority.authority_assignment_event (
  authority_assignment_event_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  authority_assignment_id uuid NOT NULL,
  event_sequence bigint NOT NULL CHECK (event_sequence > 0),
  event_type text NOT NULL CHECK (event_type IN ('BOOTSTRAPPED','DRAFTER_ASSIGNED','DRAFTER_REVOKED')),
  actor_principal_id uuid NULL,
  actor_assignment_id uuid NULL,
  reason_code text NOT NULL,
  evidence_reference_hash text NOT NULL CHECK (evidence_reference_hash ~ '^[0-9a-f]{64}$'),
  event_payload_hash text NOT NULL CHECK (event_payload_hash ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  schema_version integer NOT NULL DEFAULT 1,
  CONSTRAINT authority_assignment_event_assignment_fk FOREIGN KEY (tenant_id,authority_assignment_id) REFERENCES freebyrd_configuration_authority.authority_assignment(tenant_id,authority_assignment_id) ON DELETE RESTRICT,
  CONSTRAINT authority_assignment_event_actor_assignment_principal_fk FOREIGN KEY (tenant_id,actor_assignment_id,actor_principal_id) REFERENCES freebyrd_configuration_authority.authority_assignment(tenant_id,authority_assignment_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT authority_assignment_event_actor_pair_ck CHECK ((actor_principal_id IS NULL) = (actor_assignment_id IS NULL)),
  CONSTRAINT authority_assignment_event_sequence_unique UNIQUE (tenant_id,authority_assignment_id,event_sequence)
);
CREATE INDEX authority_assignment_event_current_idx ON freebyrd_configuration_authority.authority_assignment_event(tenant_id,authority_assignment_id,event_sequence DESC);
COMMENT ON TABLE freebyrd_configuration_authority.authority_assignment_event IS 'Unit 3 append-only assignment event evidence; synthetic BOOTSTRAPPED fixtures only until a separately approved external status/revocation feed exists.';

CREATE TABLE freebyrd_configuration_authority.configuration_revision (
  configuration_revision_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid NOT NULL,
  configuration_kind text NOT NULL CHECK (configuration_kind='F2_EVALUATION_PROFILE'),
  action_category text NOT NULL CHECK (action_category='ALL_F2_CONTROLLED_ACTIONS'),
  revision_number bigint NOT NULL CHECK (revision_number > 0),
  parent_configuration_revision_id uuid NULL,
  created_by_principal_id uuid NOT NULL,
  created_by_assignment_id uuid NOT NULL,
  governing_ceiling_reference_hash text NOT NULL CHECK (governing_ceiling_reference_hash ~ '^[0-9a-f]{64}$'),
  platform_control_epoch_at_draft bigint NOT NULL CHECK (platform_control_epoch_at_draft >= 0),
  platform_control_state_at_draft text NOT NULL CHECK (platform_control_state_at_draft IN ('KNOWN_UNRESTRICTED','ACTIVE','RELEASED','UNKNOWN')),
  platform_control_reference_hash_at_draft text NOT NULL CHECK (platform_control_reference_hash_at_draft ~ '^[0-9a-f]{64}$'),
  canonical_payload_hash text NOT NULL CHECK (canonical_payload_hash ~ '^[0-9a-f]{64}$'),
  effective_from timestamptz NULL,
  effective_until timestamptz NULL,
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT unit3_scope_shape CHECK ((scope_kind='TENANT' AND location_id IS NULL) OR (scope_kind='LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT unit3_scope_location_key_ck CHECK (scope_location_key=COALESCE(location_id,'00000000-0000-0000-0000-000000000000'::uuid)),
  CONSTRAINT unit3_location_not_sentinel_ck CHECK (location_id IS NULL OR location_id <> '00000000-0000-0000-0000-000000000000'::uuid),
  CONSTRAINT configuration_revision_tenant_fk FOREIGN KEY (tenant_id) REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON DELETE RESTRICT,
  CONSTRAINT configuration_revision_location_fk FOREIGN KEY (tenant_id,location_id) REFERENCES freebyrd_tenant_location.location(tenant_id,location_id) ON DELETE RESTRICT,
  CONSTRAINT configuration_revision_creator_fk FOREIGN KEY (tenant_id,created_by_principal_id) REFERENCES freebyrd_identity_scope.principal(tenant_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT configuration_revision_creator_assignment_principal_fk FOREIGN KEY (tenant_id,created_by_assignment_id,created_by_principal_id) REFERENCES freebyrd_configuration_authority.authority_assignment(tenant_id,authority_assignment_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT configuration_revision_tenant_revision_unique UNIQUE (tenant_id,configuration_revision_id),
  CONSTRAINT configuration_revision_scope_revision_unique UNIQUE (tenant_id,scope_kind,scope_location_key,configuration_revision_id),
  CONSTRAINT configuration_revision_parent_scope_fk FOREIGN KEY (tenant_id,scope_kind,scope_location_key,parent_configuration_revision_id) REFERENCES freebyrd_configuration_authority.configuration_revision(tenant_id,scope_kind,scope_location_key,configuration_revision_id) ON DELETE RESTRICT,
  CONSTRAINT configuration_revision_unique UNIQUE (tenant_id,scope_kind,scope_location_key,configuration_kind,action_category,revision_number),
  CONSTRAINT configuration_revision_effective_range CHECK (effective_until IS NULL OR effective_from IS NULL OR effective_until > effective_from)
);
CREATE INDEX configuration_revision_scope_lookup_idx ON freebyrd_configuration_authority.configuration_revision(tenant_id,scope_kind,scope_location_key,configuration_kind,action_category,revision_number DESC);
COMMENT ON TABLE freebyrd_configuration_authority.configuration_revision IS 'Unit 3 immutable no-effect configuration revision; state transitions must use fixed F-13 functions added only in S3.';

CREATE TABLE freebyrd_configuration_authority.configuration_state_event (
  configuration_state_event_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_location_key uuid NOT NULL,
  configuration_revision_id uuid NOT NULL,
  event_sequence bigint NOT NULL CHECK (event_sequence > 0),
  from_state text NULL,
  to_state text NOT NULL,
  transition_code text NOT NULL,
  actor_principal_id uuid NULL,
  actor_assignment_id uuid NULL,
  reason_code text NOT NULL,
  evidence_reference_hash text NOT NULL CHECK (evidence_reference_hash ~ '^[0-9a-f]{64}$'),
  secondary_confirmation_hash text NULL CHECK (secondary_confirmation_hash ~ '^[0-9a-f]{64}$'),
  platform_control_epoch_at_active bigint NULL CHECK (platform_control_epoch_at_active >= 0),
  platform_control_state_at_active text NULL CHECK (platform_control_state_at_active IN ('KNOWN_UNRESTRICTED','RELEASED')),
  platform_control_reference_hash_at_active text NULL CHECK (platform_control_reference_hash_at_active ~ '^[0-9a-f]{64}$'),
  state_payload_hash text NOT NULL CHECK (state_payload_hash ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  schema_version integer NOT NULL DEFAULT 1,
  CONSTRAINT configuration_state_event_state_ck CHECK (to_state IN ('DRAFT','PENDING_OWNER_APPROVAL','PENDING_CERTIFICATION','ACTIVE','DEGRADED','SUSPENDED','EXPIRED','REVOKED','SUPERSEDED')),
  CONSTRAINT configuration_state_event_active_platform_checkpoint_ck CHECK ((to_state='ACTIVE' AND platform_control_epoch_at_active IS NOT NULL AND platform_control_state_at_active IS NOT NULL AND platform_control_reference_hash_at_active IS NOT NULL) OR (to_state <> 'ACTIVE' AND platform_control_epoch_at_active IS NULL AND platform_control_state_at_active IS NULL AND platform_control_reference_hash_at_active IS NULL)),
  CONSTRAINT configuration_state_event_revision_scope_fk FOREIGN KEY (tenant_id,scope_kind,scope_location_key,configuration_revision_id) REFERENCES freebyrd_configuration_authority.configuration_revision(tenant_id,scope_kind,scope_location_key,configuration_revision_id) ON DELETE RESTRICT,
  CONSTRAINT configuration_state_event_actor_assignment_principal_fk FOREIGN KEY (tenant_id,actor_assignment_id,actor_principal_id) REFERENCES freebyrd_configuration_authority.authority_assignment(tenant_id,authority_assignment_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT configuration_state_event_actor_pair_ck CHECK ((actor_principal_id IS NULL) = (actor_assignment_id IS NULL)),
  CONSTRAINT configuration_state_event_sequence_unique UNIQUE (tenant_id,configuration_revision_id,event_sequence),
  CONSTRAINT configuration_state_event_tenant_revision_event_unique UNIQUE (tenant_id,configuration_revision_id,configuration_state_event_id),
  CONSTRAINT configuration_state_event_scope_revision_event_unique UNIQUE (tenant_id,scope_kind,scope_location_key,configuration_revision_id,configuration_state_event_id)
);
CREATE INDEX configuration_state_event_current_idx ON freebyrd_configuration_authority.configuration_state_event(tenant_id,scope_kind,scope_location_key,configuration_revision_id,event_sequence DESC);
COMMENT ON TABLE freebyrd_configuration_authority.configuration_state_event IS 'Unit 3 immutable F-13 state evidence; direct DML is denied and transition function arrives only in S3.';

ALTER TABLE freebyrd_configuration_authority.authority_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_configuration_authority.authority_assignment FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_configuration_authority.authority_assignment_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_configuration_authority.authority_assignment_event FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_configuration_authority.configuration_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_configuration_authority.configuration_revision FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_configuration_authority.configuration_state_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_configuration_authority.configuration_state_event FORCE ROW LEVEL SECURITY;

CREATE POLICY configuration_authority_owner_all ON freebyrd_configuration_authority.authority_assignment
  TO fb_configuration_authority_definer USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id')) WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY configuration_authority_assignment_event_owner_all ON freebyrd_configuration_authority.authority_assignment_event
  TO fb_configuration_authority_definer USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id')) WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY configuration_revision_owner_all ON freebyrd_configuration_authority.configuration_revision
  TO fb_configuration_authority_definer USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id())) WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id()));
CREATE POLICY configuration_state_event_owner_all ON freebyrd_configuration_authority.configuration_state_event
  TO fb_configuration_authority_definer USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id())) WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id()));

REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_configuration_authority FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_configuration_authority FROM fb_api_runtime,fb_worker_runtime,fb_provider_action_runtime,fb_verification,fb_platform_control_runtime,fb_pre_scope_diagnostic_runtime,fb_pre_scope_retention_runtime;

RESET ROLE;
SET ROLE fb_canonical_lifecycle_definer;
CREATE OR REPLACE FUNCTION freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_tenant_id uuid,p_location_id uuid,p_principal_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_canonical_lifecycle,freebyrd_control,freebyrd_tenant_location,freebyrd_identity_scope,pg_temp
AS $$
BEGIN
  IF freebyrd_control.require_uuid_setting('app.tenant_id') <> p_tenant_id THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CANONICAL_SCOPE_CROSS_TENANT'; END IF;
  IF freebyrd_control.require_uuid_setting('app.principal_id') <> p_principal_id THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CANONICAL_SCOPE_PRINCIPAL_MISMATCH'; END IF;
  IF p_location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CANONICAL_SCOPE_LOCATION_MISMATCH'; END IF;
  IF NOT EXISTS (SELECT 1 FROM freebyrd_tenant_location.tenant WHERE tenant_id=p_tenant_id AND lifecycle_status='ACTIVE') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CANONICAL_SCOPE_TENANT_INACTIVE_OR_UNKNOWN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM freebyrd_identity_scope.principal WHERE tenant_id=p_tenant_id AND principal_id=p_principal_id AND lifecycle_status='ACTIVE') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CANONICAL_SCOPE_PRINCIPAL_INACTIVE_OR_UNKNOWN'; END IF;
  IF p_location_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM freebyrd_tenant_location.location WHERE tenant_id=p_tenant_id AND location_id=p_location_id AND lifecycle_status='ACTIVE') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CANONICAL_SCOPE_LOCATION_INACTIVE_OR_UNKNOWN'; END IF;
END $$;
CREATE OR REPLACE FUNCTION freebyrd_canonical_lifecycle.assert_active_platform_root_v1()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_canonical_lifecycle,freebyrd_tenant_location,pg_temp
SET app.tenant_id TO '3d8ac166-396d-461b-96f2-91624368f0e6'
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM freebyrd_tenant_location.tenant WHERE tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid AND lifecycle_status='ACTIVE') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_ROOT_UNKNOWN'; END IF;
END $$;
REVOKE ALL ON FUNCTION freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_canonical_lifecycle.assert_active_platform_root_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid) TO fb_configuration_authority_definer,fb_platform_control_definer,fb_policy_action_definer;
GRANT EXECUTE ON FUNCTION freebyrd_canonical_lifecycle.assert_active_platform_root_v1() TO fb_platform_control_definer;
COMMENT ON FUNCTION freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid) IS 'Unit 3 non-data-returning canonical lifecycle validation port; no application authority or direct read route.';
COMMENT ON FUNCTION freebyrd_canonical_lifecycle.assert_active_platform_root_v1() IS 'Unit 3 fixed platform-root lifecycle port with function-local platform RLS setting restored by PostgreSQL on exit.';
RESET ROLE;

SET ROLE fb_configuration_authority_definer;
CREATE OR REPLACE FUNCTION freebyrd_configuration_authority.assert_active_assignment_v1(p_tenant_id uuid,p_assignment_id uuid,p_principal_id uuid,p_authority_code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_configuration_authority,freebyrd_control,pg_temp
AS $$
DECLARE v_assignment record; v_event record;
BEGIN
  IF freebyrd_control.require_uuid_setting('app.tenant_id') <> p_tenant_id OR freebyrd_control.require_uuid_setting('app.principal_id') <> p_principal_id THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_ASSIGNMENT_SCOPE_OR_PRINCIPAL_MISMATCH'; END IF;
  SELECT * INTO v_assignment FROM freebyrd_configuration_authority.authority_assignment WHERE tenant_id=p_tenant_id AND authority_assignment_id=p_assignment_id AND principal_id=p_principal_id AND authority_code=p_authority_code;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_ASSIGNMENT_UNKNOWN'; END IF;
  IF v_assignment.effective_from > clock_timestamp() OR (v_assignment.effective_until IS NOT NULL AND v_assignment.effective_until <= clock_timestamp()) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_ASSIGNMENT_EXPIRED_OR_NOT_EFFECTIVE'; END IF;
  IF NOT v_assignment.is_synthetic THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_ASSIGNMENT_UNKNOWN_EXTERNAL_STATUS'; END IF;
  SELECT * INTO v_event FROM freebyrd_configuration_authority.authority_assignment_event WHERE tenant_id=p_tenant_id AND authority_assignment_id=p_assignment_id ORDER BY event_sequence DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_ASSIGNMENT_EVENT_MISSING'; END IF;
  IF p_authority_code='CONFIGURATION_DRAFTER' AND v_event.event_type <> 'DRAFTER_ASSIGNED' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_ASSIGNMENT_REVOKED'; END IF;
  IF p_authority_code IN ('OWNER_EFFECTIVE_STATE','PLATFORM_RESTRICTION_OWNER') AND v_event.event_type <> 'BOOTSTRAPPED' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_ASSIGNMENT_UNKNOWN_EXTERNAL_STATUS'; END IF;
END $$;
REVOKE ALL ON FUNCTION freebyrd_configuration_authority.assert_active_assignment_v1(uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_configuration_authority.assert_active_assignment_v1(uuid,uuid,uuid,text) TO fb_platform_control_definer,fb_policy_action_definer;
COMMENT ON FUNCTION freebyrd_configuration_authority.assert_active_assignment_v1(uuid,uuid,uuid,text) IS 'Unit 3 tableless fail-closed assignment-status port; non-synthetic owner/platform authority remains UNKNOWN pending separately approved external status/revocation feed.';
RESET ROLE;
SET ROLE fb_migration;
INSERT INTO freebyrd_control.unit3_migration_metadata(migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner) VALUES (
  '202609300102','configuration-authority + canonical-lifecycle','Immutable assignment/configuration foundations, FORCE RLS and non-data lifecycle/status ports.',1,
  'Create append-only scope-constrained foundations before platform/control functions.','Short additive table/index/policy locks in disposable synthetic database.',
  'No provider/case/effect behavior; direct runtime tables denied.','Discard synthetic database and reapply controlled migration order.',
  'db/verification/unit3-verification.sql#configuration-authority','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;
