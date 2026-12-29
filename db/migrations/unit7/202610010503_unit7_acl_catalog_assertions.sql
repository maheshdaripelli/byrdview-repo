-- up migration
-- unit7_control: migration_id=202610010503; module_owner=agent-gateway-orchestration; schema_version=1; purpose=Unit 7 M503: exact cross-module U7-definer grants (scope helpers, Unit 2 audit append, U5 canonical-delivery consumer surface), U7 runtime/authority ACLs and fail-closed catalog assertions.
-- unit7_control: forward_plan=assert M502 and the owner-only U5 delivery ACL; grants without grant option only; no predecessor relation/sequence privilege; no U9 role/grant; no target activation.
-- unit7_control: lock_availability=short catalog locks in an empty disposable local/synthetic database only.
-- unit7_control: compatibility=additive ACL only; the only predecessor delta is the declared nine-entry U5 consumer ACL plus the scope-helper and audit EXECUTE/USAGE grants to fb_agent_gateway_definer.
-- unit7_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit7_control: local_recovery=destroy the run-owned database and reapply Units 2-6, the U7 role fixture, then M501-M503; never a production rollback plan.
-- unit7_control: validation=db/verification/unit7-verification.sql; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF (SELECT count(*) FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata
      WHERE migration_id IN ('202610010501','202610010502')) <> 2 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_PREDECESSOR_M502_MISSING';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata WHERE migration_id = '202610010503') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_CATALOG_COLLISION';
  END IF;
  -- §5.3 the three U5 delivery functions are still owner-only (M304 tranche point) before this migration.
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'freebyrd_event_ingress_normalization'
        AND p.proname IN ('subscribe_canonical_delivery_v1','read_canonical_delivery_status_v1','replay_canonical_delivery_v1')
        AND pg_get_userbyid(p.proowner) = 'fb_event_ingress_normalization_definer'
        AND NOT EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner)) <> 3 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_PREDECESSOR_U5_DELIVERY_ACL';
  END IF;
END $$;

-- §5.3 owner-boundary grants issued by fb_migration (schema/type USAGE, scope helpers, Unit 2 audit append).
SET ROLE fb_migration;
GRANT USAGE ON SCHEMA freebyrd_control TO fb_agent_gateway_definer;
GRANT EXECUTE ON FUNCTION freebyrd_control.require_uuid_setting(text), freebyrd_control.optional_location_id(),
  freebyrd_control.assert_scope_context(text) TO fb_agent_gateway_definer;
GRANT USAGE ON SCHEMA freebyrd_evidence_audit TO fb_agent_gateway_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text)
  TO fb_agent_gateway_definer;
GRANT USAGE ON SCHEMA freebyrd_event_ingress_normalization TO fb_agent_gateway_definer;
GRANT USAGE ON TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_fact_v1 TO fb_agent_gateway_definer;
-- Ruling (c): U7 caller namespace/type USAGE only as PostgreSQL requires to name and construct each port's request value.
GRANT USAGE ON SCHEMA freebyrd_agent_gateway_orchestration TO fb_agent_gateway_runtime, fb_agent_grant_authority_runtime;
GRANT USAGE ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1,
  freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1 TO fb_agent_gateway_runtime;
GRANT USAGE ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1 TO fb_agent_grant_authority_runtime;
RESET ROLE;

-- §5.3 the U5 owner issues only the three delivery-function EXECUTEs to the U7 definer.
SET ROLE fb_event_ingress_normalization_definer;
GRANT EXECUTE ON FUNCTION freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1(
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1) TO fb_agent_gateway_definer;
GRANT EXECUTE ON FUNCTION freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1(
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1) TO fb_agent_gateway_definer;
GRANT EXECUTE ON FUNCTION freebyrd_event_ingress_normalization.replay_canonical_delivery_v1(
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1) TO fb_agent_gateway_definer;
RESET ROLE;

