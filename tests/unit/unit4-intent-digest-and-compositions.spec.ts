import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  canonicalIntentParts,
  canonicalIntentSerialization,
  computeIntentDigest,
  U4_SEALED_PROFILE,
  type U4AuthorizedActionIntentV1,
} from "../../packages/modules/action-ledger-delivery/src/unit4/index.js";
import {
  buildReconciliationRequest,
  buildVerificationHandoff,
} from "../../packages/modules/verification-reconciliation/src/unit4/index.js";
import { createU4DispatchWorker } from "../../apps/worker/src/unit4/index.js";
import {
  createU4ProviderActionComposition,
  U4_NULL_ADAPTER,
} from "../../apps/provider-action/src/unit4/index.js";
import { createU4LocalSimulator } from "../../apps/provider-action/src/unit4/local-simulator.js";
import { unit4 as testkit } from "../../packages/testkit/src/index.js";

const uuid = testkit.createDeterministicUuid("unit4-unit-tests");
const ref = testkit.syntheticReferenceHash;
type Draft = Omit<U4AuthorizedActionIntentV1, "intent_digest">;

const baseDraft = (): Draft => ({
  contract_version: "freebyrd.u4.action-intent/1",
  intent_id: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA",
  tenant_id: uuid(),
  location_id: null,
  scope_kind: "TENANT",
  actor_principal_id: uuid(),
  correlation_id: uuid(),
  case_reference_hash: null,
  event_reference_hash: ref("event"),
  causation_id: null,
  action_code: "U4_SYNTHETIC_LOCAL_ACTION",
  capability_code: "U4_LOCAL_SIMULATOR",
  workflow_code: "U4_SYNTHETIC_WORKFLOW",
  purpose_code: "U4_SYNTHETIC_ACCEPTANCE_TEST",
  stable_action_key: "u4.synthetic.key",
  normalized_consequence_key: "u4.consequence.key",
  decision_reference_hash: ref("decision"),
  restriction_reference_hash: ref("restriction"),
  policy_decision_id: uuid(),
  configuration_revision_id: uuid(),
  configuration_state_event_id: uuid(),
  authority_assignment_id: uuid(),
  authority_reference_hash: ref("authority"),
  evidence_reference_hash: ref("evidence"),
  synthetic_capability_reference_hash: ref("capability"),
  f_level: "F0",
  result_classification: "SYNTHETIC_LOCAL_ONLY",
  approval_reference_hash: null,
  cap_reference_hash: null,
  recipient_reference_hash: ref("recipient"),
  subjects: [
    {
      subject_ordinal: 1,
      subject_type: "SYNTHETIC_SUBJECT",
      subject_id: uuid(),
      subject_reference_hash: ref("subject"),
    },
  ],
  parameters: [
    {
      parameter_code: "SYNTHETIC_LABEL",
      value_kind: "TEXT",
      text_value: "LABEL_ONE",
      uuid_value: null,
      integer_value: null,
      minor_amount_value: null,
      currency_code: null,
      duration_seconds: null,
      use_count: null,
      boolean_value: null,
    },
  ],
  expected_outcome_code: "SIMULATED_ACCEPTANCE_SHAPE",
  verification_mode: "VERIFICATION",
  stability_reference_hash: ref("stability"),
  fallback_reference_hash: ref("fallback"),
  classification_reference_hash: ref("classification"),
  capability_profile_code: U4_SEALED_PROFILE.code,
  capability_profile_digest: U4_SEALED_PROFILE.capabilityProfileDigest,
  recheck_profile_digest: U4_SEALED_PROFILE.recheckProfileDigest,
  u6_capability_reference_id: null,
  u6_capability_reference_digest: null,
  normalized_consequence_id: uuid(),
  action_reservation_id: uuid(),
  reservation_audit_event_id: uuid(),
  canonical_event_id: uuid(),
});

