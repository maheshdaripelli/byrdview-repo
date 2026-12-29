/**
 * Unit 7 Agent Gateway local/synthetic integration harness (non-evidence development use and the later authorized G4
 * only). Disposable PostgreSQL; synthetic identifiers and digests only; no IdP, model, provider, credential, endpoint,
 * network or real data. Unit 7 exposes no principal/grant issuance port (AGENT-01 deferred), so the disposable
 * bootstrap administrator seeds LOCAL_SYNTHETIC principal/grant/redaction facts inside one fully scoped transaction
 * (work order §3.4). Every U7 port is exercised only through its literal grantee role.
 */
import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  applyUnit7Migrations,
  exportUnit7Catalog,
} from "../../../apps/migration/src/unit7.js";
import { unit7 as u7 } from "../../../packages/modules/agent-gateway-orchestration/src/index.js";
import * as kit7 from "./kit.js";
import {
  startU6M403Database,
  type U6M403Database,
} from "../unit6/m403-harness.js";
import {
  asFixtureAdministrator,
  callPort,
  inScope,
  type U5Scope,
} from "../unit5/harness.js";

export * from "../unit6/m403-harness.js";

export const U7 = "freebyrd_agent_gateway_orchestration" as const;
export const GATEWAY_RUNTIME = "fb_agent_gateway_runtime" as const;
export const GRANT_AUTHORITY = "fb_agent_grant_authority_runtime" as const;
export const U7_DEFINER = "fb_agent_gateway_definer" as const;
const root = resolve(process.cwd());

export type U7Database = U6M403Database &
  Readonly<{
    u7Before: Record<string, readonly Record<string, unknown>[]>;
    u7After: Record<string, readonly Record<string, unknown>[]>;
    u7Applied: readonly string[];
  }>;

async function writeU7CatalogExport(
  label: string,
  stage: string,
  exported: Record<string, readonly Record<string, unknown>[]>,
): Promise<void> {
  const directory = process.env.FREEBYRD_U7_CATALOG_EXPORT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(
    resolve(directory, `${label}-${stage}.json`),
    `${JSON.stringify(exported, null, 2)}\n`,
  );
}

/** Fresh disposable database: Units 2-6 (incl. M403), the U7 role fixture, then M501 -> M502 -> M503. */
export async function startU7Database(label?: string): Promise<U7Database> {
  const db = await startU6M403Database(label);
  const client = await db.pool.connect();
  try {
    await client.query(
      await readFile(
        resolve(root, "tests/fixtures/unit7/u7_role_bootstrap.sql"),
        "utf8",
      ),
    );
    const u7Before = await exportUnit7Catalog(client);
    const u7Applied: string[] = [];
    await applyUnit7Migrations(client, (id) => u7Applied.push(id));
    const u7After = await exportUnit7Catalog(client);
    if (label) {
      await writeU7CatalogExport(label, "pre-m501", u7Before);
      await writeU7CatalogExport(label, "post-m503", u7After);
    }
    return { ...db, u7Before, u7After, u7Applied };
  } finally {
    client.release();
  }
}

// ---------- LOCAL_SYNTHETIC principal / grant seeding (bootstrap administrator only) ----------
export type Lane = u7.U7Lane;
export type GrantRef = Readonly<{
  id: string;
  version: number;
  digest: Buffer;
}>;
export type Redaction = Readonly<{
  id: string;
  version: number;
  digest: Buffer;
  allowedFieldCodes: readonly string[];
}>;
export type ContractGrantSpec = Readonly<{
  operation: u7.U7GrantOperation;
  contractName: string;
  contractVersion?: string;
  objectType: string;
  objectKey: string;
  purposeCode: string;
  maxClassification?: u7.U7Classification;
  state?: string;
  effectiveUntilOffsetSeconds?: number;
}>;
export type Chain = Readonly<{
  lane: GrantRef;
  contract: GrantRef;
  dataScope: GrantRef;
  redaction: Redaction;
  spec: ContractGrantSpec;
}>;
export type Agent = Readonly<{
  scope: U5Scope;
  principalId: string;
  lane: Lane;
  laneGrant: GrantRef;
}>;

