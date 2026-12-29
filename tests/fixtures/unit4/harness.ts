/**
 * Unit 4 local/synthetic integration harness. Disposable PostgreSQL only; synthetic identifiers only;
 * no provider, credential, endpoint, external queue or real data. All mutation/clock/profile fixtures
 * are controlled here by the harness, never by runtime input.
 */
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { Pool, type PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { applyUnit2Migrations } from "../../../apps/migration/src/main.js";
import { applyUnit3Migrations } from "../../../apps/migration/src/unit3.js";
import {
  applyUnit4Migrations,
  exportUnit4Catalog,
} from "../../../apps/migration/src/unit4.js";
import {
  computeIntentDigest,
  U4_SEALED_PROFILE,
  type U4AuthorizedActionIntentV1,
  type U4BoundParameterV1,
} from "../../../packages/modules/action-ledger-delivery/src/unit4/index.js";

import { createU4DispatchWorker } from "../../../apps/worker/src/unit4/index.js";
import {
  createU4ProviderActionComposition,
  type U4ExecutionAdapter,
} from "../../../apps/provider-action/src/unit4/index.js";
import { createU4LocalSimulator } from "../../../apps/provider-action/src/unit4/local-simulator.js";
import type { U4SimulatorResultClass } from "../../../apps/provider-action/src/unit4/adapters.js";
import {
  buildReconciliationRequest,
  buildVerificationHandoff,
  type U4HandoffKind,
  type U4ReconciliationDisposition,
} from "../../../packages/modules/verification-reconciliation/src/unit4/index.js";

export const U4_POSTGRES_IMAGE =
  "postgres:17.11-bookworm@sha256:639ab7ceb90e13123085b741fb31ef493fba25463002f6da665352e7b534b652";
const root = resolve(process.cwd());
export const hex = (): string => randomUUID().replaceAll("-", "").repeat(2);

export type U4Database = Readonly<{
  container: StartedPostgreSqlContainer;
  pool: Pool;
  catalogBefore: Record<string, readonly Record<string, unknown>[]>;
  catalogAfter: Record<string, readonly Record<string, unknown>[]>;
}>;

export async function provisionU4Roles(client: PoolClient): Promise<void> {
  await client.query(
    await readFile(
      resolve(root, "tests/fixtures/unit3/s2-role-bootstrap.sql"),
      "utf8",
    ),
  );
  await client.query(
    await readFile(
      resolve(root, "tests/fixtures/unit4/u4-role-bootstrap.sql"),
      "utf8",
    ),
  );
}

/**
 * Writes normalized metadata-only catalog exports when FREEBYRD_U4_CATALOG_EXPORT_DIR is set (G4 evidence).
 * Exports contain catalog rows only (roles, ACLs, policies, types, functions, indexes, constraints,
 * comments, migration metadata) and never table data.
 */
async function writeCatalogExport(
  label: string,
  stage: string,
  exported: Record<string, readonly Record<string, unknown>[]>,
): Promise<void> {
  const directory = process.env.FREEBYRD_U4_CATALOG_EXPORT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(
    resolve(directory, `${label}-${stage}.json`),
    `${JSON.stringify(exported, null, 2)}\n`,
  );
}

/** Starts a fresh disposable database and applies roles, Unit 2, Unit 3, M107 and M201-M205 in order. */
export async function startU4Database(label?: string): Promise<U4Database> {
  const container = await new PostgreSqlContainer(U4_POSTGRES_IMAGE).start();
  const pool = new Pool({
    connectionString: container.getConnectionUri(),
    max: 12,
  });
  const client = await pool.connect();
  try {
    await provisionU4Roles(client);
    await applyUnit2Migrations(client);
    await applyUnit3Migrations(client);
    const catalogBefore = await exportUnit4Catalog(client);
    await applyUnit4Migrations(client);
    const catalogAfter = await exportUnit4Catalog(client);
    if (label) {
      await writeCatalogExport(label, "pre-m107-m205", catalogBefore);
      await writeCatalogExport(label, "post-m107-m205", catalogAfter);
    }
    return { container, pool, catalogBefore, catalogAfter };
  } finally {
    client.release();
  }
}

export type U4Scope = Readonly<{
  tenantId: string;
  locationId: string | null;
  scopeKind: "TENANT" | "LOCATION";
  principalId: string;
  correlationId: string;
}>;

/** Opens a transaction as `role` with SET LOCAL tenant/principal/correlation/location context. */
export async function scoped(
  pool: Pool,
  role: string,
  scope: Omit<U4Scope, "scopeKind" | "correlationId"> & {
    correlationId?: string;
  },
): Promise<{ client: PoolClient; correlationId: string }> {
  const client = await pool.connect();
  const correlationId = scope.correlationId ?? randomUUID();
  await client.query(`SET SESSION AUTHORIZATION ${role}`);
  await client.query("BEGIN");
  await client.query(
    "SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true), set_config('app.correlation_id',$3,true), set_config('app.location_id',$4,true)",
    [scope.tenantId, scope.principalId, correlationId, scope.locationId ?? ""],
  );
  return { client, correlationId };
}

export async function finish(client: PoolClient, commit = true): Promise<void> {
  try {
    await client.query(commit ? "COMMIT" : "ROLLBACK");
  } finally {
    await client.query("RESET SESSION AUTHORIZATION");
    client.release();
  }
}

/** Runs `work` in a scoped transaction; commits on success, rolls back and rethrows on failure. */
export async function inScope<T>(
  pool: Pool,
  role: string,
  scope: Omit<U4Scope, "scopeKind" | "correlationId"> & {
    correlationId?: string;
  },
  work: (client: PoolClient, correlationId: string) => Promise<T>,
  commit = true,
): Promise<T> {
  const { client, correlationId } = await scoped(pool, role, scope);
  try {
    const result = await work(client, correlationId);
    await finish(client, commit);
    return result;
  } catch (error) {
    await finish(client, false);
    throw error;
  }
}

export async function expectFailure(
  promise: Promise<unknown>,
): Promise<{ code?: string; message: string }> {
  return promise.then(
    () => {
      throw new Error("FB_TEST_EXPECTED_FAILURE_BUT_SUCCEEDED");
    },
    (reason: unknown) => {
      const error = reason as { code?: string; message?: string };
      if (error.message === "FB_TEST_EXPECTED_FAILURE_BUT_SUCCEEDED")
        throw reason;
      return { code: error.code, message: String(error.message) };
    },
  );
}

export type U4Scenario = Readonly<{
  tenantId: string;
  locationId: string | null;
  scopeKind: "TENANT" | "LOCATION";
  principalId: string;
  assignmentId: string;
  configurationRevisionId: string;
  configurationStateEventId: string;
  policyDecisionId: string;
}>;

/**
 * Seeds one synthetic tenant (and optional location) with an active synthetic owner assignment, a
 * DRAFT configuration revision and a persisted synthetic F0_ONLY policy decision (Unit 3 ports only).
 */
export async function seedScenario(
  pool: Pool,
  withLocation = false,
): Promise<U4Scenario> {
  const tenantId = randomUUID();
  const principalId = randomUUID();
  const assignmentId = randomUUID();
  const locationId = withLocation ? randomUUID() : null;
  await inScope(
    pool,
    "fb_api_runtime",
    { tenantId, principalId, locationId: null },
    async (client) => {
      await client.query(
        "INSERT INTO freebyrd_tenant_location.tenant(tenant_id,lifecycle_status,schema_version) VALUES($1,'ACTIVE',1)",
        [tenantId],
      );
      await client.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
        [tenantId, principalId],
      );
    },
  );
  if (locationId)
    await inScope(
      pool,
      "fb_api_runtime",
      { tenantId, principalId, locationId },
      async (client) => {
        await client.query(
          "INSERT INTO freebyrd_tenant_location.location(tenant_id,location_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
          [tenantId, locationId],
        );
      },
    );
  await inScope(
    pool,
    "fb_configuration_authority_definer",
    { tenantId, principalId, locationId: null },
    async (client) => {
      await client.query(
        "INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,schema_version) VALUES($1,$2,$3,'OWNER_EFFECTIVE_STATE','EXTERNAL_BOOTSTRAP',$4,$4,'SYNTHETIC_TEST_FIXTURE',$4,true,clock_timestamp() - interval '1 minute',1)",
        [assignmentId, tenantId, principalId, hex()],
      );
      await client.query(
        "INSERT INTO freebyrd_configuration_authority.authority_assignment_event(authority_assignment_event_id,tenant_id,authority_assignment_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES($1,$2,$3,1,'BOOTSTRAPPED',NULL,NULL,'SYNTHETIC_BOOTSTRAP',$4,$4,1)",
        [randomUUID(), tenantId, assignmentId, hex()],
      );
    },
  );
  const draft = await inScope(
    pool,
    "fb_api_runtime",
    { tenantId, principalId, locationId },
    async (client, correlationId) =>
      (
        await client.query(
          "SELECT * FROM freebyrd_configuration_authority.create_configuration_draft_v1($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9,$10,clock_timestamp() - interval '1 minute',NULL,'SYNTHETIC_DRAFT',$11,clock_timestamp(),true)",
          [
            randomUUID(),
            randomUUID(),
            randomUUID(),
            tenantId,
            locationId,
            principalId,
            assignmentId,
            correlationId,
            hex(),
            hex(),
            hex(),
          ],
        )
      ).rows[0],
  );
  const policy = await inScope(
    pool,
    "fb_api_runtime",
    { tenantId, principalId, locationId },
    async (client, correlationId) =>
      (
        await client.query(
          "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,$4,$5,NULL,$6,$7,$8,$9,$10,$11,'F0_ONLY','NONE','F0_ONLY',true,$12)",
          [
            randomUUID(),
            randomUUID(),
            tenantId,
            locationId,
            correlationId,
            randomUUID(),
            principalId,
            assignmentId,
            hex(),
            draft.configuration_revision_id,
            draft.configuration_state_event_id,
            hex(),
          ],
        )
      ).rows[0],
  );
  if (policy.decision_class !== "F0_ONLY")
    throw new Error("FB_TEST_SCENARIO_POLICY_NOT_F0_ONLY");
  return {
    tenantId,
    locationId,
    scopeKind: locationId ? "LOCATION" : "TENANT",
    principalId,
    assignmentId,
    configurationRevisionId: String(draft.configuration_revision_id),
    configurationStateEventId: String(draft.configuration_state_event_id),
    policyDecisionId: String(policy.policy_decision_id),
  };
}

