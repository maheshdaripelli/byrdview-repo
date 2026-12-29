-- up migration
-- unit3_control: module_owner=platform-control + pre-scope-diagnostic; schema_version=1; purpose=reserved control-tenant foundations, deny-only records/read port and minimal diagnostic retention.
-- unit3_control: forward_plan=bootstrap only fixed control tenant, then create FORCE-RLS platform/diagnostic foundation and bounded functions.
-- unit3_control: lock_availability=short additive locks in an empty disposable synthetic database only.
-- unit3_control: compatibility=deny-only/no-effect local-test foundation; no provider/action/case/human access.
-- unit3_control: local_recovery=discard synthetic database and reapply controlled Unit 2 + Unit 3 S2 sequence.
-- unit3_control: validation=db/verification/unit3-verification.sql#platform-diagnostic; recovery_owner=Backend Architecture & Coder-Package Lead.

-- Migration-owned bootstrap uses the local/test migration executor's existing Unit 2 tenant RLS path; it grants no runtime cross-tenant DML.
-- The runner is singleTransaction=false, so this bounded bootstrap transaction owns and restores its SET LOCAL context.
SET ROLE fb_migration;
BEGIN;
SELECT set_config('app.tenant_id','3d8ac166-396d-461b-96f2-91624368f0e6',true);
DO $$
DECLARE v_status text; v_version integer; v_effective_role text; v_login_role text;
BEGIN
  SELECT current_user,session_user INTO v_effective_role,v_login_role;
  IF v_effective_role <> 'fb_migration' OR NOT has_table_privilege(v_effective_role,'freebyrd_tenant_location.tenant','INSERT') OR NOT row_security_active('freebyrd_tenant_location.tenant'::regclass) THEN
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_ROOT_BOOTSTRAP_ROLE_OR_RLS_MISMATCH';
  END IF;
  INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status,schema_version)
  VALUES ('3d8ac166-396d-461b-96f2-91624368f0e6'::uuid,'ACTIVE',1)
  ON CONFLICT (tenant_id) DO NOTHING;
  SELECT lifecycle_status,schema_version INTO v_status,v_version FROM freebyrd_tenant_location.tenant WHERE tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid;
  IF NOT FOUND OR v_status <> 'ACTIVE' OR v_version <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_ROOT_BOOTSTRAP_SHAPE_MISMATCH'; END IF;
END $$;
COMMIT;