/** Creates one Unit 2 identity principal in the scope tenant (visible to the audit chain). */
export async function seedIdentityPrincipal(
  pool: Pool,
  scope: U5Scope,
): Promise<string> {
  const principalId = randomUUID();
  await inScope(
    pool,
    "fb_api_runtime",
    {
      tenantId: scope.tenantId,
      principalId: scope.principalId,
      locationId: null,
    },
    async (c) => {
      await c.query(
        "INSERT INTO freebyrd_identity_scope.principal(tenant_id,principal_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
        [scope.tenantId, principalId],
      );
    },
  );
  return principalId;
}

/** Seeds a LOCAL_SYNTHETIC agent principal with its single lane grant (administrator fixture; never a product port). */
export async function seedAgent(
  pool: Pool,
  scope: U5Scope,
  lane: Lane,
  overrides: Partial<{ principalState: string; laneGrantState: string }> = {},
): Promise<Agent> {
  const principalId = await seedIdentityPrincipal(pool, scope);
  const laneGrantId = randomUUID();
  const laneDigest = kit7.u7SyntheticDigest(`lane|${laneGrantId}`);
  await asFixtureAdministrator(pool, scope, async (c) => {
    await c.query(
      `INSERT INTO ${U7}.agent_principal(agent_principal_id, tenant_id, location_id, scope_kind, external_identity_digest,
         lane_code, principal_contract_version, configuration_basis_ref, configuration_digest, principal_state, state_version)
       VALUES ($1,$2,$3,$4,$5,$6,'1',$7,$8,$9,1)`,
      [
        principalId,
        scope.tenantId,
        scope.locationId,
        scope.scopeKind,
        kit7.u7SyntheticDigest(`identity|${principalId}`),
        lane,
        randomUUID(),
        kit7.u7SyntheticDigest(`configuration|${principalId}`),
        overrides.principalState ?? "ACTIVE",
      ],
    );
    await c.query(
      `INSERT INTO ${U7}.agent_lane_grant(lane_grant_id, agent_principal_id, tenant_id, location_id, scope_kind, lane_code,
         issuer_ref, issuer_digest, effective_from_utc, grant_version, grant_state, grant_digest)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp() - interval '1 hour',1,$9,$10)`,
      [
        laneGrantId,
        principalId,
        scope.tenantId,
        scope.locationId,
        scope.scopeKind,
        lane,
        randomUUID(),
        kit7.u7SyntheticDigest(`issuer|${laneGrantId}`),
        overrides.laneGrantState ?? "ACTIVE",
        laneDigest,
      ],
    );
  });
  return {
    scope,
    principalId,
    lane,
    laneGrant: { id: laneGrantId, version: 1, digest: laneDigest },
  };
}

/** Seeds an immutable allow-list redaction policy in the agent's exact scope. */
export async function seedRedaction(
  pool: Pool,
  scope: U5Scope,
  allowedFieldCodes: readonly string[],
  overrides: Partial<{
    ceiling: u7.U7Classification;
    purposeCode: string;
  }> = {},
): Promise<Redaction> {
  const id = randomUUID();
  const digest = kit7.u7SyntheticDigest(`redaction|${id}`);
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `INSERT INTO ${U7}.agent_redaction_policy(redaction_policy_id, policy_version, tenant_id, location_id, scope_kind,
         allowed_field_codes, field_code_set_digest, classification_ceiling, purpose_code, effective_from_utc,
         evidence_digest, redaction_policy_digest)
       VALUES ($1,1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp() - interval '1 hour',$9,$10)`,
      [
        id,
        scope.tenantId,
        scope.locationId,
        scope.scopeKind,
        allowedFieldCodes,
        kit7.u7SyntheticDigest(`fields|${allowedFieldCodes.join(",")}`),
        overrides.ceiling ?? "RESTRICTED",
        overrides.purposeCode ?? kit7.U7_SYNTHETIC_PURPOSE,
        kit7.u7SyntheticDigest(`redaction-evidence|${id}`),
        digest,
      ],
    ),
  );
  return { id, version: 1, digest, allowedFieldCodes };
}

