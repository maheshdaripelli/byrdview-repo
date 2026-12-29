import { describe, expect, it } from "vitest";
import { denyProviderMutation } from "../../apps/provider-action/src/main.js";
describe("Baseline 1 security boundary", () => {
  it("fails closed for any provider mutation", () =>
    expect(denyProviderMutation).toThrow(
      "BASELINE_1_PROVIDER_MUTATION_UNAVAILABLE",
    ));
});
