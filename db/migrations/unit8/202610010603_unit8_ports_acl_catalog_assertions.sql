-- up migration
-- unit8_control: migration_id=202610010603; module_owner=migration-readiness; schema_version=1; purpose=Unit 8 M603: readiness read port, the exact six-entry predecessor composition, U8 caller/target ACLs, the sole immutable target-registry row and fail-closed catalog assertions.
-- unit8_control: forward_plan=assert M602 and the empty registry; final-owner read port; grants without grant option only; migration-owner registry insert; no predecessor relation/sequence privilege; no U9 role/grant; no Unit 7 route change.
-- unit8_control: lock_availability=short catalog locks in an empty disposable local/synthetic database only.
-- unit8_control: compatibility=additive ACL only; the only predecessor delta is six USAGE/EXECUTE grants to fb_migration_readiness_definer.
-- unit8_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit8_control: local_recovery=destroy the run-owned database and reapply Units 2-7, the U8 role fixture, then M601-M603; never a production rollback plan.
-- unit8_control: validation=db/verification/unit8-verification.sql; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF (SELECT count(*) FROM freebyrd_migration_readiness.unit8_migration_metadata
      WHERE migration_id IN ('202610010601','202610010602')) <> 2 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_PREDECESSOR_M602_MISSING';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_migration_readiness.unit8_migration_metadata WHERE migration_id = '202610010603') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_CATALOG_COLLISION';
  END IF;
  -- M602 created the registry relation empty; the fixture has not seeded target status before M603.
  IF EXISTS (SELECT 1 FROM freebyrd_migration_readiness.rehearsal_target_registry)
     OR EXISTS (SELECT 1 FROM freebyrd_migration_readiness.synthetic_rehearsal_target_status) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_PREDECESSOR_REGISTRY_NOT_EMPTY';
  END IF;
END $$;

SET ROLE fb_migration;
CREATE TYPE freebyrd_migration_readiness.fb_u8_readiness_read_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, classification text, provenance_digest bytea, request_digest bytea,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  source_entity_id uuid, run_id uuid, purpose_code text
);
REVOKE ALL ON TYPE freebyrd_migration_readiness.fb_u8_readiness_read_request_v1 FROM PUBLIC;
GRANT USAGE ON TYPE freebyrd_migration_readiness.fb_u8_readiness_read_request_v1 TO fb_migration_readiness_definer;
GRANT CREATE ON SCHEMA freebyrd_migration_readiness TO fb_migration_readiness_definer;
RESET ROLE;

SET ROLE fb_migration_readiness_definer;

-- §5.2 read_migration_readiness_v1: redacted evidence/gap/readiness summary; READY is never an activation permission.
CREATE FUNCTION freebyrd_migration_readiness.read_migration_readiness_v1(
  p_request freebyrd_migration_readiness.fb_u8_readiness_read_request_v1
) RETURNS TABLE(subject_id uuid, classification text, state text, evidence_digest bytea, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_entity record;
  v_assessment record;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u8.readiness-read'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.actor_ref, p_request.correlation_id, p_request.classification,
       p_request.provenance_digest, p_request.request_digest, p_request.source_entity_id, p_request.purpose_code) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.provenance_digest) <> 32 OR octet_length(p_request.request_digest) <> 32
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR p_request.purpose_code !~ '^[A-Z][A-Z0-9_]{2,63}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u8.readiness-read|1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.contract_name, p_request.contract_version, p_request.request_id::text,
      p_request.idempotency_key::text, p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.correlation_id::text,
      p_request.causation_id::text, p_request.classification, encode(p_request.provenance_digest,'hex'),
      to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.source_entity_id::text, p_request.run_id::text, p_request.purpose_code]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U8_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT e.source_entity_id, e.current_assessment_id, e.entity_evidence_digest INTO v_entity
    FROM freebyrd_migration_readiness.source_entity_inventory e WHERE e.source_entity_id = p_request.source_entity_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF p_request.run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.migration_rehearsal_run r
       WHERE r.run_id = p_request.run_id AND r.source_entity_id = p_request.source_entity_id) THEN
    RETURN QUERY SELECT NULL::uuid, 'RESTRICTED'::text, NULL::text, NULL::bytea, 'U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U8_READINESS_READER', 'U8_SOURCE_ENTITY', p_request.source_entity_id,
    'U8_READINESS_READ', 'SUCCESS', p_request.correlation_id, p_request.causation_id,
    'u8-readiness-read:' || p_request.idempotency_key::text, encode(v_digest,'hex'));
  IF v_entity.current_assessment_id IS NULL THEN
    RETURN QUERY SELECT v_entity.source_entity_id, 'SUCCESS'::text, 'TBD'::text, v_entity.entity_evidence_digest,
      'U8_READINESS_EVIDENCE_ONLY'::text;
    RETURN;
  END IF;
  SELECT a.assessment_id, a.readiness_state, a.assessment_digest INTO v_assessment
    FROM freebyrd_migration_readiness.migration_readiness_assessment a WHERE a.assessment_id = v_entity.current_assessment_id;
  RETURN QUERY SELECT v_assessment.assessment_id, 'SUCCESS'::text, v_assessment.readiness_state::text,
    v_assessment.assessment_digest, 'U8_READINESS_EVIDENCE_ONLY'::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_migration_readiness.read_migration_readiness_v1(
  freebyrd_migration_readiness.fb_u8_readiness_read_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_migration_readiness.read_migration_readiness_v1(freebyrd_migration_readiness.fb_u8_readiness_read_request_v1)
  IS 'U8 M603 port (freebyrd.u8.readiness-read/1): redacted readiness state and evidence digest only; READY is evidence, never activation; no present non-owner grantee (a future Unit 9 grant needs separate authority).';
RESET ROLE;

-- §3.3 the exact six-entry predecessor composition, issued by fb_migration without grant option.
SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_migration_readiness FROM fb_migration_readiness_definer;
GRANT USAGE ON SCHEMA freebyrd_control TO fb_migration_readiness_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(),
  freebyrd_control.assert_scope_context(text) TO fb_migration_readiness_definer;
GRANT USAGE ON SCHEMA freebyrd_evidence_audit TO fb_migration_readiness_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)
  TO fb_migration_readiness_definer;