export const syntheticParameters: readonly U4BoundParameterV1[] = [
  {
    parameter_code: "SYNTHETIC_COUNT",
    value_kind: "INTEGER",
    text_value: null,
    uuid_value: null,
    integer_value: "3",
    minor_amount_value: null,
    currency_code: null,
    duration_seconds: null,
    use_count: null,
    boolean_value: null,
  },
  {
    parameter_code: "SYNTHETIC_AMOUNT",
    value_kind: "MINOR_AMOUNT",
    text_value: null,
    uuid_value: null,
    integer_value: null,
    minor_amount_value: "1250",
    currency_code: "USD",
    duration_seconds: null,
    use_count: null,
    boolean_value: null,
  },
  {
    parameter_code: "SYNTHETIC_FLAG",
    value_kind: "BOOLEAN",
    text_value: null,
    uuid_value: null,
    integer_value: null,
    minor_amount_value: null,
    currency_code: null,
    duration_seconds: null,
    use_count: null,
    boolean_value: true,
  },
];

type IntentDraft = Omit<U4AuthorizedActionIntentV1, "intent_digest">;

/** Builds a complete synthetic ActionIntentV1 for the scenario with a correct canonical digest. */
export function buildIntent(
  scenario: U4Scenario,
  correlationId: string,
  overrides: Partial<IntentDraft> = {},
): U4AuthorizedActionIntentV1 {
  const draft: IntentDraft = {
    contract_version: "freebyrd.u4.action-intent/1",
    intent_id: randomUUID(),
    tenant_id: scenario.tenantId,
    location_id: scenario.locationId,
    scope_kind: scenario.scopeKind,
    actor_principal_id: scenario.principalId,
    correlation_id: correlationId,
    case_reference_hash: hex(),
    event_reference_hash: hex(),
    causation_id: null,
    action_code: "U4_SYNTHETIC_LOCAL_ACTION",
    capability_code: "U4_LOCAL_SIMULATOR",
    workflow_code: "U4_SYNTHETIC_WORKFLOW",
    purpose_code: "U4_SYNTHETIC_ACCEPTANCE_TEST",
    stable_action_key: `u4.synthetic.${randomUUID()}`,
    normalized_consequence_key: `u4.consequence.${randomUUID()}`,
    decision_reference_hash: hex(),
    restriction_reference_hash: hex(),
    policy_decision_id: scenario.policyDecisionId,
    configuration_revision_id: scenario.configurationRevisionId,
    configuration_state_event_id: scenario.configurationStateEventId,
    authority_assignment_id: scenario.assignmentId,
    authority_reference_hash: hex(),
    evidence_reference_hash: hex(),
    synthetic_capability_reference_hash: hex(),
    f_level: "F0",
    result_classification: "SYNTHETIC_LOCAL_ONLY",
    approval_reference_hash: null,
    cap_reference_hash: null,
    recipient_reference_hash: hex(),
    subjects: [
      {
        subject_ordinal: 1,
        subject_type: "SYNTHETIC_SUBJECT",
        subject_id: randomUUID(),
        subject_reference_hash: hex(),
      },
    ],
    parameters: syntheticParameters,
    expected_outcome_code: "SIMULATED_ACCEPTANCE_SHAPE",
    verification_mode: "VERIFICATION",
    stability_reference_hash: hex(),
    fallback_reference_hash: hex(),
    classification_reference_hash: hex(),
    capability_profile_code: U4_SEALED_PROFILE.code,
    capability_profile_digest: U4_SEALED_PROFILE.capabilityProfileDigest,
    recheck_profile_digest: U4_SEALED_PROFILE.recheckProfileDigest,
    u6_capability_reference_id: null,
    u6_capability_reference_digest: null,
    normalized_consequence_id: randomUUID(),
    action_reservation_id: randomUUID(),
    reservation_audit_event_id: randomUUID(),
    canonical_event_id: randomUUID(),
    ...overrides,
  };
  return { ...draft, intent_digest: computeIntentDigest(draft) };
}

