import { describe, expect, it } from "vitest";
import { parseRuntimeConfig } from "@freebyrd/runtime-config";
describe("runtime configuration", () => {
  it("accepts only local synthetic configuration", () =>
    expect(
      parseRuntimeConfig({
        environment: "local",
        databaseUrl: "postgres://synthetic",
        redisUrl: "redis://synthetic",
        providerMode: "synthetic",
        identityProviderMode: "synthetic",
      }).providerMode,
    ).toBe("synthetic"));
  it("fails closed when security-critical values are missing or invalid", () => {
    expect(() => parseRuntimeConfig({ environment: "prod" })).toThrow();
    expect(() =>
      parseRuntimeConfig({
        environment: "local",
        databaseUrl: "postgres://synthetic",
        redisUrl: "redis://synthetic",
        providerMode: "live",
        identityProviderMode: "synthetic",
      }),
    ).toThrow();
  });
});
