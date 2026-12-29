import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  exportUnit4Catalog,
  verifyUnit4DatabaseCatalog,
} from "../../apps/migration/src/unit4.js";
import {
  expectedTrancheOrder,
  unit5U6Roles,
  verifyUnit5U6DatabaseCatalog,
} from "../../apps/migration/src/unit5.js";
import {
  expectFailure,
  IN,
  startU5Database,
  type U5Database,
} from "../fixtures/unit5/harness.js";

let db: U5Database;
beforeAll(async () => {
  db = await startU5Database("unit5-migration-catalog");
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const NEW_NAMES = [
  "freebyrd_event_ingress_normalization",
  "freebyrd_provider_capability_health",
  "freebyrd_provider_adapters",
  "raw_evidence_reference",
  "evidence_access_audit",
  "record_raw_evidence_reference_v1",
  "record_evidence_access_v1",
  "fb_u5_",
  ...unit5U6Roles,
];

describe("ordered apply and exact catalog (§10.5 apply evidence, §11 item 11)", () => {
  it("applies M301 -> M401 -> M402 -> M302 -> M303 -> M304 in Rev-5 executable order", () => {
    expect(db.applied).toEqual([...expectedTrancheOrder]);
  });

  it("passes the exact U5/U6 catalog verifier and the pre-apply export has no tranche object", async () => {
    const result = await verifyUnit5U6DatabaseCatalog(db.pool);
    expect(result.metadataIds).toEqual([...expectedTrancheOrder]);
    expect(result.functions).toHaveLength(16);
    expect(db.catalogBefore.migration_metadata).toEqual([]);
    expect(JSON.stringify(db.catalogBefore.functions)).not.toContain(
      "capture_raw_ingress_v1",
    );
    expect(JSON.stringify(db.catalogAfter.functions)).toContain(
      "capture_raw_ingress_v1",
    );
  });

  it("db/verification/unit5-u6-foundation-verification.sql passes on the applied tranche", async () => {
    await db.pool.query(
      await readFile(
        resolve("db/verification/unit5-u6-foundation-verification.sql"),
        "utf8",
      ),
    );
  });

  it("the verifier rejects an injected out-of-roster grant (fail closed)", async () => {
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `GRANT EXECUTE ON FUNCTION ${IN}.subscribe_canonical_delivery_v1(${IN}.fb_u5_canonical_delivery_subscription_request_v1) TO fb_ingress_runtime`,
      );
      const failure = await expectFailure(verifyUnit5U6DatabaseCatalog(client));
      expect(failure.message).toContain("FB_UNIT5_CATALOG_MISMATCH");
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("the M304 SQL assertion block itself rejects drift (grant option, runtime table grant, PUBLIC execute)", async () => {
    const m304 = await readFile(
      resolve(
        "db/migrations/unit5/202610010304_unit5_acl_rls_catalog_assertions.sql",
      ),
      "utf8",
    );
    const blocks = m304
      .split(/\n(?=DO \$\$)/)
      .filter((b) => b.startsWith("DO $$"));
    const assertion =
      blocks[blocks.length - 1]!.split(/\nEND \$\$;/)[0] + "\nEND $$;";
    const injections = [
      `GRANT EXECUTE ON FUNCTION ${IN}.capture_raw_ingress_v1(${IN}.fb_u5_raw_ingress_envelope_v1) TO fb_provider_adapter_runtime`,
      `GRANT SELECT ON ${IN}.ingress_lineage TO fb_ingress_runtime`,
      `GRANT EXECUTE ON FUNCTION ${IN}.publish_canonical_event_v1(${IN}.fb_u5_canonical_event_publication_request_v1) TO PUBLIC`,
      `GRANT SELECT ON freebyrd_evidence_audit.raw_evidence_reference TO fb_event_ingress_normalization_definer`,
      `ALTER TABLE ${IN}.canonical_event_fact NO FORCE ROW LEVEL SECURITY`,
    ];
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(assertion); // clean catalog passes
      await client.query("ROLLBACK");
      for (const injection of injections) {
        await client.query("BEGIN");
        await client.query(injection);
        const failure = await expectFailure(client.query(assertion));
        expect({ injection, message: failure.message }).toEqual({
          injection,
          message: expect.stringMatching(/^FB_UNIT[56]_ASSERT_/),
        });
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  });
});

describe("Unit 1-4 frozen catalog invariance (§11 item 12)", () => {
  it("the Unit 4 catalog verifier still passes after the tranche", async () => {
    await verifyUnit4DatabaseCatalog(db.pool);
  });

  it("every pre-tranche catalog row is unchanged; every new row names a tranche object or role", async () => {
    const after = await exportUnit4Catalog(db.pool);
    for (const [key, beforeRows] of Object.entries(db.unit4CatalogBefore)) {
      const afterSet = new Set(
        (after[key] ?? []).map((r) => JSON.stringify(r)),
      );
      const beforeSet = new Set(beforeRows.map((r) => JSON.stringify(r)));
      for (const row of beforeSet)
        expect({ key, present: afterSet.has(row), row }).toEqual({
          key,
          present: true,
          row,
        });
      for (const row of afterSet)
        if (!beforeSet.has(row))
          expect({
            key,
            row,
            tranche: NEW_NAMES.some((n) => row.includes(n)),
          }).toEqual({ key, row, tranche: true });
    }
  });
});
