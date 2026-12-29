-- up migration
-- unit4_control: migration_id=202610010205; module_owner=action-ledger-delivery; schema_version=1; purpose=exact U4 role/ACL, seven SECURITY DEFINER ports and catalog assertions.
-- unit4_control: forward_plan=grant the Rev-5 D1 predecessor surface (three setting-only freebyrd_control helpers, append_audit_event, reserve_synthetic_action; schema USAGE only; no grant option), U4 relation/type privileges, temporary CREATE for final-owner function creation by SET ROLE, then revoke CREATE and assert the catalog.
-- unit4_control: lock_availability=short catalog locks in an empty disposable synthetic database only.
-- unit4_control: compatibility=the only frozen-object deltas are the Rev-5 D1 EXECUTE/USAGE grants to fb_action_ledger_delivery_definer (work order §8.1 reservation grant included); D2 is M107; no table-backed scope helper EXECUTE, predecessor-table SELECT, Unit 2/3 DML, ownership, CREATE or grant option.
-- unit4_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit4_control: local_recovery=discard synthetic database and reapply Unit 2, Unit 3, M107, then M201-M205.
-- unit4_control: validation=db/verification/unit4-verification.sql#acl-ports; recovery_owner=Backend Architecture & Coder-Package Lead.

SET ROLE fb_migration;
-- Rev-5 §3.2.1 item 3 — complete minimal D1 predecessor surface (no grant option).
GRANT USAGE ON SCHEMA freebyrd_action_ledger_delivery, freebyrd_control, freebyrd_evidence_audit TO fb_action_ledger_delivery_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(),
  freebyrd_control.assert_scope_context(text) TO fb_action_ledger_delivery_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text) TO fb_action_ledger_delivery_definer;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.reserve_synthetic_action(uuid,uuid,text,uuid,text,uuid,text,text,text,uuid,uuid,uuid,text,text) TO fb_action_ledger_delivery_definer;

-- Rev-5 §3.2.1 item 4 — U4-owned relation access for the definer only.
GRANT SELECT, INSERT ON TABLE
  freebyrd_action_ledger_delivery.controlled_action,
  freebyrd_action_ledger_delivery.action_intent_snapshot,
  freebyrd_action_ledger_delivery.action_intent_subject,
  freebyrd_action_ledger_delivery.action_bound_parameter,
  freebyrd_action_ledger_delivery.action_outcome_plan_snapshot,
  freebyrd_action_ledger_delivery.action_state_transition,
  freebyrd_action_ledger_delivery.action_execution_recheck,
  freebyrd_action_ledger_delivery.action_consumer_inbox,
  freebyrd_action_ledger_delivery.action_delivery_attempt,
  freebyrd_action_ledger_delivery.action_replay_reference,
  freebyrd_action_ledger_delivery.action_execution_receipt,
  freebyrd_action_ledger_delivery.action_execution_result,
  freebyrd_action_ledger_delivery.action_reconciliation_request,
  freebyrd_action_ledger_delivery.action_reconciliation_event,
  freebyrd_action_ledger_delivery.action_verification_handoff
  TO fb_action_ledger_delivery_definer;
GRANT SELECT, INSERT, UPDATE ON TABLE
  freebyrd_action_ledger_delivery.action_state_current,
  freebyrd_action_ledger_delivery.action_delivery_claim,
  freebyrd_action_ledger_delivery.action_consumer_checkpoint
  TO fb_action_ledger_delivery_definer;
GRANT SELECT ON TABLE freebyrd_action_ledger_delivery.action_state_catalog, freebyrd_action_ledger_delivery.action_local_simulator_fixture,
  freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation TO fb_action_ledger_delivery_definer;

-- Type USAGE: the definer for all U4 types; each runtime only for its own port request type(s).
GRANT USAGE ON TYPE
  freebyrd_action_ledger_delivery.fb_u4_action_subject_v1, freebyrd_action_ledger_delivery.fb_u4_bound_parameter_v1,
  freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1, freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1,
  freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1, freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1,
  freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1, freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1,
  freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1
  TO fb_action_ledger_delivery_definer;
GRANT USAGE ON TYPE freebyrd_action_ledger_delivery.fb_u4_action_subject_v1, freebyrd_action_ledger_delivery.fb_u4_bound_parameter_v1,
  freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1 TO fb_api_runtime;
GRANT USAGE ON TYPE freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1,
  freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1 TO fb_worker_runtime;
GRANT USAGE ON TYPE freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1,
  freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1 TO fb_provider_action_runtime;
GRANT USAGE ON TYPE freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1,
  freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1 TO fb_verification;

-- Temporary CREATE so the definer creates its functions as their final owner (revoked below).
GRANT CREATE ON SCHEMA freebyrd_action_ledger_delivery TO fb_action_ledger_delivery_definer;
RESET ROLE;

SET ROLE fb_action_ledger_delivery_definer;

