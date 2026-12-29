import { createHash } from "node:crypto";
import type {
  U4LocalSimulatorAdapter,
  U4SimulatorFact,
  U4SimulatorInput,
  U4SimulatorResultClass,
} from "./adapters.js";

/**
 * Private, deterministic, in-process LOCAL_SIMULATOR. Test-only: the fixture (result class and
 * versions) is installed by the harness at construction and is never derived from ActionIntent or
 * queue input. It produces no network, physical, financial, customer, vendor or external effect.
 */
export type U4SimulatorFixture = Readonly<{
  resultClass: U4SimulatorResultClass;
  fixtureVersion: string;
}>;

export const U4_SIMULATOR_PROTOCOL_VERSION = "u4-local-simulator/1" as const;
export const U4_SIMULATOR_REDACTION_VERSION = "u4-redaction/1" as const;

const HEX64 = /^[0-9a-f]{64}$/;
const RESULT_CLASSES: readonly U4SimulatorResultClass[] = [
  "SUBMISSION_SHAPE",
  "SIMULATED_ACCEPTANCE_SHAPE",
  "REJECTED",
  "TIMEOUT",
  "PARTIAL",
  "CONTRADICTORY",
];

const uuidFromHex = (hex: string): string =>
  `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;

export function createU4LocalSimulator(
  fixture: U4SimulatorFixture,
): U4LocalSimulatorAdapter {
  if (!RESULT_CLASSES.includes(fixture.resultClass))
    throw new Error("FB_U4_SIMULATOR_FIXTURE_INVALID");
  if (!/^[a-z0-9./-]{1,64}$/.test(fixture.fixtureVersion))
    throw new Error("FB_U4_SIMULATOR_FIXTURE_INVALID");
  return Object.freeze({
    code: "LOCAL_SIMULATOR" as const,
    invoke(input: U4SimulatorInput): U4SimulatorFact {
      if (
        !HEX64.test(input.actionDigest) ||
        !HEX64.test(input.claimDigest) ||
        !HEX64.test(input.referenceDigest)
      )
        throw new Error("FB_U4_SIMULATOR_INPUT_NOT_OPAQUE_DIGEST");
      const preimage = [
        "freebyrd.u4.local-simulator/1",
        U4_SIMULATOR_PROTOCOL_VERSION,
        fixture.fixtureVersion,
        U4_SIMULATOR_REDACTION_VERSION,
        fixture.resultClass,
        input.actionDigest,
        input.claimDigest,
        input.referenceDigest,
      ].join("|");
      const simulatorDigest = createHash("sha256")
        .update(preimage, "utf8")
        .digest("hex");
      const runReference = uuidFromHex(
        createHash("sha256")
          .update(`run|${simulatorDigest}`, "utf8")
          .digest("hex"),
      );
      return Object.freeze({
        resultClass: fixture.resultClass,
        origin: "LOCAL_SIMULATOR" as const,
        claimCeiling: "SIMULATOR_TEST_ONLY" as const,
        authoritativeness: "NON_AUTHORITATIVE" as const,
        protocolVersion: U4_SIMULATOR_PROTOCOL_VERSION,
        fixtureVersion: fixture.fixtureVersion,
        redactionVersion: U4_SIMULATOR_REDACTION_VERSION,
        simulatorDigest,
        runReference,
      });
    },
  });
}
