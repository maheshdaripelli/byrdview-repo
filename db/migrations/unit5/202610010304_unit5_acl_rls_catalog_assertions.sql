-- up migration
-- unit5_control: migration_id=202610010304; module_owner=event-ingress-normalization; schema_version=1; purpose=final U5 ACL/RLS/catalog assertions for the combined U5/U6-foundation tranche, including the U5 capture grant to the U6 adapters definer and the D1-D6 annex section 2.2 internal access-audit grant.
-- unit5_control: forward_plan=assert M301/M401/M402/M302/M303; owner-issued literal EXECUTE grants; schema/type USAGE for the literal grantees only; fail-closed catalog assertions over the full ten-function U5 and six-function U6 roster, table privileges, RLS, sequences, schema CREATE and grant options.
-- unit5_control: lock_availability=short catalog locks in an empty disposable synthetic database only.
-- unit5_control: compatibility=additive grants only; no DDL on predecessor objects; no Unit 1-4 grant change; no U7/U9 delivery grant; no U6 M403 surface.
-- unit5_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit5_control: local_recovery=discard synthetic database and reapply Units 2-4, role fixtures, then M301, M401, M402, M302, M303, M304.
-- unit5_control: validation=db/verification/unit5-u6-foundation-verification.sql#m304; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regclass('freebyrd_event_ingress_normalization.canonical_publication_log') IS NULL
     OR to_regclass('freebyrd_provider_adapters.provider_entity_crosswalk') IS NULL
     OR to_regclass('freebyrd_provider_capability_health.provider_connection') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_PREDECESSOR_M303_MISSING';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_event_ingress_normalization.unit5_migration_metadata WHERE migration_id = '202610010304') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_CATALOG_COLLISION';
  END IF;
END $$;

-- Schema USAGE (schema owner fb_migration issues).
SET ROLE fb_migration;
GRANT USAGE ON SCHEMA freebyrd_event_ingress_normalization TO fb_ingress_runtime, fb_event_ingress_query_runtime, fb_provider_adapters_definer;
GRANT USAGE ON SCHEMA freebyrd_evidence_audit TO fb_evidence_access_audit_runtime;
GRANT USAGE ON TYPE freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1 TO fb_ingress_runtime, fb_provider_adapters_definer;
GRANT USAGE ON TYPE freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1 TO fb_ingress_runtime;
GRANT USAGE ON TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_fact_input_v1 TO fb_ingress_runtime;
GRANT USAGE ON TYPE freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1 TO fb_event_ingress_query_runtime;
GRANT USAGE ON TYPE freebyrd_evidence_audit.fb_u5_evidence_access_request_v1 TO fb_evidence_access_audit_runtime, fb_event_ingress_normalization_definer;
RESET ROLE;

-- Ingress-owned function grants (function owner issues).
SET ROLE fb_event_ingress_normalization_definer;
GRANT EXECUTE ON FUNCTION freebyrd_event_ingress_normalization.capture_raw_ingress_v1(
  freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1) TO fb_ingress_runtime, fb_provider_adapters_definer;
GRANT EXECUTE ON FUNCTION freebyrd_event_ingress_normalization.resolve_and_normalize_ingress_v1(
  freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1) TO fb_ingress_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_event_ingress_normalization.read_ingress_disposition_v1(
  freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1) TO fb_event_ingress_query_runtime;
RESET ROLE;

-- Evidence-audit-owned function grants (function owner issues); annex section 2.2 internal grant included.
SET ROLE fb_evidence_audit_definer;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.record_evidence_access_v1(
  freebyrd_evidence_audit.fb_u5_evidence_access_request_v1) TO fb_evidence_access_audit_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.record_evidence_access_v1(
  freebyrd_evidence_audit.fb_u5_evidence_access_request_v1
) TO fb_event_ingress_normalization_definer;
RESET ROLE;

