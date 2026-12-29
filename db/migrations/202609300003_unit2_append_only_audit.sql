-- up migration
-- unit2_control: module_owner=evidence-audit; schema_version=1; purpose=append-only tenant audit hash chain.
-- unit2_control: forward_plan=expand-only audit tables/functions; lock_availability=short catalog/table locks on empty disposable synthetic baseline.
-- unit2_control: compatibility=additive Unit 2 foundation with no product records; local_recovery=drop disposable container and reapply forward migration.
-- unit2_control: validation=db/verification/unit2-verification.sql#audit; recovery_owner=Backend Architecture & Coder-Package Lead.
SET ROLE fb_migration;
CREATE TABLE freebyrd_evidence_audit.audit_head (
  tenant_id uuid PRIMARY KEY REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON DELETE RESTRICT,
  current_sequence bigint NOT NULL DEFAULT 0 CHECK (current_sequence >= 0),
  current_entry_hash text NOT NULL DEFAULT encode(public.digest('', 'sha256'), 'hex'),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE freebyrd_evidence_audit.audit_head IS 'Unit 2 tenant audit-chain head; only append_audit_event advances it.';
COMMENT ON COLUMN freebyrd_evidence_audit.audit_head.current_entry_hash IS 'SHA-256 of the final integrity-protected audit entry for this tenant.';
CREATE TABLE freebyrd_evidence_audit.audit_event (
  audit_event_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  principal_id uuid NULL,
  actor_type text NOT NULL,
  object_type text NOT NULL,
  object_id uuid NULL,
  event_type text NOT NULL,
  policy_ref text NULL,
  config_ref text NULL,
  approval_ref text NULL,
  evidence_ref text NULL,
  authority_code text NULL,
  result_code text NOT NULL,
  prior_state_ref text NULL,
  resulting_state_ref text NULL,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  stable_action_key text NULL,
  recorded_at timestamptz NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  canonical_payload_hash text NOT NULL,
  integrity_sequence bigint NOT NULL,
  integrity_hash_version integer NOT NULL DEFAULT 1 CHECK (integrity_hash_version = 1),
  previous_entry_hash text NOT NULL,
  current_entry_hash text NOT NULL,
  CONSTRAINT audit_event_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON DELETE RESTRICT,
  CONSTRAINT audit_event_principal_fk FOREIGN KEY (tenant_id, principal_id)
    REFERENCES freebyrd_identity_scope.principal(tenant_id, principal_id) ON DELETE RESTRICT,
  CONSTRAINT audit_event_tenant_sequence_unique UNIQUE (tenant_id, integrity_sequence),
  CONSTRAINT audit_event_tenant_audit_event_unique UNIQUE (tenant_id, audit_event_id)
);
COMMENT ON TABLE freebyrd_evidence_audit.audit_event IS 'Unit 2 append-only evidence event; all listed audit attributes are integrity-protected by audit_preimage_v1.';
COMMENT ON COLUMN freebyrd_evidence_audit.audit_event.integrity_hash_version IS 'Fixed preimage-version discriminator, integrity-protected and constrained to version 1 in Unit 2.';
COMMENT ON COLUMN freebyrd_evidence_audit.audit_event.current_entry_hash IS 'Function-computed SHA-256 of audit_preimage_v1; caller input is not authoritative.';
ALTER TABLE freebyrd_evidence_audit.audit_head ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_evidence_audit.audit_head FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_evidence_audit.audit_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_evidence_audit.audit_event FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_head_scope_policy ON freebyrd_evidence_audit.audit_head
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY audit_event_scope_policy ON freebyrd_evidence_audit.audit_event
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND (location_id IS NULL OR location_id = freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND (location_id IS NULL OR location_id = freebyrd_control.optional_location_id()));

CREATE OR REPLACE FUNCTION freebyrd_evidence_audit.unit2_component(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT
SET search_path = pg_catalog, freebyrd_evidence_audit, pg_temp
AS $$ SELECT octet_length(convert_to(p_value, 'UTF8'))::text || ':' || p_value $$;
CREATE OR REPLACE FUNCTION freebyrd_evidence_audit.unit2_nullable_component(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, freebyrd_evidence_audit, pg_temp
AS $$ SELECT CASE WHEN p_value IS NULL THEN '-1:' ELSE freebyrd_evidence_audit.unit2_component(p_value) END $$;
CREATE OR REPLACE FUNCTION freebyrd_evidence_audit.audit_preimage_v1(
  p_audit_event_id uuid, p_tenant_id uuid, p_location_id uuid, p_principal_id uuid,
  p_actor_type text, p_object_type text, p_object_id uuid, p_event_type text,
  p_policy_ref text, p_config_ref text, p_approval_ref text, p_evidence_ref text,
  p_authority_code text, p_result_code text, p_prior_state_ref text, p_resulting_state_ref text,
  p_correlation_id uuid, p_causation_id uuid, p_stable_action_key text,
  p_recorded_at timestamptz, p_schema_version integer, p_payload_hash text,
  p_integrity_sequence bigint, p_integrity_hash_version integer, p_previous_entry_hash text
) RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, freebyrd_evidence_audit, pg_temp
AS $$
  SELECT 'v1|' ||
    freebyrd_evidence_audit.unit2_component(lower(p_audit_event_id::text)) ||
    freebyrd_evidence_audit.unit2_component(lower(p_tenant_id::text)) ||
    freebyrd_evidence_audit.unit2_nullable_component(lower(p_location_id::text)) ||
    freebyrd_evidence_audit.unit2_nullable_component(lower(p_principal_id::text)) ||
    freebyrd_evidence_audit.unit2_component(p_actor_type) ||
    freebyrd_evidence_audit.unit2_component(p_object_type) ||
    freebyrd_evidence_audit.unit2_nullable_component(lower(p_object_id::text)) ||
    freebyrd_evidence_audit.unit2_component(p_event_type) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_policy_ref) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_config_ref) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_approval_ref) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_evidence_ref) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_authority_code) ||
    freebyrd_evidence_audit.unit2_component(p_result_code) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_prior_state_ref) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_resulting_state_ref) ||
    freebyrd_evidence_audit.unit2_component(lower(p_correlation_id::text)) ||
    freebyrd_evidence_audit.unit2_nullable_component(lower(p_causation_id::text)) ||
    freebyrd_evidence_audit.unit2_nullable_component(p_stable_action_key) ||
    freebyrd_evidence_audit.unit2_component(to_char(p_recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) ||
    freebyrd_evidence_audit.unit2_component(p_schema_version::text) ||
    freebyrd_evidence_audit.unit2_component(lower(p_payload_hash)) ||
    freebyrd_evidence_audit.unit2_component(p_integrity_sequence::text) ||
    freebyrd_evidence_audit.unit2_component(p_integrity_hash_version::text) ||
    freebyrd_evidence_audit.unit2_component(lower(p_previous_entry_hash));
$$;

CREATE OR REPLACE FUNCTION freebyrd_evidence_audit.append_audit_event(
  p_audit_event_id uuid, p_tenant_id uuid, p_location_id uuid, p_principal_id uuid,
  p_actor_type text, p_object_type text, p_object_id uuid, p_event_type text,
  p_result_code text, p_correlation_id uuid, p_causation_id uuid, p_stable_action_key text,
  p_payload_hash text
) RETURNS TABLE(audit_event_id uuid, integrity_sequence bigint, current_entry_hash text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
DECLARE v_sequence bigint; v_previous text; v_current text; v_recorded timestamptz := clock_timestamp();
BEGIN
  IF freebyrd_control.require_uuid_setting('app.tenant_id') <> p_tenant_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_SCOPE_CROSS_TENANT_REFERENCE';
  END IF;
  IF p_location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_SCOPE_WRONG_LOCATION';
  END IF;
  PERFORM freebyrd_control.assert_visible_principal(p_tenant_id, p_principal_id);
  IF current_setting('app.unit2_inject_audit_failure', true) = 'true' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT2_INJECTED_AUDIT_FAILURE';
  END IF;
  INSERT INTO freebyrd_evidence_audit.audit_head (tenant_id) VALUES (p_tenant_id)
    ON CONFLICT (tenant_id) DO NOTHING;
  SELECT h.current_sequence, h.current_entry_hash INTO v_sequence, v_previous
    FROM freebyrd_evidence_audit.audit_head AS h WHERE h.tenant_id = p_tenant_id FOR UPDATE;
  v_sequence := v_sequence + 1;
  v_current := encode(public.digest(freebyrd_evidence_audit.audit_preimage_v1(
    p_audit_event_id, p_tenant_id, p_location_id, p_principal_id, p_actor_type,
    p_object_type, p_object_id, p_event_type, NULL, NULL, NULL, NULL, NULL, p_result_code,
    NULL, NULL, p_correlation_id, p_causation_id, p_stable_action_key, v_recorded, 1,
    p_payload_hash, v_sequence, 1, v_previous
  ), 'sha256'), 'hex');
  INSERT INTO freebyrd_evidence_audit.audit_event (
    audit_event_id, tenant_id, location_id, principal_id, actor_type, object_type,
    object_id, event_type, policy_ref, config_ref, approval_ref, evidence_ref, authority_code,
    result_code, prior_state_ref, resulting_state_ref, correlation_id, causation_id, stable_action_key,
    recorded_at, schema_version, canonical_payload_hash, integrity_sequence,
    integrity_hash_version, previous_entry_hash, current_entry_hash
  ) VALUES (
    p_audit_event_id, p_tenant_id, p_location_id, p_principal_id, p_actor_type,
    p_object_type, p_object_id, p_event_type, NULL, NULL, NULL, NULL, NULL,
    p_result_code, NULL, NULL, p_correlation_id, p_causation_id, p_stable_action_key,
    v_recorded, 1, lower(p_payload_hash), v_sequence, 1, lower(v_previous), lower(v_current)
  );
  UPDATE freebyrd_evidence_audit.audit_head
    SET current_sequence=v_sequence, current_entry_hash=lower(v_current), updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant_id;
  RETURN QUERY SELECT p_audit_event_id, v_sequence, lower(v_current);
END;
$$;

CREATE OR REPLACE FUNCTION freebyrd_evidence_audit.verify_audit_chain(p_tenant_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
DECLARE
  e record;
  expected_previous text := encode(public.digest('', 'sha256'), 'hex');
  expected_current text;
  expected_sequence bigint := 0;
  head_sequence bigint;
  head_hash text;
BEGIN
  IF freebyrd_control.require_uuid_setting('app.tenant_id') <> p_tenant_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_SCOPE_CROSS_TENANT_REFERENCE';
  END IF;
  FOR e IN SELECT * FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=p_tenant_id ORDER BY integrity_sequence LOOP
    expected_sequence := expected_sequence + 1;
    expected_current := encode(public.digest(freebyrd_evidence_audit.audit_preimage_v1(
      e.audit_event_id,e.tenant_id,e.location_id,e.principal_id,e.actor_type,e.object_type,
      e.object_id,e.event_type,e.policy_ref,e.config_ref,e.approval_ref,e.evidence_ref,e.authority_code,
      e.result_code,e.prior_state_ref,e.resulting_state_ref,e.correlation_id,e.causation_id,e.stable_action_key,
      e.recorded_at,e.schema_version,e.canonical_payload_hash,e.integrity_sequence,e.integrity_hash_version,
      expected_previous
    ), 'sha256'), 'hex');
    IF e.integrity_sequence <> expected_sequence OR e.previous_entry_hash <> expected_previous OR e.current_entry_hash <> expected_current THEN RETURN false; END IF;
    expected_previous := expected_current;
  END LOOP;
  SELECT h.current_sequence, h.current_entry_hash INTO head_sequence, head_hash
    FROM freebyrd_evidence_audit.audit_head AS h WHERE h.tenant_id=p_tenant_id;
  IF NOT FOUND THEN RETURN expected_sequence = 0; END IF;
  RETURN head_sequence = expected_sequence AND head_hash = expected_previous;
END;
$$;
INSERT INTO freebyrd_control.unit2_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202609300003','evidence-audit','Append-only tenant audit chain with versioned full-row integrity preimage.',1,
  'Add audit head/event tables, RLS and controlled append/verify functions.','Short DDL locks only in disposable empty synthetic database.',
  'Additive Unit 2 foundation; no existing product data.','Destroy synthetic database and reapply forward migrations; no production rollback asserted.',
  'db/verification/unit2-verification.sql#audit','Backend Architecture & Coder-Package Lead'
);
REVOKE ALL ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION freebyrd_evidence_audit.verify_audit_chain(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.append_audit_event(uuid,uuid,uuid,uuid,text,text,uuid,text,text,uuid,uuid,text,text) TO fb_api_runtime;
GRANT EXECUTE ON FUNCTION freebyrd_evidence_audit.verify_audit_chain(uuid) TO fb_api_runtime, fb_verification;
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_evidence_audit FROM PUBLIC;
GRANT SELECT ON freebyrd_evidence_audit.audit_head, freebyrd_evidence_audit.audit_event TO fb_api_runtime, fb_worker_runtime, fb_verification;
REVOKE ALL ON FUNCTION freebyrd_evidence_audit.unit2_component(text),
  freebyrd_evidence_audit.unit2_nullable_component(text),
  freebyrd_evidence_audit.audit_preimage_v1(uuid,uuid,uuid,uuid,text,text,uuid,text,text,text,text,text,text,text,text,text,uuid,uuid,text,timestamptz,integer,text,bigint,integer,text) FROM PUBLIC;
RESET ROLE;
