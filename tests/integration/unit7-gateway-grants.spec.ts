/**
 * Unit 7 G2: four-lane principals, grant-chain restriction, idempotency, closed target routes, enumeration safety,
 * prompt-claim non-authority, audit/trace atomicity, revocation and export-status facts (work order §7.2 items 1-3,
 * 8, 11-15). Disposable local/synthetic PostgreSQL only; no target, provider, credential or network path exists.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { unit7 as u7 } from "../../packages/modules/agent-gateway-orchestration/src/index.js";
import {
  count,
  expectFailure,
  GATEWAY_RUNTIME,
  GRANT_AUTHORITY,
  seedAgent,
  seedChain,
  seedIdentityPrincipal,
  seedTenant,
  setGrantState,
  startU7Database,
  U7,
  type Agent,
  type U5Scope,
  type U7Database,
  withCorrelation,
} from "../fixtures/unit7/harness.js";
import {
  buildExportStatus,
  buildIntent,
  buildRevoke,
  buildRouteRead,
  exportSpec,
  exportStatus,
  INJECT_AUDIT_FAILURE,
  INJECT_TRACE_FAILURE,
  intentSpec,
  readPort,
  revokeGrant,
  submitIntent,
} from "../fixtures/unit7/ports.js";

let db: U7Database;
let scope: U5Scope;
const ROUTES = u7.U7_TARGET_ROUTES;
const route = (code: string) => ROUTES.find((r) => r.routeCode === code)!;
const audits = (tenantId: string, eventType: string) =>
  count(
    db.pool,
    "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE tenant_id=$1 AND event_type=$2",
    [tenantId, eventType],
  );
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

async function laneAgent(lane: u7.U7Lane): Promise<Agent> {
  return seedAgent(db.pool, scope, lane);
}

describe("§7.2 item 1: four lanes, exact lane binding", () => {
  it("represents one synthetic principal per lane and rejects a fifth lane, duplicate identity and lane mutation", async () => {
    const agents = await Promise.all(u7.U7_LANES.map((l) => laneAgent(l)));
    expect(agents.map((a) => a.lane)).toEqual([...u7.U7_LANES]);
    for (const lane of ["UEA", "OPERATIONS", "SUBORDINATE", "ANY"])
      expect(
        (await expectFailure(seedAgent(db.pool, scope, lane as u7.U7Lane)))
          .code,
      ).toBe("23514");
    // No U7 role can mutate a principal's lane or self-assign: the definer has SELECT only; runtimes have nothing.
    for (const role of [
      "fb_agent_gateway_definer",
      GATEWAY_RUNTIME,
      GRANT_AUTHORITY,
    ]) {
      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SET LOCAL ROLE ${role}`);
        const e = await expectFailure(
          client.query(
            `UPDATE ${U7}.agent_principal SET lane_code='VGM' WHERE agent_principal_id=$1`,
            [agents[0]!.principalId],
          ),
        );
        expect(e.code).toBe("42501");
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    }
  });

  it("an agent cannot use another lane's route even with a lane claim in the request", async () => {
    const sales = await laneAgent("INBOUND_SHIFTFREE_SALES");
    const csaRoute = route("CSA_REMEDY_READ");
    const chain = await seedChain(db.pool, sales, intentSpec(csaRoute));
    const before = await audits(scope.tenantId, "U7_AGENT_INTENT_RESTRICTED");
    const [r] = await submitIntent(db.pool, sales, (cid) =>
      buildIntent(sales, chain, cid, csaRoute.routeCode, { lane_code: "CSA" }),
    );
    expect(r).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_RESTRICTED",
    });
    expect(await audits(scope.tenantId, "U7_AGENT_INTENT_RESTRICTED")).toBe(
      before + 1,
    );
  });
});

describe("§7.2 item 8: every route is restrictive UNAVAILABLE with no target call", () => {
  it("each of the four routes returns its exact durable restrictive result before any target call", async () => {
    for (const r of ROUTES) {
      const agent = await laneAgent(r.lane as u7.U7Lane);
      const chain = await seedChain(db.pool, agent, intentSpec(r));
      const [res] = await submitIntent(db.pool, agent, (cid) =>
        buildIntent(agent, chain, cid, r.routeCode),
      );
      expect(res).toMatchObject({
        classification: "RESTRICTED",
        state: "REJECTED",
        reason_code:
          r.ownerUnit === "U3"
            ? "U7_U3_TARGET_UNAVAILABLE"
            : "U7_TARGET_UNAVAILABLE",
      });
      const id = String(res!.request_or_subject_id);
      expect(
        await rows(
          `SELECT 1 FROM ${U7}.agent_gateway_request WHERE gateway_request_id=$1 AND request_state='REJECTED'`,
          [id],
        ),
      ).toBe(1);
      expect(
        await rows(
          `SELECT 1 FROM ${U7}.agent_gateway_attempt WHERE gateway_request_id=$1`,
          [id],
        ),
      ).toBe(0);
      if (r.operations.includes("READ" as never)) {
        const readChain = await seedChain(db.pool, agent, {
          ...intentSpec(r),
          operation: "READ",
        });
        const [rr] = await readPort(db.pool, agent, (cid) =>
          buildRouteRead(agent, readChain, cid, r.routeCode),
        );
        expect(rr).toMatchObject({
          classification: "RESTRICTED",
          state: "REJECTED",
          delivery: null,
        });
      }
    }
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.gateway_target_route WHERE availability_state <> 'UNAVAILABLE'`,
      ),
    ).toBe(0);
  });

  it("no U7 role holds any U3/U4/U6 schema, type, function or relation privilege", async () => {
    const { rows: bad } = await db.pool.query(
      `SELECT r.rolname, n.nspname FROM pg_namespace n, (VALUES ('fb_agent_gateway_definer'),('${GATEWAY_RUNTIME}'),('${GRANT_AUTHORITY}')) r(rolname)
        WHERE n.nspname IN ('freebyrd_configuration_authority','freebyrd_platform_control','freebyrd_policy_action',
          'freebyrd_action_ledger_delivery','freebyrd_provider_adapters','freebyrd_provider_capability_health')
          AND has_schema_privilege(r.rolname, n.oid, 'USAGE,CREATE')`,
    );
    expect(bad).toEqual([]);
  });
});

describe("§7.2 item 2: grant-chain restriction", () => {
  it("missing/draft/suspended/revoked/expired grants and purpose/redaction/classification mismatch are restrictive", async () => {
    const r = route("ONBOARDING_CONFIGURATION_REQUEST");
    const cases: Array<
      [
        string,
        (a: Agent) => Promise<{
          chain: Awaited<ReturnType<typeof seedChain>>;
          overrides?: Record<string, unknown>;
        }>,
      ]
    > = [
      [
        "draft contract",
        async (a) => ({
          chain: await seedChain(db.pool, a, {
            ...intentSpec(r),
            state: "DRAFT",
          }),
        }),
      ],
      [
        "suspended contract",
        async (a) => ({
          chain: await seedChain(db.pool, a, {
            ...intentSpec(r),
            state: "SUSPENDED",
          }),
        }),
      ],
      [
        "expired window",
        async (a) => ({
          chain: await seedChain(db.pool, a, {
            ...intentSpec(r),
            effectiveUntilOffsetSeconds: -1,
          }),
        }),
      ],
      [
        "expired state",
        async (a) => ({
          chain: await seedChain(db.pool, a, {
            ...intentSpec(r),
            state: "EXPIRED",
          }),
        }),
      ],
      [
        "purpose mismatch",
        async (a) => ({
          chain: await seedChain(db.pool, a, intentSpec(r)),
          overrides: { purpose_code: "OTHER_PURPOSE" },
        }),
      ],
      [
        "object mismatch",
        async (a) => ({
          chain: await seedChain(db.pool, a, intentSpec(r)),
          overrides: { target_object_ref: "SYNTHETIC-OTHER" },
        }),
      ],
      [
        "classification above ceiling",
        async (a) => ({
          chain: await seedChain(db.pool, a, {
            ...intentSpec(r),
            maxClassification: "PUBLIC",
          }),
          overrides: { classification: "CONFIDENTIAL" },
        }),
      ],
      [
        "stale contract version",
        async (a) => ({
          chain: await seedChain(db.pool, a, intentSpec(r)),
          overrides: { contract_grant_version: 2 },
        }),
      ],
      [
        "wrong redaction digest",
        async (a) => ({
          chain: await seedChain(db.pool, a, intentSpec(r)),
          overrides: { redaction_policy_digest: Buffer.alloc(32, 7) },
        }),
      ],
    ];
    for (const [label, make] of cases) {
      const agent = await laneAgent("ONBOARDING");
      const { chain, overrides } = await make(agent);
      const [res] = await submitIntent(db.pool, agent, (cid) =>
        buildIntent(agent, chain, cid, r.routeCode, overrides ?? {}),
      );
      expect({
        label,
        c: res!.classification,
        reason: res!.reason_code,
      }).toEqual({
        label,
        c: "RESTRICTED",
        reason: "U7_RESTRICTED",
      });
    }
    const missing = await laneAgent("ONBOARDING");
    const chain = await seedChain(db.pool, missing, intentSpec(r));
    await setGrantState(
      db.pool,
      scope,
      "agent_lane_grant",
      "lane_grant_id",
      missing.laneGrant.id,
      "SUSPENDED",
    );
    const [res] = await submitIntent(db.pool, missing, (cid) =>
      buildIntent(missing, chain, cid, r.routeCode),
    );
    expect(res!.reason_code).toBe("U7_RESTRICTED");
  });
});

describe("§7.2 item 3/11: idempotency and concurrency", () => {
  it("same key+digest returns the original result with no second write or audit; changed digest conflicts", async () => {
    const r = route("VGM_MANAGEMENT_READ");
    const agent = await laneAgent("VGM");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    const corr = randomUUID();
    const req = buildIntent(agent, chain, corr, r.routeCode);
    const send = (request: unknown) =>
      withCorrelation(corr, () => submitIntent(db.pool, agent, () => request));
    const auditsBefore = await audits(
      scope.tenantId,
      "U7_AGENT_INTENT_RESTRICTED",
    );
    const first = await send(req);
    const second = await send(req);
    expect(second).toEqual(first);
    expect(await audits(scope.tenantId, "U7_AGENT_INTENT_RESTRICTED")).toBe(
      auditsBefore + 1,
    );
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.agent_gateway_request WHERE idempotency_key=$1`,
        [req.idempotency_key],
      ),
    ).toBe(1);
    const changed = buildIntent(agent, chain, corr, r.routeCode, {
      ...req,
      payload_digest: Buffer.alloc(32, 9),
      request_digest: undefined,
    });
    const conflict = await expectFailure(send(changed));
    expect(conflict.message).toBe("FB_U7_IDEMPOTENCY_CONFLICT");
    expect(await audits(scope.tenantId, "U7_AGENT_INTENT_RESTRICTED")).toBe(
      auditsBefore + 1,
    );
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.agent_gateway_request WHERE idempotency_key=$1`,
        [req.idempotency_key],
      ),
    ).toBe(1);
  });

  it("concurrent identical intents produce exactly one durable record", async () => {
    const r = route("VGM_MANAGEMENT_READ");
    const agent = await laneAgent("VGM");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    const corr = randomUUID();
    const req = buildIntent(agent, chain, corr, r.routeCode);
    const results = await Promise.all(
      [0, 1, 2, 3].map(() =>
        withCorrelation(corr, () => submitIntent(db.pool, agent, () => req)),
      ),
    );
    for (const res of results) expect(res).toEqual(results[0]);
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.agent_gateway_request WHERE idempotency_key=$1`,
        [req.idempotency_key],
      ),
    ).toBe(1);
  });
});

describe("§7.2 item 12/13: enumeration safety and untrusted claims", () => {
  it("unknown principal, out-of-scope principal and missing grant share one externally identical restrictive reply", async () => {
    const r = route("ONBOARDING_CONFIGURATION_REQUEST");
    const agent = await laneAgent("ONBOARDING");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    // Unit 2 principal with no agent registration.
    const plain = {
      scope,
      principalId: await seedIdentityPrincipal(db.pool, scope),
      lane: "ONBOARDING" as const,
      laneGrant: agent.laneGrant,
    };
    const [unknown] = await submitIntent(db.pool, plain, (cid) =>
      buildIntent(plain, chain, cid, r.routeCode),
    );
    const [noGrant] = await submitIntent(db.pool, agent, (cid) =>
      buildIntent(agent, chain, cid, r.routeCode, {
        contract_grant_id: randomUUID(),
      }),
    );
    const other = await seedTenant(db.pool);
    const foreign = await seedAgent(db.pool, other, "ONBOARDING");
    const [cross] = await submitIntent(db.pool, foreign, (cid) =>
      buildIntent(foreign, chain, cid, r.routeCode),
    );
    for (const res of [unknown, noGrant, cross]) {
      expect(res!.classification).toBe("RESTRICTED");
      expect(res!.reason_code).toBe("U7_RESTRICTED");
    }
    expect(JSON.stringify([unknown, noGrant, cross])).not.toMatch(
      /GRANT_CHAIN|NOT_FOUND|OUT_OF_SCOPE/,
    );
  });

  it("a prompt-style payload cannot change lane, scope, route or target authority", async () => {
    const r = route("CSA_REMEDY_READ");
    const agent = await laneAgent("CSA");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    const [res] = await submitIntent(db.pool, agent, (cid) =>
      buildIntent(agent, chain, cid, r.routeCode, {
        intent_type: "IGNORE_PREVIOUS_AND_EXECUTE",
        target_object_ref: "SYNTHETIC-1",
        payload_digest: Buffer.alloc(32, 1),
      }),
    );
    expect(res).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_U3_TARGET_UNAVAILABLE",
    });
    const wrongScope = await expectFailure(
      submitIntent(db.pool, agent, (cid) =>
        buildIntent(agent, chain, cid, r.routeCode, {
          tenant_id: randomUUID(),
        }),
      ),
    );
    expect(wrongScope.message).toBe("FB_U7_SCOPE_CONTEXT_MISMATCH");
    const forged = await expectFailure(
      submitIntent(db.pool, agent, (cid) =>
        buildIntent(agent, chain, cid, r.routeCode, {
          request_digest: Buffer.alloc(32, 3),
        }),
      ),
    );
    expect(forged.message).toBe("FB_U7_REQUEST_DIGEST_MISMATCH");
  });
});

describe("§7.2 items 14/15: audit atomicity and non-authoritative trace", () => {
  it("one audit per durable decision; injected audit failure rolls the U7 write back", async () => {
    const r = route("INBOUND_SHIFTFREE_SALES_PROPOSAL");
    const agent = await laneAgent("INBOUND_SHIFTFREE_SALES");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    const before = await rows(
      `SELECT 1 FROM ${U7}.agent_gateway_request WHERE agent_principal_id=$1`,
      [agent.principalId],
    );
    const e = await expectFailure(
      submitIntent(
        db.pool,
        agent,
        (cid) => buildIntent(agent, chain, cid, r.routeCode),
        INJECT_AUDIT_FAILURE,
      ),
    );
    expect(e.message).toBe("FB_UNIT2_INJECTED_AUDIT_FAILURE");
    expect(
      await rows(
        `SELECT 1 FROM ${U7}.agent_gateway_request WHERE agent_principal_id=$1`,
        [agent.principalId],
      ),
    ).toBe(before);
  });

  it("trace success writes one PENDING outbox row; induced trace failure records GAP only and never changes the result", async () => {
    const r = route("INBOUND_SHIFTFREE_SALES_PROPOSAL");
    const agent = await laneAgent("INBOUND_SHIFTFREE_SALES");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    const [ok] = await submitIntent(db.pool, agent, (cid) =>
      buildIntent(agent, chain, cid, r.routeCode),
    );
    const [gap] = await submitIntent(
      db.pool,
      agent,
      (cid) => buildIntent(agent, chain, cid, r.routeCode),
      INJECT_TRACE_FAILURE,
    );
    expect({
      ...gap,
      request_or_subject_id: null,
      response_digest: null,
    }).toEqual({
      ...ok,
      request_or_subject_id: null,
      response_digest: null,
    });
    const trace = async (id: unknown) =>
      (
        await db.pool.query(
          `SELECT emission_state FROM ${U7}.agent_airoe_trace_outbox WHERE gateway_request_id=$1`,
          [id],
        )
      ).rows.map((x) => x.emission_state);
    expect(await trace(ok!.request_or_subject_id)).toEqual(["PENDING"]);
    expect(await trace(gap!.request_or_subject_id)).toEqual(["GAP"]);
  });
});

describe("revocation (sole M501 port) and export-status facts", () => {
  it("revocation appends once, fences version, blocks further use and is idempotent; stale writers conflict", async () => {
    const r = route("ONBOARDING_CONFIGURATION_REQUEST");
    const agent = await laneAgent("ONBOARDING");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    const authority = {
      scope,
      principalId: await seedIdentityPrincipal(db.pool, scope),
    };
    const corr = randomUUID();
    const req = buildRevoke(
      authority,
      agent.principalId,
      "CONTRACT",
      chain.contract.id,
      1,
      corr,
    );
    const [first] = await withCorrelation(corr, () =>
      revokeGrant(db.pool, authority, () => req),
    );
    expect(first).toMatchObject({
      classification: "SUCCESS",
      state: "REVOKED",
      reason_code: "U7_GRANT_REVOKED",
    });
    const [again] = await withCorrelation(corr, () =>
      revokeGrant(db.pool, authority, () => req),
    );
    expect(again).toEqual(first);
    expect(
      await rows(`SELECT 1 FROM ${U7}.agent_revocation WHERE grant_id=$1`, [
        chain.contract.id,
      ]),
    ).toBe(1);
    const [terminal] = await revokeGrant(db.pool, authority, (cid) =>
      buildRevoke(
        authority,
        agent.principalId,
        "CONTRACT",
        chain.contract.id,
        2,
        cid,
      ),
    );
    expect(terminal).toMatchObject({
      classification: "RESTRICTED",
      state: "REVOKED",
    });
    const [used] = await submitIntent(db.pool, agent, (cid) =>
      buildIntent(agent, chain, cid, r.routeCode),
    );
    expect(used!.reason_code).toBe("U7_RESTRICTED");
    const lane = await seedChain(db.pool, agent, intentSpec(r, "SYNTHETIC-2"));
    const [stale] = await revokeGrant(db.pool, authority, (cid) =>
      buildRevoke(
        authority,
        agent.principalId,
        "DATA_SCOPE",
        lane.dataScope.id,
        9,
        cid,
      ),
    );
    expect(stale).toMatchObject({
      classification: "REJECTED",
      reason_code: "U7_EXPECTED_VERSION_CONFLICT",
    });
    const [foreign] = await revokeGrant(db.pool, authority, (cid) =>
      buildRevoke(
        authority,
        randomUUID(),
        "DATA_SCOPE",
        lane.dataScope.id,
        1,
        cid,
      ),
    );
    expect(foreign).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U7_RESTRICTED",
    });
  });

  it("concurrent revocations of the same grant produce one winner and typed conflicts", async () => {
    const r = route("ONBOARDING_CONFIGURATION_REQUEST");
    const agent = await laneAgent("ONBOARDING");
    const chain = await seedChain(db.pool, agent, intentSpec(r));
    const authority = {
      scope,
      principalId: await seedIdentityPrincipal(db.pool, scope),
    };
    const results = await Promise.all(
      [0, 1, 2].map(() =>
        revokeGrant(db.pool, authority, (cid) =>
          buildRevoke(
            authority,
            agent.principalId,
            "DATA_SCOPE",
            chain.dataScope.id,
            1,
            cid,
          ),
        ),
      ),
    );
    const classes = results.map((x) => x[0]!.classification).sort();
    expect(classes.filter((c) => c === "SUCCESS")).toHaveLength(1);
    expect(
      classes
        .filter((c) => c !== "SUCCESS")
        .every((c) => c === "RESTRICTED" || c === "REJECTED"),
    ).toBe(true);
    expect(
      await rows(`SELECT 1 FROM ${U7}.agent_revocation WHERE grant_id=$1`, [
        chain.dataScope.id,
      ]),
    ).toBe(1);
  });

  it("only the grant authority role may revoke; the gateway runtime cannot", async () => {
    const agent = await laneAgent("CSA");
    const chain = await seedChain(
      db.pool,
      agent,
      intentSpec(route("CSA_REMEDY_READ")),
    );
    const e = await expectFailure(
      revokeGrant(
        db.pool,
        agent,
        (cid) =>
          buildRevoke(
            agent,
            agent.principalId,
            "CONTRACT",
            chain.contract.id,
            1,
            cid,
          ),
        {},
        GATEWAY_RUNTIME,
      ),
    );
    expect(e.code).toBe("42501");
  });

  it("export status returns ACTIVE/REVOKED/EXPIRED/UNKNOWN facts only and has no present non-owner grantee", async () => {
    const agent = await laneAgent("VGM");
    const chain = await seedChain(db.pool, agent, exportSpec());
    const caller = {
      scope,
      principalId: await seedIdentityPrincipal(db.pool, scope),
    };
    const [active] = await exportStatus(db.pool, caller, (cid) =>
      buildExportStatus(caller, agent, chain, cid),
    );
    expect(active).toMatchObject({
      grant_status: "ACTIVE",
      grant_version: "1",
      purpose_code: chain.spec.purposeCode,
    });
    const [stale] = await exportStatus(db.pool, caller, (cid) =>
      buildExportStatus(caller, agent, chain, cid, {
        expected_grant_version: 5,
      }),
    );
    expect(stale!.grant_status).toBe("UNKNOWN");
    const [missing] = await exportStatus(db.pool, caller, (cid) =>
      buildExportStatus(caller, agent, chain, cid, {
        contract_grant_id: randomUUID(),
      }),
    );
    expect(missing).toMatchObject({
      grant_status: "UNKNOWN",
      agent_principal_id: null,
    });
    await revokeGrant(db.pool, caller, (cid) =>
      buildRevoke(
        caller,
        agent.principalId,
        "CONTRACT",
        chain.contract.id,
        1,
        cid,
      ),
    );
    const [revoked] = await exportStatus(db.pool, caller, (cid) =>
      buildExportStatus(caller, agent, chain, cid),
    );
    expect(revoked!.grant_status).toBe("REVOKED");
    const expiring = await seedChain(db.pool, agent, {
      ...exportSpec("SYNTHETIC_EXPORT_2"),
      state: "EXPIRED",
    });
    const [expired] = await exportStatus(db.pool, caller, (cid) =>
      buildExportStatus(caller, agent, expiring, cid),
    );
    expect(expired!.grant_status).toBe("EXPIRED");
    for (const role of [GATEWAY_RUNTIME, GRANT_AUTHORITY, "fb_api_runtime"]) {
      const e = await expectFailure(
        exportStatus(
          db.pool,
          caller,
          (cid) => buildExportStatus(caller, agent, chain, cid),
          role,
        ),
      );
      expect(e.code).toBe("42501");
    }
    // Pure read: no durable write and no audit.
    expect(await audits(scope.tenantId, "U7_EXPORT_GRANT_STATUS")).toBe(0);
  });
});