-- U8 caller namespace/type USAGE only as PostgreSQL requires to name and construct each port's request value.
GRANT USAGE ON SCHEMA freebyrd_migration_readiness TO fb_migration_readiness_runtime,
  fb_migration_readiness_recovery_authority;
GRANT USAGE ON TYPE freebyrd_migration_readiness.fb_u8_source_inventory_request_v1,
  freebyrd_migration_readiness.fb_u8_field_mapping_request_v1,
  freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1,
  freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1,
  freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1,
  freebyrd_migration_readiness.fb_u8_reconciliation_request_v1 TO fb_migration_readiness_runtime;
GRANT USAGE ON TYPE freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1 TO fb_migration_readiness_recovery_authority;
RESET ROLE;

-- §5.3 the target owner issues the sole definer-to-definer EXECUTE on the sealed reader.
SET ROLE fb_migration_rehearsal_target_definer;
GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(
  freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1) TO fb_migration_readiness_definer;
RESET ROLE;

-- §5.2 the U8 owner issues exactly one grantee per public port; the readiness read has no present grantee.
SET ROLE fb_migration_readiness_definer;
GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness.register_source_inventory_v1(
  freebyrd_migration_readiness.fb_u8_source_inventory_request_v1) TO fb_migration_readiness_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness.register_field_mapping_v1(
  freebyrd_migration_readiness.fb_u8_field_mapping_request_v1) TO fb_migration_readiness_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness.start_synthetic_rehearsal_v1(
  freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1) TO fb_migration_readiness_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness.advance_rehearsal_checkpoint_v1(
  freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1) TO fb_migration_readiness_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness.record_reconciliation_result_v1(
  freebyrd_migration_readiness.fb_u8_reconciliation_request_v1) TO fb_migration_readiness_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_migration_readiness.record_migration_recovery_plan_v1(
  freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1) TO fb_migration_readiness_recovery_authority;
RESET ROLE;

SET ROLE fb_migration;
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_source_inventory_request_v1 IS 'U8 freebyrd.u8.source-inventory-register/1 request composite.';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_field_mapping_request_v1 IS 'U8 freebyrd.u8.field-mapping-register/1 request composite.';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1 IS 'U8 freebyrd.u8.rehearsal-start/1 request composite.';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_target_rehearsal_evidence_ref_v1 IS 'U8 typed target evidence locator (never evidence by itself).';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1 IS 'U8 freebyrd.u8.checkpoint-advance/1 request composite (RUN edge | CHECKPOINT open | CHECKPOINT apply).';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_reconciliation_request_v1 IS 'U8 freebyrd.u8.reconciliation-record/1 request composite.';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1 IS 'U8 freebyrd.u8.recovery-plan-record/1 request composite (PROPOSE | EVIDENCE | MARK_EXECUTED | REJECT).';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_readiness_read_request_v1 IS 'U8 freebyrd.u8.readiness-read/1 request composite (future named read consumer only).';
COMMENT ON TYPE freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1 IS 'U8 sealed reader request composite (freebyrd.u8.synthetic-rehearsal-target-status/1); readiness definer and target owner only.';
-- §2.2 the sole immutable registry row, inserted by the migration owner (distinct from fixture-only status seeding).
INSERT INTO freebyrd_migration_readiness.rehearsal_target_registry(registry_code, target_module_boundary,
  target_contract_name, target_contract_version, target_function_identity, target_function_identity_digest,
  request_return_contract_digest, target_owner_role, evidence_classification, read_only, availability_posture,
  registry_digest)
