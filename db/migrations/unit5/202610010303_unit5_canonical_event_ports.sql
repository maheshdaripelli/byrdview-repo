-- up migration
-- unit5_control: migration_id=202610010303; module_owner=event-ingress-normalization; schema_version=1; purpose=mapping revision, canonical envelope/facts, publication request/attempt, U5-owned canonical publication log/checkpoint/subscription/status/replay, the D3 sealed publication fault fixture and the U5 ports.
-- unit5_control: forward_plan=assert M302; create relations and the fb_u5_* type family; create resolve_and_normalize_ingress_v1, request_canonical_event_publication_v1, read_ingress_disposition_v1, publish_canonical_event_v1, subscribe_canonical_delivery_v1, read_canonical_delivery_status_v1 and replay_canonical_delivery_v1 as their final owner; temporary CREATE revoked in-migration.
-- unit5_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit5_control: compatibility=additive only; canonical publication/delivery is U5-owned (XCOMP-B), never a U4 ledger/outbox reference; no U4 schema/table/callable access.
-- unit5_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit5_control: local_recovery=discard synthetic database and reapply Units 2-4, role fixtures, then M301, M401, M402, M302, M303, M304.
-- unit5_control: validation=db/verification/unit5-u6-foundation-verification.sql#m303; recovery_owner=Backend Architecture & Coder-Package Lead.

DO $$
BEGIN
  IF to_regclass('freebyrd_event_ingress_normalization.ingress_scope_resolution') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_PREDECESSOR_M302_MISSING';
  END IF;
  IF to_regclass('freebyrd_event_ingress_normalization.canonical_event_envelope') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_UNIT5_CATALOG_COLLISION';
  END IF;
END $$;

SET ROLE fb_migration;

