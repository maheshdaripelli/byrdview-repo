import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  AD,
  asScope,
  buildCaptureEnvelope,
  callPort,
  capture,
  captureAndNormalize,
  EV,
  expectFailure,
  HE,
  IN,
  inScope,
  seedScenario,
  startU5Database,
  type U5Database,
  type U5Scenario,
} from "../fixtures/unit5/harness.js";
import * as evidence from "../../packages/modules/evidence-audit/src/unit5/index.js";
import { unit5 as unit5Kit } from "../../packages/testkit/src/index.js";
import {
  unit5U6FunctionRoster,
  signatureOf,
  unit5U6Roles,
} from "../../apps/migration/src/unit5.js";

let db: U5Database;
let s: U5Scenario;
beforeAll(async () => {
  db = await startU5Database("unit5-acl-rls-scope");
  s = await seedScenario(db.pool);
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const asRole = async (role: string, sql: string, params: unknown[] = []) =>
  inScope(
    db.pool,
    role,
    asScope(s.scope),
    async (c) => (await c.query(sql, params)).rows,
  );

describe("U5/U6 negative EXECUTE matrix (§11 item 11, M304/M402 hard negatives, annex §3 items 1-2)", () => {
  it("only the literal grantees and the owner can execute each of the sixteen functions", async () => {
    const others = [
      ...unit5U6Roles,
      "fb_api_runtime",
      "fb_worker_runtime",
      "fb_provider_action_runtime",
      "fb_verification",
      "fb_migration",
    ];
    for (const spec of unit5U6FunctionRoster)
      for (const role of others) {
        const granted = (
          await db.pool.query(
            "SELECT has_function_privilege($1,$2,'EXECUTE') AS g",
            [role, signatureOf(spec)],
          )
        ).rows[0].g;
        expect({ fn: spec.name, role, granted }).toEqual({
          fn: spec.name,
          role,
          granted: role === spec.owner || spec.grantees.includes(role),
        });
      }
  });

  it("delivery, crosswalk registration and publication ports are owner-only; runtimes are denied", async () => {
    for (const [role, sql] of [
      [
        "fb_ingress_runtime",
        `SELECT ${IN}.subscribe_canonical_delivery_v1(NULL)`,
      ],
      [
        "fb_event_ingress_query_runtime",
        `SELECT ${IN}.replay_canonical_delivery_v1(NULL)`,
      ],
      ["fb_ingress_runtime", `SELECT ${IN}.publish_canonical_event_v1(NULL)`],
      [
        "fb_ingress_runtime",
        `SELECT ${IN}.request_canonical_event_publication_v1(NULL)`,
      ],
      [
        "fb_provider_adapter_runtime",
        `SELECT ${AD}.register_provider_crosswalk_v1(NULL)`,
      ],
      [
        "fb_provider_capability_setup_runtime",
        `SELECT ${AD}.register_provider_crosswalk_v1(NULL)`,
      ],
      [
        "fb_provider_adapter_runtime",
        `SELECT ${IN}.capture_raw_ingress_v1(NULL)`,
      ],
      [
        "fb_ingress_runtime",
        `SELECT ${EV}.record_raw_evidence_reference_v1(NULL)`,
      ],
      ["fb_ingress_runtime", `SELECT ${EV}.record_evidence_access_v1(NULL)`],
      [
        "fb_evidence_access_audit_runtime",
        `SELECT ${EV}.record_raw_evidence_reference_v1(NULL)`,
      ],
      [
        "fb_ingress_runtime",
        `SELECT ${AD}.read_provider_entity_crosswalk_binding_v1(NULL)`,
      ],
      [
        "fb_ingress_runtime",
        `SELECT ${HE}.read_provider_connection_lifecycle_fact_v1(NULL)`,
      ],
      [
        "fb_event_ingress_normalization_definer",
        `SELECT ${HE}.read_provider_connection_lifecycle_fact_v1(NULL)`,
      ],
      [
        "fb_provider_adapters_definer",
        `SELECT ${IN}.resolve_and_normalize_ingress_v1(NULL)`,
      ],
      ["fb_api_runtime", `SELECT ${IN}.capture_raw_ingress_v1(NULL)`],
    ] as const) {
      const failure = await expectFailure(asRole(role, sql));
      expect({ role, sql, code: failure.code }).toEqual({
        role,
        sql,
        code: "42501",
      });
    }
  });

  it("the U6 adapters definer can execute U5 capture (M304) as the future M403 handoff", async () => {
    const { row } = await capture(
      db.pool,
      s.scope,
      "adapter-handoff",
      {},
      "fb_provider_adapters_definer",
    );
    expect(row.classification).toBe("SUCCESS");
  });
});

describe("table isolation (§11 items 13-14, annex §3 item 3, N2 Option B)", () => {
  it("runtimes have no table privilege on any U5/U6 relation", async () => {
    for (const [role, table] of [
      ["fb_ingress_runtime", `${IN}.ingress_lineage`],
      ["fb_ingress_runtime", `${IN}.canonical_event_envelope`],
      ["fb_event_ingress_query_runtime", `${IN}.canonical_publication_log`],
      ["fb_evidence_access_audit_runtime", `${EV}.evidence_access_audit`],
      ["fb_provider_capability_setup_runtime", `${HE}.provider_connection`],
      ["fb_provider_adapter_runtime", `${AD}.provider_entity_crosswalk`],
      ["fb_provider_adapter_runtime", `${AD}.adapter_read_cursor`],
      ["fb_ingress_runtime", `${IN}.publication_fault_fixture`],
    ] as const)
      expect(
        (await expectFailure(asRole(role, `SELECT 1 FROM ${table}`))).code,
      ).toBe("42501");
  });

  it("the ingress definer has no evidence-table or U6-table access; U6 definers have no U5 table access", async () => {
    for (const [role, table] of [
      [
        "fb_event_ingress_normalization_definer",
        `${EV}.raw_evidence_reference`,
      ],
      ["fb_event_ingress_normalization_definer", `${EV}.evidence_access_audit`],
      ["fb_event_ingress_normalization_definer", `${EV}.audit_event`],
      [
        "fb_event_ingress_normalization_definer",
        `${AD}.provider_entity_crosswalk`,
      ],
      ["fb_event_ingress_normalization_definer", `${HE}.provider_connection`],
      ["fb_provider_adapters_definer", `${HE}.provider_connection`],
      ["fb_provider_adapters_definer", `${IN}.ingress_lineage`],
      [
        "fb_provider_capability_health_definer",
        `${AD}.provider_entity_crosswalk`,
      ],
      ["fb_evidence_audit_definer", `${IN}.ingress_lineage`],
      [
        "fb_event_ingress_normalization_definer",
        "freebyrd_action_ledger_delivery.canonical_event_outbox",
      ],
    ] as const)
      expect(
        (await expectFailure(asRole(role, `SELECT 1 FROM ${table}`))).code,
      ).toBe("42501");
  });

  it("the health definer can read only the nine N2 provider_connection fields", async () => {
    await asRole(
      "fb_provider_capability_health_definer",
      `SELECT connection_lifecycle, connection_version FROM ${HE}.provider_connection`,
    );
    for (const column of [
      "provider_family_code",
      "credential_reference_id",
      "registration_request_digest",
    ])
      expect(
        (
          await expectFailure(
            asRole(
              "fb_provider_capability_health_definer",
              `SELECT ${column} FROM ${HE}.provider_connection`,
            ),
          )
        ).code,
      ).toBe("42501");
  });
});

describe("setting-only scope context and RLS (§11 item 4)", () => {
  it("request scope must equal the transaction context; missing context fails closed", async () => {
    const other = await seedScenario(db.pool);
    const mismatch = await expectFailure(
      inScope(
        db.pool,
        "fb_ingress_runtime",
        asScope(other.scope),
        async (c, correlationId) =>
          callPort(
            c,
            `${IN}.capture_raw_ingress_v1`,
            `${IN}.fb_u5_raw_ingress_envelope_v1`,
            buildCaptureEnvelope(s.scope, correlationId, "scope-mismatch"),
          ),
      ),
    );
    expect(mismatch.message).toContain("FB_U5_SCOPE_CONTEXT_MISMATCH");
    const client = await db.pool.connect();
    try {
      await client.query("SET SESSION AUTHORIZATION fb_ingress_runtime");
      const missing = await expectFailure(
        callPort(
          client,
          `${IN}.capture_raw_ingress_v1`,
          `${IN}.fb_u5_raw_ingress_envelope_v1`,
          buildCaptureEnvelope(s.scope, randomUUID(), "no-context"),
        ),
      );
      expect(missing.message).not.toBe("");
    } finally {
      await client.query("RESET SESSION AUTHORIZATION");
      client.release();
    }
  });

  it("forced RLS hides another tenant's scoped rows even from the owning definer", async () => {
    const other = await seedScenario(db.pool);
    await captureAndNormalize(db.pool, other, "rls-other");
    const visible = await inScope(
      db.pool,
      "fb_event_ingress_normalization_definer",
      asScope(s.scope),
      async (c) =>
        (
          await c.query(
            `SELECT count(*)::int AS n FROM ${IN}.canonical_event_envelope WHERE tenant_id=$1`,
            [other.scope.tenantId],
          )
        ).rows[0].n,
    );
    expect(visible).toBe(0);
  });

  it("every scoped U5/U6 table has a scope-spine tenant FK (U5-S02)", async () => {
    const scoped = [
      `${IN}.ingress_scope_binding_snapshot`,
      `${IN}.ingress_dedup_key`,
      `${IN}.ingress_scope_resolution`,
      `${IN}.ingress_mapping_revision`,
      `${IN}.canonical_event_envelope`,
      `${IN}.canonical_event_publication_request`,
      `${IN}.canonical_publication_log`,
      `${IN}.canonical_delivery_subscription`,
      `${IN}.canonical_producer_checkpoint`,
      `${EV}.evidence_access_audit`,
      `${HE}.provider_connection`,
      `${HE}.capability_certification`,
      `${HE}.reconciliation_capability`,
      `${HE}.reconciliation_readback`,
    ];
    for (const table of scoped) {
      const fks = (
        await db.pool.query(
          "SELECT confrelid::regclass::text AS target FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f'",
          [table],
        )
      ).rows.map((r) => r.target);
      expect({
        table,
        tenantFk: fks.includes("freebyrd_tenant_location.tenant"),
      }).toEqual({ table, tenantFk: true });
    }
  });
});

describe("evidence-access audit idempotency", () => {
  it("replaying the same access request is DUPLICATE_SUCCESS with exactly one audit row", async () => {
    const { captured } = await captureAndNormalize(db.pool, s, "acl-access");
    const ref = String(captured.row.evidence_reference_id);
    const correlationId = randomUUID();
    const unsigned = {
      contract_name: "freebyrd.u5.evidence-access",
      contract_version: "1",
      request_id: randomUUID(),
      idempotency_key: randomUUID(),
      tenant_id: s.scope.tenantId,
      location_id: s.scope.locationId,
      scope_kind: s.scope.scopeKind,
      principal_ref: s.scope.principalId,
      actor_ref: null,
      correlation_id: correlationId,
      causation_id: null,
      evidence_reference_id: ref,
      purpose_code: "U5_SYNTHETIC_EVIDENCE_AUDIT_TEST",
      requested_redaction_profile_version:
        unit5Kit.U5_SYNTHETIC_REDACTION_PROFILE,
      requested_disclosure: "REDACTED_REFERENCE_ONLY" as const,
      access_result: "RECORDED" as const,
      reason_code: "SYNTHETIC_AUDIT_TEST",
    };
    const request = {
      ...unsigned,
      request_digest: evidence.evidenceAccessDigest(unsigned),
    };
    const call = () =>
      inScope(
        db.pool,
        "fb_evidence_access_audit_runtime",
        asScope(s.scope, correlationId),
        async (c) =>
          (
            await callPort(
              c,
              `${EV}.record_evidence_access_v1`,
              `${EV}.fb_u5_evidence_access_request_v1`,
              request,
            )
          )[0]!,
      );
    const first = await call();
    expect(first.access_result).toBe("RECORDED");
    expect(first.classification).toBe("SUCCESS");
    const second = await call();
    expect(second.classification).toBe("DUPLICATE_SUCCESS");
    expect(second.evidence_access_audit_id).toBe(
      first.evidence_access_audit_id,
    );
    const n = (
      await db.pool.query(
        `SELECT count(*)::int AS n FROM ${EV}.evidence_access_audit WHERE evidence_reference_id=$1`,
        [ref],
      )
    ).rows[0].n;
    expect(n).toBe(1);
  });
});
