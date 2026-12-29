-- up migration
-- unit3_control: module_owner=policy-action; schema_version=1; purpose=deterministic restrictive no-effect policy decision persistence.
-- unit3_control: forward_plan=positive F2 requires separately approved current certification/health producer.
-- unit3_control: compatibility=no reservation, provider, queue, outbox, customer action or activation.

SET ROLE fb_migration;
GRANT USAGE ON SCHEMA freebyrd_policy_action TO fb_api_runtime;
GRANT USAGE ON SCHEMA freebyrd_configuration_authority,freebyrd_platform_control,freebyrd_canonical_lifecycle TO fb_policy_action_definer;
SET ROLE fb_configuration_authority_definer;
GRANT SELECT,REFERENCES ON TABLE freebyrd_configuration_authority.configuration_revision,freebyrd_configuration_authority.configuration_state_event TO fb_policy_action_definer;
GRANT REFERENCES (tenant_id, authority_assignment_id, principal_id) ON TABLE freebyrd_configuration_authority.authority_assignment TO fb_policy_action_definer;
CREATE POLICY policy_action_configuration_tenant_scope_read ON freebyrd_configuration_authority.configuration_revision FOR SELECT TO fb_policy_action_definer USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id()));
CREATE POLICY policy_action_configuration_state_tenant_scope_read ON freebyrd_configuration_authority.configuration_state_event FOR SELECT TO fb_policy_action_definer USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id()));
GRANT EXECUTE ON FUNCTION freebyrd_configuration_authority.assert_active_assignment_v1(uuid,uuid,uuid,text) TO fb_policy_action_definer;
RESET ROLE;
SET ROLE fb_canonical_lifecycle_definer;
GRANT EXECUTE ON FUNCTION freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(uuid,uuid,uuid) TO fb_policy_action_definer;
RESET ROLE;
SET ROLE fb_platform_control_definer;
GRANT EXECUTE ON FUNCTION freebyrd_platform_control.read_current_platform_restriction_v1() TO fb_policy_action_definer;
RESET ROLE;
SET ROLE fb_policy_action_definer;
CREATE TABLE freebyrd_policy_action.policy_decision (
  policy_decision_id uuid PRIMARY KEY, tenant_id uuid NOT NULL, location_id uuid NULL,
  scope_kind text NOT NULL CHECK(scope_kind IN('TENANT','LOCATION')), scope_location_key uuid NOT NULL,
  correlation_id uuid NOT NULL, causation_id uuid NULL, evaluation_idempotency_key uuid NOT NULL,
  request_principal_id uuid NOT NULL, input_snapshot_hash text NOT NULL CHECK(input_snapshot_hash ~ '^[0-9a-f]{64}$'),
  configuration_revision_id uuid NULL, configuration_state_event_id uuid NULL, authority_assignment_id uuid NULL,
  platform_restriction_epoch bigint NOT NULL CHECK(platform_restriction_epoch>=0), platform_restriction_reference_hash text NOT NULL CHECK(platform_restriction_reference_hash ~ '^[0-9a-f]{64}$'),
  capability_status text NOT NULL, approval_case_status text NOT NULL,
  decision_class text NOT NULL CHECK(decision_class IN('F0_ONLY','REQUIRE_F1','ALLOW_F2','RED_ROUTE','DENY')),
  is_synthetic boolean NOT NULL DEFAULT false, reason_vector_hash text NOT NULL CHECK(reason_vector_hash ~ '^[0-9a-f]{64}$'), canonical_payload_hash text NOT NULL CHECK(canonical_payload_hash ~ '^[0-9a-f]{64}$'), schema_version integer NOT NULL DEFAULT 1, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT policy_decision_scope_shape CHECK((scope_kind='TENANT' AND location_id IS NULL) OR (scope_kind='LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT policy_decision_scope_location_key_ck CHECK(scope_location_key=COALESCE(location_id,'00000000-0000-0000-0000-000000000000'::uuid)),
  CONSTRAINT policy_decision_request_principal_fk FOREIGN KEY(tenant_id,request_principal_id) REFERENCES freebyrd_identity_scope.principal(tenant_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT policy_decision_request_assignment_principal_fk FOREIGN KEY(tenant_id,authority_assignment_id,request_principal_id) REFERENCES freebyrd_configuration_authority.authority_assignment(tenant_id,authority_assignment_id,principal_id) ON DELETE RESTRICT,
  CONSTRAINT policy_decision_scope_revision_fk FOREIGN KEY(tenant_id,scope_kind,scope_location_key,configuration_revision_id) REFERENCES freebyrd_configuration_authority.configuration_revision(tenant_id,scope_kind,scope_location_key,configuration_revision_id) ON DELETE RESTRICT,
  CONSTRAINT policy_decision_state_scope_revision_fk FOREIGN KEY(tenant_id,scope_kind,scope_location_key,configuration_revision_id,configuration_state_event_id) REFERENCES freebyrd_configuration_authority.configuration_state_event(tenant_id,scope_kind,scope_location_key,configuration_revision_id,configuration_state_event_id) ON DELETE RESTRICT,
  CONSTRAINT policy_decision_configuration_pair_ck CHECK((configuration_revision_id IS NULL)=(configuration_state_event_id IS NULL)),
  CONSTRAINT policy_decision_allow_forbidden_ck CHECK(decision_class <> 'ALLOW_F2'),
  CONSTRAINT policy_decision_tenant_decision_unique UNIQUE(tenant_id,policy_decision_id), CONSTRAINT policy_decision_idempotency_unique UNIQUE(tenant_id,evaluation_idempotency_key)
);
CREATE INDEX policy_decision_determinism_lookup_idx ON freebyrd_policy_action.policy_decision(tenant_id,scope_kind,scope_location_key,input_snapshot_hash,configuration_revision_id,platform_restriction_epoch);
ALTER TABLE freebyrd_policy_action.policy_decision ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_policy_action.policy_decision FORCE ROW LEVEL SECURITY;
CREATE POLICY policy_action_owner_all ON freebyrd_policy_action.policy_decision TO fb_policy_action_definer USING(tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id())) WITH CHECK(tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (scope_kind='TENANT' OR scope_location_key=freebyrd_control.optional_location_id()));
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_policy_action FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_policy_action FROM fb_api_runtime,fb_worker_runtime,fb_provider_action_runtime,fb_verification,fb_platform_control_runtime,fb_pre_scope_diagnostic_runtime,fb_pre_scope_retention_runtime;

CREATE OR REPLACE FUNCTION freebyrd_policy_action.persist_policy_decision_with_audit_v1(
  p_policy_decision_id uuid,p_audit_event_id uuid,p_tenant_id uuid,p_location_id uuid,p_correlation_id uuid,p_causation_id uuid,p_evaluation_idempotency_key uuid,p_request_principal_id uuid,p_authority_assignment_id uuid,p_input_snapshot_hash text,p_configuration_revision_id uuid,p_configuration_state_event_id uuid,p_capability_status text,p_approval_case_status text,p_candidate_decision_class text,p_is_synthetic boolean,p_reason_vector_hash text
) RETURNS TABLE(policy_decision_id uuid,decision_class text,platform_restriction_epoch bigint,platform_restriction_reference_hash text,recorded_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog,freebyrd_policy_action,freebyrd_configuration_authority,freebyrd_platform_control,freebyrd_canonical_lifecycle,freebyrd_control,freebyrd_evidence_audit,pg_temp
AS $$
DECLARE
  v_scope_kind text;
  v_scope_key uuid;
  v_existing record;
  v_revision record;
  v_state record;
  v_latest record;
  v_port record;
  v_result text;
  v_payload text;
  v_recorded timestamptz;
  v_now timestamptz:=clock_timestamp();
  v_configuration_valid boolean:=false;
  v_checkpoint_valid boolean:=false;
BEGIN
  IF p_is_synthetic IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_POLICY_SYNTHETIC_ASSERTION_REQUIRED'; END IF;
  IF p_policy_decision_id IS NULL OR p_audit_event_id IS NULL OR p_policy_decision_id=p_audit_event_id
     OR p_input_snapshot_hash !~ '^[0-9a-f]{64}$' OR p_reason_vector_hash !~ '^[0-9a-f]{64}$'
     OR p_candidate_decision_class NOT IN('F0_ONLY','REQUIRE_F1','ALLOW_F2','RED_ROUTE','DENY')
     OR p_capability_status NOT IN('F0_ONLY','REQUIRE_F1','RED','DENY','UNKNOWN','MISSING','STALE')
     OR p_approval_case_status NOT IN('NONE','REQUIRE_F1','RED','DENY','UNKNOWN','MISSING','STALE')
  THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_POLICY_INPUT_INVALID'; END IF;
  IF p_tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id') OR p_location_id IS DISTINCT FROM freebyrd_control.optional_location_id() OR p_request_principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id') OR p_correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_POLICY_CONTEXT_INVALID'; END IF;
  IF (p_configuration_revision_id IS NULL) <> (p_configuration_state_event_id IS NULL) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_POLICY_CONFIGURATION_PAIR_INVALID'; END IF;
  v_scope_kind:=CASE WHEN p_location_id IS NULL THEN 'TENANT' ELSE 'LOCATION' END;
  v_scope_key:=COALESCE(p_location_id,'00000000-0000-0000-0000-000000000000'::uuid);
  PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_tenant_id,p_location_id,p_request_principal_id);
  SELECT * INTO v_port FROM freebyrd_platform_control.read_current_platform_restriction_v1();
  IF p_authority_assignment_id IS NOT NULL THEN PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(p_tenant_id,p_authority_assignment_id,p_request_principal_id,'OWNER_EFFECTIVE_STATE'); END IF;
  IF p_configuration_revision_id IS NOT NULL THEN
    SELECT * INTO v_revision FROM freebyrd_configuration_authority.configuration_revision
      WHERE tenant_id=p_tenant_id AND scope_kind=v_scope_kind AND scope_location_key=v_scope_key AND configuration_revision_id=p_configuration_revision_id;
    IF FOUND THEN
      SELECT * INTO v_state FROM freebyrd_configuration_authority.configuration_state_event
        WHERE tenant_id=p_tenant_id AND scope_kind=v_scope_kind AND scope_location_key=v_scope_key AND configuration_revision_id=p_configuration_revision_id AND configuration_state_event_id=p_configuration_state_event_id;
      IF FOUND THEN
        SELECT * INTO v_latest FROM freebyrd_configuration_authority.configuration_state_event
          WHERE tenant_id=p_tenant_id AND scope_kind=v_scope_kind AND scope_location_key=v_scope_key AND configuration_revision_id=p_configuration_revision_id
          ORDER BY event_sequence DESC LIMIT 1;
        IF FOUND AND v_latest.configuration_state_event_id=p_configuration_state_event_id
           AND v_state.to_state IN ('DRAFT','PENDING_OWNER_APPROVAL','ACTIVE')
           AND (v_revision.effective_from IS NULL OR v_revision.effective_from<=v_now)
           AND (v_revision.effective_until IS NULL OR v_revision.effective_until>v_now)
        THEN
          v_configuration_valid:=true;
          IF v_port.state IN ('KNOWN_UNRESTRICTED','RELEASED')
             AND v_revision.platform_control_epoch_at_draft=v_port.restriction_epoch
             AND v_revision.platform_control_state_at_draft=v_port.state
             AND v_revision.platform_control_reference_hash_at_draft=v_port.state_reference_hash
             AND (v_state.to_state<>'ACTIVE' OR (v_state.platform_control_epoch_at_active=v_port.restriction_epoch AND v_state.platform_control_state_at_active=v_port.state AND v_state.platform_control_reference_hash_at_active=v_port.state_reference_hash))
          THEN v_checkpoint_valid:=true; END IF;
        END IF;
      END IF;
    END IF;
  END IF;
  IF v_port.state='UNKNOWN' OR NOT v_configuration_valid OR NOT v_checkpoint_valid THEN v_result:='DENY';
  ELSIF p_capability_status='RED' OR p_approval_case_status='RED' THEN v_result:='RED_ROUTE';
  ELSIF p_capability_status='REQUIRE_F1' OR p_approval_case_status='REQUIRE_F1' THEN v_result:='REQUIRE_F1';
  ELSIF p_capability_status IN('F0_ONLY','UNKNOWN','MISSING','STALE') OR p_approval_case_status IN('UNKNOWN','MISSING','STALE') THEN v_result:='F0_ONLY';
  ELSE v_result:='DENY'; END IF;
  IF p_candidate_decision_class IS DISTINCT FROM v_result THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_POLICY_CANDIDATE_MISMATCH'; END IF;
  SELECT * INTO v_existing FROM freebyrd_policy_action.policy_decision WHERE tenant_id=p_tenant_id AND evaluation_idempotency_key=p_evaluation_idempotency_key;
  IF FOUND THEN
    IF v_existing.correlation_id=p_correlation_id AND v_existing.request_principal_id=p_request_principal_id AND v_existing.location_id IS NOT DISTINCT FROM p_location_id AND v_existing.input_snapshot_hash=p_input_snapshot_hash AND v_existing.configuration_revision_id IS NOT DISTINCT FROM p_configuration_revision_id AND v_existing.configuration_state_event_id IS NOT DISTINCT FROM p_configuration_state_event_id AND v_existing.authority_assignment_id IS NOT DISTINCT FROM p_authority_assignment_id AND v_existing.platform_restriction_epoch=v_port.restriction_epoch AND v_existing.platform_restriction_reference_hash=COALESCE(v_port.state_reference_hash,encode(public.digest('v1|platform|UNKNOWN','sha256'),'hex')) AND v_existing.capability_status=p_capability_status AND v_existing.approval_case_status=p_approval_case_status AND v_existing.decision_class=v_result AND v_existing.reason_vector_hash=p_reason_vector_hash AND v_existing.is_synthetic=p_is_synthetic THEN RETURN QUERY SELECT v_existing.policy_decision_id,v_existing.decision_class,v_existing.platform_restriction_epoch,v_existing.platform_restriction_reference_hash,v_existing.recorded_at; RETURN; END IF;
    RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='FB_POLICY_IDEMPOTENCY_CONFLICT';
  END IF;
  v_payload:=encode(public.digest('v1|POLICY|'||lower(p_policy_decision_id::text)||'|'||lower(p_audit_event_id::text)||'|'||lower(p_tenant_id::text)||'|'||lower(p_correlation_id::text)||'|'||p_input_snapshot_hash||'|'||COALESCE(lower(p_configuration_revision_id::text),'')||'|'||COALESCE(lower(p_configuration_state_event_id::text),'')||'|'||v_port.restriction_epoch::text||'|'||COALESCE(v_port.state_reference_hash,'')||'|'||p_capability_status||'|'||p_approval_case_status||'|'||v_result||'|'||p_reason_vector_hash,'sha256'),'hex');
  INSERT INTO freebyrd_policy_action.policy_decision AS policy_row(policy_decision_id,tenant_id,location_id,scope_kind,scope_location_key,correlation_id,causation_id,evaluation_idempotency_key,request_principal_id,input_snapshot_hash,configuration_revision_id,configuration_state_event_id,authority_assignment_id,platform_restriction_epoch,platform_restriction_reference_hash,capability_status,approval_case_status,decision_class,is_synthetic,reason_vector_hash,canonical_payload_hash,schema_version) VALUES(p_policy_decision_id,p_tenant_id,p_location_id,v_scope_kind,v_scope_key,p_correlation_id,p_causation_id,p_evaluation_idempotency_key,p_request_principal_id,p_input_snapshot_hash,p_configuration_revision_id,p_configuration_state_event_id,p_authority_assignment_id,v_port.restriction_epoch,COALESCE(v_port.state_reference_hash,encode(public.digest('v1|platform|UNKNOWN','sha256'),'hex')),p_capability_status,p_approval_case_status,v_result,p_is_synthetic,p_reason_vector_hash,v_payload,1)
  RETURNING policy_row.recorded_at INTO v_recorded;
  PERFORM freebyrd_evidence_audit.append_audit_event(p_audit_event_id,p_tenant_id,p_location_id,p_request_principal_id,'SYNTHETIC_TEST','POLICY_DECISION',p_policy_decision_id,'UNIT3_POLICY_EVALUATED',v_result,p_correlation_id,p_causation_id,p_evaluation_idempotency_key::text,v_payload);
  RETURN QUERY SELECT p_policy_decision_id,v_result,v_port.restriction_epoch,COALESCE(v_port.state_reference_hash,encode(public.digest('v1|platform|UNKNOWN','sha256'),'hex')),v_recorded;
END $$;
REVOKE ALL ON FUNCTION freebyrd_policy_action.persist_policy_decision_with_audit_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,uuid,text,text,text,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_policy_action.persist_policy_decision_with_audit_v1(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,uuid,text,text,text,boolean,text) TO fb_api_runtime;
RESET ROLE;
SET ROLE fb_migration;
INSERT INTO freebyrd_control.unit3_migration_metadata(migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner) VALUES ('202609300105','policy-action','Deterministic restrictive policy decision persistence and frozen audit append.',1,'Positive F2 needs separately approved trusted health/certification producer.','Shared platform read lock retained through decision/audit transaction.','No action, provider, reservation, outbox or activation.','Discard synthetic database and reapply ordered migrations.','db/verification/unit3-verification.sql#policy-action','Backend Architecture & Coder-Package Lead');
RESET ROLE;