export const ACCEPT_SQL =
  "SELECT * FROM freebyrd_action_ledger_delivery.accept_authorized_action_intent_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1, $1::jsonb))";
export const RECONCILE_SQL =
  "SELECT * FROM freebyrd_action_ledger_delivery.request_reconciliation_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1, $1::jsonb))";
export const HANDOFF_SQL =
  "SELECT * FROM freebyrd_action_ledger_delivery.record_synthetic_verification_handoff_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_verification_handoff_v1, $1::jsonb))";

export const scopeOf = (
  scenario: U4Scenario,
  correlationId: string,
): U4Scope => ({
  tenantId: scenario.tenantId,
  locationId: scenario.locationId,
  scopeKind: scenario.scopeKind,
  principalId: scenario.principalId,
  correlationId,
});

/** Accepts an intent as fb_api_runtime in its own scoped transaction (correlation = intent correlation). */
export async function acceptIntent(
  pool: Pool,
  scenario: U4Scenario,
  intent: U4AuthorizedActionIntentV1,
) {
  return inScope(
    pool,
    "fb_api_runtime",
    {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: scenario.locationId,
      correlationId: intent.correlation_id,
    },
    async (client) =>
      (await client.query(ACCEPT_SQL, [JSON.stringify(intent)])).rows[0],
  );
}

