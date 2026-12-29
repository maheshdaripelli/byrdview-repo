-- up migration
-- unit3_additive_control: migration_id=202610010107; module_owner=policy-action; schema_version=1; purpose=Rev-5 D2 narrow additive Unit 3 current-fact read for the Unit 4 execution-time recheck.
-- unit3_additive_control: forward_plan=add one typed request composite and one SECURITY DEFINER read in freebyrd_policy_action; grant namespace USAGE, request-type USAGE and function EXECUTE only to fb_action_ledger_delivery_definer.
-- unit3_additive_control: lock_availability=short catalog locks in an empty disposable synthetic database only.
-- unit3_additive_control: compatibility=M101-M106 bytes, roles, relations, callables and grants unchanged; no table, sequence, DML, ownership, CREATE, membership or grant option is added; LOCAL_SYNTHETIC_ELIGIBLE is not an effect authorization.
-- unit3_additive_control: local_recovery=discard synthetic database and reapply Unit 2, Unit 3, this migration, then Unit 4 M201-M205.
-- unit3_additive_control: validation=db/verification/unit4-verification.sql#m107; recovery_owner=Backend Architecture & Coder-Package Lead.
-- unit3_additive_control: placement=db/migrations/unit3-additive (Founder decision 2026-10-03); applied and hash-checked by apps/migration/src/unit4.ts before M201.