-- 1. API runtime: accept one complete typed ActionIntent; one atomic Unit 2 reservation/audit/outbox + U4 lineage + inbox.
CREATE FUNCTION freebyrd_action_ledger_delivery.accept_authorized_action_intent_v1(
  p_intent freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1
) RETURNS TABLE(action_id uuid, action_reservation_id uuid, classification text, state text, duplicate_provenance_ref text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_cap_digest text := encode(sha256(convert_to('freebyrd.u4.local-simulator.capability-profile/1','UTF8')),'hex');
  v_recheck_digest text := encode(sha256(convert_to('freebyrd.u4.local-simulator.recheck-profile/1','UTF8')),'hex');
  v_parts text[];
  v_part text;
  v_canonical text;
  v_digest text;
  v_subject freebyrd_action_ledger_delivery.fb_u4_action_subject_v1;
  v_param freebyrd_action_ledger_delivery.fb_u4_bound_parameter_v1;
  v_i integer := 0;
  v_codes text[] := ARRAY[]::text[];
  v_identities text[] := ARRAY[]::text[];
  v_kind text;
  v_existing record;
  v_existing_state text;
  v_fact record;
  v_reservation record;
  v_action_id uuid := gen_random_uuid();
  v_audit_id uuid := gen_random_uuid();
  v_transition_id uuid := gen_random_uuid();
  v_lane text;
  v_payload text;
  v_replay_rows integer;
BEGIN
  IF p_intent IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_REQUIRED';
  END IF;
  IF p_intent.contract_version IS DISTINCT FROM 'freebyrd.u4.action-intent/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_CONTRACT_UNSUPPORTED';
  END IF;
  IF p_intent.fallback_reference_hash IS NULL OR p_intent.verification_mode IS NULL
     OR p_intent.stability_reference_hash IS NULL OR p_intent.expected_outcome_code IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_FALLBACK_INCOMPLETE';
  END IF;
  IF num_nulls(p_intent.intent_id, p_intent.tenant_id, p_intent.scope_kind, p_intent.actor_principal_id, p_intent.correlation_id,
       p_intent.action_code, p_intent.capability_code, p_intent.workflow_code, p_intent.purpose_code,
       p_intent.stable_action_key, p_intent.normalized_consequence_key, p_intent.decision_reference_hash,
       p_intent.restriction_reference_hash, p_intent.policy_decision_id, p_intent.configuration_revision_id,
       p_intent.configuration_state_event_id, p_intent.authority_assignment_id, p_intent.authority_reference_hash,
       p_intent.evidence_reference_hash, p_intent.synthetic_capability_reference_hash, p_intent.f_level,
       p_intent.result_classification, p_intent.recipient_reference_hash, p_intent.subjects, p_intent.parameters,
       p_intent.classification_reference_hash, p_intent.capability_profile_code, p_intent.capability_profile_digest,
       p_intent.recheck_profile_digest, p_intent.normalized_consequence_id, p_intent.action_reservation_id,
       p_intent.reservation_audit_event_id, p_intent.canonical_event_id, p_intent.intent_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_INCOMPLETE';
  END IF;
  IF p_intent.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_intent.actor_principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_intent.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_intent.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_intent.scope_kind);
  IF NOT ((p_intent.scope_kind='TENANT' AND p_intent.location_id IS NULL) OR (p_intent.scope_kind='LOCATION' AND p_intent.location_id IS NOT NULL)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_SHAPE_INVALID';
  END IF;
  IF p_intent.action_code NOT IN ('U4_SYNTHETIC_LOCAL_ACTION','U4_SYNTHETIC_LOCAL_FOLLOW_UP')
     OR p_intent.capability_code <> 'U4_LOCAL_SIMULATOR'
     OR p_intent.workflow_code <> 'U4_SYNTHETIC_WORKFLOW'
     OR p_intent.purpose_code <> 'U4_SYNTHETIC_ACCEPTANCE_TEST'
     OR p_intent.f_level <> 'F0'
     OR p_intent.result_classification <> 'SYNTHETIC_LOCAL_ONLY'
     OR p_intent.expected_outcome_code NOT IN ('SUBMISSION_SHAPE','SIMULATED_ACCEPTANCE_SHAPE')
     OR p_intent.verification_mode NOT IN ('VERIFICATION','RECONCILIATION') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_UNSUPPORTED_CODE';
  END IF;
  IF p_intent.stable_action_key !~ '^[A-Za-z0-9._:-]{1,200}$' OR p_intent.normalized_consequence_key !~ '^[A-Za-z0-9._:-]{1,200}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_KEY_INVALID';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[
      p_intent.case_reference_hash, p_intent.event_reference_hash, p_intent.decision_reference_hash,
      p_intent.restriction_reference_hash, p_intent.authority_reference_hash, p_intent.evidence_reference_hash,
      p_intent.synthetic_capability_reference_hash, p_intent.approval_reference_hash, p_intent.cap_reference_hash,
      p_intent.recipient_reference_hash, p_intent.stability_reference_hash, p_intent.fallback_reference_hash,
      p_intent.classification_reference_hash, p_intent.capability_profile_digest, p_intent.recheck_profile_digest,
      p_intent.u6_capability_reference_digest, p_intent.intent_digest]) AS h(v)
    WHERE h.v IS NOT NULL AND h.v !~ '^[0-9a-f]{64}$'
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_HASH_INVALID';
  END IF;
  IF p_intent.capability_profile_code <> 'U4_LOCAL_SIMULATOR_SEALED_V1'
     OR p_intent.capability_profile_digest <> v_cap_digest
     OR p_intent.recheck_profile_digest <> v_recheck_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_CAPABILITY_PROFILE_UNSUPPORTED';
  END IF;
  IF (p_intent.u6_capability_reference_id IS NULL) <> (p_intent.u6_capability_reference_digest IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_U6_REFERENCE_INVALID';
  END IF;
  IF (SELECT count(DISTINCT x.v) FROM unnest(ARRAY[p_intent.intent_id, p_intent.normalized_consequence_id, p_intent.action_reservation_id,
        p_intent.reservation_audit_event_id, p_intent.canonical_event_id]) AS x(v)) <> 5 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_RESERVATION_IDS_INVALID';
  END IF;
  IF array_ndims(p_intent.subjects) IS DISTINCT FROM 1 OR cardinality(p_intent.subjects) NOT BETWEEN 1 AND 16 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_SUBJECT_INVALID';
  END IF;
  FOREACH v_subject IN ARRAY p_intent.subjects LOOP
    v_i := v_i + 1;
    IF v_subject.subject_ordinal IS DISTINCT FROM v_i OR v_subject.subject_type IS DISTINCT FROM 'SYNTHETIC_SUBJECT'
       OR v_subject.subject_id IS NULL OR v_subject.subject_reference_hash IS NULL
       OR v_subject.subject_reference_hash !~ '^[0-9a-f]{64}$'
       OR (v_subject.subject_type || '|' || lower(v_subject.subject_id::text)) = ANY(v_identities) THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_SUBJECT_INVALID';
    END IF;
    v_identities := v_identities || (v_subject.subject_type || '|' || lower(v_subject.subject_id::text));
  END LOOP;
  IF cardinality(p_intent.parameters) > 16 OR (cardinality(p_intent.parameters) > 0 AND array_ndims(p_intent.parameters) <> 1) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_PARAMETER_INVALID';
  END IF;
  FOREACH v_param IN ARRAY p_intent.parameters LOOP
    v_kind := CASE v_param.parameter_code
      WHEN 'SYNTHETIC_LABEL' THEN 'TEXT' WHEN 'SYNTHETIC_REFERENCE' THEN 'UUID' WHEN 'SYNTHETIC_COUNT' THEN 'INTEGER'
      WHEN 'SYNTHETIC_AMOUNT' THEN 'MINOR_AMOUNT' WHEN 'SYNTHETIC_DURATION' THEN 'DURATION'
      WHEN 'SYNTHETIC_USE_COUNT' THEN 'USE_COUNT' WHEN 'SYNTHETIC_FLAG' THEN 'BOOLEAN' END;
    IF v_kind IS NULL OR v_param.value_kind IS DISTINCT FROM v_kind OR v_param.parameter_code = ANY(v_codes)
       OR (
         (v_kind='TEXT' AND v_param.text_value ~ '^[A-Z0-9_]{1,64}$' AND num_nonnulls(v_param.uuid_value,v_param.integer_value,v_param.minor_amount_value,v_param.currency_code,v_param.duration_seconds,v_param.use_count,v_param.boolean_value)=0)
         OR (v_kind='UUID' AND v_param.uuid_value IS NOT NULL AND num_nonnulls(v_param.text_value,v_param.integer_value,v_param.minor_amount_value,v_param.currency_code,v_param.duration_seconds,v_param.use_count,v_param.boolean_value)=0)
         OR (v_kind='INTEGER' AND v_param.integer_value BETWEEN 0 AND 1000000 AND num_nonnulls(v_param.text_value,v_param.uuid_value,v_param.minor_amount_value,v_param.currency_code,v_param.duration_seconds,v_param.use_count,v_param.boolean_value)=0)
         OR (v_kind='MINOR_AMOUNT' AND v_param.minor_amount_value BETWEEN 0 AND 100000000 AND v_param.currency_code ~ '^[A-Z]{3}$' AND num_nonnulls(v_param.text_value,v_param.uuid_value,v_param.integer_value,v_param.duration_seconds,v_param.use_count,v_param.boolean_value)=0)
         OR (v_kind='DURATION' AND v_param.duration_seconds BETWEEN 1 AND 86400 AND num_nonnulls(v_param.text_value,v_param.uuid_value,v_param.integer_value,v_param.minor_amount_value,v_param.currency_code,v_param.use_count,v_param.boolean_value)=0)
         OR (v_kind='USE_COUNT' AND v_param.use_count BETWEEN 1 AND 100 AND num_nonnulls(v_param.text_value,v_param.uuid_value,v_param.integer_value,v_param.minor_amount_value,v_param.currency_code,v_param.duration_seconds,v_param.boolean_value)=0)
         OR (v_kind='BOOLEAN' AND v_param.boolean_value IS NOT NULL AND num_nonnulls(v_param.text_value,v_param.uuid_value,v_param.integer_value,v_param.minor_amount_value,v_param.currency_code,v_param.duration_seconds,v_param.use_count)=0)
       ) IS NOT TRUE THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_PARAMETER_INVALID';
    END IF;
    v_codes := v_codes || v_param.parameter_code;
  END LOOP;

  -- Server-recomputed ordered canonical intent digest (length-prefixed components; NULL is '-1:').
  v_parts := ARRAY[
    p_intent.contract_version, lower(p_intent.intent_id::text), lower(p_intent.tenant_id::text), lower(p_intent.location_id::text),
    p_intent.scope_kind, lower(p_intent.actor_principal_id::text), lower(p_intent.correlation_id::text),
    p_intent.case_reference_hash, p_intent.event_reference_hash, lower(p_intent.causation_id::text),
    p_intent.action_code, p_intent.capability_code, p_intent.workflow_code, p_intent.purpose_code,
    p_intent.stable_action_key, p_intent.normalized_consequence_key, p_intent.decision_reference_hash,
    p_intent.restriction_reference_hash, lower(p_intent.policy_decision_id::text), lower(p_intent.configuration_revision_id::text),
    lower(p_intent.configuration_state_event_id::text), lower(p_intent.authority_assignment_id::text), p_intent.authority_reference_hash,
    p_intent.evidence_reference_hash, p_intent.synthetic_capability_reference_hash, p_intent.f_level, p_intent.result_classification,
    p_intent.approval_reference_hash, p_intent.cap_reference_hash, p_intent.recipient_reference_hash,
    p_intent.expected_outcome_code, p_intent.verification_mode, p_intent.stability_reference_hash, p_intent.fallback_reference_hash,
    p_intent.classification_reference_hash, p_intent.capability_profile_code, p_intent.capability_profile_digest,
    p_intent.recheck_profile_digest, lower(p_intent.u6_capability_reference_id::text), p_intent.u6_capability_reference_digest,
    lower(p_intent.normalized_consequence_id::text), lower(p_intent.action_reservation_id::text),
    lower(p_intent.reservation_audit_event_id::text), lower(p_intent.canonical_event_id::text),
    'subjects', cardinality(p_intent.subjects)::text
  ];
  FOREACH v_subject IN ARRAY p_intent.subjects LOOP
    v_parts := v_parts || ARRAY[v_subject.subject_ordinal::text, v_subject.subject_type, lower(v_subject.subject_id::text), v_subject.subject_reference_hash];
  END LOOP;
  v_parts := v_parts || ARRAY['parameters', cardinality(p_intent.parameters)::text];
  FOREACH v_param IN ARRAY p_intent.parameters LOOP
    v_parts := v_parts || ARRAY[v_param.parameter_code, v_param.value_kind, v_param.text_value, lower(v_param.uuid_value::text),
      v_param.integer_value::text, v_param.minor_amount_value::text, v_param.currency_code, v_param.duration_seconds::text,
      v_param.use_count::text, v_param.boolean_value::text];
  END LOOP;
  v_canonical := 'freebyrd.u4.intent-digest/1';
  FOREACH v_part IN ARRAY v_parts LOOP
    v_canonical := v_canonical || '|' || CASE WHEN v_part IS NULL THEN '-1:' ELSE octet_length(convert_to(v_part,'UTF8'))::text || ':' || v_part END;
  END LOOP;
  v_digest := encode(sha256(convert_to(v_canonical,'UTF8')),'hex');
  IF v_digest IS DISTINCT FROM p_intent.intent_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_INTENT_DIGEST_MISMATCH';
  END IF;

  -- Serialize per normalized consequence, then per intent.
  PERFORM pg_advisory_xact_lock(hashtextextended('u4-consequence|' || lower(p_intent.tenant_id::text) || '|' || COALESCE(lower(p_intent.location_id::text),'TENANT') || '|' || p_intent.normalized_consequence_key || '|' || p_intent.action_code, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('u4-intent|' || lower(p_intent.tenant_id::text) || '|' || lower(p_intent.intent_id::text), 0));

  SELECT a.action_id, a.action_reservation_id, a.intent_digest, a.location_id INTO v_existing
    FROM freebyrd_action_ledger_delivery.controlled_action AS a
    WHERE a.tenant_id=p_intent.tenant_id AND a.intent_id=p_intent.intent_id;
  IF FOUND THEN
    SELECT s.state_code INTO v_existing_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
      WHERE s.tenant_id=p_intent.tenant_id AND s.action_id=v_existing.action_id;
    IF v_existing.intent_digest = v_digest THEN
      INSERT INTO freebyrd_action_ledger_delivery.action_replay_reference(
        replay_reference_id,tenant_id,location_id,action_id,replay_kind,replay_correlation_id,intent_digest,prior_classification
      ) VALUES (gen_random_uuid(),p_intent.tenant_id,v_existing.location_id,v_existing.action_id,'ACTION_INTENT_REPLAY',p_intent.correlation_id,v_digest,'ACCEPTED')
      ON CONFLICT ON CONSTRAINT action_replay_reference_unique DO NOTHING;
      GET DIAGNOSTICS v_replay_rows = ROW_COUNT;
      IF v_replay_rows = 1 THEN
        -- Architecture §6 item 5: the first unique replay-reference row carries exactly one distinct provenance audit;
        -- no reservation, outbox, transition or simulator invocation occurs.
        v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_ACTION_INTENT_REPLAY_REFERENCED',
          lower(v_existing.action_id::text),'DUPLICATE',v_digest,lower(p_intent.correlation_id::text)),'UTF8')),'hex');
        PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_intent.tenant_id, p_intent.location_id,
          p_intent.actor_principal_id, 'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', v_existing.action_id,
          'U4_ACTION_INTENT_REPLAY_REFERENCED', 'DUPLICATE', p_intent.correlation_id, p_intent.causation_id,
          'replay:' || lower(v_existing.action_id::text) || ':' || lower(p_intent.correlation_id::text), v_payload);
      END IF;
      RETURN QUERY SELECT v_existing.action_id, v_existing.action_reservation_id, 'DUPLICATE'::text, v_existing_state,
        ('INTENT_REPLAY:' || lower(v_existing.action_id::text));
      RETURN;
    END IF;
    RETURN QUERY SELECT v_existing.action_id, v_existing.action_reservation_id, 'CONFLICT'::text, v_existing_state,
      ('INTENT_DIGEST_CONFLICT:' || lower(v_existing.action_id::text));
    RETURN;
  END IF;

  SELECT a.action_id, a.action_reservation_id INTO v_existing
    FROM freebyrd_action_ledger_delivery.controlled_action AS a
    WHERE a.tenant_id=p_intent.tenant_id AND a.location_id IS NOT DISTINCT FROM p_intent.location_id
      AND a.normalized_consequence_key=p_intent.normalized_consequence_key AND a.action_code=p_intent.action_code;
  IF FOUND THEN
    SELECT s.state_code INTO v_existing_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
      WHERE s.tenant_id=p_intent.tenant_id AND s.action_id=v_existing.action_id;
    RETURN QUERY SELECT v_existing.action_id, v_existing.action_reservation_id, 'DUPLICATE_CONSEQUENCE'::text, v_existing_state,
      ('CONSEQUENCE_OWNED_BY:' || lower(v_existing.action_id::text));
    RETURN;
  END IF;

  -- Fresh restrictive Unit 3 current fact (Rev-5 D2 M107). Not eligible => no write of any kind.
  BEGIN
    SELECT * INTO v_fact FROM freebyrd_policy_action.read_current_u4_recheck_fact_v1(ROW(
      'freebyrd.u3-current-fact-read/1', gen_random_uuid(), gen_random_uuid(), p_intent.tenant_id, p_intent.location_id,
      p_intent.scope_kind, p_intent.actor_principal_id, p_intent.correlation_id, p_intent.intent_id, decode(v_digest,'hex'),
      p_intent.policy_decision_id, p_intent.configuration_revision_id, p_intent.configuration_state_event_id,
      p_intent.authority_assignment_id, p_intent.capability_profile_code, decode(p_intent.capability_profile_digest,'hex'),
      decode(p_intent.recheck_profile_digest,'hex')
    )::freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1);
  EXCEPTION
    WHEN undefined_function OR insufficient_privilege OR undefined_object OR invalid_schema_name THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ACCEPT_BLOCKED:U3_CURRENT_FACT_UNAVAILABLE';
  END;
  IF v_fact.local_simulator_disposition IS DISTINCT FROM 'LOCAL_SYNTHETIC_ELIGIBLE' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ACCEPT_BLOCKED:' || COALESCE(v_fact.reason_code,'U3_CURRENT_FACT_UNAVAILABLE');
  END IF;

  -- Frozen Unit 2 composition port: reservation + Unit 2 audit + PENDING outbox, atomically in this transaction.
  SELECT * INTO v_reservation FROM freebyrd_action_ledger_delivery.reserve_synthetic_action(
    p_intent.tenant_id, p_intent.location_id, p_intent.scope_kind, p_intent.normalized_consequence_id,
    p_intent.normalized_consequence_key, p_intent.action_reservation_id, p_intent.action_code, p_intent.stable_action_key,
    'U4_INTENT:' || lower(p_intent.intent_id::text) || ':' || v_digest, p_intent.reservation_audit_event_id,
    p_intent.correlation_id, p_intent.canonical_event_id, v_digest, 'u4-intent:' || lower(p_intent.intent_id::text));
  IF v_reservation.classification IS DISTINCT FROM 'RESERVED' OR v_reservation.action_reservation_id IS DISTINCT FROM p_intent.action_reservation_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RESERVATION_NOT_CREATED:' || COALESCE(v_reservation.classification,'NONE');
  END IF;

  v_lane := lower(p_intent.tenant_id::text) || '|' || COALESCE(lower(p_intent.location_id::text),'TENANT') || '|' || p_intent.normalized_consequence_key;
  v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_ACTION_ACCEPTED',lower(v_action_id::text),'RESERVED',v_digest,lower(p_intent.action_reservation_id::text)),'UTF8')),'hex');
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_intent.tenant_id, p_intent.location_id, p_intent.actor_principal_id,
    'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', v_action_id, 'U4_ACTION_ACCEPTED', 'RESERVED', p_intent.correlation_id,
    p_intent.causation_id, p_intent.stable_action_key, v_payload);

  INSERT INTO freebyrd_action_ledger_delivery.controlled_action(
    action_id,tenant_id,location_id,scope_kind,actor_principal_id,correlation_id,intent_id,intent_digest,action_code,
    normalized_consequence_key,stable_action_key,lane_key,normalized_consequence_id,action_reservation_id,
    reservation_audit_event_id,canonical_event_id,reservation_contract,accepted_audit_event_id
  ) VALUES (
    v_action_id,p_intent.tenant_id,p_intent.location_id,p_intent.scope_kind,p_intent.actor_principal_id,p_intent.correlation_id,
    p_intent.intent_id,v_digest,p_intent.action_code,p_intent.normalized_consequence_key,p_intent.stable_action_key,v_lane,
    v_reservation.normalized_consequence_id,p_intent.action_reservation_id,p_intent.reservation_audit_event_id,
    p_intent.canonical_event_id,'freebyrd.u2.reserve-synthetic-action/1',v_audit_id
  );
  INSERT INTO freebyrd_action_ledger_delivery.action_intent_snapshot(
    intent_snapshot_id,tenant_id,location_id,action_id,contract_version,intent_id,scope_kind,actor_principal_id,correlation_id,
    case_reference_hash,event_reference_hash,causation_id,action_code,capability_code,workflow_code,purpose_code,
    stable_action_key,normalized_consequence_key,decision_reference_hash,restriction_reference_hash,policy_decision_id,
    configuration_revision_id,configuration_state_event_id,authority_assignment_id,authority_reference_hash,
    evidence_reference_hash,synthetic_capability_reference_hash,f_level,result_classification,approval_reference_hash,
    cap_reference_hash,recipient_reference_hash,capability_profile_code,capability_profile_digest,recheck_profile_digest,
    u6_capability_reference_id,u6_capability_reference_digest,normalized_consequence_id,action_reservation_id,
    reservation_audit_event_id,canonical_event_id,intent_digest,subject_count,parameter_count
  ) VALUES (
    gen_random_uuid(),p_intent.tenant_id,p_intent.location_id,v_action_id,p_intent.contract_version,p_intent.intent_id,
    p_intent.scope_kind,p_intent.actor_principal_id,p_intent.correlation_id,p_intent.case_reference_hash,
    p_intent.event_reference_hash,p_intent.causation_id,p_intent.action_code,p_intent.capability_code,p_intent.workflow_code,
    p_intent.purpose_code,p_intent.stable_action_key,p_intent.normalized_consequence_key,p_intent.decision_reference_hash,
    p_intent.restriction_reference_hash,p_intent.policy_decision_id,p_intent.configuration_revision_id,
    p_intent.configuration_state_event_id,p_intent.authority_assignment_id,p_intent.authority_reference_hash,
    p_intent.evidence_reference_hash,p_intent.synthetic_capability_reference_hash,p_intent.f_level,
    p_intent.result_classification,p_intent.approval_reference_hash,p_intent.cap_reference_hash,
    p_intent.recipient_reference_hash,p_intent.capability_profile_code,p_intent.capability_profile_digest,
    p_intent.recheck_profile_digest,p_intent.u6_capability_reference_id,p_intent.u6_capability_reference_digest,
    v_reservation.normalized_consequence_id,p_intent.action_reservation_id,p_intent.reservation_audit_event_id,
    p_intent.canonical_event_id,v_digest,cardinality(p_intent.subjects),cardinality(p_intent.parameters)
  );
  FOREACH v_subject IN ARRAY p_intent.subjects LOOP
    INSERT INTO freebyrd_action_ledger_delivery.action_intent_subject(
      intent_subject_id,tenant_id,location_id,action_id,subject_ordinal,subject_type,subject_id,subject_reference_hash
    ) VALUES (gen_random_uuid(),p_intent.tenant_id,p_intent.location_id,v_action_id,v_subject.subject_ordinal,
      v_subject.subject_type,v_subject.subject_id,v_subject.subject_reference_hash);
  END LOOP;
  FOREACH v_param IN ARRAY p_intent.parameters LOOP
    INSERT INTO freebyrd_action_ledger_delivery.action_bound_parameter(
      bound_parameter_id,tenant_id,location_id,action_id,parameter_code,value_kind,text_value,uuid_value,integer_value,
      minor_amount_value,currency_code,duration_seconds,use_count,boolean_value
    ) VALUES (gen_random_uuid(),p_intent.tenant_id,p_intent.location_id,v_action_id,v_param.parameter_code,v_param.value_kind,
      v_param.text_value,v_param.uuid_value,v_param.integer_value,v_param.minor_amount_value,v_param.currency_code,
      v_param.duration_seconds,v_param.use_count,v_param.boolean_value);
  END LOOP;
  INSERT INTO freebyrd_action_ledger_delivery.action_outcome_plan_snapshot(
    outcome_plan_id,tenant_id,location_id,action_id,expected_outcome_code,verification_mode,stability_reference_hash,
    fallback_reference_hash,classification_reference_hash
  ) VALUES (gen_random_uuid(),p_intent.tenant_id,p_intent.location_id,v_action_id,p_intent.expected_outcome_code,
    p_intent.verification_mode,p_intent.stability_reference_hash,p_intent.fallback_reference_hash,p_intent.classification_reference_hash);
  INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(
    transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,
    audit_event_id,principal_id,correlation_id
  ) VALUES (v_transition_id,p_intent.tenant_id,p_intent.location_id,v_action_id,NULL,'RESERVED',NULL,1,'ACCEPTED_AND_RESERVED',
    'accept_authorized_action_intent_v1',v_audit_id,p_intent.actor_principal_id,p_intent.correlation_id);
  INSERT INTO freebyrd_action_ledger_delivery.action_state_current(
    action_state_current_id,tenant_id,location_id,action_id,state_code,state_version,last_transition_id
  ) VALUES (gen_random_uuid(),p_intent.tenant_id,p_intent.location_id,v_action_id,'RESERVED',1,v_transition_id);
  INSERT INTO freebyrd_action_ledger_delivery.action_consumer_inbox(
    inbox_id,tenant_id,location_id,action_id,lane_key,canonical_event_id,outbox_payload_hash
  ) VALUES (gen_random_uuid(),p_intent.tenant_id,p_intent.location_id,v_action_id,v_lane,p_intent.canonical_event_id,v_digest);
  INSERT INTO freebyrd_action_ledger_delivery.action_consumer_checkpoint AS c(
    checkpoint_id,tenant_id,location_id,consumer_code,materialized_count,checkpoint_version,last_action_id,last_materialized_at
  ) VALUES (gen_random_uuid(),p_intent.tenant_id,NULL,'U4_ACTION_INBOX_MATERIALIZER',1,1,v_action_id,clock_timestamp())
  ON CONFLICT ON CONSTRAINT action_consumer_checkpoint_consumer_unique DO UPDATE
    SET materialized_count=c.materialized_count+1, checkpoint_version=c.checkpoint_version+1,
        last_action_id=EXCLUDED.last_action_id, last_materialized_at=EXCLUDED.last_materialized_at, updated_at=clock_timestamp();

  RETURN QUERY SELECT v_action_id, p_intent.action_reservation_id, 'ACCEPTED'::text, 'RESERVED'::text, NULL::text;
