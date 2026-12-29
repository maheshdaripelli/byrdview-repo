/**
 * Unit 7 G2: U5 canonical-delivery consumption (work order §4.3, §5.2, §5.3.1, §7.2 items 6, 7, 11). The canonical
 * events are produced by the accepted U5 ports; U7 reaches U5 only through subscribe/status/replay. Disposable
 * local/synthetic PostgreSQL only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  captureAndNormalize,
  count,
  expectFailure,
  seedAgent,
  seedChain,
  seedRedaction,
  seedScenario,
  setSubscriptionFixture,
  startU7Database,
  U7,
  withCorrelation,
  type Agent,
  type Chain,
  type U5Scenario,
  type U7Database,
} from "../fixtures/unit7/harness.js";
import * as kit7 from "../fixtures/unit7/kit.js";
import {
  buildDeliveryRead,
  buildRevoke,
  buildSubscription,
  deliveryReadSpec,
  manageSubscription,
  readPort,
  revokeGrant,
  subscribeSpec,
} from "../fixtures/unit7/ports.js";

let db: U7Database;
let scenario: U5Scenario;
const IN = "freebyrd_event_ingress_normalization";
const rows = (sql: string, params: unknown[] = []) =>
  count(db.pool, sql, params);

beforeAll(async () => {
  db = await startU7Database();
  scenario = await seedScenario(db.pool);
  await captureAndNormalize(db.pool, scenario, "u7-deliver-1");
  await captureAndNormalize(db.pool, scenario, "u7-deliver-2");
}, 900_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

type Consumer = { agent: Agent; sub: Chain; read: Chain };
async function consumer(): Promise<Consumer> {
  const agent = await seedAgent(db.pool, scenario.scope, "VGM");
  const redaction = await seedRedaction(
    db.pool,
    scenario.scope,
    kit7.U7_SYNTHETIC_FIELD_CODES,
  );
  const sub = await seedChain(db.pool, agent, subscribeSpec(), redaction);
  const read = await seedChain(db.pool, agent, deliveryReadSpec(), redaction);
  return { agent, sub, read };
}
async function subscribe(c: Consumer, overrides: Record<string, unknown> = {}) {
  const [r] = await manageSubscription(db.pool, c.agent, (cid) =>
    buildSubscription(c.agent, c.sub, cid, "CREATE", overrides),
  );
  return r!;
}
const op = async (
  c: Consumer,
  subscriptionId: string,
  operation: "PAUSE" | "RESUME" | "REVOKE" | "ACK",
  version: number,
  extra: Record<string, unknown> = {},
) =>
  (
    await manageSubscription(db.pool, c.agent, (cid) =>
      buildSubscription(c.agent, c.sub, cid, operation, {
        subscription_id: subscriptionId,
        expected_state_version: version,
        ...extra,
      }),
    )
  )[0]!;
const read = (
  c: Consumer,
  subscriptionId: string,
  overrides: Record<string, unknown> = {},
) =>
  readPort(db.pool, c.agent, (cid) =>
    buildDeliveryRead(c.agent, c.read, cid, subscriptionId, overrides),
  );
const sub = async (id: unknown) =>
  (
    await db.pool.query(
      `SELECT subscription_state, state_version, acknowledged_source_sequence, source_subscription_id FROM ${U7}.agent_event_subscription WHERE subscription_id=$1`,
      [id],
    )
  ).rows[0];

describe("§7.2 item 6: subscription create/read/ack/pause/resume/revoke", () => {
  it("CREATE subscribes through U5 as U7_AGENT_GATEWAY with the granted filter, classification and profile", async () => {
    const c = await consumer();
    const r = await subscribe(c);
    expect(r).toMatchObject({
      classification: "SUCCESS",
      state: "ACTIVE",
      reason_code: "U7_SUBSCRIPTION_ACTIVE",
    });
    const s = await sub(r.request_or_subject_id);
    expect(s).toMatchObject({
      subscription_state: "ACTIVE",
      state_version: "1",
      acknowledged_source_sequence: "0",
    });
    const u5 = (
      await db.pool.query(
        `SELECT subscriber_code, max_classification, redaction_profile_version, event_type_filter, subscriber_principal_ref
           FROM ${IN}.canonical_delivery_subscription WHERE subscription_id=$1`,
        [s.source_subscription_id],
      )
    ).rows[0];
    expect(u5).toEqual({
      subscriber_code: "U7_AGENT_GATEWAY",
      max_classification: "RESTRICTED",
      redaction_profile_version: `u7:${c.sub.redaction.id}:1`,
      event_type_filter: "SYNTHETIC_OBSERVATION",
      subscriber_principal_ref: c.agent.principalId,
    });
    const dup = await subscribe(c);
    expect(dup).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_SUBSCRIPTION_ALREADY_ACTIVE",
    });
  });

  it("read replays from the U7 cursor, records deliveries once and returns only allow-listed facts in U5 field order", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    const first = await read(c, id);
    expect(first[0]).toMatchObject({
      classification: "SUCCESS",
      state: "COMPLETED",
      reason_code: "U7_READ_COMPLETED",
      delivery: null,
    });
    const delivered = first.slice(1);
    expect(delivered).toHaveLength(2);
    for (const d of delivered) {
      expect(d).toMatchObject({
        classification: "SUCCESS",
        state: "DELIVERED",
        reason_code: "U7_DELIVERED",
      });
      const row = d.delivery as Record<string, unknown>;
      expect(Object.keys(row)).toEqual([
        "delivery_status",
        "reason_code",
        "delivery_id",
        "subscription_id",
        "source_sequence",
        "producer_checkpoint_digest",
        "canonical_event_id",
        "canonical_event_digest",
        "canonical_event_type",
        "tenant_id",
        "location_id",
        "scope_kind",
        "canonical_object_type",
        "canonical_object_id",
        "observed_at_utc",
        "received_at_utc",
        "data_classification",
        "redaction_profile_version",
        "facts",
        "correlation_id",
        "causation_id",
        "delivery_digest",
      ]);
      expect(
        (row.facts as Array<{ field_code: string }>).map((f) => f.field_code),
      ).toEqual(["OBSERVED_COUNT", "OBSERVED_FLAG"]);
      expect(JSON.stringify(row)).not.toContain("OBSERVED_AMOUNT");
      expect(JSON.stringify(row)).not.toContain("synthetic u7-deliver");
    }
    // Re-read identifies the same U7 delivery records; nothing duplicated; cursor untouched.
    const second = await read(c, id);
    expect(second.slice(1).map((d) => d.request_or_subject_id)).toEqual(
      delivered.map((d) => d.request_or_subject_id),
    );
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.agent_subscription_delivery WHERE subscription_id=$1`,
        [id],
      ),
    ).toBe(2);
    expect((await sub(id)).acknowledged_source_sequence).toBe("0");
  });

  it("same-key read replay returns stored identities only; no second U5 replay, delivery or cursor change", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    const corr = randomUUID();
    const req = buildDeliveryRead(c.agent, c.read, corr, id);
    const a = await withCorrelation(corr, () =>
      readPort(db.pool, c.agent, () => req),
    );
    const attempts = await rows(
      `SELECT 1 FROM ${U7}.agent_gateway_attempt t JOIN ${U7}.agent_gateway_request g USING (gateway_request_id) WHERE g.agent_principal_id=$1`,
      [c.agent.principalId],
    );
    const b = await withCorrelation(corr, () =>
      readPort(db.pool, c.agent, () => req),
    );
    expect(b.map((r) => r.request_or_subject_id)).toEqual(
      a.map((r) => r.request_or_subject_id),
    );
    expect(b.every((r) => r.delivery === null)).toBe(true);
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.agent_gateway_attempt t JOIN ${U7}.agent_gateway_request g USING (gateway_request_id) WHERE g.agent_principal_id=$1`,
        [c.agent.principalId],
      ),
    ).toBe(attempts);
  });

  it("ACK is contiguous, fenced and non-closing; the cursor advances only to the acknowledged delivered row", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    const delivered = (await read(c, id))
      .slice(1)
      .map((d) => d.delivery as Record<string, string>);
    const ackFields = (d: Record<string, string>) => ({
      source_delivery_id: d.delivery_id,
      source_delivery_digest: Buffer.from(
        d.delivery_digest!.replace(/^\\x/, ""),
        "hex",
      ),
    });
    const outOfOrder = await op(c, id, "ACK", 1, ackFields(delivered[1]!));
    expect(outOfOrder).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_ACK_NOT_CONTIGUOUS",
    });
    const wrongDigest = await op(c, id, "ACK", 1, {
      ...ackFields(delivered[0]!),
      source_delivery_digest: Buffer.alloc(32, 4),
    });
    expect(wrongDigest).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_RESTRICTED",
    });
    const ok = await op(c, id, "ACK", 1, ackFields(delivered[0]!));
    expect(ok).toMatchObject({
      classification: "SUCCESS",
      state: "ACKNOWLEDGED",
      reason_code: "U7_DELIVERY_ACKNOWLEDGED",
    });
    expect(await sub(id)).toMatchObject({
      acknowledged_source_sequence: delivered[0]!.source_sequence!.toString(),
      state_version: "2",
    });
    const again = await op(c, id, "ACK", 2, ackFields(delivered[0]!));
    expect(again).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_ACK_DELIVERY_STATE_CONFLICT",
    });
    const stale = await op(c, id, "ACK", 1, ackFields(delivered[1]!));
    expect(stale).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_EXPECTED_VERSION_CONFLICT",
    });
    // ACK never states handled/closed: the only states are the U7 delivery states.
    const states = (
      await db.pool.query(
        `SELECT delivery_state FROM ${U7}.agent_subscription_delivery WHERE subscription_id=$1 ORDER BY source_sequence`,
        [id],
      )
    ).rows.map((r) => r.delivery_state);
    expect(states).toEqual(["ACKNOWLEDGED", "DELIVERED"]);
    // The next read replays strictly after the cursor.
    const next = (await read(c, id)).slice(1);
    expect(
      next.map((d) => (d.delivery as Record<string, unknown>).source_sequence),
    ).toEqual([Number(delivered[1]!.source_sequence)]);
  });

  it("pause and revoke block consumption; resume revalidates the chain and U5 status; terminal states never resume", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    expect(await op(c, id, "PAUSE", 1)).toMatchObject({
      classification: "SUCCESS",
      state: "PAUSED",
    });
    expect((await read(c, id))[0]).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_RESTRICTED",
    });
    expect(await op(c, id, "PAUSE", 2)).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_SUBSCRIPTION_STATE_CONFLICT",
    });
    expect(await op(c, id, "RESUME", 2)).toMatchObject({
      classification: "SUCCESS",
      state: "ACTIVE",
      reason_code: "U7_SUBSCRIPTION_RESUMED",
    });
    expect(await op(c, id, "REVOKE", 3)).toMatchObject({
      classification: "SUCCESS",
      state: "REVOKED",
    });
    expect(await op(c, id, "RESUME", 4)).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_SUBSCRIPTION_STATE_CONFLICT",
    });
    expect((await read(c, id))[0]).toMatchObject({
      classification: "RESTRICTED",
    });
    // U5 is not mutated by a U7 pause/revoke (no U5 cancel port exists).
    expect(
      (
        await db.pool.query(
          `SELECT cursor_state FROM ${IN}.canonical_delivery_subscription WHERE subscription_id=$1`,
          [(await sub(id)).source_subscription_id],
        )
      ).rows[0].cursor_state,
    ).toBe("ACTIVE");
  });

  it("a revoked grant blocks create and resume; a wrong filter or contract is refused", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    await op(c, id, "PAUSE", 1);
    const authority = {
      scope: scenario.scope,
      principalId: scenario.scope.principalId,
    };
    await revokeGrant(db.pool, authority, (cid) =>
      buildRevoke(
        authority,
        c.agent.principalId,
        "CONTRACT",
        c.sub.contract.id,
        1,
        cid,
      ),
    );
    expect(await op(c, id, "RESUME", 2)).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_RESTRICTED",
    });
    const c2 = await consumer();
    const filter = await subscribe(c2, { event_type_filter: "OTHER_EVENT" });
    expect(filter).toMatchObject({ classification: "RESTRICTED" });
    const wrong = await expectFailure(
      subscribe(c2, { delivery_contract_name: "freebyrd.other-delivery" }),
    );
    expect(wrong.message).toBe("FB_U7_REQUEST_INVALID");
  });

  it("an expired subscription becomes EXPIRED on use and cannot be consumed", async () => {
    const c = await consumer();
    const id = String(
      (await subscribe(c, { expires_at_utc: new Date(Date.now() + 1_500) }))
        .request_or_subject_id,
    );
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect((await read(c, id))[0]).toMatchObject({
      classification: "RESTRICTED",
    });
    expect((await sub(id)).subscription_state).toBe("EXPIRED");
  });
});

describe("§7.2 item 7: U5 GAP / unavailable conditions remain evidence; no cursor skip or rewrite", () => {
  it("cursor ahead of the producer yields a durable UNKNOWN_TARGET_OUTCOME record with the U5 reason; cursor unchanged", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    await setSubscriptionFixture(db.pool, scenario.scope, id, {
      acknowledgedSourceSequence: 999,
    });
    const res = await read(c, id);
    expect(res[1]).toMatchObject({
      classification: "UNKNOWN",
      state: "UNKNOWN_TARGET_OUTCOME",
      reason_code: "CURSOR_AHEAD_OF_PRODUCER",
      delivery: null,
    });
    const again = await read(c, id);
    expect(again[1]!.request_or_subject_id).toBe(res[1]!.request_or_subject_id);
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.agent_subscription_delivery WHERE subscription_id=$1 AND u5_delivery_status='GAP'`,
        [id],
      ),
    ).toBe(1);
    expect((await sub(id)).acknowledged_source_sequence).toBe("999");
  });

  it("an unknown U5 subscription yields FAILED with the U5 reason; resume is restrictive", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    await setSubscriptionFixture(db.pool, scenario.scope, id, {
      sourceSubscriptionId: randomUUID(),
    });
    const res = await read(c, id);
    expect(res[1]).toMatchObject({
      classification: "RESTRICTED",
      state: "FAILED",
      reason_code: "SUBSCRIPTION_NOT_FOUND_OR_OUT_OF_SCOPE",
    });
    await op(c, id, "PAUSE", 1);
    expect(await op(c, id, "RESUME", 2)).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_RESTRICTED",
    });
  });
});

describe("§7.2 item 11: competing acknowledgement writers", () => {
  it("concurrent ACKs at the same version produce exactly one winner", async () => {
    const c = await consumer();
    const id = String((await subscribe(c)).request_or_subject_id);
    const d = (await read(c, id))[1]!.delivery as Record<string, string>;
    const fields = {
      source_delivery_id: d.delivery_id,
      source_delivery_digest: Buffer.from(
        d.delivery_digest!.replace(/^\\x/, ""),
        "hex",
      ),
    };
    const results = await Promise.all(
      [0, 1, 2].map(() => op(c, id, "ACK", 1, fields)),
    );
    expect(results.filter((r) => r.classification === "SUCCESS")).toHaveLength(
      1,
    );
    expect((await sub(id)).state_version).toBe("2");
  });
});
