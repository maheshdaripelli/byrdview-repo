import { createHash, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";

const ROLES = new Set([
  "fb_provider_capability_setup_runtime",
  "fb_provider_adapters_definer",
  "fb_provider_adapter_runtime",
  "fb_agent_gateway_runtime",
]);

let portPool: Pool | null = null;

/** Local superuser entry. The duty login is not a member of the grantee roles. */
export function localPortPool() {
  if (process.env.BYRDVIEW_ENV !== "local") return null;
  const url =
    process.env.BYRDVIEW_PORT_DATABASE_URL ??
    "postgres://127.0.0.1:5432/byrdview";
  portPool ??= new Pool({ connectionString: url, max: 4 });
  return portPool;
}

export function toRecordJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value)) return `\\x${value.toString("hex")}`;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(toRecordJson);
  if (typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        toRecordJson(item),
      ]),
    );
  return value;
}

export async function callPort(
  client: PoolClient,
  qualifiedFunction: string,
  qualifiedType: string,
  request: unknown,
) {
  const rows = await client.query(
    `SELECT * FROM ${qualifiedFunction}(jsonb_populate_record(NULL::${qualifiedType}, $1::jsonb))`,
    [JSON.stringify(toRecordJson(request))],
  );
  return rows.rows as Record<string, unknown>[];
}

export async function asRole<T>(
  pool: Pool,
  role: string,
  scope: {
    tenantId: string;
    principalId: string;
    locationId: string | null;
    correlationId?: string;
  },
  work: (client: PoolClient, correlationId: string) => Promise<T>,
) {
  if (!ROLES.has(role)) throw new Error("PORT_ROLE_REFUSED");
  const client = await pool.connect();
  const correlationId = scope.correlationId ?? randomUUID();
  try {
    await client.query(`SET SESSION AUTHORIZATION ${role}`);
    await client.query("BEGIN");
    await client.query(
      `SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true),
              set_config('app.correlation_id',$3,true), set_config('app.location_id',$4,true)`,
      [
        scope.tenantId,
        scope.principalId,
        correlationId,
        scope.locationId ?? "",
      ],
    );
    const result = await work(client, correlationId);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.query("RESET SESSION AUTHORIZATION");
    client.release();
  }
}

export async function asAdministrator<T>(
  pool: Pool,
  scope: { tenantId: string; principalId: string; locationId: string | null },
  work: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true),
              set_config('app.correlation_id',$3,true), set_config('app.location_id',$4,true)`,
      [scope.tenantId, scope.principalId, randomUUID(), scope.locationId ?? ""],
    );
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function syntheticDigest(prefix: string, label: string) {
  return createHash("sha256").update(`${prefix}${label}`, "utf8").digest();
}

export function canonicalDigest(
  prefix: string,
  parts: readonly (string | null)[],
) {
  let canonical = prefix;
  for (const part of parts) {
    canonical +=
      part === null ? "-1:" : `${Buffer.byteLength(part, "utf8")}:${part}`;
  }
  return createHash("sha256").update(canonical, "utf8").digest();
}

export function asBuffer(value: unknown) {
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "string" && value.startsWith("\\x"))
    return Buffer.from(value.slice(2), "hex");
  throw new Error("BAD_DIGEST");
}