END $$;

-- 2. Worker runtime: claim the next eligible causal-lane head with row locks and SKIP LOCKED semantics.
CREATE FUNCTION freebyrd_action_ledger_delivery.claim_local_dispatch_v1(
  p_request freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1
) RETURNS TABLE(action_id uuid, attempt_id uuid, claim_token uuid, lease_generation bigint, lease_expires_at timestamptz, classification text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_head record;
  v_claim record;
  v_state record;
  v_now timestamptz := clock_timestamp();
  v_token uuid := gen_random_uuid();
  v_attempt uuid := gen_random_uuid();
  v_audit_id uuid := gen_random_uuid();
  v_transition_id uuid := gen_random_uuid();
  v_generation bigint;
  v_expires timestamptz;
  v_state_version bigint;
  v_rows integer;
  v_payload text;
BEGIN
  IF p_request IS NULL OR p_request.contract_version IS DISTINCT FROM 'freebyrd.u4.dispatch-claim/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_CLAIM_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
       p_request.worker_id, p_request.lease_seconds) > 0 OR p_request.lease_seconds NOT BETWEEN 1 AND 900 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_CLAIM_REQUEST_INVALID';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);

  SELECT i.action_id, i.inbox_id INTO v_head
    FROM freebyrd_action_ledger_delivery.action_consumer_inbox AS i
    JOIN freebyrd_action_ledger_delivery.action_state_current AS s ON s.tenant_id=i.tenant_id AND s.action_id=i.action_id
    WHERE i.tenant_id=p_request.tenant_id AND i.location_id IS NOT DISTINCT FROM p_request.location_id
      AND s.state_code IN ('RESERVED','DISPATCH_ELIGIBLE')
      AND NOT EXISTS (
        SELECT 1 FROM freebyrd_action_ledger_delivery.action_delivery_claim AS c
        WHERE c.tenant_id=i.tenant_id AND c.action_id=i.action_id AND c.claim_status NOT IN ('RELEASED','HELD'))
      AND NOT EXISTS (
        SELECT 1 FROM freebyrd_action_ledger_delivery.action_consumer_inbox AS e
        JOIN freebyrd_action_ledger_delivery.action_state_current AS es ON es.tenant_id=e.tenant_id AND es.action_id=e.action_id
        JOIN freebyrd_action_ledger_delivery.action_state_catalog AS k ON k.state_code=es.state_code
        WHERE e.tenant_id=i.tenant_id AND e.lane_key=i.lane_key AND k.is_lane_open
          AND (e.materialized_at, e.inbox_id) < (i.materialized_at, i.inbox_id))
    ORDER BY i.materialized_at, i.inbox_id
    LIMIT 1
    FOR UPDATE OF s SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, NULL::uuid, NULL::uuid, NULL::bigint, NULL::timestamptz, 'NONE_ELIGIBLE'::text;
    RETURN;
  END IF;
  -- Fresh re-read under the action-state row lock: a concurrent claimant that committed first wins.
  SELECT c.* INTO v_claim FROM freebyrd_action_ledger_delivery.action_delivery_claim AS c
    WHERE c.tenant_id=p_request.tenant_id AND c.action_id=v_head.action_id FOR UPDATE;
  IF FOUND AND v_claim.claim_status NOT IN ('RELEASED','HELD') THEN
    RETURN QUERY SELECT NULL::uuid, NULL::uuid, NULL::uuid, NULL::bigint, NULL::timestamptz, 'NONE_ELIGIBLE'::text;
    RETURN;
  END IF;
  SELECT s.* INTO v_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
    WHERE s.tenant_id=p_request.tenant_id AND s.action_id=v_head.action_id FOR UPDATE;
  IF v_state.state_code NOT IN ('RESERVED','DISPATCH_ELIGIBLE') THEN
    RETURN QUERY SELECT NULL::uuid, NULL::uuid, NULL::uuid, NULL::bigint, NULL::timestamptz, 'NONE_ELIGIBLE'::text;
    RETURN;
  END IF;

  v_generation := COALESCE(v_claim.lease_generation, 0) + 1;
  v_expires := v_now + make_interval(secs => p_request.lease_seconds);
  v_state_version := v_state.state_version;
  IF v_state.state_code = 'RESERVED' THEN
    v_state_version := v_state.state_version + 1;
    INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(
      transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,
      audit_event_id,principal_id,correlation_id
    ) VALUES (v_transition_id,p_request.tenant_id,p_request.location_id,v_head.action_id,'RESERVED','DISPATCH_ELIGIBLE',
      v_state.state_version,v_state_version,'CLAIMED_AS_LANE_HEAD','claim_local_dispatch_v1',v_audit_id,
      p_request.principal_id,p_request.correlation_id);
    UPDATE freebyrd_action_ledger_delivery.action_state_current AS s
      SET state_code='DISPATCH_ELIGIBLE', state_version=v_state_version, last_transition_id=v_transition_id, updated_at=clock_timestamp()
      WHERE s.tenant_id=p_request.tenant_id AND s.action_id=v_head.action_id AND s.state_version=v_state.state_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_VERSION_CONFLICT'; END IF;
  END IF;

  IF v_claim.claim_id IS NOT NULL THEN
    UPDATE freebyrd_action_ledger_delivery.action_delivery_claim AS c
      SET lease_generation=v_generation, worker_id=p_request.worker_id,
          claim_token_hash=encode(sha256(convert_to(lower(v_token::text),'UTF8')),'hex'),
          claim_status='ACTIVE', attempt_id=v_attempt, state_version_at_claim=v_state_version, claimed_at=v_now,
          lease_expires_at=v_expires, claim_version=c.claim_version+1, updated_at=clock_timestamp()
      WHERE c.claim_id=v_claim.claim_id AND c.claim_version=v_claim.claim_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_CLAIM_VERSION_CONFLICT'; END IF;
  ELSE
    INSERT INTO freebyrd_action_ledger_delivery.action_delivery_claim(
      claim_id,tenant_id,location_id,action_id,lease_generation,worker_id,claim_token_hash,claim_status,attempt_id,
      state_version_at_claim,claimed_at,lease_expires_at,claim_version
    ) VALUES (gen_random_uuid(),p_request.tenant_id,p_request.location_id,v_head.action_id,v_generation,p_request.worker_id,
      encode(sha256(convert_to(lower(v_token::text),'UTF8')),'hex'),'ACTIVE',v_attempt,v_state_version,v_now,v_expires,1);
  END IF;

  v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_DISPATCH_CLAIMED',lower(v_head.action_id::text),
    'DISPATCH_ELIGIBLE',v_generation::text,lower(p_request.worker_id::text),lower(v_attempt::text)),'UTF8')),'hex');
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_request.tenant_id, p_request.location_id, p_request.principal_id,
    'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', v_head.action_id, 'U4_DISPATCH_CLAIMED', 'DISPATCH_ELIGIBLE',
    p_request.correlation_id, NULL, 'claim:' || lower(v_head.action_id::text) || ':' || v_generation::text, v_payload);

  RETURN QUERY SELECT v_head.action_id, v_attempt, v_token, v_generation, v_expires, 'CLAIMED'::text;
