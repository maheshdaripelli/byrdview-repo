import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  AD,
  addHealthObservation,
  M403_DIRECT_DML_PROBES,
  seedCapabilityRevocation,
  asScope,
  buildReadback,
  buildRegistryFact,
  buildU4Fact,
  count,
  expectFailure,
  HE,
  inScope,
  LOCAL_ADAPTER,
  readbackPort,
  readRegistryFact,
  readU4Fact,
  recordReadback,
  registryFactPort,
  revokeConnection,
  seedCapabilityFacts,
  seedM403Scenario,
  setConnectionLifecycleFixture,
  startU6M403Database,
  toRecordJson,
  u4FactPort,
  U4_DEFINER,
  VERIFICATION_RUNTIME,
  type U6M403Database,
  type U6M403Scenario,
} from "../fixtures/unit6/m403-harness.js";
import * as adapters from "../../packages/modules/provider-adapters/src/unit6/index.js";
import * as health from "../../packages/modules/provider-capability-health/src/unit6/index.js";
import { unit6 as kit6 } from "../../packages/testkit/src/index.js";

let db: U6M403Database;
beforeAll(async () => {
  db = await startU6M403Database("unit6-m403-readback-capability-fact");
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const readbackRows = (s: U6M403Scenario) =>
  count(
    db.pool,
    `SELECT 1 FROM ${HE}.reconciliation_readback WHERE tenant_id = $1`,
    [s.scope.tenantId],
  );
const audits = (objectId: unknown) =>
  count(
    db.pool,
    "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE object_id = $1",
    [objectId],
  );
/** Row counts of every U6, U5, U4 and audit relation: proves a call wrote nothing anywhere. */
const worldCount = async (): Promise<Record<string, number>> =>
  Object.fromEntries(
    (
      await db.pool.query(
        `SELECT n.nspname || '.' || c.relname AS rel FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relkind = 'r' AND n.nspname IN ('freebyrd_provider_adapters','freebyrd_provider_capability_health',
           'freebyrd_event_ingress_normalization','freebyrd_action_ledger_delivery','freebyrd_evidence_audit') ORDER BY 1`,
      )
    ).rows.map((r) => [r.rel as string, 0]),
  );
const snapshot = async () => {
  const out = await worldCount();
  for (const rel of Object.keys(out))
    out[rel] = await count(db.pool, `SELECT 1 FROM ${rel}`);
  return out;
};

describe("§8.3 record_reconciliation_readback_v1", () => {
  it("each exactly-one related reference kind records one immutable row and one audit; replay returns it", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    const refs: Array<Partial<health.U6ReconciliationReadbackRequestV1>> = [
      {
        related_ingress_ref: randomUUID(),
        related_ingress_digest: kit6.u6SyntheticDigest("i"),
      },
      {
        related_ingress_ref: null,
        related_ingress_digest: null,
        related_action_ref: randomUUID(),
        related_action_digest: kit6.u6SyntheticDigest("a"),
      },
      {
        related_ingress_ref: null,
        related_ingress_digest: null,
        related_source_observation_ref: randomUUID(),
        related_source_observation_digest: kit6.u6SyntheticDigest("o"),
      },
    ];
    for (const ref of refs) {
      const { row, request } = await recordReadback(db.pool, s, facts, ref);
      expect(row).toMatchObject({
        request_id: request.request_id,
        readback_outcome: "FOUND",
        classification: "SUCCESS",
        reason_code: "U6_READBACK_FOUND",
      });
      const recorded = String(
        (
          await db.pool.query(
            `SELECT to_char(recorded_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS t
             FROM ${HE}.reconciliation_readback WHERE reconciliation_readback_id = $1`,
            [row.reconciliation_readback_id],
          )
        ).rows[0].t,
      );
      expect(row.readback_record_digest).toEqual(
        health.reconciliationReadbackRecordDigest({
          request_id: request.request_id,
          reconciliation_readback_id: String(row.reconciliation_readback_id),
          readback_outcome: "FOUND",
          classification: "SUCCESS",
          reason_code: "U6_READBACK_FOUND",
          recorded_at_utc: recorded,
        }),
      );
      expect(await audits(row.reconciliation_readback_id)).toBe(1);
      const replay = await inScope(
        db.pool,
        VERIFICATION_RUNTIME,
        asScope(s.scope, request.correlation_id),
        async (c) => (await readbackPort(c, request))[0]!,
      );
      expect(replay).toEqual(row);
      expect(await audits(row.reconciliation_readback_id)).toBe(1);
    }
    expect(await readbackRows(s)).toBe(3);
    // Immutable: no role but the table owner holds UPDATE/DELETE; the owner definer itself cannot rewrite.
    const rewrite = await expectFailure(
      inScope(
        db.pool,
        "fb_provider_capability_health_definer",
        asScope(s.scope),
        (c) => c.query(M403_DIRECT_DML_PROBES.readbackRewrite),
      ),
    );
    expect(rewrite.message).toMatch(/permission denied/);
  });

  it("FOUND, NOT_FOUND, UNAVAILABLE, STALE, CONTRADICTORY and UNKNOWN keep their exact outcome and change nothing else", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    const before = await snapshot();
    for (const outcome of health.U6_READBACK_OUTCOMES) {
      const { row } = await recordReadback(db.pool, s, facts, {
        readback_outcome: outcome,
      });
      expect(row).toMatchObject({
        readback_outcome: outcome,
        classification: outcome === "FOUND" ? "SUCCESS" : "RESTRICTED",
        reason_code: `U6_READBACK_${outcome}`,
      });
    }
    const after = await snapshot();
    // Only the readback relation and the audit chain grew; no U4 state, U5 event, cursor, case or closure changed.
    const changed = Object.keys(after).filter(
      (rel) => after[rel] !== before[rel],
    );
    expect(changed.sort()).toEqual(
      [
        "freebyrd_evidence_audit.audit_event",
        `${HE}.reconciliation_readback`,
      ].sort(),
    );
    expect(
      after[`${HE}.reconciliation_readback`]! -
        before[`${HE}.reconciliation_readback`]!,
    ).toBe(6);
  });

  it("two/no references, digest-pair mismatch, invalid outcome, bad digest or changed digest reject before any write", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    const attempt = (
      overrides: Partial<health.U6ReconciliationReadbackRequestV1>,
      resign = true,
    ) =>
      expectFailure(
        inScope(
          db.pool,
          VERIFICATION_RUNTIME,
          asScope(s.scope),
          async (c, correlationId) => {
            const r = buildReadback(s, correlationId, facts);
            const changed = { ...r, ...overrides };
            if (resign)
              changed.request_digest =
                health.reconciliationReadbackRequestDigest(changed);
            return readbackPort(c, changed);
          },
        ),
      );
    expect(
      (
        await attempt({
          related_action_ref: randomUUID(),
          related_action_digest: kit6.u6SyntheticDigest("a"),
        })
      ).message,
    ).toBe("FB_U6_READBACK_RELATED_REFERENCE_INVALID");
    expect(
      (
        await attempt({
          related_ingress_ref: null,
          related_ingress_digest: null,
        })
      ).message,
    ).toBe("FB_U6_READBACK_RELATED_REFERENCE_INVALID");
    expect((await attempt({ related_ingress_digest: null })).message).toBe(
      "FB_U6_READBACK_RELATED_REFERENCE_INVALID",
    );
    expect(
      (
        await attempt({
          readback_outcome: "SETTLED" as health.U6ReadbackOutcome,
        })
      ).message,
    ).toBe("FB_U6_REQUEST_INVALID");
    expect((await attempt({ result_digest: Buffer.alloc(8) })).message).toBe(
      "FB_U6_REQUEST_INVALID",
    );
    expect(
      (
        await attempt(
          { request_digest: kit6.u6SyntheticDigest("forged") },
          false,
        )
      ).message,
    ).toBe("FB_U6_REQUEST_DIGEST_MISMATCH");
    expect((await attempt({ principal_ref: randomUUID() })).message).toBe(
      "FB_U6_SCOPE_CONTEXT_MISMATCH",
    );
    expect((await attempt({ contract_version: "2" })).message).toBe(
      "FB_U6_CONTRACT_UNSUPPORTED",
    );
    const { request } = await recordReadback(db.pool, s, facts);
    const changed = {
      ...request,
      evidence_digest: kit6.u6SyntheticDigest("changed"),
    };
    changed.request_digest =
      health.reconciliationReadbackRequestDigest(changed);
    const conflict = await expectFailure(
      inScope(
        db.pool,
        VERIFICATION_RUNTIME,
        asScope(s.scope, request.correlation_id),
        (c) => readbackPort(c, changed),
      ),
    );
    expect(conflict.message).toBe("FB_U6_IDEMPOTENCY_CONFLICT");
    expect(await readbackRows(s)).toBe(1);
  });

  it("cross-scope, wrong capability contract/version, stale/missing/invalid facts restrict with no row or audit", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    const other = await seedM403Scenario(db.pool);
    const otherFacts = await seedCapabilityFacts(db.pool, other);
    const cases: Array<
      [Partial<health.U6ReconciliationReadbackRequestV1>, string, typeof facts?]
    > = [
      [
        { readback_contract_name: "freebyrd.u6.other-readback" },
        "U6_RECONCILIATION_CAPABILITY_UNAVAILABLE",
      ],
      [
        { readback_contract_version: "2" },
        "U6_RECONCILIATION_CAPABILITY_UNAVAILABLE",
      ],
      [
        { capability_manifest_digest: kit6.u6SyntheticDigest("x") },
        "U6_RECONCILIATION_CAPABILITY_UNAVAILABLE",
      ],
      [
        { reconciliation_capability_id: randomUUID() },
        "U6_RECONCILIATION_CAPABILITY_UNAVAILABLE",
      ],
      [{}, "U6_RECONCILIATION_CAPABILITY_UNAVAILABLE", otherFacts],
      [
        { expected_capability_version: 2 },
        "U6_RECONCILIATION_CAPABILITY_VERSION_MISMATCH",
      ],
      [
        { local_fixture_digest: kit6.u6SyntheticDigest("x") },
        "U6_LOCAL_FIXTURE_MISMATCH",
      ],
      [
        { observed_at_utc: new Date(Date.now() - 3_600_000) },
        "U6_READBACK_FACT_STALE",
      ],
      [
        { freshness_deadline_utc: new Date(Date.now() - 1_000) },
        "U6_READBACK_FACT_STALE",
      ],
      [
        { observed_at_utc: new Date(Date.now() + 60_000) },
        "U6_READBACK_FACT_STALE",
      ],
      [
        { expected_connection_digest: kit6.u6SyntheticDigest("x") },
        "U6_CONNECTION_DIGEST_MISMATCH",
      ],
      [
        {
          provider_connection_id: other.connection.providerConnectionId,
          expected_connection_digest: other.connection.connectionDigest,
        },
        "U6_CONNECTION_NOT_FOUND_OR_OUT_OF_SCOPE",
      ],
    ];
    for (const [overrides, reason, useFacts] of cases) {
      const { row } = await recordReadback(
        db.pool,
        s,
        useFacts ?? facts,
        overrides,
      );
      expect({
        reason,
        got: [
          row.classification,
          row.reason_code,
          row.reconciliation_readback_id,
        ],
      }).toEqual({
        reason,
        got: ["RESTRICTED", reason, null],
      });
    }
    const revokedCapability = await seedCapabilityFacts(db.pool, s, {
      capabilityState: "REVOKED",
    });
    expect(
      (await recordReadback(db.pool, s, revokedCapability)).row.reason_code,
    ).toBe("U6_RECONCILIATION_CAPABILITY_UNAVAILABLE");
    await revokeConnection(db.pool, s.scope, s.connection);
    expect((await recordReadback(db.pool, s, facts)).row.reason_code).toBe(
      "U6_PROVIDER_CONNECTION_REVOKED",
    );
    expect(await readbackRows(s)).toBe(0);
    expect(
      await count(
        db.pool,
        "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE event_type = 'U6_RECONCILIATION_READBACK_RECORDED' AND tenant_id = $1",
        [s.scope.tenantId],
      ),
    ).toBe(0);
  });

  it("only fb_verification may call it; the caller has no relation write path", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    for (const role of [
      "fb_provider_adapter_runtime",
      "fb_provider_capability_setup_runtime",
      U4_DEFINER,
      "fb_ingress_runtime",
    ])
      expect(
        (await expectFailure(recordReadback(db.pool, s, facts, {}, role)))
          .message,
      ).toMatch(/permission denied/);
    const direct = await expectFailure(
      inScope(db.pool, VERIFICATION_RUNTIME, asScope(s.scope), (c) =>
        c.query(M403_DIRECT_DML_PROBES.readbackInsert),
      ),
    );
    expect(direct.message).toMatch(/permission denied/);
  });
});