-- §3.3/§5.2 the U7 owner issues exactly one grantee per port; export status has no present non-owner grantee.
SET ROLE fb_agent_gateway_definer;
GRANT EXECUTE ON FUNCTION freebyrd_agent_gateway_orchestration.submit_agent_intent_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1) TO fb_agent_gateway_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_agent_gateway_orchestration.request_agent_read_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1) TO fb_agent_gateway_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_agent_gateway_orchestration.create_structured_decision_request_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1) TO fb_agent_gateway_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_agent_gateway_orchestration.respond_to_structured_decision_request_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1) TO fb_agent_gateway_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_agent_gateway_orchestration.manage_agent_event_subscription_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1) TO fb_agent_gateway_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_agent_gateway_orchestration.revoke_agent_grant_v1(
  freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1) TO fb_agent_grant_authority_runtime;
RESET ROLE;

SET ROLE fb_migration;
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1 IS 'U7 freebyrd.u7.agent-intent/1 request composite.';
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1 IS 'U7 freebyrd.u7.agent-read/1 request composite.';
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1 IS 'U7 freebyrd.u7.export-grant-status/1 request composite (future Unit 9 caller only).';
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_sdr_fact_v1 IS 'U7 ordered source-labelled SDR fact element.';
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1 IS 'U7 freebyrd.u7.sdr-create/1 request composite (CREATE | APPEND_EVIDENCE).';
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1 IS 'U7 freebyrd.u7.sdr-response/1 request composite.';
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1 IS 'U7 freebyrd.u7.subscription-manage/1 request composite (CREATE | PAUSE | RESUME | REVOKE | ACK).';
COMMENT ON TYPE freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1 IS 'U7 freebyrd.u7.agent-grant-revoke/1 request composite.';
INSERT INTO freebyrd_agent_gateway_orchestration.unit7_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010503', 'agent-gateway-orchestration',
  'U7 M503: exact U7-definer scope-helper, audit and U5 canonical-delivery consumer grants; U7 runtime/authority ACLs; fail-closed catalog assertions. LOCAL_SYNTHETIC_NO_EFFECT.', 1,
  'Assert M502 and owner-only U5 delivery ACL; grants without grant option; fail-closed assertions.',
  'Short catalog locks in an empty disposable local/synthetic database only.',
  'Additive ACL only; the declared nine-entry U5 consumer delta; no predecessor relation privilege; no U9 role or grant.',
  'Destroy the run-owned database and reapply Units 2-6, the U7 role fixture, then M501-M503 (never a production rollback).',
  'db/verification/unit7-verification.sql', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;

-- §3.3/§3.4/§5.3/§7.1 fail-closed Unit 7 catalog assertions.
DO $$
DECLARE
  v_bad text;
  v_ns oid := 'freebyrd_agent_gateway_orchestration'::regnamespace;
  v_u7_roles text[] := ARRAY['fb_agent_gateway_definer','fb_agent_gateway_runtime','fb_agent_grant_authority_runtime'];
  v_runtimes text[] := ARRAY['fb_agent_gateway_runtime','fb_agent_grant_authority_runtime'];
  v_sp text := 'search_path=pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_u5 text := 'search_path=pg_catalog, freebyrd_agent_gateway_orchestration, freebyrd_control, freebyrd_evidence_audit, freebyrd_event_ingress_normalization, pg_temp';