END $$;

-- 3. Provider-action runtime: fresh deterministic restrictive recheck immediately before one local simulator attempt.
CREATE FUNCTION freebyrd_action_ledger_delivery.recheck_and_begin_simulated_attempt_v1(
  p_request freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1
) RETURNS TABLE(action_id uuid, attempt_id uuid, recheck_id uuid, classification text, state text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_action record;
  v_snapshot record;
  v_state record;
  v_claim record;
  v_fact record;
  v_now timestamptz := clock_timestamp();
  v_healthy text := encode(sha256(convert_to('freebyrd.u4.local-simulator.health/HEALTHY/1','UTF8')),'hex');
  v_outcome text := 'ALLOW_LOCAL_SIMULATOR';
  v_reason text := 'ALL_FACTS_CURRENT';
  v_fact_disposition text;
  v_fact_reason text;
  v_fact_digest text;
  v_fact_at timestamptz;
  v_recheck_id uuid := gen_random_uuid();
  v_audit_id uuid := gen_random_uuid();
  v_transition_id uuid := gen_random_uuid();
  v_new_state text;
  v_rows integer;
  v_payload text;
BEGIN
  IF p_request IS NULL OR p_request.contract_version IS DISTINCT FROM 'freebyrd.u4.execution-attempt/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ATTEMPT_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
       p_request.action_id, p_request.attempt_id, p_request.claim_token, p_request.lease_generation, p_request.adapter_code) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ATTEMPT_REQUEST_INVALID';
  END IF;
  IF p_request.adapter_code NOT IN ('NULL_ADAPTER','LOCAL_SIMULATOR') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ADAPTER_UNSUPPORTED';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);

  SELECT a.* INTO v_action FROM freebyrd_action_ledger_delivery.controlled_action AS a
    WHERE a.tenant_id=p_request.tenant_id AND a.action_id=p_request.action_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ACTION_NOT_FOUND'; END IF;
  IF v_action.location_id IS DISTINCT FROM p_request.location_id OR v_action.scope_kind IS DISTINCT FROM p_request.scope_kind THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  IF v_action.actor_principal_id IS DISTINCT FROM p_request.principal_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_PRINCIPAL_MISMATCH';
  END IF;
  SELECT s.* INTO v_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
    WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id FOR UPDATE;
  SELECT c.* INTO v_claim FROM freebyrd_action_ledger_delivery.action_delivery_claim AS c
    WHERE c.tenant_id=p_request.tenant_id AND c.action_id=p_request.action_id FOR UPDATE;
  IF NOT FOUND OR v_claim.claim_status <> 'ACTIVE' OR v_claim.lease_generation <> p_request.lease_generation
     OR v_claim.claim_token_hash <> encode(sha256(convert_to(lower(p_request.claim_token::text),'UTF8')),'hex')
     OR v_claim.attempt_id <> p_request.attempt_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_FENCE_STALE';
  END IF;
  IF v_claim.lease_expires_at <= v_now THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_LEASE_EXPIRED';
  END IF;
  IF v_state.state_code <> 'DISPATCH_ELIGIBLE' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_NOT_DISPATCH_ELIGIBLE';
  END IF;
  SELECT n.* INTO v_snapshot FROM freebyrd_action_ledger_delivery.action_intent_snapshot AS n
    WHERE n.tenant_id=p_request.tenant_id AND n.action_id=p_request.action_id;

  IF v_state.state_version <> v_claim.state_version_at_claim THEN
    v_outcome := 'BLOCKED'; v_reason := 'ACTION_REVISION_CHANGED';
  ELSIF v_snapshot.intent_digest IS DISTINCT FROM v_action.intent_digest THEN
    v_outcome := 'BLOCKED'; v_reason := 'INTENT_DIGEST_MISMATCH';
  ELSIF p_request.adapter_code = 'NULL_ADAPTER' THEN
    v_outcome := 'BLOCKED'; v_reason := 'PROVIDER_BINDING_UNAVAILABLE';
  ELSIF v_snapshot.u6_capability_reference_id IS NOT NULL THEN
    v_outcome := 'BLOCKED'; v_reason := 'U6_CAPABILITY_FACT_UNAVAILABLE';
  ELSIF NOT EXISTS (SELECT 1 FROM freebyrd_action_ledger_delivery.action_local_simulator_fixture AS f
      WHERE f.capability_profile_code=v_snapshot.capability_profile_code AND f.health_state='HEALTHY' AND f.health_digest=v_healthy) THEN
    v_outcome := 'BLOCKED'; v_reason := 'SYNTHETIC_HEALTH_UNAVAILABLE';
  ELSIF EXISTS (SELECT 1 FROM freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation AS r
      JOIN freebyrd_action_ledger_delivery.action_outcome_plan_snapshot AS o ON o.tenant_id=p_request.tenant_id AND o.action_id=p_request.action_id
      WHERE r.tenant_id=p_request.tenant_id AND r.capability_profile_code=v_snapshot.capability_profile_code
        AND r.revoked_reference_hash = ANY(ARRAY[
          v_snapshot.decision_reference_hash, v_snapshot.restriction_reference_hash, v_snapshot.authority_reference_hash,
          v_snapshot.evidence_reference_hash, v_snapshot.synthetic_capability_reference_hash, v_snapshot.approval_reference_hash,
          v_snapshot.cap_reference_hash, v_snapshot.recipient_reference_hash, v_snapshot.case_reference_hash,
          v_snapshot.event_reference_hash, o.fallback_reference_hash, o.stability_reference_hash, o.classification_reference_hash])) THEN
    v_outcome := 'BLOCKED'; v_reason := 'REFERENCE_REVOKED';
  END IF;

  IF v_outcome = 'ALLOW_LOCAL_SIMULATOR' THEN
    BEGIN
      SELECT * INTO v_fact FROM freebyrd_policy_action.read_current_u4_recheck_fact_v1(ROW(
        'freebyrd.u3-current-fact-read/1', gen_random_uuid(), gen_random_uuid(), p_request.tenant_id, p_request.location_id,
        p_request.scope_kind, p_request.principal_id, p_request.correlation_id, v_action.intent_id, decode(v_action.intent_digest,'hex'),
        v_snapshot.policy_decision_id, v_snapshot.configuration_revision_id, v_snapshot.configuration_state_event_id,
        v_snapshot.authority_assignment_id, v_snapshot.capability_profile_code, decode(v_snapshot.capability_profile_digest,'hex'),
        decode(v_snapshot.recheck_profile_digest,'hex')
      )::freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1);
      v_fact_disposition := v_fact.local_simulator_disposition;
      v_fact_reason := v_fact.reason_code;
      v_fact_digest := encode(v_fact.current_fact_digest,'hex');
      v_fact_at := v_fact.server_read_at_utc;
      IF v_fact_disposition = 'BLOCKED' THEN
        v_outcome := 'BLOCKED'; v_reason := 'U3_' || v_fact_reason;
      ELSIF v_fact_disposition = 'UNKNOWN' THEN
        v_outcome := 'UNKNOWN_HOLD'; v_reason := 'U3_' || v_fact_reason;
      ELSIF v_fact_disposition IS DISTINCT FROM 'LOCAL_SYNTHETIC_ELIGIBLE' OR v_fact_digest IS NULL THEN
        v_outcome := 'BLOCKED'; v_reason := 'U3_CURRENT_FACT_UNAVAILABLE';
      END IF;
    EXCEPTION
      WHEN undefined_function OR insufficient_privilege OR undefined_object OR invalid_schema_name THEN
        v_outcome := 'BLOCKED'; v_reason := 'U3_CURRENT_FACT_UNAVAILABLE';
        v_fact_disposition := NULL; v_fact_reason := NULL; v_fact_digest := NULL; v_fact_at := NULL;
    END;
  END IF;

  INSERT INTO freebyrd_action_ledger_delivery.action_execution_recheck(
    recheck_id,tenant_id,location_id,action_id,attempt_id,lease_generation,outcome,reason_code,adapter_code,intent_digest,
    state_version_at_recheck,current_fact_disposition,current_fact_reason_code,current_fact_digest,current_fact_read_at,
    audit_event_id,principal_id,correlation_id
  ) VALUES (v_recheck_id,p_request.tenant_id,p_request.location_id,p_request.action_id,p_request.attempt_id,
    p_request.lease_generation,v_outcome,v_reason,p_request.adapter_code,v_action.intent_digest,v_state.state_version,
    v_fact_disposition,v_fact_reason,v_fact_digest,v_fact_at,v_audit_id,p_request.principal_id,p_request.correlation_id);

  IF v_outcome = 'ALLOW_LOCAL_SIMULATOR' THEN
    v_new_state := 'ATTEMPTED';
    INSERT INTO freebyrd_action_ledger_delivery.action_delivery_attempt(
      attempt_id,tenant_id,location_id,action_id,lease_generation,attempt_number,adapter_code,recheck_id
    ) VALUES (p_request.attempt_id,p_request.tenant_id,p_request.location_id,p_request.action_id,p_request.lease_generation,1,
      'LOCAL_SIMULATOR',v_recheck_id);
  ELSIF v_outcome = 'BLOCKED' THEN
    v_new_state := 'BLOCKED';
    UPDATE freebyrd_action_ledger_delivery.action_delivery_claim AS c
      SET claim_status='COMPLETED', claim_version=c.claim_version+1, updated_at=clock_timestamp()
      WHERE c.claim_id=v_claim.claim_id AND c.claim_version=v_claim.claim_version;
  ELSE
    -- UNKNOWN_HOLD (Architecture §6 item 6): durable restrictive UNKNOWN, fenced claim, one reconciliation/fallback request.
    v_new_state := 'UNKNOWN';
    UPDATE freebyrd_action_ledger_delivery.action_delivery_claim AS c
      SET claim_status='HELD', claim_version=c.claim_version+1, updated_at=clock_timestamp()
      WHERE c.claim_id=v_claim.claim_id AND c.claim_version=v_claim.claim_version;
    INSERT INTO freebyrd_action_ledger_delivery.action_reconciliation_request(
      reconciliation_request_id,tenant_id,location_id,action_id,origin_code,fallback_reference_hash,audit_event_id
    ) SELECT gen_random_uuid(),p_request.tenant_id,p_request.location_id,p_request.action_id,'RECHECK_UNKNOWN_HOLD',
        o.fallback_reference_hash,v_audit_id
      FROM freebyrd_action_ledger_delivery.action_outcome_plan_snapshot AS o
      WHERE o.tenant_id=p_request.tenant_id AND o.action_id=p_request.action_id
    ON CONFLICT ON CONSTRAINT action_reconciliation_request_one_per_action DO NOTHING;
  END IF;
  IF v_new_state <> v_state.state_code THEN
    INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(
      transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,
      audit_event_id,principal_id,correlation_id
    ) VALUES (v_transition_id,p_request.tenant_id,p_request.location_id,p_request.action_id,v_state.state_code,v_new_state,
      v_state.state_version,v_state.state_version+1,'RECHECK_' || v_outcome,'recheck_and_begin_simulated_attempt_v1',v_audit_id,
      p_request.principal_id,p_request.correlation_id);
    UPDATE freebyrd_action_ledger_delivery.action_state_current AS s
      SET state_code=v_new_state, state_version=s.state_version+1, last_transition_id=v_transition_id, updated_at=clock_timestamp()
      WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id AND s.state_version=v_state.state_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_VERSION_CONFLICT'; END IF;
  END IF;

  v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_RECHECK_' || v_outcome,lower(p_request.action_id::text),
    v_new_state,v_reason,lower(p_request.attempt_id::text),p_request.lease_generation::text,COALESCE(v_fact_digest,'-')),'UTF8')),'hex');
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_request.tenant_id, p_request.location_id, p_request.principal_id,
    'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', p_request.action_id, 'U4_RECHECK_' || v_outcome, v_new_state,
    p_request.correlation_id, NULL, 'recheck:' || lower(v_recheck_id::text), v_payload);

  RETURN QUERY SELECT p_request.action_id, p_request.attempt_id, v_recheck_id, v_outcome, v_new_state;
