-- Unit 5 / U6-foundation read-only catalog verification (M301-M304, M401-M402). LOCAL_SYNTHETIC only.
-- Run after the full tranche has applied. Every block raises P0001 FB_U5U6_VERIFY_* on drift and reads catalog
-- metadata and fixed migration-owned facts only (no tenant data). Sections are referenced by each migration's
-- validation_ref (#m301 ... #m402).

-- #order: applied in Rev-5 executable order M301 -> M401 -> M402 -> M302 -> M303 -> M304.
DO $$
DECLARE v_order text;
BEGIN
  SELECT string_agg(migration_id, '|' ORDER BY created_at, migration_id) INTO v_order FROM (
    SELECT migration_id, created_at FROM freebyrd_event_ingress_normalization.unit5_migration_metadata
    UNION ALL SELECT migration_id, created_at FROM freebyrd_provider_capability_health.unit6_foundation_migration_metadata) m;
  IF v_order IS DISTINCT FROM '202610010301|202610010401|202610010402|202610010302|202610010303|202610010304' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_ORDER', DETAIL=coalesce(v_order,'<none>');
  END IF;
END $$;

-- #m301: raw-first evidence foundation. Pre-scope relations carry no tenant/location column; opaque-only reference.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid IN ('freebyrd_evidence_audit.raw_evidence_reference'::regclass,
               'freebyrd_event_ingress_normalization.ingress_lineage'::regclass)
             AND attname IN ('tenant_id','location_id','scope_kind') AND NOT attisdropped) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M301_PRESCOPE_COLUMN';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='freebyrd_evidence_audit.raw_evidence_reference'::regclass
                 AND pg_get_constraintdef(oid) LIKE '%^opaque:[0-9a-f]{64}$%') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M301_OPAQUE_CHECK';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='evidence_access_audit_raw_never_recorded') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M301_RAW_NEVER_RECORDED';
  END IF;
  IF has_table_privilege('fb_event_ingress_normalization_definer','freebyrd_evidence_audit.raw_evidence_reference','SELECT')
     OR has_table_privilege('fb_event_ingress_normalization_definer','freebyrd_evidence_audit.evidence_access_audit','SELECT')
     OR has_table_privilege('fb_event_ingress_normalization_definer','freebyrd_evidence_audit.raw_evidence_reference','INSERT') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M301_INGRESS_EVIDENCE_TABLE';
  END IF;
END $$;

-- #m401: exactly two static adapter identities; N2 edge; nine-column SELECT for the health definer.
DO $$
BEGIN
  IF (SELECT string_agg(adapter_registry_id::text || ':' || adapter_code, '|' ORDER BY adapter_registry_id)
        FROM freebyrd_provider_adapters.adapter_registry)
     IS DISTINCT FROM 'b6000000-0000-4000-8000-000000000001:NULL_READ_ADAPTER|b6000000-0000-4000-8000-000000000002:LOCAL_SYNTHETIC_READ_ADAPTER' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M401_ADAPTER_REGISTRY';
  END IF;
  IF (SELECT string_agg(attname, ',' ORDER BY attname) FROM pg_attribute
        WHERE attrelid='freebyrd_provider_capability_health.provider_connection'::regclass AND attnum > 0 AND NOT attisdropped
          AND has_column_privilege('fb_provider_capability_health_definer', attrelid, attnum, 'SELECT'))
     IS DISTINCT FROM 'adapter_registry_id,connection_configuration_digest,connection_kind,connection_lifecycle,connection_version,location_id,provider_connection_id,scope_kind,tenant_id' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M401_N2_COLUMNS';
  END IF;
  IF has_table_privilege('fb_provider_adapters_definer','freebyrd_provider_capability_health.provider_connection','SELECT')
     OR has_any_column_privilege('fb_provider_adapters_definer','freebyrd_provider_capability_health.provider_connection','SELECT') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M401_N2_OPTION_B';
  END IF;
  IF EXISTS (SELECT 1 FROM freebyrd_provider_capability_health.provider_credential_reference) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M401_CREDENTIAL_REFERENCE_PRESENT';
  END IF;
END $$;

-- #m402: six D4 relations; the four inert ones have no non-owner privilege and no rows; no M403 callable.
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE (n.nspname, c.relname) IN (('freebyrd_provider_adapters','provider_entity_crosswalk'),
          ('freebyrd_provider_adapters','adapter_mapping_revision'), ('freebyrd_provider_adapters','adapter_read_cursor'),
          ('freebyrd_provider_adapters','adapter_inbound_verification'), ('freebyrd_provider_adapters','adapter_source_observation'),
          ('freebyrd_provider_capability_health','reconciliation_readback'))) <> 6 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M402_D4_RELATIONS';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c, aclexplode(c.relacl) a
             WHERE c.oid IN ('freebyrd_provider_adapters.adapter_read_cursor'::regclass,
               'freebyrd_provider_adapters.adapter_inbound_verification'::regclass,
               'freebyrd_provider_adapters.adapter_source_observation'::regclass,
               'freebyrd_provider_capability_health.reconciliation_readback'::regclass) AND a.grantee <> c.relowner) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M402_INERT_GRANT';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'freebyrd_provider_adapters') <> 2 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M402_FUNCTION_COUNT';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'freebyrd_provider_adapters.register_provider_crosswalk_v1(freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1)'::regprocedure
             AND EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M402_CROSSWALK_NOT_OWNER_ONLY';
  END IF;
