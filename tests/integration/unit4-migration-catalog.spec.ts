import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  applyUnit2Migrations,
  verifyUnit2DatabaseSchema,
  verifyUnit2MigrationManifest,
} from "../../apps/migration/src/main.js";
import {
  applyUnit3Migrations,
  verifyUnit3DatabaseFoundations,
  verifyUnit3MigrationManifest,
} from "../../apps/migration/src/unit3.js";
import {
  applyUnit4Migrations,
  exportUnit4Catalog,
  verifyUnit4DatabaseCatalog,
  verifyUnit4MigrationManifest,
} from "../../apps/migration/src/unit4.js";
import {
  expectFailure,
  startU4Database,
  U4_POSTGRES_IMAGE,
  type U4Database,
} from "../fixtures/unit4/harness.js";

const root = resolve(process.cwd());
let db: U4Database;
beforeAll(async () => {
  db = await startU4Database("unit4-migration-catalog");
}, 180000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const DEFINER = "fb_action_ledger_delivery_definer";
const rowKey = (row: Record<string, unknown>) => JSON.stringify(row);

describe.sequential(
  "Unit 4 migration manifest, ordered apply and exact catalog",
  () => {
    it("verifies the exact M107 + M201-M205 manifest and keeps Unit 2/3 manifests byte-identical", async () => {
      const manifest = await verifyUnit4MigrationManifest();
      expect(manifest.predecessorAdditive.map((entry) => entry.name)).toEqual([
        "202610010107_unit3_u4_current_fact_read.sql",
      ]);
      expect(manifest.migrations).toHaveLength(5);
      await expect(verifyUnit2MigrationManifest()).resolves.toBeDefined();
      await expect(verifyUnit3MigrationManifest()).resolves.toBeDefined();
    });

    it("detects checksum drift, an extra sixth U4 file and a frozen-lockfile change before any DDL", async () => {
      const work = await mkdtemp(join(tmpdir(), "u4-manifest-"));
      try {
        await cp(resolve(root, "db"), join(work, "db"), { recursive: true });
        await cp(resolve(root, "pnpm-lock.yaml"), join(work, "pnpm-lock.yaml"));
        await expect(verifyUnit4MigrationManifest(work)).resolves.toBeDefined();
        const target = join(
          work,
          "db/migrations/unit4/202610010203_unit4_delivery_recovery.sql",
        );
        const original = await readFile(target, "utf8");
        await writeFile(target, `${original}\n-- drift\n`);
        expect(
          (await expectFailure(verifyUnit4MigrationManifest(work))).message,
        ).toBe(
          "FB_UNIT4_MIGRATION_MANIFEST_MISMATCH:CHECKSUM_202610010203_unit4_delivery_recovery.sql",
        );
        await writeFile(target, original);
        await writeFile(
          join(work, "db/migrations/unit4/202610010206_unit4_extra.sql"),
          "-- up migration\n",
        );
        expect(
          (await expectFailure(verifyUnit4MigrationManifest(work))).message,
        ).toBe("FB_UNIT4_MIGRATION_MANIFEST_MISMATCH:U4_DIRECTORY_CONTENT");
        await rm(
          join(work, "db/migrations/unit4/202610010206_unit4_extra.sql"),
        );
        await writeFile(
          join(work, "pnpm-lock.yaml"),
          "lockfileVersion: drift\n",
        );
        expect(
          (await expectFailure(verifyUnit4MigrationManifest(work))).message,
        ).toBe("FB_UNIT4_MIGRATION_MANIFEST_MISMATCH:FROZEN_LOCKFILE");
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    });

    it("passes the exact Rev-5 M205/M107 catalog assertion set", async () => {
      const verification = await verifyUnit4DatabaseCatalog(db.pool);
      expect(verification.appliedMigrations).toHaveLength(5);
      expect(verification.functions).toHaveLength(7);
      expect(verification.d1d2Surface).toEqual({
        require_uuid_setting: true,
        optional_location_id: true,
        assert_scope_context: true,
        visible_location_for_context: false,
        assert_visible_location: false,
        assert_visible_principal: false,
        append_audit_event: true,
        verify_audit_chain: false,
        reserve_synthetic_action: true,
        m107_read: true,
        u3_scope_port: false,
        u3_platform_port: false,
        u3_policy_port: false,
      });
    });

    it("keeps the frozen Unit 2 and Unit 3 database verifiers passing after U4", async () => {
      await expect(verifyUnit2DatabaseSchema(db.pool)).resolves.toBeDefined();
      await expect(
        verifyUnit3DatabaseFoundations(db.pool),
      ).resolves.toBeDefined();
    });

    it("re-applies as a no-op with an identical catalog export", async () => {
      const client = await db.pool.connect();
      try {
        await applyUnit4Migrations(client);
        expect(await exportUnit4Catalog(client)).toEqual(db.catalogAfter);
      } finally {
        client.release();
      }
    });

    it("changes frozen predecessor catalog rows only by the exact D1/D2 additive grants and M107 objects", () => {
      const isU4Relation = (row: Record<string, unknown>) =>
        row.nspname === "freebyrd_action_ledger_delivery" &&
        ![
          "normalized_consequence",
          "action_reservation",
          "canonical_event_outbox",
        ].includes(String(row.relname ?? row.tablename));
      const allowedAdded = (
        category: string,
        row: Record<string, unknown>,
      ): boolean => {
        switch (category) {
          case "schema_acl":
            return (
              row.grantee === DEFINER &&
              row.privilege_type === "USAGE" &&
              [
                "freebyrd_action_ledger_delivery",
                "freebyrd_control",
                "freebyrd_evidence_audit",
                "freebyrd_policy_action",
              ].includes(String(row.nspname))
            );
          case "functions":
            return (
              (row.nspname === "freebyrd_action_ledger_delivery" &&
                row.owner === DEFINER) ||
              (row.nspname === "freebyrd_policy_action" &&
                row.proname === "read_current_u4_recheck_fact_v1") ||
              (row.grantee === DEFINER &&
                row.is_grantable === false &&
                [
                  "require_uuid_setting",
                  "optional_location_id",
                  "assert_scope_context",
                  "append_audit_event",
                  "reserve_synthetic_action",
                ].includes(String(row.proname)))
            );
          case "types":
            return (
              row.nspname === "freebyrd_action_ledger_delivery" ||
              row.typname === "fb_u3_u4_current_fact_read_request_v1"
            );
          case "relation_acl":
          case "column_acl":
          case "policies":
          case "indexes":
          case "constraints":
          case "comments":
            return (
              isU4Relation(row) ||
              (row.nspname === "freebyrd_control" &&
                row.relname === "unit4_migration_metadata") ||
              row.schemaname === "freebyrd_action_ledger_delivery" ||
              (row.schemaname === "freebyrd_control" &&
                row.tablename === "unit4_migration_metadata") ||
              (category === "comments" &&
                row.nspname === "freebyrd_policy_action" &&
                row.relname === "read_current_u4_recheck_fact_v1")
            );
          case "migration_metadata":
            return true;
          case "triggers":
            // §6 item 9: only system RI triggers bound to a declared U4 foreign key may be added.
            return (
              row.tgisinternal === true &&
              row.contype === "f" &&
              String(row.trigger_function).startsWith("RI_FKey_") &&
              row.constraint_nspname === "freebyrd_action_ledger_delivery" &&
              ![
                "normalized_consequence",
                "action_reservation",
                "canonical_event_outbox",
              ].includes(String(row.constraint_relname))
            );
          default:
            return false;
        }
      };
      const unexpected: string[] = [];
      for (const [category, afterRows] of Object.entries(db.catalogAfter)) {
        const before = new Set((db.catalogBefore[category] ?? []).map(rowKey));
        const after = new Set(afterRows.map(rowKey));
        for (const key of before)
          if (!after.has(key)) unexpected.push(`REMOVED ${category} ${key}`);
        for (const row of afterRows)
          if (!before.has(rowKey(row)) && !allowedAdded(category, row))
            unexpected.push(`ADDED ${category} ${rowKey(row)}`);
      }
      expect(unexpected).toEqual([]);
    });
  },
);

describe.sequential(
  "§6 items 8 and 9 — narrower inbox privilege and scope-spine RI triggers",
  () => {
    it("keeps inbox UPDATE absent for the definer while claim/release remain functional (exercised in the execution suite)", async () => {
      const privileges = await db.pool.query(
        "SELECT has_table_privilege($1,'freebyrd_action_ledger_delivery.action_consumer_inbox','UPDATE') AS inbox_update, has_table_privilege($1,'freebyrd_action_ledger_delivery.action_consumer_inbox','INSERT') AS inbox_insert, has_table_privilege($1,'freebyrd_action_ledger_delivery.action_state_current','UPDATE') AS state_update, has_table_privilege($1,'freebyrd_action_ledger_delivery.action_delivery_claim','UPDATE') AS claim_update",
        [DEFINER],
      );
      expect(privileges.rows[0]).toEqual({
        inbox_update: false,
        inbox_insert: true,
        state_update: true,
        claim_update: true,
      });
    });

    it("exports pg_trigger: only internal constraint triggers exist, and every added one is an RI trigger of a declared U4 FK", () => {
      const after = db.catalogAfter.triggers;
      expect(after.length).toBeGreaterThan(0);
      expect(
        after.filter((row) => row.tgisinternal !== true || !row.contype),
      ).toEqual([]);
      const added = after.filter(
        (row) =>
          !new Set(db.catalogBefore.triggers.map(rowKey)).has(rowKey(row)),
      );
      expect(added.length).toBeGreaterThan(0);
      expect(
        added.filter(
          (row) =>
            row.contype !== "f" ||
            !String(row.trigger_function).startsWith("RI_FKey_") ||
            row.constraint_nspname !== "freebyrd_action_ledger_delivery",
        ),
      ).toEqual([]);
      const before = new Set(db.catalogBefore.triggers.map(rowKey));
      const addedOnFrozen = after
        .filter((row) => !before.has(rowKey(row)))
        .filter((row) =>
          ["freebyrd_tenant_location", "freebyrd_identity_scope"].includes(
            String(row.nspname),
          ),
        );
      const attributed = new Set(
        addedOnFrozen.map(
          (row) =>
            `${row.nspname}.${row.relname}<-${row.constraint_relname}.${row.conname}`,
        ),
      );
      expect([...attributed].sort()).toEqual([
        "freebyrd_identity_scope.principal<-controlled_action.controlled_action_actor_principal_fk",
        "freebyrd_tenant_location.location<-controlled_action.controlled_action_location_fk",
        "freebyrd_tenant_location.tenant<-action_consumer_checkpoint.action_consumer_checkpoint_tenant_fk",
        "freebyrd_tenant_location.tenant<-controlled_action.controlled_action_tenant_fk",
      ]);
    });
  },
);

describe.sequential("Unit 4 role-precondition fail-stops", () => {
  it("fails before M107 DDL without the controlled role and before M201 DDL with a wrong membership", async () => {
    const isolated = await new PostgreSqlContainer(U4_POSTGRES_IMAGE).start();
    const pool = new Pool({
      connectionString: isolated.getConnectionUri(),
      max: 2,
    });
    const client = await pool.connect();
    try {
      await client.query(
        await readFile(
          resolve(root, "tests/fixtures/unit3/s2-role-bootstrap.sql"),
          "utf8",
        ),
      );
      await applyUnit2Migrations(client);
      await applyUnit3Migrations(client);
      expect(
        (await expectFailure(applyUnit4Migrations(client))).message,
      ).toContain("FB_M107_U4_DEFINER_PRECONDITION_MISSING");
      await client.query("ROLLBACK").catch(() => undefined);
      await client.query(
        `CREATE ROLE ${DEFINER} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
      );
      await client.query(
        `GRANT ${DEFINER} TO fb_migration WITH ADMIN FALSE, INHERIT TRUE, SET TRUE`,
      );
      expect(
        (await expectFailure(applyUnit4Migrations(client))).message,
      ).toContain("FB_UNIT4_ROLE_PRECONDITION_MEMBERSHIP");
      await client.query("ROLLBACK").catch(() => undefined);
      const tables = await client.query(
        "SELECT to_regclass('freebyrd_action_ledger_delivery.controlled_action') IS NULL AS absent",
      );
      expect(tables.rows[0].absent).toBe(true);
    } finally {
      client.release();
      await pool.end();
      await isolated.stop();
    }
  }, 180000);
});