describe("Unit 4 canonical ActionIntent digest", () => {
  it("is deterministic, lower-cases identifiers and is sensitive to every component", () => {
    const draft = baseDraft();
    const digest = computeIntentDigest(draft);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(computeIntentDigest({ ...draft })).toBe(digest);
    expect(canonicalIntentParts(draft)[1]).toBe(
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
    expect(
      computeIntentDigest({
        ...draft,
        intent_id: draft.intent_id.toLowerCase(),
      }),
    ).toBe(digest);
    for (const key of Object.keys(draft) as (keyof Draft)[]) {
      if (key === "intent_id") continue;
      const value = draft[key];
      const changed =
        typeof value === "string"
          ? { ...draft, [key]: `${value}x` }
          : value === null
            ? { ...draft, [key]: "x" }
            : null;
      if (changed)
        expect(computeIntentDigest(changed as Draft), key).not.toBe(digest);
    }
  });

  it("length-prefixes components so NULL, empty and delimiter-bearing values cannot collide", () => {
    const draft = baseDraft();
    const withNull = canonicalIntentSerialization({
      ...draft,
      case_reference_hash: null,
    });
    const withEmpty = canonicalIntentSerialization({
      ...draft,
      case_reference_hash: "",
    });
    expect(withNull).toContain("|-1:|");
    expect(withEmpty).toContain("|0:|");
    expect(withNull).not.toBe(withEmpty);
    const a = canonicalIntentSerialization({
      ...draft,
      stable_action_key: "a|b",
      normalized_consequence_key: "c",
    });
    const b = canonicalIntentSerialization({
      ...draft,
      stable_action_key: "a",
      normalized_consequence_key: "b|c",
    });
    expect(a).not.toBe(b);
    expect(
      canonicalIntentSerialization(draft).startsWith(
        "freebyrd.u4.intent-digest/1|27:freebyrd.u4.action-intent/1|",
      ),
    ).toBe(true);
  });

  it("orders subjects and parameters exactly as supplied and encodes typed branches as text", () => {
    const draft = baseDraft();
    const parts = canonicalIntentParts({
      ...draft,
      parameters: [
        {
          parameter_code: "SYNTHETIC_FLAG",
          value_kind: "BOOLEAN",
          text_value: null,
          uuid_value: null,
          integer_value: null,
          minor_amount_value: null,
          currency_code: null,
          duration_seconds: null,
          use_count: null,
          boolean_value: false,
        },
      ],
    });
    expect(parts.slice(-12)).toEqual([
      "parameters",
      "1",
      "SYNTHETIC_FLAG",
      "BOOLEAN",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      "false",
    ]);
  });

  it("matches the sealed profile literals shared with M107/M205 and the testkit", () => {
    const literal = (value: string) =>
      createHash("sha256").update(value).digest("hex");
    expect(U4_SEALED_PROFILE.capabilityProfileDigest).toBe(
      literal("freebyrd.u4.local-simulator.capability-profile/1"),
    );
    expect(U4_SEALED_PROFILE.recheckProfileDigest).toBe(
      literal("freebyrd.u4.local-simulator.recheck-profile/1"),
    );
    expect(U4_SEALED_PROFILE.healthyDigest).toBe(
      testkit.U4_SYNTHETIC_HEALTH.healthy,
    );
    expect(testkit.U4_SEALED_PROFILE_FIXTURE.capabilityProfileDigest).toBe(
      U4_SEALED_PROFILE.capabilityProfileDigest,
    );
    expect(testkit.U4_SYNTHETIC_HEALTH.degraded).not.toBe(
      testkit.U4_SYNTHETIC_HEALTH.healthy,
    );
  });
});

describe("Unit 4 local simulator and NULL adapter", () => {
  it("returns deterministic, non-authoritative facts for each fixture class", () => {
    const input = {
      actionDigest: ref("a"),
      claimDigest: ref("c"),
      referenceDigest: ref("r"),
    };
    const first = createU4LocalSimulator({
      resultClass: "PARTIAL",
      fixtureVersion: "fixture/1",
    }).invoke(input);
    const second = createU4LocalSimulator({
      resultClass: "PARTIAL",
      fixtureVersion: "fixture/1",
    }).invoke(input);
    expect(second).toEqual(first);
    expect(first.runReference).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    const other = createU4LocalSimulator({
      resultClass: "REJECTED",
      fixtureVersion: "fixture/1",
    }).invoke(input);
    expect(other.simulatorDigest).not.toBe(first.simulatorDigest);
  });

  it("accepts opaque digests only and refuses unknown fixtures", () => {
    const simulator = createU4LocalSimulator({
      resultClass: "TIMEOUT",
      fixtureVersion: "fixture/1",
    });
    expect(() =>
      simulator.invoke({
        actionDigest: "tenant 123",
        claimDigest: ref("c"),
        referenceDigest: ref("r"),
      }),
    ).toThrow("FB_U4_SIMULATOR_INPUT_NOT_OPAQUE_DIGEST");
    expect(() =>
      createU4LocalSimulator({
        resultClass: "PROVIDER_OK" as "TIMEOUT",
        fixtureVersion: "fixture/1",
      }),
    ).toThrow("FB_U4_SIMULATOR_FIXTURE_INVALID");
    expect(
      U4_NULL_ADAPTER.invoke({
        actionDigest: ref("a"),
        claimDigest: ref("c"),
        referenceDigest: ref("r"),
      }),
    ).toEqual({ status: "PROVIDER_BINDING_UNAVAILABLE" });
  });
});

describe("Unit 4 compositions are non-autostarting and fail closed by default", () => {
  const scope = {
    tenantId: uuid(),
    locationId: null,
    scopeKind: "TENANT" as const,
    principalId: uuid(),
    correlationId: uuid(),
  };
  const handle = {
    actionId: uuid(),
    attemptId: uuid(),
    claimToken: uuid(),
    leaseGeneration: "1",
  };

  it("issues no query until a worker method is called and sends the closed claim contract", async () => {
    const calls: { text: string; values?: readonly unknown[] }[] = [];
    const executor = {
      query: async (text: string, values?: readonly unknown[]) => {
        calls.push({ text, values });
        return { rows: [{ classification: "NONE_ELIGIBLE" }] };
      },
    };
    const worker = createU4DispatchWorker({
      executor,
      workerId: uuid(),
      leaseSeconds: 30,
      newRequestId: uuid,
    });
    expect(calls).toHaveLength(0);
    expect(worker.mode).toBe("U4_LOCAL_SYNTHETIC_NON_AUTOSTARTING");
    const result = await worker.claimNext(scope);
    expect(result.classification).toBe("NONE_ELIGIBLE");
    expect(calls[0].text).toContain("claim_local_dispatch_v1");
    expect(JSON.parse(String(calls[0].values?.[0]))).toMatchObject({
      contract_version: "freebyrd.u4.dispatch-claim/1",
      lease_seconds: 30,
    });
    expect(() =>
      createU4DispatchWorker({
        executor,
        workerId: uuid(),
        leaseSeconds: 0,
        newRequestId: uuid,
      }),
    ).toThrow("FB_U4_WORKER_LEASE_INVALID");
  });

  it("defaults to NULL_ADAPTER and never records a result or invokes a simulator", async () => {
    const calls: string[] = [];
    const executor = {
      query: async (text: string, values?: readonly unknown[]) => {
        calls.push(text);
        expect(JSON.parse(String(values?.[0])).adapter_code).toBe(
          "NULL_ADAPTER",
        );
        return {
          rows: [
            {
              action_id: handle.actionId,
              attempt_id: handle.attemptId,
              recheck_id: uuid(),
              classification: "BLOCKED",
              state: "BLOCKED",
            },
          ],
        };
      },
    };
    const composition = createU4ProviderActionComposition({
      executor,
      newRequestId: uuid,
    });
    expect(composition.adapterCode).toBe("NULL_ADAPTER");
    const outcome = await composition.runAttempt(scope, handle);
    expect(outcome.result).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("invokes the simulator only after an ALLOW_LOCAL_SIMULATOR recheck", async () => {
    let invoked = 0;
    const simulator = createU4LocalSimulator({
      resultClass: "SUBMISSION_SHAPE",
      fixtureVersion: "fixture/1",
    });
    const adapter = {
      code: "LOCAL_SIMULATOR" as const,
      invoke: (input: Parameters<typeof simulator.invoke>[0]) => {
        invoked += 1;
        return simulator.invoke(input);
      },
    };
    for (const classification of [
      "BLOCKED",
      "UNKNOWN_HOLD",
      "ALLOW_LOCAL_SIMULATOR",
    ]) {
      const executor = {
        query: async (text: string) => ({
          rows: [
            text.includes("recheck_and_begin")
              ? {
                  action_id: handle.actionId,
                  attempt_id: handle.attemptId,
                  recheck_id: uuid(),
                  classification,
                  state: "X",
                }
              : {
                  action_id: handle.actionId,
                  receipt_id: uuid(),
                  result_id: uuid(),
                  classification: "RECORDED",
                  state: "SUBMITTED",
                },
          ],
        }),
      };
      await createU4ProviderActionComposition({
        executor,
        adapter,
        newRequestId: uuid,
      }).runAttempt(scope, handle);
    }
    expect(invoked).toBe(1);
  });
});

describe("Unit 4 verification-reconciliation contracts and testkit determinism", () => {
  const scope = {
    request_id: uuid(),
    tenant_id: uuid(),
    location_id: null,
    scope_kind: "TENANT" as const,
    principal_id: uuid(),
    correlation_id: uuid(),
  };
  it("builds only closed reconciliation and handoff requests", () => {
    expect(
      buildReconciliationRequest(scope, uuid(), "REQUEST", ref("e"))
        .disposition_code,
    ).toBeNull();
    expect(() =>
      buildReconciliationRequest(
        scope,
        uuid(),
        "REQUEST",
        ref("e"),
        "HOLD_UNKNOWN",
      ),
    ).toThrow("FB_U4_RECONCILIATION_REQUEST_INVALID");
    expect(() =>
      buildReconciliationRequest(
        scope,
        uuid(),
        "DISPOSITION",
        "nope",
        "HOLD_UNKNOWN",
      ),
    ).toThrow("FB_U4_RECONCILIATION_EVIDENCE_HASH_INVALID");
    expect(() =>
      buildVerificationHandoff(
        scope,
        uuid(),
        "SYNTHETIC_VERIFIED",
        ref("d"),
        null,
      ),
    ).toThrow("FB_U4_HANDOFF_EVIDENCE_RESULT_REQUIRED");
    expect(
      buildVerificationHandoff(scope, uuid(), "UNRESOLVED", ref("d"), null)
        .evidence_origin,
    ).toBe("LOCAL_SIMULATOR");
  });
  it("produces stable deterministic UUIDs and clock ticks", () => {
    const a = testkit.createDeterministicUuid("seed");
    const b = testkit.createDeterministicUuid("seed");
    expect([a(), a()]).toEqual([b(), b()]);
    const clock = testkit.createDeterministicClock(
      "2026-10-01T00:00:00.000Z",
      500,
    );
    expect([clock().toISOString(), clock().toISOString()]).toEqual([
      "2026-10-01T00:00:00.000Z",
      "2026-10-01T00:00:00.500Z",
    ]);
    expect(testkit.U4_FAULT_POINTS).toHaveLength(9);
  });
});
