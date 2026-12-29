/**
 * Unit 8 migration-readiness local/synthetic integration harness (non-evidence development use only after a separate
 * U8-D3 decision, and the later separately authorized G4). Disposable PostgreSQL; synthetic identifiers and digests
 * only; no provider, credential, endpoint, network or real data. Every Unit 8 port is exercised only through its
 * literal grantee role; the sealed target reader is reached only through advance_rehearsal_checkpoint_v1.
 */
import type { Pool, PoolClient } from "pg";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  applyUnit8Migrations,
  exportUnit8Catalog,
} from "../../../apps/migration/src/unit8.js";
import { unit8 as u8 } from "../../../packages/modules/migration-readiness/src/index.js";
import { startU7Database, type U7Database } from "../unit7/harness.js";
import { callPort, inScope, type U5Scope } from "../unit5/session.js";
import * as kit8 from "./kit.js";

export * from "../unit7/harness.js";

export const U8 = "freebyrd_migration_readiness" as const;
export const READINESS_RUNTIME = u8.U8_ROLES.runtime;
export const RECOVERY_AUTHORITY = u8.U8_ROLES.recoveryAuthority;
export const READINESS_DEFINER = u8.U8_ROLES.readinessDefiner;
export const TARGET_DEFINER = u8.U8_ROLES.targetDefiner;
export const INJECT_AUDIT_FAILURE = {
  "app.unit2_inject_audit_failure": "true",
};
const root = resolve(process.cwd());

export type U8Database = U7Database &
  Readonly<{
    u8Before: Record<string, readonly Record<string, unknown>[]>;
    u8After: Record<string, readonly Record<string, unknown>[]>;
    u8Applied: readonly string[];
  }>;

async function writeU8CatalogExport(
  label: string,
  stage: string,
  exported: Record<string, readonly Record<string, unknown>[]>,
): Promise<void> {
  const directory = process.env.FREEBYRD_U8_CATALOG_EXPORT_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await writeFile(
    resolve(directory, `${label}-${stage}.json`),
    `${JSON.stringify(exported, null, 2)}\n`,
  );
}

