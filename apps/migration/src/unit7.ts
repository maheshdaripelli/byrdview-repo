import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import type { ClientBase, Pool } from "pg";
import { unit5U6CatalogExportQueries } from "./unit5.js";
import {
  unit6M403MigrationsTable,
  verifyUnit6M403MigrationManifest,
} from "./unit6-m403.js";

/**
 * Unit 7 Agent Gateway migration control (work order §3.1/§3.2): exactly M501 -> M502 -> M503 in their own directory,
 * one-literal-stage manifest and migrations table, advisory-lock fail mode and no automatic rollback. Every Unit 2-6
 * runner, manifest and migration directory is a read-only predecessor; accepted U6 M403 must already be applied.
 */
export const unit7MigrationMode = "U7_LOCAL_SYNTHETIC_ONLY" as const;
const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

export const expectedUnit7MigrationNames = [
  "202610010501_unit7_agent_principal_grants.sql",
  "202610010502_unit7_gateway_sdr_subscription.sql",
  "202610010503_unit7_acl_catalog_assertions.sql",
] as const;
export const unit7MigrationsTable = "freebyrd_unit7_migrations" as const;
export const unit7Stage = "U7_AGENT_GATEWAY_V1" as const;
export const unit7VerificationRef =
  "db/verification/unit7-verification.sql" as const;
export const unit7RoleFixtureRef =
  "tests/fixtures/unit7/u7_role_bootstrap.sql" as const;

type ManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit7MigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  stage: typeof unit7Stage;
  migrations: readonly ManifestEntry[];
}>;

function failure(reason: string): never {
  throw new Error(`FB_UNIT7_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}
const sha256File = async (path: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

/** Verifies the exact three-entry Unit 7 manifest, directory content and on-disk hashes before any DDL. */
export async function verifyUnit7MigrationManifest(
  basePath: string = root,
): Promise<Unit7MigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit7-migration-checksums.json"),
      "utf8",
    ),
  ) as {
    schemaVersion?: unknown;
    algorithm?: unknown;
    stage?: unknown;
    migrations?: unknown;
  };
  if (
    candidate.schemaVersion !== 1 ||
    candidate.algorithm !== "SHA-256" ||
    candidate.stage !== unit7Stage
  )
    failure("HEADER");
  const entries = candidate.migrations;
  if (
    !Array.isArray(entries) ||
    entries.length !== expectedUnit7MigrationNames.length
  )
    failure("ENTRY_COUNT");
  const migrations = (
    entries as Array<{ name?: unknown; sha256?: unknown }>
  ).map((entry, index) => {
    if (entry.name !== expectedUnit7MigrationNames[index])
      failure(`NAME_${index + 1}`);
    if (
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    )
      failure(`CHECKSUM_FORMAT_${index + 1}`);
    return { name: String(entry.name), sha256: entry.sha256 };
  });
  const directory = resolve(basePath, "db/migrations/unit7");
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  if (names.join("|") !== [...expectedUnit7MigrationNames].join("|"))
    failure("DIRECTORY_CONTENT");
  for (const entry of migrations)
    if ((await sha256File(resolve(directory, entry.name))) !== entry.sha256)
      failure(`CHECKSUM_${entry.name}`);
  return {
    schemaVersion: 1,
    algorithm: "SHA-256",
    stage: unit7Stage,
    migrations,
  };
}

/** Requires the accepted U6 M403 manifest and applied row, then applies only M501 -> M502 -> M503 in order. */
export async function applyUnit7Migrations(
  dbClient: ClientBase,
  onApplied?: (id: string) => void,
): Promise<void> {
  await verifyUnit7MigrationManifest();
  await verifyUnit6M403MigrationManifest();
  const applied = (
    await dbClient.query(
      `SELECT name FROM public.${unit6M403MigrationsTable} ORDER BY id`,
    )
  ).rows.map((row: { name: string }) => row.name);
  if (applied.join("|") !== "202610010403_unit6_ports_acl_catalog_assertions")
    throw new Error("FB_UNIT7_PREDECESSOR_U6_M403_NOT_APPLIED");
  await runner({
    direction: "up",
    migrationLoaderStrategies: [{ extensions: [".sql"], loader: "legacySql" }],
    migrationsSchema: "public",
    schema: "public",
    checkOrder: true,
    createSchema: false,
    createMigrationsSchema: false,
    singleTransaction: false,
    advisoryLockMode: "fail",
    log: () => undefined,
    dbClient,
    dir: resolve(root, "db/migrations/unit7"),
    migrationsTable: unit7MigrationsTable,
  });
  const done = (
    await dbClient.query(
      `SELECT name FROM public.${unit7MigrationsTable} ORDER BY id`,
    )
  ).rows.map((row: { name: string }) => row.name);
  if (
    done.join("|") !==
    expectedUnit7MigrationNames
      .map((name) => name.replace(/\.sql$/, ""))
      .join("|")
  )
    throw new Error("FB_UNIT7_MIGRATION_ORDER_MISMATCH");
  for (const id of done) onApplied?.(id);
}

/** Metadata-only catalog export across every freebyrd schema plus the Unit 7 migration register (no table data). */
export async function exportUnit7Catalog(
  db: ClientBase | Pool,
): Promise<Record<string, readonly Record<string, unknown>[]>> {
  const exported: Record<string, readonly Record<string, unknown>[]> = {};
  for (const [name, sql] of Object.entries(unit5U6CatalogExportQueries)) {
    if (name === "migration_metadata") continue;
    exported[name] = (await db.query(sql)).rows;
  }
  const present = (
    await db.query(
      "SELECT to_regclass('freebyrd_agent_gateway_orchestration.unit7_migration_metadata') IS NOT NULL AS present",
    )
  ).rows[0].present as boolean;
  exported.unit7_migration_metadata = present
    ? (
        await db.query(
          "SELECT migration_id, module_owner, validation_ref, created_at FROM freebyrd_agent_gateway_orchestration.unit7_migration_metadata ORDER BY migration_id",
        )
      ).rows
    : [];
  return exported;
}
