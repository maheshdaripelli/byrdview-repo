/**
 * One simulated camera body through Provider adapters and Event intake,
 * then Customer Service asks the Virtual GM. No refund and no completed action.
 * Installs the module chain on the duty database when the ports are absent.
 */
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import pg from "pg";
import { afterAll, expect, it } from "vitest";
import { hashPassword } from "../apps/api/src/owner-slice/accounts.js";
import {
  askVirtualGm,
  linkStore,
  submitCamera,
} from "../apps/api/src/owner-slice/store-link.js";
import { applyUnit3Migrations } from "../apps/migration/src/unit3.js";
import { applyUnit4Migrations } from "../apps/migration/src/unit4.js";
import { applyUnit5U6FoundationMigrations } from "../apps/migration/src/unit5.js";
import { applyUnit6M403Migration } from "../apps/migration/src/unit6-m403.js";
import { applyUnit7Migrations } from "../apps/migration/src/unit7.js";
import { provisionU4Roles } from "../tests/fixtures/unit4/harness.js";

const dutyUrl = "postgres://127.0.0.1:5432/byrdview";
const root = resolve(process.cwd());
const pool = new pg.Pool({ connectionString: dutyUrl, max: 4 });

async function portsReady() {
  const found = await pool.query<{ present: boolean }>(
    `SELECT to_regprocedure('freebyrd_provider_adapters.submit_adapter_read_result_v1(freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1)') IS NOT NULL AS present`,
  );
  return found.rows[0]?.present === true;
}

async function installPorts() {
  if (await portsReady()) return;
  const client = await pool.connect();
  try {
    await provisionU4Roles(client);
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
}

afterAll(async () => {
  await pool.end();
});

it("records one camera event and asks the Virtual GM without a refund or an action", async () => {
  await installPorts();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS byrdview.camera_binding (
      location_id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL,
      principal_id uuid NOT NULL,
      provider_connection_id uuid NOT NULL,
      connection_digest bytea NOT NULL,
      connection_version integer NOT NULL,
      mapping_revision_id uuid NOT NULL,
      mapping_digest bytea NOT NULL,
      cursor_id uuid NOT NULL,
      cursor_partition text NOT NULL,
      cursor_version integer NOT NULL,
      next_sequence integer NOT NULL,
      lease_generation integer NOT NULL,
      lease_token_hash bytea NOT NULL
    );
    CREATE TABLE IF NOT EXISTS byrdview.desk_binding (
      location_id uuid PRIMARY KEY,
      tenant_id uuid NOT NULL,
      bundle jsonb NOT NULL
    );
  `);
  const email = `desk-${randomUUID()}@example.com`;
  const operator = await pool.query<{
    tenant_id: string;
    principal_id: string;
  }>(
    `SELECT tenant_id, principal_id
       FROM freebyrd_identity_scope.register_operator_v1($1,$2,$3,$4)`,
    [
      email,
      "Desk Operator",
      "Desk Laundry",
      hashPassword("correct-horse-battery"),
    ],
  );
  const tenantId = operator.rows[0]?.tenant_id;
  const principalId = operator.rows[0]?.principal_id;
  expect(tenantId).toBeTruthy();
  const store = await pool.query<{ location_id: string }>(
    `SELECT freebyrd_tenant_location.onboard_store_v1($1,$2,$3,$4,$5) AS location_id`,
    [
      tenantId,
      principalId,
      "Desk Store",
      "Round Rock",
      `desk-${randomUUID().slice(0, 8)}`,
    ],
  );
  const locationId = store.rows[0]?.location_id;
  expect(locationId).toBeTruthy();
  await pool.query(
    `INSERT INTO byrdview.location
      (id, slug, name, city, code_hash, store_open, mark_unavailable_allowed, credit_limit_cents)
     VALUES ($1,$2,'Desk Store','Round Rock','scrypt$test$test',true,true,NULL)`,
    [locationId, `desk-loc-${locationId?.slice(0, 8)}`],
  );
  await linkStore(pool, {
    tenantId: tenantId!,
    principalId: principalId!,
    locationId: locationId!,
  });
  const raw = JSON.stringify({
    activityTrigger: "MOTION_HUMAN",
    summary: `Human Motion at Desk Store ${randomUUID()}`,
    deviceUuid: "cam-floor",
  });
  const recorded = await submitCamera(pool, locationId!, raw);
  expect(recorded.accepted).toBe(true);
  if (!recorded.accepted) return;
  expect(recorded.lineageId).toBeTruthy();
  const asked = await askVirtualGm(pool, locationId!, randomUUID());
  expect(asked.entered).toBe(true);
  if (asked.entered) expect(asked.state).toBe("PENDING");
  const actions = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM freebyrd_action_ledger_delivery.controlled_action WHERE tenant_id = $1`,
    [tenantId],
  );
  const credits = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM byrdview.ledger_entry
      WHERE location_id = $1 AND action_code = 'RECORD_CREDIT'`,
    [locationId],
  );
  expect(actions.rows[0]?.n).toBe("0");
  expect(credits.rows[0]?.n).toBe("0");
}, 180_000);
