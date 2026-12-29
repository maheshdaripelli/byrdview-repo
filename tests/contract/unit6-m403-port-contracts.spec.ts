import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as adapters from "../../packages/modules/provider-adapters/src/unit6/index.js";
import * as health from "../../packages/modules/provider-capability-health/src/unit6/index.js";
import {
  expectedUnit6M403MigrationNames,
  unit6M403MigrationsTable,
  unit6M403Stage,
  verifyUnit6M403MigrationManifest,
} from "../../apps/migration/src/unit6-m403.js";

/** Engine-free M403 contract checks: SQL composite/return shapes, literal contracts, digests and manifest. */
const M403 =
  "db/migrations/unit6-m403/202610010403_unit6_ports_acl_catalog_assertions.sql";
const sql = () => readFile(resolve(M403), "utf8");
const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest();

function compositeFields(text: string, type: string): string[] {
  const m = text.match(
    new RegExp(`CREATE TYPE [a-z_]+\\.${type} AS \\(([^;]*?)\\n\\);`, "s"),
  );
  if (!m) throw new Error(`type ${type} not found`);
  return m[1]!
    .split(",")
    .map((f) => f.trim().split(/\s+/)[0]!)
    .filter(Boolean);
}
function returnFields(text: string, fn: string): string[] {
  const m = text.match(
    new RegExp(
      `CREATE FUNCTION [a-z_]+\\.${fn}\\([^)]*\\)\\s*RETURNS TABLE\\((.*?)\\)\\nLANGUAGE`,
      "s",
    ),
  );
  if (!m) throw new Error(`function ${fn} not found`);
  return m[1]!.split(",").map((f) => f.trim().split(/\s+/)[0]!);
}

const ENVELOPE = [
  "contract_name",
  "contract_version",
  "request_id",
  "idempotency_key",
  "tenant_id",
  "location_id",
  "scope_kind",
];
const RUNTIME_ENVELOPE = [
  ...ENVELOPE,
  "principal_ref",
  "actor_ref",
  "correlation_id",
  "causation_id",
  "request_digest",
];
const READ_ENVELOPE = [
  ...ENVELOPE,
  "principal_id",
  "correlation_id",
  "causation_id",
  "request_digest",
];