CREATE TABLE freebyrd_event_ingress_normalization.ingress_mapping_revision (
  ingress_mapping_revision_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  source_system_code varchar(128) NOT NULL,
  source_schema varchar(128) NOT NULL,
  canonical_contract_name varchar(128) NOT NULL,
  canonical_contract_version varchar(32) NOT NULL,
  canonical_event_type varchar(64) NOT NULL CHECK (canonical_event_type ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  fact_field_codes varchar(64)[] NOT NULL,
  fact_value_kinds varchar(16)[] NOT NULL,
  fact_classifications varchar(16)[] NOT NULL,
  mapping_digest bytea NOT NULL CHECK (octet_length(mapping_digest) = 32),
  mapping_status varchar(32) NOT NULL CHECK (mapping_status IN ('LOCAL_SYNTHETIC_ONLY','APPROVED_FOR_FUTURE_BINDING','REVOKED')),
  supersedes_mapping_revision_id uuid NULL,
  effective_from_utc timestamptz NOT NULL,
  effective_until_utc timestamptz NULL,
  approval_basis_ref uuid NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT ingress_mapping_revision_supersedes_fk FOREIGN KEY (supersedes_mapping_revision_id)
    REFERENCES freebyrd_event_ingress_normalization.ingress_mapping_revision(ingress_mapping_revision_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ingress_mapping_revision_revocation_shape CHECK ((mapping_status = 'REVOKED') = (supersedes_mapping_revision_id IS NOT NULL)),
  CONSTRAINT ingress_mapping_revision_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT ingress_mapping_revision_field_arrays CHECK (cardinality(fact_field_codes) BETWEEN 1 AND 64
    AND cardinality(fact_value_kinds) = cardinality(fact_field_codes)
    AND cardinality(fact_classifications) = cardinality(fact_field_codes)),
  CONSTRAINT ingress_mapping_revision_effective_range CHECK (effective_until_utc IS NULL OR effective_until_utc > effective_from_utc),
  CONSTRAINT ingress_mapping_revision_identity_unique UNIQUE NULLS NOT DISTINCT (tenant_id, location_id, source_system_code,
    source_schema, canonical_contract_name, canonical_contract_version, mapping_digest, mapping_status),
  CONSTRAINT ingress_mapping_revision_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT ingress_mapping_revision_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX ingress_mapping_revision_current_idx ON freebyrd_event_ingress_normalization.ingress_mapping_revision
  (tenant_id, source_system_code, source_schema, effective_from_utc);
ALTER TABLE freebyrd_event_ingress_normalization.ingress_scope_resolution
  ADD CONSTRAINT ingress_scope_resolution_mapping_fk FOREIGN KEY (ingress_mapping_revision_id)
  REFERENCES freebyrd_event_ingress_normalization.ingress_mapping_revision(ingress_mapping_revision_id) ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE TABLE freebyrd_event_ingress_normalization.canonical_event_envelope (
  canonical_event_id uuid PRIMARY KEY,
  lineage_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  resolution_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_scope_resolution(resolution_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ingress_mapping_revision_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_mapping_revision(ingress_mapping_revision_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  raw_evidence_reference_id uuid NOT NULL REFERENCES freebyrd_evidence_audit.raw_evidence_reference(evidence_reference_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  canonical_contract_name varchar(128) NOT NULL,
  canonical_contract_version varchar(32) NOT NULL,
  canonical_event_type varchar(64) NOT NULL,
  canonical_object_type varchar(64) NULL,
  canonical_object_id uuid NULL,
  correlation_id uuid NOT NULL,
  causation_id uuid NULL,
  parsed_observed_at_utc timestamptz NULL,
  parsed_provider_created_at_utc timestamptz NULL,
  received_at_utc timestamptz NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  source_system_code varchar(128) NOT NULL,
  source_reference_hash bytea NOT NULL CHECK (octet_length(source_reference_hash) = 32),
  raw_evidence_hash bytea NOT NULL CHECK (octet_length(raw_evidence_hash) = 32),
  data_classification varchar(16) NOT NULL CHECK (data_classification IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  redaction_profile_version varchar(64) NOT NULL,
  canonical_payload_digest bytea NOT NULL CHECK (octet_length(canonical_payload_digest) = 32),
  canonical_event_digest bytea NOT NULL CHECK (octet_length(canonical_event_digest) = 32),
  binding_result_digest bytea NOT NULL CHECK (octet_length(binding_result_digest) = 32),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT canonical_event_envelope_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT canonical_event_envelope_object_pair CHECK ((canonical_object_type IS NULL) = (canonical_object_id IS NULL)),
  CONSTRAINT canonical_event_envelope_lineage_unique UNIQUE (lineage_id),
  CONSTRAINT canonical_event_envelope_digest_unique UNIQUE (tenant_id, canonical_event_digest),
  CONSTRAINT canonical_event_envelope_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT canonical_event_envelope_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX canonical_event_envelope_scope_received_idx ON freebyrd_event_ingress_normalization.canonical_event_envelope (tenant_id, location_id, received_at_utc);
CREATE INDEX canonical_event_envelope_correlation_idx ON freebyrd_event_ingress_normalization.canonical_event_envelope (correlation_id);
CREATE INDEX canonical_event_envelope_type_time_idx ON freebyrd_event_ingress_normalization.canonical_event_envelope (canonical_event_type, received_at_utc);
CREATE INDEX canonical_event_envelope_source_idx ON freebyrd_event_ingress_normalization.canonical_event_envelope (source_system_code, source_reference_hash);

CREATE TABLE freebyrd_event_ingress_normalization.canonical_event_fact (
  canonical_event_fact_id uuid PRIMARY KEY,
  canonical_event_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.canonical_event_envelope(canonical_event_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  fact_ordinal integer NOT NULL CHECK (fact_ordinal >= 1),
  fact_schema_name varchar(128) NOT NULL,
  fact_schema_version varchar(32) NOT NULL,
  field_code varchar(64) NOT NULL CHECK (field_code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
  value_kind varchar(16) NOT NULL CHECK (value_kind IN ('TEXT','INTEGER','NUMERIC','BOOLEAN','TIMESTAMP','UUID','DIGEST')),
  text_value varchar(512) NULL,
  integer_value bigint NULL,
  numeric_value numeric(20,6) NULL,
  boolean_value boolean NULL,
  timestamp_value timestamptz NULL,
  uuid_value uuid NULL,
  digest_value bytea NULL CHECK (digest_value IS NULL OR octet_length(digest_value) = 32),
  field_classification varchar(16) NOT NULL CHECK (field_classification IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  redaction_profile_version varchar(64) NOT NULL,
  fact_digest bytea NOT NULL CHECK (octet_length(fact_digest) = 32),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT canonical_event_fact_one_value CHECK (num_nonnulls(text_value, integer_value, numeric_value, boolean_value,
    timestamp_value, uuid_value, digest_value) = 1),
  CONSTRAINT canonical_event_fact_value_kind CHECK (
    (value_kind = 'TEXT' AND text_value IS NOT NULL) OR (value_kind = 'INTEGER' AND integer_value IS NOT NULL)
    OR (value_kind = 'NUMERIC' AND numeric_value IS NOT NULL) OR (value_kind = 'BOOLEAN' AND boolean_value IS NOT NULL)
    OR (value_kind = 'TIMESTAMP' AND timestamp_value IS NOT NULL) OR (value_kind = 'UUID' AND uuid_value IS NOT NULL)
    OR (value_kind = 'DIGEST' AND digest_value IS NOT NULL)),
  CONSTRAINT canonical_event_fact_ordinal_unique UNIQUE (canonical_event_id, fact_ordinal),
  CONSTRAINT canonical_event_fact_field_unique UNIQUE (canonical_event_id, field_code)
);
CREATE INDEX canonical_event_fact_field_idx ON freebyrd_event_ingress_normalization.canonical_event_fact (field_code);

CREATE TABLE freebyrd_event_ingress_normalization.canonical_event_publication_request (
  publication_request_id uuid PRIMARY KEY,
  canonical_event_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.canonical_event_envelope(canonical_event_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  lineage_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  publication_key bytea NOT NULL CHECK (octet_length(publication_key) = 32),
  target_contract_name varchar(128) NOT NULL,
  target_contract_version varchar(32) NOT NULL,
  source_envelope_digest bytea NOT NULL CHECK (octet_length(source_envelope_digest) = 32),
  canonical_event_digest bytea NOT NULL CHECK (octet_length(canonical_event_digest) = 32),
  fact_set_digest bytea NOT NULL CHECK (octet_length(fact_set_digest) = 32),
  origin_idempotency_key uuid NOT NULL,
  origin_request_digest bytea NOT NULL CHECK (octet_length(origin_request_digest) = 32),
  current_state varchar(32) NOT NULL CHECK (current_state IN ('PENDING','PUBLICATION_UNCONFIRMED','PUBLICATION_REQUESTED','RESTRICTED')),
  ledger_ref uuid NULL,
  reason_code varchar(64) NULL,
  state_version integer NOT NULL CHECK (state_version >= 1),
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_attempt_at_utc timestamptz NULL,
  requested_at_utc timestamptz NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT canonical_event_publication_request_ledger_shape CHECK ((current_state = 'PUBLICATION_REQUESTED') = (ledger_ref IS NOT NULL)
    AND (current_state = 'PUBLICATION_REQUESTED') = (requested_at_utc IS NOT NULL)),
  CONSTRAINT canonical_event_publication_request_event_unique UNIQUE (canonical_event_id),
  CONSTRAINT canonical_event_publication_request_key_unique UNIQUE (tenant_id, publication_key),
  CONSTRAINT canonical_event_publication_request_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT canonical_event_publication_request_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX canonical_event_publication_request_state_idx ON freebyrd_event_ingress_normalization.canonical_event_publication_request (current_state, created_at_utc);

CREATE TABLE freebyrd_event_ingress_normalization.canonical_event_publication_attempt (
  publication_attempt_id uuid PRIMARY KEY,
  publication_request_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.canonical_event_publication_request(publication_request_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  attempt_no integer NOT NULL CHECK (attempt_no >= 1),
  attempted_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  target_contract_name varchar(128) NOT NULL,
  target_contract_version varchar(32) NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  outcome varchar(32) NOT NULL CHECK (outcome IN ('SUCCESS','DUPLICATE_SUCCESS','RETRYABLE_FAILURE','NONRETRYABLE_FAILURE','UNKNOWN')),
  target_ref uuid NULL,
  failure_code varchar(64) NULL,
  correlation_id uuid NOT NULL,
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT canonical_event_publication_attempt_outcome_shape CHECK (
    (outcome IN ('SUCCESS','DUPLICATE_SUCCESS')) = (target_ref IS NOT NULL)
    AND (outcome IN ('SUCCESS','DUPLICATE_SUCCESS')) = (failure_code IS NULL)),
  CONSTRAINT canonical_event_publication_attempt_unique UNIQUE (publication_request_id, attempt_no)
);
CREATE INDEX canonical_event_publication_attempt_time_idx ON freebyrd_event_ingress_normalization.canonical_event_publication_attempt (publication_request_id, attempted_at_utc);

-- U5-owned producer checkpoint (current) and immutable canonical publication log (XCOMP-B).
CREATE TABLE freebyrd_event_ingress_normalization.canonical_producer_checkpoint (
  tenant_id uuid PRIMARY KEY REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  last_source_sequence bigint NOT NULL CHECK (last_source_sequence >= 0),
  checkpoint_digest bytea NOT NULL CHECK (octet_length(checkpoint_digest) = 32),
  checkpoint_version bigint NOT NULL CHECK (checkpoint_version >= 1),
  updated_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION')
);
CREATE TABLE freebyrd_event_ingress_normalization.canonical_publication_log (
  publication_id uuid PRIMARY KEY,
  publication_request_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.canonical_event_publication_request(publication_request_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  canonical_event_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.canonical_event_envelope(canonical_event_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  publication_key bytea NOT NULL CHECK (octet_length(publication_key) = 32),
  source_sequence bigint NOT NULL CHECK (source_sequence >= 1),
  producer_checkpoint_digest bytea NOT NULL CHECK (octet_length(producer_checkpoint_digest) = 32),
  canonical_event_type varchar(64) NOT NULL,
  canonical_event_digest bytea NOT NULL CHECK (octet_length(canonical_event_digest) = 32),
  data_classification varchar(16) NOT NULL CHECK (data_classification IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  delivery_digest bytea NOT NULL CHECK (octet_length(delivery_digest) = 32),
  publication_state varchar(16) NOT NULL CHECK (publication_state = 'PUBLISHED'),
  published_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT canonical_publication_log_request_unique UNIQUE (publication_request_id),
  CONSTRAINT canonical_publication_log_event_unique UNIQUE (canonical_event_id),
  CONSTRAINT canonical_publication_log_key_unique UNIQUE (tenant_id, publication_key),
  CONSTRAINT canonical_publication_log_sequence_unique UNIQUE (tenant_id, source_sequence),
  CONSTRAINT canonical_publication_log_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT canonical_publication_log_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE TABLE freebyrd_event_ingress_normalization.canonical_delivery_subscription (
  subscription_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  scope_kind varchar(16) NOT NULL CHECK (scope_kind IN ('TENANT','LOCATION')),
  subscriber_code varchar(64) NOT NULL CHECK (subscriber_code IN ('U7_AGENT_GATEWAY','U9_READ_MODEL_EXPORT','LOCAL_SYNTHETIC_TEST')),
  max_classification varchar(16) NOT NULL CHECK (max_classification IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  redaction_profile_version varchar(64) NOT NULL,
  event_type_filter varchar(64) NULL,
  cursor_state varchar(16) NOT NULL CHECK (cursor_state IN ('ACTIVE','PAUSED','REVOKED')),
  subscription_digest bytea NOT NULL CHECK (octet_length(subscription_digest) = 32),
  idempotency_key uuid NOT NULL,
  request_digest bytea NOT NULL CHECK (octet_length(request_digest) = 32),
  subscriber_principal_ref uuid NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  retention_disposition_code varchar(64) NOT NULL DEFAULT 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'
    CHECK (retention_disposition_code = 'PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION'),
  CONSTRAINT canonical_delivery_subscription_scope_shape CHECK ((scope_kind = 'TENANT' AND location_id IS NULL)
    OR (scope_kind = 'LOCATION' AND location_id IS NOT NULL)),
  CONSTRAINT canonical_delivery_subscription_key_unique UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT canonical_delivery_subscription_tenant_fk FOREIGN KEY (tenant_id)
    REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT canonical_delivery_subscription_location_fk FOREIGN KEY (tenant_id, location_id)
    REFERENCES freebyrd_tenant_location.location(tenant_id, location_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

-- D3 sealed one-shot local fault fixture (non-product). Armed only by the disposable bootstrap administrator;
-- read and consumed only by publish_canonical_event_v1. No port, request field, GUC or environment toggle.
CREATE TABLE freebyrd_event_ingress_normalization.publication_fault_fixture (
  publication_fault_fixture_id uuid PRIMARY KEY,
  lineage_id uuid NOT NULL REFERENCES freebyrd_event_ingress_normalization.ingress_lineage(lineage_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  origin_idempotency_key uuid NOT NULL,
  origin_request_digest bytea NOT NULL CHECK (octet_length(origin_request_digest) = 32),
  fault_phase varchar(48) NOT NULL CHECK (fault_phase = 'AFTER_DURABLE_PUBLICATION_BEFORE_ACK'),
  fixture_digest bytea NOT NULL CHECK (octet_length(fixture_digest) = 32),
  armed_at_utc timestamptz NOT NULL DEFAULT clock_timestamp(),
  consumption_count integer NOT NULL DEFAULT 0 CHECK (consumption_count IN (0, 1)),
  consumed_at_utc timestamptz NULL,
  consumed_by_publication_id uuid NULL,
  CONSTRAINT publication_fault_fixture_consumption_shape CHECK ((consumption_count = 1) = (consumed_at_utc IS NOT NULL)
    AND (consumption_count = 1) = (consumed_by_publication_id IS NOT NULL)),
  CONSTRAINT publication_fault_fixture_key_unique UNIQUE (lineage_id, origin_idempotency_key, origin_request_digest)
);

ALTER TABLE freebyrd_event_ingress_normalization.ingress_mapping_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.ingress_mapping_revision FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_envelope ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_envelope FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_fact ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_fact FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_publication_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_publication_request FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_publication_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_event_publication_attempt FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_producer_checkpoint ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_producer_checkpoint FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_publication_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_publication_log FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_delivery_subscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.canonical_delivery_subscription FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.publication_fault_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_event_ingress_normalization.publication_fault_fixture FORCE ROW LEVEL SECURITY;

CREATE POLICY u5_ingress_mapping_revision_definer_scope ON freebyrd_event_ingress_normalization.ingress_mapping_revision
  FOR SELECT TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_canonical_event_envelope_definer_scope ON freebyrd_event_ingress_normalization.canonical_event_envelope
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u5_canonical_event_fact_definer_scope ON freebyrd_event_ingress_normalization.canonical_event_fact
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_canonical_event_publication_request_definer_scope ON freebyrd_event_ingress_normalization.canonical_event_publication_request
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_canonical_event_publication_attempt_definer_scope ON freebyrd_event_ingress_normalization.canonical_event_publication_attempt
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_canonical_producer_checkpoint_definer_scope ON freebyrd_event_ingress_normalization.canonical_producer_checkpoint
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_canonical_publication_log_definer_scope ON freebyrd_event_ingress_normalization.canonical_publication_log
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'))
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id'));
CREATE POLICY u5_canonical_delivery_subscription_definer_scope ON freebyrd_event_ingress_normalization.canonical_delivery_subscription
  TO fb_event_ingress_normalization_definer
  USING (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id())
  WITH CHECK (tenant_id = freebyrd_control.require_uuid_setting('app.tenant_id')
    AND location_id IS NOT DISTINCT FROM freebyrd_control.optional_location_id());
CREATE POLICY u5_publication_fault_fixture_definer_consume ON freebyrd_event_ingress_normalization.publication_fault_fixture
  TO fb_event_ingress_normalization_definer USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE freebyrd_event_ingress_normalization.ingress_mapping_revision,
  freebyrd_event_ingress_normalization.canonical_event_envelope, freebyrd_event_ingress_normalization.canonical_event_fact,
  freebyrd_event_ingress_normalization.canonical_event_publication_request,
  freebyrd_event_ingress_normalization.canonical_event_publication_attempt,
  freebyrd_event_ingress_normalization.canonical_producer_checkpoint,
  freebyrd_event_ingress_normalization.canonical_publication_log,
  freebyrd_event_ingress_normalization.canonical_delivery_subscription,
  freebyrd_event_ingress_normalization.publication_fault_fixture FROM PUBLIC;
GRANT SELECT ON TABLE freebyrd_event_ingress_normalization.ingress_mapping_revision TO fb_event_ingress_normalization_definer;
GRANT SELECT, INSERT ON TABLE freebyrd_event_ingress_normalization.canonical_event_envelope,
  freebyrd_event_ingress_normalization.canonical_event_fact,
  freebyrd_event_ingress_normalization.canonical_event_publication_attempt,
  freebyrd_event_ingress_normalization.canonical_publication_log,
  freebyrd_event_ingress_normalization.canonical_delivery_subscription TO fb_event_ingress_normalization_definer;
GRANT SELECT, INSERT, UPDATE ON TABLE freebyrd_event_ingress_normalization.canonical_event_publication_request,
  freebyrd_event_ingress_normalization.canonical_producer_checkpoint TO fb_event_ingress_normalization_definer;
GRANT SELECT ON TABLE freebyrd_event_ingress_normalization.publication_fault_fixture TO fb_event_ingress_normalization_definer;
GRANT UPDATE (consumption_count, consumed_at_utc, consumed_by_publication_id)
  ON TABLE freebyrd_event_ingress_normalization.publication_fault_fixture TO fb_event_ingress_normalization_definer;

COMMENT ON TABLE freebyrd_event_ingress_normalization.ingress_mapping_revision IS 'U5: immutable versioned mapping revision defining the closed fact field set; only LOCAL_SYNTHETIC_ONLY is callable; revocation is a REVOKED successor row.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.canonical_event_envelope IS 'U5: immutable canonical event envelope; no JSON, native payload, locator, credential, external ID, action, authority or remedy field.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.canonical_event_fact IS 'U5: redacted canonical fact contract; exactly one typed value branch per fact.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.canonical_event_publication_request IS 'U5: one publication request per event; current state mutable only through U5 ports; write-once ledger reference.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.canonical_event_publication_attempt IS 'U5: append-only publication attempt outcomes.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.canonical_producer_checkpoint IS 'U5: per-tenant producer checkpoint (current); advanced only by publish_canonical_event_v1.';
COMMENT ON TABLE freebyrd_event_ingress_normalization.canonical_publication_log IS 'U5: immutable canonical publication log with contiguous per-tenant source sequence (XCOMP-B; never a U4 ledger/outbox).';
COMMENT ON TABLE freebyrd_event_ingress_normalization.canonical_delivery_subscription IS 'U5: canonical delivery subscription; owner-only callable in this tranche (U7/U9 grants arrive with their own ACL migrations).';
COMMENT ON TABLE freebyrd_event_ingress_normalization.publication_fault_fixture IS 'U5 D3 sealed one-shot local test fault (AFTER_DURABLE_PUBLICATION_BEFORE_ACK); non-product; armed only by the disposable bootstrap administrator.';

-- fb_u5_* type family.
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_fact_input_v1 AS (
  fact_ordinal integer, field_code text, value_kind text, text_value text, integer_value bigint, numeric_value numeric,
  boolean_value boolean, timestamp_value timestamptz, uuid_value uuid, digest_value bytea, field_classification text
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea, provenance_digest bytea, classification text,
  occurred_at_utc timestamptz, received_at_utc timestamptz,
  lineage_id uuid, expected_lineage_state_version integer,
  provider_connection_id uuid, expected_connection_digest bytea, expected_connection_version bigint,
  source_entity_type text, source_key_hash bytea, canonical_object_type text, canonical_object_id uuid,
  canonical_object_digest bytea, adapter_mapping_revision_id uuid, adapter_mapping_revision_digest bytea,
  ingress_mapping_revision_id uuid, ingress_mapping_digest bytea,
  parsed_source_reference_hash bytea, parsed_source_schema text, parsed_observed_at_utc timestamptz,
  parsed_provider_created_at_utc timestamptz, canonical_event_type text, canonical_payload_digest bytea,
  canonical_event_digest bytea, facts freebyrd_event_ingress_normalization.fb_u5_canonical_fact_input_v1[]
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_publication_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  publication_request_id uuid, canonical_event_id uuid, lineage_id uuid, expected_state_version integer,
  publication_key bytea, source_envelope_digest bytea, canonical_event_digest bytea, fact_set_digest bytea,
  target_contract_name text, target_contract_version text, origin_idempotency_key uuid, origin_request_digest bytea
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_event_publication_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  publication_request_id uuid, canonical_event_id uuid, lineage_id uuid, publication_key bytea,
  canonical_event_type text, canonical_event_digest bytea, data_classification text,
  origin_idempotency_key uuid, origin_request_digest bytea
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid, actor_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  lineage_id uuid, purpose_code text, permitted_redaction_profile_version text
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea,
  subscriber_code text, max_classification text, redaction_profile_version text, event_type_filter text
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea, subscription_id uuid
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1 AS (
  contract_name text, contract_version text, request_id uuid, idempotency_key uuid,
  tenant_id uuid, location_id uuid, scope_kind text, principal_ref uuid,
  correlation_id uuid, causation_id uuid, request_digest bytea, subscription_id uuid,
  after_source_sequence bigint, max_deliveries integer
);
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_fact_v1 AS (
  fact_ordinal integer, field_code text, value_kind text, text_value text, integer_value bigint, numeric_value numeric,
  boolean_value boolean, timestamp_value timestamptz, uuid_value uuid, digest_value bytea, field_classification text
);
-- Work order §5 ruling 6: the literal canonical delivery row composite.
CREATE TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1 AS (
  delivery_status text, reason_code text, delivery_id uuid, subscription_id uuid, source_sequence bigint,
  producer_checkpoint_digest bytea, canonical_event_id uuid, canonical_event_digest bytea, canonical_event_type text,
  tenant_id uuid, location_id uuid, scope_kind text, canonical_object_type text, canonical_object_id uuid,
  observed_at_utc timestamptz, received_at_utc timestamptz, data_classification text, redaction_profile_version text,
  facts freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_fact_v1[], correlation_id uuid, causation_id uuid,
  delivery_digest bytea
);
REVOKE ALL ON TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_fact_input_v1,
  freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_publication_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_event_publication_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_fact_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1 FROM PUBLIC;
GRANT USAGE ON TYPE freebyrd_event_ingress_normalization.fb_u5_canonical_fact_input_v1,
  freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_publication_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_event_publication_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_fact_v1,
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1 TO fb_event_ingress_normalization_definer;
GRANT CREATE ON SCHEMA freebyrd_event_ingress_normalization TO fb_event_ingress_normalization_definer;
RESET ROLE;

SET ROLE fb_event_ingress_normalization_definer;

-- Owner-internal: U5-owned canonical publication (XCOMP-B). D3: a matching armed one-shot fixture row models
-- durable publication followed by a lost acknowledgement.
CREATE FUNCTION freebyrd_event_ingress_normalization.publish_canonical_event_v1(
  p_request freebyrd_event_ingress_normalization.fb_u5_canonical_event_publication_request_v1
) RETURNS TABLE(publication_id uuid, source_sequence bigint, producer_checkpoint_digest bytea, classification text,
  publication_state text, delivery_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_existing record;
  v_checkpoint record;
  v_fault record;
  v_id uuid := gen_random_uuid();
  v_seq bigint;
  v_prev bytea;
  v_checkpoint_digest bytea;
  v_delivery bytea;
  v_location uuid;
  v_scope text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u5.canonical-publication'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_ref,
       p_request.correlation_id, p_request.publication_request_id, p_request.canonical_event_id, p_request.lineage_id,
       p_request.publication_key, p_request.canonical_event_type, p_request.canonical_event_digest,
       p_request.data_classification, p_request.origin_idempotency_key, p_request.origin_request_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_PUBLICATION_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  SELECT l.publication_id, l.source_sequence, l.producer_checkpoint_digest, l.delivery_digest, l.canonical_event_digest
    INTO v_existing FROM freebyrd_event_ingress_normalization.canonical_publication_log l
    WHERE l.tenant_id = p_request.tenant_id AND l.publication_key = p_request.publication_key;
  IF FOUND THEN
    IF v_existing.canonical_event_digest = p_request.canonical_event_digest THEN
      RETURN QUERY SELECT v_existing.publication_id, v_existing.source_sequence, v_existing.producer_checkpoint_digest,
        'DUPLICATE_SUCCESS'::text, 'PUBLISHED'::text, v_existing.delivery_digest;
    ELSE
      RETURN QUERY SELECT NULL::uuid, NULL::bigint, NULL::bytea, 'RESTRICTED'::text, 'IDEMPOTENCY_CONFLICT'::text, NULL::bytea;
    END IF;
    RETURN;
  END IF;
  SELECT e.location_id, e.scope_kind INTO v_location, v_scope FROM freebyrd_event_ingress_normalization.canonical_event_envelope e
    WHERE e.canonical_event_id = p_request.canonical_event_id AND e.canonical_event_digest = p_request.canonical_event_digest;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, NULL::bigint, NULL::bytea, 'RESTRICTED'::text, 'CANONICAL_EVENT_UNAVAILABLE'::text, NULL::bytea;
    RETURN;
  END IF;
  INSERT INTO freebyrd_event_ingress_normalization.canonical_producer_checkpoint(tenant_id, last_source_sequence,
    checkpoint_digest, checkpoint_version)
  VALUES (p_request.tenant_id, 0, sha256(convert_to('freebyrd.u5.producer-checkpoint/1|genesis|' || p_request.tenant_id::text, 'UTF8')), 1)
  ON CONFLICT (tenant_id) DO NOTHING;
  SELECT c.last_source_sequence, c.checkpoint_digest, c.checkpoint_version INTO v_checkpoint
    FROM freebyrd_event_ingress_normalization.canonical_producer_checkpoint c WHERE c.tenant_id = p_request.tenant_id FOR UPDATE;
  v_seq := v_checkpoint.last_source_sequence + 1;
  v_prev := v_checkpoint.checkpoint_digest;
  v_checkpoint_digest := sha256(convert_to('freebyrd.u5.producer-checkpoint/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, v_seq::text, encode(v_prev,'hex'),
      encode(p_request.canonical_event_digest,'hex')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  v_delivery := sha256(convert_to('freebyrd.u5.canonical-delivery/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_id::text, p_request.tenant_id::text, v_seq::text, p_request.canonical_event_id::text,
      encode(p_request.canonical_event_digest,'hex'), encode(v_checkpoint_digest,'hex')]::text[])
    WITH ORDINALITY AS u(p,o)), 'UTF8'));
  INSERT INTO freebyrd_event_ingress_normalization.canonical_publication_log(publication_id, publication_request_id,
    canonical_event_id, tenant_id, location_id, scope_kind, publication_key, source_sequence, producer_checkpoint_digest,
    canonical_event_type, canonical_event_digest, data_classification, delivery_digest, publication_state)
  VALUES (v_id, p_request.publication_request_id, p_request.canonical_event_id, p_request.tenant_id, v_location, v_scope,
    p_request.publication_key, v_seq, v_checkpoint_digest, p_request.canonical_event_type,
    p_request.canonical_event_digest, p_request.data_classification, v_delivery, 'PUBLISHED');
  UPDATE freebyrd_event_ingress_normalization.canonical_producer_checkpoint c
    SET last_source_sequence = v_seq, checkpoint_digest = v_checkpoint_digest,
        checkpoint_version = v_checkpoint.checkpoint_version + 1, updated_at_utc = clock_timestamp()
    WHERE c.tenant_id = p_request.tenant_id AND c.checkpoint_version = v_checkpoint.checkpoint_version;
  -- D3 seam: consume a matching armed one-shot fixture AFTER the durable publication; never raise (no rollback).
  SELECT f.publication_fault_fixture_id INTO v_fault FROM freebyrd_event_ingress_normalization.publication_fault_fixture f
    WHERE f.lineage_id = p_request.lineage_id AND f.origin_idempotency_key = p_request.origin_idempotency_key
      AND f.origin_request_digest = p_request.origin_request_digest AND f.consumption_count = 0
    FOR UPDATE;
  IF FOUND THEN
    UPDATE freebyrd_event_ingress_normalization.publication_fault_fixture f
      SET consumption_count = 1, consumed_at_utc = clock_timestamp(), consumed_by_publication_id = v_id
      WHERE f.publication_fault_fixture_id = v_fault.publication_fault_fixture_id AND f.consumption_count = 0;
    RETURN QUERY SELECT NULL::uuid, NULL::bigint, NULL::bytea, 'UNKNOWN_TARGET_OUTCOME'::text,
      'PUBLICATION_ACK_UNCONFIRMED'::text, NULL::bytea;
    RETURN;
  END IF;
  RETURN QUERY SELECT v_id, v_seq, v_checkpoint_digest, 'SUCCESS'::text, 'PUBLISHED'::text, v_delivery;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.publish_canonical_event_v1(
  freebyrd_event_ingress_normalization.fb_u5_canonical_event_publication_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.publish_canonical_event_v1(freebyrd_event_ingress_normalization.fb_u5_canonical_event_publication_request_v1)
  IS 'U5 owner-internal canonical publication: one log row per tenant publication key with contiguous source sequence and checkpoint; no runtime grant.';

-- Owner-internal publication request progression with same-key reconciliation (never a second event).
CREATE FUNCTION freebyrd_event_ingress_normalization.request_canonical_event_publication_v1(
  p_request freebyrd_event_ingress_normalization.fb_u5_publication_request_v1
) RETURNS TABLE(publication_request_id uuid, publication_state text, publication_attempt_id uuid, ledger_ref uuid,
  classification text, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_req record;
  v_log record;
  v_pub record;
  v_attempt uuid := gen_random_uuid();
  v_attempt_no integer;
  v_digest bytea;
  v_state text;
  v_outcome text;
  v_target uuid;
  v_failure text;
  v_reason text;
  v_class text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u5.publication-request'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_ref,
       p_request.correlation_id, p_request.publication_request_id, p_request.canonical_event_id, p_request.lineage_id,
       p_request.expected_state_version, p_request.publication_key, p_request.canonical_event_digest,
       p_request.fact_set_digest, p_request.source_envelope_digest, p_request.target_contract_name,
       p_request.target_contract_version, p_request.origin_idempotency_key, p_request.origin_request_digest) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_PUBLICATION_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  SELECT r.publication_request_id, r.current_state, r.state_version, r.ledger_ref, r.publication_key, r.canonical_event_id,
         r.canonical_event_digest, r.lineage_id, r.origin_idempotency_key, r.origin_request_digest
    INTO v_req FROM freebyrd_event_ingress_normalization.canonical_event_publication_request r
    WHERE r.publication_request_id = p_request.publication_request_id FOR UPDATE;
  IF NOT FOUND OR v_req.publication_key <> p_request.publication_key OR v_req.canonical_event_digest <> p_request.canonical_event_digest
     OR v_req.canonical_event_id <> p_request.canonical_event_id THEN
    RETURN QUERY SELECT p_request.publication_request_id, NULL::text, NULL::uuid, NULL::uuid, 'RESTRICTED'::text,
      'IDEMPOTENCY_CONFLICT'::text;
    RETURN;
  END IF;
  IF v_req.current_state = 'PUBLICATION_REQUESTED' THEN
    RETURN QUERY SELECT v_req.publication_request_id, 'PUBLICATION_REQUESTED'::text, NULL::uuid, v_req.ledger_ref,
      'DUPLICATE_SUCCESS'::text, 'PUBLICATION_ALREADY_REQUESTED'::text;
    RETURN;
  END IF;
  IF v_req.current_state = 'RESTRICTED' OR v_req.state_version <> p_request.expected_state_version THEN
    RETURN QUERY SELECT v_req.publication_request_id, v_req.current_state::text, NULL::uuid, NULL::uuid,
      'RESTRICTED'::text, 'PUBLICATION_STATE_FENCE'::text;
    RETURN;
  END IF;
  SELECT coalesce(max(a.attempt_no), 0) + 1 INTO v_attempt_no
    FROM freebyrd_event_ingress_normalization.canonical_event_publication_attempt a
    WHERE a.publication_request_id = v_req.publication_request_id;
  v_digest := sha256(convert_to('freebyrd.u5.publication-attempt/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_req.publication_request_id::text, encode(v_req.publication_key,'hex'),
      encode(v_req.canonical_event_digest,'hex'), encode(p_request.fact_set_digest,'hex'),
      encode(p_request.source_envelope_digest,'hex'), p_request.target_contract_name, p_request.target_contract_version,
      v_attempt_no::text]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_req.current_state = 'PUBLICATION_UNCONFIRMED' THEN
    -- Same-key reconciliation against the U5-owned publication record (no blind replay).
    SELECT l.publication_id INTO v_log FROM freebyrd_event_ingress_normalization.canonical_publication_log l
      WHERE l.tenant_id = p_request.tenant_id AND l.publication_key = v_req.publication_key
        AND l.canonical_event_digest = v_req.canonical_event_digest;
    IF FOUND THEN
      v_outcome := 'DUPLICATE_SUCCESS'; v_target := v_log.publication_id; v_failure := NULL;
    END IF;
  END IF;
  IF v_outcome IS NULL THEN
    SELECT * INTO v_pub FROM freebyrd_event_ingress_normalization.publish_canonical_event_v1(
      ROW('freebyrd.u5.canonical-publication', '1', gen_random_uuid(), p_request.idempotency_key, p_request.tenant_id,
        p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
        p_request.causation_id, v_digest, v_req.publication_request_id, v_req.canonical_event_id, v_req.lineage_id,
        v_req.publication_key, (SELECT e.canonical_event_type FROM freebyrd_event_ingress_normalization.canonical_event_envelope e
          WHERE e.canonical_event_id = v_req.canonical_event_id),
        v_req.canonical_event_digest, (SELECT e.data_classification FROM freebyrd_event_ingress_normalization.canonical_event_envelope e
          WHERE e.canonical_event_id = v_req.canonical_event_id),
        v_req.origin_idempotency_key, v_req.origin_request_digest
      )::freebyrd_event_ingress_normalization.fb_u5_canonical_event_publication_request_v1);
    IF v_pub.classification IN ('SUCCESS','DUPLICATE_SUCCESS') THEN
      v_outcome := v_pub.classification; v_target := v_pub.publication_id; v_failure := NULL;
    ELSIF v_pub.classification = 'UNKNOWN_TARGET_OUTCOME' THEN
      v_outcome := 'UNKNOWN'; v_target := NULL; v_failure := v_pub.publication_state;
    ELSE
      v_outcome := 'NONRETRYABLE_FAILURE'; v_target := NULL; v_failure := v_pub.publication_state;
    END IF;
  END IF;
  INSERT INTO freebyrd_event_ingress_normalization.canonical_event_publication_attempt(publication_attempt_id,
    publication_request_id, tenant_id, attempt_no, target_contract_name, target_contract_version, request_digest, outcome,
    target_ref, failure_code, correlation_id)
  VALUES (v_attempt, v_req.publication_request_id, p_request.tenant_id, v_attempt_no, p_request.target_contract_name,
    p_request.target_contract_version, v_digest, v_outcome, v_target, v_failure, p_request.correlation_id);
  IF v_outcome IN ('SUCCESS','DUPLICATE_SUCCESS') THEN
    v_state := 'PUBLICATION_REQUESTED'; v_class := 'SUCCESS';
    v_reason := CASE WHEN v_req.current_state = 'PUBLICATION_UNCONFIRMED' THEN 'PUBLICATION_RECONCILED' ELSE 'PUBLICATION_REQUESTED' END;
  ELSIF v_outcome = 'UNKNOWN' THEN
    v_state := 'PUBLICATION_UNCONFIRMED'; v_class := 'UNKNOWN_TARGET_OUTCOME'; v_reason := v_failure;
  ELSE
    v_state := 'RESTRICTED'; v_class := 'RESTRICTED'; v_reason := v_failure;
  END IF;
  UPDATE freebyrd_event_ingress_normalization.canonical_event_publication_request r
    SET current_state = v_state, ledger_ref = CASE WHEN v_state = 'PUBLICATION_REQUESTED' THEN v_target ELSE NULL END,
        reason_code = v_reason, state_version = v_req.state_version + 1, last_attempt_at_utc = clock_timestamp(),
        requested_at_utc = CASE WHEN v_state = 'PUBLICATION_REQUESTED' THEN clock_timestamp() ELSE NULL END
    WHERE r.publication_request_id = v_req.publication_request_id AND r.state_version = v_req.state_version;
  RETURN QUERY SELECT v_req.publication_request_id, v_state, v_attempt, v_target, v_class, v_reason;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.request_canonical_event_publication_v1(
  freebyrd_event_ingress_normalization.fb_u5_publication_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.request_canonical_event_publication_v1(freebyrd_event_ingress_normalization.fb_u5_publication_request_v1)
  IS 'U5 owner-internal publication request progression; post-call uncertainty is durable PUBLICATION_UNCONFIRMED reconciled by the same key; no runtime grant.';

-- Ingress runtime: scope/binding/dedup/quarantine/canonicalization through the U6 M402 binding read.
CREATE FUNCTION freebyrd_event_ingress_normalization.resolve_and_normalize_ingress_v1(
  p_request freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1
) RETURNS TABLE(request_id uuid, lineage_id uuid, lineage_state text, canonical_event_id uuid, publication_request_id uuid,
  publication_state text, surviving_lineage_id uuid, binding_result_digest bytea, decision_digest bytea,
  classification text, reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_lineage record;
  v_prior record;
  v_binding record;
  v_mapping record;
  v_dedup record;
  v_pubreq record;
  v_pub record;
  v_fact freebyrd_event_ingress_normalization.fb_u5_canonical_fact_input_v1;
  v_fact_digests bytea[] := ARRAY[]::bytea[];
  v_fact_digest bytea;
  v_value text;
  v_payload bytea;
  v_event_digest bytea;
  v_decision bytea;
  v_reason text;
  v_attempt integer;
  v_resolution uuid := gen_random_uuid();
  v_snapshot uuid := gen_random_uuid();
  v_event uuid := gen_random_uuid();
  v_pubreq_id uuid := gen_random_uuid();
  v_pubkey bytea;
  v_i integer;
  v_codes text[];
  v_kinds text[];
  v_classes text[];
  v_state text;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u5.ingress-normalization'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.provenance_digest,
       p_request.classification, p_request.lineage_id, p_request.expected_lineage_state_version,
       p_request.provider_connection_id, p_request.expected_connection_digest, p_request.expected_connection_version,
       p_request.source_entity_type, p_request.source_key_hash, p_request.canonical_object_type,
       p_request.canonical_object_id, p_request.canonical_object_digest, p_request.adapter_mapping_revision_id,
       p_request.adapter_mapping_revision_digest, p_request.ingress_mapping_revision_id, p_request.ingress_mapping_digest,
       p_request.parsed_source_reference_hash, p_request.parsed_source_schema, p_request.canonical_event_type,
       p_request.canonical_payload_digest, p_request.canonical_event_digest, p_request.facts) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_NORMALIZATION_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR octet_length(p_request.provenance_digest) <> 32
     OR octet_length(p_request.expected_connection_digest) <> 32 OR octet_length(p_request.source_key_hash) <> 32
     OR octet_length(p_request.canonical_object_digest) <> 32 OR octet_length(p_request.adapter_mapping_revision_digest) <> 32
     OR octet_length(p_request.ingress_mapping_digest) <> 32 OR octet_length(p_request.parsed_source_reference_hash) <> 32
     OR octet_length(p_request.canonical_payload_digest) <> 32 OR octet_length(p_request.canonical_event_digest) <> 32
     OR p_request.classification NOT IN ('TBD','PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')
     OR cardinality(p_request.facts) NOT BETWEEN 1 AND 64 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_NORMALIZATION_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u5.ingress-normalization/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, encode(p_request.provenance_digest,'hex'),
      p_request.classification, to_char(p_request.occurred_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.received_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.lineage_id::text, p_request.expected_lineage_state_version::text, p_request.provider_connection_id::text,
      encode(p_request.expected_connection_digest,'hex'), p_request.expected_connection_version::text,
      p_request.source_entity_type, encode(p_request.source_key_hash,'hex'), p_request.canonical_object_type,
      p_request.canonical_object_id::text, encode(p_request.canonical_object_digest,'hex'),
      p_request.adapter_mapping_revision_id::text, encode(p_request.adapter_mapping_revision_digest,'hex'),
      p_request.ingress_mapping_revision_id::text, encode(p_request.ingress_mapping_digest,'hex'),
      encode(p_request.parsed_source_reference_hash,'hex'), p_request.parsed_source_schema,
      to_char(p_request.parsed_observed_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      to_char(p_request.parsed_provider_created_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      p_request.canonical_event_type, encode(p_request.canonical_payload_digest,'hex'),
      encode(p_request.canonical_event_digest,'hex')]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT l.lineage_id, l.current_state, l.state_version, l.raw_evidence_reference_id, l.source_system_code,
         l.content_sha256, l.data_classification, l.redaction_profile_version
    INTO v_lineage FROM freebyrd_event_ingress_normalization.ingress_lineage l
    WHERE l.lineage_id = p_request.lineage_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_LINEAGE_UNKNOWN';
  END IF;

  -- Idempotency (same key + same digest returns the original result; a changed digest is a conflict).
  SELECT r.resolution_id, r.request_digest, r.result_state, r.reason_code, r.decision_digest, r.binding_result_digest,
         r.lineage_id
    INTO v_prior FROM freebyrd_event_ingress_normalization.ingress_scope_resolution r
    WHERE r.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_prior.request_digest <> v_digest OR v_prior.lineage_id <> p_request.lineage_id THEN
      RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, v_lineage.current_state::text, NULL::uuid, NULL::uuid,
        NULL::text, NULL::uuid, NULL::bytea, NULL::bytea, 'REJECTED'::text, 'IDEMPOTENCY_CONFLICT'::text;
      RETURN;
    END IF;
    SELECT r.publication_request_id, r.canonical_event_id, r.publication_key, r.canonical_event_digest, r.current_state,
           r.state_version, r.origin_idempotency_key, r.origin_request_digest
      INTO v_pubreq FROM freebyrd_event_ingress_normalization.canonical_event_publication_request r
      WHERE r.lineage_id = p_request.lineage_id;
    IF v_lineage.current_state = 'PUBLICATION_UNCONFIRMED' AND v_pubreq.publication_request_id IS NOT NULL THEN
      SELECT * INTO v_pub FROM freebyrd_event_ingress_normalization.request_canonical_event_publication_v1(
        ROW('freebyrd.u5.publication-request', '1', gen_random_uuid(), p_request.idempotency_key, p_request.tenant_id,
          p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
          p_request.request_id, v_digest, v_pubreq.publication_request_id, v_pubreq.canonical_event_id,
          p_request.lineage_id, v_pubreq.state_version, v_pubreq.publication_key, v_digest,
          v_pubreq.canonical_event_digest, p_request.canonical_payload_digest, 'freebyrd.u5.canonical-publication', '1',
          v_pubreq.origin_idempotency_key, v_pubreq.origin_request_digest
        )::freebyrd_event_ingress_normalization.fb_u5_publication_request_v1);
      IF v_pub.publication_state = 'PUBLICATION_REQUESTED' THEN
        UPDATE freebyrd_event_ingress_normalization.ingress_lineage l
          SET current_state = 'PUBLICATION_REQUESTED', state_version = v_lineage.state_version + 1, state_entered_at_utc = clock_timestamp()
          WHERE l.lineage_id = p_request.lineage_id AND l.state_version = v_lineage.state_version;
        PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
          p_request.principal_ref, 'U5_INGRESS_RUNTIME', 'U5_INGRESS_LINEAGE', p_request.lineage_id,
          'U5_PUBLICATION_RECONCILED', 'SUCCESS', p_request.correlation_id, p_request.causation_id,
          'u5-reconcile:' || p_request.lineage_id::text || ':' || v_pub.publication_attempt_id::text,
          encode(v_prior.binding_result_digest,'hex'));
      END IF;
      RETURN QUERY SELECT p_request.request_id, p_request.lineage_id,
        CASE WHEN v_pub.publication_state = 'PUBLICATION_REQUESTED' THEN 'PUBLICATION_REQUESTED' ELSE v_lineage.current_state END::text,
        v_pubreq.canonical_event_id, v_pubreq.publication_request_id, v_pub.publication_state, NULL::uuid,
        v_prior.binding_result_digest, v_prior.decision_digest, v_pub.classification, v_pub.reason_code;
      RETURN;
    END IF;
    RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, v_lineage.current_state::text,
      v_pubreq.canonical_event_id, v_pubreq.publication_request_id, v_pubreq.current_state::text, NULL::uuid,
      v_prior.binding_result_digest, v_prior.decision_digest, 'DUPLICATE_SUCCESS'::text, v_prior.reason_code::text;
    RETURN;
  END IF;
  IF v_lineage.state_version <> p_request.expected_lineage_state_version THEN
    RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, v_lineage.current_state::text, NULL::uuid, NULL::uuid,
      NULL::text, NULL::uuid, NULL::bytea, NULL::bytea, 'RESTRICTED'::text, 'LINEAGE_STATE_VERSION_FENCE'::text;
    RETURN;
  END IF;
  IF v_lineage.current_state <> 'RAW_RECORDED' THEN
    RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, v_lineage.current_state::text, NULL::uuid, NULL::uuid,
      NULL::text, NULL::uuid, NULL::bytea, NULL::bytea, 'RESTRICTED'::text, 'LINEAGE_STATE_NOT_RESOLVABLE'::text;
    RETURN;
  END IF;
  SELECT coalesce(max(r.attempt_no), 0) + 1 INTO v_attempt FROM freebyrd_event_ingress_normalization.ingress_scope_resolution r
    WHERE r.lineage_id = p_request.lineage_id;

  -- U5-S03: the only positive scoped path is the U6 M402 binding read (fresh N2 inside it).
  SELECT * INTO v_binding FROM freebyrd_provider_adapters.read_provider_entity_crosswalk_binding_v1(
    ROW('freebyrd.u6.provider-entity-crosswalk-binding-read', '1', gen_random_uuid(), p_request.idempotency_key,
      p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id,
      p_request.request_id, p_request.provider_connection_id, p_request.expected_connection_digest,
      p_request.expected_connection_version, p_request.source_entity_type, p_request.source_key_hash,
      p_request.canonical_object_type, p_request.canonical_object_id, p_request.canonical_object_digest,
      p_request.adapter_mapping_revision_id, p_request.adapter_mapping_revision_digest
    )::freebyrd_provider_adapters.fb_u6_provider_entity_crosswalk_binding_read_request_v1);

  v_reason := NULL;
  IF v_binding.binding_status IS DISTINCT FROM 'ACTIVE' THEN
    v_reason := 'U6_BINDING_' || coalesce(v_binding.binding_status, 'UNKNOWN');
  ELSIF p_request.classification = 'TBD' THEN
    v_reason := 'CLASSIFICATION_TBD';
  ELSIF p_request.classification <> v_lineage.data_classification AND v_lineage.data_classification <> 'TBD' THEN
    v_reason := 'CLASSIFICATION_MISMATCH';
  END IF;
  IF v_reason IS NULL THEN
    SELECT m.ingress_mapping_revision_id, m.canonical_contract_name, m.canonical_contract_version, m.canonical_event_type,
           m.fact_field_codes, m.fact_value_kinds, m.fact_classifications
      INTO v_mapping FROM freebyrd_event_ingress_normalization.ingress_mapping_revision m
      WHERE m.ingress_mapping_revision_id = p_request.ingress_mapping_revision_id
        AND m.mapping_digest = p_request.ingress_mapping_digest AND m.mapping_status = 'LOCAL_SYNTHETIC_ONLY'
        AND m.tenant_id = p_request.tenant_id AND m.location_id IS NOT DISTINCT FROM p_request.location_id
        AND m.source_system_code = v_lineage.source_system_code AND m.source_schema = p_request.parsed_source_schema
        AND m.effective_from_utc <= clock_timestamp() AND (m.effective_until_utc IS NULL OR m.effective_until_utc > clock_timestamp())
        AND NOT EXISTS (SELECT 1 FROM freebyrd_event_ingress_normalization.ingress_mapping_revision s
          WHERE s.supersedes_mapping_revision_id = m.ingress_mapping_revision_id AND s.mapping_status = 'REVOKED');
    IF NOT FOUND THEN
      v_reason := 'MAPPING_UNAVAILABLE_OR_REVOKED';
    ELSIF v_mapping.canonical_event_type <> p_request.canonical_event_type THEN
      v_reason := 'MAPPING_EVENT_TYPE_MISMATCH';
    END IF;
  END IF;
  IF v_reason IS NULL THEN
    v_codes := v_mapping.fact_field_codes; v_kinds := v_mapping.fact_value_kinds; v_classes := v_mapping.fact_classifications;
    IF cardinality(p_request.facts) <> cardinality(v_codes) THEN
      v_reason := 'FACT_SET_MISMATCH';
    ELSE
      v_i := 0;
      FOREACH v_fact IN ARRAY p_request.facts LOOP
        v_i := v_i + 1;
        IF v_fact.fact_ordinal IS DISTINCT FROM v_i OR v_fact.field_code IS DISTINCT FROM v_codes[v_i]
           OR v_fact.value_kind IS DISTINCT FROM v_kinds[v_i] OR v_fact.field_classification IS DISTINCT FROM v_classes[v_i]
           OR num_nonnulls(v_fact.text_value, v_fact.integer_value, v_fact.numeric_value, v_fact.boolean_value,
                v_fact.timestamp_value, v_fact.uuid_value, v_fact.digest_value) <> 1
           OR (v_fact.value_kind = 'TEXT' AND (v_fact.text_value IS NULL OR length(v_fact.text_value) > 512))
           OR (v_fact.value_kind = 'INTEGER' AND v_fact.integer_value IS NULL)
           OR (v_fact.value_kind = 'NUMERIC' AND (v_fact.numeric_value IS NULL OR abs(v_fact.numeric_value) >= 100000000000000))
           OR (v_fact.value_kind = 'BOOLEAN' AND v_fact.boolean_value IS NULL)
           OR (v_fact.value_kind = 'TIMESTAMP' AND v_fact.timestamp_value IS NULL)
           OR (v_fact.value_kind = 'UUID' AND v_fact.uuid_value IS NULL)
           OR (v_fact.value_kind = 'DIGEST' AND (v_fact.digest_value IS NULL OR octet_length(v_fact.digest_value) <> 32)) THEN
          v_reason := 'FACT_SET_MISMATCH';
          EXIT;
        END IF;
        v_value := CASE v_fact.value_kind
          WHEN 'TEXT' THEN v_fact.text_value
          WHEN 'INTEGER' THEN v_fact.integer_value::text
          WHEN 'NUMERIC' THEN (v_fact.numeric_value::numeric(20,6))::text
          WHEN 'BOOLEAN' THEN CASE WHEN v_fact.boolean_value THEN 'true' ELSE 'false' END
          WHEN 'TIMESTAMP' THEN to_char(v_fact.timestamp_value AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
          WHEN 'UUID' THEN v_fact.uuid_value::text
          WHEN 'DIGEST' THEN encode(v_fact.digest_value,'hex') END;
        v_fact_digest := sha256(convert_to('freebyrd.u5.canonical-fact/1|' || (SELECT string_agg(
            CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
          FROM unnest(ARRAY[v_i::text, v_fact.field_code, v_fact.value_kind, v_value, v_fact.field_classification]::text[])
          WITH ORDINALITY AS u(p,o)), 'UTF8'));
        v_fact_digests := v_fact_digests || v_fact_digest;
      END LOOP;
    END IF;
  END IF;
  IF v_reason IS NULL THEN
    v_payload := sha256(convert_to('freebyrd.u5.canonical-payload/1|' || (SELECT string_agg(encode(d,'hex'), '' ORDER BY o)
      FROM unnest(v_fact_digests) WITH ORDINALITY AS u(d,o)), 'UTF8'));
    v_event_digest := sha256(convert_to('freebyrd.u5.canonical-event/1|' || (SELECT string_agg(
        CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
      FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
        v_mapping.canonical_contract_name, v_mapping.canonical_contract_version, p_request.canonical_event_type,
        p_request.canonical_object_type, p_request.canonical_object_id::text, p_request.lineage_id::text,
        v_lineage.source_system_code, encode(p_request.parsed_source_reference_hash,'hex'),
        encode(v_lineage.content_sha256,'hex'), p_request.classification, encode(v_payload,'hex')]::text[])
      WITH ORDINALITY AS u(p,o)), 'UTF8'));
    IF v_payload <> p_request.canonical_payload_digest OR v_event_digest <> p_request.canonical_event_digest THEN
      v_reason := 'CANONICAL_DIGEST_MISMATCH';
    END IF;
  END IF;

  IF v_reason IS NOT NULL THEN
    -- Restrictive: append the quarantine decision; no event, fact or publication request.
    v_decision := sha256(convert_to('freebyrd.u5.ingress-decision/1|' || encode(v_digest,'hex') || '|QUARANTINED|' || v_reason, 'UTF8'));
    INSERT INTO freebyrd_event_ingress_normalization.ingress_scope_resolution(resolution_id, lineage_id, attempt_no,
      binding_result_digest, result_state, reason_code, decision_digest, idempotency_key, request_digest, tenant_id,
      location_id, scope_kind, decider_principal_ref, correlation_id)
    VALUES (v_resolution, p_request.lineage_id, v_attempt, v_binding.binding_result_digest, 'QUARANTINED', v_reason,
      v_decision, p_request.idempotency_key, v_digest, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      p_request.principal_ref, p_request.correlation_id);
    INSERT INTO freebyrd_event_ingress_normalization.ingress_quarantine(quarantine_id, lineage_id, resolution_id,
      raw_evidence_reference_id, reason_code, detail_code, data_classification)
    VALUES (gen_random_uuid(), p_request.lineage_id, v_resolution, v_lineage.raw_evidence_reference_id, v_reason,
      coalesce(v_binding.reason_code, v_reason), v_lineage.data_classification);
    UPDATE freebyrd_event_ingress_normalization.ingress_lineage l
      SET current_state = 'QUARANTINED', state_version = v_lineage.state_version + 1, state_entered_at_utc = clock_timestamp(),
          terminal_reason_code = v_reason
      WHERE l.lineage_id = p_request.lineage_id AND l.state_version = v_lineage.state_version;
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U5_INGRESS_RUNTIME', 'U5_INGRESS_LINEAGE', p_request.lineage_id, 'U5_INGRESS_QUARANTINED',
      v_reason, p_request.correlation_id, p_request.causation_id, 'u5-resolve:' || v_resolution::text,
      encode(coalesce(v_binding.binding_result_digest, v_digest),'hex'));
    RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, 'QUARANTINED'::text, NULL::uuid, NULL::uuid, NULL::text,
      NULL::uuid, v_binding.binding_result_digest, v_decision, 'RESTRICTED'::text, v_reason;
    RETURN;
  END IF;

  -- Dedup by source reference and verified scope (survivor only; never a merge).
  PERFORM pg_advisory_xact_lock(hashtextextended('u5-dedup|' || v_lineage.source_system_code || '|'
    || encode(p_request.parsed_source_reference_hash,'hex') || '|' || p_request.tenant_id::text || '|'
    || coalesce(p_request.location_id::text,'-'), 0));
  SELECT d.dedup_key_id, d.surviving_lineage_id, d.binding_snapshot_id INTO v_dedup
    FROM freebyrd_event_ingress_normalization.ingress_dedup_key d
    WHERE d.source_system_code = v_lineage.source_system_code AND d.source_reference_hash = p_request.parsed_source_reference_hash
      AND d.tenant_id = p_request.tenant_id AND d.location_id IS NOT DISTINCT FROM p_request.location_id
      AND d.scope_kind = p_request.scope_kind;
  IF FOUND THEN
    v_decision := sha256(convert_to('freebyrd.u5.ingress-decision/1|' || encode(v_digest,'hex') || '|DUPLICATE|' || v_dedup.surviving_lineage_id::text, 'UTF8'));
    INSERT INTO freebyrd_event_ingress_normalization.ingress_scope_resolution(resolution_id, lineage_id, attempt_no,
      binding_snapshot_id, ingress_mapping_revision_id, parsed_source_reference_hash, parsed_source_schema,
      parsed_observed_at_utc, parsed_provider_created_at_utc, binding_result_digest, result_state, reason_code,
      decision_digest, idempotency_key, request_digest, tenant_id, location_id, scope_kind, decider_principal_ref, correlation_id)
    VALUES (v_resolution, p_request.lineage_id, v_attempt, v_dedup.binding_snapshot_id, p_request.ingress_mapping_revision_id,
      p_request.parsed_source_reference_hash, p_request.parsed_source_schema, p_request.parsed_observed_at_utc,
      p_request.parsed_provider_created_at_utc, v_binding.binding_result_digest, 'DUPLICATE', 'DEDUP_SURVIVOR_EXISTS',
      v_decision, p_request.idempotency_key, v_digest, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
      p_request.principal_ref, p_request.correlation_id);
    UPDATE freebyrd_event_ingress_normalization.ingress_lineage l
      SET current_state = 'DUPLICATE', state_version = v_lineage.state_version + 1, state_entered_at_utc = clock_timestamp(),
          terminal_reason_code = 'DEDUP_SURVIVOR_EXISTS'
      WHERE l.lineage_id = p_request.lineage_id AND l.state_version = v_lineage.state_version;
    PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
      p_request.principal_ref, 'U5_INGRESS_RUNTIME', 'U5_INGRESS_LINEAGE', p_request.lineage_id, 'U5_INGRESS_DUPLICATE',
      'DUPLICATE', p_request.correlation_id, p_request.causation_id, 'u5-resolve:' || v_resolution::text,
      encode(v_binding.binding_result_digest,'hex'));
    RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, 'DUPLICATE'::text, NULL::uuid, NULL::uuid, NULL::text,
      v_dedup.surviving_lineage_id, v_binding.binding_result_digest, v_decision, 'DUPLICATE_SUCCESS'::text,
      'DEDUP_SURVIVOR_EXISTS'::text;
    RETURN;
  END IF;

  v_decision := sha256(convert_to('freebyrd.u5.ingress-decision/1|' || encode(v_digest,'hex') || '|CANONICALIZED|' || encode(v_event_digest,'hex'), 'UTF8'));
  INSERT INTO freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot(binding_snapshot_id, lineage_id,
    binding_contract_name, binding_contract_version, binding_reference_id, binding_reference_digest, binding_result_digest,
    lifecycle_fact_digest, provider_connection_id, source_system_code, source_entity_type, source_scope_key_hash,
    source_object_key_hash, tenant_id, location_id, scope_kind, canonical_object_type, canonical_object_id,
    canonical_object_digest, verification_basis_ref, binding_observed_at_utc)
  VALUES (v_snapshot, p_request.lineage_id, 'freebyrd.u6.provider-entity-crosswalk-binding-read', '1',
    v_binding.provider_entity_crosswalk_id, v_binding.crosswalk_digest, v_binding.binding_result_digest,
    v_binding.lifecycle_fact_digest, p_request.provider_connection_id, v_lineage.source_system_code,
    p_request.source_entity_type, p_request.source_key_hash, p_request.parsed_source_reference_hash, v_binding.tenant_id,
    v_binding.location_id, v_binding.scope_kind, v_binding.canonical_object_type, v_binding.canonical_object_id,
    v_binding.canonical_object_digest, v_binding.request_id, v_binding.server_read_at_utc);
  INSERT INTO freebyrd_event_ingress_normalization.ingress_dedup_key(dedup_key_id, surviving_lineage_id, binding_snapshot_id,
    source_system_code, source_reference_hash, tenant_id, location_id, scope_kind)
  VALUES (gen_random_uuid(), p_request.lineage_id, v_snapshot, v_lineage.source_system_code,
    p_request.parsed_source_reference_hash, p_request.tenant_id, p_request.location_id, p_request.scope_kind);
  INSERT INTO freebyrd_event_ingress_normalization.ingress_scope_resolution(resolution_id, lineage_id, attempt_no,
    binding_snapshot_id, ingress_mapping_revision_id, parsed_source_reference_hash, parsed_source_schema,
    parsed_observed_at_utc, parsed_provider_created_at_utc, binding_result_digest, result_state, reason_code,
    decision_digest, idempotency_key, request_digest, tenant_id, location_id, scope_kind, decider_principal_ref, correlation_id)
  VALUES (v_resolution, p_request.lineage_id, v_attempt, v_snapshot, p_request.ingress_mapping_revision_id,
    p_request.parsed_source_reference_hash, p_request.parsed_source_schema, p_request.parsed_observed_at_utc,
    p_request.parsed_provider_created_at_utc, v_binding.binding_result_digest, 'CANONICALIZED', 'CANONICALIZED',
    v_decision, p_request.idempotency_key, v_digest, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
    p_request.principal_ref, p_request.correlation_id);
  INSERT INTO freebyrd_event_ingress_normalization.canonical_event_envelope(canonical_event_id, lineage_id, resolution_id,
    ingress_mapping_revision_id, raw_evidence_reference_id, tenant_id, location_id, scope_kind, canonical_contract_name,
    canonical_contract_version, canonical_event_type, canonical_object_type, canonical_object_id, correlation_id,
    causation_id, parsed_observed_at_utc, parsed_provider_created_at_utc, received_at_utc, source_system_code,
    source_reference_hash, raw_evidence_hash, data_classification, redaction_profile_version, canonical_payload_digest,
    canonical_event_digest, binding_result_digest)
  VALUES (v_event, p_request.lineage_id, v_resolution, p_request.ingress_mapping_revision_id,
    v_lineage.raw_evidence_reference_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
    v_mapping.canonical_contract_name, v_mapping.canonical_contract_version, p_request.canonical_event_type,
    p_request.canonical_object_type, p_request.canonical_object_id, p_request.correlation_id, p_request.causation_id,
    p_request.parsed_observed_at_utc, p_request.parsed_provider_created_at_utc, clock_timestamp(),
    v_lineage.source_system_code, p_request.parsed_source_reference_hash, v_lineage.content_sha256,
    p_request.classification, v_lineage.redaction_profile_version, v_payload, v_event_digest, v_binding.binding_result_digest);
  v_i := 0;
  FOREACH v_fact IN ARRAY p_request.facts LOOP
    v_i := v_i + 1;
    INSERT INTO freebyrd_event_ingress_normalization.canonical_event_fact(canonical_event_fact_id, canonical_event_id,
      tenant_id, fact_ordinal, fact_schema_name, fact_schema_version, field_code, value_kind, text_value, integer_value,
      numeric_value, boolean_value, timestamp_value, uuid_value, digest_value, field_classification,
      redaction_profile_version, fact_digest)
    VALUES (gen_random_uuid(), v_event, p_request.tenant_id, v_i, v_mapping.canonical_contract_name,
      v_mapping.canonical_contract_version, v_fact.field_code, v_fact.value_kind, v_fact.text_value, v_fact.integer_value,
      v_fact.numeric_value, v_fact.boolean_value, v_fact.timestamp_value, v_fact.uuid_value, v_fact.digest_value,
      v_fact.field_classification, v_lineage.redaction_profile_version, v_fact_digests[v_i]);
  END LOOP;
  v_pubkey := sha256(convert_to('freebyrd.u5.publication-key/1|' || p_request.tenant_id::text || '|' || encode(v_event_digest,'hex'), 'UTF8'));
  INSERT INTO freebyrd_event_ingress_normalization.canonical_event_publication_request(publication_request_id,
    canonical_event_id, lineage_id, tenant_id, location_id, scope_kind, publication_key, target_contract_name,
    target_contract_version, source_envelope_digest, canonical_event_digest, fact_set_digest, origin_idempotency_key,
    origin_request_digest, current_state, state_version)
  VALUES (v_pubreq_id, v_event, p_request.lineage_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind,
    v_pubkey, 'freebyrd.u5.canonical-publication', '1', v_digest, v_event_digest, v_payload, p_request.idempotency_key,
    v_digest, 'PENDING', 1);
  UPDATE freebyrd_event_ingress_normalization.ingress_lineage l
    SET current_state = 'CANONICALIZED', state_version = v_lineage.state_version + 1, state_entered_at_utc = clock_timestamp()
    WHERE l.lineage_id = p_request.lineage_id AND l.state_version = v_lineage.state_version;
  SELECT * INTO v_pub FROM freebyrd_event_ingress_normalization.request_canonical_event_publication_v1(
    ROW('freebyrd.u5.publication-request', '1', gen_random_uuid(), p_request.idempotency_key, p_request.tenant_id,
      p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.correlation_id, p_request.request_id,
      v_digest, v_pubreq_id, v_event, p_request.lineage_id, 1, v_pubkey, v_digest, v_event_digest, v_payload,
      'freebyrd.u5.canonical-publication', '1', p_request.idempotency_key, v_digest
    )::freebyrd_event_ingress_normalization.fb_u5_publication_request_v1);
  v_state := CASE v_pub.publication_state WHEN 'PUBLICATION_REQUESTED' THEN 'PUBLICATION_REQUESTED'
    WHEN 'PUBLICATION_UNCONFIRMED' THEN 'PUBLICATION_UNCONFIRMED' ELSE 'CANONICALIZED' END;
  IF v_state <> 'CANONICALIZED' THEN
    UPDATE freebyrd_event_ingress_normalization.ingress_lineage l
      SET current_state = v_state, state_version = v_lineage.state_version + 2, state_entered_at_utc = clock_timestamp()
      WHERE l.lineage_id = p_request.lineage_id AND l.state_version = v_lineage.state_version + 1;
  END IF;
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U5_INGRESS_RUNTIME', 'U5_INGRESS_LINEAGE', p_request.lineage_id, 'U5_INGRESS_CANONICALIZED',
    v_pub.classification, p_request.correlation_id, p_request.causation_id, 'u5-resolve:' || v_resolution::text,
    encode(v_binding.binding_result_digest,'hex'));
  RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, v_state, v_event, v_pubreq_id, v_pub.publication_state,
    NULL::uuid, v_binding.binding_result_digest, v_decision,
    CASE WHEN v_pub.classification = 'UNKNOWN_TARGET_OUTCOME' THEN 'UNKNOWN_TARGET_OUTCOME' ELSE 'SUCCESS' END::text,
    v_pub.reason_code;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.resolve_and_normalize_ingress_v1(
  freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.resolve_and_normalize_ingress_v1(freebyrd_event_ingress_normalization.fb_u5_ingress_normalization_request_v1)
  IS 'U5 ingress runtime port: positive scoped path only through the U6 M402 binding read; one dedup key/event/fact set/publication request; restrictive inputs quarantine with zero event.';

-- Query runtime: redacted disposition read with exactly one evidence-access audit row (permitted or denied).
CREATE FUNCTION freebyrd_event_ingress_normalization.read_ingress_disposition_v1(
  p_request freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1
) RETURNS TABLE(request_id uuid, lineage_id uuid, lineage_state text, terminal_reason_code text, canonical_event_id uuid,
  canonical_event_digest bytea, publication_request_id uuid, publication_state text, evidence_access_audit_id uuid,
  access_result text, classification text, reason_code text, read_at_utc timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_lineage record;
  v_snapshot record;
  v_event record;
  v_pubreq record;
  v_audit record;
  v_access freebyrd_evidence_audit.fb_u5_evidence_access_request_v1;
  v_result text := 'RECORDED';
  v_reason text := 'DISPOSITION_DISCLOSED_REDACTED';
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.u5.ingress-disposition-read'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.lineage_id,
       p_request.purpose_code, p_request.permitted_redaction_profile_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_READ_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32 OR p_request.purpose_code !~ '^[A-Z][A-Z0-9_]{2,63}$' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_READ_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.u5.ingress-disposition-read/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.actor_ref::text, p_request.lineage_id::text, p_request.purpose_code,
      p_request.permitted_redaction_profile_version]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT l.lineage_id, l.current_state, l.terminal_reason_code, l.raw_evidence_reference_id, l.redaction_profile_version
    INTO v_lineage FROM freebyrd_event_ingress_normalization.ingress_lineage l WHERE l.lineage_id = p_request.lineage_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_LINEAGE_UNKNOWN';
  END IF;
  SELECT s.tenant_id, s.location_id, s.scope_kind INTO v_snapshot
    FROM freebyrd_event_ingress_normalization.ingress_scope_binding_snapshot s WHERE s.lineage_id = p_request.lineage_id;
  IF NOT FOUND OR v_snapshot.tenant_id <> p_request.tenant_id OR v_snapshot.location_id IS DISTINCT FROM p_request.location_id
     OR v_snapshot.scope_kind <> p_request.scope_kind THEN
    v_result := 'DENIED'; v_reason := 'SCOPE_NOT_VERIFIED';
  ELSIF p_request.purpose_code <> 'U5_SYNTHETIC_DISPOSITION_REVIEW' THEN
    v_result := 'DENIED'; v_reason := 'PURPOSE_NOT_PERMITTED';
  ELSIF p_request.permitted_redaction_profile_version <> v_lineage.redaction_profile_version THEN
    v_result := 'DENIED'; v_reason := 'REDACTION_PROFILE_MISMATCH';
  END IF;
  v_access := ROW('freebyrd.u5.evidence-access', '1', p_request.request_id, p_request.idempotency_key, p_request.tenant_id,
    p_request.location_id, p_request.scope_kind, p_request.principal_ref, p_request.actor_ref, p_request.correlation_id,
    p_request.causation_id, NULL::bytea, v_lineage.raw_evidence_reference_id, p_request.purpose_code,
    p_request.permitted_redaction_profile_version, 'REDACTED_REFERENCE_ONLY', v_result, v_reason
  )::freebyrd_evidence_audit.fb_u5_evidence_access_request_v1;
  v_access.request_digest := sha256(convert_to('freebyrd.u5.evidence-access/1|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[v_access.tenant_id::text, v_access.location_id::text, v_access.scope_kind,
      v_access.principal_ref::text, v_access.actor_ref::text, v_access.evidence_reference_id::text,
      v_access.purpose_code, v_access.requested_redaction_profile_version, v_access.requested_disclosure,
      v_access.access_result, v_access.reason_code]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  SELECT * INTO v_audit FROM freebyrd_evidence_audit.record_evidence_access_v1(v_access);
  IF v_audit.access_result <> 'RECORDED' THEN
    RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, NULL::text, NULL::text, NULL::uuid, NULL::bytea,
      NULL::uuid, NULL::text, v_audit.evidence_access_audit_id, v_audit.access_result, 'RESTRICTED'::text,
      v_audit.reason_code, v_now;
    RETURN;
  END IF;
  SELECT e.canonical_event_id, e.canonical_event_digest INTO v_event
    FROM freebyrd_event_ingress_normalization.canonical_event_envelope e WHERE e.lineage_id = p_request.lineage_id;
  SELECT r.publication_request_id, r.current_state INTO v_pubreq
    FROM freebyrd_event_ingress_normalization.canonical_event_publication_request r WHERE r.lineage_id = p_request.lineage_id;
  RETURN QUERY SELECT p_request.request_id, p_request.lineage_id, v_lineage.current_state::text,
    v_lineage.terminal_reason_code::text, v_event.canonical_event_id, v_event.canonical_event_digest,
    v_pubreq.publication_request_id, v_pubreq.current_state::text, v_audit.evidence_access_audit_id,
    v_audit.access_result, 'SUCCESS'::text, v_audit.reason_code, v_now;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.read_ingress_disposition_v1(
  freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.read_ingress_disposition_v1(freebyrd_event_ingress_normalization.fb_u5_ingress_read_request_v1)
  IS 'U5 query runtime port: redacted disposition references/reasons only; every permitted or denied read appends exactly one evidence-access audit row; never raw content, locator or external key.';

-- Owner-only delivery interfaces in this tranche (hard M304 negative); U7/U9 grants arrive with their own ACL migrations.
CREATE FUNCTION freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1(
  p_request freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1
) RETURNS TABLE(subscription_id uuid, classification text, cursor_state text, subscription_digest bytea)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_digest bytea;
  v_existing record;
  v_id uuid := gen_random_uuid();
  v_sub_digest bytea;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.canonical-delivery'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.idempotency_key, p_request.tenant_id, p_request.scope_kind,
       p_request.principal_ref, p_request.correlation_id, p_request.request_digest, p_request.subscriber_code,
       p_request.max_classification, p_request.redaction_profile_version) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_DELIVERY_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF octet_length(p_request.request_digest) <> 32
     OR p_request.subscriber_code NOT IN ('U7_AGENT_GATEWAY','U9_READ_MODEL_EXPORT','LOCAL_SYNTHETIC_TEST')
     OR p_request.max_classification NOT IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED') THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_DELIVERY_REQUEST_INVALID';
  END IF;
  v_digest := sha256(convert_to('freebyrd.canonical-delivery/1|subscribe|' || (SELECT string_agg(
      CASE WHEN p IS NULL THEN '-1:' ELSE octet_length(p)::text || ':' || p END, '' ORDER BY o)
    FROM unnest(ARRAY[p_request.tenant_id::text, p_request.location_id::text, p_request.scope_kind,
      p_request.principal_ref::text, p_request.subscriber_code, p_request.max_classification,
      p_request.redaction_profile_version, p_request.event_type_filter]::text[]) WITH ORDINALITY AS u(p,o)), 'UTF8'));
  IF v_digest <> p_request.request_digest THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_REQUEST_DIGEST_MISMATCH';
  END IF;
  SELECT s.subscription_id, s.request_digest, s.cursor_state, s.subscription_digest INTO v_existing
    FROM freebyrd_event_ingress_normalization.canonical_delivery_subscription s
    WHERE s.tenant_id = p_request.tenant_id AND s.idempotency_key = p_request.idempotency_key;
  IF FOUND THEN
    IF v_existing.request_digest = v_digest THEN
      RETURN QUERY SELECT v_existing.subscription_id, 'DUPLICATE_SUCCESS'::text, v_existing.cursor_state::text,
        v_existing.subscription_digest;
    ELSE
      RETURN QUERY SELECT NULL::uuid, 'REJECTED'::text, NULL::text, NULL::bytea;
    END IF;
    RETURN;
  END IF;
  v_sub_digest := sha256(convert_to('freebyrd.canonical-delivery/1|subscription|' || v_id::text || '|' || encode(v_digest,'hex'), 'UTF8'));
  INSERT INTO freebyrd_event_ingress_normalization.canonical_delivery_subscription(subscription_id, tenant_id, location_id,
    scope_kind, subscriber_code, max_classification, redaction_profile_version, event_type_filter, cursor_state,
    subscription_digest, idempotency_key, request_digest, subscriber_principal_ref)
  VALUES (v_id, p_request.tenant_id, p_request.location_id, p_request.scope_kind, p_request.subscriber_code,
    p_request.max_classification, p_request.redaction_profile_version, p_request.event_type_filter, 'ACTIVE', v_sub_digest,
    p_request.idempotency_key, v_digest, p_request.principal_ref);
  PERFORM freebyrd_evidence_audit.append_audit_event(gen_random_uuid(), p_request.tenant_id, p_request.location_id,
    p_request.principal_ref, 'U5_DELIVERY_OWNER', 'U5_CANONICAL_DELIVERY_SUBSCRIPTION', v_id, 'U5_DELIVERY_SUBSCRIBED',
    'SUCCESS', p_request.correlation_id, p_request.causation_id, 'u5-subscribe:' || v_id::text, encode(v_digest,'hex'));
  RETURN QUERY SELECT v_id, 'SUCCESS'::text, 'ACTIVE'::text, v_sub_digest;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1(
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.subscribe_canonical_delivery_v1(freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_subscription_request_v1)
  IS 'U5 canonical delivery subscription (freebyrd.canonical-delivery/1); owner-only in this tranche.';

CREATE FUNCTION freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1(
  p_request freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1
) RETURNS TABLE(subscription_id uuid, source_sequence bigint, delivery_digest bytea, classification text, status text,
  reason_code text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_sub record;
  v_head record;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.canonical-delivery'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_ref,
       p_request.correlation_id, p_request.request_digest, p_request.subscription_id) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_DELIVERY_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  SELECT s.subscription_id, s.cursor_state, s.max_classification, s.event_type_filter INTO v_sub
    FROM freebyrd_event_ingress_normalization.canonical_delivery_subscription s
    WHERE s.subscription_id = p_request.subscription_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT p_request.subscription_id, NULL::bigint, NULL::bytea, 'RESTRICTED'::text, 'UNAVAILABLE'::text,
      'SUBSCRIPTION_NOT_FOUND_OR_OUT_OF_SCOPE'::text;
    RETURN;
  END IF;
  IF v_sub.cursor_state <> 'ACTIVE' THEN
    RETURN QUERY SELECT v_sub.subscription_id, NULL::bigint, NULL::bytea, 'RESTRICTED'::text, 'REVOKED'::text,
      'SUBSCRIPTION_NOT_ACTIVE'::text;
    RETURN;
  END IF;
  SELECT l.source_sequence, l.delivery_digest INTO v_head FROM freebyrd_event_ingress_normalization.canonical_publication_log l
    WHERE l.tenant_id = p_request.tenant_id ORDER BY l.source_sequence DESC LIMIT 1;
  RETURN QUERY SELECT v_sub.subscription_id, v_head.source_sequence, v_head.delivery_digest, 'SUCCESS'::text,
    'ACTIVE'::text, CASE WHEN v_head.source_sequence IS NULL THEN 'NO_PUBLICATION_YET' ELSE 'HEAD_SEQUENCE' END::text;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1(
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.read_canonical_delivery_status_v1(freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_status_request_v1)
  IS 'U5 canonical delivery status and reconciliation read (freebyrd.canonical-delivery/1); owner-only in this tranche.';

CREATE FUNCTION freebyrd_event_ingress_normalization.replay_canonical_delivery_v1(
  p_request freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1
) RETURNS SETOF freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_sub record;
  v_head bigint;
  v_rank integer;
  v_row freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1;
  v_log record;
BEGIN
  IF p_request IS NULL OR p_request.contract_name IS DISTINCT FROM 'freebyrd.canonical-delivery'
     OR p_request.contract_version IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_CONTRACT_UNSUPPORTED';
  END IF;
  IF num_nulls(p_request.request_id, p_request.tenant_id, p_request.scope_kind, p_request.principal_ref,
       p_request.correlation_id, p_request.request_digest, p_request.subscription_id, p_request.after_source_sequence,
       p_request.max_deliveries) > 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_DELIVERY_REQUEST_INCOMPLETE';
  END IF;
  IF p_request.tenant_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.tenant_id')
     OR p_request.principal_ref IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.principal_id')
     OR p_request.correlation_id IS DISTINCT FROM freebyrd_control.require_uuid_setting('app.correlation_id')
     OR p_request.location_id IS DISTINCT FROM freebyrd_control.optional_location_id() THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_SCOPE_CONTEXT_MISMATCH';
  END IF;
  PERFORM freebyrd_control.assert_scope_context(p_request.scope_kind);
  IF p_request.max_deliveries NOT BETWEEN 1 AND 100 OR p_request.after_source_sequence < 0 THEN
    RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='FB_U5_DELIVERY_REQUEST_INVALID';
  END IF;
  SELECT s.subscription_id, s.cursor_state, s.max_classification, s.event_type_filter, s.location_id,
         s.redaction_profile_version
    INTO v_sub FROM freebyrd_event_ingress_normalization.canonical_delivery_subscription s
    WHERE s.subscription_id = p_request.subscription_id;
  IF NOT FOUND OR v_sub.cursor_state <> 'ACTIVE' THEN
    v_row.delivery_status := CASE WHEN FOUND THEN 'REVOKED' ELSE 'UNAVAILABLE' END;
    v_row.reason_code := CASE WHEN FOUND THEN 'SUBSCRIPTION_NOT_ACTIVE' ELSE 'SUBSCRIPTION_NOT_FOUND_OR_OUT_OF_SCOPE' END;
    v_row.subscription_id := p_request.subscription_id;
    RETURN NEXT v_row;
    RETURN;
  END IF;
  SELECT coalesce(max(l.source_sequence), 0) INTO v_head FROM freebyrd_event_ingress_normalization.canonical_publication_log l
    WHERE l.tenant_id = p_request.tenant_id;
  IF p_request.after_source_sequence > v_head THEN
    v_row.delivery_status := 'GAP'; v_row.reason_code := 'CURSOR_AHEAD_OF_PRODUCER';
    v_row.subscription_id := v_sub.subscription_id; v_row.source_sequence := v_head;
    RETURN NEXT v_row;
    RETURN;
  END IF;
  v_rank := CASE v_sub.max_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END;
  FOR v_log IN
    SELECT l.publication_id, l.source_sequence, l.producer_checkpoint_digest, l.canonical_event_id, l.canonical_event_digest,
           l.canonical_event_type, l.tenant_id, l.location_id, l.scope_kind, l.data_classification, l.delivery_digest,
           e.canonical_object_type, e.canonical_object_id, e.parsed_observed_at_utc, e.received_at_utc,
           e.redaction_profile_version, e.correlation_id, e.causation_id
      FROM freebyrd_event_ingress_normalization.canonical_publication_log l
      JOIN freebyrd_event_ingress_normalization.canonical_event_envelope e ON e.canonical_event_id = l.canonical_event_id
      WHERE l.tenant_id = p_request.tenant_id AND l.source_sequence > p_request.after_source_sequence
        AND (v_sub.location_id IS NULL OR l.location_id = v_sub.location_id)
        AND (v_sub.event_type_filter IS NULL OR l.canonical_event_type = v_sub.event_type_filter)
        AND (CASE l.data_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END) <= v_rank
      ORDER BY l.source_sequence
      LIMIT p_request.max_deliveries
  LOOP
    v_row := ROW('DELIVERED', 'DELIVERED', v_log.publication_id, v_sub.subscription_id, v_log.source_sequence,
      v_log.producer_checkpoint_digest, v_log.canonical_event_id, v_log.canonical_event_digest, v_log.canonical_event_type,
      v_log.tenant_id, v_log.location_id, v_log.scope_kind, v_log.canonical_object_type, v_log.canonical_object_id,
      v_log.parsed_observed_at_utc, v_log.received_at_utc, v_log.data_classification, v_log.redaction_profile_version,
      ARRAY(SELECT ROW(f.fact_ordinal, f.field_code, f.value_kind, f.text_value, f.integer_value, f.numeric_value,
          f.boolean_value, f.timestamp_value, f.uuid_value, f.digest_value, f.field_classification
        )::freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_fact_v1
        FROM freebyrd_event_ingress_normalization.canonical_event_fact f
        WHERE f.canonical_event_id = v_log.canonical_event_id
          AND (CASE f.field_classification WHEN 'PUBLIC' THEN 1 WHEN 'INTERNAL' THEN 2 WHEN 'CONFIDENTIAL' THEN 3 ELSE 4 END) <= v_rank
        ORDER BY f.fact_ordinal),
      v_log.correlation_id, v_log.causation_id, v_log.delivery_digest
    )::freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_v1;
    RETURN NEXT v_row;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION freebyrd_event_ingress_normalization.replay_canonical_delivery_v1(
  freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1) FROM PUBLIC;
COMMENT ON FUNCTION freebyrd_event_ingress_normalization.replay_canonical_delivery_v1(freebyrd_event_ingress_normalization.fb_u5_canonical_delivery_replay_request_v1)
  IS 'U5 bounded redacted canonical delivery replay (fb_u5_canonical_delivery_v1 rows or GAP|REVOKED|UNAVAILABLE); owner-only in this tranche.';
RESET ROLE;

SET ROLE fb_migration;
REVOKE CREATE ON SCHEMA freebyrd_event_ingress_normalization FROM fb_event_ingress_normalization_definer;
INSERT INTO freebyrd_event_ingress_normalization.unit5_migration_metadata(migration_id, module_owner, purpose, schema_version,
  forward_plan, lock_availability_notes, compatibility_notes, local_recovery_plan, validation_ref, recovery_owner)
VALUES ('202610010303', 'event-ingress-normalization',
  'Mapping revision, canonical envelope/facts, publication request/attempt, U5-owned publication log/checkpoint/subscription/status/replay, D3 sealed fault fixture and the U5 ports.', 1,
  'Assert M302; additive relations/types/functions; temporary CREATE revoked in-migration.',
  'Short additive catalog locks in an empty disposable synthetic database only.',
  'Additive only; canonical publication/delivery is U5-owned; no U4 schema/table/callable access.',
  'Discard synthetic database and reapply Units 2-4, role fixtures, then the U5/U6 migrations in order.',
  'db/verification/unit5-u6-foundation-verification.sql#m303', 'Backend Architecture & Coder-Package Lead');
RESET ROLE;
