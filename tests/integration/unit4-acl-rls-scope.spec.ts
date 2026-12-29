import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  acceptAndClaim,
  acceptIntent,
  attemptFor,
  buildIntent,
  claimFor,
  expectFailure,
  finish,
  handoffFor,
  hex,
  inScope,
  reconcileFor,
  scoped,
  seedScenario,
  startU4Database,
  type U4Database,
  type U4Scenario,
} from "../fixtures/unit4/harness.js";
import {
  unit4Tables,
  unit4PortCatalog,
} from "../../apps/migration/src/unit4.js";

let db: U4Database;
beforeAll(async () => {
  db = await startU4Database();
}, 180000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const runtimes = [
  "fb_api_runtime",
  "fb_worker_runtime",
  "fb_provider_action_runtime",
  "fb_verification",
] as const;
const unrelated = [
  "fb_platform_control_runtime",
  "fb_pre_scope_diagnostic_runtime",
  "fb_pre_scope_retention_runtime",
  "fb_u3_unrelated_login",
  "fb_u3_api_login",
] as const;

async function sqlStateAs(
  role: string,
  scenario: U4Scenario,
  sql: string,
  values: unknown[] = [],
) {
  const { client } = await scoped(db.pool, role, {
    tenantId: scenario.tenantId,
    principalId: scenario.principalId,
    locationId: scenario.locationId,
  });
  try {
    return await client.query(sql, values).then(
      () => "OK",
      (reason: { code?: string; message?: string }) =>
        reason.code ?? reason.message,
    );
  } finally {
    await finish(client, false);
  }
}

describe.sequential(
  "Unit 4 ACL: direct DML, DDL, grant option and cross-port denial",
  () => {
    it("denies every runtime and unrelated role any direct U4 table read or write", async () => {
      const scenario = await seedScenario(db.pool);
      for (const role of [...runtimes, ...unrelated])
        for (const table of unit4Tables) {
          const qualified = `freebyrd_action_ledger_delivery.${table}`;
          expect(
            await sqlStateAs(
              role,
              scenario,
              `SELECT 1 FROM ${qualified} LIMIT 1`,
            ),
            `${role} SELECT ${table}`,
          ).toBe("42501");
          expect(
            await sqlStateAs(role, scenario, `DELETE FROM ${qualified}`),
            `${role} DELETE ${table}`,
          ).toBe("42501");
          const column =
            (
              {
                action_state_catalog: "description",
                action_local_simulator_fixture: "fixture_version",
              } as Record<string, string>
            )[table] ?? "tenant_id";
          expect(
            await sqlStateAs(
              role,
              scenario,
              `UPDATE ${qualified} SET ${column}=${column}`,
            ),
            `${role} UPDATE ${table}`,
          ).toBe("42501");
        }
    });

    it("denies every role except the sole grantee each U4 port, and PUBLIC/unrelated roles all of them", async () => {
      const scenario = await seedScenario(db.pool);
      for (const port of unit4PortCatalog)
        for (const role of [...runtimes, ...unrelated]) {
          if (role === port.runtime) continue;
          const state = await sqlStateAs(
            role,
            scenario,
            `SELECT * FROM freebyrd_action_ledger_delivery.${port.name}(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.${port.argType}, '{}'::jsonb))`,
          );
          expect(state, `${role} -> ${port.name}`).toBe("42501");
        }
      expect(
        await sqlStateAs(
          "fb_api_runtime",
          scenario,
          "SELECT * FROM freebyrd_policy_action.read_current_u4_recheck_fact_v1(NULL)",
        ),
      ).toBe("42501");
    });

    it("denies DDL, RLS disablement, ownership change and grant re-delegation", async () => {
      const scenario = await seedScenario(db.pool);
      for (const role of runtimes) {
        expect(
          await sqlStateAs(
            role,
            scenario,
            "CREATE TABLE freebyrd_action_ledger_delivery.u4_probe(i int)",
          ),
        ).toBe("42501");
        expect(
          await sqlStateAs(
            role,
            scenario,
            "ALTER TABLE freebyrd_action_ledger_delivery.controlled_action DISABLE ROW LEVEL SECURITY",
          ),
        ).toBe("42501");
        expect(
          await sqlStateAs(
            role,
            scenario,
            "ALTER TABLE freebyrd_action_ledger_delivery.controlled_action OWNER TO fb_api_runtime",
          ),
        ).toBe("42501");
        const delegated = await inScope(
          db.pool,
          role,
          {
            tenantId: scenario.tenantId,
            principalId: scenario.principalId,
            locationId: null,
          },
          async (client) => {
            await client.query("SAVEPOINT grant_probe");
            await client
              .query(
                "GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery.claim_local_dispatch_v1(freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1) TO PUBLIC",
              )
              .catch(async () =>
                client.query("ROLLBACK TO SAVEPOINT grant_probe"),
              );
            return (
              await client.query(
                "SELECT has_function_privilege('public','freebyrd_action_ledger_delivery.claim_local_dispatch_v1(freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1)','EXECUTE') AS granted",
              )
            ).rows[0].granted;
          },
          false,
        );
        expect(delegated, `${role} grant re-delegation`).toBe(false);
        expect(
          await sqlStateAs(
            role,
            scenario,
            "DROP FUNCTION freebyrd_action_ledger_delivery.accept_authorized_action_intent_v1(freebyrd_action_ledger_delivery.fb_u4_authorized_action_intent_v1)",
          ),
        ).toBe("42501");
      }
    });

    it("applies FORCE RLS to the definer itself: no context fails, another tenant sees nothing, no DELETE", async () => {
      const scenario = await seedScenario(db.pool);
      await acceptIntent(
        db.pool,
        scenario,
        buildIntent(scenario, randomUUID()),
      );
      const bare = await db.pool.connect();
      try {
        await bare.query(
          "SET SESSION AUTHORIZATION fb_action_ledger_delivery_definer",
        );
        const failure = await expectFailure(
          bare.query(
            "SELECT count(*) FROM freebyrd_action_ledger_delivery.controlled_action",
          ),
        );
        expect(failure.message).toBe("FB_SCOPE_MISSING_TENANT_ID");
      } finally {
        await bare.query("RESET SESSION AUTHORIZATION");
        bare.release();
      }
      const foreign = await inScope(
        db.pool,
        "fb_action_ledger_delivery_definer",
        { tenantId: randomUUID(), principalId: randomUUID(), locationId: null },
        async (client) =>
          (
            await client.query(
              "SELECT count(*)::int AS n FROM freebyrd_action_ledger_delivery.controlled_action",
            )
          ).rows[0].n,
      );
      expect(foreign).toBe(0);
      const own = await inScope(
        db.pool,
        "fb_action_ledger_delivery_definer",
        {
          tenantId: scenario.tenantId,
          principalId: scenario.principalId,
          locationId: null,
        },
        async (client) =>
          (
            await client.query(
              "SELECT count(*)::int AS n FROM freebyrd_action_ledger_delivery.controlled_action",
            )
          ).rows[0].n,
      );
      expect(own).toBe(1);
      expect(
        await sqlStateAs(
          "fb_action_ledger_delivery_definer",
          scenario,
          "DELETE FROM freebyrd_action_ledger_delivery.controlled_action",
        ),
      ).toBe("42501");
      expect(
        await sqlStateAs(
          "fb_action_ledger_delivery_definer",
          scenario,
          "SELECT 1 FROM freebyrd_action_ledger_delivery.action_reservation LIMIT 1",
        ),
      ).toBe("42501");
      expect(
        await sqlStateAs(
          "fb_action_ledger_delivery_definer",
          scenario,
          "SELECT 1 FROM freebyrd_tenant_location.tenant LIMIT 1",
        ),
      ).toBe("42501");
      expect(
        await sqlStateAs(
          "fb_action_ledger_delivery_definer",
          scenario,
          "SELECT 1 FROM freebyrd_policy_action.policy_decision LIMIT 1",
        ),
      ).toBe("42501");
    });
  },
);

describe.sequential(
  "Unit 4 scope: tenant, location, principal, correlation and object negatives",
  () => {
    it("never lets another tenant claim, recheck, reconcile or hand off a tenant's action", async () => {
      const owner = await seedScenario(db.pool);
      const intruder = await seedScenario(db.pool);
      const accepted = await acceptIntent(
        db.pool,
        owner,
        buildIntent(owner, randomUUID()),
      );
      expect((await claimFor(db.pool, intruder)).classification).toBe(
        "NONE_ELIGIBLE",
      );
      const claim = await claimFor(db.pool, owner);
      const handle = {
        actionId: String(claim.actionId),
        attemptId: String(claim.attemptId),
        claimToken: String(claim.claimToken),
        leaseGeneration: String(claim.leaseGeneration),
      };
      expect(
        (await expectFailure(attemptFor(db.pool, intruder, handle))).message,
      ).toBe("FB_U4_ACTION_NOT_FOUND");
      expect(
        (
          await expectFailure(
            reconcileFor(db.pool, intruder, accepted.action_id, null),
          )
        ).message,
      ).toBe("FB_U4_ACTION_NOT_FOUND");
      expect(
        (
          await expectFailure(
            handoffFor(
              db.pool,
              intruder,
              accepted.action_id,
              "UNRESOLVED",
              hex(),
              null,
            ),
          )
        ).message,
      ).toBe("FB_U4_ACTION_NOT_FOUND");
    });

    it("keeps location-scoped actions invisible to tenant scope and to sibling locations", async () => {
      const scenario = await seedScenario(db.pool, true);
      const accepted = await acceptIntent(
        db.pool,
        scenario,
        buildIntent(scenario, randomUUID()),
      );
      const tenantScope: U4Scenario = {
        ...scenario,
        locationId: null,
        scopeKind: "TENANT",
      };
      expect((await claimFor(db.pool, tenantScope)).classification).toBe(
        "NONE_ELIGIBLE",
      );
      const sibling = randomUUID();
      await inScope(
        db.pool,
        "fb_api_runtime",
        {
          tenantId: scenario.tenantId,
          principalId: scenario.principalId,
          locationId: sibling,
        },
        async (client) => {
          await client.query(
            "INSERT INTO freebyrd_tenant_location.location(tenant_id,location_id,lifecycle_status,schema_version) VALUES($1,$2,'ACTIVE',1)",
            [scenario.tenantId, sibling],
          );
        },
      );
      const siblingScope: U4Scenario = { ...scenario, locationId: sibling };
      expect((await claimFor(db.pool, siblingScope)).classification).toBe(
        "NONE_ELIGIBLE",
      );
      expect(
        (
          await expectFailure(
            reconcileFor(db.pool, siblingScope, accepted.action_id, null),
          )
        ).message,
      ).toBe("FB_U4_ACTION_NOT_FOUND");
      expect(
        (
          await expectFailure(
            reconcileFor(db.pool, tenantScope, accepted.action_id, null),
          )
        ).message,
      ).toBe("FB_U4_ACTION_NOT_FOUND");
      expect((await claimFor(db.pool, scenario)).actionId).toBe(
        accepted.action_id,
      );
    });

    it("denies malformed context, scope-kind/location contradictions and correlation mismatches", async () => {
      const scenario = await seedScenario(db.pool);
      const claimSql =
        "SELECT * FROM freebyrd_action_ledger_delivery.claim_local_dispatch_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1, $1::jsonb))";
      const request = (
        overrides: Record<string, unknown>,
        correlationId: string,
      ) =>
        JSON.stringify({
          contract_version: "freebyrd.u4.dispatch-claim/1",
          request_id: randomUUID(),
          tenant_id: scenario.tenantId,
          location_id: null,
          scope_kind: "TENANT",
          principal_id: scenario.principalId,
          correlation_id: correlationId,
          worker_id: randomUUID(),
          lease_seconds: 30,
          ...overrides,
        });
      const malformed = await db.pool.connect();
      try {
        await malformed.query("SET SESSION AUTHORIZATION fb_worker_runtime");
        await malformed.query("BEGIN");
        await malformed.query(
          "SELECT set_config('app.tenant_id','not-a-uuid',true)",
        );
        expect(
          (
            await expectFailure(
              malformed.query(claimSql, [request({}, randomUUID())]),
            )
          ).message,
        ).toBe("FB_SCOPE_MALFORMED_TENANT_ID");
      } finally {
        await finish(malformed, false);
      }
      expect(
        (
          await expectFailure(
            inScope(
              db.pool,
              "fb_worker_runtime",
              {
                tenantId: scenario.tenantId,
                principalId: scenario.principalId,
                locationId: null,
              },
              async (client) =>
                client.query(claimSql, [request({}, randomUUID())]),
            ),
          )
        ).message,
      ).toBe("FB_U4_SCOPE_CONTEXT_MISMATCH");
      const location = randomUUID();
      expect(
        (
          await expectFailure(
            inScope(
              db.pool,
              "fb_worker_runtime",
              {
                tenantId: scenario.tenantId,
                principalId: scenario.principalId,
                locationId: location,
              },
              async (client, correlationId) =>
                client.query(claimSql, [
                  request(
                    { location_id: location, scope_kind: "TENANT" },
                    correlationId,
                  ),
                ]),
            ),
          )
        ).message,
      ).toBe("FB_SCOPE_LOCATION_PRESENT_FOR_TENANT");
    });

    it("rejects cross-action evidence objects in a verification handoff", async () => {
      const scenario = await seedScenario(db.pool);
      const first = await acceptAndClaim(db.pool, scenario);
      const firstOutcome = await attemptFor(db.pool, scenario, first.claim);
      const second = await acceptAndClaim(db.pool, scenario);
      await attemptFor(db.pool, scenario, second.claim);
      const failure = await expectFailure(
        handoffFor(
          db.pool,
          scenario,
          second.accepted.action_id,
          "SYNTHETIC_VERIFIED",
          firstOutcome.result!.fact.simulatorDigest,
          firstOutcome.result!.resultId,
        ),
      );
      expect(failure.message).toBe("FB_U4_HANDOFF_EVIDENCE_INVALID");
    });
  },
);
