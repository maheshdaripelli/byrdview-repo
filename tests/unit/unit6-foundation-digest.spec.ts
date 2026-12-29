import { describe, expect, it } from "vitest";
import * as health from "../../packages/modules/provider-capability-health/src/unit6/index.js";
import * as adapters from "../../packages/modules/provider-adapters/src/unit6/index.js";
import { unit6 as kit6 } from "../../packages/testkit/src/index.js";

describe("U6-foundation canonical digests", () => {
  it("absence digest matches the PostgreSQL 17.11 known-answer vector (NULL location)", () => {
    expect(
      health
        .connectionAbsenceDigest(
          "0f000000-0000-4000-8000-0000000000aa",
          null,
          "LOCAL_SYNTHETIC_FAMILY",
        )
        .toString("hex"),
    ).toBe("d475b084e3a5bd73a3bc19764a1516a39d1a932e274ea304919f57fa2624288b");
  });

  it("configuration digest binds registry identity and kind", () => {
    const base = {
      tenant_id: "0f000000-0000-4000-8000-000000000001",
      location_id: null,
      scope_kind: "TENANT" as const,
      adapter_registry_id:
        kit6.U6_FIXTURE_ADAPTERS.LOCAL_SYNTHETIC_READ_ADAPTER,
      provider_family_code: kit6.U6_SYNTHETIC_PROVIDER_FAMILY,
      connection_kind: "LOCAL_SYNTHETIC" as const,
      configuration_input_digest: kit6.u6SyntheticDigest("cfg"),
    };
    const d = health.connectionConfigurationDigest(base);
    expect(
      health
        .connectionConfigurationDigest({
          ...base,
          adapter_registry_id: kit6.U6_FIXTURE_ADAPTERS.NULL_READ_ADAPTER,
          connection_kind: "NULL",
        })
        .equals(d),
    ).toBe(false);
  });

  it("static adapter identities and N2 vocabulary are exactly the D2/N2 literals", () => {
    expect(health.U6_STATIC_ADAPTER_IDENTITIES).toEqual(
      kit6.U6_FIXTURE_ADAPTERS,
    );
    expect(
      adapters.U6_ADAPTER_REGISTRY.map((a) => a.adapter_registry_id),
    ).toEqual(Object.values(kit6.U6_FIXTURE_ADAPTERS));
    expect([...health.U6_CURRENT_LOCAL_LIFECYCLES]).toEqual([
      "DRAFT",
      "OBSERVING",
      "CERTIFIED",
    ]);
    expect(health.U6_N2_SOURCE_FIELDS).toHaveLength(9);
    expect(health.U6_HEALTH_CONTRACTS.lifecycleFactRead).toBe(
      "freebyrd.u6-provider-connection-lifecycle-fact-read/1",
    );
  });
});
