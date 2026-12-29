import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import type { ClientBase, Pool } from "pg";
import { unit5U6CatalogExportQueries } from "./unit5.js";
import {
  expectedUnit7MigrationNames,
  unit7MigrationsTable,
  verifyUnit7MigrationManifest,
} from "./unit7.js";

/**
 * Unit 8 migration-readiness migration control (work order §2.3): exactly M601 -> M602 -> M603 in their own directory,
 * one-literal-stage manifest and migrations table, advisory-lock fail mode and no automatic rollback. Every Unit 2-7
 * runner, manifest and migration directory is a read-only predecessor; the accepted Unit 7 M501-M503 manifest and
 * applied register must be proven first.
 */
export const unit8MigrationMode = "U8_LOCAL_SYNTHETIC_ONLY" as const;
const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

export const expectedUnit8MigrationNames = [
  "202610010601_unit8_source_inventory_mapping.sql",
  "202610010602_unit8_rehearsal_checkpoint_reconciliation.sql",
  "202610010603_unit8_ports_acl_catalog_assertions.sql",
] as const;
export const unit8MigrationsTable = "freebyrd_unit8_migrations" as const;
export const unit8Stage = "U8_MIGRATION_READINESS_V1" as const;
export const unit8VerificationRef =
  "db/verification/unit8-verification.sql" as const;
export const unit8RoleFixtureRef =
  "tests/fixtures/unit8/u8_role_bootstrap.sql" as const;

type ManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit8MigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  stage: typeof unit8Stage;
  migrations: readonly ManifestEntry[];
}>;

function failure(reason: string): never {
  throw new Error(`FB_UNIT8_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}
const sha256File = async (path: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

/** Verifies the exact three-entry Unit 8 manifest, directory content and on-disk hashes before any DDL. */
export async function verifyUnit8MigrationManifest(
  basePath: string = root,
): Promise<Unit8MigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit8-migration-checksums.json"),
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
    candidate.stage !== unit8Stage
  )
    failure("HEADER");
  const entries = candidate.migrations;
  if (
    !Array.isArray(entries) ||
    entries.length !== expectedUnit8MigrationNames.length
  )
    failure("ENTRY_COUNT");
  const migrations = (
    entries as Array<{ name?: unknown; sha256?: unknown }>
  ).map((entry, index) => {
    if (entry.name !== expectedUnit8MigrationNames[index])
      failure(`NAME_${index + 1}`);
    if (
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    )
      failure(`CHECKSUM_FORMAT_${index + 1}`);
    return { name: String(entry.name), sha256: entry.sha256 };
  });
  const directory = resolve(basePath, "db/migrations/unit8");
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  if (names.join("|") !== [...expectedUnit8MigrationNames].join("|"))
    failure("DIRECTORY_CONTENT");
  for (const entry of migrations)
    if ((await sha256File(resolve(directory, entry.name))) !== entry.sha256)
      failure(`CHECKSUM_${entry.name}`);
  return {
    schemaVersion: 1,
    algorithm: "SHA-256",
    stage: unit8Stage,
    migrations,
  };
}

/** Requires the accepted Unit 7 manifest and applied register, then applies only M601 -> M602 -> M603 in order. */
export async function applyUnit8Migrations(
  dbClient: ClientBase,
  onApplied?: (id: string) => void,
): Promise<void> {
  await verifyUnit8MigrationManifest();
  await verifyUnit7MigrationManifest();
  const applied = (
    await dbClient.query(
      `SELECT name FROM public.${unit7MigrationsTable} ORDER BY id`,
    )
  ).rows.map((row: { name: string }) => row.name);
  if (
    applied.join("|") !==
    expectedUnit7MigrationNames
      .map((name) => name.replace(/\.sql$/, ""))
      .join("|")
  )
    throw new Error("FB_UNIT8_PREDECESSOR_U7_NOT_APPLIED");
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
    dir: resolve(root, "db/migrations/unit8"),
    migrationsTable: unit8MigrationsTable,
  });
  const done = (
    await dbClient.query(
      `SELECT name FROM public.${unit8MigrationsTable} ORDER BY id`,
    )
  ).rows.map((row: { name: string }) => row.name);
  if (
    done.join("|") !==
    expectedUnit8MigrationNames
      .map((name) => name.replace(/\.sql$/, ""))
      .join("|")
  )
    throw new Error("FB_UNIT8_MIGRATION_ORDER_MISMATCH");
  for (const id of done) onApplied?.(id);
}

/** Metadata-only catalog export across every freebyrd schema plus the separate Unit 8 register (no table data). */
export async function exportUnit8Catalog(
  db: ClientBase | Pool,
): Promise<Record<string, readonly Record<string, unknown>[]>> {
  const exported: Record<string, readonly Record<string, unknown>[]> = {};
  for (const [name, sql] of Object.entries(unit5U6CatalogExportQueries)) {
    if (name === "migration_metadata") continue;
    exported[name] = (await db.query(sql)).rows;
  }
  const present = (
    await db.query(
      "SELECT to_regclass('freebyrd_migration_readiness.unit8_migration_metadata') IS NOT NULL AS present",
    )
  ).rows[0].present as boolean;
  exported.unit8_migration_metadata = present
    ? (
        await db.query(
          "SELECT migration_id, module_owner, validation_ref, manifest_stage, created_at FROM freebyrd_migration_readiness.unit8_migration_metadata ORDER BY migration_id",
        )
      ).rows
    : [];
  return exported;
}
