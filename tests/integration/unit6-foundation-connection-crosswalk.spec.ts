import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  AD,
  asScope,
  callPort,
  count,
  EV,
  HE,
  inScope,
  registerConnection,
  registerCrosswalk,
  revokeConnection,
  seedCapabilityManifest,
  seedScenario,
  seedTenant,
  setConnectionLifecycleFixture,
  startU5Database,
  type U5Database,
  type U5Scenario,
  type U5Scope,
  type U6Connection,
} from "../fixtures/unit5/harness.js";
import * as health from "../../packages/modules/provider-capability-health/src/unit6/index.js";
import * as adapters from "../../packages/modules/provider-adapters/src/unit6/index.js";
import { unit6 as kit6 } from "../../packages/testkit/src/index.js";

let db: U5Database;
beforeAll(async () => {
  db = await startU5Database("unit6-foundation-connection-crosswalk");
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

/** N2 fact read through the adapters-definer owner session (its sole non-owner grantee). */
async function readFact(
  scope: U5Scope,
  connectionId: string,
  digest: Buffer,
  version: number,
): Promise<Record<string, unknown>> {
  return inScope(
    db.pool,
    "fb_provider_adapters_definer",
    asScope(scope),
    async (c, correlationId) =>
      (
        await callPort(
          c,
          `${HE}.read_provider_connection_lifecycle_fact_v1`,
          `${HE}.fb_u6_provider_connection_lifecycle_fact_read_request_v1`,
          {
            contract_name: health.U6_HEALTH_CONTRACTS.lifecycleFactRead,
            request_id: randomUUID(),
            idempotency_key: randomUUID(),
            tenant_id: scope.tenantId,
            location_id: scope.locationId,
            scope_kind: scope.scopeKind,
            principal_id: scope.principalId,
            correlation_id: correlationId,
            causation_id: randomUUID(),
            provider_connection_id: connectionId,
            expected_connection_digest: digest,
            expected_connection_version: version,
          },
        )
      )[0]!,
  );
}

async function bindingRead(
  s: U5Scenario,
  overrides: Record<string, unknown> = {},
) {
  return inScope(
    db.pool,
    "fb_event_ingress_normalization_definer",
    asScope(s.scope),
    async (c, correlationId) =>
      (
        await callPort(
          c,
          `${AD}.read_provider_entity_crosswalk_binding_v1`,
          `${AD}.fb_u6_provider_entity_crosswalk_binding_read_request_v1`,
          {
            contract_name: "freebyrd.u6.provider-entity-crosswalk-binding-read",
            contract_version: "1",
            request_id: randomUUID(),
            idempotency_key: randomUUID(),
            tenant_id: s.scope.tenantId,
            location_id: s.scope.locationId,
            scope_kind: s.scope.scopeKind,
            principal_ref: s.scope.principalId,
            correlation_id: correlationId,
            causation_id: randomUUID(),
            provider_connection_id: s.connection.providerConnectionId,
            expected_connection_digest: s.connection.connectionDigest,
            expected_connection_version: s.connection.connectionVersion,
            source_entity_type: kit6.U6_SYNTHETIC_ENTITY_TYPE,
            source_key_hash: s.crosswalk.externalKeyHash,
            expected_canonical_object_type:
              kit6.U6_SYNTHETIC_CANONICAL_OBJECT_TYPE,
            expected_canonical_object_id: s.crosswalk.canonicalObjectId,
            expected_canonical_object_digest: s.crosswalk.canonicalObjectDigest,
            adapter_mapping_revision_id: s.mapping.adapterMappingId,
            mapping_revision_digest: s.mapping.adapterMappingDigest,
            ...overrides,
          },
        )
      )[0]!,
  );
}

describe("U6 connection setup ports (M401)", () => {
  it("registers a LOCAL_SYNTHETIC connection in DRAFT with the server-derived configuration digest", async () => {
    const scope = await seedTenant(db.pool);
    const row = await registerConnection(db.pool, scope);
    expect(row.classification).toBe("SUCCESS");
    expect(row.connection_lifecycle).toBe("DRAFT");
    expect(row.connection_version).toBe("1");
    const expected = health.connectionConfigurationDigest({
      tenant_id: scope.tenantId,
      location_id: null,
      scope_kind: "TENANT",
      adapter_registry_id:
        kit6.U6_FIXTURE_ADAPTERS.LOCAL_SYNTHETIC_READ_ADAPTER,
      provider_family_code: kit6.U6_SYNTHETIC_PROVIDER_FAMILY,
      connection_kind: "LOCAL_SYNTHETIC",
      configuration_input_digest: kit6.u6SyntheticDigest(
        `config|${scope.tenantId}`,
      ),
    });
    expect(
      (row.connection_configuration_digest as Buffer).equals(expected),
    ).toBe(true);
    const again = await registerConnection(db.pool, scope);
    expect(again.classification).toBe("DUPLICATE_SUCCESS");
    expect(again.provider_connection_id).toBe(row.provider_connection_id);
  });

  it("FUTURE_REAL and any credential reference are RESTRICTED with no row", async () => {
    const scope = await seedTenant(db.pool);
    const future = await registerConnection(db.pool, scope, {
      connection_kind: "FUTURE_REAL",
      adapter_registry_id: randomUUID(),
    });
    expect(future.classification).toBe("RESTRICTED");
    expect(future.reason_code).toBe("U6_FUTURE_REAL_REGISTRATION_UNAVAILABLE");
    const credential = await registerConnection(db.pool, scope, {
      credential_reference_id: randomUUID(),
    });
    expect(credential.reason_code).toBe("U6_CREDENTIAL_REFERENCE_UNAVAILABLE");
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${HE}.provider_connection WHERE tenant_id=$1`,
        [scope.tenantId],
      ),
    ).toBe(0);
    expect(
      await count(db.pool, `SELECT 1 FROM ${HE}.provider_credential_reference`),
    ).toBe(0);
  });

  it("a second active local connection for the same family is rejected; reused key is IDEMPOTENCY_CONFLICT", async () => {
    const scope = await seedTenant(db.pool);
    const first = await registerConnection(db.pool, scope);
    const conflict = await registerConnection(db.pool, scope, {
      configuration_input_digest: kit6.u6SyntheticDigest(
        `other-config|${scope.tenantId}`,
      ),
    });
    expect(conflict.classification).toBe("REJECTED");
    expect(conflict.reason_code).toBe("U6_ACTIVE_CONNECTION_CONFLICT");
    expect(first.classification).toBe("SUCCESS");
  });

  it("the static registry identity is enforced (LOCAL_SYNTHETIC must use the local synthetic adapter)", async () => {
    const scope = await seedTenant(db.pool);
    await expect(
      registerConnection(db.pool, scope, {
        adapter_registry_id: kit6.U6_FIXTURE_ADAPTERS.NULL_READ_ADAPTER,
      }),
    ).rejects.toThrow(/FB_U6_REGISTRY_IDENTITY_MISMATCH/);
  });

  it("records an immutable synthetic snapshot only against an exact manifest; never certification", async () => {
    const s = await seedScenario(db.pool);
    const manifest = await seedCapabilityManifest(
      db.pool,
      s.scope,
      s.connection,
    );
    const snapshot = async (overrides: Record<string, unknown> = {}) =>
      inScope(
        db.pool,
        "fb_provider_capability_setup_runtime",
        asScope(s.scope),
        async (c, correlationId) => {
          const unsigned = {
            contract_name: "freebyrd.u6.synthetic-capability-snapshot",
            contract_version: "1",
            request_id: randomUUID(),
            idempotency_key: randomUUID(),
            tenant_id: s.scope.tenantId,
            location_id: s.scope.locationId,
            scope_kind: s.scope.scopeKind,
            principal_ref: s.scope.principalId,
            actor_ref: null,
            correlation_id: correlationId,
            causation_id: null,
            provider_connection_id: s.connection.providerConnectionId,
            expected_connection_version: s.connection.connectionVersion,
            capability_manifest_id: manifest.manifestId,
            capability_code: "LOCAL_SYNTHETIC_READ",
            target_type: "SYNTHETIC_TARGET",
            target_id: manifest.targetId,
            target_digest: manifest.targetDigest,
            health_state: "HEALTHY" as const,
            observed_at_utc: new Date("2026-10-01T00:00:00.000Z"),
            freshness_deadline_utc: new Date("2026-10-01T01:00:00.000Z"),
            evidence_digest: kit6.u6SyntheticDigest(`evidence|${randomUUID()}`),
            fixture_digest: kit6.u6SyntheticDigest("fixture"),
            ...overrides,
          };
          const request = {
            ...unsigned,
            request_digest: health.syntheticCapabilitySnapshotDigest(unsigned),
          };
          return (
            await callPort(
              c,
              `${HE}.record_synthetic_capability_snapshot_v1`,
              `${HE}.fb_u6_synthetic_capability_snapshot_request_v1`,
              request,
            )
          )[0]!;
        },
      );
    expect((await snapshot()).classification).toBe("SUCCESS");
    const generic = await snapshot({ target_id: randomUUID() });
    expect(generic.reason_code).toBe(
      "U6_EXACT_CAPABILITY_MANIFEST_UNAVAILABLE",
    );
    expect(
      await count(db.pool, `SELECT 1 FROM ${HE}.capability_certification`),
    ).toBe(0);
  });
});

describe("U6 N2 lifecycle fact (M401)", () => {
  it("is CURRENT_LOCAL_SYNTHETIC only for registry identity + DRAFT/OBSERVING/CERTIFIED + exact fences", async () => {
    const s = await seedScenario(db.pool);
    const c = s.connection;
    const current = await readFact(
      s.scope,
      c.providerConnectionId,
      c.connectionDigest,
      c.connectionVersion,
    );
    expect(current.connection_fact_class).toBe("CURRENT_LOCAL_SYNTHETIC");
    expect(current.adapter_identity_code).toBe("LOCAL_SYNTHETIC_READ_ADAPTER");
    const wrongDigest = await readFact(
      s.scope,
      c.providerConnectionId,
      kit6.u6SyntheticDigest("x"),
      c.connectionVersion,
    );
    expect(wrongDigest.reason_code).toBe("U6_CONNECTION_DIGEST_MISMATCH");
    const wrongVersion = await readFact(
      s.scope,
      c.providerConnectionId,
      c.connectionDigest,
      7,
    );
    expect(wrongVersion.reason_code).toBe("U6_CONNECTION_VERSION_MISMATCH");
    const other = await seedTenant(db.pool);
    const outOfScope = await readFact(
      other,
      c.providerConnectionId,
      c.connectionDigest,
      c.connectionVersion,
    );
    expect(outOfScope.connection_fact_class).toBe("UNKNOWN");
    expect(outOfScope.reason_code).toBe(
      "U6_CONNECTION_NOT_FOUND_OR_OUT_OF_SCOPE",
    );
    for (const lifecycle of ["OBSERVING", "CERTIFIED", "SUSPENDED"] as const) {
      await setConnectionLifecycleFixture(db.pool, s.scope, c, lifecycle);
      const fact = await readFact(
        s.scope,
        c.providerConnectionId,
        c.connectionDigest,
        c.connectionVersion,
      );
      expect(fact.connection_fact_class).toBe(
        lifecycle === "SUSPENDED" ? "UNKNOWN" : "CURRENT_LOCAL_SYNTHETIC",
      );
    }
  });

  it("a NULL connection is never CURRENT_LOCAL_SYNTHETIC", async () => {
    const scope = await seedTenant(db.pool);
    const row = await registerConnection(db.pool, scope, {
      connection_kind: "NULL",
      adapter_registry_id: kit6.U6_FIXTURE_ADAPTERS.NULL_READ_ADAPTER,
    });
    const fact = await readFact(
      scope,
      String(row.provider_connection_id),
      row.connection_configuration_digest as Buffer,
      1,
    );
    expect(fact.connection_fact_class).toBe("UNKNOWN");
    expect(fact.reason_code).toBe("U6_CONNECTION_NOT_LOCAL_SYNTHETIC");
  });

  it("REVOKED wins over every fence after forward-only revocation (version + 1)", async () => {
    const s = await seedScenario(db.pool);
    const revoked = await revokeConnection(db.pool, s.scope, s.connection);
    expect(revoked.connection_version).toBe("2");
    const fact = await readFact(
      s.scope,
      s.connection.providerConnectionId,
      kit6.u6SyntheticDigest("any"),
      99,
    );
    expect(fact.connection_fact_class).toBe("REVOKED");
    const again = await revokeConnection(db.pool, s.scope, {
      ...s.connection,
      connectionVersion: 2,
    });
    expect(again.reason_code).toBe("U6_CONNECTION_ALREADY_REVOKED");
    const stale = await seedScenario(db.pool);
    const fenced = await revokeConnection(db.pool, stale.scope, {
      ...stale.connection,
      connectionVersion: 5,
    });
    expect(fenced.reason_code).toBe("U6_CONNECTION_VERSION_FENCE");
  });

  it("is a pure read: no write and no audit append", async () => {
    const s = await seedScenario(db.pool);
    const audits = await count(db.pool, `SELECT 1 FROM ${EV}.audit_event`);
    await readFact(
      s.scope,
      s.connection.providerConnectionId,
      s.connection.connectionDigest,
      1,
    );
    expect(await count(db.pool, `SELECT 1 FROM ${EV}.audit_event`)).toBe(
      audits,
    );
  });
});

describe("U6 crosswalk registration and binding read (M402)", () => {
  it("binding read is ACTIVE only for the exact immutable binding, with the N2 digest folded in", async () => {
    const s = await seedScenario(db.pool);
    const active = await bindingRead(s);
    expect(active.binding_status).toBe("ACTIVE");
    expect(active.provider_entity_crosswalk_id).not.toBeNull();
    expect(Object.keys(active)).not.toContain("external_key_hash");
    const mismatch = await bindingRead(s, {
      expected_canonical_object_id: randomUUID(),
    });
    expect(mismatch.binding_status).toBe("UNKNOWN");
    expect(mismatch.reason_code).toBe("U6_CROSSWALK_CANONICAL_COLLISION");
    expect(mismatch.provider_entity_crosswalk_id).toBeNull();
    expect(mismatch.canonical_object_id).toBeNull();
    const missing = await bindingRead(s, {
      source_key_hash: kit6.syntheticExternalKeyHash(randomUUID()),
    });
    expect(missing.reason_code).toBe("U6_CROSSWALK_NOT_FOUND");
  });

  it("rebind of an external key to a different canonical object is prohibited; identical target is idempotent", async () => {
    const s = await seedScenario(db.pool);
    const same = await registerCrosswalk(
      db.pool,
      s.scope,
      s.connection,
      s.mapping,
      s.crosswalk,
    );
    expect(same.classification).toBe("DUPLICATE_SUCCESS");
    await expect(
      registerCrosswalk(db.pool, s.scope, s.connection, s.mapping, {
        ...s.crosswalk,
        canonicalObjectId: randomUUID(),
      }),
    ).rejects.toThrow(/FB_U6_CROSSWALK_REBIND_PROHIBITED/);
  });

  it("registration requires a fresh CURRENT_LOCAL_SYNTHETIC fact and an unrevoked mapping revision", async () => {
    const s = await seedScenario(db.pool);
    const stale: U6Connection = { ...s.connection, connectionVersion: 9 };
    await expect(
      registerCrosswalk(db.pool, s.scope, stale, s.mapping, {
        ...s.crosswalk,
        externalKeyHash: kit6.syntheticExternalKeyHash(randomUUID()),
      }),
    ).rejects.toThrow(/U6_PROVIDER_CONNECTION_UNAVAILABLE_OR_MISMATCH/);
    await expect(
      registerCrosswalk(
        db.pool,
        s.scope,
        s.connection,
        {
          ...s.mapping,
          adapterMappingDigest: kit6.u6SyntheticDigest("wrong-mapping"),
        },
        {
          ...s.crosswalk,
          externalKeyHash: kit6.syntheticExternalKeyHash(randomUUID()),
        },
      ),
    ).rejects.toThrow(/FB_U6_MAPPING_REVISION_UNAVAILABLE/);
  });

  it("stores the server crosswalk digest and only the external key hash", async () => {
    const s = await seedScenario(db.pool);
    const row = (
      await db.pool.query(
        `SELECT * FROM ${AD}.provider_entity_crosswalk WHERE provider_connection_id=$1`,
        [s.connection.providerConnectionId],
      )
    ).rows[0];
    expect(
      (row.external_key_hash as Buffer).equals(s.crosswalk.externalKeyHash),
    ).toBe(true);
    const recomputed = adapters.crosswalkDigest(
      String(row.provider_entity_crosswalk_id),
      {
        contract_name: "",
        contract_version: "",
        request_id: "",
        idempotency_key: "",
        tenant_id: s.scope.tenantId,
        location_id: s.scope.locationId,
        scope_kind: s.scope.scopeKind,
        principal_ref: "",
        actor_ref: null,
        correlation_id: "",
        causation_id: null,
        provider_connection_id: s.connection.providerConnectionId,
        expected_connection_digest: s.connection.connectionDigest,
        expected_connection_version: 1,
        external_entity_type: kit6.U6_SYNTHETIC_ENTITY_TYPE,
        external_key_hash: s.crosswalk.externalKeyHash,
        canonical_object_type: kit6.U6_SYNTHETIC_CANONICAL_OBJECT_TYPE,
        canonical_object_id: s.crosswalk.canonicalObjectId,
        canonical_object_digest: s.crosswalk.canonicalObjectDigest,
        adapter_mapping_revision_id: s.mapping.adapterMappingId,
        mapping_revision_digest: s.mapping.adapterMappingDigest,
        verification_basis_ref: randomUUID(),
        verification_basis_digest: Buffer.alloc(32),
      },
    );
    expect((row.crosswalk_digest as Buffer).equals(recomputed)).toBe(true);
  });

  it("D4 inert relations hold no rows and no callable writes them", async () => {
    for (const t of [
      `${AD}.adapter_read_cursor`,
      `${AD}.adapter_inbound_verification`,
      `${AD}.adapter_source_observation`,
      `${HE}.reconciliation_readback`,
    ])
      expect(await count(db.pool, `SELECT 1 FROM ${t}`)).toBe(0);
  });
});