describe("§8.4 read_u4_restrictive_capability_fact_v1", () => {
  it("LOCAL_CAPABILITY_ELIGIBLE only when every server-derived fact holds; writes nothing and appends no audit", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    const before = await snapshot();
    const { row, request } = await readU4Fact(db.pool, s, facts);
    expect(await snapshot()).toEqual(before);
    expect(row).toMatchObject({
      request_id: request.request_id,
      action_id: request.action_id,
      action_intent_digest: request.action_intent_digest,
      provider_connection_id: s.connection.providerConnectionId,
      capability_manifest_id: facts.manifestId,
      capability_descriptor_digest: facts.descriptorDigest,
      capability_certification_id: facts.certificationId,
      certification_evidence_digest: facts.certificationEvidence,
      capability_health_observation_id: facts.healthObservationId,
      reconciliation_readback_id: null,
      fact_class: "LOCAL_CAPABILITY_ELIGIBLE",
      reason_code: "U6_LOCAL_CAPABILITY_ELIGIBLE",
    });
    expect(row.connection_lifecycle_fact_digest).toHaveLength(32);
    expect(row.adapter_registry_fact_digest).toHaveLength(32);
    // With an exact FOUND readback the readback reference is returned too.
    const { row: readback, request: rb } = await recordReadback(
      db.pool,
      s,
      facts,
    );
    const withReadback = await readU4Fact(db.pool, s, facts, {
      reconciliation_readback_id: String(readback.reconciliation_readback_id),
      readback_result_digest: rb.result_digest,
    });
    expect(withReadback.row).toMatchObject({
      fact_class: "LOCAL_CAPABILITY_ELIGIBLE",
      reconciliation_readback_id: readback.reconciliation_readback_id,
      readback_result_digest: rb.result_digest,
    });
    // Result digest is server-derived over the exact returned facts (timestamps read as canonical text in-query).
    const exact = await inScope(
      db.pool,
      U4_DEFINER,
      asScope(s.scope),
      async (c, correlationId) => {
        const r = buildU4Fact(s, correlationId, facts);
        return (
          await c.query(
            `SELECT f.*, to_char(f.server_read_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS read_text,
             to_char(f.freshness_deadline_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS fresh_text
           FROM ${HE}.read_u4_restrictive_capability_fact_v1(
             jsonb_populate_record(NULL::${HE}.fb_u6_u4_capability_fact_read_request_v1, $1::jsonb)) f`,
            [JSON.stringify(toRecordJson(r))],
          )
        ).rows[0];
      },
    );
    expect(exact.result_digest).toEqual(
      health.u4CapabilityFactResultDigest({
        ...exact,
        server_read_at_utc: exact.read_text,
        freshness_deadline_utc: exact.fresh_text,
      }),
    );
  });

  it("BLOCKED/UNKNOWN for every missing, mismatched, stale, revoked, unsupported or cross-scope fact", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    const other = await seedM403Scenario(db.pool);
    const otherFacts = await seedCapabilityFacts(db.pool, other);
    const expectFact = async (
      label: string,
      overrides: Partial<health.U6U4CapabilityFactReadRequestV1>,
      cls: string,
      reason: string,
      useFacts = facts,
      scenario = s,
    ) => {
      const { row } = await readU4Fact(db.pool, scenario, useFacts, overrides);
      expect({ label, got: [row.fact_class, row.reason_code] }).toEqual({
        label,
        got: [cls, reason],
      });
      // Restrictive results carry no optional fact reference.
      expect({
        label,
        refs: [
          row.capability_manifest_id,
          row.capability_certification_id,
          row.capability_health_observation_id,
          row.reconciliation_readback_id,
          row.freshness_deadline_utc,
        ],
      }).toEqual({ label, refs: [null, null, null, null, null] });
    };
    await expectFact(
      "n2-digest",
      { expected_connection_digest: kit6.u6SyntheticDigest("x") },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "n2-version",
      { expected_connection_version: 9 },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "registry-substitution",
      {
        expected_adapter_registry_id:
          kit6.U6_FIXTURE_ADAPTERS.NULL_READ_ADAPTER,
      },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "impl-digest",
      { expected_adapter_implementation_digest: kit6.u6SyntheticDigest("x") },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "generic-reference",
      { u6_capability_reference_id: randomUUID() },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "wrong-target",
      { target_digest: kit6.u6SyntheticDigest("generic-target") },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "certification-digest",
      { certification_evidence_digest: kit6.u6SyntheticDigest("x") },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "profile",
      { local_profile_code: "U6_OTHER_PROFILE" },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNSUPPORTED",
    );
    await expectFact(
      "profile-digest",
      { local_profile_digest: kit6.u6SyntheticDigest("x") },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNSUPPORTED",
    );
    await expectFact(
      "required-freshness",
      { required_freshness_deadline_utc: new Date(Date.now() + 7_200_000) },
      "BLOCKED",
      "U6_CAPABILITY_FACT_STALE",
    );
    await expectFact(
      "missing-readback",
      {
        reconciliation_readback_id: randomUUID(),
        readback_result_digest: kit6.u6SyntheticDigest("x"),
      },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await expectFact(
      "cross-scope",
      {
        provider_connection_id: other.connection.providerConnectionId,
        expected_connection_digest: other.connection.connectionDigest,
      },
      "BLOCKED",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
      otherFacts,
    );
    for (const [outcome, reason, cls] of [
      ["NOT_FOUND", "U6_CAPABILITY_FACT_UNAVAILABLE", "BLOCKED"],
      ["STALE", "U6_CAPABILITY_FACT_STALE", "BLOCKED"],
      ["CONTRADICTORY", "U6_CAPABILITY_FACT_UNAVAILABLE", "BLOCKED"],
      ["UNAVAILABLE", "U6_CAPABILITY_FACT_UNAVAILABLE", "BLOCKED"],
      ["UNKNOWN", "U6_CAPABILITY_FACT_UNAVAILABLE", "UNKNOWN"],
    ] as const) {
      const { row: rb, request } = await recordReadback(db.pool, s, facts, {
        readback_outcome: outcome,
      });
      await expectFact(
        `readback-${outcome}`,
        {
          reconciliation_readback_id: String(rb.reconciliation_readback_id),
          readback_result_digest: request.result_digest,
        },
        cls,
        reason,
      );
    }
    // Certification facts.
    for (const [status, cls, reason] of [
      ["EXPIRED", "BLOCKED", "U6_CAPABILITY_FACT_STALE"],
      ["REVOKED", "BLOCKED", "U6_CAPABILITY_FACT_REVOKED"],
      ["UNSUPPORTED", "BLOCKED", "U6_CAPABILITY_FACT_UNSUPPORTED"],
      ["UNKNOWN", "UNKNOWN", "U6_CAPABILITY_FACT_UNAVAILABLE"],
    ] as const) {
      const f = await seedCapabilityFacts(db.pool, s, {
        certificationStatus: status,
      });
      await expectFact(`certification-${status}`, {}, cls, reason, f);
    }
    await expectFact(
      "certification-expired-time",
      {},
      "BLOCKED",
      "U6_CAPABILITY_FACT_STALE",
      await seedCapabilityFacts(db.pool, s, {
        certificationExpiresInSeconds: 1,
      }).then(async (f) => {
        await new Promise((r) => setTimeout(r, 1_200));
        return f;
      }),
    );
    await expectFact(
      "manifest-revoked",
      {},
      "BLOCKED",
      "U6_CAPABILITY_FACT_REVOKED",
      await seedCapabilityFacts(db.pool, s, { manifestState: "REVOKED" }),
    );
    // Health facts: the latest observation decides.
    for (const [state, cls, reason] of [
      ["DEGRADED", "BLOCKED", "U6_CAPABILITY_FACT_UNAVAILABLE"],
      ["UNAVAILABLE", "BLOCKED", "U6_CAPABILITY_FACT_UNAVAILABLE"],
      ["STALE", "BLOCKED", "U6_CAPABILITY_FACT_STALE"],
      ["UNKNOWN", "UNKNOWN", "U6_CAPABILITY_FACT_UNAVAILABLE"],
    ] as const) {
      const f = await seedCapabilityFacts(db.pool, s);
      await addHealthObservation(db.pool, s, f, state, 3600);
      await expectFact(`health-${state}`, {}, cls, reason, f);
    }
    const lapsed = await seedCapabilityFacts(db.pool, s, {
      healthFreshSeconds: 1,
    });
    await new Promise((r) => setTimeout(r, 1_200));
    await expectFact(
      "health-lapsed",
      {},
      "BLOCKED",
      "U6_CAPABILITY_FACT_STALE",
      lapsed,
    );
    // Capability revocation recorded for the manifest/connection.
    const revokedCap = await seedCapabilityFacts(db.pool, s);
    await seedCapabilityRevocation(db.pool, s, revokedCap.manifestId);
    await expectFact(
      "capability-revocation",
      {},
      "BLOCKED",
      "U6_CAPABILITY_FACT_REVOKED",
      revokedCap,
    );
    // Connection lifecycle last: suspended is UNKNOWN; revoked is BLOCKED/REVOKED.
    await setConnectionLifecycleFixture(
      db.pool,
      s.scope,
      s.connection,
      "SUSPENDED",
    );
    await expectFact(
      "connection-suspended",
      {},
      "UNKNOWN",
      "U6_CAPABILITY_FACT_UNAVAILABLE",
    );
    await revokeConnection(db.pool, s.scope, s.connection);
    await expectFact(
      "connection-revoked",
      {},
      "BLOCKED",
      "U6_CAPABILITY_FACT_REVOKED",
    );
  });

  it("only the U4 definer may call it, and no U4 function references the U6 fact port (local U4 path stays no-U6)", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    for (const role of [
      "fb_provider_action_runtime",
      "fb_worker_runtime",
      VERIFICATION_RUNTIME,
      "fb_provider_adapter_runtime",
      "fb_provider_capability_setup_runtime",
    ])
      expect(
        (await expectFailure(readU4Fact(db.pool, s, facts, {}, role))).message,
      ).toMatch(/permission denied/);
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'freebyrd_action_ledger_delivery' AND p.prosrc LIKE '%read_u4_restrictive_capability_fact_v1%'`,
      ),
    ).toBe(0);
    // The U4 definer gets namespace/type/function usage only: no U6 relation privilege.
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relkind = 'r' AND n.nspname IN ('freebyrd_provider_capability_health','freebyrd_provider_adapters')
           AND (has_table_privilege('${U4_DEFINER}', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
             OR has_any_column_privilege('${U4_DEFINER}', c.oid, 'SELECT,INSERT,UPDATE'))`,
      ),
    ).toBe(0);
    // A caller-assembled request digest without the matching fields cannot pass.
    const forged = await expectFailure(
      inScope(
        db.pool,
        U4_DEFINER,
        asScope(s.scope),
        async (c, correlationId) => {
          const r = buildU4Fact(s, correlationId, facts);
          return u4FactPort(c, {
            ...r,
            request_digest: kit6.u6SyntheticDigest("forged"),
          });
        },
      ),
    );
    expect(forged.message).toBe("FB_U6_REQUEST_DIGEST_MISMATCH");
  });
});