SELECT 'U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS', 'migration-readiness-local-synthetic-target',
  'freebyrd.u8.synthetic-rehearsal-target-status', '1', v.fn, sha256(convert_to(v.fn, 'UTF8')),
  sha256(convert_to(v.rr, 'UTF8')), 'fb_migration_rehearsal_target_definer', 'LOCAL_SYNTHETIC', true,
  'LOCAL_SYNTHETIC_ONLY',
  sha256(convert_to('freebyrd.u8.rehearsal-target-registry|1|U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS|'
    || 'freebyrd.u8.synthetic-rehearsal-target-status/1|' || v.fn || '|fb_migration_rehearsal_target_definer|'
    || 'LOCAL_SYNTHETIC|read_only|LOCAL_SYNTHETIC_ONLY', 'UTF8'))
FROM (VALUES ('freebyrd_migration_readiness.read_synthetic_rehearsal_target_status_v1(freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1)',
  'freebyrd.u8.synthetic-rehearsal-target-status/1|request:contract_name,contract_version,request_id,idempotency_key,tenant_id,location_id,scope_kind,principal_ref,correlation_id,target_response_id,expected_target_response_digest,source_sequence,mapping_set_digest,verification_not_before_utc,request_digest|return:target_response_id,target_contract_name,target_contract_version,tenant_id,location_id,scope_kind,source_sequence,mapping_set_digest,target_response_digest,target_status,verified_at_utc,target_fact_digest,reason_code')) v(fn, rr);
INSERT INTO freebyrd_migration_readiness.unit8_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner,
  manifest_stage)
VALUES ('202610010603', 'migration-readiness',
  'U8 M603: readiness read port; six-entry predecessor composition; U8 caller/target ACLs; sole immutable registry row; fail-closed catalog assertions. LOCAL_SYNTHETIC_NO_EFFECT.', 1,
  'Assert M602 and the empty registry; grants without grant option; migration-owner registry insert; fail-closed assertions.',
  'Short catalog locks in an empty disposable local/synthetic database only.',
  'Additive ACL only; six predecessor USAGE/EXECUTE grants to the readiness definer; no predecessor relation privilege; no U9 role or grant; no Unit 7 route change.',
  'Destroy the run-owned database and reapply Units 2-7, the U8 role fixture, then M601-M603 (never a production rollback).',
  'db/verification/unit8-verification.sql', 'Backend Architecture & Coder-Package Lead', 'U8_MIGRATION_READINESS_V1');
RESET ROLE;

-- §3.1/§3.3/§3.4/§5.3/§6.3 fail-closed Unit 8 catalog assertions.
DO $$
DECLARE
  v_bad text;
  v_ns oid := 'freebyrd_migration_readiness'::regnamespace;
  v_u8_roles text[] := ARRAY['fb_migration_readiness_definer','fb_migration_readiness_runtime',
    'fb_migration_readiness_recovery_authority','fb_migration_rehearsal_target_definer'];
  v_callers text[] := ARRAY['fb_migration_readiness_runtime','fb_migration_readiness_recovery_authority'];
  v_sp text := 'search_path=pg_catalog, freebyrd_migration_readiness, freebyrd_control, freebyrd_evidence_audit, pg_temp';