/** Seeds one exact contract grant plus its data scope under the agent's lane grant. */
export async function seedChain(
  pool: Pool,
  agent: Agent,
  spec: ContractGrantSpec,
  redaction?: Redaction,
): Promise<Chain> {
  const policy =
    redaction ??
    (await seedRedaction(pool, agent.scope, kit7.U7_SYNTHETIC_FIELD_CODES, {
      purposeCode: spec.purposeCode,
    }));
  const contractId = randomUUID();
  const dataScopeId = randomUUID();
  const contractDigest = kit7.u7SyntheticDigest(`contract|${contractId}`);
  const dataScopeDigest = kit7.u7SyntheticDigest(`data-scope|${dataScopeId}`);
  const until =
    spec.effectiveUntilOffsetSeconds === undefined
      ? null
      : spec.effectiveUntilOffsetSeconds;
  await asFixtureAdministrator(pool, agent.scope, async (c) => {
    await c.query(
      `INSERT INTO ${U7}.agent_contract_grant(contract_grant_id, agent_principal_id, lane_grant_id, tenant_id, location_id,
         scope_kind, contract_name, contract_version, operation, object_type, object_key, purpose_code, issuer_ref,
         issuer_digest, effective_from_utc, effective_until_utc, grant_version, grant_state, grant_digest)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,clock_timestamp() - interval '1 hour',
         CASE WHEN $15::int IS NULL THEN NULL ELSE clock_timestamp() + make_interval(secs => $15::int) END,1,$16,$17)`,
      [
        contractId,
        agent.principalId,
        agent.laneGrant.id,
        agent.scope.tenantId,
        agent.scope.locationId,
        agent.scope.scopeKind,
        spec.contractName,
        spec.contractVersion ?? "1",
        spec.operation,
        spec.objectType,
        spec.objectKey,
        spec.purposeCode,
        randomUUID(),
        kit7.u7SyntheticDigest(`issuer|${contractId}`),
        until,
        spec.state ?? "ACTIVE",
        contractDigest,
      ],
    );
    await c.query(
      `INSERT INTO ${U7}.agent_data_scope(data_scope_id, agent_principal_id, contract_grant_id, tenant_id, location_id,
         scope_kind, max_classification, purpose_code, redaction_policy_id, redaction_policy_digest, issuer_ref,
         issuer_digest, effective_from_utc, grant_version, grant_state, grant_digest)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,clock_timestamp() - interval '1 hour',1,'ACTIVE',$13)`,
      [
        dataScopeId,
        agent.principalId,
        contractId,
        agent.scope.tenantId,
        agent.scope.locationId,
        agent.scope.scopeKind,
        spec.maxClassification ?? "RESTRICTED",
        spec.purposeCode,
        policy.id,
        policy.digest,
        randomUUID(),
        kit7.u7SyntheticDigest(`issuer|${dataScopeId}`),
        dataScopeDigest,
      ],
    );
  });
  return {
    lane: agent.laneGrant,
    contract: { id: contractId, version: 1, digest: contractDigest },
    dataScope: { id: dataScopeId, version: 1, digest: dataScopeDigest },
    redaction: policy,
    spec,
  };
}

/** Administrator-only grant-state fixture (no U7 port moves a grant except revocation). */
export async function setGrantState(
  pool: Pool,
  scope: U5Scope,
  table: "agent_lane_grant" | "agent_contract_grant" | "agent_data_scope",
  idColumn: "lane_grant_id" | "contract_grant_id" | "data_scope_id",
  id: string,
  state: string,
): Promise<void> {
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `UPDATE ${U7}.${table} SET grant_state = $2 WHERE ${idColumn} = $1`,
      [id, state],
    ),
  );
}