/** Counts every durable U4 + Unit 2 row for a tenant (superuser read, harness evidence only). */
export async function tenantCounts(
  pool: Pool,
  tenantId: string,
): Promise<Record<string, number>> {
  const result = await pool.query(
    `SELECT
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_reservation WHERE tenant_id=$1) AS reservations,
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.canonical_event_outbox WHERE tenant_id=$1) AS outbox,
      (SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1) AS audit,
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.controlled_action WHERE tenant_id=$1) AS actions,
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_consumer_inbox WHERE tenant_id=$1) AS inbox,
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_state_transition WHERE tenant_id=$1) AS transitions,
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_delivery_attempt WHERE tenant_id=$1) AS attempts,
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_execution_result WHERE tenant_id=$1) AS results,
      (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_reconciliation_request WHERE tenant_id=$1) AS reconciliation_requests`,
    [tenantId],
  );
  return result.rows[0] as Record<string, number>;
}

export async function actionState(
  pool: Pool,
  actionId: string,
): Promise<{ state_code: string; state_version: string }> {
  return (
    await pool.query(
      "SELECT state_code, state_version FROM freebyrd_action_ledger_delivery.action_state_current WHERE action_id=$1",
      [actionId],
    )
  ).rows[0];
}

// ---------------------------------------------------------------------------------------------
// Port callers (each runs as its sole runtime grantee in its own scoped transaction).
// ---------------------------------------------------------------------------------------------
export type U4ClaimHandle = Readonly<{
  actionId: string;
  attemptId: string;
  claimToken: string;
  leaseGeneration: string;
}>;