-- Exact cross-module grants required for the named platform/read and lifecycle ports.
-- No grant option, table privilege, runtime/login grantee, or policy/API S3 surface is added here.
GRANT USAGE ON SCHEMA freebyrd_canonical_lifecycle,freebyrd_platform_control TO fb_configuration_authority_definer;
GRANT USAGE ON SCHEMA freebyrd_configuration_authority,freebyrd_canonical_lifecycle TO fb_platform_control_definer;
SET ROLE fb_configuration_authority_definer;
GRANT REFERENCES ON TABLE freebyrd_configuration_authority.authority_assignment TO fb_platform_control_definer;
RESET ROLE;
SET ROLE fb_migration;
SET ROLE fb_platform_control_definer;
CREATE TABLE freebyrd_platform_control.platform_restriction_revision (
  platform_restriction_revision_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  restriction_category text NOT NULL CHECK (restriction_category='ALL_F2_CONTROLLED_ACTIONS'),
  restriction_reason_code text NOT NULL,
  source_reference_hash text NOT NULL CHECK (source_reference_hash ~ '^[0-9a-f]{64}$'),
  release_condition_code text NOT NULL,
  restriction_epoch bigint NOT NULL CHECK (restriction_epoch > 0),
  revision_number bigint NOT NULL CHECK (revision_number > 0),
  created_by_principal_id uuid NOT NULL,
  created_by_assignment_id uuid NOT NULL,
  canonical_payload_hash text NOT NULL CHECK (canonical_payload_hash ~ '^[0-9a-f]{64}$'),
  effective_from timestamptz NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT platform_restriction_control_tenant_ck CHECK (tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid),
  CONSTRAINT platform_restriction_epoch_revision_ck CHECK (restriction_epoch=revision_number),
  CONSTRAINT platform_restriction_revision_tenant_fk FOREIGN KEY (tenant_id) REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON DELETE RESTRICT,
  CONSTRAINT platform_restriction_revision_tenant_revision_unique UNIQUE (tenant_id,platform_restriction_revision_id),
  CONSTRAINT platform_restriction_revision_actor_assignment_principal_fk FOREIGN KEY (tenant_id,created_by_assignment_id,created_by_principal_id) REFERENCES freebyrd_configuration_authority.authority_assignment(tenant_id,authority_assignment_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT platform_restriction_revision_unique UNIQUE (tenant_id,restriction_category,revision_number)
);
CREATE INDEX platform_restriction_revision_category_epoch_idx ON freebyrd_platform_control.platform_restriction_revision(tenant_id,restriction_category,restriction_epoch DESC);
CREATE TABLE freebyrd_platform_control.platform_restriction_event (
  platform_restriction_event_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  platform_restriction_revision_id uuid NOT NULL,
  event_sequence bigint NOT NULL CHECK (event_sequence > 0),
  event_type text NOT NULL CHECK (event_type IN ('PUBLISHED','RELEASE_REQUESTED','RELEASE_CONFIRMED')),
  actor_principal_id uuid NOT NULL,
  actor_assignment_id uuid NOT NULL,
  reason_code text NOT NULL,
  evidence_reference_hash text NOT NULL CHECK (evidence_reference_hash ~ '^[0-9a-f]{64}$'),
  secondary_confirmation_hash text NULL CHECK (secondary_confirmation_hash ~ '^[0-9a-f]{64}$'),
  event_payload_hash text NOT NULL CHECK (event_payload_hash ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  schema_version integer NOT NULL DEFAULT 1,
  CONSTRAINT platform_restriction_event_revision_fk FOREIGN KEY (tenant_id,platform_restriction_revision_id) REFERENCES freebyrd_platform_control.platform_restriction_revision(tenant_id,platform_restriction_revision_id) ON DELETE RESTRICT,
  CONSTRAINT platform_restriction_event_actor_assignment_principal_fk FOREIGN KEY (tenant_id,actor_assignment_id,actor_principal_id) REFERENCES freebyrd_configuration_authority.authority_assignment(tenant_id,authority_assignment_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT platform_restriction_event_sequence_unique UNIQUE (tenant_id,platform_restriction_revision_id,event_sequence),
  CONSTRAINT platform_restriction_event_published_unique UNIQUE (tenant_id,platform_restriction_revision_id,event_type) DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX platform_restriction_event_latest_idx ON freebyrd_platform_control.platform_restriction_event(tenant_id,platform_restriction_revision_id,event_sequence DESC,recorded_at DESC);
ALTER TABLE freebyrd_platform_control.platform_restriction_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_platform_control.platform_restriction_revision FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_platform_control.platform_restriction_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_platform_control.platform_restriction_event FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_control_owner_all ON freebyrd_platform_control.platform_restriction_revision TO fb_platform_control_definer USING (tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid) WITH CHECK (tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid);
CREATE POLICY platform_control_event_owner_all ON freebyrd_platform_control.platform_restriction_event TO fb_platform_control_definer USING (tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid) WITH CHECK (tenant_id='3d8ac166-396d-461b-96f2-91624368f0e6'::uuid);
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_platform_control FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_platform_control FROM fb_api_runtime,fb_worker_runtime,fb_provider_action_runtime,fb_verification,fb_platform_control_runtime,fb_pre_scope_diagnostic_runtime,fb_pre_scope_retention_runtime;

CREATE OR REPLACE FUNCTION freebyrd_platform_control.read_current_platform_restriction_v1()
RETURNS TABLE(restriction_epoch bigint,state text,restriction_category text,reason_code text,effective_or_release_time timestamptz,state_reference_hash text,freshness_status text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_platform_control,freebyrd_canonical_lifecycle,pg_temp
AS $$
DECLARE
  v_row record;
  v_event record;
  v_event_count integer;
  v_sequences bigint[];
  v_types text[];
  v_request_actor_principal uuid;
  v_request_actor_assignment uuid;
  v_hash text;
BEGIN
  -- Advisory lock acquisition is deliberately outside the typed-read exception block:
  -- cancellation/retry/lock errors remain restrictive transaction rollback errors.
  PERFORM pg_advisory_xact_lock(20260930,3);
  BEGIN
    PERFORM freebyrd_canonical_lifecycle.assert_active_platform_root_v1();
    SELECT * INTO v_row FROM freebyrd_platform_control.platform_restriction_revision ORDER BY restriction_epoch DESC LIMIT 1;
    IF NOT FOUND THEN
      RETURN QUERY SELECT 0::bigint,'KNOWN_UNRESTRICTED'::text,'ALL_F2_CONTROLLED_ACTIONS'::text,NULL::text,NULL::timestamptz,'cd79f66a664344ab1b92a02510d7ce925b06b3a0e1af52a2519f08d2c4b6bba5'::text,'CURRENT'::text; RETURN;
    END IF;
    SELECT count(*)::integer,array_agg(event_sequence ORDER BY event_sequence),array_agg(event_type ORDER BY event_sequence)
      INTO v_event_count,v_sequences,v_types
      FROM freebyrd_platform_control.platform_restriction_event
      WHERE tenant_id=v_row.tenant_id AND platform_restriction_revision_id=v_row.platform_restriction_revision_id;
    -- D5: only the exact legal event prefixes are readable. Missing, gapped, reordered,
    -- mismatched-type, duplicate/conflicting, or otherwise malformed chains are restrictive UNKNOWN.
    IF NOT (
      (v_event_count=1 AND v_sequences=ARRAY[1::bigint] AND v_types=ARRAY['PUBLISHED'::text]) OR
      (v_event_count=2 AND v_sequences=ARRAY[1::bigint,2::bigint] AND v_types=ARRAY['PUBLISHED'::text,'RELEASE_REQUESTED'::text]) OR
      (v_event_count=3 AND v_sequences=ARRAY[1::bigint,2::bigint,3::bigint] AND v_types=ARRAY['PUBLISHED'::text,'RELEASE_REQUESTED'::text,'RELEASE_CONFIRMED'::text])
    ) THEN
      RETURN QUERY SELECT 0::bigint,'UNKNOWN'::text,NULL::text,NULL::text,NULL::timestamptz,NULL::text,'UNKNOWN'::text; RETURN;
    END IF;
    SELECT * INTO v_event FROM freebyrd_platform_control.platform_restriction_event
      WHERE tenant_id=v_row.tenant_id AND platform_restriction_revision_id=v_row.platform_restriction_revision_id
      ORDER BY event_sequence DESC LIMIT 1;
    IF v_event.event_sequence=3 THEN
      SELECT actor_principal_id,actor_assignment_id INTO v_request_actor_principal,v_request_actor_assignment
        FROM freebyrd_platform_control.platform_restriction_event
        WHERE tenant_id=v_row.tenant_id AND platform_restriction_revision_id=v_row.platform_restriction_revision_id AND event_sequence=2;
      IF v_event.actor_principal_id IS DISTINCT FROM v_request_actor_principal
        OR v_event.actor_assignment_id IS DISTINCT FROM v_request_actor_assignment
        OR v_event.secondary_confirmation_hash IS NULL THEN
        RETURN QUERY SELECT 0::bigint,'UNKNOWN'::text,NULL::text,NULL::text,NULL::timestamptz,NULL::text,'UNKNOWN'::text; RETURN;
      END IF;
    END IF;
    v_hash:=encode(public.digest(v_row.restriction_epoch::text||'|'||lower(v_row.platform_restriction_revision_id::text)||'|'||v_event.event_sequence::text||'|'||v_row.canonical_payload_hash||'|'||v_event.event_payload_hash,'sha256'),'hex');
    RETURN QUERY SELECT v_row.restriction_epoch,CASE WHEN v_event.event_type='RELEASE_CONFIRMED' THEN 'RELEASED' ELSE 'ACTIVE' END,v_row.restriction_category,v_row.restriction_reason_code,v_event.recorded_at,v_hash,'CURRENT';
  EXCEPTION
    WHEN serialization_failure OR deadlock_detected OR lock_not_available OR query_canceled THEN
      RAISE;
    WHEN OTHERS THEN
      -- Root/data read failures are a typed restrictive port result, never a baseline.
      RETURN QUERY SELECT 0::bigint,'UNKNOWN'::text,NULL::text,NULL::text,NULL::timestamptz,NULL::text,'UNKNOWN'::text; RETURN;
  END;
END $$;

-- S2 intentionally exposes no platform publish/release mutator. A later Founder-authorized
-- additive migration must introduce complete typed synthetic strong-auth, canonical-actor and
-- same-owner-confirmation behavior before any platform runtime can execute a mutation.
REVOKE ALL ON FUNCTION freebyrd_platform_control.read_current_platform_restriction_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_platform_control.read_current_platform_restriction_v1() TO fb_api_runtime,fb_configuration_authority_definer,fb_policy_action_definer;
COMMENT ON TABLE freebyrd_platform_control.platform_restriction_revision IS 'Unit 3 platform-control immutable deny-only restriction revision; no provider/effect authority.';
COMMENT ON FUNCTION freebyrd_platform_control.read_current_platform_restriction_v1() IS 'Unit 3 narrow current deny-overlay read port; no platform-owner identity or generic table data returned.';
RESET ROLE;

SET ROLE fb_pre_scope_diagnostic_definer;
CREATE TABLE freebyrd_pre_scope_diagnostic.pre_scope_diagnostic (
  pre_scope_diagnostic_id uuid PRIMARY KEY,
  correlation_id uuid NOT NULL,
  opaque_reference_hash text NOT NULL CHECK (opaque_reference_hash ~ '^[0-9a-f]{64}$'),
  entrypoint_kind text NOT NULL CHECK (entrypoint_kind IN ('EXTERNAL_PROVIDER_INGRESS','API_REQUEST','AGENT_REQUEST','INTERNAL_REQUEST')),
  received_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  unresolved_scope_reason_code text NOT NULL,
  restrictive_outcome_code text NOT NULL CHECK (restrictive_outcome_code IN ('DENY','QUARANTINE')),
  external_raw_reference_hash text NULL CHECK (external_raw_reference_hash ~ '^[0-9a-f]{64}$'),
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT pre_scope_diagnostic_expiry_ck CHECK (expires_at=(date_trunc('day',received_at AT TIME ZONE 'UTC') + interval '30 days') AT TIME ZONE 'UTC')
);
CREATE INDEX pre_scope_diagnostic_expiry_idx ON freebyrd_pre_scope_diagnostic.pre_scope_diagnostic(expires_at,pre_scope_diagnostic_id);
ALTER TABLE freebyrd_pre_scope_diagnostic.pre_scope_diagnostic ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_pre_scope_diagnostic.pre_scope_diagnostic FORCE ROW LEVEL SECURITY;
CREATE POLICY pre_scope_diagnostic_definer_only ON freebyrd_pre_scope_diagnostic.pre_scope_diagnostic TO fb_pre_scope_diagnostic_definer USING (current_user='fb_pre_scope_diagnostic_definer') WITH CHECK (current_user='fb_pre_scope_diagnostic_definer');
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_pre_scope_diagnostic FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_pre_scope_diagnostic FROM fb_api_runtime,fb_worker_runtime,fb_provider_action_runtime,fb_verification,fb_platform_control_runtime,fb_pre_scope_diagnostic_runtime,fb_pre_scope_retention_runtime;
CREATE OR REPLACE FUNCTION freebyrd_pre_scope_diagnostic.record_pre_scope_diagnostic_v1(p_diagnostic_id uuid,p_correlation_id uuid,p_opaque_reference_hash text,p_entrypoint_kind text,p_received_at timestamptz,p_reason_code text,p_outcome_code text,p_external_raw_reference_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_pre_scope_diagnostic,pg_temp
AS $$
BEGIN
  IF p_opaque_reference_hash !~ '^[0-9a-f]{64}$' OR (p_external_raw_reference_hash IS NOT NULL AND p_external_raw_reference_hash !~ '^[0-9a-f]{64}$') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_DIAGNOSTIC_HASH_INVALID'; END IF;
  IF p_entrypoint_kind NOT IN ('EXTERNAL_PROVIDER_INGRESS','API_REQUEST','AGENT_REQUEST','INTERNAL_REQUEST') OR p_outcome_code NOT IN ('DENY','QUARANTINE') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_DIAGNOSTIC_ENUM_INVALID'; END IF;
  INSERT INTO freebyrd_pre_scope_diagnostic.pre_scope_diagnostic(pre_scope_diagnostic_id,correlation_id,opaque_reference_hash,entrypoint_kind,received_at,expires_at,unresolved_scope_reason_code,restrictive_outcome_code,external_raw_reference_hash) VALUES(p_diagnostic_id,p_correlation_id,p_opaque_reference_hash,p_entrypoint_kind,p_received_at,(date_trunc('day',p_received_at AT TIME ZONE 'UTC')+interval '30 days') AT TIME ZONE 'UTC',p_reason_code,p_outcome_code,p_external_raw_reference_hash);
END $$;
CREATE OR REPLACE FUNCTION freebyrd_pre_scope_diagnostic.purge_expired_pre_scope_diagnostics_v1()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_pre_scope_diagnostic,pg_temp
AS $$
DECLARE v_deleted integer;
BEGIN
  DELETE FROM freebyrd_pre_scope_diagnostic.pre_scope_diagnostic
  WHERE expires_at <= clock_timestamp();
  GET DIAGNOSTICS v_deleted=ROW_COUNT;
  RETURN v_deleted;
END $$;
REVOKE ALL ON FUNCTION freebyrd_pre_scope_diagnostic.record_pre_scope_diagnostic_v1(uuid,uuid,text,text,timestamptz,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_pre_scope_diagnostic.purge_expired_pre_scope_diagnostics_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_pre_scope_diagnostic.record_pre_scope_diagnostic_v1(uuid,uuid,text,text,timestamptz,text,text,text) TO fb_pre_scope_diagnostic_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_pre_scope_diagnostic.purge_expired_pre_scope_diagnostics_v1() TO fb_pre_scope_retention_runtime;
COMMENT ON TABLE freebyrd_pre_scope_diagnostic.pre_scope_diagnostic IS 'Unit 3 minimal no-tenant diagnostic metadata; no payload, human read, legal hold, authority or normal processing route.';
COMMENT ON FUNCTION freebyrd_pre_scope_diagnostic.purge_expired_pre_scope_diagnostics_v1() IS 'Unit 3 idempotent diagnostic purge using only trusted current clock eligibility; no tombstone or per-record retained payload.';
RESET ROLE;

SET ROLE fb_migration;
INSERT INTO freebyrd_control.unit3_migration_metadata(migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner) VALUES (
  '202609300103','platform-control + pre-scope-diagnostic','Bootstrap reserved control tenant; deny-only platform foundation and minimal diagnostic retention functions.',1,
  'Create fixed-root platform and diagnostic foundation after configuration/lifecycle ports.','Short additive DDL locks and fixed advisory lock only in disposable synthetic database.',
  'No customer data/effect/provider/case/human route; platform root non-customer only.','Discard synthetic database and reapply controlled migration order.',
  'db/verification/unit3-verification.sql#platform-diagnostic','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;
