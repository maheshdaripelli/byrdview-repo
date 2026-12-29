import { createHash } from "node:crypto";
import { createRequire, syncBuiltinESMExports } from "node:module";

/**
 * Unit 4 synthetic test kit: deterministic UUID/clock, fault-point vocabulary, harness-controlled
 * simulator fixture selection and a no-network guard. Local/synthetic only; no real identity or data.
 */
const sha256Hex = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

/** Deterministic UUID-shaped identifiers from a seed (stable across runs; never a real identity). */
export function createDeterministicUuid(seed: string): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    const hex = sha256Hex(`${seed}|${counter}`);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
}

/** Deterministic monotonic clock for harness-side timestamps (server time remains authoritative). */
export function createDeterministicClock(
  startIso = "2026-10-01T00:00:00.000Z",
  stepMs = 1000,
): () => Date {
  let current = Date.parse(startIso) - stepMs;
  return () => {
    current += stepMs;
    return new Date(current);
  };
}

/** Deterministic 64-hex synthetic reference hash for a label. */
export const syntheticReferenceHash = (label: string): string =>
  sha256Hex(`freebyrd.u4.synthetic-reference|${label}`);

/** Harness-controlled synthetic health fixture digests (must match the M205 literal for HEALTHY). */
export const U4_SYNTHETIC_HEALTH = Object.freeze({
  healthy: sha256Hex("freebyrd.u4.local-simulator.health/HEALTHY/1"),
  degraded: sha256Hex("freebyrd.u4.local-simulator.health/DEGRADED/1"),
});

/** Sealed local-simulator profile digests (must match M107/M205 literals). */
export const U4_SEALED_PROFILE_FIXTURE = Object.freeze({
  code: "U4_LOCAL_SIMULATOR_SEALED_V1" as const,
  capabilityProfileDigest: sha256Hex(
    "freebyrd.u4.local-simulator.capability-profile/1",
  ),
  recheckProfileDigest: sha256Hex(
    "freebyrd.u4.local-simulator.recheck-profile/1",
  ),
});

/** Crash/fault windows exercised by the integration harness (transaction abort at each point). */
export const U4_FAULT_POINTS = Object.freeze([
  "AFTER_RESERVATION_BEFORE_COMMIT",
  "UNIT2_RESERVATION_INJECTED_FAILURE",
  "UNIT2_OUTBOX_INJECTED_FAILURE",
  "UNIT2_AUDIT_INJECTED_FAILURE",
  "AFTER_CLAIM_BEFORE_COMMIT",
  "AFTER_ATTEMPT_BEGIN_BEFORE_COMMIT",
  "AFTER_ATTEMPT_BEFORE_RESULT",
  "AFTER_RESULT_BEFORE_COMMIT",
  "AFTER_RECONCILIATION_BEFORE_COMMIT",
] as const);
export type U4FaultPoint = (typeof U4_FAULT_POINTS)[number];

/** Unit 2's existing transaction-local fault switches reused (never a runtime input). */
export const U4_UNIT2_FAULT_SETTINGS = Object.freeze({
  UNIT2_RESERVATION_INJECTED_FAILURE: "app.unit2_inject_reservation_failure",
  UNIT2_OUTBOX_INJECTED_FAILURE: "app.unit2_inject_outbox_failure",
  UNIT2_AUDIT_INJECTED_FAILURE: "app.unit2_inject_audit_failure",
} as const);

export type U4NoNetworkGuard = Readonly<{
  attempts: readonly string[];
  restore: () => void;
}>;

/**
 * Installs a guard that makes every outbound network/process primitive throw while active and
 * records each attempt. Used around in-process simulator execution to prove no effect.
 */
export function installNoNetworkGuard(): U4NoNetworkGuard {
  const require = createRequire(import.meta.url);
  const attempts: string[] = [];
  const restorers: (() => void)[] = [];
  const block = (moduleName: string, members: readonly string[]) => {
    const target = require(moduleName) as Record<string, unknown>;
    for (const member of members) {
      const original = target[member];
      if (typeof original !== "function") continue;
      target[member] = () => {
        attempts.push(`${moduleName}.${member}`);
        throw new Error(`FB_U4_NO_NETWORK_GUARD:${moduleName}.${member}`);
      };
      restorers.push(() => {
        target[member] = original;
      });
    }
  };
  block("node:net", ["connect", "createConnection", "createServer"]);
  block("node:tls", ["connect", "createServer"]);
  block("node:dns", ["lookup", "resolve", "resolve4", "resolve6"]);
  block("node:http", ["request", "get", "createServer"]);
  block("node:https", ["request", "get", "createServer"]);
  block("node:child_process", [
    "spawn",
    "exec",
    "execFile",
    "fork",
    "spawnSync",
    "execSync",
    "execFileSync",
  ]);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    attempts.push("globalThis.fetch");
    throw new Error("FB_U4_NO_NETWORK_GUARD:fetch");
  }) as typeof fetch;
  restorers.push(() => {
    globalThis.fetch = originalFetch;
  });
  syncBuiltinESMExports();
  return Object.freeze({
    attempts,
    restore: () => {
      for (const restore of restorers.reverse()) restore();
      syncBuiltinESMExports();
    },
  });
}
