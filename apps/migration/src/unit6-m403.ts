import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import type { ClientBase } from "pg";
import {
  expectedUnit6FoundationMigrationNames,
  unit6FoundationMigrationsTable,
  verifyUnit6FoundationMigrationManifest,
} from "./unit6.js";

/**
 * Unit 6 M403 isolated migration control (work order §3.2): one literal file, its own one-entry manifest and
 * migrations table, advisory-lock fail mode and no automatic rollback. The foundation runner (unit6.ts), its
 * manifest and db/migrations/unit6/ are read-only predecessors; M401/M402 must already be applied.
 */
export const unit6M403MigrationMode = "U6_M403_LOCAL_SYNTHETIC_ONLY" as const;
const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

export const expectedUnit6M403MigrationNames = [
  "202610010403_unit6_ports_acl_catalog_assertions.sql",
] as const;
export const unit6M403MigrationsTable =
  "freebyrd_unit6_m403_migrations" as const;
export const unit6M403Stage = "U6_M403_PORTS_ACL_V1" as const;
export const unit6M403VerificationRef =
  "db/verification/unit6-m403-verification.sql" as const;

type ManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit6M403MigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  stage: typeof unit6M403Stage;
  migrations: readonly ManifestEntry[];
}>;

function failure(reason: string): never {
  throw new Error(`FB_UNIT6_M403_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}
const sha256File = async (path: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

/** Verifies the exact one-entry M403 manifest, directory content and on-disk hash before any DDL. */
export async function verifyUnit6M403MigrationManifest(
  basePath: string = root,
): Promise<Unit6M403MigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit6-m403-migration-checksums.json"),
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
    candidate.stage !== unit6M403Stage
  )
    failure("HEADER");
  const entries = candidate.migrations;
  if (
    !Array.isArray(entries) ||
    entries.length !== expectedUnit6M403MigrationNames.length
  )
    failure("ENTRY_COUNT");
  const migrations = (
    entries as Array<{ name?: unknown; sha256?: unknown }>
  ).map((entry, index) => {
    if (entry.name !== expectedUnit6M403MigrationNames[index])
      failure(`NAME_${index + 1}`);
    if (
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    )
      failure(`CHECKSUM_FORMAT_${index + 1}`);
    return { name: String(entry.name), sha256: entry.sha256 };
  });
  const directory = resolve(basePath, "db/migrations/unit6-m403");
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  if (names.join("|") !== [...expectedUnit6M403MigrationNames].join("|"))
    failure("DIRECTORY_CONTENT");
  for (const entry of migrations)
    if ((await sha256File(resolve(directory, entry.name))) !== entry.sha256)
      failure(`CHECKSUM_${entry.name}`);
  return {
    schemaVersion: 1,
    algorithm: "SHA-256",
    stage: unit6M403Stage,
    migrations,
  };
}

/** Requires the accepted M401/M402 manifest and applied rows, then applies only M403. */
export async function applyUnit6M403Migration(
  dbClient: ClientBase,
): Promise<void> {
  await verifyUnit6M403MigrationManifest();
  await verifyUnit6FoundationMigrationManifest();
  const applied = (
    await dbClient.query(
      `SELECT name FROM public.${unit6FoundationMigrationsTable} ORDER BY id`,
    )
  ).rows.map((row: { name: string }) => row.name);
  if (
    applied.join("|") !==
    expectedUnit6FoundationMigrationNames
      .map((name) => name.replace(/\.sql$/, ""))
      .join("|")
  )
    throw new Error("FB_UNIT6_M403_PREDECESSOR_M401_M402_NOT_APPLIED");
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
    dir: resolve(root, "db/migrations/unit6-m403"),
    migrationsTable: unit6M403MigrationsTable,
  });
}
