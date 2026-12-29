/**
 * Unit 4 provider-neutral execution adapters. Only NULL_ADAPTER (the sealed default) and the
 * test-only in-process LOCAL_SIMULATOR exist. Neither imports or uses any network, socket, DNS,
 * TLS, fetch, child process, provider SDK, external queue, endpoint, credential or environment secret.
 */
export type U4SimulatorResultClass =
  | "SUBMISSION_SHAPE"
  | "SIMULATED_ACCEPTANCE_SHAPE"
  | "REJECTED"
  | "TIMEOUT"
  | "PARTIAL"
  | "CONTRADICTORY";

/** Opaque digests only: no raw scope, recipient, parameter, evidence or provider data. */
export type U4SimulatorInput = Readonly<{
  actionDigest: string;
  claimDigest: string;
  referenceDigest: string;
}>;

export type U4SimulatorFact = Readonly<{
  resultClass: U4SimulatorResultClass;
  origin: "LOCAL_SIMULATOR";
  claimCeiling: "SIMULATOR_TEST_ONLY";
  authoritativeness: "NON_AUTHORITATIVE";
  protocolVersion: string;
  fixtureVersion: string;
  redactionVersion: string;
  simulatorDigest: string;
  runReference: string;
}>;

export type U4NullAdapterOutcome = Readonly<{
  status: "PROVIDER_BINDING_UNAVAILABLE";
}>;

export interface U4NullAdapter {
  readonly code: "NULL_ADAPTER";
  invoke(input: U4SimulatorInput): U4NullAdapterOutcome;
}

export interface U4LocalSimulatorAdapter {
  readonly code: "LOCAL_SIMULATOR";
  invoke(input: U4SimulatorInput): U4SimulatorFact;
}

export type U4ExecutionAdapter = U4NullAdapter | U4LocalSimulatorAdapter;

/** Sealed default: never binds a provider and only ever reports PROVIDER_BINDING_UNAVAILABLE. */
export const U4_NULL_ADAPTER: U4NullAdapter = Object.freeze({
  code: "NULL_ADAPTER" as const,
  invoke: (): U4NullAdapterOutcome => ({
    status: "PROVIDER_BINDING_UNAVAILABLE",
  }),
});