describe("§4.2-§4.6 exact request composites (work order field order)", () => {
  it("inbound verification, read result, registry fact, readback and U4 fact composites match exactly", async () => {
    const text = await sql();
    expect(
      compositeFields(text, "fb_u6_adapter_inbound_verification_request_v1"),
    ).toEqual([
      ...RUNTIME_ENVELOPE,
      "provider_connection_id",
      "expected_connection_digest",
      "expected_connection_version",
      "adapter_registry_id",
      "adapter_implementation_digest",
      "adapter_mapping_revision_id",
      "mapping_revision_digest",
      "transport_auth_claim_digest",
      "message_digest",
      "local_fixture_digest",
    ]);
    expect(
      compositeFields(text, "fb_u6_adapter_read_result_request_v1"),
    ).toEqual([
      ...RUNTIME_ENVELOPE,
      "provider_connection_id",
      "expected_connection_digest",
      "expected_connection_version",
      "adapter_registry_id",
      "adapter_implementation_digest",
      "adapter_mapping_revision_id",
      "mapping_revision_digest",
      "adapter_read_cursor_id",
      "cursor_partition_code",
      "expected_cursor_version",
      "expected_next_sequence",
      "lease_generation",
      "lease_token_hash",
      "source_sequence",
      "adapter_inbound_verification_id",
      "verification_record_digest",
      "raw_ingress_envelope",
      "local_fixture_digest",
      "rate_window_reference_digest",
    ]);
    expect(text).toContain(
      "raw_ingress_envelope freebyrd_event_ingress_normalization.fb_u5_raw_ingress_envelope_v1",
    );
    expect(
      compositeFields(text, "fb_u6_adapter_registry_fact_read_request_v1"),
    ).toEqual([
      ...READ_ENVELOPE,
      "adapter_registry_id",
      "expected_implementation_digest",
    ]);
    expect(
      compositeFields(text, "fb_u6_reconciliation_readback_request_v1"),
    ).toEqual([
      ...RUNTIME_ENVELOPE,
      "provider_connection_id",
      "expected_connection_digest",
      "expected_connection_version",
      "reconciliation_capability_id",
      "readback_contract_name",
      "readback_contract_version",
      "capability_manifest_id",
      "capability_manifest_digest",
      "related_action_ref",
      "related_action_digest",
      "related_ingress_ref",
      "related_ingress_digest",
      "related_source_observation_ref",
      "related_source_observation_digest",
      "query_key_digest",
      "result_digest",
      "readback_outcome",
      "observed_at_utc",
      "local_fixture_digest",
      "evidence_digest",
      "expected_capability_version",
      "freshness_deadline_utc",
    ]);
    expect(
      compositeFields(text, "fb_u6_u4_capability_fact_read_request_v1"),
    ).toEqual([
      ...READ_ENVELOPE,
      "action_id",
      "action_intent_digest",
      "u6_capability_reference_id",
      "u6_capability_reference_digest",
      "provider_connection_id",
      "expected_connection_digest",
      "expected_connection_version",
      "expected_adapter_registry_id",
      "expected_adapter_implementation_digest",
      "capability_manifest_id",
      "capability_descriptor_digest",
      "target_digest",
      "capability_certification_id",
      "certification_evidence_digest",
      "reconciliation_readback_id",
      "readback_result_digest",
      "required_freshness_deadline_utc",
      "local_profile_code",
      "local_profile_digest",
    ]);
  });

  it("return tables match the module field constants; the submit result embeds the eight U5 capture fields contiguously", async () => {
    const text = await sql();
    expect(
      returnFields(text, "record_adapter_inbound_verification_v1"),
    ).toEqual([...adapters.U6_INBOUND_VERIFICATION_RESULT_FIELDS]);
    const submit = returnFields(text, "submit_adapter_read_result_v1");
    expect(submit).toEqual([...adapters.U6_READ_RESULT_FIELDS]);
    expect(returnFields(text, "read_adapter_registry_fact_v1")).toEqual([
      ...adapters.U6_REGISTRY_FACT_FIELDS,
    ]);
    expect(returnFields(text, "record_reconciliation_readback_v1")).toEqual([
      ...health.U6_READBACK_RESULT_FIELDS,
    ]);
    expect(
      returnFields(text, "read_u4_restrictive_capability_fact_v1"),
    ).toEqual([...health.U6_U4_FACT_RESULT_FIELDS]);
    // request_id first, then lineage..recorded_at contiguous: the native capture_raw_ingress_v1 names/order.
    const u5 = [...adapters.U6_U5_CAPTURE_FIELDS];
    expect(submit[0]).toBe(u5[0]);
    const start = submit.indexOf("lineage_id");
    expect(submit.slice(start, start + 7)).toEqual(u5.slice(1));
    const m301 = await readFile(
      resolve(
        "db/migrations/unit5/202610010301_unit5_ingress_evidence_foundation.sql",
      ),
      "utf8",
    );
    expect(m301).toContain(
      "RETURNS TABLE(request_id uuid, lineage_id uuid, evidence_reference_id uuid, evidence_reference_digest bytea,\n  lineage_state text, classification text, reason_code text, recorded_at_utc timestamptz)",
    );
  });

  it("literal contract names/versions in SQL equal the module contracts", async () => {
    const text = await sql();
    for (const c of [
      ...Object.values(adapters.U6_M403_ADAPTERS_CONTRACTS),
      ...Object.values(health.U6_M403_HEALTH_CONTRACTS),
    ]) {
      expect(c.version).toBe("1");
      expect(text).toContain(`IS DISTINCT FROM '${c.name}'`);
      expect(text).toContain(`'${c.name}|1|'`);
    }
  });
});

