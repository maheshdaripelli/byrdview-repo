import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { unit8 as u8 } from "../../packages/modules/migration-readiness/src/index.js";
import {
  advanceRun,
  callPort,
  count,
  driveRunTo,
  expectFailure,
  READINESS_RUNTIME,
  seedRehearsal,
  seedTenant,
  startU8Database,
  U8,
  u8One,
  withCorrelation,
  type PortRow,
  type Rehearsal,
  type U8Database,
} from "../fixtures/unit8/harness.js";
import * as kit8 from "../fixtures/unit8/kit.js";
import { seedTargetStatus, unseededRef } from "../fixtures/unit8/target.js";

/**
 * Unit 8 rehearsal/checkpoint proof (work order §5.3, §7.2): the positive fixture-only CONFIRMED path and every closed
 * restrictive target outcome, each atomically appending a gap and BLOCKing with no target write or retry; run edges;
 * cursor/sequence/mapping fences; replay/conflict; reconciliation gating. Catalog-level negatives (absent registry,
 * revoked reader ACL, missing reader) run inside a rolled-back transaction of the disposable database.
 */
let db: U8Database;
beforeAll(async () => {
  db = await startU8Database();
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

/** A run in BACKFILLING with one PENDING checkpoint at sequence 1. */
async function openCheckpoint(r: Rehearsal) {
  const version = await driveRunTo(db.pool, r, "BACKFILLING");
  const position = kit8.checkpointPosition(r.runId, 1, r.mappingSetDigest);
  const opened = await u8One(
    db.pool,
    READINESS_RUNTIME,
    r.scope,
    "advance_rehearsal_checkpoint_v1",
    (cid) => kit8.buildCheckpointOpen(r.scope, cid, r.runId, version, position),
  );
  expect(opened).toMatchObject({
    classification: "SUCCESS",
    state: "PENDING",
    reason_code: "U8_CHECKPOINT_OPENED",
  });
  return { version, position, checkpointId: String(opened.subject_id) };
}

async function apply(
  r: Rehearsal,
  cp: Awaited<ReturnType<typeof openCheckpoint>>,
  ref: u8.U8TargetRehearsalEvidenceRefV1,
) {
  return u8One(
    db.pool,
    READINESS_RUNTIME,
    r.scope,
    "advance_rehearsal_checkpoint_v1",
    (cid) =>
      kit8.buildCheckpointApply(
        r.scope,
        cid,
        r.runId,
        cp.version,
        cp.checkpointId,
        1,
        cp.position,
        ref,
      ),
  );
}

async function gaps(checkpointId: string) {
  return (
    await db.pool.query(
      `SELECT gap_kind, severity, reason_code FROM ${U8}.migration_gap WHERE checkpoint_id = $1`,
      [checkpointId],
    )
  ).rows;
}

async function expectBlocked(
  row: PortRow,
  checkpointId: string,
  reason: u8.U8TargetReasonCode,
) {
  expect(row).toMatchObject({
    subject_id: checkpointId,
    classification: "BLOCKED",
    state: "BLOCKED",
    reason_code: reason,
  });
  expect(await gaps(checkpointId)).toEqual([
    { gap_kind: "TARGET", severity: "BLOCKING", reason_code: reason },
  ]);
  const cp = (
    await db.pool.query(
      `SELECT checkpoint_state, blocked_reason_code, target_evidence_digest FROM ${U8}.migration_checkpoint WHERE checkpoint_id = $1`,
      [checkpointId],
    )
  ).rows[0];
  expect(cp).toMatchObject({
    checkpoint_state: "BLOCKED",
    blocked_reason_code: reason,
    target_evidence_digest: null,
  });
}

describe("positive path: exact fresh CONFIRMED fixture-only target evidence", () => {
  it("applies the checkpoint, records target evidence, and writes nothing to the target status", async () => {
    const scope = await seedTenant(db.pool, true);
    const r = await seedRehearsal(db.pool, scope);
    const cp = await openCheckpoint(r);
    const target = await seedTargetStatus(
      db.pool,
      scope,
      1,
      r.mappingSetDigest,
    );
    const before = (
      await db.pool.query(
        `SELECT * FROM ${U8}.synthetic_rehearsal_target_status ORDER BY target_response_id`,
      )
    ).rows;
    const row = await apply(r, cp, target.ref);
    expect(row).toMatchObject({
      subject_id: cp.checkpointId,
      classification: "SUCCESS",
      state: "APPLIED",
      reason_code: "U8_CHECKPOINT_APPLIED",
    });
    expect(await gaps(cp.checkpointId)).toEqual([]);
    expect(
      (
        await db.pool.query(
          `SELECT * FROM ${U8}.synthetic_rehearsal_target_status ORDER BY target_response_id`,
        )
      ).rows,
    ).toEqual(before);
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${U8}.migration_checkpoint WHERE checkpoint_id = $1 AND target_evidence_digest IS NOT NULL`,
        [cp.checkpointId],
      ),
    ).toBe(1);
  });

  it("the same key/digest replays the original result; a changed digest conflicts", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    const cp = await openCheckpoint(r);
    const target = await seedTargetStatus(
      db.pool,
      scope,
      1,
      r.mappingSetDigest,
    );
    const correlation = randomUUID();
    const request = kit8.buildCheckpointApply(
      scope,
      correlation,
      r.runId,
      cp.version,
      cp.checkpointId,
      1,
      cp.position,
      target.ref,
    );
    const first = await withCorrelation(correlation, () =>
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "advance_rehearsal_checkpoint_v1",
        () => request,
      ),
    );
    const replay = await withCorrelation(correlation, () =>
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "advance_rehearsal_checkpoint_v1",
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
          "advance_rehearsal_checkpoint_v1",
          () =>
            kit8.sign("fb_u8_checkpoint_advance_request_v1", {
              ...request,
              request_digest: undefined,
              gap_set_digest: kit8.u8SyntheticDigest("x"),
            }),
        ),
      ),
    );
    expect(changed.message).toBe("FB_U8_IDEMPOTENCY_CONFLICT");
  });
});

describe("every closed restrictive target outcome appends a gap and BLOCKs atomically (§5.3)", () => {
  const cases: [
    string,
    (r: Rehearsal) => Promise<u8.U8TargetRehearsalEvidenceRefV1>,
    u8.U8TargetReasonCode,
  ][] = [
    [
      "status UNKNOWN",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            status: "UNKNOWN",
          })
        ).ref,
      "U8_TARGET_STATUS_UNKNOWN",
    ],
    [
      "status REJECTED",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            status: "REJECTED",
          })
        ).ref,
      "U8_TARGET_STATUS_REJECTED",
    ],
    [
      "status REVOKED",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            status: "REVOKED",
          })
        ).ref,
      "U8_TARGET_STATUS_REVOKED",
    ],
    [
      "stale CONFIRMED",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            verifiedAt: new Date(Date.now() - 2 * 3_600_000),
          })
        ).ref,
      "U8_TARGET_STATUS_STALE",
    ],
    [
      "future CONFIRMED",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            verifiedAt: new Date(Date.now() + 3_600_000),
          })
        ).ref,
      "U8_TARGET_STATUS_STALE",
    ],
    [
      "absent response",
      async (r) => unseededRef(r.scope, 1, r.mappingSetDigest),
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "response digest mismatch",
      async (r) => ({
        ...(await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest))
          .ref,
        target_response_digest: kit8.u8SyntheticDigest("other"),
      }),
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "sequence mismatch (locator)",
      async (r) => ({
        ...(await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest))
          .ref,
        source_sequence: 2,
      }),
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "sequence mismatch (target)",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            sequence: 2,
          })
        ).ref,
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "mapping mismatch (target)",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            mappingSetDigest: kit8.u8SyntheticDigest("m"),
          })
        ).ref,
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "mapping mismatch (locator)",
      async (r) => ({
        ...(await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest))
          .ref,
        mapping_set_digest: kit8.u8SyntheticDigest("m"),
      }),
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "timestamp mismatch",
      async (r) => ({
        ...(await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest))
          .ref,
        verification_timestamp_utc: new Date(Date.now() - 1_000),
      }),
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "tampered fact digest",
      async (r) =>
        (
          await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest, {
            tamperFactDigest: true,
          })
        ).ref,
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "scope mismatch (locator)",
      async (r) => ({
        ...(await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest))
          .ref,
        scope_kind: "LOCATION" as const,
      }),
      "U8_TARGET_BINDING_MISMATCH",
    ],
    [
      "unknown contract",
      async (r) => ({
        ...(await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest))
          .ref,
        target_contract_name: "freebyrd.u7.gateway-target-status",
      }),
      "UNKNOWN_TARGET_CONTRACT",
    ],
    [
      "unknown version",
      async (r) => ({
        ...(await seedTargetStatus(db.pool, r.scope, 1, r.mappingSetDigest))
          .ref,
        target_contract_version: "2",
      }),
      "UNKNOWN_TARGET_CONTRACT",
    ],
  ];
  for (const [label, locate, reason] of cases)
    it(`${label} -> ${reason}`, async () => {
      const scope = await seedTenant(db.pool);
      const r = await seedRehearsal(db.pool, scope);
      const cp = await openCheckpoint(r);
      await expectBlocked(
        await apply(r, cp, await locate(r)),
        cp.checkpointId,
        reason,
      );
      // A blocked run admits no further positive progression; no blind retry or target write.
      const retry = await apply(r, cp, await locate(r));
      expect(retry.classification).toMatch(/RESTRICTED|REJECTED/);
      expect(await gaps(cp.checkpointId)).toHaveLength(1);
    });

  it("another tenant's target response is never readable (cross-tenant -> binding mismatch)", async () => {
    const a = await seedTenant(db.pool);
    const b = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, b);
    const cp = await openCheckpoint(r);
    const foreign = await seedTargetStatus(db.pool, a, 1, r.mappingSetDigest);
    await expectBlocked(
      await apply(r, cp, { ...foreign.ref, tenant_id: b.tenantId }),
      cp.checkpointId,
      "U8_TARGET_BINDING_MISMATCH",
    );
  });

  /** Executes one apply inside a rolled-back transaction after a superuser catalog mutation of the disposable DB. */
  async function applyUnderMutation(
    mutations: readonly string[],
  ): Promise<{ row: PortRow; gapReasons: string[] }> {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    const cp = await openCheckpoint(r);
    const target = await seedTargetStatus(
      db.pool,
      scope,
      1,
      r.mappingSetDigest,
    );
    const client = await db.pool.connect();
    const correlation = randomUUID();
    try {
      await client.query("BEGIN");
      for (const sql of mutations) await client.query(sql);
      await client.query(`SET LOCAL ROLE ${READINESS_RUNTIME}`);
      await client.query(
        "SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true), set_config('app.correlation_id',$3,true), set_config('app.location_id',$4,true)",
        [
          scope.tenantId,
          scope.principalId,
          correlation,
          scope.locationId ?? "",
        ],
      );
      const rows = (await callPort(
        client,
        `${U8}.advance_rehearsal_checkpoint_v1`,
        `${U8}.fb_u8_checkpoint_advance_request_v1`,
        kit8.buildCheckpointApply(
          scope,
          correlation,
          r.runId,
          cp.version,
          cp.checkpointId,
          1,
          cp.position,
          target.ref,
        ),
      )) as unknown as PortRow[];
      await client.query("RESET ROLE");
      const gapReasons = (
        await client.query(
          `SELECT reason_code FROM ${U8}.migration_gap WHERE checkpoint_id = $1`,
          [cp.checkpointId],
        )
      ).rows.map((x) => String(x.reason_code));
      return { row: rows[0]!, gapReasons };
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  }

  it("absent registry row -> UNKNOWN_TARGET_CONTRACT", async () => {
    const { row, gapReasons } = await applyUnderMutation([
      `DELETE FROM ${U8}.rehearsal_target_registry`,
    ]);
    expect(row).toMatchObject({
      classification: "BLOCKED",
      reason_code: "UNKNOWN_TARGET_CONTRACT",
    });
    expect(gapReasons).toEqual(["UNKNOWN_TARGET_CONTRACT"]);
  });

  it("revoked reader ACL (definer EXECUTE removed) -> UNKNOWN_TARGET_CONTRACT", async () => {
    const { row, gapReasons } = await applyUnderMutation([
      `REVOKE EXECUTE ON FUNCTION ${u8.U8_TARGET.functionIdentity} FROM fb_migration_readiness_definer`,
    ]);
    expect(row).toMatchObject({
      classification: "BLOCKED",
      reason_code: "UNKNOWN_TARGET_CONTRACT",
    });
    expect(gapReasons).toEqual(["UNKNOWN_TARGET_CONTRACT"]);
  });

  it("absent reader function (N3) -> UNKNOWN_TARGET_CONTRACT", async () => {
    const { row, gapReasons } = await applyUnderMutation([
      `ALTER FUNCTION ${u8.U8_TARGET.functionIdentity} RENAME TO read_synthetic_rehearsal_target_status_v1_absent`,
    ]);
    expect(row).toMatchObject({
      classification: "BLOCKED",
      reason_code: "UNKNOWN_TARGET_CONTRACT",
    });
    expect(gapReasons).toEqual(["UNKNOWN_TARGET_CONTRACT"]);
  });

  it("reader row-count anomaly (N3: two rows returned) -> UNKNOWN_TARGET_CONTRACT", async () => {
    const { row, gapReasons } = await applyUnderMutation([
      `CREATE OR REPLACE FUNCTION ${U8}.read_synthetic_rehearsal_target_status_v1(
         p_request ${U8}.${u8.U8_TARGET.requestType})
       RETURNS TABLE(target_response_id uuid, target_contract_name text, target_contract_version text, tenant_id uuid,
         location_id uuid, scope_kind text, source_sequence bigint, mapping_set_digest bytea, target_response_digest bytea,
         target_status text, verified_at_utc timestamptz, target_fact_digest bytea, reason_code text)
       LANGUAGE sql AS $fn$
         SELECT NULL::uuid, 'x', '1', NULL::uuid, NULL::uuid, NULL, NULL::bigint, NULL::bytea, NULL::bytea, 'CONFIRMED',
           NULL::timestamptz, '\\x00'::bytea, NULL FROM generate_series(1, 2)
       $fn$`,
    ]);
    expect(row).toMatchObject({
      classification: "BLOCKED",
      reason_code: "UNKNOWN_TARGET_CONTRACT",
    });
    expect(gapReasons).toEqual(["UNKNOWN_TARGET_CONTRACT"]);
  });

  it("target owner's status SELECT revoked (reader error) -> UNKNOWN_TARGET_CONTRACT", async () => {
    const { row } = await applyUnderMutation([
      `REVOKE SELECT ON TABLE ${U8}.synthetic_rehearsal_target_status FROM fb_migration_rehearsal_target_definer`,
    ]);
    expect(row).toMatchObject({
      classification: "BLOCKED",
      reason_code: "UNKNOWN_TARGET_CONTRACT",
    });
  });
});

describe("run edges, cursor fences and reconciliation gating (§4.1)", () => {
  it("rejects skipped edges (no OBSERVING skip), stale versions and premature RECONCILING", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    expect(await advanceRun(db.pool, r, 1, "BACKFILLING")).toMatchObject({
      classification: "REJECTED",
      reason_code: "U8_STATE_TRANSITION_NOT_ALLOWED",
    });
    expect(await advanceRun(db.pool, r, 9, "EXPANDED")).toMatchObject({
      classification: "REJECTED",
      reason_code: "U8_EXPECTED_VERSION_CONFLICT",
    });
    const v = await driveRunTo(db.pool, r, "BACKFILLING");
    expect(await advanceRun(db.pool, r, v, "RECONCILING")).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_RUN_PRECONDITION_UNMET",
    });
  });

  it("checkpoint sequences cannot skip or reorder, and a foreign mapping digest is refused", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    const v = await driveRunTo(db.pool, r, "BACKFILLING");
    const skip = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "advance_rehearsal_checkpoint_v1",
      (cid) =>
        kit8.buildCheckpointOpen(
          scope,
          cid,
          r.runId,
          v,
          kit8.checkpointPosition(r.runId, 2, r.mappingSetDigest),
        ),
    );
    expect(skip).toMatchObject({
      classification: "REJECTED",
      reason_code: "U8_CHECKPOINT_SEQUENCE_CONFLICT",
    });
    const foreign = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "advance_rehearsal_checkpoint_v1",
      (cid) =>
        kit8.buildCheckpointOpen(
          scope,
          cid,
          r.runId,
          v,
          kit8.checkpointPosition(r.runId, 1, kit8.u8SyntheticDigest("x")),
        ),
    );
    expect(foreign).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_MAPPING_DIGEST_MISMATCH",
    });
  });

  it("reconciliation MATCH reconciles; MISMATCH and UNKNOWN block with a gap; the run then refuses progression", async () => {
    for (const outcome of ["MATCH", "MISMATCH", "UNKNOWN"] as const) {
      const scope = await seedTenant(db.pool);
      const r = await seedRehearsal(db.pool, scope);
      const cp = await openCheckpoint(r);
      const target = await seedTargetStatus(
        db.pool,
        scope,
        1,
        r.mappingSetDigest,
      );
      await apply(r, cp, target.ref);
      const row = await u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "record_reconciliation_result_v1",
        (cid) =>
          kit8.buildReconciliation(
            scope,
            cid,
            r.runId,
            cp.checkpointId,
            2,
            r.mappingSetDigest,
            outcome,
          ),
      );
      if (outcome === "MATCH") {
        expect(row).toMatchObject({
          classification: "SUCCESS",
          state: "RECONCILED",
        });
        expect(
          await advanceRun(db.pool, r, cp.version, "RECONCILING"),
        ).toMatchObject({ classification: "SUCCESS" });
      } else {
        expect(row).toMatchObject({
          classification: "BLOCKED",
          state: "BLOCKED",
          reason_code: `U8_RECONCILIATION_${outcome}`,
        });
        expect(await gaps(cp.checkpointId)).toEqual([
          {
            gap_kind: "RECONCILIATION",
            severity: "BLOCKING",
            reason_code: `U8_RECONCILIATION_${outcome}`,
          },
        ]);
        expect(
          await advanceRun(db.pool, r, cp.version, "RECONCILING"),
        ).toMatchObject({
          classification: "RESTRICTED",
          reason_code: "U8_RUN_BLOCKED_BY_GAP",
        });
      }
    }
  });

  it("a declared MATCH that contradicts its evidence is rejected, never reinterpreted", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    const cp = await openCheckpoint(r);
    await apply(
      r,
      cp,
      (await seedTargetStatus(db.pool, scope, 1, r.mappingSetDigest)).ref,
    );
    const failure = await expectFailure(
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "record_reconciliation_result_v1",
        (cid) =>
          kit8.buildReconciliation(
            scope,
            cid,
            r.runId,
            cp.checkpointId,
            2,
            r.mappingSetDigest,
            "MATCH",
            { observed_count: 9 },
          ),
      ),
    );
    expect(failure.message).toBe("FB_U8_RECONCILIATION_INCONSISTENT");
  });

  it("only LOCAL_SYNTHETIC rehearsals with a validated, digest-bound mapping set may start", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    const nonLocal = await expectFailure(
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "start_synthetic_rehearsal_v1",
        (cid) =>
          kit8.buildRehearsalStart(scope, cid, r.entityId, r.mappings, {
            fixture_classification: "PRODUCTION",
          }),
      ),
    );
    expect(nonLocal.message).toBe("FB_U8_NON_LOCAL_CLASSIFICATION");
    const badSet = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "start_synthetic_rehearsal_v1",
      (cid) =>
        kit8.buildRehearsalStart(scope, cid, r.entityId, r.mappings, {
          mapping_set_digest: kit8.u8SyntheticDigest("forged"),
        }),
    );
    expect(badSet).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_MAPPING_DIGEST_MISMATCH",
    });
    const otherTarget = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "start_synthetic_rehearsal_v1",
      (cid) =>
        kit8.buildRehearsalStart(scope, cid, r.entityId, r.mappings, {
          expected_target_contract_name:
            "freebyrd.onboarding-configuration-request",
        }),
    );
    expect(otherTarget).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "UNKNOWN_TARGET_CONTRACT",
    });
    expect(
      await count(
        db.pool,
        "SELECT 1 FROM freebyrd_agent_gateway_orchestration.gateway_target_route WHERE availability_state <> 'UNAVAILABLE'",
      ),
    ).toBe(0);
  });
});
