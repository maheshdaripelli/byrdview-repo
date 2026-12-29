/**
 * Proves operator registration, store onboarding, staff registration, and login
 * go through Businesses and stores and People and their access scope.
 * Also installs that revision on the duty database when the functions are absent.
 * Does not drop the duty database and does not insert a person there.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  hashPassword,
  verifyPassword,
} from "../apps/api/src/owner-slice/accounts.js";
import { applyUnit2Migrations } from "../apps/migration/src/main.js";
import { provisionU4Roles } from "../tests/fixtures/unit4/harness.js";

const database = "byrdview_account";
const adminUrl = "postgres://127.0.0.1:5432/postgres";
const accountUrl = `postgres://127.0.0.1:5432/${database}`;
const dutyUrl = "postgres://127.0.0.1:5432/byrdview";
const root = resolve(process.cwd());
const revision = resolve(
  root,
  "db/revisions/people-and-access/202611100001_account.sql",
);

let pool: pg.Pool;

beforeAll(async () => {
  const admin = new pg.Pool({ connectionString: adminUrl });
  await admin.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [database],
  );
  await admin.query(`DROP DATABASE IF EXISTS ${database}`);
  await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();
  pool = new pg.Pool({ connectionString: accountUrl, max: 4 });
  const client = await pool.connect();
  try {
    await provisionU4Roles(client);
    await applyUnit2Migrations(client);
    await client.query(await readFile(revision, "utf8"));
  } finally {
    client.release();
  }
});

afterAll(async () => {
  await pool.end();
});

it("registers an operator, opens one store, adds staff, and checks the password outside SQL", async () => {
  const verifier = hashPassword("correct-horse-battery");
  const operator = await pool.query<{
    tenant_id: string;
    principal_id: string;
  }>(
    `SELECT tenant_id, principal_id
     FROM freebyrd_identity_scope.register_operator_v1($1, $2, $3, $4)`,
    ["owner@example.com", "Store Owner", "Example Laundry", verifier],
  );
  const tenantId = operator.rows[0]?.tenant_id;
  const principalId = operator.rows[0]?.principal_id;
  expect(tenantId).toBeTruthy();
  expect(principalId).toBeTruthy();

  const store = await pool.query<{ location_id: string }>(
    `SELECT freebyrd_tenant_location.onboard_store_v1($1, $2, $3, $4, $5) AS location_id`,
    [tenantId, principalId, "Round Rock", "Round Rock", "example-round-rock"],
  );
  expect(store.rows[0]?.location_id).toBeTruthy();

  const login = await pool.query<{
    password_verifier: string;
    account_kind: string;
    location_id: string;
  }>(
    `SELECT password_verifier, account_kind, location_id
     FROM freebyrd_identity_scope.lookup_login_v1($1)`,
    ["Owner@Example.com"],
  );
  expect(login.rows[0]?.account_kind).toBe("OPERATOR");
  expect(login.rows[0]?.location_id).toBe(store.rows[0]?.location_id);
  expect(
    verifyPassword("correct-horse-battery", login.rows[0].password_verifier),
  ).toBe(true);

  const staff = await pool.query<{ principal_id: string }>(
    `SELECT freebyrd_identity_scope.register_staff_v1($1, $2, $3, $4, $5, $6) AS principal_id`,
    [
      tenantId,
      principalId,
      store.rows[0]?.location_id,
      "staff@example.com",
      "Floor Staff",
      hashPassword("another-strong-password"),
    ],
  );
  expect(staff.rows[0]?.principal_id).toBeTruthy();

  await expect(
    pool.query(
      `SELECT tenant_id FROM freebyrd_identity_scope.register_operator_v1($1, $2, $3, $4)`,
      ["staff@example.com", "Other Owner", "Other Laundry", verifier],
    ),
  ).rejects.toMatchObject({ message: "FB_ACCOUNT_EMAIL_IN_USE" });

  const audit = await pool.query<{ event_type: string }>(
    `SELECT event_type FROM freebyrd_evidence_audit.audit_event WHERE tenant_id = $1 ORDER BY integrity_sequence`,
    [tenantId],
  );
  expect(audit.rows.map((row) => row.event_type)).toEqual([
    "PERSON_REGISTERED",
    "STORE_ONBOARDED",
    "STAFF_REGISTERED",
  ]);
});

it("installs the account revision on the duty database without creating a person", async () => {
  const duty = new pg.Pool({ connectionString: dutyUrl, max: 1 });
  const client = await duty.connect();
  try {
    const present = await client.query<{ present: boolean }>(
      `SELECT to_regprocedure('freebyrd_identity_scope.register_operator_v1(text,text,text,text)') IS NOT NULL AS present`,
    );
    if (!present.rows[0]?.present) {
      const schemas = await client.query<{ present: boolean }>(
        `SELECT to_regnamespace('freebyrd_identity_scope') IS NOT NULL AS present`,
      );
      if (!schemas.rows[0]?.present) {
        await provisionU4Roles(client);
        await applyUnit2Migrations(client);
      }
      await client.query(await readFile(revision, "utf8"));
    }
    const installed = await client.query<{ name: string }>(
      `SELECT proname AS name
       FROM pg_proc
       JOIN pg_namespace ON pg_namespace.oid = pg_proc.pronamespace
       WHERE nspname = 'freebyrd_identity_scope'
         AND proname IN ('register_operator_v1', 'register_staff_v1', 'lookup_login_v1')
       ORDER BY proname`,
    );
    expect(installed.rows.map((row) => row.name)).toEqual([
      "lookup_login_v1",
      "register_operator_v1",
      "register_staff_v1",
    ]);
    const storePort = await client.query<{ present: boolean }>(
      `SELECT to_regprocedure('freebyrd_tenant_location.onboard_store_v1(uuid,uuid,text,text,text)') IS NOT NULL AS present`,
    );
    expect(storePort.rows[0]?.present).toBe(true);
  } finally {
    client.release();
    await duty.end();
  }
});