describe("§4.1 canonical digests and sealed acceptance bindings", () => {
  it("sealed digests are sha256 of the literal UTF-8 strings that the SQL also hashes", async () => {
    const text = await sql();
    const literals = [
      ...Object.values(adapters.U6_M403_SEALED_LITERALS),
      ...Object.values(health.U6_M403_SEALED_HEALTH_LITERALS),
      adapters.U6_M403_LOCAL_SYNTHETIC_IMPLEMENTATION_LITERAL,
    ];
    for (const literal of literals.slice(0, -1))
      expect(text).toContain(`sha256(convert_to('${literal}','UTF8'))`);
    expect(adapters.U6_M403_SEALED_DIGESTS.rateWindow).toEqual(
      sha256("freebyrd.u6.m403.local-synthetic-rate-window/1"),
    );
    expect(
      adapters.U6_M403_SEALED_DIGESTS.localSyntheticImplementation,
    ).toEqual(
      sha256(
        "freebyrd.u6.adapter-implementation/LOCAL_SYNTHETIC_READ_ADAPTER/1",
      ),
    );
    expect(health.U6_M403_SEALED_HEALTH_DIGESTS.capabilityProfile).toEqual(
      sha256("freebyrd.u6.m403.local-synthetic-capability-profile/1"),
    );
  });

  it("the TS request digest is the length-prefixed field encoding with the literal contract prefix (known vector)", () => {
    const r = {
      contract_name: "freebyrd.u6.adapter-registry-fact-read",
      contract_version: "1",
      request_id: "00000000-0000-4000-8000-000000000001",
      idempotency_key: "00000000-0000-4000-8000-000000000002",
      tenant_id: "00000000-0000-4000-8000-000000000003",
      location_id: null,
      scope_kind: "TENANT" as const,
      principal_id: "00000000-0000-4000-8000-000000000004",
      correlation_id: "00000000-0000-4000-8000-000000000005",
      causation_id: "00000000-0000-4000-8000-000000000006",
      adapter_registry_id: "b6000000-0000-4000-8000-000000000002",
      expected_implementation_digest: Buffer.alloc(32, 0xab),
    };
    const parts = [
      r.contract_name,
      r.contract_version,
      r.request_id,
      r.idempotency_key,
      r.tenant_id,
      null,
      r.scope_kind,
      r.principal_id,
      r.correlation_id,
      r.causation_id,
      r.adapter_registry_id,
      "ab".repeat(32),
    ];
    const canonical =
      "freebyrd.u6.adapter-registry-fact-read|1|" +
      parts
        .map((p) => (p === null ? "-1:" : `${Buffer.byteLength(p)}:${p}`))
        .join("");
    expect(adapters.registryFactReadRequestDigest(r)).toEqual(
      sha256(canonical),
    );
  });

  it("the nested U5 digest helper reproduces the M301 envelope digest formula", async () => {
    const m301 = await readFile(
      resolve(
        "db/migrations/unit5/202610010301_unit5_ingress_evidence_foundation.sql",
      ),
      "utf8",
    );
    const m403 = await sql();
    const field = (s: string) =>
      s
        .match(
          /'freebyrd\.u5\.raw-ingress-envelope\/1\|' \|\| \(SELECT string_agg\([\s\S]*?\]::text\[\]\)/,
        )![0]
        .replace(/p_envelope\.|e\./g, "")
        .replace(/\s+/g, " ");
    expect(field(m403)).toBe(field(m301));
  });
});

describe("§3.2 isolated M403 manifest", () => {
  it("the one-entry manifest reproduces the on-disk migration hash", async () => {
    const manifest = await verifyUnit6M403MigrationManifest();
    expect(manifest).toEqual({
      schemaVersion: 1,
      algorithm: "SHA-256",
      stage: unit6M403Stage,
      migrations: [
        {
          name: expectedUnit6M403MigrationNames[0],
          sha256: sha256(await readFile(resolve(M403))).toString("hex"),
        },
      ],
    });
    expect(unit6M403MigrationsTable).toBe("freebyrd_unit6_m403_migrations");
  });
});