BEGIN
  -- 1. Exactly seven public ports plus the one sealed reader: owner, SECURITY DEFINER, one composite IN, closed
  --    proconfig, exact grantee, no grant option, comment present.
  CREATE TEMP TABLE fb_u8_expected_fn(fn text, arg text, owner text, grantees text) ON COMMIT DROP;
  INSERT INTO fb_u8_expected_fn VALUES
    ('register_source_inventory_v1','freebyrd_migration_readiness.fb_u8_source_inventory_request_v1',
      'fb_migration_readiness_definer','fb_migration_readiness_runtime'),
    ('register_field_mapping_v1','freebyrd_migration_readiness.fb_u8_field_mapping_request_v1',
      'fb_migration_readiness_definer','fb_migration_readiness_runtime'),
    ('start_synthetic_rehearsal_v1','freebyrd_migration_readiness.fb_u8_rehearsal_start_request_v1',
      'fb_migration_readiness_definer','fb_migration_readiness_runtime'),
    ('advance_rehearsal_checkpoint_v1','freebyrd_migration_readiness.fb_u8_checkpoint_advance_request_v1',
      'fb_migration_readiness_definer','fb_migration_readiness_runtime'),
    ('record_reconciliation_result_v1','freebyrd_migration_readiness.fb_u8_reconciliation_request_v1',
      'fb_migration_readiness_definer','fb_migration_readiness_runtime'),
    ('record_migration_recovery_plan_v1','freebyrd_migration_readiness.fb_u8_recovery_plan_request_v1',
      'fb_migration_readiness_definer','fb_migration_readiness_recovery_authority'),
    ('read_migration_readiness_v1','freebyrd_migration_readiness.fb_u8_readiness_read_request_v1',
      'fb_migration_readiness_definer',''),
    ('read_synthetic_rehearsal_target_status_v1',
      'freebyrd_migration_readiness.fb_u8_synthetic_rehearsal_target_status_read_request_v1',
      'fb_migration_rehearsal_target_definer','fb_migration_readiness_definer');
  SELECT string_agg(x, '; ') INTO v_bad FROM (
    SELECT p.proname::text AS x FROM pg_proc p WHERE p.pronamespace = v_ns
    EXCEPT SELECT fn FROM fb_u8_expected_fn
    UNION ALL
    SELECT e.fn || ':missing_or_overloaded' FROM fb_u8_expected_fn e
      WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = v_ns AND p.proname = e.fn) <> 1
    UNION ALL
    SELECT 'u8_owned_outside_u8:' || p.oid::regprocedure::text FROM pg_proc p
      WHERE pg_get_userbyid(p.proowner) = ANY (v_u8_roles) AND p.pronamespace <> v_ns
  ) s;
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = v_ns) <> 8 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_FUNCTION_ROSTER', DETAIL=v_bad;
  END IF;
  SELECT string_agg(e.fn, '; ') INTO v_bad
    FROM fb_u8_expected_fn e JOIN pg_proc p ON p.pronamespace = v_ns AND p.proname = e.fn
    WHERE pg_get_userbyid(p.proowner) <> e.owner OR NOT p.prosecdef OR p.prokind <> 'f'
       OR p.proconfig IS DISTINCT FROM ARRAY[v_sp] OR p.pronargs <> 1 OR p.pronargdefaults <> 0
       OR p.provariadic <> 0 OR p.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
       OR p.proargtypes[0] <> e.arg::regtype
       OR coalesce(p.proargmodes[1], 'i') <> 'i'
       OR coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
                      FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner), '') <> e.grantees
       OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 OR a.is_grantable OR a.privilege_type <> 'EXECUTE')
       OR p.proacl IS NULL OR obj_description(p.oid, 'pg_proc') IS NULL
       -- Static SQL only; no dynamic SQL, file/large-object/remote mechanism, or predecessor/U7 reference.
       OR p.prosrc ~* '\mEXECUTE\s|dblink|pg_read_|pg_ls_dir|lo_import|lo_export|\mCOPY\M|pg_notify'
       OR p.prosrc ~ 'freebyrd_(agent_gateway_orchestration|event_ingress_normalization|provider_capability_health|provider_adapters|action_ledger_delivery|policy_action|configuration_authority|read_model_export|verification_reconciliation|case_task_lifecycle)';
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_FUNCTION_ACL', DETAIL=v_bad;
  END IF;
  -- The sealed reader writes nothing.
  IF (SELECT p.prosrc FROM pg_proc p WHERE p.pronamespace = v_ns AND p.proname = 'read_synthetic_rehearsal_target_status_v1')
       ~* '\m(INSERT|UPDATE|DELETE|TRUNCATE|MERGE)\M' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_TARGET_READER_WRITES';
  END IF;
  -- No alias, wrapper or overload of a U8 port or of the reader anywhere in the database.
  SELECT string_agg(p.oid::regprocedure::text, '; ') INTO v_bad FROM pg_proc p
    WHERE p.pronamespace <> v_ns AND (p.proname IN (SELECT fn FROM fb_u8_expected_fn)
       OR p.proname ~ '(synthetic_rehearsal_target|migration_readiness|rehearsal_checkpoint|source_inventory|field_mapping|migration_recovery)');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_EXCLUDED_CALLABLE', DETAIL=v_bad;
  END IF;

  -- 2. Exact predecessor ACL surface naming any U8 role (outside the U8 schema): six definer entries, nothing else.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    (SELECT 'schema:' || n.nspname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
              || CASE WHEN a.is_grantable THEN ':GRANTABLE' ELSE '' END AS x
       FROM pg_namespace n, aclexplode(n.nspacl) a
       WHERE n.oid <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)
     UNION ALL
     SELECT 'function:' || n.nspname || '.' || p.proname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
              || CASE WHEN a.is_grantable THEN ':GRANTABLE' ELSE '' END
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, aclexplode(p.proacl) a
       WHERE p.pronamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)
     UNION ALL
     SELECT 'type:' || n.nspname || '.' || t.typname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
       FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace, aclexplode(t.typacl) a
       WHERE t.typnamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)
     UNION ALL
     SELECT 'relation:' || n.nspname || '.' || c.relname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
       WHERE c.relnamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)
     UNION ALL
     SELECT 'column:' || n.nspname || '.' || c.relname || '.' || at.attname || ':' || pg_get_userbyid(a.grantee)
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute at ON at.attrelid = c.oid,
         aclexplode(at.attacl) a
       WHERE c.relnamespace <> v_ns AND at.attacl IS NOT NULL AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)
     UNION ALL
     SELECT 'parameter:' || pa.parname FROM pg_parameter_acl pa, aclexplode(pa.paracl) a
       WHERE pg_get_userbyid(a.grantee) = ANY (v_u8_roles)
     UNION ALL
     SELECT 'default_acl:' || d.defaclrole::regrole::text FROM pg_default_acl d, aclexplode(d.defaclacl) a
       WHERE pg_get_userbyid(a.grantee) = ANY (v_u8_roles) OR pg_get_userbyid(d.defaclrole) = ANY (v_u8_roles))
    EXCEPT SELECT * FROM (VALUES
      ('schema:freebyrd_control:fb_migration_readiness_definer:USAGE'),
      ('function:freebyrd_control.require_uuid_setting:fb_migration_readiness_definer:EXECUTE'),
      ('function:freebyrd_control.optional_location_id:fb_migration_readiness_definer:EXECUTE'),
      ('function:freebyrd_control.assert_scope_context:fb_migration_readiness_definer:EXECUTE'),
      ('schema:freebyrd_evidence_audit:fb_migration_readiness_definer:USAGE'),
      ('function:freebyrd_evidence_audit.append_audit_event:fb_migration_readiness_definer:EXECUTE')) v(x)
  ) s;
  IF v_bad IS NOT NULL
     OR (SELECT count(*) FROM pg_namespace n, aclexplode(n.nspacl) a
         WHERE n.oid <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)) <> 2
     OR (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a
         WHERE p.pronamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)) <> 4
     OR EXISTS (SELECT 1 FROM pg_type t, aclexplode(t.typacl) a
         WHERE t.typnamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u8_roles)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_PREDECESSOR_ACL', DETAIL=v_bad;
  END IF;
  -- No U8 role reaches any non-U8 relation, column or sequence; no verify_audit_chain; no U7 port/route reach.
  SELECT string_agg(r || ':' || n.nspname || '.' || c.relname, '; ') INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, unnest(v_u8_roles) r
    WHERE c.relnamespace <> v_ns AND n.nspname LIKE 'freebyrd%' AND c.relkind IN ('r','p','v','m','S','f')
      AND (has_table_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
           OR (c.relkind = 'S' AND has_sequence_privilege(r, c.oid, 'USAGE,SELECT,UPDATE'))
           OR (c.relkind <> 'S' AND has_any_column_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')));
  IF v_bad IS NOT NULL
     OR EXISTS (SELECT 1 FROM unnest(v_u8_roles) r
                WHERE has_function_privilege(r, 'freebyrd_evidence_audit.verify_audit_chain(uuid)', 'EXECUTE'))
     OR EXISTS (SELECT 1 FROM pg_proc p, unnest(v_u8_roles) r
                WHERE p.pronamespace = 'freebyrd_agent_gateway_orchestration'::regnamespace
                  AND has_function_privilege(r, p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_PREDECESSOR_RELATION', DETAIL=v_bad;
  END IF;

  -- 3. Exactly fifteen U8 relations: owner fb_migration, RLS enabled+forced, no PUBLIC/grant option/caller privilege,
  --    no sequence/view/trigger/rule hidden write path.
  SELECT string_agg(c.relname, '; ') INTO v_bad FROM pg_class c
    WHERE c.relnamespace = v_ns AND c.relkind IN ('r','p')
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'fb_migration'
           OR obj_description(c.oid, 'pg_class') IS NULL
           OR EXISTS (SELECT 1 FROM aclexplode(c.relacl) a
                      WHERE a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_callers))
           OR EXISTS (SELECT 1 FROM pg_attribute at, aclexplode(at.attacl) a
                      WHERE at.attrelid = c.oid AND at.attacl IS NOT NULL
                        AND (a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_callers))));
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = v_ns AND c.relkind = 'r') <> 15
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = v_ns AND c.relkind IN ('S','v','m','f','p'))
     OR EXISTS (SELECT 1 FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
                WHERE c.relnamespace = v_ns AND NOT tg.tgisinternal)
     OR EXISTS (SELECT 1 FROM pg_rewrite rw JOIN pg_class c ON c.oid = rw.ev_class WHERE c.relnamespace = v_ns) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_TABLE_ACL_RLS', DETAIL=v_bad;
  END IF;
  -- 4. Exact U8 relation privilege roster (§3.4), table- and column-level.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    ((SELECT c.relname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type AS x
        FROM pg_class c, aclexplode(c.relacl) a WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND a.grantee <> c.relowner
      UNION ALL
      SELECT c.relname || '.' || at.attname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
        FROM pg_class c JOIN pg_attribute at ON at.attrelid = c.oid, aclexplode(at.attacl) a
        WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND at.attacl IS NOT NULL AND a.grantee <> c.relowner)
     EXCEPT
     SELECT * FROM (VALUES
       ('source_inventory:fb_migration_readiness_definer:SELECT'), ('source_inventory:fb_migration_readiness_definer:INSERT'),
       ('source_entity_inventory:fb_migration_readiness_definer:SELECT'),
       ('source_entity_inventory:fb_migration_readiness_definer:INSERT'),
       ('field_mapping:fb_migration_readiness_definer:SELECT'), ('field_mapping:fb_migration_readiness_definer:INSERT'),
       ('mapping_crosswalk_rule:fb_migration_readiness_definer:SELECT'),
       ('mapping_crosswalk_rule:fb_migration_readiness_definer:INSERT'),
       ('retention_classification:fb_migration_readiness_definer:SELECT'),
       ('retention_classification:fb_migration_readiness_definer:INSERT'),
       ('rehearsal_target_registry:fb_migration_readiness_definer:SELECT'),
       ('synthetic_rehearsal_target_status:fb_migration_rehearsal_target_definer:SELECT'),
       ('migration_rehearsal_run:fb_migration_readiness_definer:SELECT'),
       ('migration_rehearsal_run:fb_migration_readiness_definer:INSERT'),
       ('migration_checkpoint:fb_migration_readiness_definer:SELECT'),
       ('migration_checkpoint:fb_migration_readiness_definer:INSERT'),
       ('migration_checkpoint_event:fb_migration_readiness_definer:SELECT'),
       ('migration_checkpoint_event:fb_migration_readiness_definer:INSERT'),
       ('migration_gap:fb_migration_readiness_definer:SELECT'), ('migration_gap:fb_migration_readiness_definer:INSERT'),
       ('migration_reconciliation_result:fb_migration_readiness_definer:SELECT'),
       ('migration_reconciliation_result:fb_migration_readiness_definer:INSERT'),
       ('migration_recovery_plan:fb_migration_readiness_definer:SELECT'),
       ('migration_recovery_plan:fb_migration_readiness_definer:INSERT'),
       ('migration_readiness_assessment:fb_migration_readiness_definer:SELECT'),
       ('migration_readiness_assessment:fb_migration_readiness_definer:INSERT'),
       ('source_entity_inventory.current_assessment_id:fb_migration_readiness_definer:UPDATE'),
       ('source_entity_inventory.current_assessment_version:fb_migration_readiness_definer:UPDATE'),
       ('source_entity_inventory.changed_at_utc:fb_migration_readiness_definer:UPDATE'),
       ('migration_rehearsal_run.run_state:fb_migration_readiness_definer:UPDATE'),
       ('migration_rehearsal_run.state_version:fb_migration_readiness_definer:UPDATE'),
       ('migration_rehearsal_run.changed_at_utc:fb_migration_readiness_definer:UPDATE'),
       ('migration_rehearsal_run.ended_at_utc:fb_migration_readiness_definer:UPDATE'),
       ('migration_checkpoint.checkpoint_state:fb_migration_readiness_definer:UPDATE'),
       ('migration_checkpoint.state_version:fb_migration_readiness_definer:UPDATE'),
       ('migration_checkpoint.target_evidence_digest:fb_migration_readiness_definer:UPDATE'),
       ('migration_checkpoint.blocked_reason_code:fb_migration_readiness_definer:UPDATE'),
       ('migration_checkpoint.changed_at_utc:fb_migration_readiness_definer:UPDATE'),
       ('migration_recovery_plan.recovery_state:fb_migration_readiness_definer:UPDATE'),
       ('migration_recovery_plan.state_version:fb_migration_readiness_definer:UPDATE'),
       ('migration_recovery_plan.changed_at_utc:fb_migration_readiness_definer:UPDATE')) v(x))
  ) s;
  IF v_bad IS NOT NULL
     OR (SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a
         WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND a.grantee <> c.relowner) <> 26
     OR (SELECT count(*) FROM pg_class c JOIN pg_attribute at ON at.attrelid = c.oid, aclexplode(at.attacl) a
         WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND at.attacl IS NOT NULL AND a.grantee <> c.relowner) <> 15
     OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a
         WHERE c.relnamespace = v_ns AND c.relname = 'unit8_migration_metadata' AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_RELATION_PRIVILEGE_ROSTER', DETAIL=v_bad;
  END IF;

  -- 5. Exact policies: owner-only metadata; the four named registry/target-status policies; definer scope elsewhere.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    (SELECT c.relname || ':' || pol.polname || ':' || pol.polcmd::text || ':' ||
            (SELECT string_agg(pg_get_userbyid(r), ',' ORDER BY pg_get_userbyid(r)) FROM unnest(pol.polroles) r) AS x
       FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid WHERE c.relnamespace = v_ns)
    EXCEPT SELECT * FROM (VALUES
      ('unit8_migration_metadata:unit8_migration_metadata_owner_all:*:fb_migration'),
      ('source_inventory:u8_source_inventory_definer_scope:*:fb_migration_readiness_definer'),
      ('source_entity_inventory:u8_source_entity_inventory_definer_scope:*:fb_migration_readiness_definer'),
      ('field_mapping:u8_field_mapping_definer_scope:*:fb_migration_readiness_definer'),
      ('mapping_crosswalk_rule:u8_mapping_crosswalk_rule_definer_scope:*:fb_migration_readiness_definer'),
      ('retention_classification:u8_retention_classification_definer_scope:*:fb_migration_readiness_definer'),
      ('rehearsal_target_registry:u8_rehearsal_target_registry_migration_owner_all:*:fb_migration'),
      ('rehearsal_target_registry:u8_rehearsal_target_registry_definer_read:r:fb_migration_readiness_definer'),
      ('synthetic_rehearsal_target_status:u8_synthetic_target_status_migration_owner_all:*:fb_migration'),
      ('synthetic_rehearsal_target_status:u8_synthetic_target_status_target_owner_read:r:fb_migration_rehearsal_target_definer'),
      ('migration_rehearsal_run:u8_migration_rehearsal_run_definer_scope:*:fb_migration_readiness_definer'),
      ('migration_checkpoint:u8_migration_checkpoint_definer_scope:*:fb_migration_readiness_definer'),
      ('migration_recovery_plan:u8_migration_recovery_plan_definer_scope:*:fb_migration_readiness_definer'),
      ('migration_checkpoint_event:u8_migration_checkpoint_event_definer_scope:*:fb_migration_readiness_definer'),
      ('migration_gap:u8_migration_gap_definer_scope:*:fb_migration_readiness_definer'),
      ('migration_reconciliation_result:u8_migration_reconciliation_result_definer_scope:*:fb_migration_readiness_definer'),
      ('migration_readiness_assessment:u8_migration_readiness_assessment_definer_scope:*:fb_migration_readiness_definer')) v(x)
  ) s;
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid
                           WHERE c.relnamespace = v_ns) <> 17
     OR EXISTS (SELECT 1 FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid
                WHERE c.relnamespace = v_ns AND NOT pol.polpermissive) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_POLICIES', DETAIL=v_bad;
  END IF;

  -- 6. U8 schema: owner fb_migration; exact USAGE grantees; no CREATE for any U8 role or PUBLIC on any schema.
  IF pg_get_userbyid((SELECT nspowner FROM pg_namespace WHERE oid = v_ns)) <> 'fb_migration'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type
                  || CASE WHEN a.is_grantable THEN '*' ELSE '' END, ',' ORDER BY pg_get_userbyid(a.grantee))
           FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.oid = v_ns AND a.grantee <> n.nspowner)
        IS DISTINCT FROM 'fb_migration_readiness_definer=USAGE,fb_migration_readiness_recovery_authority=USAGE,fb_migration_readiness_runtime=USAGE,fb_migration_rehearsal_target_definer=USAGE'
     OR EXISTS (SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) a
                WHERE a.privilege_type = 'CREATE' AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) = ANY (v_u8_roles))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_SCHEMA_ACL';
  END IF;

  -- 7. Exactly eight public request/evidence composites plus the one reader request composite, exact USAGE grantees.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    (SELECT t.typname || ':' || coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
        FROM aclexplode(t.typacl) a WHERE a.grantee <> t.typowner), '') AS x
       FROM pg_type t JOIN pg_class c ON c.oid = t.typrelid AND c.relkind = 'c' WHERE t.typnamespace = v_ns)
    EXCEPT SELECT * FROM (VALUES
      ('fb_u8_source_inventory_request_v1:fb_migration_readiness_definer,fb_migration_readiness_runtime'),
      ('fb_u8_field_mapping_request_v1:fb_migration_readiness_definer,fb_migration_readiness_runtime'),
      ('fb_u8_rehearsal_start_request_v1:fb_migration_readiness_definer,fb_migration_readiness_runtime'),
      ('fb_u8_target_rehearsal_evidence_ref_v1:fb_migration_readiness_definer,fb_migration_readiness_runtime'),
      ('fb_u8_checkpoint_advance_request_v1:fb_migration_readiness_definer,fb_migration_readiness_runtime'),
      ('fb_u8_reconciliation_request_v1:fb_migration_readiness_definer,fb_migration_readiness_runtime'),
      ('fb_u8_recovery_plan_request_v1:fb_migration_readiness_definer,fb_migration_readiness_recovery_authority'),
      ('fb_u8_readiness_read_request_v1:fb_migration_readiness_definer'),
      ('fb_u8_synthetic_rehearsal_target_status_read_request_v1:fb_migration_readiness_definer,fb_migration_rehearsal_target_definer')) v(x)
  ) s;
  IF v_bad IS NOT NULL
     OR (SELECT count(*) FROM pg_type t JOIN pg_class c ON c.oid = t.typrelid AND c.relkind = 'c' WHERE t.typnamespace = v_ns) <> 9
     OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_class c ON c.oid = t.typrelid AND c.relkind = 'c'
                WHERE t.typnamespace = v_ns AND (pg_get_userbyid(t.typowner) <> 'fb_migration' OR t.typacl IS NULL
                  OR obj_description(t.oid, 'pg_type') IS NULL
                  OR EXISTS (SELECT 1 FROM aclexplode(t.typacl) a WHERE a.grantee = 0 OR a.is_grantable))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_TYPE_ACL', DETAIL=v_bad;
  END IF;

  -- 8. Roles: exact attributes; no Unit 9 role; exactly the two fb_migration SET-only memberships on the definers.
  IF (SELECT count(*) FROM pg_roles r JOIN pg_authid au ON au.oid = r.oid WHERE r.rolname = ANY (v_u8_roles)
        AND NOT r.rolcanlogin AND NOT r.rolinherit AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole
        AND NOT r.rolreplication AND NOT r.rolbypassrls AND au.rolpassword IS NULL AND r.rolvaliduntil IS NULL
        AND r.rolconfig IS NULL) <> 4
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_read_model_export_definer')
     OR (SELECT count(*) FROM pg_auth_members m
         WHERE pg_get_userbyid(m.roleid) = ANY (v_u8_roles) OR pg_get_userbyid(m.member) = ANY (v_u8_roles)) <> 2
     OR (SELECT count(*) FROM pg_auth_members m
         WHERE pg_get_userbyid(m.roleid) IN ('fb_migration_readiness_definer','fb_migration_rehearsal_target_definer')
           AND pg_get_userbyid(m.member) = 'fb_migration' AND m.set_option AND NOT m.inherit_option
           AND NOT m.admin_option) <> 2 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_ROLE_POSTURE';
  END IF;

  -- 9. The literal one-row target registry; target status still empty (fixture-only seeding comes later).
  IF (SELECT count(*) FROM freebyrd_migration_readiness.rehearsal_target_registry) <> 1
     OR NOT EXISTS (SELECT 1 FROM freebyrd_migration_readiness.rehearsal_target_registry g
                    WHERE g.registry_code = 'U8_LOCAL_SYNTHETIC_REHEARSAL_STATUS'
                      AND g.target_contract_name = 'freebyrd.u8.synthetic-rehearsal-target-status'
                      AND g.target_contract_version = '1' AND g.read_only
                      AND g.availability_posture = 'LOCAL_SYNTHETIC_ONLY'
                      AND g.target_owner_role = 'fb_migration_rehearsal_target_definer'
                      AND to_regprocedure(g.target_function_identity) IS NOT NULL
                      AND pg_get_userbyid((SELECT p.proowner FROM pg_proc p
                            WHERE p.oid = to_regprocedure(g.target_function_identity))) = g.target_owner_role)
     OR EXISTS (SELECT 1 FROM freebyrd_migration_readiness.synthetic_rehearsal_target_status) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_TARGET_REGISTRY';
  END IF;

  -- 10. Unit 7 boundary: the closed route registry is still exactly four literal rows, all UNAVAILABLE (F2 open).
  IF (SELECT string_agg(route_code || ':' || lane_code || ':' || availability_state, ',' ORDER BY route_code)
        FROM freebyrd_agent_gateway_orchestration.gateway_target_route)
     IS DISTINCT FROM 'CSA_REMEDY_READ:CSA:UNAVAILABLE,INBOUND_SHIFTFREE_SALES_PROPOSAL:INBOUND_SHIFTFREE_SALES:UNAVAILABLE,ONBOARDING_CONFIGURATION_REQUEST:ONBOARDING:UNAVAILABLE,VGM_MANAGEMENT_READ:VGM:UNAVAILABLE' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_U7_ROUTE_REGISTRY';
  END IF;

  -- 11. Exactly three U8 register rows; predecessor registers carry no Unit 8 row.
  IF (SELECT string_agg(migration_id, '|' ORDER BY migration_id) FROM freebyrd_migration_readiness.unit8_migration_metadata)
       IS DISTINCT FROM '202610010601|202610010602|202610010603'
     OR EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata WHERE migration_id LIKE '2026100106%') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT8_ASSERT_METADATA';
  END IF;
END $$;