export async function claimFor(
  pool: Pool,
  scenario: U4Scenario,
  leaseSeconds = 60,
  workerId: string = randomUUID(),
) {
  const scope = scopeOf(scenario, randomUUID());
  return inScope(pool, "fb_worker_runtime", scope, async (client) =>
    createU4DispatchWorker({
      executor: client,
      workerId,
      leaseSeconds,
      newRequestId: randomUUID,
    }).claimNext(scope),
  );
}

export const handleOf = (claim: {
  actionId: string | null;
  attemptId: string | null;
  claimToken: string | null;
  leaseGeneration: string | null;
}): U4ClaimHandle => ({
  actionId: String(claim.actionId),
  attemptId: String(claim.attemptId),
  claimToken: String(claim.claimToken),
  leaseGeneration: String(claim.leaseGeneration),
});

export async function releaseFor(
  pool: Pool,
  scenario: U4Scenario,
  actionId: string,
  leaseGeneration: string,
) {
  const scope = scopeOf(scenario, randomUUID());
  return inScope(pool, "fb_worker_runtime", scope, async (client) =>
    createU4DispatchWorker({
      executor: client,
      workerId: randomUUID(),
      leaseSeconds: 60,
      newRequestId: randomUUID,
    }).releaseExpired(scope, actionId, leaseGeneration),
  );
}

/** Counts adapter invocations so tests can prove "blocked before invocation". */
export function spyAdapter(adapter: U4ExecutionAdapter): {
  adapter: U4ExecutionAdapter;
  invocations: () => number;
} {
  let count = 0;
  const wrapped =
    adapter.code === "LOCAL_SIMULATOR"
      ? {
          code: "LOCAL_SIMULATOR" as const,
          invoke: (input: Parameters<typeof adapter.invoke>[0]) => {
            count += 1;
            return adapter.invoke(input);
          },
        }
      : {
          code: "NULL_ADAPTER" as const,
          invoke: (input: Parameters<typeof adapter.invoke>[0]) => {
            count += 1;
            return adapter.invoke(input);
          },
        };
  return { adapter: wrapped, invocations: () => count };
}

export const simulator = (resultClass: U4SimulatorResultClass) =>
  createU4LocalSimulator({ resultClass, fixtureVersion: "fixture/1" });

export async function attemptFor(
  pool: Pool,
  scenario: U4Scenario,
  claim: U4ClaimHandle,
  options: {
    adapter?: U4ExecutionAdapter;
    principalId?: string;
  } = {},
) {
  const scope = {
    ...scopeOf(scenario, randomUUID()),
    principalId: options.principalId ?? scenario.principalId,
  };
  return inScope(pool, "fb_provider_action_runtime", scope, async (client) =>
    createU4ProviderActionComposition({
      executor: client,
      adapter: options.adapter ?? simulator("SIMULATED_ACCEPTANCE_SHAPE"),
      newRequestId: randomUUID,
    }).runAttempt(scope, claim),
  );
}

/** Recheck/begin only (no simulator invocation, no result) — used for post-attempt crash windows. */
export async function beginOnly(
  pool: Pool,
  scenario: U4Scenario,
  claim: U4ClaimHandle,
) {
  const scope = scopeOf(scenario, randomUUID());
  return inScope(pool, "fb_provider_action_runtime", scope, async (client) =>
    createU4ProviderActionComposition({
      executor: client,
      adapter: simulator("SIMULATED_ACCEPTANCE_SHAPE"),
      newRequestId: randomUUID,
    }).recheckAndBegin(scope, claim),
  );
}

export async function recordFor(
  pool: Pool,
  scenario: U4Scenario,
  claim: U4ClaimHandle,
  resultClass: U4SimulatorResultClass,
) {
  const scope = scopeOf(scenario, randomUUID());
  const fact = simulator(resultClass).invoke({
    actionDigest: hex(),
    claimDigest: hex(),
    referenceDigest: hex(),
  });
  return inScope(pool, "fb_provider_action_runtime", scope, async (client) =>
    createU4ProviderActionComposition({
      executor: client,
      adapter: simulator(resultClass),
      newRequestId: randomUUID,
    }).recordResult(scope, claim, fact),
  );
}

