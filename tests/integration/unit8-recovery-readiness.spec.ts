import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unit8 as u8 } from "../../packages/modules/migration-readiness/src/index.js";
import {
  advanceRun,
  driveRunTo,
  expectFailure,
  READINESS_DEFINER,
  READINESS_RUNTIME,
  RECOVERY_AUTHORITY,
  registerMapping,
  seedRehearsal,
  seedTenant,
  startU8Database,
  U8,
  u8One,
  type Rehearsal,
  type U8Database,
} from "../fixtures/unit8/harness.js";
import * as kit8 from "../fixtures/unit8/kit.js";
import { seedTargetStatus } from "../fixtures/unit8/target.js";
import type { U5Scope } from "../fixtures/unit5/session.js";

/**
 * Unit 8 recovery and readiness proof (work order §4.1, §5.2, §8): forward-only recovery evidence for a successor
 * synthetic run (never executed or rolled back by Unit 8); append-only readiness assessments along the closed edges;
 * READY only with every evidence class and never an activation permission; READY -> BLOCKED on new restrictive evidence.
 */
let db: U8Database;
beforeAll(async () => {
  db = await startU8Database();
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

async function readiness(scope: U5Scope, entityId: string) {
  return u8One(
    db.pool,
    READINESS_DEFINER,
    scope,
    "read_migration_readiness_v1",
    (cid) => kit8.buildReadinessRead(scope, cid, entityId),
  );
}

/** Drives one checkpoint to APPLIED and reconciles it; returns the run version (BACKFILLING). */
async function reconcileOne(
  r: Rehearsal,
  outcome: "MATCH" | "MISMATCH",
  signoff = false,
): Promise<number> {
  const version = await driveRunTo(db.pool, r, "BACKFILLING");
  const position = kit8.checkpointPosition(r.runId, 1, r.mappingSetDigest);
  const opened = await u8One(
    db.pool,
    READINESS_RUNTIME,
    r.scope,
    "advance_rehearsal_checkpoint_v1",
    (cid) => kit8.buildCheckpointOpen(r.scope, cid, r.runId, version, position),
  );
  const checkpointId = String(opened.subject_id);
  const target = await seedTargetStatus(
    db.pool,
    r.scope,
    1,
    r.mappingSetDigest,
  );
  await u8One(
    db.pool,
    READINESS_RUNTIME,
    r.scope,
    "advance_rehearsal_checkpoint_v1",
    (cid) =>
      kit8.buildCheckpointApply(
        r.scope,
        cid,
        r.runId,
        version,
        checkpointId,
        1,
        position,
        target.ref,
      ),
  );
  await u8One(
    db.pool,
    READINESS_RUNTIME,
    r.scope,
    "record_reconciliation_result_v1",
    (cid) =>
      kit8.buildReconciliation(
        r.scope,
        cid,
        r.runId,
        checkpointId,
        2,
        r.mappingSetDigest,
        outcome,
        signoff
          ? {
              signoff_evidence_digest: kit8.u8SyntheticDigest(
                `signoff|${checkpointId}`,
              ),
            }
          : {},
      ),
  );
  return version;
}

describe("readiness assessments (§4.1)", () => {
  it("reaches READY only with every evidence class, one allowed edge per event, append-only, evidence-only", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    expect(await readiness(scope, r.entityId)).toMatchObject({
      classification: "SUCCESS",
      state: "TBD",
      reason_code: "U8_READINESS_EVIDENCE_ONLY",
    });
    let version = await reconcileOne(r, "MATCH", true);
    expect((await readiness(scope, r.entityId)).state).toBe("PENDING");
    for (const state of [
      "RECONCILING",
      "ADOPTED",
      "OBSERVING",
      "CONTRACTING",
      "COMPLETED",
    ]) {
      expect(
        (await advanceRun(db.pool, r, version, state)).classification,
      ).toBe("SUCCESS");
      version++;
      if (state === "ADOPTED")
        expect((await readiness(scope, r.entityId)).state).toBe("EVIDENCED");
    }
    const ready = await readiness(scope, r.entityId);
    expect(ready).toMatchObject({
      classification: "SUCCESS",
      state: "READY",
      reason_code: "U8_READINESS_EVIDENCE_ONLY",
    });
    const history = (
      await db.pool.query(
        `SELECT prior_readiness_state, readiness_state, required_evidence_bitmap, assessment_version FROM ${U8}.migration_readiness_assessment
        WHERE source_entity_id = $1 ORDER BY assessment_version`,
        [r.entityId],
      )
    ).rows;
    expect(
      history.map((h) => `${h.prior_readiness_state}->${h.readiness_state}`),
    ).toEqual(["TBD->PENDING", "PENDING->EVIDENCED", "EVIDENCED->READY"]);
    expect(history[2].required_evidence_bitmap).toBe(255);
    for (const h of history)
      expect(
        (
          u8.U8_READINESS_EDGES[
            h.prior_readiness_state as u8.U8ReadinessState
          ] as readonly string[]
        ).includes(h.readiness_state),
      ).toBe(true);
    // READY is never an activation: no route, grant or other module changes state.
    const routes = (
      await db.pool.query(
        "SELECT DISTINCT availability_state FROM freebyrd_agent_gateway_orchestration.gateway_target_route",
      )
    ).rows;
    expect(routes).toEqual([{ availability_state: "UNAVAILABLE" }]);
  });

  it("without signoff evidence a COMPLETED run stays EVIDENCED (bitmap 127), never READY", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    let version = await reconcileOne(r, "MATCH");
    for (const state of [
      "RECONCILING",
      "ADOPTED",
      "OBSERVING",
      "CONTRACTING",
      "COMPLETED",
    ]) {
      await advanceRun(db.pool, r, version, state);
      version++;
    }
    expect((await readiness(scope, r.entityId)).state).toBe("EVIDENCED");
  });

  it("READY -> BLOCKED when a later rehearsal of the same entity records restrictive target evidence", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    let version = await reconcileOne(r, "MATCH", true);
    for (const state of [
      "RECONCILING",
      "ADOPTED",
      "OBSERVING",
      "CONTRACTING",
      "COMPLETED",
    ]) {
      await advanceRun(db.pool, r, version, state);
      version++;
    }
    expect((await readiness(scope, r.entityId)).state).toBe("READY");
    const second = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "start_synthetic_rehearsal_v1",
      (cid) => kit8.buildRehearsalStart(scope, cid, r.entityId, r.mappings),
    );
    const r2: Rehearsal = { ...r, runId: String(second.subject_id) };
    const v2 = await driveRunTo(db.pool, r2, "BACKFILLING");
    const position = kit8.checkpointPosition(r2.runId, 1, r2.mappingSetDigest);
    const opened = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "advance_rehearsal_checkpoint_v1",
      (cid) => kit8.buildCheckpointOpen(scope, cid, r2.runId, v2, position),
    );
    const revoked = await seedTargetStatus(
      db.pool,
      scope,
      1,
      r2.mappingSetDigest,
      { status: "REVOKED" },
    );
    const blocked = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "advance_rehearsal_checkpoint_v1",
      (cid) =>
        kit8.buildCheckpointApply(
          scope,
          cid,
          r2.runId,
          v2,
          String(opened.subject_id),
          1,
          position,
          revoked.ref,
        ),
    );
    expect(blocked.reason_code).toBe("U8_TARGET_STATUS_REVOKED");
    expect((await readiness(scope, r.entityId)).state).toBe("BLOCKED");
  });

  it("the read port has no runtime grantee and reveals nothing across tenants", async () => {
    const a = await seedTenant(db.pool);
    const b = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, a);
    const denied = await expectFailure(
      u8One(
        db.pool,
        READINESS_RUNTIME,
        a,
        "read_migration_readiness_v1",
        (cid) => kit8.buildReadinessRead(a, cid, r.entityId),
      ),
    );
    expect(denied.code).toBe("42501");
    expect(await readiness(b, r.entityId)).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_LINEAGE_NOT_FOUND_OR_OUT_OF_SCOPE",
    });
  });
});

