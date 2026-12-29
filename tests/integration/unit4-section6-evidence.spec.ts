import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  acceptAndClaim,
  acceptIntent,
  ACCEPT_SQL,
  attemptFor,
  buildIntent,
  claimFor,
  expectFailure,
  hex,
  inScope,
  revokeFixtureReference,
  seedScenario,
  setSimulatorHealth,
  simulator,
  startU4Database,
  tenantCounts,
  type U4Database,
  type U4Scenario,
} from "../fixtures/unit4/harness.js";
import { U4_SEALED_PROFILE } from "../../packages/modules/action-ledger-delivery/src/unit4/index.js";

let db: U4Database;
beforeAll(async () => {
  db = await startU4Database();
}, 180000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const M107_SQL =
  "SELECT * FROM freebyrd_policy_action.read_current_u4_recheck_fact_v1(jsonb_populate_record(NULL::freebyrd_policy_action.fb_u3_u4_current_fact_read_request_v1, $1::jsonb))";
const bytea = (hexDigest: string) => `\\x${hexDigest}`;

/** Calls M107 exactly as its sole grantee (the U4 definer) would, in the scenario's context. */
async function readFact(
  scenario: U4Scenario,
  overrides: Record<string, unknown> = {},
) {
  return inScope(
    db.pool,
    "fb_action_ledger_delivery_definer",
    {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: scenario.locationId,
    },
    async (client, correlationId) =>
      (
        await client.query(M107_SQL, [
          JSON.stringify({
            contract_name: "freebyrd.u3-current-fact-read/1",
            request_id: randomUUID(),
            idempotency_key: randomUUID(),
            tenant_id: scenario.tenantId,
            location_id: scenario.locationId,
            scope_kind: scenario.scopeKind,
            principal_id: scenario.principalId,
            correlation_id: correlationId,
            action_intent_id: randomUUID(),
            action_intent_digest: bytea(hex()),
            policy_decision_id: scenario.policyDecisionId,
            configuration_revision_id: scenario.configurationRevisionId,
            configuration_state_event_id: scenario.configurationStateEventId,
            authority_assignment_id: scenario.assignmentId,
            required_capability_profile_code: U4_SEALED_PROFILE.code,
            required_capability_profile_digest: bytea(
              U4_SEALED_PROFILE.capabilityProfileDigest,
            ),
            required_recheck_profile_digest: bytea(
              U4_SEALED_PROFILE.recheckProfileDigest,
            ),
            ...overrides,
          }),
        ])
      ).rows[0],
  );
}

type AssignmentShape = Readonly<{
  code: "OWNER_EFFECTIVE_STATE" | "CONFIGURATION_DRAFTER";
  synthetic: boolean;
  fromOffset: string;
  untilOffset: string | null;
  events: readonly string[];
}>;

/** Harness-controlled synthetic Unit 3 assignment fixture for the scenario principal. */
async function insertAssignment(
  scenario: U4Scenario,
  shape: AssignmentShape,
): Promise<string> {
  const assignmentId = randomUUID();
  const reference = hex();
  const origin =
    shape.code === "CONFIGURATION_DRAFTER"
      ? "OWNER_DRAFTER_ASSIGNMENT"
      : "EXTERNAL_BOOTSTRAP";
  const kind =
    shape.code === "CONFIGURATION_DRAFTER"
      ? null
      : shape.synthetic
        ? "SYNTHETIC_TEST_FIXTURE"
        : "EXTERNAL_AUTHORITATIVE_ONBOARDING_AUDIT";
  await inScope(
    db.pool,
    "fb_configuration_authority_definer",
    {
      tenantId: scenario.tenantId,
      principalId: scenario.principalId,
      locationId: null,
    },
    async (client) => {
      await client.query(
        `INSERT INTO freebyrd_configuration_authority.authority_assignment(authority_assignment_id,tenant_id,principal_id,authority_code,assignment_origin,source_reference_hash,evidence_reference_hash,bootstrap_audit_reference_kind,bootstrap_audit_reference_hash,is_synthetic,effective_from,effective_until,schema_version) VALUES($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,clock_timestamp() + $10::interval,clock_timestamp() + $11::interval,1)`,
        [
          assignmentId,
          scenario.tenantId,
          scenario.principalId,
          shape.code,
          origin,
          reference,
          kind,
          kind ? reference : null,
          shape.synthetic,
          shape.fromOffset,
          shape.untilOffset,
        ],
      );
      let sequence = 0;
      for (const eventType of shape.events) {
        sequence += 1;
        await client.query(
          "INSERT INTO freebyrd_configuration_authority.authority_assignment_event(authority_assignment_event_id,tenant_id,authority_assignment_id,event_sequence,event_type,actor_principal_id,actor_assignment_id,reason_code,evidence_reference_hash,event_payload_hash,schema_version) VALUES($1,$2,$3,$4,$5,NULL,NULL,'SYNTHETIC_FIXTURE',$6,$6,1)",
          [
            randomUUID(),
            scenario.tenantId,
            assignmentId,
            sequence,
            eventType,
            hex(),
          ],
        );
      }
    },
  );
  return assignmentId;
}

describe.sequential(
  "§6 item 1 — sealed profile digests are exact and never caller-selectable",
  () => {
    it("accepts only the exact sealed pair and rejects every mismatched or unknown pair at acceptance", async () => {
      const scenario = await seedScenario(db.pool);
      const correlationId = randomUUID();
      const before = await tenantCounts(db.pool, scenario.tenantId);
      const mismatches: Array<[string, Record<string, unknown>]> = [
        ["unknown code", { capability_profile_code: "U4_PROVIDER_PROFILE_V1" }],
        ["wrong capability digest", { capability_profile_digest: hex() }],
        ["wrong recheck digest", { recheck_profile_digest: hex() }],
        [
          "swapped pair",
          {
            capability_profile_digest: U4_SEALED_PROFILE.recheckProfileDigest,
            recheck_profile_digest: U4_SEALED_PROFILE.capabilityProfileDigest,
          },
        ],
      ];
      for (const [label, override] of mismatches) {
        const intent = buildIntent(
          scenario,
          correlationId,
          override as Parameters<typeof buildIntent>[2],
        );
        const failure = await expectFailure(
          inScope(
            db.pool,
            "fb_api_runtime",
            {
              tenantId: scenario.tenantId,
              principalId: scenario.principalId,
              locationId: null,
              correlationId,
            },
            async (client) =>
              client.query(ACCEPT_SQL, [JSON.stringify(intent)]),
          ),
        );
        expect(failure.message, label).toBe(
          "FB_U4_CAPABILITY_PROFILE_UNSUPPORTED",
        );
      }
      expect(await tenantCounts(db.pool, scenario.tenantId)).toEqual(before);
      expect(
        (
          await acceptIntent(
            db.pool,
            scenario,
            buildIntent(scenario, randomUUID()),
          )
        ).classification,
      ).toBe("ACCEPTED");
    });

    it("has M107 reject every non-exact pair independently", async () => {
      const scenario = await seedScenario(db.pool);
      expect((await readFact(scenario)).local_simulator_disposition).toBe(
        "LOCAL_SYNTHETIC_ELIGIBLE",
      );
      for (const override of [
        { required_capability_profile_code: "U4_PROVIDER_PROFILE_V1" },
        { required_capability_profile_digest: bytea(hex()) },
        { required_recheck_profile_digest: bytea(hex()) },
        {
          required_capability_profile_digest: bytea(
            U4_SEALED_PROFILE.recheckProfileDigest,
          ),
          required_recheck_profile_digest: bytea(
            U4_SEALED_PROFILE.capabilityProfileDigest,
          ),
        },
      ]) {
        const fact = await readFact(scenario, override);
        expect(fact, JSON.stringify(override)).toMatchObject({
          local_simulator_disposition: "BLOCKED",
          reason_code: "CAPABILITY_PROFILE_UNSUPPORTED",
        });
      }
    });

    it("re-compares the profile at execution time against a fresh M107 result", async () => {
      const scenario = await seedScenario(db.pool);
      const { claim } = await acceptAndClaim(db.pool, scenario);
      await db.pool.query(
        "UPDATE freebyrd_action_ledger_delivery.action_intent_snapshot SET recheck_profile_digest=$2 WHERE tenant_id=$1",
        [scenario.tenantId, hex()],
      );
      const outcome = await attemptFor(db.pool, scenario, claim);
      expect(outcome.recheck).toMatchObject({
        classification: "BLOCKED",
        state: "BLOCKED",
      });
      const reason = await db.pool.query(
        "SELECT reason_code FROM freebyrd_action_ledger_delivery.action_execution_recheck WHERE recheck_id=$1",
        [outcome.recheck.recheckId],
      );
      expect(reason.rows[0].reason_code).toBe(
        "U3_CAPABILITY_PROFILE_UNSUPPORTED",
      );
    });
  },
);

describe.sequential(
  "§6 item 2 — M107 assignment must be the policy assignment and a current synthetic OWNER_EFFECTIVE_STATE",
  () => {
    it("is restrictive for absent, mismatched, non-synthetic, expired, revoked-shape, drafter-substituted and null-M105 assignments", async () => {
      const scenario = await seedScenario(db.pool);
      expect(await readFact(scenario)).toMatchObject({
        local_simulator_disposition: "LOCAL_SYNTHETIC_ELIGIBLE",
        assignment_status: "ACTIVE_SYNTHETIC",
      });
      expect(
        await readFact(scenario, { authority_assignment_id: null }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        reason_code: "ASSIGNMENT_REQUIRED",
      });
      const otherOwner = await insertAssignment(scenario, {
        code: "OWNER_EFFECTIVE_STATE",
        synthetic: true,
        fromOffset: "-2 minutes",
        untilOffset: null,
        events: ["BOOTSTRAPPED"],
      });
      expect(
        await readFact(scenario, { authority_assignment_id: otherOwner }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        assignment_status: "ACTIVE_SYNTHETIC",
        reason_code: "POLICY_DECISION_BINDING_MISMATCH",
      });
      const nonSynthetic = await insertAssignment(scenario, {
        code: "OWNER_EFFECTIVE_STATE",
        synthetic: false,
        fromOffset: "-3 minutes",
        untilOffset: null,
        events: ["BOOTSTRAPPED"],
      });
      expect(
        await readFact(scenario, { authority_assignment_id: nonSynthetic }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        assignment_status: "UNKNOWN",
        reason_code: "ASSIGNMENT_UNKNOWN",
      });
      const expired = await insertAssignment(scenario, {
        code: "OWNER_EFFECTIVE_STATE",
        synthetic: true,
        fromOffset: "-10 minutes",
        untilOffset: "-5 minutes",
        events: ["BOOTSTRAPPED"],
      });
      expect(
        await readFact(scenario, { authority_assignment_id: expired }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        assignment_status: "EXPIRED",
        reason_code: "ASSIGNMENT_EXPIRED",
      });
      const revokedShape = await insertAssignment(scenario, {
        code: "OWNER_EFFECTIVE_STATE",
        synthetic: true,
        fromOffset: "-4 minutes",
        untilOffset: null,
        events: ["BOOTSTRAPPED", "DRAFTER_REVOKED"],
      });
      expect(
        await readFact(scenario, { authority_assignment_id: revokedShape }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        assignment_status: "UNKNOWN",
      });
      const drafter = await insertAssignment(scenario, {
        code: "CONFIGURATION_DRAFTER",
        synthetic: false,
        fromOffset: "-1 minutes",
        untilOffset: null,
        events: ["DRAFTER_ASSIGNED"],
      });
      expect(
        await readFact(scenario, { authority_assignment_id: drafter }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        assignment_status: "UNKNOWN",
        reason_code: "ASSIGNMENT_UNKNOWN",
      });
      const nullPolicy = await inScope(
        db.pool,
        "fb_api_runtime",
        {
          tenantId: scenario.tenantId,
          principalId: scenario.principalId,
          locationId: null,
        },
        async (client, correlationId) =>
          (
            await client.query(
              "SELECT * FROM freebyrd_policy_action.persist_policy_decision_with_audit_v1($1,$2,$3,NULL,$4,NULL,$5,$6,NULL,$7,$8,$9,'F0_ONLY','NONE','F0_ONLY',true,$10)",
              [
                randomUUID(),
                randomUUID(),
                scenario.tenantId,
                correlationId,
                randomUUID(),
                scenario.principalId,
                hex(),
                scenario.configurationRevisionId,
                scenario.configurationStateEventId,
                hex(),
              ],
            )
          ).rows[0],
      );
      expect(nullPolicy.decision_class).toBe("F0_ONLY");
      expect(
        await readFact(scenario, {
          policy_decision_id: nullPolicy.policy_decision_id,
          authority_assignment_id: null,
        }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        reason_code: "ASSIGNMENT_REQUIRED",
      });
      expect(
        await readFact(scenario, {
          policy_decision_id: nullPolicy.policy_decision_id,
        }),
      ).toMatchObject({
        local_simulator_disposition: "BLOCKED",
        reason_code: "POLICY_DECISION_BINDING_MISMATCH",
      });
    });
  },
);

describe.sequential(
  "§6 item 4 — two-action consequence lane ordering, no head bypass, UNKNOWN keeps the lane closed",
  () => {
    it("serializes both closed action codes in one lane and never lets the follower bypass an UNKNOWN head", async () => {
      const scenario = await seedScenario(db.pool);
      const lane = `u4.lane.${randomUUID()}`;
      const head = await acceptIntent(
        db.pool,
        scenario,
        buildIntent(scenario, randomUUID(), {
          normalized_consequence_key: lane,
        }),
      );
      const follower = await acceptIntent(
        db.pool,
        scenario,
        buildIntent(scenario, randomUUID(), {
          normalized_consequence_key: lane,
          action_code: "U4_SYNTHETIC_LOCAL_FOLLOW_UP",
        }),
      );
      const lanes = await db.pool.query(
        "SELECT count(DISTINCT lane_key)::int AS n FROM freebyrd_action_ledger_delivery.controlled_action WHERE action_id = ANY($1::uuid[])",
        [[head.action_id, follower.action_id]],
      );
      expect(lanes.rows[0].n).toBe(1);
      const first = await claimFor(db.pool, scenario);
      expect(first.actionId).toBe(head.action_id);
      expect((await claimFor(db.pool, scenario)).classification).toBe(
        "NONE_ELIGIBLE",
      );
      const outcome = await attemptFor(
        db.pool,
        scenario,
        {
          actionId: String(first.actionId),
          attemptId: String(first.attemptId),
          claimToken: String(first.claimToken),
          leaseGeneration: String(first.leaseGeneration),
        },
        { adapter: simulator("PARTIAL") },
      );
      expect(outcome.result?.state).toBe("UNKNOWN");
      expect((await claimFor(db.pool, scenario)).classification).toBe(
        "NONE_ELIGIBLE",
      );
      expect((await tenantCounts(db.pool, scenario.tenantId)).attempts).toBe(1);
    });
  },
);

describe.sequential(
  "§6 item 7 — health/revocation fixtures are sealed server-side and never runtime input",
  () => {
    it("ignores any caller-supplied health or revocation field and cannot suppress a DEGRADED fixture", async () => {
      const scenario = await seedScenario(db.pool);
      const { claim } = await acceptAndClaim(db.pool, scenario);
      await setSimulatorHealth(db.pool, "DEGRADED");
      try {
        const outcome = await inScope(
          db.pool,
          "fb_provider_action_runtime",
          {
            tenantId: scenario.tenantId,
            principalId: scenario.principalId,
            locationId: null,
          },
          async (client, correlationId) =>
            (
              await client.query(
                "SELECT * FROM freebyrd_action_ledger_delivery.recheck_and_begin_simulated_attempt_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1, $1::jsonb))",
                [
                  JSON.stringify({
                    contract_version: "freebyrd.u4.execution-attempt/1",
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
                    adapter_code: "LOCAL_SIMULATOR",
                    synthetic_health_digest: U4_SEALED_PROFILE.healthyDigest,
                    synthetic_revocation_hashes: [],
                  }),
                ],
              )
            ).rows[0],
        );
        expect(outcome).toMatchObject({
          classification: "BLOCKED",
          state: "BLOCKED",
        });
      } finally {
        await setSimulatorHealth(db.pool, "HEALTHY");
      }
    });

    it("exposes no fixture field on the runtime request type and denies every runtime and the definer any fixture write", async () => {
      const columns = await db.pool.query(
        "SELECT a.attname FROM pg_attribute a WHERE a.attrelid=(SELECT typrelid FROM pg_type WHERE oid='freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1'::regtype) AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum",
      );
      expect(columns.rows.map((row) => row.attname)).toEqual([
        "contract_version",
        "request_id",
        "tenant_id",
        "location_id",
        "scope_kind",
        "principal_id",
        "correlation_id",
        "action_id",
        "attempt_id",
        "claim_token",
        "lease_generation",
        "adapter_code",
      ]);
      const scenario = await seedScenario(db.pool);
      for (const role of [
        "fb_api_runtime",
        "fb_worker_runtime",
        "fb_provider_action_runtime",
        "fb_verification",
        "fb_action_ledger_delivery_definer",
      ]) {
        for (const sql of [
          "UPDATE freebyrd_action_ledger_delivery.action_local_simulator_fixture SET fixture_version='x'",
          `INSERT INTO freebyrd_action_ledger_delivery.action_local_simulator_fixture_revocation(fixture_revocation_id,tenant_id,capability_profile_code,revoked_reference_hash,installed_by) VALUES('${randomUUID()}','${scenario.tenantId}','U4_LOCAL_SIMULATOR_SEALED_V1','${hex()}','TEST_HARNESS')`,
        ]) {
          const failure = await expectFailure(
            inScope(
              db.pool,
              role,
              {
                tenantId: scenario.tenantId,
                principalId: scenario.principalId,
                locationId: null,
              },
              async (client) => client.query(sql),
            ),
          );
          expect(failure.code, `${role}: ${sql.slice(0, 40)}`).toBe("42501");
        }
      }
      const seeded = await db.pool.query(
        "SELECT capability_profile_code, health_state, installed_by FROM freebyrd_action_ledger_delivery.action_local_simulator_fixture",
      );
      expect(seeded.rows).toEqual([
        {
          capability_profile_code: "U4_LOCAL_SIMULATOR_SEALED_V1",
          health_state: "HEALTHY",
          installed_by: "MIGRATION",
        },
      ]);
    });

    it("scopes harness-installed revocations to their tenant", async () => {
      const owner = await seedScenario(db.pool);
      const other = await seedScenario(db.pool);
      const evidence = hex();
      const blocked = await acceptAndClaim(db.pool, owner, {
        evidence_reference_hash: evidence,
      });
      const allowed = await acceptAndClaim(db.pool, other, {
        evidence_reference_hash: evidence,
      });
      await revokeFixtureReference(db.pool, owner.tenantId, evidence);
      expect(
        (await attemptFor(db.pool, owner, blocked.claim)).recheck
          .classification,
      ).toBe("BLOCKED");
      expect(
        (await attemptFor(db.pool, other, allowed.claim)).recheck
          .classification,
      ).toBe("ALLOW_LOCAL_SIMULATOR");
    });
  },
);

describe.sequential(
  "§6 item 10 — CANCELLED and EXPIRED are catalog-present but unreachable",
  () => {
    it("keeps both states in the fixed catalog, rejects them as transition targets and never emits them", async () => {
      const catalog = await db.pool.query(
        "SELECT state_code, is_terminal, is_lane_open, truth_class FROM freebyrd_action_ledger_delivery.action_state_catalog WHERE state_code IN ('CANCELLED','EXPIRED') ORDER BY state_code",
      );
      expect(catalog.rows).toEqual([
        {
          state_code: "CANCELLED",
          is_terminal: true,
          is_lane_open: false,
          truth_class: "RESTRICTIVE_TERMINAL",
        },
        {
          state_code: "EXPIRED",
          is_terminal: true,
          is_lane_open: false,
          truth_class: "RESTRICTIVE_TERMINAL",
        },
      ]);
      const scenario = await seedScenario(db.pool);
      const { accepted } = await acceptAndClaim(db.pool, scenario);
      for (const target of ["CANCELLED", "EXPIRED"])
        for (const from of [
          "RESERVED",
          "DISPATCH_ELIGIBLE",
          "ATTEMPTED",
          "UNKNOWN",
          "PENDING",
        ]) {
          const failure = await expectFailure(
            db.pool.query(
              "INSERT INTO freebyrd_action_ledger_delivery.action_state_transition(transition_id,tenant_id,location_id,action_id,from_state,to_state,from_version,to_version,transition_code,port_code,audit_event_id,principal_id,correlation_id) VALUES($1,$2,NULL,$3,$4,$5,40,41,'PROBE','claim_local_dispatch_v1',$6,$7,$8)",
              [
                randomUUID(),
                scenario.tenantId,
                accepted.action_id,
                from,
                target,
                randomUUID(),
                scenario.principalId,
                randomUUID(),
              ],
            ),
          );
          expect(failure.code, `${from}>${target}`).toBe("23514");
        }
      const emitted = await db.pool.query(
        "SELECT (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_state_current WHERE state_code IN ('CANCELLED','EXPIRED')) + (SELECT count(*)::int FROM freebyrd_action_ledger_delivery.action_state_transition WHERE to_state IN ('CANCELLED','EXPIRED')) AS n",
      );
      expect(emitted.rows[0].n).toBe(0);
    });
  },
);
