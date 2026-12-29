import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  ACCEPT_SQL,
  acceptAndClaim,
  acceptIntent,
  actionState,
  attemptFor,
  beginOnly,
  buildIntent,
  claimFor,
  clearPlatformRestriction,
  deactivatePrincipal,
  expectFailure,
  finish,
  handleOf,
  handoffFor,
  hex,
  inScope,
  reconcileFor,
  recordFor,
  releaseFor,
  revokeConfiguration,
  revokeFixtureReference,
  setSimulatorHealth,
  scoped,
  seedScenario,
  setPlatformRestriction,
  simulator,
  spyAdapter,
  startU4Database,
  tenantCounts,
  type U4Database,
} from "../fixtures/unit4/harness.js";
import { U4_NULL_ADAPTER } from "../../apps/provider-action/src/unit4/index.js";
import { unit4 as testkit } from "../../packages/testkit/src/index.js";

let db: U4Database;
beforeAll(async () => {
  db = await startU4Database();
}, 180000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function acceptRaw(
  scenario: Awaited<ReturnType<typeof seedScenario>>,
  intent: unknown,
  correlationId: string,
  settings: Record<string, string> = {},
) {
  return inScope(
    db.pool,
    "fb_api_runtime",
    {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: scenario.locationId,
      correlationId,
    },
    async (client) => {
      for (const [name, value] of Object.entries(settings))
        await client.query("SELECT set_config($1,$2,true)", [name, value]);
      return (await client.query(ACCEPT_SQL, [JSON.stringify(intent)])).rows[0];
    },
  );
}

describe.sequential(
  "U4 ActionIntent acceptance and atomic Unit 2 reservation",
  () => {
    it("composes exactly one reservation, Unit 2 audit, PENDING outbox, U4 lineage, inbox and U4 audit", async () => {
      const scenario = await seedScenario(db.pool);
      const intent = buildIntent(scenario, randomUUID());
      const accepted = await acceptIntent(db.pool, scenario, intent);
      expect(accepted).toMatchObject({
        action_reservation_id: intent.action_reservation_id,
        classification: "ACCEPTED",
        state: "RESERVED",
        duplicate_provenance_ref: null,
      });
      const reservation = await db.pool.query(
        "SELECT r.state, r.stable_action_key, r.authorization_basis_ref, o.state AS outbox_state, o.payload_hash FROM freebyrd_action_ledger_delivery.action_reservation r JOIN freebyrd_action_ledger_delivery.canonical_event_outbox o ON o.tenant_id=r.tenant_id AND o.action_reservation_id=r.action_reservation_id WHERE r.action_reservation_id=$1",
        [intent.action_reservation_id],
      );
      expect(reservation.rows).toEqual([
        {
          state: "RESERVED",
          stable_action_key: intent.stable_action_key,
          authorization_basis_ref: `U4_INTENT:${intent.intent_id}:${intent.intent_digest}`,
          outbox_state: "PENDING",
          payload_hash: intent.intent_digest,
        },
      ]);
      const audit = await db.pool.query(
        "SELECT event_type, result_code FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND correlation_id=$2 ORDER BY integrity_sequence",
        [scenario.tenantId, intent.correlation_id],
      );
      expect(audit.rows).toEqual([
        { event_type: "RESERVED", result_code: "PERSISTED" },
        { event_type: "U4_ACTION_ACCEPTED", result_code: "RESERVED" },
      ]);
      const lineage = await db.pool.query(
        "SELECT (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_intent_snapshot WHERE action_id=$1) AS snapshots, (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_intent_subject WHERE action_id=$1) AS subjects, (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_bound_parameter WHERE action_id=$1) AS parameters, (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_outcome_plan_snapshot WHERE action_id=$1) AS plans, (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_consumer_inbox WHERE action_id=$1 AND canonical_event_id=$2) AS inbox",
        [accepted.action_id, intent.canonical_event_id],
      );
      expect(lineage.rows[0]).toEqual({
        snapshots: 1,
        subjects: 1,
        parameters: 3,
        plans: 1,
        inbox: 1,
      });
    });

    it("denies missing, malformed, unsupported, fallback-incomplete, tampered and wrong-scope intents with no write", async () => {
      const scenario = await seedScenario(db.pool);
      const other = await seedScenario(db.pool);
      const before = await tenantCounts(db.pool, scenario.tenantId);
      const correlationId = randomUUID();
      const base = buildIntent(scenario, correlationId);
      const cases: Array<[string, unknown, string]> = [
        [
          "fallback",
          buildIntent(scenario, correlationId, {
            fallback_reference_hash: null as unknown as string,
          }),
          "FB_U4_INTENT_FALLBACK_INCOMPLETE",
        ],
        [
          "missing recipient",
          buildIntent(scenario, correlationId, {
            recipient_reference_hash: null as unknown as string,
          }),
          "FB_U4_INTENT_INCOMPLETE",
        ],
        [
          "malformed hash",
          buildIntent(scenario, correlationId, {
            evidence_reference_hash: "NOT-A-HASH",
          }),
          "FB_U4_INTENT_HASH_INVALID",
        ],
        [
          "unsupported code",
          buildIntent(scenario, correlationId, {
            action_code: "PROVIDER_REFUND" as "U4_SYNTHETIC_LOCAL_ACTION",
          }),
          "FB_U4_INTENT_UNSUPPORTED_CODE",
        ],
        [
          "unsupported f-level",
          buildIntent(scenario, correlationId, { f_level: "F2" as "F0" }),
          "FB_U4_INTENT_UNSUPPORTED_CODE",
        ],
        [
          "unsupported profile",
          buildIntent(scenario, correlationId, {
            capability_profile_digest: hex(),
          }),
          "FB_U4_CAPABILITY_PROFILE_UNSUPPORTED",
        ],
        [
          "key with free text",
          buildIntent(scenario, correlationId, {
            stable_action_key: "refund customer@example.com",
          }),
          "FB_U4_INTENT_KEY_INVALID",
        ],
        [
          "subject ordinal gap",
          buildIntent(scenario, correlationId, {
            subjects: [
              {
                subject_ordinal: 2,
                subject_type: "SYNTHETIC_SUBJECT",
                subject_id: randomUUID(),
                subject_reference_hash: hex(),
              },
            ],
          }),
          "FB_U4_INTENT_SUBJECT_INVALID",
        ],
        [
          "parameter two branches",
          buildIntent(scenario, correlationId, {
            parameters: [
              {
                parameter_code: "SYNTHETIC_COUNT",
                value_kind: "INTEGER",
                text_value: "X",
                uuid_value: null,
                integer_value: "1",
                minor_amount_value: null,
                currency_code: null,
                duration_seconds: null,
                use_count: null,
                boolean_value: null,
              },
            ],
          }),
          "FB_U4_INTENT_PARAMETER_INVALID",
        ],
        [
          "reused reservation ids",
          buildIntent(scenario, correlationId, {
            canonical_event_id: base.action_reservation_id,
            action_reservation_id: base.action_reservation_id,
          }),
          "FB_U4_INTENT_RESERVATION_IDS_INVALID",
        ],
        [
          "tampered after digest",
          {
            ...base,
            purpose_code: "U4_SYNTHETIC_ACCEPTANCE_TEST",
            recipient_reference_hash: hex(),
          },
          "FB_U4_INTENT_DIGEST_MISMATCH",
        ],
        [
          "wrong scope tenant",
          buildIntent({ ...scenario, tenantId: other.tenantId }, correlationId),
          "FB_U4_SCOPE_CONTEXT_MISMATCH",
        ],
        [
          "correlation mismatch",
          buildIntent(scenario, randomUUID()),
          "FB_U4_SCOPE_CONTEXT_MISMATCH",
        ],
        [
          "foreign policy decision",
          buildIntent(scenario, correlationId, {
            policy_decision_id: other.policyDecisionId,
          }),
          "FB_U4_ACCEPT_BLOCKED:POLICY_DECISION_UNAVAILABLE",
        ],
        [
          "foreign configuration",
          buildIntent(scenario, correlationId, {
            configuration_revision_id: other.configurationRevisionId,
          }),
          "FB_U4_ACCEPT_BLOCKED:POLICY_DECISION_BINDING_MISMATCH",
        ],
      ];
      for (const [label, intent, message] of cases) {
        const failure = await expectFailure(
          acceptRaw(scenario, intent, correlationId),
        );
        expect(failure.message, label).toBe(message);
      }
      const missingContext = await db.pool.connect();
      try {
        await missingContext.query("SET SESSION AUTHORIZATION fb_api_runtime");
        await missingContext.query("BEGIN");
        const failure = await expectFailure(
          missingContext.query(ACCEPT_SQL, [JSON.stringify(base)]),
        );
        expect(failure.message).toBe("FB_SCOPE_MISSING_TENANT_ID");
      } finally {
        await finish(missingContext, false);
      }
      expect(await tenantCounts(db.pool, scenario.tenantId)).toEqual(before);
    });

    it("rolls back reservation, outbox and audit atomically on every injected Unit 2 failure", async () => {
      const scenario = await seedScenario(db.pool);
      const before = await tenantCounts(db.pool, scenario.tenantId);
      for (const point of [
        "UNIT2_RESERVATION_INJECTED_FAILURE",
        "UNIT2_OUTBOX_INJECTED_FAILURE",
        "UNIT2_AUDIT_INJECTED_FAILURE",
      ] as const) {
        const correlationId = randomUUID();
        const failure = await expectFailure(
          acceptRaw(
            scenario,
            buildIntent(scenario, correlationId),
            correlationId,
            {
              [testkit.U4_UNIT2_FAULT_SETTINGS[point]]: "true",
            },
          ),
        );
        expect(failure.message).toMatch(/^FB_UNIT2_INJECTED_/);
      }
      const crash = await scoped(db.pool, "fb_api_runtime", {
        tenantId: scenario.tenantId,
        principalId: scenario.principalId,
        locationId: null,
      });
      const crashed = await crash.client.query(ACCEPT_SQL, [
        JSON.stringify(buildIntent(scenario, crash.correlationId)),
      ]);
      expect(crashed.rows[0].classification).toBe("ACCEPTED");
      await finish(crash.client, false); // AFTER_RESERVATION_BEFORE_COMMIT
      expect(await tenantCounts(db.pool, scenario.tenantId)).toEqual(before);
    });

    it("returns DUPLICATE for identical/concurrent replays and CONFLICT for a changed digest, with one surviving lineage", async () => {
      const scenario = await seedScenario(db.pool);
      const intent = buildIntent(scenario, randomUUID());
      const concurrent = await Promise.all([
        acceptIntent(db.pool, scenario, intent),
        acceptIntent(db.pool, scenario, intent),
        acceptIntent(db.pool, scenario, intent),
      ]);
      expect(concurrent.map((row) => row.classification).sort()).toEqual([
        "ACCEPTED",
        "DUPLICATE",
        "DUPLICATE",
      ]);
      expect(new Set(concurrent.map((row) => row.action_id)).size).toBe(1);
      const afterFirst = await tenantCounts(db.pool, scenario.tenantId);
      const replay = await acceptIntent(db.pool, scenario, intent);
      expect(replay.classification).toBe("DUPLICATE");
      expect(replay.duplicate_provenance_ref).toBe(
        `INTENT_REPLAY:${replay.action_id}`,
      );
      const changed = buildIntent(scenario, intent.correlation_id, {
        ...intent,
        recipient_reference_hash: hex(),
      });
      const conflict = await acceptIntent(db.pool, scenario, changed);
      expect(conflict.classification).toBe("CONFLICT");
      expect(conflict.action_id).toBe(replay.action_id);
      const sameConsequence = buildIntent(scenario, intent.correlation_id, {
        normalized_consequence_key: intent.normalized_consequence_key,
      });
      const consequence = await acceptIntent(
        db.pool,
        scenario,
        sameConsequence,
      );
      expect(consequence.classification).toBe("DUPLICATE_CONSEQUENCE");
      expect(await tenantCounts(db.pool, scenario.tenantId)).toEqual(
        afterFirst,
      );
      expect(afterFirst).toMatchObject({
        reservations: 1,
        outbox: 1,
        actions: 1,
        inbox: 1,
      });
      const replays = await db.pool.query(
        "SELECT count(*)::int AS n FROM freebyrd_action_ledger_delivery.action_replay_reference WHERE action_id=$1",
        [replay.action_id],
      );
      expect(replays.rows[0].n).toBe(1);
      const auditTypes = await db.pool.query(
        "SELECT event_type, count(*)::int AS n FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND object_type IN ('U4_CONTROLLED_ACTION','ACTION_RESERVATION') GROUP BY event_type ORDER BY event_type",
        [scenario.tenantId],
      );
      expect(auditTypes.rows).toEqual([
        { event_type: "RESERVED", n: 1 },
        { event_type: "U4_ACTION_ACCEPTED", n: 1 },
        { event_type: "U4_ACTION_INTENT_REPLAY_REFERENCED", n: 1 },
      ]);
      expect(afterFirst).toMatchObject({ transitions: 1, attempts: 0 });
    });

    it("refuses to adopt a pre-existing (backfilled) Unit 2 reservation for the same consequence", async () => {
      const scenario = await seedScenario(db.pool);
      const intent = buildIntent(scenario, randomUUID());
      await inScope(
        db.pool,
        "fb_api_runtime",
        {
          tenantId: scenario.tenantId,
          principalId: scenario.principalId,
          locationId: null,
          correlationId: intent.correlation_id,
        },
        async (client) => {
          await client.query(
            "SELECT * FROM freebyrd_action_ledger_delivery.reserve_synthetic_action($1,NULL,'TENANT',$2,$3,$4,$5,$6,'BACKFILL',$7,$8,$9,$10,'backfill')",
            [
              scenario.tenantId,
              randomUUID(),
              intent.normalized_consequence_key,
              randomUUID(),
              intent.action_code,
              `backfill.${randomUUID()}`,
              randomUUID(),
              intent.correlation_id,
              randomUUID(),
              hex(),
            ],
          );
        },
      );
      const before = await tenantCounts(db.pool, scenario.tenantId);
      const failure = await expectFailure(
        acceptIntent(db.pool, scenario, intent),
      );
      expect(failure.message).toBe("FB_U4_RESERVATION_NOT_CREATED:EXISTING");
      expect(await tenantCounts(db.pool, scenario.tenantId)).toEqual(before);
    });

    it("accepts and executes a location-scoped action only in its exact location context", async () => {
      const scenario = await seedScenario(db.pool, true);
      const { claim } = await acceptAndClaim(db.pool, scenario);
      const outcome = await attemptFor(db.pool, scenario, claim);
      expect(outcome.recheck.classification).toBe("ALLOW_LOCAL_SIMULATOR");
      expect(outcome.result?.state).toBe("SIMULATED_ACCEPTANCE_SHAPE");
    });

    it("denies acceptance when the canonical principal is inactive or the platform restriction is active", async () => {
      const scenario = await seedScenario(db.pool);
      await setPlatformRestriction(db.pool, "ACTIVE");
      try {
        const correlationId = randomUUID();
        const failure = await expectFailure(
          acceptRaw(
            scenario,
            buildIntent(scenario, correlationId),
            correlationId,
          ),
        );
        expect(failure.message).toBe(
          "FB_U4_ACCEPT_BLOCKED:PLATFORM_RESTRICTION_ACTIVE",
        );
      } finally {
        await clearPlatformRestriction(db.pool);
      }
      await deactivatePrincipal(db.pool, scenario);
      const correlationId = randomUUID();
      const failure = await expectFailure(
        acceptRaw(
          scenario,
          buildIntent(scenario, correlationId),
          correlationId,
        ),
      );
      expect(failure.message).toBe(
        "FB_U4_ACCEPT_BLOCKED:CANONICAL_SCOPE_INACTIVE_OR_UNKNOWN",
      );
      expect((await tenantCounts(db.pool, scenario.tenantId)).actions).toBe(0);
    });
  },
);

describe.sequential("U4 execution-time recheck and revocation", () => {
  async function blockedCase(
    mutate: (
      scenario: Awaited<ReturnType<typeof seedScenario>>,
    ) => Promise<void>,
    expected: { classification: string; reason: string; state: string },
    options: Parameters<typeof attemptFor>[3] = {},
    overrides: Parameters<typeof acceptAndClaim>[2] = {},
  ) {
    const scenario = await seedScenario(db.pool);
    const { claim } = await acceptAndClaim(db.pool, scenario, overrides);
    await mutate(scenario);
    const spy = spyAdapter(
      options.adapter ?? simulator("SIMULATED_ACCEPTANCE_SHAPE"),
    );
    const outcome = await attemptFor(db.pool, scenario, claim, {
      ...options,
      adapter: spy.adapter,
    });
    expect(outcome.recheck.classification).toBe(expected.classification);
    expect(outcome.recheck.state).toBe(expected.state);
    expect(outcome.result).toBeNull();
    expect(spy.invocations()).toBe(0);
    const recheck = await db.pool.query(
      "SELECT outcome, reason_code FROM freebyrd_action_ledger_delivery.action_execution_recheck WHERE recheck_id=$1",
      [outcome.recheck.recheckId],
    );
    expect(recheck.rows[0]).toEqual({
      outcome: expected.classification,
      reason_code: expected.reason,
    });
    expect((await tenantCounts(db.pool, scenario.tenantId)).attempts).toBe(0);
    return { scenario, claim };
  }

  it("blocks before invocation when the canonical scope becomes inactive after claim", async () => {
    await blockedCase((scenario) => deactivatePrincipal(db.pool, scenario), {
      classification: "BLOCKED",
      reason: "U3_CANONICAL_SCOPE_INACTIVE_OR_UNKNOWN",
      state: "BLOCKED",
    });
  });
  it("blocks before invocation when a platform restriction is published after claim", async () => {
    try {
      await blockedCase(() => setPlatformRestriction(db.pool, "ACTIVE"), {
        classification: "BLOCKED",
        reason: "U3_PLATFORM_RESTRICTION_ACTIVE",
        state: "BLOCKED",
      });
    } finally {
      await clearPlatformRestriction(db.pool);
    }
  });
  it("turns UNKNOWN_HOLD into durable UNKNOWN with one reconciliation request, a fenced claim and a blocked lane (§6 item 6)", async () => {
    const scenario = await seedScenario(db.pool);
    const lane = `u4.lane.${randomUUID()}`;
    const head = await acceptAndClaim(db.pool, scenario, {
      normalized_consequence_key: lane,
    });
    const follower = await acceptIntent(
      db.pool,
      scenario,
      buildIntent(scenario, randomUUID(), {
        normalized_consequence_key: lane,
        action_code: "U4_SYNTHETIC_LOCAL_FOLLOW_UP",
      }),
    );
    const spy = spyAdapter(simulator("SIMULATED_ACCEPTANCE_SHAPE"));
    let held: Awaited<ReturnType<typeof attemptFor>>;
    await setPlatformRestriction(db.pool, "UNKNOWN");
    try {
      held = await attemptFor(db.pool, scenario, head.claim, {
        adapter: spy.adapter,
      });
    } finally {
      await clearPlatformRestriction(db.pool);
    }
    expect(held.recheck).toMatchObject({
      classification: "UNKNOWN_HOLD",
      state: "UNKNOWN",
    });
    expect(held.result).toBeNull();
    expect(spy.invocations()).toBe(0);
    const evidence = await db.pool.query(
      "SELECT r.outcome, r.reason_code, (SELECT claim_status FROM freebyrd_action_ledger_delivery.action_delivery_claim c WHERE c.action_id=r.action_id) AS claim_status, (SELECT array_agg(origin_code) FROM freebyrd_action_ledger_delivery.action_reconciliation_request q WHERE q.action_id=r.action_id) AS origins, (SELECT array_agg(from_state || '>' || to_state ORDER BY to_version) FROM freebyrd_action_ledger_delivery.action_state_transition t WHERE t.action_id=r.action_id) AS transitions FROM freebyrd_action_ledger_delivery.action_execution_recheck r WHERE r.recheck_id=$1",
      [held.recheck.recheckId],
    );
    expect(evidence.rows[0]).toEqual({
      outcome: "UNKNOWN_HOLD",
      reason_code: "U3_PLATFORM_STATE_UNKNOWN",
      claim_status: "HELD",
      origins: ["RECHECK_UNKNOWN_HOLD"],
      transitions: [
        null,
        "RESERVED>DISPATCH_ELIGIBLE",
        "DISPATCH_ELIGIBLE>UNKNOWN",
      ],
    });
    // Facts are now current again, yet a fresh claim cannot turn UNKNOWN into a new attempt, and the lane stays blocked.
    expect((await claimFor(db.pool, scenario)).classification).toBe(
      "NONE_ELIGIBLE",
    );
    expect(
      (await expectFailure(attemptFor(db.pool, scenario, head.claim))).message,
    ).toBe("FB_U4_FENCE_STALE");
    expect(
      (
        await expectFailure(
          releaseFor(
            db.pool,
            scenario,
            head.claim.actionId,
            head.claim.leaseGeneration,
          ),
        )
      ).message,
    ).toBe("FB_U4_FENCE_STALE");
    expect(
      (await reconcileFor(db.pool, scenario, head.accepted.action_id, null))
        .classification,
    ).toBe("DUPLICATE");
    expect(
      (
        await reconcileFor(
          db.pool,
          scenario,
          head.accepted.action_id,
          "EVIDENCE_PENDING",
        )
      ).state,
    ).toBe("PENDING");
    expect((await claimFor(db.pool, scenario)).classification).toBe(
      "NONE_ELIGIBLE",
    );
    expect(
      (
        await reconcileFor(
          db.pool,
          scenario,
          head.accepted.action_id,
          "SYNTHETIC_CONFIRMED_NEGATIVE",
        )
      ).state,
    ).toBe("REJECTED");
    expect((await claimFor(db.pool, scenario)).actionId).toBe(
      follower.action_id,
    );
    expect(await tenantCounts(db.pool, scenario.tenantId)).toMatchObject({
      attempts: 0,
      results: 0,
      reconciliation_requests: 1,
    });
  });
  it("blocks when the configuration state is superseded after claim", async () => {
    await blockedCase((scenario) => revokeConfiguration(db.pool, scenario), {
      classification: "BLOCKED",
      reason: "U3_CONFIGURATION_STATE_NOT_CURRENT",
      state: "BLOCKED",
    });
  });
  it("blocks on restrictive revocation of approval/cap/evidence/fallback references", async () => {
    const scenario = await seedScenario(db.pool);
    const evidence = hex();
    const fallback = hex();
    const first = await acceptAndClaim(db.pool, scenario, {
      evidence_reference_hash: evidence,
    });
    await revokeFixtureReference(db.pool, scenario.tenantId, evidence);
    const revoked = await attemptFor(db.pool, scenario, first.claim);
    expect(revoked.recheck.classification).toBe("BLOCKED");
    const second = await acceptAndClaim(db.pool, scenario, {
      fallback_reference_hash: fallback,
    });
    await revokeFixtureReference(db.pool, scenario.tenantId, fallback);
    const fallbackRevoked = await attemptFor(db.pool, scenario, second.claim);
    expect(fallbackRevoked.recheck.classification).toBe("BLOCKED");
    const reasons = await db.pool.query(
      "SELECT reason_code FROM freebyrd_action_ledger_delivery.action_execution_recheck WHERE recheck_id = ANY($1::uuid[])",
      [[revoked.recheck.recheckId, fallbackRevoked.recheck.recheckId]],
    );
    expect(reasons.rows.map((row) => row.reason_code)).toEqual([
      "REFERENCE_REVOKED",
      "REFERENCE_REVOKED",
    ]);
  });
  it("blocks on degraded synthetic health, NULL_ADAPTER, a declared U6 reference and a tampered snapshot", async () => {
    try {
      await blockedCase(() => setSimulatorHealth(db.pool, "DEGRADED"), {
        classification: "BLOCKED",
        reason: "SYNTHETIC_HEALTH_UNAVAILABLE",
        state: "BLOCKED",
      });
    } finally {
      await setSimulatorHealth(db.pool, "HEALTHY");
    }
    await blockedCase(
      async () => undefined,
      {
        classification: "BLOCKED",
        reason: "PROVIDER_BINDING_UNAVAILABLE",
        state: "BLOCKED",
      },
      { adapter: U4_NULL_ADAPTER },
    );
    await blockedCase(
      async () => undefined,
      {
        classification: "BLOCKED",
        reason: "U6_CAPABILITY_FACT_UNAVAILABLE",
        state: "BLOCKED",
      },
      {},
      {
        u6_capability_reference_id: randomUUID(),
        u6_capability_reference_digest: hex(),
      },
    );
    await blockedCase(
      async (scenario) => {
        await db.pool.query(
          "UPDATE freebyrd_action_ledger_delivery.action_intent_snapshot SET intent_digest=$2 WHERE tenant_id=$1",
          [scenario.tenantId, hex()],
        );
      },
      {
        classification: "BLOCKED",
        reason: "INTENT_DIGEST_MISMATCH",
        state: "BLOCKED",
      },
    );
  });
  it("blocks when the action revision changes after claim (harness fault injection)", async () => {
    await blockedCase(
      async (scenario) => {
        await db.pool.query(
          "UPDATE freebyrd_action_ledger_delivery.action_delivery_claim SET state_version_at_claim=state_version_at_claim-1 WHERE tenant_id=$1",
          [scenario.tenantId],
        );
      },
      {
        classification: "BLOCKED",
        reason: "ACTION_REVISION_CHANGED",
        state: "BLOCKED",
      },
    );
  });
  it("rejects a wrong principal, a stale token, an expired lease and a second recheck after the attempt", async () => {
    const scenario = await seedScenario(db.pool);
    const { claim } = await acceptAndClaim(db.pool, scenario);
    expect(
      (
        await expectFailure(
          attemptFor(db.pool, scenario, { ...claim, claimToken: randomUUID() }),
        )
      ).message,
    ).toBe("FB_U4_FENCE_STALE");
    expect(
      (
        await expectFailure(
          attemptFor(db.pool, scenario, claim, { principalId: randomUUID() }),
        )
      ).message,
    ).toBe("FB_U4_PRINCIPAL_MISMATCH");
    await beginOnly(db.pool, scenario, claim);
    expect(
      (await expectFailure(beginOnly(db.pool, scenario, claim))).message,
    ).toBe("FB_U4_STATE_NOT_DISPATCH_ELIGIBLE");
    const short = await seedScenario(db.pool);
    const expiring = await acceptAndClaim(db.pool, short, {}, 1);
    await sleep(1300);
    expect(
      (await expectFailure(attemptFor(db.pool, short, expiring.claim))).message,
    ).toBe("FB_U4_LEASE_EXPIRED");
    expect((await tenantCounts(db.pool, short.tenantId)).attempts).toBe(0);
  });
});

describe.sequential("U4 worker lanes, leases, fencing and recovery", () => {
  it("claims only the causal-lane head and never a global FIFO", async () => {
    const scenario = await seedScenario(db.pool);
    const lane = `u4.lane.${randomUUID()}`;
    const head = await acceptIntent(
      db.pool,
      scenario,
      buildIntent(scenario, randomUUID(), { normalized_consequence_key: lane }),
    );
    const follower = await acceptIntent(
      db.pool,
      scenario,
      buildIntent(scenario, randomUUID(), {
        normalized_consequence_key: lane,
        action_code: "U4_SYNTHETIC_LOCAL_FOLLOW_UP",
      }),
    );
    const otherLane = await acceptIntent(
      db.pool,
      scenario,
      buildIntent(scenario, randomUUID()),
    );
    const first = await claimFor(db.pool, scenario);
    expect(first.actionId).toBe(head.action_id);
    const second = await claimFor(db.pool, scenario);
    expect(second.actionId).toBe(otherLane.action_id);
    expect((await claimFor(db.pool, scenario)).classification).toBe(
      "NONE_ELIGIBLE",
    );
    await attemptFor(db.pool, scenario, handleOf(first));
    const third = await claimFor(db.pool, scenario);
    expect(third.actionId).toBe(follower.action_id);
  });

  it("lets exactly one of several concurrent workers claim a single eligible head", async () => {
    const scenario = await seedScenario(db.pool);
    await acceptIntent(db.pool, scenario, buildIntent(scenario, randomUUID()));
    const claims = await Promise.all(
      Array.from({ length: 5 }, () => claimFor(db.pool, scenario)),
    );
    expect(
      claims.filter((claim) => claim.classification === "CLAIMED"),
    ).toHaveLength(1);
  });

  it("stores only the claim-token hash and never the raw token", async () => {
    const scenario = await seedScenario(db.pool);
    const { claim } = await acceptAndClaim(db.pool, scenario);
    const leak = await db.pool.query(
      "SELECT (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_delivery_claim c WHERE c.tenant_id=$1 AND (c.claim_token_hash=$2 OR c.claim_token_hash=encode(sha256(convert_to($2,'UTF8')),'hex'))) AS claim_rows, (SELECT count(*)::int FROM freebyrd_evidence_audit.audit_event e WHERE e.tenant_id=$1 AND (e.stable_action_key LIKE '%'||$2||'%' OR e.canonical_payload_hash=$2)) AS audit_rows",
      [scenario.tenantId, claim.claimToken],
    );
    expect(leak.rows[0]).toEqual({ claim_rows: 1, audit_rows: 0 });
    const hashOnly = await db.pool.query(
      "SELECT claim_token_hash <> $2 AS hashed FROM freebyrd_action_ledger_delivery.action_delivery_claim WHERE tenant_id=$1",
      [scenario.tenantId, claim.claimToken],
    );
    expect(hashOnly.rows[0].hashed).toBe(true);
  });

  it("releases an expired pre-attempt claim for a new generation that must recheck; the stale claimant cannot write", async () => {
    const scenario = await seedScenario(db.pool);
    const { claim } = await acceptAndClaim(db.pool, scenario, {}, 1);
    expect(
      (
        await expectFailure(
          releaseFor(db.pool, scenario, claim.actionId, claim.leaseGeneration),
        )
      ).message,
    ).toBe("FB_U4_CLAIM_NOT_EXPIRED");
    await sleep(1300);
    const released = await releaseFor(
      db.pool,
      scenario,
      claim.actionId,
      claim.leaseGeneration,
    );
    expect(released).toMatchObject({
      classification: "RELEASED_PRE_ATTEMPT",
      state: "DISPATCH_ELIGIBLE",
    });
    const reclaim = await claimFor(db.pool, scenario);
    expect(reclaim).toMatchObject({
      actionId: claim.actionId,
      leaseGeneration: "2",
    });
    expect(
      (await expectFailure(attemptFor(db.pool, scenario, claim))).message,
    ).toBe("FB_U4_FENCE_STALE");
    const outcome = await attemptFor(db.pool, scenario, handleOf(reclaim));
    expect(outcome.recheck.classification).toBe("ALLOW_LOCAL_SIMULATOR");
  });

  it("turns an expired post-attempt claim without a result into UNKNOWN with one reconciliation request and no reissue", async () => {
    const scenario = await seedScenario(db.pool);
    const { claim } = await acceptAndClaim(db.pool, scenario, {}, 2);
    const begun = await beginOnly(db.pool, scenario, claim);
    expect(begun.state).toBe("ATTEMPTED");
    await sleep(2300);
    const recovered = await releaseFor(
      db.pool,
      scenario,
      claim.actionId,
      claim.leaseGeneration,
    );
    expect(recovered).toMatchObject({
      classification: "UNKNOWN_POST_ATTEMPT",
      state: "UNKNOWN",
    });
    expect(
      (
        await expectFailure(
          recordFor(db.pool, scenario, claim, "SIMULATED_ACCEPTANCE_SHAPE"),
        )
      ).message,
    ).toBe("FB_U4_FENCE_STALE");
    expect((await claimFor(db.pool, scenario)).classification).toBe(
      "NONE_ELIGIBLE",
    );
    expect(await tenantCounts(db.pool, scenario.tenantId)).toMatchObject({
      attempts: 1,
      results: 0,
      reconciliation_requests: 1,
    });
    const origin = await db.pool.query(
      "SELECT origin_code, reissue_permitted FROM freebyrd_action_ledger_delivery.action_reconciliation_request WHERE tenant_id=$1",
      [scenario.tenantId],
    );
    expect(origin.rows).toEqual([
      { origin_code: "CLAIM_EXPIRED_POST_ATTEMPT", reissue_permitted: false },
    ]);
  });

  it("leaves no partial state across claim/attempt/result/reconciliation crash windows and never duplicates the simulated action", async () => {
    const scenario = await seedScenario(db.pool);
    await acceptIntent(db.pool, scenario, buildIntent(scenario, randomUUID()));
    const claimCrash = await scoped(db.pool, "fb_worker_runtime", {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: null,
    });
    await claimCrash.client.query(
      "SELECT * FROM freebyrd_action_ledger_delivery.claim_local_dispatch_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1, $1::jsonb))",
      [
        JSON.stringify({
          contract_version: "freebyrd.u4.dispatch-claim/1",
          request_id: randomUUID(),
          tenant_id: scenario.tenantId,
          location_id: null,
          scope_kind: "TENANT",
          principal_id: scenario.principalId,
          correlation_id: claimCrash.correlationId,
          worker_id: randomUUID(),
          lease_seconds: 60,
        }),
      ],
    );
    await finish(claimCrash.client, false); // AFTER_CLAIM_BEFORE_COMMIT
    const claim = handleOf(await claimFor(db.pool, scenario));
    expect(claim.leaseGeneration).toBe("1");
    const attemptCrash = await scoped(db.pool, "fb_provider_action_runtime", {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: null,
    });
    await attemptCrash.client.query(
      "SELECT * FROM freebyrd_action_ledger_delivery.recheck_and_begin_simulated_attempt_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1, $1::jsonb))",
      [
        JSON.stringify({
          contract_version: "freebyrd.u4.execution-attempt/1",
          request_id: randomUUID(),
          tenant_id: scenario.tenantId,
          location_id: null,
          scope_kind: "TENANT",
          principal_id: scenario.principalId,
          correlation_id: attemptCrash.correlationId,
          action_id: claim.actionId,
          attempt_id: claim.attemptId,
          claim_token: claim.claimToken,
          lease_generation: claim.leaseGeneration,
          adapter_code: "LOCAL_SIMULATOR",
        }),
      ],
    );
    await finish(attemptCrash.client, false); // AFTER_ATTEMPT_BEGIN_BEFORE_COMMIT
    expect((await actionState(db.pool, claim.actionId)).state_code).toBe(
      "DISPATCH_ELIGIBLE",
    );
    await beginOnly(db.pool, scenario, claim); // AFTER_ATTEMPT_BEFORE_RESULT window opens
    const resultCrash = await scoped(db.pool, "fb_provider_action_runtime", {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: null,
    });
    const fact = simulator("TIMEOUT").invoke({
      actionDigest: hex(),
      claimDigest: hex(),
      referenceDigest: hex(),
    });
    await resultCrash.client.query(
      "SELECT * FROM freebyrd_action_ledger_delivery.record_simulator_result_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1, $1::jsonb))",
      [
        JSON.stringify({
          contract_version: "freebyrd.u4.simulator-result/1",
          request_id: randomUUID(),
          tenant_id: scenario.tenantId,
          location_id: null,
          scope_kind: "TENANT",
          principal_id: scenario.principalId,
          correlation_id: resultCrash.correlationId,
          action_id: claim.actionId,
          attempt_id: claim.attemptId,
          claim_token: claim.claimToken,
          lease_generation: claim.leaseGeneration,
          result_class: fact.resultClass,
          origin: fact.origin,
          claim_ceiling: fact.claimCeiling,
          authoritativeness: fact.authoritativeness,
          protocol_version: fact.protocolVersion,
          fixture_version: fact.fixtureVersion,
          redaction_version: fact.redactionVersion,
          simulator_digest: fact.simulatorDigest,
          run_reference: fact.runReference,
        }),
      ],
    );
    await finish(resultCrash.client, false); // AFTER_RESULT_BEFORE_COMMIT
    expect((await actionState(db.pool, claim.actionId)).state_code).toBe(
      "ATTEMPTED",
    );
    const recorded = await recordFor(db.pool, scenario, claim, "TIMEOUT");
    expect(recorded.state).toBe("UNKNOWN");
    const reconciliationCrash = await scoped(db.pool, "fb_verification", {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: null,
    });
    await reconciliationCrash.client.query(
      "SELECT * FROM freebyrd_action_ledger_delivery.request_reconciliation_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_reconciliation_request_v1, $1::jsonb))",
      [
        JSON.stringify({
          contract_version: "freebyrd.u4.reconciliation-request/1",
          request_id: randomUUID(),
          tenant_id: scenario.tenantId,
          location_id: null,
          scope_kind: "TENANT",
          principal_id: scenario.principalId,
          correlation_id: reconciliationCrash.correlationId,
          action_id: claim.actionId,
          request_kind: "DISPOSITION",
          disposition_code: "SYNTHETIC_CONFIRMED_NEGATIVE",
          evidence_reference_hash: hex(),
        }),
      ],
    );
    await finish(reconciliationCrash.client, false); // AFTER_RECONCILIATION_BEFORE_COMMIT
    expect((await actionState(db.pool, claim.actionId)).state_code).toBe(
      "UNKNOWN",
    );
    expect(await tenantCounts(db.pool, scenario.tenantId)).toMatchObject({
      actions: 1,
      attempts: 1,
      results: 1,
      reconciliation_requests: 1,
    });
  });
});

describe.sequential(
  "U4 adapter truth, outcome, reconciliation and verification handoff",
  () => {
    it("maps every deterministic simulator class without overclaiming truth", async () => {
      const expected = {
        SUBMISSION_SHAPE: "SUBMITTED",
        SIMULATED_ACCEPTANCE_SHAPE: "SIMULATED_ACCEPTANCE_SHAPE",
        REJECTED: "REJECTED",
        TIMEOUT: "UNKNOWN",
        PARTIAL: "UNKNOWN",
        CONTRADICTORY: "UNKNOWN",
      } as const;
      for (const [resultClass, state] of Object.entries(expected)) {
        const scenario = await seedScenario(db.pool);
        const { claim } = await acceptAndClaim(db.pool, scenario);
        const outcome = await attemptFor(db.pool, scenario, claim, {
          adapter: simulator(resultClass as keyof typeof expected),
        });
        expect(outcome.result?.state, resultClass).toBe(state);
        const truth = await db.pool.query(
          "SELECT origin, claim_ceiling, authoritativeness, source_class FROM freebyrd_action_ledger_delivery.action_execution_result WHERE tenant_id=$1",
          [scenario.tenantId],
        );
        expect(truth.rows).toEqual([
          {
            origin: "LOCAL_SIMULATOR",
            claim_ceiling: "SIMULATOR_TEST_ONLY",
            authoritativeness: "NON_AUTHORITATIVE",
            source_class: "LOCAL_SIMULATOR",
          },
        ]);
        const counts = await tenantCounts(db.pool, scenario.tenantId);
        expect(counts.reconciliation_requests, resultClass).toBe(
          state === "UNKNOWN" ? 1 : 0,
        );
      }
    });

    it("rejects a simulator result that claims provider or authoritative truth", async () => {
      const scenario = await seedScenario(db.pool);
      const { claim } = await acceptAndClaim(db.pool, scenario);
      await beginOnly(db.pool, scenario, claim);
      const failure = await expectFailure(
        inScope(
          db.pool,
          "fb_provider_action_runtime",
          {
            tenantId: scenario.tenantId,
            principalId: scenario.principalId,
            locationId: null,
          },
          async (client, correlationId) =>
            client.query(
              "SELECT * FROM freebyrd_action_ledger_delivery.record_simulator_result_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1, $1::jsonb))",
              [
                JSON.stringify({
                  contract_version: "freebyrd.u4.simulator-result/1",
                  request_id: randomUUID(),
                  tenant_id: scenario.tenantId,
                  location_id: null,
                  scope_kind: "TENANT",
                  principal_id: scenario.principalId,
                  correlation_id: correlationId,
                  action_id: claim.actionId,
                  attempt_id: claim.attemptId,
                  claim_token: claim.claimToken,
                  lease_generation: claim.leaseGeneration,
                  result_class: "SIMULATED_ACCEPTANCE_SHAPE",
                  origin: "PROVIDER",
                  claim_ceiling: "SIMULATOR_TEST_ONLY",
                  authoritativeness: "AUTHORITATIVE",
                  protocol_version: "p/1",
                  fixture_version: "f/1",
                  redaction_version: "r/1",
                  simulator_digest: hex(),
                  run_reference: randomUUID(),
                }),
              ],
            ),
        ),
      );
      expect(failure.message).toBe("FB_U4_SIMULATOR_TRUTH_CLAIM_INVALID");
    });

    it("returns DUPLICATE for an identical result replay and refuses a conflicting one", async () => {
      const scenario = await seedScenario(db.pool);
      const { claim } = await acceptAndClaim(db.pool, scenario);
      const outcome = await attemptFor(db.pool, scenario, claim);
      const fact = outcome.result!.fact;
      const replay = await inScope(
        db.pool,
        "fb_provider_action_runtime",
        {
          tenantId: scenario.tenantId,
          principalId: scenario.principalId,
          locationId: null,
        },
        async (client) => {
          const { createU4ProviderActionComposition } =
            await import("../../apps/provider-action/src/unit4/index.js");
          return createU4ProviderActionComposition({
            executor: client,
            newRequestId: randomUUID,
          }).recordResult(
            {
              tenantId: scenario.tenantId,
              locationId: null,
              scopeKind: "TENANT",
              principalId: scenario.principalId,
              correlationId: (
                await client.query(
                  "SELECT current_setting('app.correlation_id') AS c",
                )
              ).rows[0].c,
            },
            claim,
            fact,
          );
        },
      );
      expect(replay.classification).toBe("DUPLICATE");
      expect(replay.resultId).toBe(outcome.result!.resultId);
      expect(
        (await expectFailure(recordFor(db.pool, scenario, claim, "REJECTED")))
          .message,
      ).toBe("FB_U4_RESULT_CONFLICT");
    });

    it("preserves reconciliation history, never reissues and never returns UNKNOWN to a dispatchable state", async () => {
      const scenario = await seedScenario(db.pool);
      const { claim, accepted } = await acceptAndClaim(db.pool, scenario);
      await attemptFor(db.pool, scenario, claim, {
        adapter: simulator("PARTIAL"),
      });
      const request = await reconcileFor(
        db.pool,
        scenario,
        accepted.action_id,
        null,
      );
      expect(request.classification).toBe("DUPLICATE");
      expect(
        (
          await reconcileFor(
            db.pool,
            scenario,
            accepted.action_id,
            "HOLD_UNKNOWN",
          )
        ).state,
      ).toBe("UNKNOWN");
      expect(
        (
          await reconcileFor(
            db.pool,
            scenario,
            accepted.action_id,
            "FALLBACK_REQUESTED",
          )
        ).state,
      ).toBe("UNKNOWN");
      expect(
        (
          await reconcileFor(
            db.pool,
            scenario,
            accepted.action_id,
            "EVIDENCE_PENDING",
          )
        ).state,
      ).toBe("PENDING");
      expect((await claimFor(db.pool, scenario)).classification).toBe(
        "NONE_ELIGIBLE",
      );
      expect(
        (
          await reconcileFor(
            db.pool,
            scenario,
            accepted.action_id,
            "SYNTHETIC_CONFIRMED_NEGATIVE",
          )
        ).state,
      ).toBe("REJECTED");
      expect(
        (
          await expectFailure(
            reconcileFor(db.pool, scenario, accepted.action_id, "HOLD_UNKNOWN"),
          )
        ).message,
      ).toBe("FB_U4_RECONCILIATION_NOT_APPLICABLE");
      const history = await db.pool.query(
        "SELECT event_sequence, disposition_code, prior_state, resulting_state FROM freebyrd_action_ledger_delivery.action_reconciliation_event WHERE action_id=$1 ORDER BY event_sequence",
        [accepted.action_id],
      );
      expect(
        history.rows.map(
          (row) =>
            `${row.event_sequence}:${row.disposition_code}:${row.prior_state}>${row.resulting_state}`,
        ),
      ).toEqual([
        "1:HOLD_UNKNOWN:UNKNOWN>UNKNOWN",
        "2:FALLBACK_REQUESTED:UNKNOWN>UNKNOWN",
        "3:EVIDENCE_PENDING:UNKNOWN>PENDING",
        "4:SYNTHETIC_CONFIRMED_NEGATIVE:PENDING>REJECTED",
      ]);
      expect(await tenantCounts(db.pool, scenario.tenantId)).toMatchObject({
        attempts: 1,
        results: 1,
        reservations: 1,
      });
      const fresh = await seedScenario(db.pool);
      const done = await acceptAndClaim(db.pool, fresh);
      await attemptFor(db.pool, fresh, done.claim);
      expect(
        (
          await expectFailure(
            reconcileFor(db.pool, fresh, done.accepted.action_id, null),
          )
        ).message,
      ).toBe("FB_U4_RECONCILIATION_NOT_APPLICABLE");
    });

    it("creates a synthetic verification handoff only from exact simulator evidence and never closes a case", async () => {
      const scenario = await seedScenario(db.pool);
      const { claim, accepted } = await acceptAndClaim(db.pool, scenario);
      const outcome = await attemptFor(db.pool, scenario, claim);
      const result = outcome.result!;
      expect(
        (
          await expectFailure(
            handoffFor(
              db.pool,
              scenario,
              accepted.action_id,
              "SYNTHETIC_VERIFIED",
              hex(),
              result.resultId,
            ),
          )
        ).message,
      ).toBe("FB_U4_HANDOFF_EVIDENCE_INVALID");
      expect(
        (
          await expectFailure(
            handoffFor(
              db.pool,
              scenario,
              accepted.action_id,
              "UNRESOLVED",
              result.fact.simulatorDigest,
              null,
            ),
          )
        ).message,
      ).toBe("FB_U4_HANDOFF_STATE_INVALID");
      const handoff = await handoffFor(
        db.pool,
        scenario,
        accepted.action_id,
        "SYNTHETIC_VERIFIED",
        result.fact.simulatorDigest,
        result.resultId,
      );
      expect(handoff).toMatchObject({
        classification: "HANDOFF_RECORDED",
        state: "VERIFIED_SYNTHETIC_EVIDENCE",
      });
      const replay = await handoffFor(
        db.pool,
        scenario,
        accepted.action_id,
        "SYNTHETIC_VERIFIED",
        result.fact.simulatorDigest,
        result.resultId,
      );
      expect(replay.classification).toBe("DUPLICATE");
      const row = await db.pool.query(
        "SELECT closes_case, claim_ceiling, authoritativeness FROM freebyrd_action_ledger_delivery.action_verification_handoff WHERE handoff_id=$1",
        [handoff.handoff_id],
      );
      expect(row.rows).toEqual([
        {
          closes_case: false,
          claim_ceiling: "SIMULATOR_TEST_ONLY",
          authoritativeness: "NON_AUTHORITATIVE",
        },
      ]);
      const unknownScenario = await seedScenario(db.pool);
      const unknown = await acceptAndClaim(db.pool, unknownScenario);
      const unknownOutcome = await attemptFor(
        db.pool,
        unknownScenario,
        unknown.claim,
        { adapter: simulator("CONTRADICTORY") },
      );
      expect(
        (
          await expectFailure(
            handoffFor(
              db.pool,
              unknownScenario,
              unknown.accepted.action_id,
              "SYNTHETIC_VERIFIED",
              unknownOutcome.result!.fact.simulatorDigest,
              unknownOutcome.result!.resultId,
            ),
          )
        ).message,
      ).toBe("FB_U4_HANDOFF_STATE_INVALID");
      const unresolved = await handoffFor(
        db.pool,
        unknownScenario,
        unknown.accepted.action_id,
        "UNRESOLVED",
        unknownOutcome.result!.fact.simulatorDigest,
        unknownOutcome.result!.resultId,
      );
      expect(unresolved).toMatchObject({
        classification: "HANDOFF_RECORDED",
        state: "UNKNOWN",
      });
    });

    it("keeps every tenant audit chain verifiable after the full lifecycle", async () => {
      const scenario = await seedScenario(db.pool);
      const { claim } = await acceptAndClaim(db.pool, scenario);
      await attemptFor(db.pool, scenario, claim);
      const verified = await inScope(
        db.pool,
        "fb_verification",
        {
          tenantId: scenario.tenantId,
          principalId: scenario.principalId,
          locationId: null,
        },
        async (client) =>
          (
            await client.query(
              "SELECT freebyrd_evidence_audit.verify_audit_chain($1) AS ok",
              [scenario.tenantId],
            )
          ).rows[0].ok,
      );
      expect(verified).toBe(true);
      const events = await db.pool.query(
        "SELECT event_type FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND object_type='U4_CONTROLLED_ACTION' ORDER BY integrity_sequence",
        [scenario.tenantId],
      );
      expect(events.rows.map((row) => row.event_type)).toEqual([
        "U4_ACTION_ACCEPTED",
        "U4_DISPATCH_CLAIMED",
        "U4_RECHECK_ALLOW_LOCAL_SIMULATOR",
        "U4_SIMULATOR_RESULT_RECORDED",
      ]);
    });
  },
);
