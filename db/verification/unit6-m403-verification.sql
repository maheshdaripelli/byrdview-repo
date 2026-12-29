-- Unit 6 M403 read-only catalog verification (202610010403). LOCAL_SYNTHETIC only.
-- Run after M403 has applied. Every block raises P0001 FB_U6_M403_VERIFY_* on drift and reads catalog metadata and
-- fixed migration-owned facts only (no tenant data). Complements the in-migration fail-closed assertion block.

-- #order: M401, M402 then M403 recorded in the U6 metadata register; M403 recorded in its own migrations table.
DO $$
DECLARE v_order text;
BEGIN
  SELECT string_agg(migration_id, '|' ORDER BY created_at, migration_id) INTO v_order
    FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata;
  IF v_order IS DISTINCT FROM '202610010401|202610010402|202610010403' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_M403_VERIFY_ORDER', DETAIL=coalesce(v_order,'<none>');
  END IF;
  IF (SELECT string_agg(name, '|' ORDER BY id) FROM public.freebyrd_unit6_m403_migrations)
     IS DISTINCT FROM '202610010403_unit6_ports_acl_catalog_assertions' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_M403_VERIFY_MIGRATIONS_TABLE';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata
                 WHERE migration_id = '202610010403' AND validation_ref = 'db/verification/unit6-m403-verification.sql'
                   AND purpose LIKE '%LOCAL_SYNTHETIC_NO_EFFECT%') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_M403_VERIFY_METADATA';
  END IF;
END $$;

-- #roster: exactly eleven U6 callables with the literal M403 owner/grantee/search-path set.
DO $$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(x, '; ') INTO v_bad FROM (
    SELECT p.oid::regprocedure::text || '|' || pg_get_userbyid(p.proowner) || '|' || array_to_string(p.proconfig, ',') || '|'
           || coalesce((SELECT string_agg(pg_get_userbyid(a.grantee) || CASE WHEN a.is_grantable THEN '*' ELSE '' END, ','
                ORDER BY pg_get_userbyid(a.grantee)) FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner), '') AS x
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname IN ('freebyrd_provider_adapters','freebyrd_provider_capability_health')
        AND p.proname IN ('record_adapter_inbound_verification_v1','submit_adapter_read_result_v1','read_adapter_registry_fact_v1',
          'record_reconciliation_readback_v1','read_u4_restrictive_capability_fact_v1')
    EXCEPT SELECT * FROM (VALUES
      ('freebyrd_provider_adapters.record_adapter_inbound_verification_v1(freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1)|fb_provider_adapters_definer|search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp|fb_provider_adapter_runtime'),
      ('freebyrd_provider_adapters.submit_adapter_read_result_v1(freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1)|fb_provider_adapters_definer|search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_provider_capability_health, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp|fb_provider_adapter_runtime'),
      ('freebyrd_provider_adapters.read_adapter_registry_fact_v1(freebyrd_provider_adapters.fb_u6_adapter_registry_fact_read_request_v1)|fb_provider_adapters_definer|search_path=pg_catalog, freebyrd_provider_adapters, freebyrd_control, pg_temp|fb_provider_capability_health_definer'),
      ('freebyrd_provider_capability_health.record_reconciliation_readback_v1(freebyrd_provider_capability_health.fb_u6_reconciliation_readback_request_v1)|fb_provider_capability_health_definer|search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_control, freebyrd_evidence_audit, pg_temp|fb_verification'),
      ('freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1(freebyrd_provider_capability_health.fb_u6_u4_capability_fact_read_request_v1)|fb_provider_capability_health_definer|search_path=pg_catalog, freebyrd_provider_capability_health, freebyrd_provider_adapters, freebyrd_control, pg_temp|fb_action_ledger_delivery_definer')) v(x)
  ) s;
  IF v_bad IS NOT NULL OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('freebyrd_provider_adapters','freebyrd_provider_capability_health')) <> 11 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_M403_VERIFY_ROSTER', DETAIL=v_bad;
  END IF;
END $$;

-- #m402-unchanged: the accepted observation-state check and the M402 table comments are definition-identical.
DO $$
BEGIN
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
        WHERE conrelid = 'freebyrd_provider_adapters.adapter_source_observation'::regclass
          AND conname = 'adapter_source_observation_observation_state_check')
     IS DISTINCT FROM 'CHECK (((observation_state)::text = ANY ((ARRAY[''CAPTURED''::character varying, ''SUBMITTED_TO_U5''::character varying, ''DUPLICATE''::character varying, ''QUARANTINED''::character varying, ''RESTRICTED''::character varying])::text[])))' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_M403_VERIFY_M402_STATE_CHECK';
  END IF;
  IF (SELECT count(*) FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
      WHERE n.nspname IN ('freebyrd_provider_adapters','freebyrd_provider_capability_health') AND c.conname LIKE '%m403%') <> 12 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_M403_VERIFY_ADDITIVE_CONSTRAINTS';
  END IF;
END $$;

-- #cross-module: no direct cross-module relation access; no U5 path for the adapter runtime; no credential grantee.
DO $$
BEGIN
  IF has_table_privilege('fb_provider_capability_health_definer','freebyrd_provider_adapters.adapter_registry','SELECT')
     OR has_schema_privilege('fb_provider_adapter_runtime','freebyrd_event_ingress_normalization','USAGE')
     OR has_function_privilege('fb_provider_adapter_runtime',
          'freebyrd_event_ingress_normalization.capture_raw_ingress_v1(freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1)','EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a
                WHERE c.oid = 'freebyrd_provider_capability_health.provider_credential_reference'::regclass AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U6_M403_VERIFY_CROSS_MODULE';
  END IF;
END $$;
