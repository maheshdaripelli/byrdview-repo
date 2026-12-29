import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { unit8 as u8 } from "../../packages/modules/migration-readiness/src/index.js";
import {
  count,
  expectFailure,
  INJECT_AUDIT_FAILURE,
  READINESS_RUNTIME,
  RECOVERY_AUTHORITY,
  registerInventory,
  registerMapping,
  seedTenant,
  startU8Database,
  U8,
  u8One,
  withCorrelation,
  type U8Database,
} from "../fixtures/unit8/harness.js";
import * as kit8 from "../fixtures/unit8/kit.js";

/**
 * Unit 8 inventory and mapping proof (work order §5.2, §6.1, §7.2): immutable LOCAL_SYNTHETIC declarations; unknown
 * facts never inferred; explicit null/default/unknown/crosswalk/retention treatment; revision fence; idempotency;
 * scope/role denial; audit atomicity. Synthetic metadata only.
 */
let db: U8Database;
beforeAll(async () => {
  db = await startU8Database();
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

describe("register_source_inventory_v1", () => {
  it("registers an evidenced inventory + entity, and same key/digest replays the original result", async () => {
    const scope = await seedTenant(db.pool, true);
    const correlation = randomUUID();
    const request = kit8.buildInventory(scope, correlation);
    const first = await withCorrelation(correlation, () =>
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "register_source_inventory_v1",
        () => request,
      ),
    );
    expect(first).toMatchObject({
      classification: "SUCCESS",
      state: "PROFILED",
      reason_code: "U8_SOURCE_INVENTORY_REGISTERED",
    });
    const replay = await withCorrelation(correlation, () =>
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "register_source_inventory_v1",
        () => request,
      ),
    );
    expect(replay).toEqual(first);
    const changed = await expectFailure(
      withCorrelation(correlation, () =>
        u8One(
          db.pool,
          READINESS_RUNTIME,
          scope,
          "register_source_inventory_v1",
          () =>
            kit8.sign("fb_u8_source_inventory_request_v1", {
              ...request,
              request_digest: undefined,
              cardinality_upper: 999,
            }),
        ),
      ),
    );
    expect(changed.message).toBe("FB_U8_IDEMPOTENCY_CONFLICT");
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.source_entity_inventory WHERE tenant_id = $1`,
        [scope.tenantId],
      ),
    ).toBe(1);
  });

  it("an unknown owner/contract/access/profile is never inferred: PENDING restricts; TBD is recorded", async () => {
    const scope = await seedTenant(db.pool);
    const restricted = await registerInventory(db.pool, scope, {
      system_of_record: "UNKNOWN",
      source_system_code: "SYNTHETIC_UNKNOWN",
    });
    expect(restricted).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_UNKNOWN_NOT_INFERRED",
    });
    const tbd = await registerInventory(db.pool, scope, {
      system_of_record: "UNKNOWN",
      source_owner_digest: null,
      access_certification_digest: null,
      inventory_state: "TBD",
      source_system_code: "SYNTHETIC_TBD",
    });
    expect(tbd.classification).toBe("SUCCESS");
  });

  it("the same inventory identity with a changed declaration digest conflicts; a duplicate entity is rejected", async () => {
    const scope = await seedTenant(db.pool);
    await registerInventory(db.pool, scope, {
      source_system_code: "SYNTHETIC_DUP",
    });
    const conflict = await registerInventory(db.pool, scope, {
      source_system_code: "SYNTHETIC_DUP",
      inventory_digest: kit8.u8SyntheticDigest("changed"),
    });
    expect(conflict).toMatchObject({
      classification: "REJECTED",
      reason_code: "U8_INVENTORY_DIGEST_CONFLICT",
    });
    const duplicate = await registerInventory(db.pool, scope, {
      source_system_code: "SYNTHETIC_DUP",
    });
    expect(duplicate).toMatchObject({
      classification: "REJECTED",
      reason_code: "U8_ENTITY_ALREADY_REGISTERED",
    });
  });

  it("rejects a non-local classification, a tampered digest, a scope mismatch and an incomplete request", async () => {
    const scope = await seedTenant(db.pool);
    const other = await seedTenant(db.pool);
    const cases: [Record<string, unknown>, string][] = [
      [{ evidence_scope: "PRODUCTION" }, "FB_U8_NON_LOCAL_CLASSIFICATION"],
      [
        { request_digest: kit8.u8SyntheticDigest("forged") },
        "FB_U8_REQUEST_DIGEST_MISMATCH",
      ],
      [{ tenant_id: other.tenantId }, "FB_U8_SCOPE_CONTEXT_MISMATCH"],
      [{ inventory_digest: null }, "FB_U8_REQUEST_INCOMPLETE"],
      [{ contract_version: "2" }, "FB_U8_CONTRACT_UNSUPPORTED"],
    ];
    for (const [overrides, message] of cases) {
      const failure = await expectFailure(
        u8One(
          db.pool,
          READINESS_RUNTIME,
          scope,
          "register_source_inventory_v1",
          (cid) => kit8.buildInventory(scope, cid, overrides),
        ),
      );
      expect({
        overrides: Object.keys(overrides),
        message: failure.message,
      }).toEqual({ overrides: Object.keys(overrides), message });
    }
  });

  it("an injected audit failure rolls the whole registration back", async () => {
    const scope = await seedTenant(db.pool);
    const failure = await expectFailure(
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "register_source_inventory_v1",
        (cid) => kit8.buildInventory(scope, cid),
        INJECT_AUDIT_FAILURE,
      ),
    );
    expect(failure.message).toBe("FB_UNIT2_INJECTED_AUDIT_FAILURE");
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.source_inventory WHERE tenant_id = $1`,
        [scope.tenantId],
      ),
    ).toBe(0);
  });

  it("only the runtime grantee may call it; the recovery authority and an unrelated runtime are denied", async () => {
    const scope = await seedTenant(db.pool);
    for (const role of [
      RECOVERY_AUTHORITY,
      "fb_api_runtime",
      "fb_agent_gateway_runtime",
    ]) {
      const failure = await expectFailure(
        u8One(db.pool, role, scope, "register_source_inventory_v1", (cid) =>
          kit8.buildInventory(scope, cid),
        ),
      );
      expect({ role, code: failure.code }).toEqual({ role, code: "42501" });
    }
  });
});