END $$;

-- 4. Provider-action runtime: record the fenced local simulator result; never a real outcome or closure.
CREATE FUNCTION freebyrd_action_ledger_delivery.record_simulator_result_v1(
  p_request freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1
) RETURNS TABLE(action_id uuid, receipt_id uuid, result_id uuid, classification text, state text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_action record;
  v_state record;
  v_claim record;
  v_existing record;
  v_existing_receipt uuid;
  v_plan record;
  v_now timestamptz := clock_timestamp();
  v_token_hash text;
  v_receipt_id uuid;
  v_result_id uuid := gen_random_uuid();
  v_audit_id uuid := gen_random_uuid();
  v_transition_id uuid := gen_random_uuid();
  v_new_state text;
  v_rows integer;
  v_payload text;
BEGIN
  IF p_request IS NULL OR p_request.contract_version IS DISTINCT FROM 'freebyrd.u4.simulator-result/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RESULT_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
       p_request.action_id, p_request.attempt_id, p_request.claim_token, p_request.lease_generation, p_request.result_class,
       p_request.origin, p_request.claim_ceiling, p_request.authoritativeness, p_request.protocol_version,
       p_request.fixture_version, p_request.redaction_version, p_request.simulator_digest, p_request.run_reference) > 0
     OR p_request.result_class NOT IN ('SUBMISSION_SHAPE','SIMULATED_ACCEPTANCE_SHAPE','REJECTED','TIMEOUT','PARTIAL','CONTRADICTORY')
     OR p_request.protocol_version !~ '^[a-z0-9./-]{1,64}$' OR p_request.fixture_version !~ '^[a-z0-9./-]{1,64}$'
     OR p_request.redaction_version !~ '^[a-z0-9./-]{1,64}$' OR p_request.simulator_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SIMULATOR_RESULT_INVALID';
  END IF;
  IF p_request.origin <> 'LOCAL_SIMULATOR' OR p_request.claim_ceiling <> 'SIMULATOR_TEST_ONLY'
     OR p_request.authoritativeness <> 'NON_AUTHORITATIVE' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SIMULATOR_TRUTH_CLAIM_INVALID';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);

  SELECT a.* INTO v_action FROM freebyrd_action_ledger_delivery.controlled_action AS a
    WHERE a.tenant_id=p_request.tenant_id AND a.action_id=p_request.action_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ACTION_NOT_FOUND'; END IF;
  IF v_action.location_id IS DISTINCT FROM p_request.location_id OR v_action.scope_kind IS DISTINCT FROM p_request.scope_kind THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  IF v_action.actor_principal_id IS DISTINCT FROM p_request.principal_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_PRINCIPAL_MISMATCH';
  END IF;
  SELECT s.* INTO v_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
    WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id FOR UPDATE;
  SELECT c.* INTO v_claim FROM freebyrd_action_ledger_delivery.action_delivery_claim AS c
    WHERE c.tenant_id=p_request.tenant_id AND c.action_id=p_request.action_id FOR UPDATE;
  v_token_hash := encode(sha256(convert_to(lower(p_request.claim_token::text),'UTF8')),'hex');

  SELECT r.* INTO v_existing FROM freebyrd_action_ledger_delivery.action_execution_result AS r
    WHERE r.tenant_id=p_request.tenant_id AND r.attempt_id=p_request.attempt_id;
  IF FOUND THEN
    IF v_claim.claim_id IS NOT NULL AND v_claim.lease_generation = p_request.lease_generation
       AND v_claim.claim_token_hash = v_token_hash AND v_existing.action_id = p_request.action_id
       AND v_existing.result_class = p_request.result_class AND v_existing.simulator_digest = p_request.simulator_digest THEN
      SELECT x.receipt_id INTO v_existing_receipt FROM freebyrd_action_ledger_delivery.action_execution_receipt AS x
        WHERE x.tenant_id=p_request.tenant_id AND x.attempt_id=p_request.attempt_id;
      RETURN QUERY SELECT p_request.action_id, v_existing_receipt, v_existing.result_id, 'DUPLICATE'::text, v_state.state_code;
      RETURN;
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RESULT_CONFLICT';
  END IF;

  IF v_claim.claim_id IS NULL OR v_claim.claim_status <> 'ACTIVE' OR v_claim.lease_generation <> p_request.lease_generation
     OR v_claim.claim_token_hash <> v_token_hash OR v_claim.attempt_id <> p_request.attempt_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_FENCE_STALE';
  END IF;
  IF v_claim.lease_expires_at <= v_now THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_LEASE_EXPIRED';
  END IF;
  IF v_state.state_code <> 'ATTEMPTED' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_NOT_ATTEMPTED';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM freebyrd_action_ledger_delivery.action_delivery_attempt AS t
      WHERE t.tenant_id=p_request.tenant_id AND t.attempt_id=p_request.attempt_id AND t.action_id=p_request.action_id
        AND t.lease_generation=p_request.lease_generation) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ATTEMPT_NOT_FOUND';
  END IF;

  v_new_state := CASE p_request.result_class
    WHEN 'SUBMISSION_SHAPE' THEN 'SUBMITTED'
    WHEN 'SIMULATED_ACCEPTANCE_SHAPE' THEN 'SIMULATED_ACCEPTANCE_SHAPE'
    WHEN 'REJECTED' THEN 'REJECTED'
    ELSE 'UNKNOWN' END;
  IF p_request.result_class IN ('SUBMISSION_SHAPE','SIMULATED_ACCEPTANCE_SHAPE') THEN
    v_receipt_id := gen_random_uuid();
    INSERT INTO freebyrd_action_ledger_delivery.action_execution_receipt(
      receipt_id,tenant_id,location_id,action_id,attempt_id,source_class,receipt_shape,origin,claim_ceiling,authoritativeness,
      simulator_digest,run_reference
    ) VALUES (v_receipt_id,p_request.tenant_id,p_request.location_id,p_request.action_id,p_request.attempt_id,'LOCAL_SIMULATOR',
      p_request.result_class,'LOCAL_SIMULATOR','SIMULATOR_TEST_ONLY','NON_AUTHORITATIVE',p_request.simulator_digest,p_request.run_reference);
  END IF;
  INSERT INTO freebyrd_action_ledger_delivery.action_execution_result(
    result_id,tenant_id,location_id,action_id,attempt_id,lease_generation,source_class,result_class,origin,claim_ceiling,
    authoritativeness,protocol_version,fixture_version,redaction_version,simulator_digest,run_reference,resulting_state
  ) VALUES (v_result_id,p_request.tenant_id,p_request.location_id,p_request.action_id,p_request.attempt_id,p_request.lease_generation,
    'LOCAL_SIMULATOR',p_request.result_class,'LOCAL_SIMULATOR','SIMULATOR_TEST_ONLY','NON_AUTHORITATIVE',p_request.protocol_version,
    p_request.fixture_version,p_request.redaction_version,p_request.simulator_digest,p_request.run_reference,v_new_state);
  INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(
    transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,
    audit_event_id,principal_id,correlation_id
  ) VALUES (v_transition_id,p_request.tenant_id,p_request.location_id,p_request.action_id,'ATTEMPTED',v_new_state,
    v_state.state_version,v_state.state_version+1,'SIMULATOR_' || p_request.result_class,'record_simulator_result_v1',v_audit_id,
    p_request.principal_id,p_request.correlation_id);
  UPDATE freebyrd_action_ledger_delivery.action_state_current AS s
    SET state_code=v_new_state, state_version=s.state_version+1, last_transition_id=v_transition_id, updated_at=clock_timestamp()
    WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id AND s.state_version=v_state.state_version;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_VERSION_CONFLICT'; END IF;
  UPDATE freebyrd_action_ledger_delivery.action_delivery_claim AS c
    SET claim_status='COMPLETED', claim_version=c.claim_version+1, updated_at=clock_timestamp()
    WHERE c.claim_id=v_claim.claim_id AND c.claim_version=v_claim.claim_version;
  IF v_new_state = 'UNKNOWN' THEN
    SELECT o.fallback_reference_hash INTO v_plan FROM freebyrd_action_ledger_delivery.action_outcome_plan_snapshot AS o
      WHERE o.tenant_id=p_request.tenant_id AND o.action_id=p_request.action_id;
    INSERT INTO freebyrd_action_ledger_delivery.action_reconciliation_request(
      reconciliation_request_id,tenant_id,location_id,action_id,origin_code,fallback_reference_hash,audit_event_id
    ) VALUES (gen_random_uuid(),p_request.tenant_id,p_request.location_id,p_request.action_id,'SIMULATOR_' || p_request.result_class,
      v_plan.fallback_reference_hash,v_audit_id)
    ON CONFLICT ON CONSTRAINT action_reconciliation_request_one_per_action DO NOTHING;
  END IF;

  v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_SIMULATOR_RESULT_RECORDED',lower(p_request.action_id::text),
    v_new_state,p_request.result_class,p_request.simulator_digest,lower(p_request.attempt_id::text)),'UTF8')),'hex');
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_request.tenant_id, p_request.location_id, p_request.principal_id,
    'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', p_request.action_id, 'U4_SIMULATOR_RESULT_RECORDED', v_new_state,
    p_request.correlation_id, NULL, 'result:' || lower(p_request.attempt_id::text), v_payload);

  RETURN QUERY SELECT p_request.action_id, v_receipt_id, v_result_id, 'RECORDED'::text, v_new_state;
