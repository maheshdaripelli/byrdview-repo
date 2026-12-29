/** Baseline 1 worker boundary: intentionally no queue consumers or operational behavior. */
export const workerMode = "BASELINE_1_SYNTHETIC_ONLY" as const;
/** Unit 4: non-autostarting local/synthetic dispatch composition factory only (no daemon, listener or network). */
export { createU4DispatchWorker, applyU4Scope } from "./unit4/index.js";
export type {
  U4SqlExecutor,
  U4WorkerScope,
  U4ClaimResult,
  U4ReleaseResult,
} from "./unit4/index.js";