describe("N2: CHECK-only values fail closed with raw SQLSTATE 23514 (disclosed limitation, enumerated)", () => {
  // Values validated only by a table CHECK surface as 23514 rather than FB_U8_REQUEST_INVALID. Each case is
  // restrictive: the whole call rolls back, so no inventory, entity, mapping or audit row survives.
  const inventoryCases: [string, Record<string, unknown>, string][] = [
    [
      "system_of_record",
      { system_of_record: "MAYBE" },
      "source_inventory_system_of_record_check",
    ],
    [
      "source_kind",
      { source_kind: "DATABASE" },
      "source_inventory_source_kind_check",
    ],
    [
      "sensitivity_classification",
      { sensitivity_classification: "SECRET" },
      "source_inventory_sensitivity_classification_check",
    ],
    [
      "source_contract_name",
      { source_contract_name: "Bad Name" },
      "source_inventory_source_contract_name_check",
    ],
    [
      "source_contract_version",
      { source_contract_version: "v1" },
      "source_inventory_source_contract_version_check",
    ],
    [
      "source_system_code",
      { source_system_code: "lower_case" },
      "source_inventory_source_system_code_check",
    ],
    [
      "source_entity_code",
      { source_entity_code: "lower_case" },
      "source_entity_inventory_source_entity_code_check",
    ],
    [
      "key_strategy_code",
      { key_strategy_code: "HASH_KEY" },
      "source_entity_inventory_key_strategy_code_check",
    ],
    [
      "change_frequency_code",
      { change_frequency_code: "WEEKLY" },
      "source_entity_inventory_change_frequency_code_check",
    ],
    [
      "entity_classification",
      { entity_classification: "SECRET" },
      "source_entity_inventory_entity_classification_check",
    ],
  ];
  for (const [column, overrides, constraint] of inventoryCases)
    it(`register_source_inventory_v1 ${column} -> 23514 ${constraint}, nothing persisted`, async () => {
      const scope = await seedTenant(db.pool);
      const failure = await expectFailure(
        u8One(
          db.pool,
          READINESS_RUNTIME,
          scope,
          "register_source_inventory_v1",
          (cid) => kit8.buildInventory(scope, cid, overrides),
        ),
      );
      expect({ code: failure.code, message: failure.message }).toEqual({
        code: "23514",
        message: expect.stringContaining(constraint),
      });
      for (const relation of ["source_inventory", "source_entity_inventory"])
        expect(
          await count(
            db.pool,
            `SELECT 1 FROM ${U8}.${relation} WHERE tenant_id = $1`,
            [scope.tenantId],
          ),
        ).toBe(0);
      expect(
        await count(
          db.pool,
          "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE tenant_id = $1",
          [scope.tenantId],
        ),
      ).toBe(0);
    });

  it("register_field_mapping_v1 source_field_code -> 23514 field_mapping_source_field_code_check, nothing persisted", async () => {
    const scope = await seedTenant(db.pool);
    const entityId = String(
      (await registerInventory(db.pool, scope)).subject_id,
    );
    const audits = await count(
      db.pool,
      "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE tenant_id = $1",
      [scope.tenantId],
    );
    const failure = await expectFailure(
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "register_field_mapping_v1",
        (cid) =>
          kit8.buildMapping(scope, cid, entityId, {
            source_field_code: "lower_case",
            target_field_code: "ACCOUNT_LABEL",
          }),
      ),
    );
    expect({ code: failure.code, message: failure.message }).toEqual({
      code: "23514",
      message: expect.stringContaining("field_mapping_source_field_code_check"),
    });
    for (const relation of [
      "field_mapping",
      "mapping_crosswalk_rule",
      "retention_classification",
    ])
      expect(
        await count(
          db.pool,
          `SELECT 1 FROM ${U8}.${relation} WHERE tenant_id = $1`,
          [scope.tenantId],
        ),
      ).toBe(0);
    expect(
      await count(
        db.pool,
        "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE tenant_id = $1",
        [scope.tenantId],
      ),
    ).toBe(audits);
  });
});

