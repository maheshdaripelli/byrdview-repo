-- up migration
-- unit3_control: module_owner=configuration-authority; schema_version=1; purpose=local/synthetic immutable draft, drafter, and owner transition authority.
-- unit3_control: forward_plan=trusted certification/health producer is a separately approved successor; no positive ACTIVE/F2 route exists here.
-- unit3_control: compatibility=no provider, reservation, outbox, customer action, or non-synthetic authority.
-- unit3_control: local_recovery=discard disposable database and apply Unit 2 then ordered Unit 3 migrations.

SET ROLE fb_configuration_authority_definer;

-- Live V1.1 correction: retain the two frozen EXTERNAL_BOOTSTRAP branches verbatim;
-- permit synthetic owner-created DRAFTER records only with both bootstrap fields NULL.
ALTER TABLE freebyrd_configuration_authority.authority_assignment
  DROP CONSTRAINT authority_assignment_bootstrap_audit_ck,
  ADD CONSTRAINT authority_assignment_bootstrap_audit_ck CHECK (
    (assignment_origin='OWNER_DRAFTER_ASSIGNMENT' AND bootstrap_audit_reference_kind IS NULL AND bootstrap_audit_reference_hash IS NULL)
    OR (assignment_origin='EXTERNAL_BOOTSTRAP' AND is_synthetic=false AND bootstrap_audit_reference_kind='EXTERNAL_AUTHORITATIVE_ONBOARDING_AUDIT' AND bootstrap_audit_reference_hash IS NOT NULL)
    OR (assignment_origin='EXTERNAL_BOOTSTRAP' AND is_synthetic=true AND bootstrap_audit_reference_kind='SYNTHETIC_TEST_FIXTURE' AND bootstrap_audit_reference_hash IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION freebyrd_configuration_authority.create_configuration_draft_v1(
  p_configuration_revision_id uuid,
  p_configuration_state_event_id uuid,
  p_audit_event_id uuid,
  p_tenant_id uuid,
  p_location_id uuid,
  p_actor_principal_id uuid,
  p_actor_assignment_id uuid,
  p_correlation_id uuid,
  p_parent_configuration_revision_id uuid,
  p_governing_ceiling_reference_hash text,
  p_canonical_payload_hash text,
  p_effective_from timestamptz,
  p_effective_until timestamptz,
  p_draft_reason_code text,
  p_synthetic_evidence_replay_hash text,
  p_asserted_at timestamptz,
  p_is_synthetic_assertion boolean
) RETURNS TABLE(configuration_revision_id uuid,configuration_state_event_id uuid,revision_number bigint,platform_control_epoch bigint,platform_control_state text,platform_control_reference_hash text,recorded_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_configuration_authority,freebyrd_platform_control,freebyrd_canonical_lifecycle,freebyrd_control,freebyrd_evidence_audit,pg_temp
AS $$
DECLARE
  v_scope_kind text; v_scope_key uuid; v_port record; v_next bigint; v_payload text;
  v_checkpoint_hash text; v_parent record; v_actor_assignment record; v_now timestamptz:=clock_timestamp();
BEGIN
  IF NOT p_is_synthetic_assertion
     OR p_configuration_revision_id IS NULL OR p_configuration_state_event_id IS NULL OR p_audit_event_id IS NULL
     OR p_configuration_revision_id IN (p_configuration_state_event_id,p_audit_event_id)
     OR p_configuration_state_event_id=p_audit_event_id
     OR lower(p_configuration_revision_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR lower(p_configuration_state_event_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     OR lower(p_audit_event_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_CONFIGURATION_DRAFT_SYNTHETIC_OR_UUID_REQUIRED'; END IF;
  IF p_tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_location_id IS DISTINCT FROM freebyrd_control.optional_location_id()
     OR p_actor_principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_governing_ceiling_reference_hash !~ '^[0-9a-f]{64}$'
     OR p_canonical_payload_hash !~ '^[0-9a-f]{64}$'
     OR p_synthetic_evidence_replay_hash !~ '^[0-9a-f]{64}$'
     OR p_draft_reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$'
     OR p_effective_from IS NULL
     OR (p_effective_until IS NOT NULL AND p_effective_until<=p_effective_from)
     OR p_asserted_at IS NULL OR p_asserted_at>v_now+interval '5 minutes' OR p_asserted_at<v_now-interval '1 day'
  THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_CONFIGURATION_DRAFT_INPUT_INVALID'; END IF;
  v_scope_kind:=CASE WHEN p_location_id IS NULL THEN 'TENANT' ELSE 'LOCATION' END;
  v_scope_key:=COALESCE(p_location_id,'00000000-0000-0000-0000-000000000000'::uuid);
  -- Required cross-operation order: platform lock/read before tenant replay lock.
  SELECT * INTO v_port FROM freebyrd_platform_control.read_current_platform_restriction_v1();
  IF v_port.state NOT IN ('KNOWN_UNRESTRICTED','ACTIVE','RELEASED','UNKNOWN') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_CONFIGURATION_PLATFORM_PORT_MALFORMED';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('freebyrd.configuration.synthetic-replay.'||p_tenant_id::text,0));
  IF EXISTS (
    SELECT 1 FROM freebyrd_configuration_authority.configuration_state_event e
      WHERE e.tenant_id=p_tenant_id AND (e.evidence_reference_hash=p_synthetic_evidence_replay_hash OR e.secondary_confirmation_hash=p_synthetic_evidence_replay_hash)
    UNION ALL
    SELECT 1 FROM freebyrd_configuration_authority.authority_assignment_event a
      WHERE a.tenant_id=p_tenant_id AND a.evidence_reference_hash=p_synthetic_evidence_replay_hash
  ) THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_CONFIGURATION_REPLAY_REUSED'; END IF;
  PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_tenant_id,p_location_id,p_actor_principal_id);
  SELECT * INTO v_actor_assignment
    FROM freebyrd_configuration_authority.authority_assignment
    WHERE tenant_id=p_tenant_id
      AND authority_assignment_id=p_actor_assignment_id
      AND principal_id=p_actor_principal_id
      AND is_synthetic=true
      AND authority_code IN ('OWNER_EFFECTIVE_STATE','CONFIGURATION_DRAFTER');
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_CONFIGURATION_DRAFT_ACTOR_ASSIGNMENT_INVALID';
  END IF;
  PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(
    p_tenant_id,p_actor_assignment_id,p_actor_principal_id,v_actor_assignment.authority_code
  );
  IF p_parent_configuration_revision_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM freebyrd_configuration_authority.configuration_revision AS parent_revision
      WHERE tenant_id=p_tenant_id AND parent_revision.configuration_revision_id=p_parent_configuration_revision_id
        AND scope_kind=v_scope_kind AND scope_location_key=v_scope_key;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_CONFIGURATION_DRAFT_PARENT_SCOPE_INVALID'; END IF;
  END IF;
  SELECT COALESCE(max(revision.revision_number),0)+1 INTO v_next
    FROM freebyrd_configuration_authority.configuration_revision AS revision
    WHERE tenant_id=p_tenant_id AND scope_kind=v_scope_kind AND scope_location_key=v_scope_key
      AND configuration_kind='F2_EVALUATION_PROFILE' AND action_category='ALL_F2_CONTROLLED_ACTIONS';
  v_checkpoint_hash:=COALESCE(v_port.state_reference_hash,encode(public.digest('v1|UNIT3_PLATFORM_UNKNOWN|'||v_port.restriction_epoch::text||'|'||v_port.state,'sha256'),'hex'));
  v_payload:=encode(public.digest('v1|DRAFT|'||lower(p_configuration_revision_id::text)||'|'||lower(p_configuration_state_event_id::text)||'|'||lower(p_audit_event_id::text)||'|'||lower(p_tenant_id::text)||'|'||v_scope_kind||'|'||lower(v_scope_key::text)||'|'||v_next::text||'|'||lower(p_actor_principal_id::text)||'|'||lower(p_actor_assignment_id::text)||'|'||lower(p_correlation_id::text)||'|'||p_draft_reason_code||'|'||p_synthetic_evidence_replay_hash||'|'||to_char(p_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||v_port.restriction_epoch::text||'|'||v_port.state||'|'||v_checkpoint_hash,'sha256'),'hex');
  INSERT INTO freebyrd_configuration_authority.configuration_revision(
    configuration_revision_id,tenant_id,location_id,scope_kind,scope_location_key,configuration_kind,action_category,revision_number,parent_configuration_revision_id,created_by_principal_id,created_by_assignment_id,governing_ceiling_reference_hash,platform_control_epoch_at_draft,platform_control_state_at_draft,platform_control_reference_hash_at_draft,canonical_payload_hash,effective_from,effective_until,schema_version
  ) VALUES (
    p_configuration_revision_id,p_tenant_id,p_location_id,v_scope_kind,v_scope_key,'F2_EVALUATION_PROFILE','ALL_F2_CONTROLLED_ACTIONS',v_next,p_parent_configuration_revision_id,p_actor_principal_id,p_actor_assignment_id,p_governing_ceiling_reference_hash,v_port.restriction_epoch,v_port.state,v_checkpoint_hash,p_canonical_payload_hash,p_effective_from,p_effective_until,1
  );
  INSERT INTO freebyrd_configuration_authority.configuration_state_event(
    configuration_state_event_id,tenant_id,scope_kind,scope_location_key,configuration_revision_id,event_sequence,from_state,to_state,transition_code,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,secondary_confirmation_hash,platform_control_epoch_at_active,platform_control_state_at_active,platform_control_reference_hash_at_active,state_payload_hash,schema_version
  ) VALUES (
    p_configuration_state_event_id,p_tenant_id,v_scope_kind,v_scope_key,p_configuration_revision_id,1,NULL,'DRAFT','SYNTHETIC_DRAFT_CREATED',p_actor_principal_id,p_actor_assignment_id,p_draft_reason_code,p_synthetic_evidence_replay_hash,NULL,NULL,NULL,NULL,v_payload,1
  );
  PERFORM freebyrd_evidence_audit.append_audit_event(p_audit_event_id,p_tenant_id,p_location_id,p_actor_principal_id,'SYNTHETIC_TEST','CONFIGURATION_STATE_EVENT',p_configuration_state_event_id,'UNIT3_CONFIGURATION_DRAFT_CREATED','SYNTHETIC_ONLY',p_correlation_id,NULL,NULL,v_payload);
  RETURN QUERY SELECT p_configuration_revision_id,p_configuration_state_event_id,v_next,v_port.restriction_epoch,v_port.state,v_checkpoint_hash,v_now;
END $$;

CREATE OR REPLACE FUNCTION freebyrd_configuration_authority.append_configuration_drafter_assignment_v1(
  p_authority_assignment_id uuid,p_assignment_event_id uuid,p_audit_event_id uuid,
  p_tenant_id uuid,p_drafter_principal_id uuid,p_actor_principal_id uuid,
  p_actor_assignment_id uuid,p_correlation_id uuid,p_reason_code text,
  p_source_reference_hash text,p_evidence_reference_hash text,
  p_effective_from timestamptz,p_effective_until timestamptz,p_asserted_at timestamptz,
  p_is_synthetic_assertion boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_configuration_authority,freebyrd_canonical_lifecycle,freebyrd_control,freebyrd_evidence_audit,pg_temp
AS $$
DECLARE v_payload text; v_old_principal text; v_old_location text; v_now timestamptz:=clock_timestamp();
BEGIN
  IF NOT p_is_synthetic_assertion OR p_authority_assignment_id IS NULL OR p_assignment_event_id IS NULL OR p_audit_event_id IS NULL
     OR p_authority_assignment_id IN(p_assignment_event_id,p_audit_event_id) OR p_assignment_event_id=p_audit_event_id
     OR p_source_reference_hash !~ '^[0-9a-f]{64}$' OR p_evidence_reference_hash !~ '^[0-9a-f]{64}$'
     OR p_reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_effective_from IS NULL
     OR (p_effective_until IS NOT NULL AND p_effective_until<=p_effective_from)
     OR p_asserted_at IS NULL OR p_asserted_at>v_now+interval '5 minutes' OR p_asserted_at<v_now-interval '1 day'
  THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_DRAFTER_APPEND_INPUT_INVALID'; END IF;
  IF p_tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id') OR freebyrd_control.optional_location_id() IS NOT NULL
     OR p_actor_principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id') OR p_correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
  THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_DRAFTER_APPEND_CONTEXT_INVALID'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('freebyrd.configuration.synthetic-replay.'||p_tenant_id::text,0));
  IF EXISTS (SELECT 1 FROM freebyrd_configuration_authority.configuration_state_event e WHERE e.tenant_id=p_tenant_id AND (e.evidence_reference_hash=p_evidence_reference_hash OR e.secondary_confirmation_hash=p_evidence_reference_hash) UNION ALL SELECT 1 FROM freebyrd_configuration_authority.authority_assignment_event a WHERE a.tenant_id=p_tenant_id AND a.evidence_reference_hash=p_evidence_reference_hash) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_REPLAY_REUSED'; END IF;
  PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_tenant_id,NULL,p_actor_principal_id);
  PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(p_tenant_id,p_actor_assignment_id,p_actor_principal_id,'OWNER_EFFECTIVE_STATE');
  v_old_principal:=current_setting('app.principal_id',true); v_old_location:=current_setting('app.location_id',true);
  BEGIN
    PERFORM set_config('app.principal_id',p_drafter_principal_id::text,true); PERFORM set_config('app.location_id','',true);
    PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_tenant_id,NULL,p_drafter_principal_id);
    PERFORM set_config('app.principal_id',v_old_principal,true); PERFORM set_config('app.location_id',v_old_location,true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.principal_id',v_old_principal,true); PERFORM set_config('app.location_id',v_old_location,true); RAISE;
  END;
  v_payload:=encode(public.digest('v1|DRAFTER_ASSIGNED|'||lower(p_authority_assignment_id::text)||'|'||lower(p_assignment_event_id::text)||'|'||lower(p_audit_event_id::text)||'|'||lower(p_drafter_principal_id::text)||'|'||lower(p_actor_principal_id::text)||'|'||lower(p_actor_assignment_id::text)||'|'||lower(p_correlation_id::text)||'|'||p_reason_code||'|'||p_source_reference_hash||'|'||p_evidence_reference_hash||'|'||to_char(p_effective_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||COALESCE(to_char(p_effective_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'')||'|'||to_char(p_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'sha256'),'hex');
  INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,effective_until,schema_version) VALUES(p_authority_assignment_id,p_tenant_id,p_drafter_principal_id,'CONFIGURATION_DRAFTER','OWNER_DRAFTER_ASSIGNMENT',p_source_reference_hash,p_evidence_reference_hash,NULL,NULL,true,p_effective_from,p_effective_until,1);
  INSERT INTO freebyrd_configuration_authority.authority_assignment_event(authority_assignment_event_id,tenant_id,authority_assignment_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES(p_assignment_event_id,p_tenant_id,p_authority_assignment_id,1,'DRAFTER_ASSIGNED',p_actor_principal_id,p_actor_assignment_id,p_reason_code,p_evidence_reference_hash,v_payload,1);
  PERFORM freebyrd_evidence_audit.append_audit_event(p_audit_event_id,p_tenant_id,NULL,p_actor_principal_id,'SYNTHETIC_TEST','AUTHORITY_ASSIGNMENT',p_authority_assignment_id,'UNIT3_CONFIGURATION_DRAFTER_ASSIGNED','SYNTHETIC_ONLY',p_correlation_id,NULL,NULL,v_payload);
  RETURN p_authority_assignment_id;
END $$;

CREATE OR REPLACE FUNCTION freebyrd_configuration_authority.revoke_configuration_drafter_assignment_v1(
  p_assignment_event_id uuid,p_audit_event_id uuid,p_tenant_id uuid,
  p_drafter_assignment_id uuid,p_actor_principal_id uuid,p_actor_assignment_id uuid,
  p_correlation_id uuid,p_reason_code text,p_synthetic_evidence_replay_hash text,
  p_asserted_at timestamptz,p_is_synthetic_assertion boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_configuration_authority,freebyrd_canonical_lifecycle,freebyrd_control,freebyrd_evidence_audit,pg_temp
AS $$
DECLARE v_target record; v_next bigint; v_payload text; v_old_principal text; v_now timestamptz:=clock_timestamp();
BEGIN
  IF NOT p_is_synthetic_assertion OR p_assignment_event_id IS NULL OR p_audit_event_id IS NULL OR p_assignment_event_id=p_audit_event_id
     OR p_reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_synthetic_evidence_replay_hash !~ '^[0-9a-f]{64}$'
     OR p_asserted_at IS NULL OR p_asserted_at>v_now+interval '5 minutes' OR p_asserted_at<v_now-interval '1 day'
  THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_DRAFTER_REVOKE_INPUT_INVALID'; END IF;
  IF p_tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id') OR freebyrd_control.optional_location_id() IS NOT NULL OR p_actor_principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id') OR p_correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_DRAFTER_REVOKE_CONTEXT_INVALID'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('freebyrd.configuration.synthetic-replay.'||p_tenant_id::text,0));
  IF EXISTS (SELECT 1 FROM freebyrd_configuration_authority.configuration_state_event e WHERE e.tenant_id=p_tenant_id AND (e.evidence_reference_hash=p_synthetic_evidence_replay_hash OR e.secondary_confirmation_hash=p_synthetic_evidence_replay_hash) UNION ALL SELECT 1 FROM freebyrd_configuration_authority.authority_assignment_event a WHERE a.tenant_id=p_tenant_id AND a.evidence_reference_hash=p_synthetic_evidence_replay_hash) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_REPLAY_REUSED'; END IF;
  PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_tenant_id,NULL,p_actor_principal_id);
  PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(p_tenant_id,p_actor_assignment_id,p_actor_principal_id,'OWNER_EFFECTIVE_STATE');
  SELECT * INTO v_target FROM freebyrd_configuration_authority.authority_assignment WHERE tenant_id=p_tenant_id AND authority_assignment_id=p_drafter_assignment_id AND authority_code='CONFIGURATION_DRAFTER';
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_DRAFTER_ASSIGNMENT_UNKNOWN'; END IF;
  v_old_principal:=current_setting('app.principal_id',true);
  BEGIN
    PERFORM set_config('app.principal_id',v_target.principal_id::text,true);
    PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(p_tenant_id,p_drafter_assignment_id,v_target.principal_id,'CONFIGURATION_DRAFTER');
    PERFORM set_config('app.principal_id',v_old_principal,true);
  EXCEPTION WHEN OTHERS THEN PERFORM set_config('app.principal_id',v_old_principal,true); RAISE; END;
  SELECT COALESCE(max(event_sequence),0)+1 INTO v_next FROM freebyrd_configuration_authority.authority_assignment_event WHERE tenant_id=p_tenant_id AND authority_assignment_id=p_drafter_assignment_id;
  v_payload:=encode(public.digest('v1|DRAFTER_REVOKED|'||lower(p_drafter_assignment_id::text)||'|'||lower(p_assignment_event_id::text)||'|'||lower(p_audit_event_id::text)||'|'||v_next::text||'|'||lower(p_actor_principal_id::text)||'|'||lower(p_actor_assignment_id::text)||'|'||lower(p_correlation_id::text)||'|'||p_reason_code||'|'||p_synthetic_evidence_replay_hash||'|'||to_char(p_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'sha256'),'hex');
  INSERT INTO freebyrd_configuration_authority.authority_assignment_event(authority_assignment_event_id,tenant_id,authority_assignment_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES(p_assignment_event_id,p_tenant_id,p_drafter_assignment_id,v_next,'DRAFTER_REVOKED',p_actor_principal_id,p_actor_assignment_id,p_reason_code,p_synthetic_evidence_replay_hash,v_payload,1);
  PERFORM freebyrd_evidence_audit.append_audit_event(p_audit_event_id,p_tenant_id,NULL,p_actor_principal_id,'SYNTHETIC_TEST','AUTHORITY_ASSIGNMENT',p_drafter_assignment_id,'UNIT3_CONFIGURATION_DRAFTER_REVOKED','SYNTHETIC_ONLY',p_correlation_id,NULL,NULL,v_payload);
  RETURN p_drafter_assignment_id;
END $$;

CREATE OR REPLACE FUNCTION freebyrd_configuration_authority.transition_configuration_state_v1(
  p_state_event_id uuid,p_audit_event_id uuid,p_tenant_id uuid,
  p_configuration_revision_id uuid,p_actor_principal_id uuid,p_actor_assignment_id uuid,
  p_correlation_id uuid,p_to_state text,p_reason_code text,
  p_synthetic_evidence_replay_hash text,p_secondary_synthetic_confirmation_hash text,
  p_asserted_at timestamptz,p_secondary_asserted_at timestamptz,
  p_superseded_state_event_id uuid,p_superseded_audit_event_id uuid,
  p_is_synthetic_assertion boolean
) RETURNS TABLE(configuration_state_event_id uuid,current_state text,platform_control_epoch bigint,platform_control_reference_hash text,recorded_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_configuration_authority,freebyrd_platform_control,freebyrd_canonical_lifecycle,freebyrd_control,freebyrd_evidence_audit,pg_temp
AS $$
DECLARE v_revision record; v_last record; v_port record; v_next bigint; v_payload text; v_now timestamptz:=clock_timestamp();
BEGIN
  IF NOT p_is_synthetic_assertion OR p_state_event_id IS NULL OR p_audit_event_id IS NULL OR p_state_event_id=p_audit_event_id
     OR p_to_state NOT IN ('PENDING_OWNER_APPROVAL','ACTIVE','SUSPENDED','REVOKED','PENDING_CERTIFICATION','DEGRADED','EXPIRED')
     OR p_reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_synthetic_evidence_replay_hash !~ '^[0-9a-f]{64}$'
     OR p_asserted_at IS NULL OR p_asserted_at>v_now+interval '5 minutes' OR p_asserted_at<v_now-interval '1 day'
  THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_TRANSITION_INPUT_INVALID'; END IF;
  IF p_tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id') OR p_actor_principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id') OR p_correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_TRANSITION_CONTEXT_INVALID'; END IF;
  IF p_secondary_synthetic_confirmation_hash IS NOT NULL OR p_secondary_asserted_at IS NOT NULL OR p_superseded_state_event_id IS NOT NULL OR p_superseded_audit_event_id IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_TRANSITION_DEFERRED_ARGUMENTS'; END IF;
  -- Platform lock/read is always before the tenant replay lock for this path.
  SELECT * INTO v_port FROM freebyrd_platform_control.read_current_platform_restriction_v1();
  PERFORM pg_advisory_xact_lock(hashtextextended('freebyrd.configuration.synthetic-replay.'||p_tenant_id::text,0));
  IF EXISTS (SELECT 1 FROM freebyrd_configuration_authority.configuration_state_event e WHERE e.tenant_id=p_tenant_id AND (e.evidence_reference_hash=p_synthetic_evidence_replay_hash OR e.secondary_confirmation_hash=p_synthetic_evidence_replay_hash) UNION ALL SELECT 1 FROM freebyrd_configuration_authority.authority_assignment_event a WHERE a.tenant_id=p_tenant_id AND a.evidence_reference_hash=p_synthetic_evidence_replay_hash) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_REPLAY_REUSED'; END IF;
  PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_tenant_id,freebyrd_control.optional_location_id(),p_actor_principal_id);
  PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(p_tenant_id,p_actor_assignment_id,p_actor_principal_id,'OWNER_EFFECTIVE_STATE');
  SELECT * INTO v_revision FROM freebyrd_configuration_authority.configuration_revision WHERE tenant_id=p_tenant_id AND configuration_revision_id=p_configuration_revision_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_REVISION_UNKNOWN'; END IF;
  SELECT * INTO v_last FROM freebyrd_configuration_authority.configuration_state_event WHERE tenant_id=p_tenant_id AND configuration_revision_id=p_configuration_revision_id ORDER BY event_sequence DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_INITIAL_STATE_MISSING'; END IF;
  IF p_to_state IN ('PENDING_CERTIFICATION','DEGRADED','EXPIRED') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_TRUSTED_SYSTEM_PRODUCER_REQUIRED'; END IF;
  IF p_to_state='ACTIVE' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_CERTIFICATION_HEALTH_UNKNOWN'; END IF;
  IF NOT ((v_last.to_state='DRAFT' AND p_to_state IN ('PENDING_OWNER_APPROVAL','REVOKED')) OR (v_last.to_state='PENDING_OWNER_APPROVAL' AND p_to_state='REVOKED') OR (v_last.to_state='ACTIVE' AND p_to_state IN ('SUSPENDED','REVOKED'))) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_CONFIGURATION_TRANSITION_NOT_PERMITTED'; END IF;
  v_next:=v_last.event_sequence+1;
  v_payload:=encode(public.digest('v1|STATE|'||lower(p_state_event_id::text)||'|'||lower(p_audit_event_id::text)||'|'||lower(p_configuration_revision_id::text)||'|'||v_next::text||'|'||v_last.to_state||'|'||p_to_state||'|'||lower(p_actor_principal_id::text)||'|'||lower(p_actor_assignment_id::text)||'|'||lower(p_correlation_id::text)||'|'||p_reason_code||'|'||p_synthetic_evidence_replay_hash||'|'||to_char(p_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||COALESCE(v_port.state_reference_hash,''),'sha256'),'hex');
  INSERT INTO freebyrd_configuration_authority.configuration_state_event(configuration_state_event_id,tenant_id,scope_kind,scope_location_key,configuration_revision_id,event_sequence,from_state,to_state,transition_code,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,secondary_confirmation_hash,platform_control_epoch_at_active,platform_control_state_at_active,platform_control_reference_hash_at_active,state_payload_hash,schema_version) VALUES(p_state_event_id,p_tenant_id,v_revision.scope_kind,v_revision.scope_location_key,p_configuration_revision_id,v_next,v_last.to_state,p_to_state,'SYNTHETIC_OWNER_'||p_to_state,p_actor_principal_id,p_actor_assignment_id,p_reason_code,p_synthetic_evidence_replay_hash,NULL,NULL,NULL,NULL,v_payload,1);
  PERFORM freebyrd_evidence_audit.append_audit_event(p_audit_event_id,p_tenant_id,v_revision.location_id,p_actor_principal_id,'SYNTHETIC_TEST','CONFIGURATION_STATE_EVENT',p_state_event_id,'UNIT3_CONFIGURATION_STATE_TRANSITION','SYNTHETIC_ONLY',p_correlation_id,NULL,NULL,v_payload);
  RETURN QUERY SELECT p_state_event_id,p_to_state,NULL::bigint,NULL::text,v_now;
END $$;

REVOKE ALL ON FUNCTION freebyrd_configuration_authority.create_configuration_draft_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,text,timestamptz,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_configuration_authority.append_configuration_drafter_assignment_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_configuration_authority.revoke_configuration_drafter_assignment_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_configuration_authority.transition_configuration_state_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,timestamptz,timestamptz,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_configuration_authority.create_configuration_draft_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,text,timestamptz,boolean) TO fb_api_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_configuration_authority.append_configuration_drafter_assignment_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,timestamptz,timestamptz,timestamptz,boolean) TO fb_api_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_configuration_authority.revoke_configuration_drafter_assignment_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,boolean) TO fb_api_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_configuration_authority.transition_configuration_state_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,timestamptz,timestamptz,uuid,uuid,boolean) TO fb_api_runtime;
RESET ROLE;
SET ROLE fb_migration;
INSERT INTO freebyrd_control.unit3_migration_metadata(migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner) VALUES ('202609300104','configuration-authority','Synthetic-only immutable draft, drafter assignment/revocation, and restrictive owner transition functions with V1.1 constraint correction.',1,'Trusted certification/health producer remains separately scoped.','Platform then tenant replay advisory locks held through audit transaction.','No non-synthetic authority, provider, action, reservation, queue or activation.','Discard synthetic database and reapply ordered migrations.','db/verification/unit3-verification.sql#configuration-functions','Backend Architecture & Coder-Package Lead');
RESET ROLE;
