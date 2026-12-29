-- up migration
-- unit4_control: migration_id=202610010203; module_owner=action-ledger-delivery; schema_version=1; purpose=PostgreSQL-only local dispatch inbox, causal-lane claims, server-time leases, fencing, consumer checkpoint and replay references.
-- unit4_control: forward_plan=create deduplicated action_consumer_inbox, one current lease row per action, insert-only single-attempt relation, monotonic consumer checkpoint and insert-only replay reference.
-- unit4_control: lock_availability=short additive catalog locks in an empty disposable synthetic database only.
-- unit4_control: compatibility=additive only; no BullMQ, Redis, network broker, listener, retry scheduler or reissue; token hash only; Unit 2 outbox is referenced by typed id, never read or mutated.
-- unit4_control: classification=LOCAL_SYNTHETIC_NO_EFFECT; retention=PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION.
-- unit4_control: local_recovery=discard synthetic database and reapply Unit 2, Unit 3, M107, then M201-M205.
-- unit4_control: validation=db/verification/unit4-verification.sql#delivery-recovery; recovery_owner=Backend Architecture & Coder-Package Lead.

SET ROLE fb_migration;

CREATE TABLE freebyrd_action_ledger_delivery.action_consumer_inbox (
  inbox_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  lane_key text NOT NULL,
  canonical_event_id uuid NOT NULL,
  outbox_payload_hash text NOT NULL CHECK (outbox_payload_hash ~ '^[0-9a-f]{64}$'),
  materialized_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_consumer_inbox_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_consumer_inbox_action_dedupe UNIQUE (tenant_id,action_id),
  CONSTRAINT action_consumer_inbox_outbox_dedupe UNIQUE (tenant_id,canonical_event_id)
);
CREATE INDEX action_consumer_inbox_lane_order_idx ON freebyrd_action_ledger_delivery.action_consumer_inbox(tenant_id,lane_key,materialized_at,inbox_id);