describe("register_field_mapping_v1", () => {
  it("records a VALIDATED revision with its crosswalk and retention declarations", async () => {
    const scope = await seedTenant(db.pool);
    const entity = await registerInventory(db.pool, scope);
    const mapping = await registerMapping(
      db.pool,
      scope,
      String(entity.subject_id),
    );
    expect(mapping.row).toMatchObject({
      classification: "SUCCESS",
      state: "VALIDATED",
      reason_code: "U8_FIELD_MAPPING_REGISTERED",
    });
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.mapping_crosswalk_rule WHERE field_mapping_id = $1 AND rule_state = 'DECLARED'`,
        [mapping.id],
      ),
    ).toBe(1);
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.retention_classification WHERE field_mapping_id = $1
      AND declared_retention_code = $2 AND legal_hold_state = 'UNKNOWN'`,
        [mapping.id, u8.U8_RETENTION],
      ),
    ).toBe(1);
  });

  it("nullable/default/unknown/crosswalk treatment that is missing or unsafe restricts without a write", async () => {
    const scope = await seedTenant(db.pool);
    const entityId = String(
      (await registerInventory(db.pool, scope)).subject_id,
    );
    const cases: Record<string, unknown>[] = [
      { null_policy: "REQUIRED", source_nullable: true },
      { default_policy: "LITERAL_VERSIONED_DEFAULT" },
      { default_policy: "NO_DEFAULT", default_version: 1 },
      { crosswalk_rule_kind: "UNRESOLVED" },
      {
        crosswalk_rule_kind: "MANUAL_EVIDENCE",
        crosswalk_evidence_digest: null,
      },
      { approval_evidence_digest: null },
      { mapping_classification: "TBD" },
      { source_field_type_code: "UNKNOWN" },
      { unknown_handling: "GUESS" },
    ];
    for (const overrides of cases) {
      const row = (await registerMapping(db.pool, scope, entityId, overrides))
        .row;
      expect({ overrides, row: [row.classification, row.reason_code] }).toEqual(
        {
          overrides,
          row: ["RESTRICTED", "U8_MAPPING_TREATMENT_RESTRICTED"],
        },
      );
    }
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.field_mapping WHERE source_entity_id = $1`,
        [entityId],
      ),
    ).toBe(0);
  });

  it("an UNRESOLVED crosswalk may be recorded as DRAFT (BLOCKED rule) but never VALIDATED", async () => {
    const scope = await seedTenant(db.pool);
    const entityId = String(
      (await registerInventory(db.pool, scope)).subject_id,
    );
    const draft = await registerMapping(db.pool, scope, entityId, {
      crosswalk_rule_kind: "UNRESOLVED",
      mapping_state: "DRAFT",
    });
    expect(draft.row.state).toBe("DRAFT");
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.mapping_crosswalk_rule WHERE field_mapping_id = $1 AND rule_state = 'BLOCKED'`,
        [draft.id],
      ),
    ).toBe(1);
  });

  it("uncontrolled transform syntax and any target/prod/provider/cutover claim are rejected", async () => {
    const scope = await seedTenant(db.pool);
    const entityId = String(
      (await registerInventory(db.pool, scope)).subject_id,
    );
    for (const overrides of [
      { transform_rule_code: "SELECT * FROM x" },
      { target_module_code: "provider-adapters" },
      { target_entity_code: "PROD_ACCOUNT" },
      { target_field_code: "CUTOVER_FLAG" },
      { target_contract_name: "external.contract" },
    ]) {
      const failure = await expectFailure(
        u8One(
          db.pool,
          READINESS_RUNTIME,
          scope,
          "register_field_mapping_v1",
          (cid) => kit8.buildMapping(scope, cid, entityId, overrides),
        ),
      );
      expect({ overrides, message: failure.message }).toEqual({
        overrides,
        message: "FB_U8_REQUEST_INVALID",
      });
    }
  });

  it("revisions are fenced and append-only; a revocation is a new REVOKED revision", async () => {
    const scope = await seedTenant(db.pool);
    const entityId = String(
      (await registerInventory(db.pool, scope)).subject_id,
    );
    await registerMapping(db.pool, scope, entityId);
    const stale = await registerMapping(db.pool, scope, entityId, {
      expected_prior_revision: 0,
    });
    expect(stale.row).toMatchObject({
      classification: "REJECTED",
      reason_code: "U8_EXPECTED_VERSION_CONFLICT",
    });
    const revoked = await registerMapping(db.pool, scope, entityId, {
      expected_prior_revision: 1,
      mapping_state: "REVOKED",
      approval_evidence_digest: null,
    });
    expect(revoked.row.state).toBe("REVOKED");
    expect(
      (
        await db.pool.query(
          `SELECT mapping_revision, mapping_state FROM ${U8}.field_mapping WHERE source_entity_id = $1 ORDER BY mapping_revision`,
          [entityId],
        )
      ).rows,
    ).toEqual([
      { mapping_revision: 1, mapping_state: "VALIDATED" },
      { mapping_revision: 2, mapping_state: "REVOKED" },
    ]);
  });

  it("an out-of-scope entity is indistinguishable from an absent one", async () => {
    const a = await seedTenant(db.pool);
    const b = await seedTenant(db.pool);
    const entityId = String((await registerInventory(db.pool, a)).subject_id);
    const row = (await registerMapping(db.pool, b, entityId)).row;
    expect(row).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE",
    });
  });

  it("the runtime has no direct relation access to any Unit 8 table", async () => {
    const scope = await seedTenant(db.pool);
    const client = await db.pool.connect();
    try {
      for (const relation of u8.U8_RELATIONS) {
        await client.query("BEGIN");
        await client.query(`SET LOCAL ROLE ${READINESS_RUNTIME}`);
        await client.query(
          "SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true), set_config('app.correlation_id',$3,true)",
          [scope.tenantId, scope.principalId, randomUUID()],
        );
        const failure = await expectFailure(
          client.query(`SELECT 1 FROM ${U8}.${relation} LIMIT 1`),
        );
        expect({ relation, code: failure.code }).toEqual({
          relation,
          code: "42501",
        });
        await client.query("ROLLBACK");
      }
    } finally {
      client.release();
    }
  });
});