END $$;

-- 5. Verification runtime: request reconciliation or record a disposition for an UNKNOWN/PENDING action; never reissue.
CREATE FUNCTION freebyrd_action_ledger_delivery.request_reconciliation_v1(
  p_request freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1
) RETURNS TABLE(action_id uuid, reconciliation_request_id uuid, classification text, state text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_action record;
  v_state record;
  v_request record;
  v_plan record;
  v_request_id uuid;
  v_audit_id uuid := gen_random_uuid();
  v_transition_id uuid := gen_random_uuid();
  v_new_state text;
  v_sequence integer;
  v_rows integer;
  v_payload text;
BEGIN
  IF p_request IS NULL OR p_request.contract_version IS DISTINCT FROM 'freebyrd.u4.reconciliation-request/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECONCILIATION_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
       p_request.action_id, p_request.request_kind, p_request.evidence_reference_hash) > 0
     OR p_request.request_kind NOT IN ('REQUEST','DISPOSITION')
     OR p_request.evidence_reference_hash !~ '^[0-9a-f]{64}$'
     OR (p_request.request_kind='REQUEST' AND p_request.disposition_code IS NOT NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECONCILIATION_REQUEST_INVALID';
  END IF;
  IF p_request.request_kind='DISPOSITION' AND (p_request.disposition_code IS NULL OR p_request.disposition_code NOT IN
       ('HOLD_UNKNOWN','EVIDENCE_PENDING','FALLBACK_REQUESTED','SYNTHETIC_CONFIRMED_NEGATIVE')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECONCILIATION_DISPOSITION_INVALID';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);

  SELECT a.* INTO v_action FROM freebyrd_action_ledger_delivery.controlled_action AS a
    WHERE a.tenant_id=p_request.tenant_id AND a.action_id=p_request.action_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ACTION_NOT_FOUND'; END IF;
  IF v_action.location_id IS DISTINCT FROM p_request.location_id OR v_action.scope_kind IS DISTINCT FROM p_request.scope_kind THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  SELECT s.* INTO v_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
    WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id FOR UPDATE;
  SELECT q.* INTO v_request FROM freebyrd_action_ledger_delivery.action_reconciliation_request AS q
    WHERE q.tenant_id=p_request.tenant_id AND q.action_id=p_request.action_id;

  IF p_request.request_kind = 'REQUEST' THEN
    IF v_request.reconciliation_request_id IS NOT NULL THEN
      RETURN QUERY SELECT p_request.action_id, v_request.reconciliation_request_id, 'DUPLICATE'::text, v_state.state_code;
      RETURN;
    END IF;
    IF v_state.state_code NOT IN ('UNKNOWN','PENDING') THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECONCILIATION_NOT_APPLICABLE';
    END IF;
    SELECT o.fallback_reference_hash INTO v_plan FROM freebyrd_action_ledger_delivery.action_outcome_plan_snapshot AS o
      WHERE o.tenant_id=p_request.tenant_id AND o.action_id=p_request.action_id;
    v_request_id := gen_random_uuid();
    INSERT INTO freebyrd_action_ledger_delivery.action_reconciliation_request(
      reconciliation_request_id,tenant_id,location_id,action_id,origin_code,fallback_reference_hash,audit_event_id
    ) VALUES (v_request_id,p_request.tenant_id,p_request.location_id,p_request.action_id,'VERIFICATION_REQUEST',
      v_plan.fallback_reference_hash,v_audit_id);
    v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_RECONCILIATION_REQUESTED',lower(p_request.action_id::text),
      v_state.state_code,lower(v_request_id::text),p_request.evidence_reference_hash),'UTF8')),'hex');
    PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_request.tenant_id, p_request.location_id, p_request.principal_id,
      'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', p_request.action_id, 'U4_RECONCILIATION_REQUESTED', v_state.state_code,
      p_request.correlation_id, NULL, 'reconciliation:' || lower(v_request_id::text), v_payload);
    RETURN QUERY SELECT p_request.action_id, v_request_id, 'REQUESTED'::text, v_state.state_code;
    RETURN;
  END IF;

  IF v_request.reconciliation_request_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECONCILIATION_REQUEST_MISSING';
  END IF;
  IF v_state.state_code NOT IN ('UNKNOWN','PENDING') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECONCILIATION_NOT_APPLICABLE';
  END IF;
  v_new_state := CASE p_request.disposition_code
    WHEN 'EVIDENCE_PENDING' THEN 'PENDING'
    WHEN 'SYNTHETIC_CONFIRMED_NEGATIVE' THEN 'REJECTED'
    ELSE v_state.state_code END;
  SELECT COALESCE(max(ev.event_sequence),0)+1 INTO v_sequence FROM freebyrd_action_ledger_delivery.action_reconciliation_event AS ev
    WHERE ev.tenant_id=p_request.tenant_id AND ev.reconciliation_request_id=v_request.reconciliation_request_id;
  INSERT INTO freebyrd_action_ledger_delivery.action_reconciliation_event(
    reconciliation_event_id,tenant_id,location_id,action_id,reconciliation_request_id,event_sequence,disposition_code,
    evidence_reference_hash,prior_state,resulting_state,audit_event_id
  ) VALUES (gen_random_uuid(),p_request.tenant_id,p_request.location_id,p_request.action_id,v_request.reconciliation_request_id,
    v_sequence,p_request.disposition_code,p_request.evidence_reference_hash,v_state.state_code,v_new_state,v_audit_id);
  IF v_new_state <> v_state.state_code THEN
    INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(
      transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,
      audit_event_id,principal_id,correlation_id
    ) VALUES (v_transition_id,p_request.tenant_id,p_request.location_id,p_request.action_id,v_state.state_code,v_new_state,
      v_state.state_version,v_state.state_version+1,'RECONCILIATION_' || p_request.disposition_code,'request_reconciliation_v1',
      v_audit_id,p_request.principal_id,p_request.correlation_id);
    UPDATE freebyrd_action_ledger_delivery.action_state_current AS s
      SET state_code=v_new_state, state_version=s.state_version+1, last_transition_id=v_transition_id, updated_at=clock_timestamp()
      WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id AND s.state_version=v_state.state_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_VERSION_CONFLICT'; END IF;
  END IF;
  v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_RECONCILIATION_DISPOSITION',lower(p_request.action_id::text),
    v_new_state,p_request.disposition_code,v_sequence::text,p_request.evidence_reference_hash),'UTF8')),'hex');
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_request.tenant_id, p_request.location_id, p_request.principal_id,
    'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', p_request.action_id, 'U4_RECONCILIATION_DISPOSITION', v_new_state,
    p_request.correlation_id, NULL, 'reconciliation:' || lower(v_request.reconciliation_request_id::text) || ':' || v_sequence::text, v_payload);
  RETURN QUERY SELECT p_request.action_id, v_request.reconciliation_request_id, 'DISPOSITION_RECORDED'::text, v_new_state;
END $$;