describe("forward-only recovery evidence (§5.2)", () => {
  async function failedRun(
    scope: U5Scope,
  ): Promise<Rehearsal & { version: number }> {
    const r = await seedRehearsal(db.pool, scope);
    const version = await driveRunTo(db.pool, r, "BACKFILLING");
    expect(await advanceRun(db.pool, r, version, "FAILED")).toMatchObject({
      classification: "SUCCESS",
      state: "FAILED",
    });
    expect(
      await advanceRun(db.pool, r, version + 1, "RECOVERY_REQUIRED"),
    ).toMatchObject({ classification: "SUCCESS" });
    return { ...r, version: version + 2 };
  }
  const recovery = (
    scope: U5Scope,
    runId: string,
    op: u8.U8RecoveryPlanRequestV1["plan_operation"],
    overrides: Record<string, unknown> = {},
  ) =>
    u8One(
      db.pool,
      RECOVERY_AUTHORITY,
      scope,
      "record_migration_recovery_plan_v1",
      (cid) => kit8.buildRecovery(scope, cid, runId, op, overrides),
    );

  it("a FORWARD_FIX plan is proposed, evidenced and marked EXECUTED only against a bound successor run", async () => {
    const scope = await seedTenant(db.pool);
    const r = await failedRun(scope);
    const extra = await registerMapping(db.pool, scope, r.entityId, {
      source_field_code: "ACCOUNT_CODE",
    });
    const successorMappings = [
      ...r.mappings,
      { id: extra.id, mappingDigest: extra.mappingDigest },
    ];
    const successorPlan = kit8.u8SyntheticDigest(`successor-plan|${r.runId}`);
    const proposed = await recovery(scope, r.runId, "PROPOSE", {
      recovery_strategy: "FORWARD_FIX",
      successor_mapping_set_digest: u8.mappingSetDigest(successorMappings),
      successor_plan_digest: successorPlan,
    });
    expect(proposed).toMatchObject({
      classification: "SUCCESS",
      state: "PROPOSED",
    });
    const planId = String(proposed.subject_id);
    expect(
      await recovery(scope, r.runId, "EVIDENCE", {
        recovery_plan_id: planId,
        expected_plan_version: 1,
      }),
    ).toMatchObject({ state: "EVIDENCED" });
    expect(
      await recovery(scope, r.runId, "MARK_EXECUTED", {
        recovery_plan_id: planId,
        expected_plan_version: 2,
        successor_run_id: r.runId,
      }),
    ).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_RECOVERY_SUCCESSOR_NOT_BOUND",
    });
    const successor = await u8One(
      db.pool,
      READINESS_RUNTIME,
      scope,
      "start_synthetic_rehearsal_v1",
      (cid) =>
        kit8.buildRehearsalStart(scope, cid, r.entityId, successorMappings, {
          plan_digest: successorPlan,
        }),
    );
    expect(
      await recovery(scope, r.runId, "MARK_EXECUTED", {
        recovery_plan_id: planId,
        expected_plan_version: 2,
        successor_run_id: String(successor.subject_id),
      }),
    ).toMatchObject({ classification: "SUCCESS", state: "EXECUTED" });
    expect(
      await recovery(scope, r.runId, "REJECT", {
        recovery_plan_id: planId,
        expected_plan_version: 3,
      }),
    ).toMatchObject({
      classification: "REJECTED",
      reason_code: "U8_STATE_TRANSITION_NOT_ALLOWED",
    });
    const failedRunRow = (
      await db.pool.query(
        `SELECT run_state FROM ${U8}.migration_rehearsal_run WHERE run_id = $1`,
        [r.runId],
      )
    ).rows[0];
    expect(failedRunRow.run_state).toBe("RECOVERY_REQUIRED");
  });

  it("refuses a non-forward plan: reuse of the failed plan or mapping, or replay from an unconfirmed checkpoint", async () => {
    const scope = await seedTenant(db.pool);
    const r = await failedRun(scope);
    const plan = (
      await db.pool.query(
        `SELECT plan_digest FROM ${U8}.migration_rehearsal_run WHERE run_id = $1`,
        [r.runId],
      )
    ).rows[0].plan_digest as Buffer;
    for (const overrides of [
      {
        recovery_strategy: "FORWARD_FIX",
        successor_mapping_set_digest: kit8.u8SyntheticDigest("new"),
        successor_plan_digest: plan,
      },
      {
        recovery_strategy: "FORWARD_FIX",
        successor_mapping_set_digest: r.mappingSetDigest,
        successor_plan_digest: kit8.u8SyntheticDigest("p"),
      },
      {
        recovery_strategy: "REPLAY_FROM_CHECKPOINT",
        successor_mapping_set_digest: r.mappingSetDigest,
        successor_plan_digest: kit8.u8SyntheticDigest("p2"),
        replay_from_checkpoint_id: r.runId,
      },
    ])
      expect({
        overrides: overrides.recovery_strategy,
        row: (await recovery(scope, r.runId, "PROPOSE", overrides)).reason_code,
      }).toEqual({
        overrides: overrides.recovery_strategy,
        row: "U8_RECOVERY_NOT_FORWARD_ONLY",
      });
  });

  it("recovery is admitted only after FAILED, only to the recovery authority", async () => {
    const scope = await seedTenant(db.pool);
    const r = await seedRehearsal(db.pool, scope);
    expect(await recovery(scope, r.runId, "PROPOSE")).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U8_RUN_STATE_DOES_NOT_ADMIT_RECOVERY",
    });
    const denied = await expectFailure(
      u8One(
        db.pool,
        READINESS_RUNTIME,
        scope,
        "record_migration_recovery_plan_v1",
        (cid) => kit8.buildRecovery(scope, cid, r.runId, "PROPOSE"),
      ),
    );
    expect(denied.code).toBe("42501");
  });
});