BEGIN
  -- 1. Exactly seven U7 callables (§3.4), each SECURITY DEFINER with one composite IN, closed proconfig and exact grantee.
  CREATE TEMP TABLE fb_u7_expected_fn(fn text, arg text, sp text, grantees text) ON COMMIT DROP;
  INSERT INTO fb_u7_expected_fn VALUES
    ('submit_agent_intent_v1','freebyrd_agent_gateway_orchestration.fb_u7_agent_intent_request_v1',v_sp,'fb_agent_gateway_runtime'),
    ('request_agent_read_v1','freebyrd_agent_gateway_orchestration.fb_u7_agent_read_request_v1',v_sp_u5,'fb_agent_gateway_runtime'),
    ('read_agent_export_grant_status_v1','freebyrd_agent_gateway_orchestration.fb_u7_export_grant_status_request_v1',v_sp,''),
    ('create_structured_decision_request_v1','freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1',v_sp,'fb_agent_gateway_runtime'),
    ('respond_to_structured_decision_request_v1','freebyrd_agent_gateway_orchestration.fb_u7_sdr_response_request_v1',v_sp,'fb_agent_gateway_runtime'),
    ('manage_agent_event_subscription_v1','freebyrd_agent_gateway_orchestration.fb_u7_subscription_manage_request_v1',v_sp_u5,'fb_agent_gateway_runtime'),
    ('revoke_agent_grant_v1','freebyrd_agent_gateway_orchestration.fb_u7_agent_grant_revoke_request_v1',v_sp,'fb_agent_grant_authority_runtime');
  SELECT string_agg(x, '; ') INTO v_bad FROM (
    SELECT p.proname::text AS x FROM pg_proc p WHERE p.pronamespace = v_ns
    EXCEPT SELECT fn FROM fb_u7_expected_fn
    UNION ALL
    SELECT e.fn || ':missing_or_overloaded' FROM fb_u7_expected_fn e
      WHERE (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = v_ns AND p.proname = e.fn) <> 1
    UNION ALL
    SELECT 'definer_owned_outside_u7:' || p.oid::regprocedure::text FROM pg_proc p
      WHERE pg_get_userbyid(p.proowner) = 'fb_agent_gateway_definer' AND p.pronamespace <> v_ns
  ) s;
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = v_ns) <> 7 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_FUNCTION_ROSTER', DETAIL=v_bad;
  END IF;
  SELECT string_agg(e.fn, '; ') INTO v_bad
    FROM fb_u7_expected_fn e JOIN pg_proc p ON p.pronamespace = v_ns AND p.proname = e.fn
    WHERE pg_get_userbyid(p.proowner) <> 'fb_agent_gateway_definer' OR NOT p.prosecdef OR p.prokind <> 'f'
       OR p.proconfig IS DISTINCT FROM ARRAY[e.sp] OR p.pronargs <> 1 OR p.pronargdefaults <> 0
       OR p.provariadic <> 0 OR p.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
       OR p.proargtypes[0] <> e.arg::regtype
       OR coalesce(p.proargmodes[1], 'i') <> 'i'
       OR coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
                      FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner), '') <> e.grantees
       OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 OR a.is_grantable OR a.privilege_type <> 'EXECUTE')
       OR p.proacl IS NULL OR obj_description(p.oid, 'pg_proc') IS NULL;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_FUNCTION_ACL', DETAIL=v_bad;
  END IF;
  -- Excluded callable names, aliases or wrappers anywhere in the database.
  SELECT string_agg(p.oid::regprocedure::text, '; ') INTO v_bad FROM pg_proc p
    WHERE p.proname IN ('register_agent_principal_v1','issue_agent_grant_v1','read_gateway_request_status_v1',
      'read_agent_subscription_status_v1','manage_agent_subscription_v1','respond_structured_decision_request_v1',
      'record_agent_delivery_ack_v1');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_EXCLUDED_CALLABLE', DETAIL=v_bad;
  END IF;

  -- 2. Exact predecessor ACL surface naming any U7 role (outside the U7 schema): fifteen definer entries, nothing else.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    (SELECT 'schema:' || n.nspname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
              || CASE WHEN a.is_grantable THEN ':GRANTABLE' ELSE '' END AS x
       FROM pg_namespace n, aclexplode(n.nspacl) a
       WHERE n.oid <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)
     UNION ALL
     SELECT 'function:' || n.nspname || '.' || p.proname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
              || CASE WHEN a.is_grantable THEN ':GRANTABLE' ELSE '' END
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace, aclexplode(p.proacl) a
       WHERE p.pronamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)
     UNION ALL
     SELECT 'type:' || n.nspname || '.' || t.typname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
              || CASE WHEN a.is_grantable THEN ':GRANTABLE' ELSE '' END
       FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace, aclexplode(t.typacl) a
       WHERE t.typnamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)
     UNION ALL
     SELECT 'relation:' || n.nspname || '.' || c.relname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
       WHERE c.relnamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)
     UNION ALL
     SELECT 'column:' || n.nspname || '.' || c.relname || '.' || at.attname || ':' || pg_get_userbyid(a.grantee)
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute at ON at.attrelid = c.oid,
         aclexplode(at.attacl) a
       WHERE c.relnamespace <> v_ns AND at.attacl IS NOT NULL AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)
     UNION ALL
     SELECT 'default_acl:' || d.defaclrole::regrole::text FROM pg_default_acl d, aclexplode(d.defaclacl) a
       WHERE pg_get_userbyid(a.grantee) = ANY (v_u7_roles))
    EXCEPT SELECT * FROM (VALUES
      ('schema:freebyrd_control:fb_agent_gateway_definer:USAGE'),
      ('function:freebyrd_control.require_uuid_setting:fb_agent_gateway_definer:EXECUTE'),
      ('function:freebyrd_control.optional_location_id:fb_agent_gateway_definer:EXECUTE'),
      ('function:freebyrd_control.assert_scope_context:fb_agent_gateway_definer:EXECUTE'),
      ('schema:freebyrd_evidence_audit:fb_agent_gateway_definer:USAGE'),
      ('function:freebyrd_evidence_audit.append_audit_event:fb_agent_gateway_definer:EXECUTE'),
      ('schema:freebyrd_event_ingress_normalization:fb_agent_gateway_definer:USAGE'),
      ('type:freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1:fb_agent_gateway_definer:USAGE'),
      ('type:freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1:fb_agent_gateway_definer:USAGE'),
      ('type:freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1:fb_agent_gateway_definer:USAGE'),
      ('type:freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1:fb_agent_gateway_definer:USAGE'),
      ('type:freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_fact_v1:fb_agent_gateway_definer:USAGE'),
      ('function:freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1:fb_agent_gateway_definer:EXECUTE'),
      ('function:freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1:fb_agent_gateway_definer:EXECUTE'),
      ('function:freebyrd_event_ingress_normalization.replay_canonical_delivery_v1:fb_agent_gateway_definer:EXECUTE')) v(x)
  ) s;
  IF v_bad IS NOT NULL
     OR (SELECT count(*) FROM pg_namespace n, aclexplode(n.nspacl) a
         WHERE n.oid <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)) <> 3
     OR (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a
         WHERE p.pronamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)) <> 7
     OR (SELECT count(*) FROM pg_type t, aclexplode(t.typacl) a
         WHERE t.typnamespace <> v_ns AND pg_get_userbyid(a.grantee) = ANY (v_u7_roles)) <> 5 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_PREDECESSOR_ACL', DETAIL=v_bad;
  END IF;
  -- §5.3 each U5 delivery function has exactly the one non-owner grantee; no runtime, PUBLIC or other role.
  SELECT string_agg(p.proname, '; ') INTO v_bad FROM pg_proc p
    WHERE p.pronamespace = 'freebyrd_event_ingress_normalization'::regnamespace
      AND p.proname IN ('subscribe_canonical_delivery_v1','read_canonical_delivery_status_v1','replay_canonical_delivery_v1')
      AND (coalesce((SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type
                       || CASE WHEN a.is_grantable THEN '*' ELSE '' END, ',')
                     FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner), '') <> 'fb_agent_gateway_definer=EXECUTE'
           OR has_function_privilege('fb_agent_gateway_runtime', p.oid, 'EXECUTE')
           OR has_function_privilege('fb_agent_grant_authority_runtime', p.oid, 'EXECUTE'));
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_proc p
      WHERE p.pronamespace = 'freebyrd_event_ingress_normalization'::regnamespace
        AND p.proname IN ('subscribe_canonical_delivery_v1','read_canonical_delivery_status_v1','replay_canonical_delivery_v1')) <> 3 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_U5_DELIVERY_ACL', DETAIL=v_bad;
  END IF;
  -- No U7 role reaches any non-U7 relation or sequence (U3/U4/U5/U6/U9 included); no verify_audit_chain grant.
  SELECT string_agg(r || ':' || n.nspname || '.' || c.relname, '; ') INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, unnest(v_u7_roles) r
    WHERE c.relnamespace <> v_ns AND n.nspname LIKE 'freebyrd%' AND c.relkind IN ('r','p','v','m','S','f')
      AND (has_table_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
           OR (c.relkind = 'S' AND has_sequence_privilege(r, c.oid, 'USAGE,SELECT,UPDATE'))
           OR (c.relkind <> 'S' AND has_any_column_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')));
  IF v_bad IS NOT NULL
     OR has_function_privilege('fb_agent_gateway_definer', 'freebyrd_evidence_audit.verify_audit_chain(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_PREDECESSOR_RELATION', DETAIL=v_bad;
  END IF;

  -- 3. U7 relations: owner fb_migration, RLS enabled+forced, no PUBLIC/grant option/runtime privilege.
  SELECT string_agg(c.relname, '; ') INTO v_bad FROM pg_class c
    WHERE c.relnamespace = v_ns AND c.relkind IN ('r','p')
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'fb_migration'
           OR EXISTS (SELECT 1 FROM aclexplode(c.relacl) a
                      WHERE a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_runtimes))
           OR EXISTS (SELECT 1 FROM pg_attribute at, aclexplode(at.attacl) a
                      WHERE at.attrelid = c.oid AND at.attacl IS NOT NULL
                        AND (a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_runtimes))));
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = v_ns AND c.relkind = 'r') <> 16
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = v_ns AND c.relkind IN ('S','v','m','f','p')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_TABLE_ACL_RLS', DETAIL=v_bad;
  END IF;
  -- 4. Exact U7 relation privilege roster (table- and column-level); append-only history, fenced update columns.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    ((SELECT c.relname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type AS x
        FROM pg_class c, aclexplode(c.relacl) a WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND a.grantee <> c.relowner
      UNION ALL
      SELECT c.relname || '.' || at.attname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type
        FROM pg_class c JOIN pg_attribute at ON at.attrelid = c.oid, aclexplode(at.attacl) a
        WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND at.attacl IS NOT NULL AND a.grantee <> c.relowner)
     EXCEPT
     SELECT * FROM (VALUES
       ('agent_redaction_policy:fb_agent_gateway_definer:SELECT'), ('agent_principal:fb_agent_gateway_definer:SELECT'),
       ('agent_lane_grant:fb_agent_gateway_definer:SELECT'), ('agent_contract_grant:fb_agent_gateway_definer:SELECT'),
       ('agent_data_scope:fb_agent_gateway_definer:SELECT'),
       ('agent_lane_grant.grant_state:fb_agent_gateway_definer:UPDATE'), ('agent_lane_grant.grant_version:fb_agent_gateway_definer:UPDATE'),
       ('agent_lane_grant.changed_at_utc:fb_agent_gateway_definer:UPDATE'),
       ('agent_contract_grant.grant_state:fb_agent_gateway_definer:UPDATE'), ('agent_contract_grant.grant_version:fb_agent_gateway_definer:UPDATE'),
       ('agent_contract_grant.changed_at_utc:fb_agent_gateway_definer:UPDATE'),
       ('agent_data_scope.grant_state:fb_agent_gateway_definer:UPDATE'), ('agent_data_scope.grant_version:fb_agent_gateway_definer:UPDATE'),
       ('agent_data_scope.changed_at_utc:fb_agent_gateway_definer:UPDATE'),
       ('agent_revocation:fb_agent_gateway_definer:SELECT'), ('agent_revocation:fb_agent_gateway_definer:INSERT'),
       ('gateway_target_route:fb_agent_gateway_definer:SELECT'),
       ('agent_gateway_request:fb_agent_gateway_definer:SELECT'), ('agent_gateway_request:fb_agent_gateway_definer:INSERT'),
       ('agent_gateway_attempt:fb_agent_gateway_definer:SELECT'), ('agent_gateway_attempt:fb_agent_gateway_definer:INSERT'),
       ('structured_decision_request:fb_agent_gateway_definer:SELECT'), ('structured_decision_request:fb_agent_gateway_definer:INSERT'),
       ('structured_decision_fact:fb_agent_gateway_definer:SELECT'), ('structured_decision_fact:fb_agent_gateway_definer:INSERT'),
       ('structured_decision_response:fb_agent_gateway_definer:SELECT'), ('structured_decision_response:fb_agent_gateway_definer:INSERT'),
       ('agent_event_subscription:fb_agent_gateway_definer:SELECT'), ('agent_event_subscription:fb_agent_gateway_definer:INSERT'),
       ('agent_subscription_delivery:fb_agent_gateway_definer:SELECT'), ('agent_subscription_delivery:fb_agent_gateway_definer:INSERT'),
       ('agent_airoe_trace_outbox:fb_agent_gateway_definer:SELECT'), ('agent_airoe_trace_outbox:fb_agent_gateway_definer:INSERT'),
       ('structured_decision_request.sdr_state:fb_agent_gateway_definer:UPDATE'),
       ('structured_decision_request.state_version:fb_agent_gateway_definer:UPDATE'),
       ('structured_decision_request.changed_at_utc:fb_agent_gateway_definer:UPDATE'),
       ('agent_event_subscription.subscription_state:fb_agent_gateway_definer:UPDATE'),
       ('agent_event_subscription.state_version:fb_agent_gateway_definer:UPDATE'),
       ('agent_event_subscription.acknowledged_source_sequence:fb_agent_gateway_definer:UPDATE'),
       ('agent_event_subscription.changed_at_utc:fb_agent_gateway_definer:UPDATE'),
       ('agent_subscription_delivery.delivery_state:fb_agent_gateway_definer:UPDATE'),
       ('agent_subscription_delivery.acknowledged_at_utc:fb_agent_gateway_definer:UPDATE')) v(x))
    UNION ALL
    SELECT 'missing:' || v.x FROM (VALUES ('agent_revocation:fb_agent_gateway_definer:INSERT'),
      ('agent_subscription_delivery.delivery_state:fb_agent_gateway_definer:UPDATE'),
      ('agent_event_subscription.acknowledged_source_sequence:fb_agent_gateway_definer:UPDATE')) v(x)
      WHERE NOT EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a
        WHERE c.relnamespace = v_ns AND c.relname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type = v.x
        UNION ALL
        SELECT 1 FROM pg_class c JOIN pg_attribute at ON at.attrelid = c.oid, aclexplode(at.attacl) a
        WHERE c.relnamespace = v_ns AND at.attacl IS NOT NULL
          AND c.relname || '.' || at.attname || ':' || pg_get_userbyid(a.grantee) || ':' || a.privilege_type = v.x)
  ) s;
  IF v_bad IS NOT NULL
     OR (SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a
         WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND a.grantee <> c.relowner) <> 24
     OR (SELECT count(*) FROM pg_class c JOIN pg_attribute at ON at.attrelid = c.oid, aclexplode(at.attacl) a
         WHERE c.relnamespace = v_ns AND c.relkind = 'r' AND at.attacl IS NOT NULL AND a.grantee <> c.relowner) <> 18 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_RELATION_PRIVILEGE_ROSTER', DETAIL=v_bad;
  END IF;

  -- 5. Exact policies: owner-definer scope on every U7 relation; metadata owner-only.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    (SELECT c.relname || ':' || pol.polname || ':' || pol.polcmd::text || ':' ||
            (SELECT string_agg(pg_get_userbyid(r), ',' ORDER BY pg_get_userbyid(r)) FROM unnest(pol.polroles) r) AS x
       FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid WHERE c.relnamespace = v_ns)
    EXCEPT SELECT * FROM (VALUES
      ('unit7_migration_metadata:unit7_migration_metadata_owner_all:*:fb_migration'),
      ('agent_redaction_policy:u7_agent_redaction_policy_definer_scope:r:fb_agent_gateway_definer'),
      ('agent_principal:u7_agent_principal_definer_scope:r:fb_agent_gateway_definer'),
      ('agent_lane_grant:u7_agent_lane_grant_definer_scope:*:fb_agent_gateway_definer'),
      ('agent_contract_grant:u7_agent_contract_grant_definer_scope:*:fb_agent_gateway_definer'),
      ('agent_data_scope:u7_agent_data_scope_definer_scope:*:fb_agent_gateway_definer'),
      ('agent_revocation:u7_agent_revocation_definer_scope:*:fb_agent_gateway_definer'),
      ('gateway_target_route:u7_gateway_target_route_definer_read:r:fb_agent_gateway_definer'),
      ('agent_gateway_request:u7_agent_gateway_request_definer_scope:*:fb_agent_gateway_definer'),
      ('agent_gateway_attempt:u7_agent_gateway_attempt_definer_scope:*:fb_agent_gateway_definer'),
      ('structured_decision_request:u7_structured_decision_request_definer_scope:*:fb_agent_gateway_definer'),
      ('structured_decision_fact:u7_structured_decision_fact_definer_scope:*:fb_agent_gateway_definer'),
      ('structured_decision_response:u7_structured_decision_response_definer_scope:*:fb_agent_gateway_definer'),
      ('agent_event_subscription:u7_agent_event_subscription_definer_scope:*:fb_agent_gateway_definer'),
      ('agent_subscription_delivery:u7_agent_subscription_delivery_definer_scope:*:fb_agent_gateway_definer'),
      ('agent_airoe_trace_outbox:u7_agent_airoe_trace_outbox_definer_scope:*:fb_agent_gateway_definer')) v(x)
  ) s;
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid
                           WHERE c.relnamespace = v_ns) <> 16
     OR EXISTS (SELECT 1 FROM pg_policy pol JOIN pg_class c ON c.oid = pol.polrelid
                WHERE c.relnamespace = v_ns AND NOT pol.polpermissive) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_POLICIES', DETAIL=v_bad;
  END IF;

  -- 6. U7 schema: owner fb_migration; exact USAGE grantees; no CREATE for any U7 role or PUBLIC on any schema.
  IF pg_get_userbyid((SELECT nspowner FROM pg_namespace WHERE oid = v_ns)) <> 'fb_migration'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type
                  || CASE WHEN a.is_grantable THEN '*' ELSE '' END, ',' ORDER BY pg_get_userbyid(a.grantee))
           FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.oid = v_ns AND a.grantee <> n.nspowner)
        IS DISTINCT FROM 'fb_agent_gateway_definer=USAGE,fb_agent_gateway_runtime=USAGE,fb_agent_grant_authority_runtime=USAGE'
     OR EXISTS (SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) a
                WHERE a.privilege_type = 'CREATE' AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) = ANY (v_u7_roles))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_SCHEMA_ACL';
  END IF;

  -- 7. Exactly eight U7 composites with exact USAGE grantees, no PUBLIC/grant option, comments present.
  SELECT string_agg(x, '; ' ORDER BY x) INTO v_bad FROM (
    (SELECT t.typname || ':' || coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
        FROM aclexplode(t.typacl) a WHERE a.grantee <> t.typowner), '') AS x
       FROM pg_type t JOIN pg_class c ON c.oid = t.typrelid AND c.relkind = 'c' WHERE t.typnamespace = v_ns)
    EXCEPT SELECT * FROM (VALUES
      ('fb_u7_agent_grant_revoke_request_v1:fb_agent_gateway_definer,fb_agent_grant_authority_runtime'),
      ('fb_u7_agent_intent_request_v1:fb_agent_gateway_definer,fb_agent_gateway_runtime'),
      ('fb_u7_agent_read_request_v1:fb_agent_gateway_definer,fb_agent_gateway_runtime'),
      ('fb_u7_export_grant_status_request_v1:fb_agent_gateway_definer'),
      ('fb_u7_sdr_fact_v1:fb_agent_gateway_definer'),
      ('fb_u7_sdr_create_request_v1:fb_agent_gateway_definer,fb_agent_gateway_runtime'),
      ('fb_u7_sdr_response_request_v1:fb_agent_gateway_definer,fb_agent_gateway_runtime'),
      ('fb_u7_subscription_manage_request_v1:fb_agent_gateway_definer,fb_agent_gateway_runtime')) v(x)
  ) s;
  IF v_bad IS NOT NULL
     OR (SELECT count(*) FROM pg_type t JOIN pg_class c ON c.oid = t.typrelid AND c.relkind = 'c' WHERE t.typnamespace = v_ns) <> 8
     OR EXISTS (SELECT 1 FROM pg_type t JOIN pg_class c ON c.oid = t.typrelid AND c.relkind = 'c'
                WHERE t.typnamespace = v_ns AND (pg_get_userbyid(t.typowner) <> 'fb_migration' OR t.typacl IS NULL
                  OR obj_description(t.oid, 'pg_type') IS NULL
                  OR EXISTS (SELECT 1 FROM aclexplode(t.typacl) a WHERE a.grantee = 0 OR a.is_grantable))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_TYPE_ACL', DETAIL=v_bad;
  END IF;

  -- 8. Roles: exact attributes; no Unit 9 role; the only membership is fb_migration SET-only on the definer.
  IF (SELECT count(*) FROM pg_roles r WHERE r.rolname = ANY (v_u7_roles)
        AND NOT r.rolcanlogin AND NOT r.rolinherit AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole
        AND NOT r.rolreplication AND NOT r.rolbypassrls) <> 3
     OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fb_read_model_export_definer')
     OR (SELECT count(*) FROM pg_auth_members m
         WHERE pg_get_userbyid(m.roleid) = ANY (v_u7_roles) OR pg_get_userbyid(m.member) = ANY (v_u7_roles)) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE pg_get_userbyid(m.roleid) = 'fb_agent_gateway_definer'
         AND pg_get_userbyid(m.member) = 'fb_migration' AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_ROLE_POSTURE';
  END IF;

  -- 9. Closed target registry: exactly four literal rows, all UNAVAILABLE.
  IF (SELECT string_agg(route_code || ':' || lane_code || ':' || availability_state, ',' ORDER BY route_code)
        FROM freebyrd_agent_gateway_orchestration.gateway_target_route)
     IS DISTINCT FROM 'CSA_REMEDY_READ:CSA:UNAVAILABLE,INBOUND_SHIFTFREE_SALES_PROPOSAL:INBOUND_SHIFTFREE_SALES:UNAVAILABLE,ONBOARDING_CONFIGURATION_REQUEST:ONBOARDING:UNAVAILABLE,VGM_MANAGEMENT_READ:VGM:UNAVAILABLE' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_ASSERT_ROUTE_REGISTRY';
  END IF;
END $$;