-- 6. Verification runtime: synthetic handoff only; cannot close, resolve or notify.
CREATE FUNCTION freebyrd_action_ledger_delivery.record_synthetic_verification_handoff_v1(
  p_request freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1
) RETURNS TABLE(action_id uuid, handoff_id uuid, classification text, state text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_action record;
  v_state record;
  v_existing record;
  v_handoff_id uuid := gen_random_uuid();
  v_audit_id uuid := gen_random_uuid();
  v_transition_id uuid := gen_random_uuid();
  v_new_state text;
  v_rows integer;
  v_payload text;
BEGIN
  IF p_request IS NULL OR p_request.contract_version IS DISTINCT FROM 'freebyrd.u4.verification-handoff/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
       p_request.action_id, p_request.handoff_kind, p_request.evidence_origin, p_request.evidence_digest) > 0
     OR p_request.handoff_kind NOT IN ('SYNTHETIC_VERIFIED','UNRESOLVED')
     OR p_request.evidence_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_REQUEST_INVALID';
  END IF;
  IF p_request.evidence_origin <> 'LOCAL_SIMULATOR' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_EVIDENCE_INVALID';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);

  SELECT a.* INTO v_action FROM freebyrd_action_ledger_delivery.controlled_action AS a
    WHERE a.tenant_id=p_request.tenant_id AND a.action_id=p_request.action_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ACTION_NOT_FOUND'; END IF;
  IF v_action.location_id IS DISTINCT FROM p_request.location_id OR v_action.scope_kind IS DISTINCT FROM p_request.scope_kind THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  SELECT s.* INTO v_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
    WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id FOR UPDATE;
  SELECT h.* INTO v_existing FROM freebyrd_action_ledger_delivery.action_verification_handoff AS h
    WHERE h.tenant_id=p_request.tenant_id AND h.action_id=p_request.action_id AND h.handoff_kind=p_request.handoff_kind;
  IF FOUND THEN
    IF v_existing.evidence_digest = p_request.evidence_digest
       AND v_existing.evidence_result_id IS NOT DISTINCT FROM p_request.evidence_result_id THEN
      RETURN QUERY SELECT p_request.action_id, v_existing.handoff_id, 'DUPLICATE'::text, v_state.state_code;
      RETURN;
    END IF;
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_CONFLICT';
  END IF;

  IF p_request.handoff_kind = 'SYNTHETIC_VERIFIED' THEN
    IF v_state.state_code NOT IN ('SUBMITTED','SIMULATED_ACCEPTANCE_SHAPE') THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_STATE_INVALID';
    END IF;
    IF p_request.evidence_result_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM freebyrd_action_ledger_delivery.action_execution_result AS r
      WHERE r.tenant_id=p_request.tenant_id AND r.result_id=p_request.evidence_result_id AND r.action_id=p_request.action_id
        AND r.simulator_digest=p_request.evidence_digest AND r.origin='LOCAL_SIMULATOR'
        AND r.result_class IN ('SUBMISSION_SHAPE','SIMULATED_ACCEPTANCE_SHAPE')) THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_EVIDENCE_INVALID';
    END IF;
    v_new_state := 'VERIFIED_SYNTHETIC_EVIDENCE';
  ELSE
    IF v_state.state_code NOT IN ('UNKNOWN','PENDING') THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_STATE_INVALID';
    END IF;
    IF p_request.evidence_result_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM freebyrd_action_ledger_delivery.action_execution_result AS r
      WHERE r.tenant_id=p_request.tenant_id AND r.result_id=p_request.evidence_result_id AND r.action_id=p_request.action_id) THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_HANDOFF_EVIDENCE_INVALID';
    END IF;
    v_new_state := v_state.state_code;
  END IF;

  INSERT INTO freebyrd_action_ledger_delivery.action_verification_handoff(
    handoff_id,tenant_id,location_id,action_id,handoff_kind,evidence_result_id,evidence_digest,evidence_origin,audit_event_id
  ) VALUES (v_handoff_id,p_request.tenant_id,p_request.location_id,p_request.action_id,p_request.handoff_kind,
    p_request.evidence_result_id,p_request.evidence_digest,'LOCAL_SIMULATOR',v_audit_id);
  IF v_new_state <> v_state.state_code THEN
    INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(
      transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,
      audit_event_id,principal_id,correlation_id
    ) VALUES (v_transition_id,p_request.tenant_id,p_request.location_id,p_request.action_id,v_state.state_code,v_new_state,
      v_state.state_version,v_state.state_version+1,'SYNTHETIC_VERIFICATION_HANDOFF','record_synthetic_verification_handoff_v1',
      v_audit_id,p_request.principal_id,p_request.correlation_id);
    UPDATE freebyrd_action_ledger_delivery.action_state_current AS s
      SET state_code=v_new_state, state_version=s.state_version+1, last_transition_id=v_transition_id, updated_at=clock_timestamp()
      WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id AND s.state_version=v_state.state_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_VERSION_CONFLICT'; END IF;
  END IF;
  v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_VERIFICATION_HANDOFF_RECORDED',lower(p_request.action_id::text),
    v_new_state,p_request.handoff_kind,p_request.evidence_digest),'UTF8')),'hex');
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_request.tenant_id, p_request.location_id, p_request.principal_id,
    'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', p_request.action_id, 'U4_VERIFICATION_HANDOFF_RECORDED', v_new_state,
    p_request.correlation_id, NULL, 'handoff:' || lower(v_handoff_id::text), v_payload);
  RETURN QUERY SELECT p_request.action_id, v_handoff_id, 'HANDOFF_RECORDED'::text, v_new_state;
END $$;

-- 7. Worker runtime: expired-claim recovery. Pre-attempt => releasable under a new generation; post-attempt => UNKNOWN, never reissue.
CREATE FUNCTION freebyrd_action_ledger_delivery.release_expired_local_claim_v1(
  p_request freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1
) RETURNS TABLE(action_id uuid, lease_generation bigint, classification text, state text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_action record;
  v_state record;
  v_claim record;
  v_plan record;
  v_now timestamptz := clock_timestamp();
  v_audit_id uuid := gen_random_uuid();
  v_transition_id uuid := gen_random_uuid();
  v_classification text;
  v_new_state text;
  v_rows integer;
  v_payload text;
BEGIN
  IF p_request IS NULL OR p_request.contract_version IS DISTINCT FROM 'freebyrd.u4.claim-recovery/1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECOVERY_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_id, p_request.correlation_id,
       p_request.action_id, p_request.lease_generation, p_request.worker_id) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_RECOVERY_REQUEST_INVALID';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);

  SELECT a.* INTO v_action FROM freebyrd_action_ledger_delivery.controlled_action AS a
    WHERE a.tenant_id=p_request.tenant_id AND a.action_id=p_request.action_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_ACTION_NOT_FOUND'; END IF;
  IF v_action.location_id IS DISTINCT FROM p_request.location_id OR v_action.scope_kind IS DISTINCT FROM p_request.scope_kind THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_SCOPE_CONTEXT_MISMATCH';
  END IF;
  SELECT s.* INTO v_state FROM freebyrd_action_ledger_delivery.action_state_current AS s
    WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id FOR UPDATE;
  SELECT c.* INTO v_claim FROM freebyrd_action_ledger_delivery.action_delivery_claim AS c
    WHERE c.tenant_id=p_request.tenant_id AND c.action_id=p_request.action_id FOR UPDATE;
  IF NOT FOUND OR v_claim.claim_status <> 'ACTIVE' OR v_claim.lease_generation <> p_request.lease_generation THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_FENCE_STALE';
  END IF;
  IF v_claim.lease_expires_at > v_now THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_CLAIM_NOT_EXPIRED';
  END IF;

  IF v_state.state_code = 'DISPATCH_ELIGIBLE' AND NOT EXISTS (
      SELECT 1 FROM freebyrd_action_ledger_delivery.action_delivery_attempt AS t
      WHERE t.tenant_id=p_request.tenant_id AND t.action_id=p_request.action_id) THEN
    v_classification := 'RELEASED_PRE_ATTEMPT';
    v_new_state := 'DISPATCH_ELIGIBLE';
    UPDATE freebyrd_action_ledger_delivery.action_delivery_claim AS c
      SET claim_status='RELEASED', claim_version=c.claim_version+1, updated_at=clock_timestamp()
      WHERE c.claim_id=v_claim.claim_id AND c.claim_version=v_claim.claim_version;
  ELSIF v_state.state_code = 'ATTEMPTED' AND NOT EXISTS (
      SELECT 1 FROM freebyrd_action_ledger_delivery.action_execution_result AS r
      WHERE r.tenant_id=p_request.tenant_id AND r.attempt_id=v_claim.attempt_id) THEN
    v_classification := 'UNKNOWN_POST_ATTEMPT';
    v_new_state := 'UNKNOWN';
    UPDATE freebyrd_action_ledger_delivery.action_delivery_claim AS c
      SET claim_status='EXPIRED_UNKNOWN', claim_version=c.claim_version+1, updated_at=clock_timestamp()
      WHERE c.claim_id=v_claim.claim_id AND c.claim_version=v_claim.claim_version;
    INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(
      transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,
      audit_event_id,principal_id,correlation_id
    ) VALUES (v_transition_id,p_request.tenant_id,p_request.location_id,p_request.action_id,'ATTEMPTED','UNKNOWN',
      v_state.state_version,v_state.state_version+1,'CLAIM_EXPIRED_POST_ATTEMPT','release_expired_local_claim_v1',v_audit_id,
      p_request.principal_id,p_request.correlation_id);
    UPDATE freebyrd_action_ledger_delivery.action_state_current AS s
      SET state_code='UNKNOWN', state_version=s.state_version+1, last_transition_id=v_transition_id, updated_at=clock_timestamp()
      WHERE s.tenant_id=p_request.tenant_id AND s.action_id=p_request.action_id AND s.state_version=v_state.state_version;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> 1 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_STATE_VERSION_CONFLICT'; END IF;
    SELECT o.fallback_reference_hash INTO v_plan FROM freebyrd_action_ledger_delivery.action_outcome_plan_snapshot AS o
      WHERE o.tenant_id=p_request.tenant_id AND o.action_id=p_request.action_id;
    INSERT INTO freebyrd_action_ledger_delivery.action_reconciliation_request(
      reconciliation_request_id,tenant_id,location_id,action_id,origin_code,fallback_reference_hash,audit_event_id
    ) VALUES (gen_random_uuid(),p_request.tenant_id,p_request.location_id,p_request.action_id,'CLAIM_EXPIRED_POST_ATTEMPT',
      v_plan.fallback_reference_hash,v_audit_id)
    ON CONFLICT ON CONSTRAINT action_reconciliation_request_one_per_action DO NOTHING;
  ELSE
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U4_CLAIM_RECOVERY_NOT_APPLICABLE';
  END IF;

  v_payload := encode(sha256(convert_to(concat_ws('|','freebyrd.u4.audit/1','U4_CLAIM_' || v_classification,lower(p_request.action_id::text),
    v_new_state,p_request.lease_generation::text,lower(p_request.worker_id::text)),'UTF8')),'hex');
  PERFORM freebyrd_evidence_audit.append_audit_event(v_audit_id, p_request.tenant_id, p_request.location_id, p_request.principal_id,
    'SYNTHETIC_U4', 'U4_CONTROLLED_ACTION', p_request.action_id, 'U4_CLAIM_' || v_classification, v_new_state,
    p_request.correlation_id, NULL, 'recovery:' || lower(p_request.action_id::text) || ':' || p_request.lease_generation::text, v_payload);
  RETURN QUERY SELECT p_request.action_id, p_request.lease_generation, v_classification, v_new_state;