describe("§8.5 read_adapter_registry_fact_v1", () => {
  it("CURRENT_LOCAL_SYNTHETIC only for the persisted LOCAL identity, REGISTERED state and exact digest; else UNKNOWN", async () => {
    const s = await seedM403Scenario(db.pool);
    const before = await snapshot();
    const current = await readRegistryFact(db.pool, s.scope);
    expect(current).toMatchObject({
      adapter_registry_id: LOCAL_ADAPTER,
      adapter_code: "LOCAL_SYNTHETIC_READ_ADAPTER",
      adapter_class: "LOCAL_SYNTHETIC_READ_ADAPTER",
      registry_state: "REGISTERED",
      registry_fact_class: "CURRENT_LOCAL_SYNTHETIC",
      reason_code: "U6_ADAPTER_REGISTRY_CURRENT_LOCAL_SYNTHETIC",
    });
    expect(current.registry_fact_digest).toHaveLength(32);
    expect(
      await readRegistryFact(db.pool, s.scope, {
        adapter_registry_id: kit6.U6_FIXTURE_ADAPTERS.NULL_READ_ADAPTER,
      }),
    ).toMatchObject({
      registry_fact_class: "UNKNOWN",
      reason_code: "U6_ADAPTER_REGISTRY_NOT_LOCAL_SYNTHETIC",
    });
    expect(
      await readRegistryFact(db.pool, s.scope, {
        adapter_registry_id: randomUUID(),
      }),
    ).toMatchObject({
      registry_fact_class: "UNKNOWN",
      reason_code: "U6_ADAPTER_REGISTRY_NOT_FOUND",
      adapter_code: null,
      implementation_digest: null,
    });
    expect(
      await readRegistryFact(db.pool, s.scope, {
        expected_implementation_digest: kit6.u6SyntheticDigest("x"),
      }),
    ).toMatchObject({
      registry_fact_class: "UNKNOWN",
      reason_code: "U6_ADAPTER_IMPLEMENTATION_DIGEST_MISMATCH",
    });
    // A persisted REVOKED identity cannot exist: M401's static-identity check forbids it.
    const revoke = await expectFailure(
      db.pool.query(M403_DIRECT_DML_PROBES.registryRevoke),
    );
    expect(revoke.message).toMatch(/adapter_registry_static_local_identity/);
    expect(await snapshot()).toEqual(before);
  });

  it("context mismatch, digest-length failure and a forged request digest reject; every other role is denied", async () => {
    const s = await seedM403Scenario(db.pool);
    const attempt = (overrides: Record<string, unknown>, resign = true) =>
      expectFailure(
        inScope(
          db.pool,
          "fb_provider_capability_health_definer",
          asScope(s.scope),
          async (c, correlationId) => {
            const r = {
              ...buildRegistryFact(s.scope, correlationId),
              ...overrides,
            } as ReturnType<typeof buildRegistryFact>;
            if (resign) {
              const { request_digest: _ignored, ...rest } = r;
              void _ignored;
              r.request_digest = adapters.registryFactReadRequestDigest(rest);
            }
            return registryFactPort(c, r);
          },
        ),
      );
    expect((await attempt({ principal_id: randomUUID() })).message).toBe(
      "FB_U6_SCOPE_CONTEXT_MISMATCH",
    );
    expect(
      (await attempt({ expected_implementation_digest: Buffer.alloc(4) }))
        .message,
    ).toBe("FB_U6_REQUEST_INVALID");
    expect(
      (
        await attempt(
          { request_digest: kit6.u6SyntheticDigest("forged") },
          false,
        )
      ).message,
    ).toBe("FB_U6_REQUEST_DIGEST_MISMATCH");
    expect(
      (await attempt({ contract_name: "freebyrd.u6.other" })).message,
    ).toBe("FB_U6_CONTRACT_UNSUPPORTED");
    for (const role of [
      "fb_provider_adapter_runtime",
      "fb_provider_capability_setup_runtime",
      VERIFICATION_RUNTIME,
      U4_DEFINER,
      "fb_ingress_runtime",
      "fb_event_ingress_normalization_definer",
      "fb_api_runtime",
    ])
      expect(
        (await expectFailure(readRegistryFact(db.pool, s.scope, {}, role)))
          .message,
      ).toMatch(/permission denied/);
    // The health definer itself has no adapter_registry relation path.
    const direct = await expectFailure(
      inScope(
        db.pool,
        "fb_provider_capability_health_definer",
        asScope(s.scope),
        (c) => c.query(`SELECT 1 FROM ${AD}.adapter_registry`),
      ),
    );
    expect(direct.message).toMatch(/permission denied/);
  });

  it("an eligible U4 fact is derived through N2 plus this port: its registry digest equals a registry read keyed by N2's registry", async () => {
    const s = await seedM403Scenario(db.pool);
    const facts = await seedCapabilityFacts(db.pool, s);
    const { row } = await readU4Fact(db.pool, s, facts);
    expect(row.fact_class).toBe("LOCAL_CAPABILITY_ELIGIBLE");
    // A caller-selected registry different from N2's never reaches the registry port (BLOCKED, no registry digest).
    const substituted = await readU4Fact(db.pool, s, facts, {
      expected_adapter_registry_id: randomUUID(),
    });
    expect(substituted.row).toMatchObject({
      fact_class: "BLOCKED",
      adapter_registry_fact_digest: null,
    });
    // No cross-module relation access in either direction.
    expect(
      (
        await db.pool.query(
          `SELECT has_table_privilege('fb_provider_capability_health_definer','${AD}.adapter_registry','SELECT') AS h,
                  has_table_privilege('fb_provider_adapters_definer','${HE}.provider_connection','SELECT') AS a`,
        )
      ).rows[0],
    ).toEqual({ h: false, a: false });
  });
});