CREATE TABLE freebyrd_action_ledger_delivery.action_delivery_claim (
  claim_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  lease_generation bigint NOT NULL CHECK (lease_generation >= 1),
  worker_id uuid NOT NULL,
  claim_token_hash text NOT NULL CHECK (claim_token_hash ~ '^[0-9a-f]{64}$'),
  claim_status text NOT NULL CHECK (claim_status IN ('ACTIVE','RELEASED','HELD','COMPLETED','EXPIRED_UNKNOWN')),
  attempt_id uuid NOT NULL,
  state_version_at_claim bigint NOT NULL CHECK (state_version_at_claim >= 1),
  claimed_at timestamptz NOT NULL,
  lease_expires_at timestamptz NOT NULL,
  claim_version bigint NOT NULL CHECK (claim_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_delivery_claim_lease_window CHECK (lease_expires_at > claimed_at),
  CONSTRAINT action_delivery_claim_generation_version CHECK (claim_version >= lease_generation),
  CONSTRAINT action_delivery_claim_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_delivery_claim_one_current_lease UNIQUE (tenant_id,action_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_delivery_attempt (
  attempt_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  lease_generation bigint NOT NULL CHECK (lease_generation >= 1),
  attempt_number integer NOT NULL CHECK (attempt_number=1),
  adapter_code text NOT NULL CHECK (adapter_code='LOCAL_SIMULATOR'),
  recheck_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_delivery_attempt_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_delivery_attempt_recheck_fk FOREIGN KEY (tenant_id,recheck_id) REFERENCES freebyrd_action_ledger_delivery.action_execution_recheck(tenant_id,recheck_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_delivery_attempt_single_attempt UNIQUE (tenant_id,action_id),
  CONSTRAINT action_delivery_attempt_tenant_unique UNIQUE (tenant_id,attempt_id)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_consumer_checkpoint (
  checkpoint_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL CHECK (location_id IS NULL),
  consumer_code text NOT NULL CHECK (consumer_code='U4_ACTION_INBOX_MATERIALIZER'),
  materialized_count bigint NOT NULL CHECK (materialized_count >= 1),
  checkpoint_version bigint NOT NULL CHECK (checkpoint_version >= 1),
  last_action_id uuid NOT NULL,
  last_materialized_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_consumer_checkpoint_monotonic CHECK (checkpoint_version=materialized_count),
  CONSTRAINT action_consumer_checkpoint_tenant_fk FOREIGN KEY (tenant_id) REFERENCES freebyrd_tenant_location.tenant(tenant_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_consumer_checkpoint_consumer_unique UNIQUE (tenant_id,consumer_code)
);

CREATE TABLE freebyrd_action_ledger_delivery.action_replay_reference (
  replay_reference_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  location_id uuid NULL,
  action_id uuid NOT NULL,
  replay_kind text NOT NULL CHECK (replay_kind='ACTION_INTENT_REPLAY'),
  replay_correlation_id uuid NOT NULL,
  intent_digest text NOT NULL CHECK (intent_digest ~ '^[0-9a-f]{64}$'),
  prior_classification text NOT NULL CHECK (prior_classification='ACCEPTED'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT action_replay_reference_action_fk FOREIGN KEY (tenant_id,action_id) REFERENCES freebyrd_action_ledger_delivery.controlled_action(tenant_id,action_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT action_replay_reference_unique UNIQUE (tenant_id,action_id,replay_kind,replay_correlation_id)
);

ALTER TABLE freebyrd_action_ledger_delivery.action_consumer_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_consumer_inbox FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_delivery_claim ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_delivery_claim FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_delivery_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_delivery_attempt FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_consumer_checkpoint ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_consumer_checkpoint FORCE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_replay_reference ENABLE ROW LEVEL SECURITY;
ALTER TABLE freebyrd_action_ledger_delivery.action_replay_reference FORCE ROW LEVEL SECURITY;
CREATE POLICY u4_action_consumer_inbox_definer_scope ON freebyrd_action_ledger_delivery.action_consumer_inbox TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_delivery_claim_definer_scope ON freebyrd_action_ledger_delivery.action_delivery_claim TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_delivery_attempt_definer_scope ON freebyrd_action_ledger_delivery.action_delivery_attempt TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));
CREATE POLICY u4_action_consumer_checkpoint_definer_scope ON freebyrd_action_ledger_delivery.action_consumer_checkpoint TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND location_id IS NULL)
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND location_id IS NULL);
CREATE POLICY u4_action_replay_reference_definer_scope ON freebyrd_action_ledger_delivery.action_replay_reference TO fb_action_ledger_delivery_definer
  USING (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()))
  WITH CHECK (tenant_id=freebyrd_control.require_uuid_setting('app.tenant_id') AND (location_id IS NULL OR location_id=freebyrd_control.optional_location_id()));

REVOKE ALL ON TABLE freebyrd_action_ledger_delivery.action_consumer_inbox, freebyrd_action_ledger_delivery.action_delivery_claim,
  freebyrd_action_ledger_delivery.action_delivery_attempt, freebyrd_action_ledger_delivery.action_consumer_checkpoint,
  freebyrd_action_ledger_delivery.action_replay_reference FROM PUBLIC;

COMMENT ON TABLE freebyrd_action_ledger_delivery.action_consumer_inbox IS 'U4 deduplicated local dispatch inbox materialized in the acceptance transaction from the typed Unit 2 outbox reference; PostgreSQL-only transport.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_delivery_claim IS 'U4 mutable current lease (one row per action): worker UUID, server-time expiry, monotonic fencing generation and claim-token SHA-256 only; raw token is returned only to the caller.';
COMMENT ON COLUMN freebyrd_action_ledger_delivery.action_delivery_claim.claim_token_hash IS 'SHA-256 hex of the raw claim token; the raw token never enters a relation, log or evidence.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_delivery_attempt IS 'U4 append-only single local simulator attempt per action; no retry, retry count, scheduler or reissue.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_consumer_checkpoint IS 'U4 monotonic action-consumer checkpoint (tenant-level); advanced only by acceptance materialization with expected version.';
COMMENT ON TABLE freebyrd_action_ledger_delivery.action_replay_reference IS 'U4 append-only provenance for idempotent ActionIntent replays; cannot create a reservation, reset state, bypass a lane head or invoke the simulator.';

INSERT INTO freebyrd_control.unit4_migration_metadata(
  migration_id,module_owner,purpose,schema_version,forward_plan,lock_availability_notes,compatibility_notes,local_recovery_plan,validation_ref,recovery_owner
) VALUES (
  '202610010203','action-ledger-delivery','PostgreSQL-only inbox, causal-lane claim, lease fencing, single attempt, checkpoint and replay mechanics.',1,
  'Create inbox, current-lease, single-attempt, checkpoint and replay-reference relations.','Short additive catalog locks in disposable empty synthetic database.',
  'Additive; no external queue/listener/retry; Unit 2 outbox untouched.','Discard synthetic database and reapply ordered migrations.',
  'db/verification/unit4-verification.sql#delivery-recovery','Backend Architecture & Coder-Package Lead'
);
RESET ROLE;