END $$;

REVOKE ALL ON FUNCTION
  freebyrd_action_ledger_delivery.accept_authorized_action_intent_v1(freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1),
  freebyrd_action_ledger_delivery.claim_local_dispatch_v1(freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1),
  freebyrd_action_ledger_delivery.recheck_and_begin_simulated_attempt_v1(freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1),
  freebyrd_action_ledger_delivery.record_simulator_result_v1(freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1),
  freebyrd_action_ledger_delivery.request_reconciliation_v1(freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1),
  freebyrd_action_ledger_delivery.record_synthetic_verification_handoff_v1(freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1),
  freebyrd_action_ledger_delivery.release_expired_local_claim_v1(freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.accept_authorized_action_intent_v1(freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1) TO fb_api_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.claim_local_dispatch_v1(freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1) TO fb_worker_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.release_expired_local_claim_v1(freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1) TO fb_worker_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.recheck_and_begin_simulated_attempt_v1(freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1) TO fb_provider_action_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.record_simulator_result_v1(freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1) TO fb_provider_action_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.request_reconciliation_v1(freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1) TO fb_verification;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.record_synthetic_verification_handoff_v1(freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1) TO fb_verification;

COMMENT ON FUNCTION freebyrd_action_ledger_delivery.accept_authorized_action_intent_v1(freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1) IS 'U4 port 1 (fb_api_runtime): validates a complete typed ActionIntentV1, recomputes its digest, requires a fresh M107 LOCAL_SYNTHETIC_ELIGIBLE fact, and atomically composes one Unit 2 reservation/audit/PENDING outbox with U4 lineage, inbox and one U4 audit event. Duplicate/conflict/consequence-owned inputs write no reservation, audit or outbox. No provider dispatch.';
COMMENT ON FUNCTION freebyrd_action_ledger_delivery.claim_local_dispatch_v1(freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1) IS 'U4 port 2 (fb_worker_runtime): claims one causal-lane head with row locks and SKIP LOCKED; records worker UUID, server-time lease, monotonic generation and token hash only. A claim is not authority.';
COMMENT ON FUNCTION freebyrd_action_ledger_delivery.recheck_and_begin_simulated_attempt_v1(freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1) IS 'U4 port 3 (fb_provider_action_runtime): fenced fresh recheck (scope, principal, intent digest, revision, adapter, U6 reference, sealed server-side health/revocation fixture, fresh M107 Unit 3 fact) immediately before one LOCAL_SIMULATOR attempt. Outcomes ALLOW_LOCAL_SIMULATOR | BLOCKED (terminal) | UNKNOWN_HOLD (durable UNKNOWN + one reconciliation request; no re-attempt).';
COMMENT ON FUNCTION freebyrd_action_ledger_delivery.record_simulator_result_v1(freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1) IS 'U4 port 4 (fb_provider_action_runtime): fenced local simulator receipt/result; TIMEOUT/PARTIAL/CONTRADICTORY => UNKNOWN plus one reconciliation/fallback request. Never real acceptance, outcome, resolution or closure.';
COMMENT ON FUNCTION freebyrd_action_ledger_delivery.request_reconciliation_v1(freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1) IS 'U4 port 5 (fb_verification): reconciliation request/disposition for UNKNOWN/PENDING only; history preserved; no reissue or simulator invocation.';
COMMENT ON FUNCTION freebyrd_action_ledger_delivery.record_synthetic_verification_handoff_v1(freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1) IS 'U4 port 6 (fb_verification): exact local simulator evidence creates a synthetic non-authoritative handoff; UNRESOLVED handoff for UNKNOWN/PENDING; no case/notification/lifecycle mutation.';
COMMENT ON FUNCTION freebyrd_action_ledger_delivery.release_expired_local_claim_v1(freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1) IS 'U4 port 7 (fb_worker_runtime): expired pre-attempt claim released for a new generation; expired post-attempt claim without a result becomes UNKNOWN with one reconciliation request; never auto-reissues.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_action_ledger_delivery FROM fb_action_ledger_delivery_definer;
INSERT INTO freebyrd_control.unit4_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202610010205','action-ledger-delivery','Exact role/ACL, seven SECURITY DEFINER ports and catalog assertions.',1,
  'Grant D1 surface and U4 relation/type privileges; create seven definer-owned ports via SET ROLE; revoke temporary CREATE; assert catalog.','Short catalog locks in disposable empty synthetic database.',
  'Only D1 grants touch frozen objects; no table-backed helper/predecessor-table/DML/ownership/CREATE/grant option.','Discard synthetic database and reapply ordered migrations.',
  'db/verification/unit4-verification.sql#acl-ports','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;

-- Fail-closed catalog assertions (complete export/negative matrix is in apps/migration/src/unit4.ts and unit4-verification.sql).
DO $$
DECLARE
  v_count integer;
  v_fn record;
  v_expected text[] := ARRAY[
    'accept_authorized_action_intent_v1|fb_api_runtime',
    'claim_local_dispatch_v1|fb_worker_runtime',
    'recheck_and_begin_simulated_attempt_v1|fb_provider_action_runtime',
    'record_simulator_result_v1|fb_provider_action_runtime',
    'request_reconciliation_v1|fb_verification',
    'record_synthetic_verification_handoff_v1|fb_verification',
    'release_expired_local_claim_v1|fb_worker_runtime'];
  v_runtimes text[] := ARRAY['fb_api_runtime','fb_worker_runtime','fb_provider_action_runtime','fb_verification'];
  v_runtime text;
  v_item text;
BEGIN
  SELECT count(*) INTO v_count FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='freebyrd_action_ledger_delivery' AND pg_get_userbyid(p.proowner)='fb_action_ledger_delivery_definer';
  IF v_count <> 7 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_FUNCTION_COUNT:' || v_count; END IF;
  FOREACH v_item IN ARRAY v_expected LOOP
    SELECT p.oid, p.prosecdef, p.proconfig, p.pronargs, p.pronargdefaults, pg_get_userbyid(p.proowner) AS owner,
           (SELECT count(*) FROM pg_proc o WHERE o.pronamespace=p.pronamespace AND o.proname=p.proname) AS overloads
      INTO v_fn FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='freebyrd_action_ledger_delivery' AND p.proname=split_part(v_item,'|',1);
    IF NOT FOUND OR NOT v_fn.prosecdef OR v_fn.pronargs <> 1 OR v_fn.pronargdefaults <> 0 OR v_fn.overloads <> 1
       OR v_fn.owner <> 'fb_action_ledger_delivery_definer'
       OR v_fn.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, freebyrd_action_ledger_delivery, pg_temp']
       OR has_function_privilege('public', v_fn.oid, 'EXECUTE') THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_FUNCTION_CONTRACT:' || split_part(v_item,'|',1);
    END IF;
    FOREACH v_runtime IN ARRAY v_runtimes LOOP
      IF has_function_privilege(v_runtime, v_fn.oid, 'EXECUTE') <> (v_runtime = split_part(v_item,'|',2)) THEN
        RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_RUNTIME_EXECUTE:' || split_part(v_item,'|',1) || ':' || v_runtime;
      END IF;
    END LOOP;
  END LOOP;
  IF NOT has_schema_privilege('fb_action_ledger_delivery_definer','freebyrd_action_ledger_delivery','USAGE')
     OR has_schema_privilege('fb_action_ledger_delivery_definer','freebyrd_action_ledger_delivery','CREATE')
     OR has_schema_privilege('fb_action_ledger_delivery_definer','freebyrd_control','CREATE')
     OR has_schema_privilege('fb_action_ledger_delivery_definer','freebyrd_evidence_audit','CREATE')
     OR has_schema_privilege('fb_action_ledger_delivery_definer','freebyrd_policy_action','CREATE')
     OR (SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='freebyrd_action_ledger_delivery') <> 'fb_migration' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_SCHEMA_ACL';
  END IF;
  IF has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.visible_location_for_context(uuid,uuid)','EXECUTE')
     OR has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.assert_visible_location(uuid,uuid)','EXECUTE')
     OR has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.assert_visible_principal(uuid,uuid)','EXECUTE')
     OR has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_evidence_audit.verify_audit_chain(uuid)','EXECUTE')
     OR NOT has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.require_uuid_setting(text)','EXECUTE')
     OR NOT has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.optional_location_id()','EXECUTE')
     OR NOT has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_control.assert_scope_context(text)','EXECUTE')
     OR NOT has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)','EXECUTE')
     OR NOT has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_action_ledger_delivery.reserve_synthetic_action(uuid,uuid,text,uuid,text,uuid,text,text,text,uuid,uuid,uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_D1_SURFACE';
  END IF;
  SELECT count(*) INTO v_count FROM information_schema.role_table_grants g
    WHERE g.grantee='fb_action_ledger_delivery_definer'
      AND (g.table_schema,g.table_name) IN (('freebyrd_tenant_location','tenant'),('freebyrd_tenant_location','location'),
        ('freebyrd_identity_scope','principal'),('freebyrd_identity_scope','principal_scope'),('freebyrd_evidence_audit','audit_head'),
        ('freebyrd_evidence_audit','audit_event'),('freebyrd_action_ledger_delivery','normalized_consequence'),
        ('freebyrd_action_ledger_delivery','action_reservation'),('freebyrd_action_ledger_delivery','canonical_event_outbox'));
  IF v_count <> 0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_PREDECESSOR_TABLE_PRIVILEGE'; END IF;
  SELECT count(*) INTO v_count FROM information_schema.role_table_grants g
    WHERE g.table_schema='freebyrd_action_ledger_delivery' AND g.grantee=ANY(v_runtimes)
      AND g.table_name NOT IN ('normalized_consequence','action_reservation','canonical_event_outbox');
  IF v_count <> 0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_RUNTIME_TABLE_PRIVILEGE'; END IF;
  SELECT count(*) INTO v_count FROM information_schema.role_table_grants g
    WHERE g.table_schema='freebyrd_action_ledger_delivery' AND g.is_grantable='YES' AND g.grantee <> 'fb_migration';
  IF v_count <> 0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_GRANT_OPTION'; END IF;
  SELECT count(*) INTO v_count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='freebyrd_action_ledger_delivery' AND c.relkind='r'
      AND c.relname NOT IN ('normalized_consequence','action_reservation','canonical_event_outbox')
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'fb_migration');
  IF v_count <> 0 THEN RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_RLS_OR_OWNER'; END IF;
  IF has_function_privilege('fb_api_runtime','freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)','EXECUTE')
     OR has_function_privilege('fb_worker_runtime','freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)','EXECUTE')
     OR has_function_privilege('fb_provider_action_runtime','freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)','EXECUTE')
     OR has_function_privilege('fb_verification','freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)','EXECUTE')
     OR has_function_privilege('public','freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)','EXECUTE')
     OR NOT has_function_privilege('fb_action_ledger_delivery_definer','freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)','EXECUTE') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT4_CATALOG_M107_EXECUTE';
  END IF;
END $$;
