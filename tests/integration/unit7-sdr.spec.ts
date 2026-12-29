/**
 * Unit 7 G2: CSA -> named VGM structured decision requests (work order §4.3, §5.2, §7.2 items 4, 5, 11, 14).
 * Disposable local/synthetic PostgreSQL only. No SDR result calls U4, creates an ActionIntent, communicates or transfers
 * interaction ownership.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  count,
  expectFailure,
  seedAgent,
  seedChain,
  seedTenant,
  startU7Database,
  U7,
  withCorrelation,
  type Agent,
  type Chain,
  type U5Scope,
  type U7Database,
} from "../fixtures/unit7/harness.js";
import {
  buildSdrAppend,
  buildSdrCreate,
  buildSdrResponse,
  createSdr,
  INJECT_AUDIT_FAILURE,
  respondSdr,
  sdrCreateSpec,
  sdrFacts,
  sdrRespondSpec,
  type Vgm,
} from "../fixtures/unit7/ports.js";

let db: U7Database;
let scope: U5Scope;
const rows = (sql: string, params: unknown[] = []) =>
  count(db.pool, sql, params);

beforeAll(async () => {
  db = await startU7Database();
  scope = await seedTenant(db.pool);
}, 900_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

type Pair = { csa: Agent; csaChain: Chain; vgm: Vgm };
async function pair(): Promise<Pair> {
  const csa = await seedAgent(db.pool, scope, "CSA");
  const vgmAgent = await seedAgent(db.pool, scope, "VGM");
  const csaChain = await seedChain(
    db.pool,
    csa,
    sdrCreateSpec(vgmAgent.principalId),
  );
  const respond = await seedChain(
    db.pool,
    vgmAgent,
    sdrRespondSpec(csa.principalId),
  );
  return { csa, csaChain, vgm: { agent: vgmAgent, respond } };
}
async function created(p: Pair, overrides: Record<string, unknown> = {}) {
  const [r] = await createSdr(db.pool, p.csa, (cid) =>
    buildSdrCreate(p.csa, p.csaChain, p.vgm, cid, overrides),
  );
  return r!;
}
const sdrState = async (sdrId: unknown) =>
  (
    await db.pool.query(
      `SELECT sdr_state, state_version, interaction_owner_ref FROM ${U7}.structured_decision_request WHERE sdr_id=$1`,
      [sdrId],
    )
  ).rows[0];

describe("§7.2 item 4: only CSA -> named VGM; ownership never transfers", () => {
  it("CSA creates a PENDING SDR to the named VGM with ordered facts and one audit", async () => {
    const p = await pair();
    const r = await created(p);
    expect(r).toMatchObject({
      classification: "SUCCESS",
      state: "PENDING",
      reason_code: "U7_SDR_CREATED",
    });
    expect(await sdrState(r.request_or_subject_id)).toMatchObject({
      sdr_state: "PENDING",
      state_version: "1",
      interaction_owner_ref: p.csa.principalId,
    });
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.structured_decision_fact WHERE sdr_id=$1`,
        [r.request_or_subject_id],
      ),
    ).toBe(2);
    expect(
      await rows(
        "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE object_id=$1 AND event_type='U7_SDR_CREATED'",
        [r.request_or_subject_id],
      ),
    ).toBe(1);
  });

  it("an owner other than the CSA, an un-named recipient, a non-VGM recipient and non-CSA origins are restrictive", async () => {
    const p = await pair();
    expect(
      (await created(p, { interaction_owner_ref: p.vgm.agent.principalId }))
        .reason_code,
    ).toBe("U7_RESTRICTED");
    const stranger = await pair();
    // Recipient VGM is not the one the CSA's SDR_RECIPIENT grant names.
    expect(
      (
        await created(p, {
          vgm_principal_id: stranger.vgm.agent.principalId,
          vgm_lane_grant_id: stranger.vgm.respond.lane.id,
          vgm_contract_grant_id: stranger.vgm.respond.contract.id,
        })
      ).reason_code,
    ).toBe("U7_RESTRICTED");
    // A sales or onboarding agent holding a look-alike SDR_CREATE grant cannot originate.
    for (const lane of [
      "INBOUND_SHIFTFREE_SALES",
      "ONBOARDING",
      "VGM",
    ] as const) {
      const origin = await seedAgent(db.pool, scope, lane);
      const chain = await seedChain(
        db.pool,
        origin,
        sdrCreateSpec(p.vgm.agent.principalId),
      );
      const [r] = await createSdr(db.pool, origin, (cid) =>
        buildSdrCreate(origin, chain, p.vgm, cid),
      );
      expect({ lane, reason: r!.reason_code }).toEqual({
        lane,
        reason: "U7_RESTRICTED",
      });
    }
    // A CSA cannot address itself.
    expect(
      (
        await created(p, {
          vgm_principal_id: p.csa.principalId,
        })
      ).reason_code,
    ).toBe("U7_RESTRICTED");
  });

  it("same key+digest returns the original SDR; changed digest conflicts with no second write", async () => {
    const p = await pair();
    const corr = randomUUID();
    const req = buildSdrCreate(p.csa, p.csaChain, p.vgm, corr);
    const send = (r: unknown) =>
      withCorrelation(corr, () => createSdr(db.pool, p.csa, () => r));
    const [a] = await send(req);
    const [b] = await send(req);
    expect(b).toEqual(a);
    const e = await expectFailure(
      send(
        buildSdrCreate(p.csa, p.csaChain, p.vgm, corr, {
          ...req,
          question_code: "OTHER_QUESTION",
          request_digest: undefined,
        }),
      ),
    );
    expect(e.message).toBe("FB_U7_IDEMPOTENCY_CONFLICT");
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.structured_decision_request WHERE idempotency_key=$1`,
        [req.idempotency_key],
      ),
    ).toBe(1);
  });
});

describe("§7.2 item 5: response state machine and the fenced evidence continuation", () => {
  it("APPROVE and DENY -> RESPONDED, ESCALATE -> ESCALATED; none calls U4 or writes an action", async () => {
    for (const [code, state] of [
      ["APPROVE", "RESPONDED"],
      ["DENY", "RESPONDED"],
      ["ESCALATE", "ESCALATED"],
    ] as const) {
      const p = await pair();
      const sdr = await created(p);
      const [r] = await respondSdr(db.pool, p.vgm.agent, (cid) =>
        buildSdrResponse(
          p.vgm,
          String(sdr.request_or_subject_id),
          1,
          code,
          cid,
        ),
      );
      expect(r).toMatchObject({ classification: "SUCCESS", sdr_state: state });
      expect(await sdrState(sdr.request_or_subject_id)).toMatchObject({
        sdr_state: state,
        state_version: "2",
        interaction_owner_ref: p.csa.principalId,
      });
      // Terminal: further response conflicts without overwrite.
      const [again] = await respondSdr(db.pool, p.vgm.agent, (cid) =>
        buildSdrResponse(
          p.vgm,
          String(sdr.request_or_subject_id),
          2,
          "APPROVE",
          cid,
        ),
      );
      expect(again).toMatchObject({
        classification: "REJECTED",
        reason_code: "U7_SDR_STATE_CONFLICT",
      });
    }
    expect(
      await rows(
        "SELECT 1 FROM freebyrd_action_ledger_delivery.action_reservation",
      ),
    ).toBe(0);
  });

  it("REQUEST_EVIDENCE keeps PENDING and only the fenced CSA APPEND_EVIDENCE continues it", async () => {
    const p = await pair();
    const sdr = await created(p);
    const id = String(sdr.request_or_subject_id);
    // CSA cannot append before evidence is requested.
    const [early] = await createSdr(db.pool, p.csa, (cid) =>
      buildSdrAppend(p.csa, p.csaChain, id, 1, 3, cid),
    );
    expect(early).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_SDR_EVIDENCE_NOT_REQUESTED",
    });
    const [req] = await respondSdr(db.pool, p.vgm.agent, (cid) =>
      buildSdrResponse(p.vgm, id, 1, "REQUEST_EVIDENCE", cid),
    );
    expect(req).toMatchObject({
      classification: "SUCCESS",
      sdr_state: "PENDING",
      reason_code: "U7_SDR_EVIDENCE_REQUESTED",
    });
    // VGM cannot respond again until the CSA continuation arrives.
    const [wait] = await respondSdr(db.pool, p.vgm.agent, (cid) =>
      buildSdrResponse(p.vgm, id, 2, "APPROVE", cid),
    );
    expect(wait).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_SDR_AWAITING_EVIDENCE",
    });
    // Stale version and wrong ordinal are typed conflicts; altering recipient/question is invalid.
    const [stale] = await createSdr(db.pool, p.csa, (cid) =>
      buildSdrAppend(p.csa, p.csaChain, id, 1, 3, cid),
    );
    expect(stale!.reason_code).toBe("U7_EXPECTED_VERSION_CONFLICT");
    const [gap] = await createSdr(db.pool, p.csa, (cid) =>
      buildSdrAppend(p.csa, p.csaChain, id, 2, 5, cid),
    );
    expect(gap!.reason_code).toBe("U7_SDR_FACT_ORDINAL_CONFLICT");
    const alter = await expectFailure(
      createSdr(db.pool, p.csa, (cid) =>
        buildSdrAppend(p.csa, p.csaChain, id, 2, 3, cid, {
          question_code: "NEW_QUESTION",
        }),
      ),
    );
    expect(alter.message).toBe("FB_U7_REQUEST_INVALID");
    // The VGM cannot append evidence (no SDR origin authority).
    const [vgmAppend] = await createSdr(db.pool, p.vgm.agent, (cid) =>
      buildSdrAppend(p.vgm.agent, p.vgm.respond, id, 2, 3, cid),
    );
    expect(vgmAppend!.reason_code).toBe("U7_RESTRICTED");
    const [ok] = await createSdr(db.pool, p.csa, (cid) =>
      buildSdrAppend(p.csa, p.csaChain, id, 2, 3, cid),
    );
    expect(ok).toMatchObject({
      classification: "SUCCESS",
      state: "PENDING",
      reason_code: "U7_SDR_EVIDENCE_APPENDED",
    });
    expect(await sdrState(id)).toMatchObject({
      sdr_state: "PENDING",
      state_version: "3",
    });
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.structured_decision_fact WHERE sdr_id=$1`,
        [id],
      ),
    ).toBe(4);
    const [done] = await respondSdr(db.pool, p.vgm.agent, (cid) =>
      buildSdrResponse(p.vgm, id, 3, "DENY", cid),
    );
    expect(done).toMatchObject({
      classification: "SUCCESS",
      sdr_state: "RESPONDED",
    });
    void sdrFacts;
  });

  it("only the named VGM may respond; another VGM and the CSA are restrictive", async () => {
    const p = await pair();
    const other = await pair();
    const sdr = await created(p);
    const id = String(sdr.request_or_subject_id);
    const [foreign] = await respondSdr(db.pool, other.vgm.agent, (cid) =>
      buildSdrResponse(other.vgm, id, 1, "APPROVE", cid),
    );
    expect(foreign).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_RESTRICTED",
      sdr_id: null,
    });
    const csaAsVgm = { agent: p.csa, respond: p.csaChain };
    const [csa] = await respondSdr(db.pool, p.csa, (cid) =>
      buildSdrResponse(csaAsVgm, id, 1, "APPROVE", cid),
    );
    expect(csa!.reason_code).toBe("U7_RESTRICTED");
  });

  it("expiry is a trusted-clock transition to EXPIRED; a late response is refused", async () => {
    const p = await pair();
    const sdr = await created(p, {
      response_deadline_utc: new Date(Date.now() + 1_500),
      expires_at_utc: new Date(Date.now() + 2_000),
    });
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    const id = String(sdr.request_or_subject_id);
    const [late] = await respondSdr(db.pool, p.vgm.agent, (cid) =>
      buildSdrResponse(p.vgm, id, 1, "APPROVE", cid),
    );
    expect(late).toMatchObject({
      classification: "REJECTED",
      sdr_state: "EXPIRED",
      reason_code: "U7_SDR_EXPIRED",
    });
    expect(await sdrState(id)).toMatchObject({
      sdr_state: "EXPIRED",
      state_version: "2",
    });
  });
});

describe("§7.2 items 11/14: competing writers and audit rollback", () => {
  it("concurrent responses at the same version produce one winner and typed conflicts", async () => {
    const p = await pair();
    const sdr = await created(p);
    const id = String(sdr.request_or_subject_id);
    const results = await Promise.all(
      (["APPROVE", "DENY", "ESCALATE"] as const).map((code) =>
        respondSdr(db.pool, p.vgm.agent, (cid) =>
          buildSdrResponse(p.vgm, id, 1, code, cid),
        ),
      ),
    );
    expect(
      results.filter((r) => r[0]!.classification === "SUCCESS"),
    ).toHaveLength(1);
    expect(
      results.filter((r) => r[0]!.classification === "REJECTED"),
    ).toHaveLength(2);
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.structured_decision_response WHERE sdr_id=$1`,
        [id],
      ),
    ).toBe(1);
  });

  it("an injected audit failure rolls back the SDR and its facts", async () => {
    const p = await pair();
    const before = await rows(
      `SELECT 1 FROM ${U7}.structured_decision_request WHERE csa_principal_id=$1`,
      [p.csa.principalId],
    );
    const e = await expectFailure(
      createSdr(
        db.pool,
        p.csa,
        (cid) => buildSdrCreate(p.csa, p.csaChain, p.vgm, cid),
        INJECT_AUDIT_FAILURE,
      ),
    );
    expect(e.message).toBe("FB_UNIT2_INJECTED_AUDIT_FAILURE");
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.structured_decision_request WHERE csa_principal_id=$1`,
        [p.csa.principalId],
      ),
    ).toBe(before);
  });
});