// ---------- port invocation ----------
let fixedCorrelation: string | undefined;
/** Pins the session correlation for calls inside `work` (same-key replay needs an identical correlation_id). */
export async function withCorrelation<T>(
  correlationId: string,
  work: () => Promise<T>,
): Promise<T> {
  const previous = fixedCorrelation;
  fixedCorrelation = correlationId;
  try {
    return await work();
  } finally {
    fixedCorrelation = previous;
  }
}

export async function u7Call(
  pool: Pool,
  role: string,
  agent: Readonly<{ scope: U5Scope; principalId: string }>,
  fn: string,
  type: string,
  build: (correlationId: string) => unknown,
  settings: Readonly<Record<string, string>> = {},
): Promise<Record<string, unknown>[]> {
  return inScope(
    pool,
    role,
    {
      tenantId: agent.scope.tenantId,
      principalId: agent.principalId,
      locationId: agent.scope.locationId,
      ...(fixedCorrelation ? { correlationId: fixedCorrelation } : {}),
    },
    async (c: PoolClient, correlationId: string) => {
      for (const [key, value] of Object.entries(settings))
        await c.query("SELECT set_config($1,$2,true)", [key, value]);
      return callPort(c, `${U7}.${fn}`, `${U7}.${type}`, build(correlationId));
    },
  );
}

export const envelope = (
  agent: Readonly<{ scope: U5Scope; principalId: string }>,
  correlationId: string,
  contractName: string,
) => ({
  contract_name: contractName,
  contract_version: "1",
  request_id: randomUUID(),
  idempotency_key: randomUUID(),
  tenant_id: agent.scope.tenantId,
  location_id: agent.scope.locationId,
  scope_kind: agent.scope.scopeKind,
  principal_ref: agent.principalId,
  actor_ref: agent.principalId,
  correlation_id: correlationId,
  causation_id: null,
  classification: "INTERNAL" as const,
  provenance_digest: kit7.u7SyntheticDigest(`provenance|${correlationId}`),
  occurred_at_utc: null,
});

export const chainFields = (chain: Chain, lane: Lane) => ({
  lane_code: lane,
  lane_grant_id: chain.lane.id,
  lane_grant_version: chain.lane.version,
  lane_grant_digest: chain.lane.digest,
  contract_grant_id: chain.contract.id,
  contract_grant_version: chain.contract.version,
  contract_grant_digest: chain.contract.digest,
  data_scope_id: chain.dataScope.id,
  data_scope_version: chain.dataScope.version,
  data_scope_digest: chain.dataScope.digest,
  redaction_policy_id: chain.redaction.id,
  redaction_policy_digest: chain.redaction.digest,
});

/**
 * Administrator-only U7 subscription fixture (U7 relation; never a U5 write): moves the U7 cursor ahead of the
 * producer (U5 GAP) or rebinds the U5 source reference to an unknown subscription (U5 UNAVAILABLE).
 */
export async function setSubscriptionFixture(
  pool: Pool,
  scope: U5Scope,
  subscriptionId: string,
  fields: Partial<{
    acknowledgedSourceSequence: number;
    sourceSubscriptionId: string;
  }>,
): Promise<void> {
  await asFixtureAdministrator(pool, scope, (c) =>
    c.query(
      `UPDATE ${U7}.agent_event_subscription
          SET acknowledged_source_sequence = coalesce($2, acknowledged_source_sequence),
              source_subscription_id = coalesce($3, source_subscription_id)
        WHERE subscription_id = $1`,
      [
        subscriptionId,
        fields.acknowledgedSourceSequence ?? null,
        fields.sourceSubscriptionId ?? null,
      ],
    ),
  );
}