export async function reconcileFor(
  pool: Pool,
  scenario: U4Scenario,
  actionId: string,
  disposition: U4ReconciliationDisposition | null,
) {
  return inScope(
    pool,
    "fb_verification",
    scopeOf(scenario, randomUUID()),
    async (client, correlationId) => {
      const request = buildReconciliationRequest(
        {
          request_id: randomUUID(),
          tenant_id: scenario.tenantId,
          location_id: scenario.locationId,
          scope_kind: scenario.scopeKind,
          principal_id: scenario.principalId,
          correlation_id: correlationId,
        },
        actionId,
        disposition === null ? "REQUEST" : "DISPOSITION",
        hex(),
        disposition,
      );
      return (await client.query(RECONCILE_SQL, [JSON.stringify(request)]))
        .rows[0];
    },
  );
}

export async function handoffFor(
  pool: Pool,
  scenario: U4Scenario,
  actionId: string,
  kind: U4HandoffKind,
  evidenceDigest: string,
  evidenceResultId: string | null,
) {
  return inScope(
    pool,
    "fb_verification",
    scopeOf(scenario, randomUUID()),
    async (client, correlationId) => {
      const request = buildVerificationHandoff(
        {
          request_id: randomUUID(),
          tenant_id: scenario.tenantId,
          location_id: scenario.locationId,
          scope_kind: scenario.scopeKind,
          principal_id: scenario.principalId,
          correlation_id: correlationId,
        },
        actionId,
        kind,
        evidenceDigest,
        evidenceResultId,
      );
      return (await client.query(HANDOFF_SQL, [JSON.stringify(request)]))
        .rows[0];
    },
  );
}

/** Accepts then claims a fresh action for the scenario; returns the claim handle. */
export async function acceptAndClaim(
  pool: Pool,
  scenario: U4Scenario,
  overrides: Parameters<typeof buildIntent>[2] = {},
  leaseSeconds = 60,
) {
  const intent = buildIntent(scenario, randomUUID(), overrides);
  const accepted = await acceptIntent(pool, scenario, intent);
  const claim = await claimFor(pool, scenario, leaseSeconds);
  if (claim.actionId !== accepted.action_id)
    throw new Error("FB_TEST_UNEXPECTED_LANE_HEAD");
  return { intent, accepted, claim: handleOf(claim) };
}

// ---------------------------------------------------------------------------------------------
// Harness-controlled synthetic fact mutations (fixtures, never runtime input).
// ---------------------------------------------------------------------------------------------
export const PLATFORM_TENANT = "3d8ac166-396d-461b-96f2-91624368f0e6";

/** Publishes a synthetic platform restriction (ACTIVE) or a malformed chain (UNKNOWN). */
export async function setPlatformRestriction(
  pool: Pool,
  mode: "ACTIVE" | "UNKNOWN",
): Promise<void> {
  const principalId = randomUUID();
  const assignmentId = randomUUID();
  await inScope(
    pool,
    "fb_api_runtime",
    { tenantId: PLATFORM_TENANT, principalId, locationId: null },
    async (client) => {
      await client.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
        [PLATFORM_TENANT, principalId],
      );
    },
  );
  await inScope(
    pool,
    "fb_configuration_authority_definer",
    { tenantId: PLATFORM_TENANT, principalId, locationId: null },
    async (client) => {
      await client.query(
        "INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,schema_version) VALUES($1,$2,$3,'PLATFORM_RESTRICTION_OWNER','EXTERNAL_BOOTSTRAP',$4,$4,'SYNTHETIC_TEST_FIXTURE',$4,true,clock_timestamp(),1)",
        [assignmentId, PLATFORM_TENANT, principalId, hex()],
      );
    },
  );
  await inScope(
    pool,
    "fb_platform_control_definer",
    { tenantId: PLATFORM_TENANT, principalId, locationId: null },
    async (client) => {
      const revisionId = randomUUID();
      await client.query(
        "INSERT INTO freebyrd_platform_control.platform_restriction_revision(platform_restriction_revision_id,tenant_id,restriction_category,restriction_reason_code,source_reference_hash,release_condition_code,restriction_epoch,revision_number,created_by_principal_id,created_by_assignment_id,canonical_payload_hash,effective_from,schema_version) VALUES($1,$2,'ALL_F2_CONTROLLED_ACTIONS','SYNTHETIC_RESTRICTION',$3,'SYNTHETIC_RELEASE',1,1,$4,$5,$3,clock_timestamp(),1)",
        [revisionId, PLATFORM_TENANT, hex(), principalId, assignmentId],
      );
      if (mode === "ACTIVE")
        await client.query(
          "INSERT INTO freebyrd_platform_control.platform_restriction_event(platform_restriction_event_id,tenant_id,platform_restriction_revision_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES($1,$2,$3,1,'PUBLISHED',$4,$5,'SYNTHETIC_PUBLISH',$6,$6,1)",
          [
            randomUUID(),
            PLATFORM_TENANT,
            revisionId,
            principalId,
            assignmentId,
            hex(),
          ],
        );
    },
  );
}

