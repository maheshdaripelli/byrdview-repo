import { readFile, readdir } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  discoverImmediateSqlMigrationNames,
  expectedUnit2RootMigrationNames,
  unit3RunnerIsolationMode,
  verifyUnit2RootOnlyMigrationDiscovery,
} from "../../apps/migration/src/unit3.js";

const root = resolve(process.cwd());
const fixtureRoot = fileURLToPath(
  new URL("../fixtures/unit3/runner-isolation", import.meta.url),
);
const nestedFixtureDirectory = resolve(fixtureRoot, "unit3");

async function sha256(path: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

describe("Unit 3 U3-G03 runner isolation — no database", () => {
  it("retains the pinned non-glob loader and confines the S2 runner without a database call", async () => {
    const source = await readFile(
      resolve(root, "apps/migration/src/unit3.ts"),
      "utf8",
    );
    expect(unit3RunnerIsolationMode).toBe(
      "U3_G03_DISCOVERY_ONLY_NO_DATABASE_NO_DDL",
    );
    expect(source).toContain('from "node-pg-migrate/migration"');
    expect(source).toContain(
      "getMigrationFilePaths(directory, { useGlob: false })",
    );
    expect(source).toContain("export async function applyUnit3Migrations");
    expect(source).toContain("await verifyUnit3MigrationManifest();");
    expect(source).toContain('dir: resolve(root, "db/migrations/unit3"),');
    expect(source).not.toContain('dir: resolve(root, "db/migrations"),');
    expect(source).toContain(
      'migrationLoaderStrategies: [{ extensions: [".sql"], loader: "legacySql" }],',
    );
    expect(source).toContain('migrationsTable: "freebyrd_unit3_migrations",');
    expect(source).toContain('migrationsSchema: "public",');
    expect(source).toContain("singleTransaction: false,");
    expect(source).toContain('advisoryLockMode: "fail",');
    expect(source).not.toContain("applyUnit2Migrations");
    expect(
      source.indexOf("await verifyUnit3MigrationManifest();"),
    ).toBeLessThan(source.indexOf("await runner({"));
  });

  it("proves the existing Unit 2 loader is root-only and preserves its four exact migration bytes", async () => {
    const mainSource = await readFile(
      resolve(root, "apps/migration/src/main.ts"),
      "utf8",
    );
    expect(mainSource).toContain('dir: resolve(root, "db/migrations"),');
    expect(mainSource).toContain(
      'migrationsTable: "freebyrd_unit2_migrations",',
    );
    expect(mainSource).not.toContain("db/migrations/unit3");

    const names = await verifyUnit2RootOnlyMigrationDiscovery(root);
    expect(names).toEqual(expectedUnit2RootMigrationNames);

    const checksums = JSON.parse(
      await readFile(
        resolve(root, "db/schema/unit2-migration-checksums.json"),
        "utf8",
      ),
    ) as { migrations: Array<{ name: string; sha256: string }> };
    expect(checksums.migrations.map((entry) => entry.name)).toEqual(
      expectedUnit2RootMigrationNames,
    );
    await Promise.all(
      checksums.migrations.map(async (entry) => {
        expect(await sha256(resolve(root, "db/migrations", entry.name))).toBe(
          entry.sha256,
        );
      }),
    );
  });

  it("does not traverse a nested candidate directory in non-glob mode", async () => {
    const rootNames = await discoverImmediateSqlMigrationNames(fixtureRoot);
    expect(rootNames).toEqual(expectedUnit2RootMigrationNames);
    expect(rootNames).not.toContain("202610010001_unit3_candidate.sql");

    const nestedNames = await discoverImmediateSqlMigrationNames(
      nestedFixtureDirectory,
    );
    expect(nestedNames).toEqual(["202610010001_unit3_candidate.sql"]);

    const allFixtureSql = [
      ...rootNames.map((name) => resolve(fixtureRoot, name)),
      ...nestedNames.map((name) => resolve(nestedFixtureDirectory, name)),
    ];
    for (const fixturePath of allFixtureSql)
      expect(await readFile(fixturePath, "utf8")).not.toMatch(
        /\b(?:CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|SELECT)\b/i,
      );

    expect(
      (await readdir(fixtureRoot)).filter((name) => name === "unit3"),
    ).toEqual(["unit3"]);
    expect(basename(nestedFixtureDirectory)).toBe("unit3");
  });
});