DO $$
DECLARE v_role record;
BEGIN
  SELECT rolcanlogin,rolsuper,rolinherit,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
    INTO v_role FROM pg_roles WHERE rolname='fb_action_ledger_delivery_definer';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_M107_U4_DEFINER_PRECONDITION_MISSING';
  END IF;
  IF v_role.rolcanlogin OR v_role.rolsuper OR v_role.rolinherit OR v_role.rolcreatedb
     OR v_role.rolcreaterole OR v_role.rolreplication OR v_role.rolbypassrls THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_M107_U4_DEFINER_PRECONDITION_INVALID';
  END IF;
  IF to_regprocedure('freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1)') IS NOT NULL
     OR to_regtype('freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_M107_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_policy_action_definer;
CREATE TYPE freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1 AS (
  contract_name text,
  request_id uuid,
  idempotency_key uuid,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  action_intent_id uuid,
  action_intent_digest bytea,
  policy_decision_id uuid,
  configuration_revision_id uuid,
  configuration_state_event_id uuid,
  authority_assignment_id uuid,
  required_capability_profile_code text,
  required_capability_profile_digest bytea,
  required_recheck_profile_digest bytea
);
COMMENT ON TYPE freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1 IS 'Rev-5 D2 M107 typed request: inputs locate/bind persisted Unit 3 facts only; none is an asserted policy, configuration, platform, approval, allow or result fact.';

CREATE FUNCTION freebyrd_policy_action.read_current_u4_recheck_fact_v1(
  p_request freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1
) RETURNS TABLE(
  request_id uuid,
  server_read_at_utc timestamptz,
  tenant_id uuid,
  location_id uuid,
  scope_kind text,
  principal_id uuid,
  correlation_id uuid,
  policy_decision_id uuid,
  policy_decision_digest bytea,
  policy_decision_class text,
  policy_is_synthetic boolean,
  configuration_revision_id uuid,
  configuration_revision_digest bytea,
  configuration_state_event_id uuid,
  configuration_state_event_digest bytea,
  configuration_state text,
  configuration_effective_from timestamptz,
  configuration_effective_until timestamptz,
  authority_assignment_id uuid,
  assignment_status text,
  platform_epoch bigint,
  platform_state text,
  platform_reference_digest bytea,
  canonical_scope_status text,
  local_simulator_disposition text,
  reason_code text,
  current_fact_digest bytea
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_policy_action, freebyrd_configuration_authority, freebyrd_platform_control, freebyrd_canonical_lifecycle, freebyrd_control, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_ctx_tenant uuid;
  v_ctx_principal uuid;
  v_ctx_correlation uuid;
  v_ctx_location uuid;
  v_scope_kind text;
  v_scope_key uuid;
  v_policy record;
  v_revision record;
  v_state record;
  v_latest record;
  v_platform record;
  v_assignment_status text := 'UNKNOWN';
  v_scope_status text := 'INACTIVE_OR_UNKNOWN';
  v_disposition text := 'LOCAL_SYNTHETIC_ELIGIBLE';
  v_reason text := 'ELIGIBLE';
  v_policy_found boolean := false;
  v_revision_found boolean := false;
  v_state_found boolean := false;
  v_platform_found boolean := false;
  v_message text;
  v_canonical text;
  v_digest bytea;
BEGIN
  -- 1. Closed typed request. Any malformed request is BLOCKED; nothing is read on its behalf.
  IF p_request IS NULL
     OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u3-current-fact-read/1'
     OR p_request.request_id IS NULL OR p_request.idempotency_key IS NULL
     OR p_request.tenant_id IS NULL OR p_request.scope_kind IS NULL
     OR p_request.scope_kind NOT IN ('TENANT','LOCATION')
     OR (p_request.scope_kind='TENANT' AND p_request.location_id IS NOT NULL)
     OR (p_request.scope_kind='LOCATION' AND p_request.location_id IS NULL)
     OR p_request.principal_id IS NULL OR p_request.correlation_id IS NULL
     OR p_request.action_intent_id IS NULL OR p_request.policy_decision_id IS NULL
     OR p_request.configuration_revision_id IS NULL OR p_request.configuration_state_event_id IS NULL
     OR p_request.required_capability_profile_code IS NULL
     OR p_request.action_intent_digest IS NULL OR octet_length(p_request.action_intent_digest) <> 32
     OR p_request.required_capability_profile_digest IS NULL OR octet_length(p_request.required_capability_profile_digest) <> 32
     OR p_request.required_recheck_profile_digest IS NULL OR octet_length(p_request.required_recheck_profile_digest) <> 32
  THEN
    v_disposition := 'BLOCKED'; v_reason := 'REQUEST_INVALID';
  END IF;

  -- 2. Typed/context equality before any fact read.
  IF v_disposition = 'LOCAL_SYNTHETIC_ELIGIBLE' THEN
    BEGIN
      v_ctx_tenant := freebyrd_control.require_uuid_setting('app.tenant_id');
      v_ctx_principal := freebyrd_control.require_uuid_setting('app.principal_id');
      v_ctx_correlation := freebyrd_control.require_uuid_setting('app.correlation_id');
      v_ctx_location := freebyrd_control.optional_location_id();
    EXCEPTION
      WHEN serialization_failure OR deadlock_detected OR lock_not_available OR query_canceled THEN RAISE;
      WHEN OTHERS THEN v_disposition := 'BLOCKED'; v_reason := 'CONTEXT_INVALID';
    END;
  END IF;
  IF v_disposition = 'LOCAL_SYNTHETIC_ELIGIBLE' AND (
       v_ctx_tenant IS DISTINCT FROM p_request.tenant_id
       OR v_ctx_principal IS DISTINCT FROM p_request.principal_id
       OR v_ctx_correlation IS DISTINCT FROM p_request.correlation_id
       OR v_ctx_location IS DISTINCT FROM p_request.location_id) THEN
    v_disposition := 'BLOCKED'; v_reason := 'CONTEXT_MISMATCH';
  END IF;

  IF v_disposition = 'LOCAL_SYNTHETIC_ELIGIBLE' THEN
    v_scope_kind := p_request.scope_kind;
    v_scope_key := COALESCE(p_request.location_id,'00000000-0000-0000-0000-000000000000'::uuid);

    -- 3. Frozen canonical lifecycle port (non-data-returning); failure is restrictive, never a fallback read.
    BEGIN
      PERFORM freebyrd_canonical_lifecycle.assert_active_canonical_scope_v1(p_request.tenant_id, p_request.location_id, p_request.principal_id);
      v_scope_status := 'ACTIVE';
    EXCEPTION
      WHEN serialization_failure OR deadlock_detected OR lock_not_available OR query_canceled THEN RAISE;
      WHEN OTHERS THEN v_scope_status := 'INACTIVE_OR_UNKNOWN';
    END;

    -- 4. Frozen assignment-status port when an assignment is supplied.
    IF p_request.authority_assignment_id IS NOT NULL THEN
      BEGIN
        PERFORM freebyrd_configuration_authority.assert_active_assignment_v1(p_request.tenant_id, p_request.authority_assignment_id, p_request.principal_id, 'OWNER_EFFECTIVE_STATE');
        v_assignment_status := 'ACTIVE_SYNTHETIC';
      EXCEPTION
        WHEN serialization_failure OR deadlock_detected OR lock_not_available OR query_canceled THEN RAISE;
        WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
          v_assignment_status := CASE
            WHEN v_message = 'FB_ASSIGNMENT_EXPIRED_OR_NOT_EFFECTIVE' THEN 'EXPIRED'
            WHEN v_message = 'FB_ASSIGNMENT_REVOKED' THEN 'REVOKED'
            ELSE 'UNKNOWN' END;
      END;
    END IF;

    -- 5. Frozen current platform restriction port.
    SELECT * INTO v_platform FROM freebyrd_platform_control.read_current_platform_restriction_v1();
    v_platform_found := FOUND;

    -- 6. Own policy-decision row only (FORCE RLS scoped by the caller context).
    SELECT * INTO v_policy FROM freebyrd_policy_action.policy_decision AS d
      WHERE d.tenant_id=p_request.tenant_id AND d.policy_decision_id=p_request.policy_decision_id;
    v_policy_found := FOUND;

    -- 7. Already M105-authorized scoped configuration revision/state rows only.
    SELECT * INTO v_revision FROM freebyrd_configuration_authority.configuration_revision AS r
      WHERE r.tenant_id=p_request.tenant_id AND r.scope_kind=v_scope_kind AND r.scope_location_key=v_scope_key
        AND r.configuration_revision_id=p_request.configuration_revision_id;
    v_revision_found := FOUND;
    IF v_revision_found THEN
      SELECT * INTO v_state FROM freebyrd_configuration_authority.configuration_state_event AS s
        WHERE s.tenant_id=p_request.tenant_id AND s.scope_kind=v_scope_kind AND s.scope_location_key=v_scope_key
          AND s.configuration_revision_id=p_request.configuration_revision_id
          AND s.configuration_state_event_id=p_request.configuration_state_event_id;
      v_state_found := FOUND;
      SELECT * INTO v_latest FROM freebyrd_configuration_authority.configuration_state_event AS s
        WHERE s.tenant_id=p_request.tenant_id AND s.scope_kind=v_scope_kind AND s.scope_location_key=v_scope_key
          AND s.configuration_revision_id=p_request.configuration_revision_id
        ORDER BY s.event_sequence DESC LIMIT 1;
    END IF;

    -- 8. Closed restrictive derivation. First failing fact wins; UNKNOWN only for unknown platform truth.
    IF NOT v_platform_found OR v_platform.state IS DISTINCT FROM 'KNOWN_UNRESTRICTED' AND v_platform.state IS DISTINCT FROM 'RELEASED' THEN
      IF v_platform_found AND v_platform.state = 'ACTIVE' THEN
        v_disposition := 'BLOCKED'; v_reason := 'PLATFORM_RESTRICTION_ACTIVE';
      ELSE
        v_disposition := 'UNKNOWN'; v_reason := 'PLATFORM_STATE_UNKNOWN';
      END IF;
    ELSIF v_platform.freshness_status IS DISTINCT FROM 'CURRENT' THEN
      v_disposition := 'UNKNOWN'; v_reason := 'PLATFORM_FACT_NOT_CURRENT';
    ELSIF v_scope_status <> 'ACTIVE' THEN
      v_disposition := 'BLOCKED'; v_reason := 'CANONICAL_SCOPE_INACTIVE_OR_UNKNOWN';
    ELSIF p_request.authority_assignment_id IS NULL THEN
      v_disposition := 'BLOCKED'; v_reason := 'ASSIGNMENT_REQUIRED';
    ELSIF v_assignment_status <> 'ACTIVE_SYNTHETIC' THEN
      v_disposition := 'BLOCKED'; v_reason := 'ASSIGNMENT_' || v_assignment_status;
    ELSIF NOT v_policy_found THEN
      v_disposition := 'BLOCKED'; v_reason := 'POLICY_DECISION_UNAVAILABLE';
    ELSIF v_policy.location_id IS DISTINCT FROM p_request.location_id
       OR v_policy.request_principal_id IS DISTINCT FROM p_request.principal_id
       OR v_policy.configuration_revision_id IS DISTINCT FROM p_request.configuration_revision_id
       OR v_policy.configuration_state_event_id IS DISTINCT FROM p_request.configuration_state_event_id
       OR v_policy.authority_assignment_id IS DISTINCT FROM p_request.authority_assignment_id THEN
      v_disposition := 'BLOCKED'; v_reason := 'POLICY_DECISION_BINDING_MISMATCH';
    ELSIF v_policy.is_synthetic IS NOT TRUE OR v_policy.decision_class <> 'F0_ONLY' THEN
      v_disposition := 'BLOCKED'; v_reason := 'POLICY_DECISION_NOT_LOCAL_ELIGIBLE';
    ELSIF v_policy.platform_restriction_epoch IS DISTINCT FROM v_platform.restriction_epoch
       OR v_policy.platform_restriction_reference_hash IS DISTINCT FROM v_platform.state_reference_hash THEN
      v_disposition := 'BLOCKED'; v_reason := 'POLICY_DECISION_PLATFORM_STALE';
    ELSIF NOT v_revision_found OR NOT v_state_found THEN
      v_disposition := 'BLOCKED'; v_reason := 'CONFIGURATION_UNAVAILABLE';
    ELSIF v_latest.configuration_state_event_id IS DISTINCT FROM p_request.configuration_state_event_id THEN
      v_disposition := 'BLOCKED'; v_reason := 'CONFIGURATION_STATE_NOT_CURRENT';
    ELSIF v_state.to_state NOT IN ('DRAFT','PENDING_OWNER_APPROVAL') THEN
      v_disposition := 'BLOCKED'; v_reason := 'CONFIGURATION_STATE_NOT_LOCAL_ELIGIBLE';
    ELSIF (v_revision.effective_from IS NOT NULL AND v_revision.effective_from > v_now)
       OR (v_revision.effective_until IS NOT NULL AND v_revision.effective_until <= v_now) THEN
      v_disposition := 'BLOCKED'; v_reason := 'CONFIGURATION_NOT_EFFECTIVE';
    ELSIF p_request.required_capability_profile_code <> 'U4_LOCAL_SIMULATOR_SEALED_V1'
       OR p_request.required_capability_profile_digest <> sha256(convert_to('freebyrd.u4.local-simulator.capability-profile/1','UTF8'))
       OR p_request.required_recheck_profile_digest <> sha256(convert_to('freebyrd.u4.local-simulator.recheck-profile/1','UTF8')) THEN
      v_disposition := 'BLOCKED'; v_reason := 'CAPABILITY_PROFILE_UNSUPPORTED';
    END IF;
  END IF;

  -- 9. Server-computed digest over the literal returned facts, including server read time.
  v_canonical := concat_ws('|',
    'freebyrd.u3-current-fact/1',
    COALESCE(lower(p_request.request_id::text),'-'),
    to_char(v_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    COALESCE(lower(p_request.tenant_id::text),'-'),
    COALESCE(lower(p_request.location_id::text),'-'),
    COALESCE(p_request.scope_kind,'-'),
    COALESCE(lower(p_request.principal_id::text),'-'),
    COALESCE(lower(p_request.correlation_id::text),'-'),
    COALESCE(lower(p_request.action_intent_id::text),'-'),
    COALESCE(encode(p_request.action_intent_digest,'hex'),'-'),
    CASE WHEN v_policy_found THEN lower(v_policy.policy_decision_id::text) ELSE '-' END,
    CASE WHEN v_policy_found THEN v_policy.canonical_payload_hash ELSE '-' END,
    CASE WHEN v_policy_found THEN v_policy.decision_class ELSE '-' END,
    CASE WHEN v_revision_found THEN v_revision.canonical_payload_hash ELSE '-' END,
    CASE WHEN v_state_found THEN v_state.state_payload_hash ELSE '-' END,
    CASE WHEN v_state_found THEN v_state.to_state ELSE '-' END,
    COALESCE(lower(p_request.authority_assignment_id::text),'-'),
    v_assignment_status,
    CASE WHEN v_platform_found THEN v_platform.restriction_epoch::text ELSE '-' END,
    CASE WHEN v_platform_found THEN COALESCE(v_platform.state,'-') ELSE '-' END,
    CASE WHEN v_platform_found THEN COALESCE(v_platform.state_reference_hash,'-') ELSE '-' END,
    v_scope_status,
    v_disposition,
    v_reason
  );
  v_digest := sha256(convert_to(v_canonical,'UTF8'));

  RETURN QUERY SELECT
    p_request.request_id,
    v_now,
    p_request.tenant_id,
    p_request.location_id,
    p_request.scope_kind,
    p_request.principal_id,
    p_request.correlation_id,
    CASE WHEN v_policy_found THEN v_policy.policy_decision_id END,
    CASE WHEN v_policy_found THEN decode(v_policy.canonical_payload_hash,'hex') END,
    CASE WHEN v_policy_found THEN v_policy.decision_class END,
    CASE WHEN v_policy_found THEN v_policy.is_synthetic END,
    CASE WHEN v_revision_found THEN v_revision.configuration_revision_id END,
    CASE WHEN v_revision_found THEN decode(v_revision.canonical_payload_hash,'hex') END,
    CASE WHEN v_state_found THEN v_state.configuration_state_event_id END,
    CASE WHEN v_state_found THEN decode(v_state.state_payload_hash,'hex') END,
    CASE WHEN v_state_found THEN v_state.to_state END,
    CASE WHEN v_revision_found THEN v_revision.effective_from END,
    CASE WHEN v_revision_found THEN v_revision.effective_until END,
    p_request.authority_assignment_id,
    v_assignment_status,
    CASE WHEN v_platform_found THEN v_platform.restriction_epoch END,
    CASE WHEN v_platform_found THEN v_platform.state END,
    CASE WHEN v_platform_found AND v_platform.state_reference_hash IS NOT NULL THEN decode(v_platform.state_reference_hash,'hex') END,
    v_scope_status,
    v_disposition,
    v_reason,
    v_digest;
END $$;
COMMENT ON FUNCTION freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1) IS 'Rev-5 D2 M107 narrow current-fact read for the Unit 4 recheck only. LOCAL_SYNTHETIC_ELIGIBLE is a closed local no-effect rule over persisted Unit 3 facts, never ALLOW_F2 or an external-effect permit. Missing/stale/mismatched facts are BLOCKED or UNKNOWN; no fallback table read.';
REVOKE ALL ON TYPE freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1 FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1) FROM PUBLIC;
GRANT USAGE ON TYPE freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1 TO fb_action_ledger_delivery_definer;
GRANT EXECUTE ON FUNCTION freebyrd_policy_action.read_current_u4_recheck_fact_v1(freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1) TO fb_action_ledger_delivery_definer;
RESET ROLE;

-- Namespace resolution only for the sole grantee; the schema owner issues it.
SET ROLE fb_migration;
GRANT USAGE ON SCHEMA freebyrd_policy_action TO fb_action_ledger_delivery_definer;
RESET ROLE;