-- Fail-closed catalog assertions.
DO $$
DECLARE
  v_bad text;
  v_runtime_roles text[] := ARRAY['fb_ingress_runtime','fb_event_ingress_query_runtime','fb_evidence_access_audit_runtime',
    'fb_provider_capability_setup_runtime','fb_provider_adapter_runtime'];
  v_definers text[] := ARRAY['fb_evidence_audit_definer','fb_event_ingress_normalization_definer',
    'fb_provider_capability_health_definer','fb_provider_adapters_definer'];
  v_new_schemas text[] := ARRAY['freebyrd_event_ingress_normalization','freebyrd_provider_capability_health','freebyrd_provider_adapters'];
  v_sp_ingress text := 'search_path=pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_evidence text := 'search_path=pg_catalog, freebyrd_evidence_audit, freebyrd_control, pg_temp';
  v_sp_health text := 'search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_n2 text := 'search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, pg_temp';
  v_sp_xwalk text := 'search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp';
  v_sp_bind text := 'search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, pg_temp';
BEGIN
  -- 1. Exact roster: owner, SECURITY DEFINER, fixed search_path, single composite argument, literal grantees only.
  CREATE TEMP TABLE fb_u5_expected_fn(fn text, owner text, sp text, grantees text) ON COMMIT DROP;
  INSERT INTO fb_u5_expected_fn VALUES
    ('freebyrd_evidence_audit.record_raw_evidence_reference_v1','fb_evidence_audit_definer',v_sp_evidence,'fb_event_ingress_normalization_definer'),
    ('freebyrd_evidence_audit.record_evidence_access_v1','fb_evidence_audit_definer',v_sp_evidence,'fb_event_ingress_normalization_definer,fb_evidence_access_audit_runtime'),
    ('freebyrd_event_ingress_normalization.capture_raw_ingress_v1','fb_event_ingress_normalization_definer',v_sp_ingress,'fb_ingress_runtime,fb_provider_adapters_definer'),
    ('freebyrd_event_ingress_normalization.resolve_and_normalize_ingress_v1','fb_event_ingress_normalization_definer',v_sp_ingress,'fb_ingress_runtime'),
    ('freebyrd_event_ingress_normalization.request_canonical_event_publication_v1','fb_event_ingress_normalization_definer',v_sp_ingress,''),
    ('freebyrd_event_ingress_normalization.read_ingress_disposition_v1','fb_event_ingress_normalization_definer',v_sp_ingress,'fb_event_ingress_query_runtime'),
    ('freebyrd_event_ingress_normalization.publish_canonical_event_v1','fb_event_ingress_normalization_definer',v_sp_ingress,''),
    ('freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1','fb_event_ingress_normalization_definer',v_sp_ingress,''),
    ('freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1','fb_event_ingress_normalization_definer',v_sp_ingress,''),
    ('freebyrd_event_ingress_normalization.replay_canonical_delivery_v1','fb_event_ingress_normalization_definer',v_sp_ingress,''),
    ('freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1','fb_provider_capability_health_definer',v_sp_n2,'fb_provider_adapters_definer'),
    ('freebyrd_provider_capability_health.register_provider_connection_v1','fb_provider_capability_health_definer',v_sp_health,'fb_provider_capability_setup_runtime'),
    ('freebyrd_provider_capability_health.record_synthetic_capability_snapshot_v1','fb_provider_capability_health_definer',v_sp_health,'fb_provider_capability_setup_runtime'),
    ('freebyrd_provider_capability_health.revoke_provider_connection_v1','fb_provider_capability_health_definer',v_sp_health,'fb_provider_capability_setup_runtime'),
    ('freebyrd_provider_adapters.register_provider_crosswalk_v1','fb_provider_adapters_definer',v_sp_xwalk,''),
    ('freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1','fb_provider_adapters_definer',v_sp_bind,'fb_event_ingress_normalization_definer');

  SELECT string_agg(x, '; ') INTO v_bad FROM (
    SELECT n.nspname || '.' || p.proname AS x FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = ANY (v_new_schemas)
         OR (n.nspname = 'freebyrd_evidence_audit' AND p.proname IN ('record_raw_evidence_reference_v1','record_evidence_access_v1'))
    EXCEPT SELECT fn FROM fb_u5_expected_fn
    UNION ALL
    SELECT e.fn || ':missing_or_overloaded' FROM fb_u5_expected_fn e
      WHERE (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname || '.' || p.proname = e.fn) <> 1
  ) s;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_FUNCTION_ROSTER', DETAIL=v_bad;
  END IF;

  SELECT string_agg(e.fn, '; ') INTO v_bad
    FROM fb_u5_expected_fn e
    JOIN pg_proc p ON (SELECT n.nspname FROM pg_namespace n WHERE n.oid = p.pronamespace) || '.' || p.proname = e.fn
    WHERE pg_get_userbyid(p.proowner) <> e.owner OR NOT p.prosecdef OR p.prokind <> 'f'
       OR p.proconfig IS DISTINCT FROM ARRAY[e.sp] OR p.pronargs <> 1 OR p.pronargdefaults <> 0
       OR p.provariadic <> 0 OR p.prolang <> (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
       OR (SELECT t.typtype FROM pg_type t WHERE t.oid = p.proargtypes[0]) <> 'c'
       OR coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
                      FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner), '') <> e.grantees
       OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0 OR a.is_grantable OR a.privilege_type <> 'EXECUTE')
       OR p.proacl IS NULL;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_FUNCTION_ACL', DETAIL=v_bad;
  END IF;

  -- 2. Hard negatives: owner-only delivery, crosswalk registration and internal publication ports.
  IF EXISTS (SELECT 1 FROM fb_u5_expected_fn e
             WHERE e.fn ~ '(subscribe_canonical_delivery_v1|read_canonical_delivery_status_v1|replay_canonical_delivery_v1|register_provider_crosswalk_v1|request_canonical_event_publication_v1|publish_canonical_event_v1)$'
               AND e.grantees <> '') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_OWNER_ONLY';
  END IF;

  -- 3. Tables: RLS enabled and forced, owner fb_migration, no PUBLIC/runtime/grant-option privilege.
  SELECT string_agg(n.nspname || '.' || c.relname, '; ') INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p')
      AND (n.nspname = ANY (v_new_schemas)
           OR (n.nspname = 'freebyrd_evidence_audit' AND c.relname IN ('raw_evidence_reference','evidence_access_audit')))
      AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'fb_migration'
           OR EXISTS (SELECT 1 FROM aclexplode(c.relacl) a
                      WHERE a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_runtime_roles))
           OR EXISTS (SELECT 1 FROM pg_attribute at, aclexplode(at.attacl) a
                      WHERE at.attrelid = c.oid AND at.attacl IS NOT NULL
                        AND (a.grantee = 0 OR a.is_grantable OR pg_get_userbyid(a.grantee) = ANY (v_runtime_roles))));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_TABLE_ACL_RLS', DETAIL=v_bad;
  END IF;

  -- 4. Runtimes hold no table/column privilege anywhere; definers own nothing relational.
  SELECT string_agg(n.nspname || '.' || c.relname || ':' || pg_get_userbyid(a.grantee), '; ') INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
    WHERE pg_get_userbyid(a.grantee) = ANY (v_runtime_roles);
  IF v_bad IS NOT NULL OR EXISTS (SELECT 1 FROM pg_class c WHERE pg_get_userbyid(c.relowner) = ANY (v_runtime_roles || v_definers)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_RUNTIME_TABLE_PRIVILEGE', DETAIL=v_bad;
  END IF;

  -- 5. Ingress definer: no evidence-audit table or sequence privilege (annex section 3 item 3).
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
             WHERE n.nspname = 'freebyrd_evidence_audit'
               AND pg_get_userbyid(a.grantee) = 'fb_event_ingress_normalization_definer')
     OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, pg_attribute at, aclexplode(at.attacl) a
             WHERE n.nspname = 'freebyrd_evidence_audit' AND at.attrelid = c.oid AND at.attacl IS NOT NULL
               AND pg_get_userbyid(a.grantee) = 'fb_event_ingress_normalization_definer') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_INGRESS_EVIDENCE_TABLE_PRIVILEGE';
  END IF;

  -- 6. Publication fault fixture: owner plus ingress-definer SELECT only.
  IF (SELECT coalesce(string_agg(pg_get_userbyid(a.grantee) || '=' || a.privilege_type, ',' ORDER BY pg_get_userbyid(a.grantee), a.privilege_type), '')
        FROM pg_class c, aclexplode(c.relacl) a
        WHERE c.oid = 'freebyrd_event_ingress_normalization.publication_fault_fixture'::regclass AND a.grantee <> c.relowner)
     <> 'fb_event_ingress_normalization_definer=SELECT' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_FAULT_FIXTURE_ACL';
  END IF;

  -- 7. No sequences in tranche schemas; no inert M402 table grant.
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind = 'S' AND n.nspname = ANY (v_new_schemas)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_SEQUENCE_PRESENT';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a
             WHERE c.oid IN ('freebyrd_provider_adapters.adapter_read_cursor'::regclass,
                             'freebyrd_provider_adapters.adapter_inbound_verification'::regclass,
                             'freebyrd_provider_adapters.adapter_source_observation'::regclass,
                             'freebyrd_provider_capability_health.reconciliation_readback'::regclass)
               AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT6_ASSERT_INERT_TABLE_GRANT';
  END IF;

  -- 8. No definer/runtime/PUBLIC CREATE on any schema; no schema grant option.
  SELECT string_agg(n.nspname || ':' || coalesce(pg_get_userbyid(a.grantee), 'PUBLIC'), '; ') INTO v_bad
    FROM pg_namespace n, aclexplode(n.nspacl) a
    WHERE n.nspname LIKE 'freebyrd%'
      AND ((a.privilege_type = 'CREATE' AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) = ANY (v_runtime_roles || v_definers)))
           OR (a.is_grantable AND n.nspname = ANY (v_new_schemas || ARRAY['freebyrd_evidence_audit'])));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_SCHEMA_CREATE', DETAIL=v_bad;
  END IF;

  -- 9. Exact tranche schema USAGE grantees.
  IF (SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee)) FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = 'freebyrd_event_ingress_normalization' AND a.grantee <> n.nspowner)
       <> 'fb_event_ingress_normalization_definer,fb_event_ingress_query_runtime,fb_ingress_runtime,fb_provider_adapters_definer'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee)) FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = 'freebyrd_provider_capability_health' AND a.grantee <> n.nspowner)
       <> 'fb_provider_adapters_definer,fb_provider_capability_health_definer,fb_provider_capability_setup_runtime'
     OR (SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee)) FROM pg_namespace n, aclexplode(n.nspacl) a
        WHERE n.nspname = 'freebyrd_provider_adapters' AND a.grantee <> n.nspowner)
       <> 'fb_event_ingress_normalization_definer,fb_provider_adapters_definer' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_SCHEMA_USAGE';
  END IF;

  -- 10. Tranche types: no PUBLIC USAGE, no grant option.
  SELECT string_agg(n.nspname || '.' || t.typname, '; ') INTO v_bad
    FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typtype = 'c' AND n.nspname = ANY (v_new_schemas || ARRAY['freebyrd_evidence_audit'])
      AND (t.typname LIKE 'fb\_u5\_%' OR t.typname LIKE 'fb\_u6\_%')
      AND (t.typacl IS NULL OR EXISTS (SELECT 1 FROM aclexplode(t.typacl) a WHERE a.grantee = 0 OR a.is_grantable));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_TYPE_ACL', DETAIL=v_bad;
  END IF;

  -- 11. Role attributes and memberships unchanged since M301/M401.
  IF EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname = ANY (v_runtime_roles || v_definers)
             AND (r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolinherit))
     OR (SELECT count(*) FROM pg_roles r WHERE r.rolname = ANY (v_runtime_roles || v_definers)) <> 9
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE pg_get_userbyid(m.member) = ANY (v_runtime_roles || v_definers))
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE pg_get_userbyid(m.roleid) = ANY (v_runtime_roles))
     OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE pg_get_userbyid(m.roleid) = ANY (v_definers)
                AND (pg_get_userbyid(m.member) <> 'fb_migration' OR m.admin_option OR m.inherit_option OR NOT m.set_option)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_ASSERT_ROLE_ATTRIBUTES';
  END IF;
END $$;

SET ROLE fb_migration;
INSERT INTO freebyrd_event_ingress_normalization.unit5_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010304', 'event-ingress-normalization',
  'Final U5 ACL/RLS/catalog assertions, U5 capture grant to the U6 adapters definer and the annex 2.2 internal access-audit grant.', 1,
  'Assert predecessors; owner-issued literal grants; fail-closed catalog assertions over the U5/U6 tranche roster.',
  'Short catalog locks in an empty disposable synthetic database only.',
  'Additive grants only; no predecessor DDL; no Unit 1-4 grant change; no U7/U9 delivery grant; no U6 M403 surface.',
  'Discard synthetic database and reapply Units 2-4, role fixtures, then the U5/U6 migrations in order.',
  'db/verification/unit5-u6-foundation-verification.sql#m304', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