/** Fresh disposable database: Units 2-7 (incl. M501-M503), the U8 role fixture, then M601 -> M602 -> M603. */
export async function startU8Database(label?: string): Promise<U8Database> {
  const db = await startU7Database(label);
  const client = await db.pool.connect();
  try {
    await client.query(
      await readFile(
        resolve(root, "tests/fixtures/unit8/u8_role_bootstrap.sql"),
        "utf8",
      ),
    );
    const u8Before = await exportUnit8Catalog(client);
    const u8Applied: string[] = [];
    await applyUnit8Migrations(client, (id) => u8Applied.push(id));
    const u8After = await exportUnit8Catalog(client);
    if (label) {
      await writeU8CatalogExport(label, "pre-m601", u8Before);
      await writeU8CatalogExport(label, "post-m603", u8After);
    }
    return { ...db, u8Before, u8After, u8Applied };
  } finally {
    client.release();
  }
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

export type PortRow = Readonly<{
  subject_id: string | null;
  classification: string;
  state: string | null;
  evidence_digest: Buffer | null;
  reason_code: string;
}>;

const TYPE_OF: Record<string, u8.U8CompositeType> = Object.fromEntries(
  Object.entries(u8.U8_FUNCTIONS).map(([fn, spec]) => [fn, spec.argType]),
);

/** Calls one Unit 8 port as `role` in the scope's exact SET LOCAL context. */
export async function u8Call(
  pool: Pool,
  role: string,
  scope: U5Scope,
  fn: u8.U8FunctionName,
  build: (correlationId: string) => unknown,
  settings: Readonly<Record<string, string>> = {},
): Promise<PortRow[]> {
  return inScope(
    pool,
    role,
    {
      tenantId: scope.tenantId,
      principalId: scope.principalId,
      locationId: scope.locationId,
      ...(fixedCorrelation ? { correlationId: fixedCorrelation } : {}),
    },
    async (c: PoolClient, correlationId: string) => {
      for (const [key, value] of Object.entries(settings))
        await c.query("SELECT set_config($1,$2,true)", [key, value]);
      return (await callPort(
        c,
        `${U8}.${fn}`,
        `${U8}.${TYPE_OF[fn]}`,
        build(correlationId),
      )) as unknown as PortRow[];
    },
  );
}

/** Calls one port and requires exactly one returned row. */
export async function u8One(
  pool: Pool,
  role: string,
  scope: U5Scope,
  fn: u8.U8FunctionName,
  build: (correlationId: string) => unknown,
  settings: Readonly<Record<string, string>> = {},
): Promise<PortRow> {
  const rows = await u8Call(pool, role, scope, fn, build, settings);
  if (rows.length !== 1)
    throw new Error(`FB_TEST_EXPECTED_ONE_ROW:${fn}:${rows.length}`);
  return rows[0]!;
}

// ---------- LOCAL_SYNTHETIC flows through the literal grantee roles ----------
export type Mapping = Readonly<{ id: string; mappingDigest: Buffer }>;
export type Rehearsal = Readonly<{
  scope: U5Scope;
  entityId: string;
  mappings: readonly Mapping[];
  runId: string;
  mappingSetDigest: Buffer;
}>;

export async function registerInventory(
  pool: Pool,
  scope: U5Scope,
  overrides: Parameters<typeof kit8.buildInventory>[2] = {},
): Promise<PortRow> {
  return u8One(
    pool,
    READINESS_RUNTIME,
    scope,
    "register_source_inventory_v1",
    (cid) => kit8.buildInventory(scope, cid, overrides),
  );
}

export async function registerMapping(
  pool: Pool,
  scope: U5Scope,
  entityId: string,
  overrides: Parameters<typeof kit8.buildMapping>[3] = {},
): Promise<Mapping & { row: PortRow }> {
  let digest: Buffer = Buffer.alloc(0);
  const row = await u8One(
    pool,
    READINESS_RUNTIME,
    scope,
    "register_field_mapping_v1",
    (cid) => {
      const request = kit8.buildMapping(scope, cid, entityId, overrides);
      digest = request.mapping_digest;
      return request;
    },
  );
  return { id: String(row.subject_id), mappingDigest: digest, row };
}

/** Inventory + one VALIDATED mapping + a PLANNED run. */
export async function seedRehearsal(
  pool: Pool,
  scope: U5Scope,
): Promise<Rehearsal> {
  const entity = await registerInventory(pool, scope);
  const entityId = String(entity.subject_id);
  const mapping = await registerMapping(pool, scope, entityId);
  const mappings = [{ id: mapping.id, mappingDigest: mapping.mappingDigest }];
  const run = await u8One(
    pool,
    READINESS_RUNTIME,
    scope,
    "start_synthetic_rehearsal_v1",
    (cid) => kit8.buildRehearsalStart(scope, cid, entityId, mappings),
  );
  if (run.classification !== "SUCCESS")
    throw new Error(`FB_TEST_RUN_NOT_STARTED:${run.reason_code}`);
  return {
    scope,
    entityId,
    mappings,
    runId: String(run.subject_id),
    mappingSetDigest: u8.mappingSetDigest(mappings),
  };
}

/** Moves a run one edge; returns the port row. */
export async function advanceRun(
  pool: Pool,
  r: Rehearsal,
  expectedVersion: number,
  state: string,
): Promise<PortRow> {
  return u8One(
    pool,
    READINESS_RUNTIME,
    r.scope,
    "advance_rehearsal_checkpoint_v1",
    (cid) =>
      kit8.buildRunAdvance(r.scope, cid, r.runId, expectedVersion, state),
  );
}

/** Drives a PLANNED run along the forward chain to `state`; returns the resulting run version. */
export async function driveRunTo(
  pool: Pool,
  r: Rehearsal,
  state: string,
  fromVersion = 1,
): Promise<number> {
  const chain = u8.U8_RUN_FORWARD_CHAIN as readonly string[];
  let version = fromVersion;
  for (
    let i = chain.indexOf("PLANNED") + version;
    i <= chain.indexOf(state);
    i++
  ) {
    const row = await advanceRun(pool, r, version, chain[i]!);
    if (row.classification !== "SUCCESS")
      throw new Error(
        `FB_TEST_RUN_EDGE_REFUSED:${chain[i]}:${row.reason_code}`,
      );
    version++;
  }
  return version;
}

/** Superuser read of one Unit 8 row (bypasses RLS; evidence observation only). */
export async function readRow(
  pool: Pool,
  relation: (typeof u8.U8_RELATIONS)[number],
  idColumn: string,
  id: string,
): Promise<Record<string, unknown> | undefined> {
  return (
    await pool.query(`SELECT * FROM ${U8}.${relation} WHERE ${idColumn} = $1`, [
      id,
    ])
  ).rows[0];
}
