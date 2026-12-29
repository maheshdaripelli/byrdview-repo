-- up migration
-- unit3_control: module_owner=platform-control; schema_version=1; purpose=local/synthetic-only fixed-platform deny-overlay publish/release state machine.
-- unit3_control: forward_plan=add only exact platform mutator functions and replay indexes after M104/M105.
-- unit3_control: lock_availability=shared transaction advisory lock plus short additive function/index locks in disposable synthetic database only.
-- unit3_control: compatibility=deny-only local synthetic state machine; non-synthetic mutations fail closed; no customer mutation/effect.
-- unit3_control: local_recovery=discard synthetic database and reapply ordered Unit 2 plus Unit 3 migrations.
-- unit3_control: validation=db/verification/unit3-verification.sql#platform-mutators; recovery_owner=Backend Architecture & Coder-Package Lead.

SET ROLE fb_platform_control_definer;
CREATE UNIQUE INDEX platform_restriction_event_primary_replay_uq ON freebyrd_platform_control.platform_restriction_event(tenant_id,evidence_reference_hash);
CREATE UNIQUE INDEX platform_restriction_event_confirmation_replay_uq ON freebyrd_platform_control.platform_restriction_event(tenant_id,secondary_confirmation_hash) WHERE secondary_confirmation_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION freebyrd_platform_control.publish_platform_restriction_v1(
  p_revision_id uuid,p_platform_event_id uuid,p_audit_event_id uuid,p_actor_principal_id uuid,p_actor_assignment_id uuid,p_correlation_id uuid,p_publish_reason_code text,p_source_reference_hash text,p_release_condition_code text,p_canonical_payload_hash text,p_primary_synthetic_evidence_replay_hash text,p_primary_asserted_at timestamptz,p_secondary_synthetic_confirmation_replay_hash text,p_secondary_asserted_at timestamptz,p_is_synthetic_assertion boolean
) RETURNS TABLE(restriction_epoch bigint,state text,state_reference_hash text,recorded_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_platform_control,freebyrd_configuration_authority,freebyrd_canonical_lifecycle,freebyrd_evidence_audit,pg_temp
AS $$
DECLARE v_tenant constant uuid:='3d8ac166-396d-461b-96f2-91624368f0e6'; v_read record; v_epoch bigint; v_payload text; v_old_tenant text; v_old_principal text; v_old_location text; v_old_correlation text; v_now timestamptz:=clock_timestamp();
BEGIN
  IF NOT p_is_synthetic_assertion OR p_revision_id IS NULL OR p_platform_event_id IS NULL OR p_audit_event_id IS NULL OR p_revision_id=p_platform_event_id OR p_revision_id=p_audit_event_id OR p_platform_event_id=p_audit_event_id OR lower(p_revision_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR lower(p_platform_event_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR lower(p_audit_event_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_SYNTHETIC_OR_UUID_REQUIRED'; END IF;
  IF p_publish_reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' OR btrim(p_release_condition_code)='' OR p_source_reference_hash !~ '^[0-9a-f]{64}$' OR p_canonical_payload_hash !~ '^[0-9a-f]{64}$' OR p_primary_synthetic_evidence_replay_hash !~ '^[0-9a-f]{64}$' OR p_secondary_synthetic_confirmation_replay_hash !~ '^[0-9a-f]{64}$' OR p_primary_synthetic_evidence_replay_hash=p_secondary_synthetic_confirmation_replay_hash OR p_primary_asserted_at IS NULL OR p_secondary_asserted_at IS NULL OR p_primary_asserted_at>v_now+interval '5 minutes' OR p_secondary_asserted_at>v_now+interval '5 minutes' OR p_primary_asserted_at<v_now-interval '1 day' OR p_secondary_asserted_at<v_now-interval '1 day' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_PUBLISH_INPUT_INVALID'; END IF;
  PERFORM pg_advisory_xact_lock(20260930,3);
  IF EXISTS (SELECT 1 FROM freebyrd_platform_control.platform_restriction_event e WHERE e.tenant_id=v_tenant AND (e.evidence_reference_hash IN (p_primary_synthetic_evidence_replay_hash,p_secondary_synthetic_confirmation_replay_hash) OR e.secondary_confirmation_hash IN (p_primary_synthetic_evidence_replay_hash,p_secondary_synthetic_confirmation_replay_hash))) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_REPLAY_REUSED'; END IF;
  v_old_tenant:=current_setting('app.tenant_id',true); v_old_principal:=current_setting('app.principal_id',true); v_old_location:=current_setting('app.location_id',true); v_old_correlation:=current_setting('app.correlation_id',true);
  BEGIN
    PERFORM set_config('app.tenant_id',v_tenant::text,true); PERFORM set_config('app.location_id','',true); PERFORM set_config('app.principal_id',p_actor_principal_id::text,true);
    PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(v_tenant,NULL,p_actor_principal_id);
    PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(v_tenant,p_actor_assignment_id,p_actor_principal_id,'PLATFORM_RESTRICTION_OWNER');
    PERFORM set_config('app.correlation_id',p_correlation_id::text,true);
    SELECT * INTO v_read FROM freebyrd_platform_control.read_current_platform_restriction_v1();
    IF v_read.state NOT IN ('KNOWN_UNRESTRICTED','RELEASED') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_PUBLISH_PRESTATE_RESTRICTIVE'; END IF;
    v_epoch:=v_read.restriction_epoch+1;
    v_payload:=encode(public.digest('v1|PUBLISHED|'||lower(p_revision_id::text)||'|'||lower(p_platform_event_id::text)||'|'||lower(p_audit_event_id::text)||'|'||v_epoch::text||'|'||lower(p_actor_principal_id::text)||'|'||lower(p_actor_assignment_id::text)||'|'||lower(p_correlation_id::text)||'|'||p_publish_reason_code||'|'||p_source_reference_hash||'|'||p_release_condition_code||'|'||p_canonical_payload_hash||'|'||p_primary_synthetic_evidence_replay_hash||'|'||to_char(p_primary_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||p_secondary_synthetic_confirmation_replay_hash||'|'||to_char(p_secondary_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'sha256'),'hex');
    INSERT INTO freebyrd_platform_control.platform_restriction_revision(platform_restriction_revision_id,tenant_id,restriction_category,restriction_reason_code,source_reference_hash,release_condition_code,restriction_epoch,revision_number,created_by_principal_id,created_by_assignment_id,canonical_payload_hash,effective_from,schema_version) VALUES(p_revision_id,v_tenant,'ALL_F2_CONTROLLED_ACTIONS',p_publish_reason_code,p_source_reference_hash,p_release_condition_code,v_epoch,v_epoch,p_actor_principal_id,p_actor_assignment_id,p_canonical_payload_hash,clock_timestamp(),1);
    INSERT INTO freebyrd_platform_control.platform_restriction_event(platform_restriction_event_id,tenant_id,platform_restriction_revision_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,secondary_confirmation_hash,event_payload_hash,schema_version) VALUES(p_platform_event_id,v_tenant,p_revision_id,1,'PUBLISHED',p_actor_principal_id,p_actor_assignment_id,p_publish_reason_code,p_primary_synthetic_evidence_replay_hash,p_secondary_synthetic_confirmation_replay_hash,v_payload,1);
    PERFORM freebyrd_evidence_audit.append_audit_event(p_audit_event_id,v_tenant,NULL,p_actor_principal_id,'SYNTHETIC_TEST','PLATFORM_RESTRICTION',p_platform_event_id,'UNIT3_PLATFORM_RESTRICTION_PUBLISHED','SYNTHETIC_ONLY',p_correlation_id,NULL,NULL,v_payload);
    SELECT * INTO v_read FROM freebyrd_platform_control.read_current_platform_restriction_v1();
    PERFORM set_config('app.tenant_id',v_old_tenant,true); PERFORM set_config('app.principal_id',v_old_principal,true); PERFORM set_config('app.location_id',v_old_location,true); PERFORM set_config('app.correlation_id',v_old_correlation,true);
    RETURN QUERY SELECT v_read.restriction_epoch,v_read.state,v_read.state_reference_hash,v_now;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.tenant_id',v_old_tenant,true); PERFORM set_config('app.principal_id',v_old_principal,true); PERFORM set_config('app.location_id',v_old_location,true); PERFORM set_config('app.correlation_id',v_old_correlation,true); RAISE;
  END;
END $$;

CREATE OR REPLACE FUNCTION freebyrd_platform_control.release_platform_restriction_v1(
  p_operation text,p_platform_event_id uuid,p_audit_event_id uuid,p_actor_principal_id uuid,p_actor_assignment_id uuid,p_correlation_id uuid,p_release_reason_code text,p_synthetic_evidence_replay_hash text,p_asserted_at timestamptz,p_synthetic_confirmation_replay_hash text,p_confirmation_asserted_at timestamptz,p_is_synthetic_assertion boolean
) RETURNS TABLE(restriction_epoch bigint,state text,state_reference_hash text,recorded_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_platform_control,freebyrd_configuration_authority,freebyrd_canonical_lifecycle,freebyrd_evidence_audit,pg_temp
AS $$
DECLARE v_tenant constant uuid:='3d8ac166-396d-461b-96f2-91624368f0e6'; v_read record; v_revision record; v_request record; v_sequence bigint; v_type text; v_payload text; v_old_tenant text; v_old_principal text; v_old_location text; v_old_correlation text; v_now timestamptz:=clock_timestamp();
BEGIN
  IF NOT p_is_synthetic_assertion OR p_operation NOT IN ('REQUEST','CONFIRM') OR p_platform_event_id IS NULL OR p_audit_event_id IS NULL OR p_platform_event_id=p_audit_event_id OR lower(p_platform_event_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR lower(p_audit_event_id::text) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR p_release_reason_code !~ '^[A-Z][A-Z0-9_]{2,63}$' OR p_synthetic_evidence_replay_hash !~ '^[0-9a-f]{64}$' OR p_asserted_at IS NULL OR p_asserted_at>v_now+interval '5 minutes' OR p_asserted_at<v_now-interval '1 day' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_RELEASE_INPUT_INVALID'; END IF;
  IF (p_operation='REQUEST' AND (p_synthetic_confirmation_replay_hash IS NOT NULL OR p_confirmation_asserted_at IS NOT NULL)) OR (p_operation='CONFIRM' AND (p_synthetic_confirmation_replay_hash IS NULL OR p_synthetic_confirmation_replay_hash !~ '^[0-9a-f]{64}$' OR p_synthetic_confirmation_replay_hash=p_synthetic_evidence_replay_hash OR p_confirmation_asserted_at IS NULL OR p_confirmation_asserted_at>v_now+interval '5 minutes' OR p_confirmation_asserted_at<v_now-interval '1 day')) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_RELEASE_CONFIRMATION_BRANCH_INVALID'; END IF;
  PERFORM pg_advisory_xact_lock(20260930,3);
  IF EXISTS (SELECT 1 FROM freebyrd_platform_control.platform_restriction_event e WHERE e.tenant_id=v_tenant AND (e.evidence_reference_hash=p_synthetic_evidence_replay_hash OR e.secondary_confirmation_hash=p_synthetic_evidence_replay_hash OR (p_synthetic_confirmation_replay_hash IS NOT NULL AND (e.evidence_reference_hash=p_synthetic_confirmation_replay_hash OR e.secondary_confirmation_hash=p_synthetic_confirmation_replay_hash)))) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_REPLAY_REUSED'; END IF;
  v_old_tenant:=current_setting('app.tenant_id',true); v_old_principal:=current_setting('app.principal_id',true); v_old_location:=current_setting('app.location_id',true); v_old_correlation:=current_setting('app.correlation_id',true);
  BEGIN
    PERFORM set_config('app.tenant_id',v_tenant::text,true); PERFORM set_config('app.location_id','',true); PERFORM set_config('app.principal_id',p_actor_principal_id::text,true);
    PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(v_tenant,NULL,p_actor_principal_id);
    PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(v_tenant,p_actor_assignment_id,p_actor_principal_id,'PLATFORM_RESTRICTION_OWNER');
    PERFORM set_config('app.correlation_id',p_correlation_id::text,true);
    SELECT * INTO v_read FROM freebyrd_platform_control.read_current_platform_restriction_v1();
    IF v_read.state<>'ACTIVE' THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_RELEASE_PRESTATE_RESTRICTIVE'; END IF;
    SELECT * INTO v_revision FROM freebyrd_platform_control.platform_restriction_revision ORDER BY restriction_epoch DESC LIMIT 1;
    SELECT COALESCE(max(event_sequence),0)+1 INTO v_sequence FROM freebyrd_platform_control.platform_restriction_event WHERE tenant_id=v_tenant AND platform_restriction_revision_id=v_revision.platform_restriction_revision_id;
    IF (p_operation='REQUEST' AND v_sequence<>2) OR (p_operation='CONFIRM' AND v_sequence<>3) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_RELEASE_SEQUENCE_INVALID'; END IF;
    IF p_operation='CONFIRM' THEN SELECT * INTO v_request FROM freebyrd_platform_control.platform_restriction_event WHERE tenant_id=v_tenant AND platform_restriction_revision_id=v_revision.platform_restriction_revision_id AND event_sequence=2; IF NOT FOUND OR v_request.event_type<>'RELEASE_REQUESTED' OR v_request.actor_principal_id IS DISTINCT FROM p_actor_principal_id OR v_request.actor_assignment_id IS DISTINCT FROM p_actor_assignment_id THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_PLATFORM_RELEASE_OWNER_MISMATCH'; END IF; END IF;
    v_type:=CASE WHEN p_operation='REQUEST' THEN 'RELEASE_REQUESTED' ELSE 'RELEASE_CONFIRMED' END;
    v_payload:=encode(public.digest('v1|'||v_type||'|'||lower(p_platform_event_id::text)||'|'||lower(p_audit_event_id::text)||'|'||v_revision.restriction_epoch::text||'|'||lower(p_actor_principal_id::text)||'|'||lower(p_actor_assignment_id::text)||'|'||lower(p_correlation_id::text)||'|'||p_release_reason_code||'|'||p_synthetic_evidence_replay_hash||'|'||to_char(p_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||COALESCE(p_synthetic_confirmation_replay_hash,'')||'|'||COALESCE(to_char(p_confirmation_asserted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),''),'sha256'),'hex');
    INSERT INTO freebyrd_platform_control.platform_restriction_event(platform_restriction_event_id,tenant_id,platform_restriction_revision_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,secondary_confirmation_hash,event_payload_hash,schema_version) VALUES(p_platform_event_id,v_tenant,v_revision.platform_restriction_revision_id,v_sequence,v_type,p_actor_principal_id,p_actor_assignment_id,p_release_reason_code,p_synthetic_evidence_replay_hash,p_synthetic_confirmation_replay_hash,v_payload,1);
    PERFORM freebyrd_evidence_audit.append_audit_event(p_audit_event_id,v_tenant,NULL,p_actor_principal_id,'SYNTHETIC_TEST','PLATFORM_RESTRICTION',p_platform_event_id,CASE WHEN p_operation='REQUEST' THEN 'UNIT3_PLATFORM_RESTRICTION_RELEASE_REQUESTED' ELSE 'UNIT3_PLATFORM_RESTRICTION_RELEASE_CONFIRMED' END,'SYNTHETIC_ONLY',p_correlation_id,NULL,NULL,v_payload);
    SELECT * INTO v_read FROM freebyrd_platform_control.read_current_platform_restriction_v1();
    PERFORM set_config('app.tenant_id',v_old_tenant,true); PERFORM set_config('app.principal_id',v_old_principal,true); PERFORM set_config('app.location_id',v_old_location,true); PERFORM set_config('app.correlation_id',v_old_correlation,true);
    RETURN QUERY SELECT v_read.restriction_epoch,v_read.state,v_read.state_reference_hash,v_now;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.tenant_id',v_old_tenant,true); PERFORM set_config('app.principal_id',v_old_principal,true); PERFORM set_config('app.location_id',v_old_location,true); PERFORM set_config('app.correlation_id',v_old_correlation,true); RAISE;
  END;
END $$;
REVOKE ALL ON FUNCTION freebyrd_platform_control.publish_platform_restriction_v1(uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz,text,timestamptz,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_platform_control.release_platform_restriction_v1(text,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,text,timestamptz,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_platform_control.publish_platform_restriction_v1(uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz,text,timestamptz,boolean) TO fb_platform_control_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_platform_control.release_platform_restriction_v1(text,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,text,timestamptz,boolean) TO fb_platform_control_runtime;
COMMENT ON FUNCTION freebyrd_platform_control.publish_platform_restriction_v1(uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz,text,timestamptz,boolean) IS 'Unit 3 local/synthetic-only deny-overlay publish mutator; non-synthetic authority fails closed and no customer state is mutated.';
COMMENT ON FUNCTION freebyrd_platform_control.release_platform_restriction_v1(text,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,text,timestamptz,boolean) IS 'Unit 3 local/synthetic-only same-owner release request/confirmation mutator; F-09 overlay release only.';
RESET ROLE;
SET ROLE fb_migration;
INSERT INTO freebyrd_control.unit3_migration_metadata(migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner) VALUES ('202609300106','platform-control','Local/synthetic-only platform restriction publish/release mutators, replay indexes and atomic audit binding.',1,'Add exact two-function mutator surface after M104/M105.','Shared transaction advisory lock serializes platform state in disposable synthetic database.','Non-synthetic fails closed; no customer mutation, F2 effect, provider or action path.','Discard synthetic database and reapply ordered migrations.','db/verification/unit3-verification.sql#platform-mutators','Backend Architecture & Coder-Package Lead');
RESET ROLE;
