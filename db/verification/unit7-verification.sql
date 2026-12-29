-- Unit 7 Agent Gateway read-only catalog verification (202610010501-202610010503). LOCAL_SYNTHETIC only.
-- Run after M503 has applied. Every block raises P0001 FB_UNIT7_VERIFY_* on drift and reads catalog metadata and fixed
-- migration-owned facts only (no tenant data). It re-checks the in-migration M503 assertions independently of M503.

-- #order: M501 -> M502 -> M503 recorded only in the U7-owned register and the U7 migrations table; U5/U6 registers
-- carry no Unit 7 row (verifier-differential ruling §3.1).
DO $$
BEGIN
  IF (SELECT string_agg(migration_id, '|' ORDER BY created_at, migration_id)
        FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata)
     IS DISTINCT FROM '202610010501|202610010502|202610010503' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_ORDER';
  END IF;
  IF (SELECT string_agg(name, '|' ORDER BY id) FROM public.freebyrd_unit7_migrations)
     IS DISTINCT FROM '202610010501_unit7_agent_principal_grants|202610010502_unit7_gateway_sdr_subscription|202610010503_unit7_acl_catalog_assertions' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_MIGRATIONS_TABLE';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata
             WHERE validation_ref <> 'db/verification/unit7-verification.sql' OR purpose NOT LIKE '%LOCAL_SYNTHETIC_NO_EFFECT%')
     OR EXISTS (SELECT 1 FROM freebyrd_event_ingress_normalization.unit5_migration_metadata WHERE migration_id LIKE '2026100105%')
     OR EXISTS (SELECT 1 FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata WHERE migration_id LIKE '2026100105%') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_METADATA';
  END IF;
END $$;

-- #catalog: seven-function roster, predecessor ACL surface, U5 delivery ACL, relations/RLS, privilege roster,
-- policies, schema/type ACL, role posture and the closed four-row route registry.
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
  CREATE TEMP TABLE fb_u7_expected_fn(fn text, arg text, sp text, grantees text);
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_FUNCTION_ROSTER', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_FUNCTION_ACL', DETAIL=v_bad;
  END IF;
  -- Excluded callable names, aliases or wrappers anywhere in the database.
  SELECT string_agg(p.oid::regprocedure::text, '; ') INTO v_bad FROM pg_proc p
    WHERE p.proname IN ('register_agent_principal_v1','issue_agent_grant_v1','read_gateway_request_status_v1',
      'read_agent_subscription_status_v1','manage_agent_subscription_v1','respond_structured_decision_request_v1',
      'record_agent_delivery_ack_v1');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_EXCLUDED_CALLABLE', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_PREDECESSOR_ACL', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_U5_DELIVERY_ACL', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_PREDECESSOR_RELATION', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_TABLE_ACL_RLS', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_RELATION_PRIVILEGE_ROSTER', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_POLICIES', DETAIL=v_bad;
  END IF;

  -- 6. U7 schema: owner fb_migration; exact USAGE grantees; no CREATE for any U7 role or PUBLIC on any schema.
  IF pg_get_userbyid((SELECT nspowner FROM pg_namespace WHERE oid = v_ns)) <> 'fb_migration'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type
                  || CASE WHEN a.is_grantable THEN '*' ELSE '' END, ',' ORDER BY pg_get_userbyid(a.grantee))
           FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.oid = v_ns AND a.grantee <> n.nspowner)
        IS DISTINCT FROM 'fb_agent_gateway_definer=USAGE,fb_agent_gateway_runtime=USAGE,fb_agent_grant_authority_runtime=USAGE'
     OR EXISTS (SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) a
                WHERE a.privilege_type = 'CREATE' AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) = ANY (v_u7_roles))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_SCHEMA_ACL';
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_TYPE_ACL', DETAIL=v_bad;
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
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_ROLE_POSTURE';
  END IF;

  DROP TABLE fb_u7_expected_fn;
  -- 9. Closed target registry: exactly four literal rows, all UNAVAILABLE.
  IF (SELECT string_agg(route_code || ':' || lane_code || ':' || availability_state, ',' ORDER BY route_code)
        FROM freebyrd_agent_gateway_orchestration.gateway_target_route)
     IS DISTINCT FROM 'CSA_REMEDY_READ:CSA:UNAVAILABLE,INBOUND_SHIFTFREE_SALES_PROPOSAL:INBOUND_SHIFTFREE_SALES:UNAVAILABLE,ONBOARDING_CONFIGURATION_REQUEST:ONBOARDING:UNAVAILABLE,VGM_MANAGEMENT_READ:VGM:UNAVAILABLE' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT7_VERIFY_ROUTE_REGISTRY';
  END IF;
END $$;