/** Removes every synthetic platform restriction row (restores KNOWN_UNRESTRICTED epoch 0). */
export async function clearPlatformRestriction(pool: Pool): Promise<void> {
  await inScope(
    pool,
    "fb_platform_control_definer",
    { tenantId: PLATFORM_TENANT, principalId: randomUUID(), locationId: null },
    async (client) => {
      await client.query(
        "DELETE FROM freebyrd_platform_control.platform_restriction_event",
      );
      await client.query(
        "DELETE FROM freebyrd_platform_control.platform_restriction_revision",
      );
    },
  );
}

/** Appends a newer configuration state event so the scenario's state is no longer current. */
export async function revokeConfiguration(
  pool: Pool,
  scenario: U4Scenario,
): Promise<void> {
  await inScope(
    pool,
    "fb_configuration_authority_definer",
    {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: scenario.locationId,
    },
    async (client) => {
      await client.query(
        "INSERT INTO freebyrd_configuration_authority.configuration_state_event(configuration_state_event_id,tenant_id,scope_kind,scope_location_key,configuration_revision_id,event_sequence,from_state,to_state,transition_code,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,state_payload_hash,schema_version) VALUES($1,$2,$3,$4,$5,2,'DRAFT','REVOKED','SYNTHETIC_REVOKED',NULL,NULL,'SYNTHETIC_REVOCATION',$6,$6,1)",
        [
          randomUUID(),
          scenario.tenantId,
          scenario.scopeKind,
          scenario.locationId ?? "00000000-0000-0000-0000-000000000000",
          scenario.configurationRevisionId,
          hex(),
        ],
      );
    },
  );
}

/** Harness superuser fixture mutation: principal lifecycle to INACTIVE. */
export async function deactivatePrincipal(
  pool: Pool,
  scenario: U4Scenario,
): Promise<void> {
  await pool.query(
    "UPDATE freebyrd_identity_scope.principal SET lifecycle_status='INACTIVE' WHERE tenant_id=$1 AND principal_id=$2",
    [scenario.tenantId, scenario.principalId],
  );
}

// ---------------------------------------------------------------------------------------------
// Sealed server-side local-simulator fixture (Architecture §6 item 7). Installed only here, by the
// disposable-test superuser connection; no runtime request field can supply or alter it.
// ---------------------------------------------------------------------------------------------
export async function setSimulatorHealth(
  pool: Pool,
  state: "HEALTHY" | "DEGRADED",
): Promise<void> {
  await pool.query(
    "UPDATE freebyrd_action_ledger_delivery.action_local_simulator_fixture SET health_state=$1, health_digest=encode(sha256(convert_to('freebyrd.u4.local-simulator.health/' || $1 || '/1','UTF8')),'hex'), installed_by=$2 WHERE capability_profile_code='U4_LOCAL_SIMULATOR_SEALED_V1'",
    [state, state === "HEALTHY" ? "MIGRATION" : "TEST_HARNESS"],
  );
}

export async function revokeFixtureReference(
  pool: Pool,
  tenantId: string,
  referenceHash: string,
): Promise<void> {
  await pool.query(
    "INSERT INTO freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation(fixture_revocation_id,tenant_id,capability_profile_code,revoked_reference_hash,installed_by) VALUES($1,$2,'U4_LOCAL_SIMULATOR_SEALED_V1',$3,'TEST_HARNESS')",
    [randomUUID(), tenantId, referenceHash],
  );
}
