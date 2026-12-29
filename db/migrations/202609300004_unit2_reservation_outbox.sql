-- up migration
-- unit2_control: module_owner=action-ledger-delivery; schema_version=1; purpose=scope-qualified consequence/reservation/PENDING outbox foundation.
-- unit2_control: forward_plan=expand-only ledger tables/functions; lock_availability=short catalog/table locks on empty disposable synthetic baseline.
-- unit2_control: compatibility=additive Unit 2 foundation with no provider delivery or product effects; local_recovery=drop disposable container and reapply forward migration.
-- unit2_control: validation=db/verification/unit2-verification.sql#ledger; recovery_owner=Backend Architecture & Coder-Package Lead.
SET ROLE fb_migration;
CREATE TABLE freebyrd_action_ledger_delivery.normalized_consequence (
  normalized_consequence_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_key text GENERATED ALWAYS AS (CASE WHEN scope_kind='TENANT' THEN 'TENANT' ELSE 'LOCATION:' || lower(location_id::text) END) STORED,
  normalized_consequence_key text NOT NULL,
  action_kind text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT normalized_consequence_scope_shape CHECK ((scope_kind='TENANT' AND location_id IS NULL) OR (scope_kind='LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT normalized_consequence_location_fk FOREIGN KEY (tenant_id,location_id) REFERENCES freebyrd_tenant_location.location(tenant_id,location_id) ON DELETE RESTRICT,
  CONSTRAINT normalized_consequence_unique UNIQUE NULLS NOT DISTINCT (tenant_id,location_id,normalized_consequence_key,action_kind),
  CONSTRAINT normalized_consequence_tenant_id_unique UNIQUE (tenant_id,normalized_consequence_id),
  CONSTRAINT normalized_consequence_scope_reference_unique UNIQUE (tenant_id,scope_key,normalized_consequence_id)
);
COMMENT ON TABLE freebyrd_action_ledger_delivery.normalized_consequence IS 'Unit 2 duplicate-consequence boundary scoped by tenant/location/action kind.';
COMMENT ON COLUMN freebyrd_action_ledger_delivery.normalized_consequence.scope_key IS 'Generated non-null structural scope reference used only for exact same-scope composite relationships.';
CREATE TABLE freebyrd_action_ledger_delivery.action_reservation (
  action_reservation_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_key text GENERATED ALWAYS AS (CASE WHEN scope_kind='TENANT' THEN 'TENANT' ELSE 'LOCATION:' || lower(location_id::text) END) STORED,
  normalized_consequence_id uuid NOT NULL,
  action_kind text NOT NULL,
  stable_action_key text NOT NULL,
  authorization_basis_ref text NOT NULL CHECK (btrim(authorization_basis_ref) <> ''),
  state text NOT NULL CHECK (state IN ('RESERVED','CANCELLED','EXPIRED')),
  audit_event_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NULL,
  schema_version integer NOT NULL DEFAULT 1,
  CONSTRAINT action_reservation_scope_shape CHECK ((scope_kind='TENANT' AND location_id IS NULL) OR (scope_kind='LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT action_reservation_location_fk FOREIGN KEY (tenant_id,location_id) REFERENCES freebyrd_tenant_location.location(tenant_id,location_id) ON DELETE RESTRICT,
  CONSTRAINT action_reservation_consequence_fk FOREIGN KEY (tenant_id,normalized_consequence_id) REFERENCES freebyrd_action_ledger_delivery.normalized_consequence(tenant_id,normalized_consequence_id) ON DELETE RESTRICT,
  CONSTRAINT action_reservation_consequence_scope_fk FOREIGN KEY (tenant_id,scope_key,normalized_consequence_id) REFERENCES freebyrd_action_ledger_delivery.normalized_consequence(tenant_id,scope_key,normalized_consequence_id) ON DELETE RESTRICT,
  CONSTRAINT action_reservation_audit_fk FOREIGN KEY (tenant_id,audit_event_id) REFERENCES freebyrd_evidence_audit.audit_event(tenant_id,audit_event_id) ON DELETE RESTRICT,
  CONSTRAINT action_reservation_unique UNIQUE NULLS NOT DISTINCT (tenant_id,location_id,stable_action_key,action_kind),
  CONSTRAINT action_reservation_consequence_unique UNIQUE (tenant_id,normalized_consequence_id),
  CONSTRAINT action_reservation_tenant_id_unique UNIQUE (tenant_id,action_reservation_id),
  CONSTRAINT action_reservation_scope_reference_unique UNIQUE (tenant_id,scope_key,action_reservation_id)
);
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_reservation IS 'Unit 2 pre-effect reservation; one reservation per tenant-qualified normalized consequence.';
COMMENT ON COLUMN freebyrd_action_ledger_delivery.action_reservation.authorization_basis_ref IS 'Synthetic non-authorizing Unit 2 trace reference; no policy/grant foreign key.';
CREATE TABLE freebyrd_action_ledger_delivery.canonical_event_outbox (
  canonical_event_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind text NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  scope_key text GENERATED ALWAYS AS (CASE WHEN scope_kind='TENANT' THEN 'TENANT' ELSE 'LOCATION:' || lower(location_id::text) END) STORED,
  action_reservation_id uuid NOT NULL,
  contract_version text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  payload_hash text NOT NULL,
  payload_ref text NOT NULL,
  state text NOT NULL CHECK (state = 'PENDING'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT outbox_scope_shape CHECK ((scope_kind='TENANT' AND location_id IS NULL) OR (scope_kind='LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT outbox_location_fk FOREIGN KEY (tenant_id,location_id) REFERENCES freebyrd_tenant_location.location(tenant_id,location_id) ON DELETE RESTRICT,
  CONSTRAINT outbox_reservation_fk FOREIGN KEY (tenant_id,action_reservation_id) REFERENCES freebyrd_action_ledger_delivery.action_reservation(tenant_id,action_reservation_id) ON DELETE RESTRICT,
  CONSTRAINT outbox_reservation_scope_fk FOREIGN KEY (tenant_id,scope_key,action_reservation_id) REFERENCES freebyrd_action_ledger_delivery.action_reservation(tenant_id,scope_key,action_reservation_id) ON DELETE RESTRICT,
  CONSTRAINT outbox_reservation_unique UNIQUE (tenant_id,action_reservation_id)
);
COMMENT ON TABLE freebyrd_action_ledger_delivery.canonical_event_outbox IS 'Unit 2 durable post-persistence record, constrained to PENDING only; no Unit 4 effect execution.';

ALTER TABLE freebyrd_action_ledger_delivery.normalized_consequence ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.normalized_consequence FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_reservation ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_reservation FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.canonical_event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.canonical_event_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY normalized_consequence_scope_policy ON freebyrd_action_ledger_delivery.normalized_consequence
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY action_reservation_scope_policy ON freebyrd_action_ledger_delivery.action_reservation
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY canonical_event_outbox_scope_policy ON freebyrd_action_ledger_delivery.canonical_event_outbox
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));

CREATE OR REPLACE FUNCTION freebyrd_action_ledger_delivery.reserve_synthetic_action(
  p_tenant_id uuid, p_location_id uuid, p_scope_kind text,
  p_normalized_consequence_id uuid, p_normalized_consequence_key text,
  p_action_reservation_id uuid, p_action_kind text, p_stable_action_key text,
  p_authorization_basis_ref text, p_audit_event_id uuid, p_correlation_id uuid,
  p_canonical_event_id uuid, p_payload_hash text, p_payload_ref text
) RETURNS TABLE(action_reservation_id uuid, normalized_consequence_id uuid, classification text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_action_ledger_delivery, freebyrd_evidence_audit, freebyrd_control, pg_temp
AS $$
DECLARE v_reservation_id uuid; v_consequence_id uuid; v_existing_consequence_id uuid;
BEGIN
  IF freebyrd_control.require_uuid_setting('app.tenant_id') <> p_tenant_id THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_SCOPE_CROSS_TENANT_REFERENCE';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_scope_kind);
  IF p_scope_kind='LOCATION' THEN
    PERFORM freebyrd_control.assert_visible_location(p_tenant_id, p_location_id);
  END IF;
  IF (p_scope_kind='TENANT' AND p_location_id IS NOT NULL) OR (p_scope_kind='LOCATION' AND p_location_id IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_SCOPE_KIND_LOCATION_MISMATCH';
  END IF;
  INSERT INTO freebyrd_action_ledger_delivery.normalized_consequence(
    normalized_consequence_id,tenant_id,location_id,scope_kind,normalized_consequence_key,action_kind
  ) VALUES (p_normalized_consequence_id,p_tenant_id,p_location_id,p_scope_kind,p_normalized_consequence_key,p_action_kind)
  ON CONFLICT (tenant_id,location_id,normalized_consequence_key,action_kind)
  DO UPDATE SET normalized_consequence_key=EXCLUDED.normalized_consequence_key
  RETURNING freebyrd_action_ledger_delivery.normalized_consequence.normalized_consequence_id INTO v_consequence_id;
  -- Serialize every request for the normalized consequence, regardless of caller idempotency key.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || '|' || v_consequence_id::text, 0));
  SELECT r.action_reservation_id, r.normalized_consequence_id INTO v_reservation_id, v_existing_consequence_id
    FROM freebyrd_action_ledger_delivery.action_reservation AS r
    WHERE r.tenant_id=p_tenant_id AND r.normalized_consequence_id=v_consequence_id;
  IF v_reservation_id IS NOT NULL THEN
    RETURN QUERY SELECT v_reservation_id, v_existing_consequence_id, 'EXISTING';
    RETURN;
  END IF;
  PERFORM freebyrd_evidence_audit.append_audit_event(
    p_audit_event_id,p_tenant_id,p_location_id,freebyrd_control.require_uuid_setting('app.principal_id'),
    'SYNTHETIC','ACTION_RESERVATION',p_action_reservation_id,'RESERVED','PERSISTED',p_correlation_id,NULL,p_stable_action_key,p_payload_hash
  );
  INSERT INTO freebyrd_action_ledger_delivery.action_reservation(
    action_reservation_id,tenant_id,location_id,scope_kind,normalized_consequence_id,action_kind,
    stable_action_key,authorization_basis_ref,state,audit_event_id
  ) VALUES (p_action_reservation_id,p_tenant_id,p_location_id,p_scope_kind,v_consequence_id,p_action_kind,
    p_stable_action_key,p_authorization_basis_ref,'RESERVED',p_audit_event_id)
  RETURNING freebyrd_action_ledger_delivery.action_reservation.action_reservation_id INTO v_reservation_id;
  IF current_setting('app.unit2_inject_reservation_failure', true) = 'true' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT2_INJECTED_RESERVATION_FAILURE';
  END IF;
  IF current_setting('app.unit2_inject_outbox_failure', true) = 'true' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT2_INJECTED_OUTBOX_FAILURE';
  END IF;
  INSERT INTO freebyrd_action_ledger_delivery.canonical_event_outbox(
    canonical_event_id,tenant_id,location_id,scope_kind,action_reservation_id,
    contract_version,payload_hash,payload_ref,state
  ) VALUES (p_canonical_event_id,p_tenant_id,p_location_id,p_scope_kind,v_reservation_id,
    'unit2.synthetic.v1',p_payload_hash,p_payload_ref,'PENDING');
  RETURN QUERY SELECT v_reservation_id, v_consequence_id, 'RESERVED';
END;
$$;
INSERT INTO freebyrd_control.unit2_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202609300004','action-ledger-delivery','Scope-qualified normalized consequence, one reservation per consequence, and PENDING-only outbox.',1,
  'Add ledger tables, structural tenant/scope composite FKs and synthetic reservation function.','Short DDL locks only in disposable empty synthetic database.',
  'Additive Unit 2 foundation; no provider attempts/results/effects.','Destroy synthetic database and reapply forward migrations; no production rollback asserted.',
  'db/verification/unit2-verification.sql#ledger','Backend Architecture & Coder-Package Lead'
);
REVOKE ALL ON FUNCTION freebyrd_action_ledger_delivery.reserve_synthetic_action(uuid,uuid,text,uuid,text,uuid,text,text,text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.reserve_synthetic_action(uuid,uuid,text,uuid,text,uuid,text,text,text,uuid,uuid,uuid,text,text) TO fb_api_runtime;
REVOKE ALL ON ALL TABLES IN SCHEMA freebyrd_action_ledger_delivery FROM PUBLIC;
GRANT SELECT ON freebyrd_action_ledger_delivery.normalized_consequence,
  freebyrd_action_ledger_delivery.action_reservation,
  freebyrd_action_ledger_delivery.canonical_event_outbox
  TO fb_api_runtime, fb_worker_runtime, fb_verification;
RESET ROLE;