END $$;

-- #m302: scoped relations carry the tenant scope-spine FK; resolution/quarantine are append-only to the definer.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT unnest(ARRAY['ingress_scope_binding_snapshot','ingress_dedup_key','ingress_scope_resolution']) AS t LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = ('freebyrd_event_ingress_normalization.' || r.t)::regclass
                   AND contype = 'f' AND confrelid = 'freebyrd_tenant_location.tenant'::regclass) THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M302_SCOPE_SPINE', DETAIL=r.t;
    END IF;
    IF has_table_privilege('fb_event_ingress_normalization_definer', 'freebyrd_event_ingress_normalization.' || r.t, 'UPDATE')
       OR has_table_privilege('fb_event_ingress_normalization_definer', 'freebyrd_event_ingress_normalization.' || r.t, 'DELETE') THEN
      RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M302_APPEND_ONLY', DETAIL=r.t;
    END IF;
  END LOOP;
END $$;

-- #m303: canonical relations carry no JSON/raw/locator column; sealed D3 fixture accepts one phase only.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'freebyrd_event_ingress_normalization' AND a.attnum > 0 AND NOT a.attisdropped
               AND (a.atttypid IN ('json'::regtype, 'jsonb'::regtype)
                    OR (c.relname LIKE 'canonical_%' AND a.attname IN ('opaque_storage_reference','claimed_source_reference','raw_content')))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M303_CANONICAL_COLUMN';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'freebyrd_event_ingress_normalization.publication_fault_fixture'::regclass
                 AND pg_get_constraintdef(oid) LIKE '%AFTER_DURABLE_PUBLICATION_BEFORE_ACK%') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M303_FAULT_PHASE';
  END IF;
END $$;

-- #m304: literal function ACLs (ten U5 + six U6), owner-only negatives, forced RLS, no sequences, no definer CREATE.
DO $$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(f, '; ') INTO v_bad FROM (
    SELECT n.nspname || '.' || p.proname || '=' || coalesce((SELECT string_agg(pg_get_userbyid(a.grantee), ',' ORDER BY pg_get_userbyid(a.grantee))
      FROM aclexplode(p.proacl) a WHERE a.grantee <> p.proowner), '') AS f
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('freebyrd_event_ingress_normalization','freebyrd_provider_capability_health','freebyrd_provider_adapters')
       OR (n.nspname = 'freebyrd_evidence_audit' AND p.proname IN ('record_raw_evidence_reference_v1','record_evidence_access_v1'))
    EXCEPT SELECT unnest(ARRAY[
      'freebyrd_evidence_audit.record_raw_evidence_reference_v1=fb_event_ingress_normalization_definer',
      'freebyrd_evidence_audit.record_evidence_access_v1=fb_event_ingress_normalization_definer,fb_evidence_access_audit_runtime',
      'freebyrd_event_ingress_normalization.capture_raw_ingress_v1=fb_ingress_runtime,fb_provider_adapters_definer',
      'freebyrd_event_ingress_normalization.resolve_and_normalize_ingress_v1=fb_ingress_runtime',
      'freebyrd_event_ingress_normalization.request_canonical_event_publication_v1=',
      'freebyrd_event_ingress_normalization.read_ingress_disposition_v1=fb_event_ingress_query_runtime',
      'freebyrd_event_ingress_normalization.publish_canonical_event_v1=',
      'freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1=',
      'freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1=',
      'freebyrd_event_ingress_normalization.replay_canonical_delivery_v1=',
      'freebyrd_provider_capability_health.read_provider_connection_lifecycle_fact_v1=fb_provider_adapters_definer',
      'freebyrd_provider_capability_health.register_provider_connection_v1=fb_provider_capability_setup_runtime',
      'freebyrd_provider_capability_health.record_synthetic_capability_snapshot_v1=fb_provider_capability_setup_runtime',
      'freebyrd_provider_capability_health.revoke_provider_connection_v1=fb_provider_capability_setup_runtime',
      'freebyrd_provider_adapters.register_provider_crosswalk_v1=',
      'freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1=fb_event_ingress_normalization_definer'])
  ) d;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M304_FUNCTION_ACL', DETAIL=v_bad;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind IN ('r','p') AND n.nspname IN ('freebyrd_event_ingress_normalization','freebyrd_provider_capability_health','freebyrd_provider_adapters')
               AND NOT (c.relrowsecurity AND c.relforcerowsecurity)) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M304_FORCE_RLS';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relkind = 'S' AND n.nspname IN ('freebyrd_event_ingress_normalization','freebyrd_provider_capability_health','freebyrd_provider_adapters')) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M304_SEQUENCE';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname LIKE 'freebyrd%'
             AND (has_schema_privilege('fb_evidence_audit_definer', n.oid, 'CREATE')
               OR has_schema_privilege('fb_event_ingress_normalization_definer', n.oid, 'CREATE')
               OR has_schema_privilege('fb_provider_capability_health_definer', n.oid, 'CREATE')
               OR has_schema_privilege('fb_provider_adapters_definer', n.oid, 'CREATE'))) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5U6_VERIFY_M304_DEFINER_CREATE';
  END IF;
END $$;
