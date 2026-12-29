import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import type { ClientBase } from "pg";

/**
 * U6-foundation (M401-M402 only) isolated migration discovery/order/checksum verifier. U6 M403 is excluded from
 * this tranche; the Unit 5 runner (unit5.ts) owns the interleaved M301 -> M401 -> M402 -> M302 -> M303 -> M304 order.
 */
export const unit6FoundationMigrationMode =
  "U6_FOUNDATION_LOCAL_SYNTHETIC_ONLY" as const;
const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

export const expectedUnit6FoundationMigrationNames = [
  "202610010401_unit6_connection_capability_credential.sql",
  "202610010402_unit6_crosswalk_ingress_cursor.sql",
] as const;
export const unit6FoundationMigrationsTable =
  "freebyrd_unit6_foundation_migrations" as const;

type ManifestEntry = Readonly<{ name: string; sha256: string }>;
export type Unit6FoundationMigrationManifest = Readonly<{
  schemaVersion: 1;
  algorithm: "SHA-256";
  stage: "U6_FOUNDATION_M401_M402_V1";
  migrations: readonly ManifestEntry[];
}>;

function failure(reason: string): never {
  throw new Error(`FB_UNIT6_MIGRATION_MANIFEST_MISMATCH:${reason}`);
}
const sha256File = async (path: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

/** Verifies the exact M401-M402 manifest, directory contents and hashes before any DDL. */
export async function verifyUnit6FoundationMigrationManifest(
  basePath: string = root,
): Promise<Unit6FoundationMigrationManifest> {
  const candidate = JSON.parse(
    await readFile(
      resolve(basePath, "db/schema/unit6-foundation-migration-checksums.json"),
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
    candidate.stage !== "U6_FOUNDATION_M401_M402_V1"
  )
    failure("HEADER");
  const entries = candidate.migrations;
  if (
    !Array.isArray(entries) ||
    entries.length !== expectedUnit6FoundationMigrationNames.length
  )
    failure("ENTRY_COUNT");
  const migrations = (
    entries as Array<{ name?: unknown; sha256?: unknown }>
  ).map((entry, index) => {
    if (entry.name !== expectedUnit6FoundationMigrationNames[index])
      failure(`NAME_${index + 1}`);
    if (
      typeof entry.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(entry.sha256)
    )
      failure(`CHECKSUM_FORMAT_${index + 1}`);
    return { name: String(entry.name), sha256: entry.sha256 };
  });
  const directory = resolve(basePath, "db/migrations/unit6");
  const names = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();
  if (names.join("|") !== [...expectedUnit6FoundationMigrationNames].join("|"))
    failure("DIRECTORY_CONTENT");
  for (const entry of migrations)
    if ((await sha256File(resolve(directory, entry.name))) !== entry.sha256)
      failure(`CHECKSUM_${entry.name}`);
  return {
    schemaVersion: 1,
    algorithm: "SHA-256",
    stage: "U6_FOUNDATION_M401_M402_V1",
    migrations,
  };
}

/** Applies M401 then M402 (after U5 M301 and the U5/U6 role fixture). Called by the Unit 5 runner only. */
export async function applyUnit6FoundationMigrations(
  dbClient: ClientBase,
): Promise<void> {
  await verifyUnit6FoundationMigrationManifest();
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
    dir: resolve(root, "db/migrations/unit6"),
    migrationsTable: unit6FoundationMigrationsTable,
  });
}
