/**
 * Local synthetic trace of five events through the unit functions that own them.
 * Uses the same migration runners and port callers as the unit tests.
 * Not part of pnpm test:integration. The duty console database is not touched.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { applyUnit2Migrations } from "../apps/migration/src/main.js";
import { applyUnit3Migrations } from "../apps/migration/src/unit3.js";
import { applyUnit4Migrations } from "../apps/migration/src/unit4.js";
import { applyUnit5U6FoundationMigrations } from "../apps/migration/src/unit5.js";
import { applyUnit6M403Migration } from "../apps/migration/src/unit6-m403.js";
import { applyUnit7Migrations } from "../apps/migration/src/unit7.js";
import { provisionU4Roles } from "../tests/fixtures/unit4/harness.js";
import {
  asScope,
  inScope,
  seedAgent,
  seedChain,
  seedM403Scenario,
  submitPort,
  verifyAndSubmit,
  type U6M403Scenario,
} from "../tests/fixtures/unit7/harness.js";
import {
  buildSdrCreate,
  createSdr,
  sdrCreateSpec,
  sdrRespondSpec,
} from "../tests/fixtures/unit7/ports.js";

const database = "byrdview_unit_trace";
const adminUrl = "postgres://127.0.0.1:5432/postgres";
const traceUrl = `postgres://127.0.0.1:5432/${database}`;
const root = resolve(process.cwd());

let pool: pg.Pool;
let scenario: U6M403Scenario;

function show(event: string, lines: readonly string[]) {
  console.log(`\n${event}`);
  for (const line of lines) console.log(`  ${line}`);
}

function code(row: Record<string, unknown>) {
  return `${row.classification} ${row.reason_code}`;
}

beforeAll(async () => {
  const admin = new pg.Pool({ connectionString: adminUrl });
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [database],
  );
  await admin.query(`DROP DATABASE IF EXISTS ${database}`);
  await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();

  pool = new pg.Pool({ connectionString: traceUrl, max: 8 });
  const client = await pool.connect();
  try {
    await provisionU4Roles(client);
    await applyUnit2Migrations(client);
    await applyUnit3Migrations(client);
    await applyUnit4Migrations(client);
    await client.query(
      await readFile(
        resolve(root, "tests/fixtures/unit5/u5_u6_role_bootstrap.sql"),
        "utf8",
      ),
    );
    await applyUnit5U6FoundationMigrations(client);
    await applyUnit6M403Migration(client);
    await client.query(
      await readFile(
        resolve(root, "tests/fixtures/unit7/u7_role_bootstrap.sql"),
        "utf8",
      ),
    );
    await applyUnit7Migrations(client);
  } finally {
    client.release();
  }
  scenario = await seedM403Scenario(pool);
}, 180_000);

afterAll(async () => {
  await pool?.end();
});

it("runs five events through the units that own them", async () => {
  const person = await verifyAndSubmit(
    pool,
    scenario,
    "person-floor-camera",
    0,
    1,
  );
  show("1  camera  person on the floor camera", [
    `Unit 6 record_adapter_inbound_verification_v1  ${person.verification.verification_result}`,
    `Unit 6 submit_adapter_read_result_v1          ${code(person.row)}`,
    `Unit 5 lineage                                ${person.row.lineage_state} ${person.row.lineage_id}`,
    "Unit 4                                         not entered, no physical command",
    "Unit 7                                         not entered, no agent called",
  ]);

  const replay = await inScope(
    pool,
    "fb_provider_adapter_runtime",
    asScope(scenario.scope, person.request.correlation_id),
    async (client) => (await submitPort(client, person.request))[0]!,
  );
  show("2  camera  the same webhook sent again", [
    `Unit 6 submit_adapter_read_result_v1          ${code(replay)}`,
    `Unit 5 lineage                                ${replay.lineage_state} ${replay.lineage_id}`,
    "replay                                        same lineage and same evidence, no second raw row",
  ]);

  const later = await verifyAndSubmit(
    pool,
    scenario,
    "person-floor-camera-later",
    1,
    2,
  );
  show("3  camera  the same person, a later sighting", [
    `Unit 6 record_adapter_inbound_verification_v1  ${later.verification.verification_result}`,
    `Unit 6 submit_adapter_read_result_v1          ${code(later.row)}`,
    `Unit 5 lineage                                ${later.row.lineage_state} ${later.row.lineage_id}`,
    `different delivery from event 1               ${later.row.lineage_id !== person.row.lineage_id}`,
  ]);

  const safety = await verifyAndSubmit(
    pool,
    scenario,
    "safety-floor-camera",
    2,
    3,
  );
  show("4  camera  safety alert on the floor camera", [
    `Unit 6 record_adapter_inbound_verification_v1  ${safety.verification.verification_result}`,
    `Unit 6 submit_adapter_read_result_v1          ${code(safety.row)}`,
    `Unit 5 lineage                                ${safety.row.lineage_state} ${safety.row.lineage_id}`,
    "Unit 4                                         not entered, shadow mode takes no action",
  ]);

  const csa = await seedAgent(pool, scenario.scope, "CSA");
  const vgm = await seedAgent(pool, scenario.scope, "VGM");
  const csaChain = await seedChain(pool, csa, sdrCreateSpec(vgm.principalId));
  const vgmChain = await seedChain(pool, vgm, sdrRespondSpec(csa.principalId));
  const [decision] = await createSdr(pool, csa, (correlationId) =>
    buildSdrCreate(
      csa,
      csaChain,
      { agent: vgm, respond: vgmChain },
      correlationId,
    ),
  );
  show("5  customer service asks the virtual GM about a charge", [
    `Unit 7 create_structured_decision_request_v1  ${decision?.classification} ${decision?.reason_code}`,
    `state                                          ${decision?.state}`,
    "Unit 4                                         not entered, a proposal is not a completed action",
    "Unit 6                                         not entered, this call did not come from a provider",
  ]);

  const counts = await pool.query<{
    lineages: string;
    actions: string;
    decisions: string;
  }>(`
    SELECT
      (SELECT count(*) FROM freebyrd_event_ingress_normalization.ingress_lineage) AS lineages,
      (SELECT count(*) FROM freebyrd_action_ledger_delivery.controlled_action) AS actions,
      (SELECT count(*) FROM freebyrd_agent_gateway_orchestration.structured_decision_request) AS decisions
  `);
  const row = counts.rows[0]!;
  show("database byrdview_unit_trace", [
    `Unit 5 lineages   ${row.lineages}`,
    `Unit 4 actions    ${row.actions}`,
    `Unit 7 decisions  ${row.decisions}`,
  ]);

  expect(person.verification.verification_result).toBe("VERIFIED");
  expect(person.row).toMatchObject({
    classification: "SUCCESS",
    reason_code: "RAW_RECORDED",
    lineage_state: "RAW_RECORDED",
  });
  expect(replay.lineage_id).toBe(person.row.lineage_id);
  expect(replay.evidence_reference_id).toBe(person.row.evidence_reference_id);
  expect(replay.reason_code).toBe("RAW_RECORDED");
  expect(later.row.lineage_id).not.toBe(person.row.lineage_id);
  expect(later.row.reason_code).toBe("RAW_RECORDED");
  expect(safety.row.reason_code).toBe("RAW_RECORDED");
  expect(decision).toMatchObject({
    classification: "SUCCESS",
    reason_code: "U7_SDR_CREATED",
    state: "PENDING",
  });
  expect(row.actions).toBe("0");
  expect(row.lineages).toBe("3");
  expect(row.decisions).toBe("1");
}, 120_000);
