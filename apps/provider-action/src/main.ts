import { providerMutationUnavailable } from "@freebyrd/providers";
/** Provider actions are intentionally unbound and fail closed in Baseline 1. */
export const denyProviderMutation = (): never => providerMutationUnavailable();
/**
 * Unit 4: the unbound boundary is composed only with the sealed NULL_ADAPTER default. The test-only
 * in-process simulator is not exported from this entrypoint; only the test harness composes it.
 */
export {
  U4_NULL_ADAPTER,
  createU4ProviderActionComposition,
} from "./unit4/index.js";
