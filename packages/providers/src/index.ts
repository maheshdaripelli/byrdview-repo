/** Provider-neutral ports only. Provider SDKs/credentials are forbidden in Baseline 1. */
export interface ProviderReadPort {
  readonly kind: "read";
}
export interface ProviderMutationPort {
  readonly kind: "mutation";
}
export const providerMutationUnavailable = (): never => {
  throw new Error("BASELINE_1_PROVIDER_MUTATION_UNAVAILABLE");
};
