import { randomUUID } from "node:crypto";
import type {
  AuthenticationFacts,
  IdentityProvider,
} from "@freebyrd/contracts";
export class SyntheticIdentityProvider implements IdentityProvider {
  constructor(private readonly facts: AuthenticationFacts) {}
  async verifySynthetic(): Promise<AuthenticationFacts> {
    return this.facts;
  }
}
export const syntheticUuid = (): string => randomUUID();
export const sha256Hex = "a".repeat(64);
/** Unit 4 synthetic fixture, deterministic clock/UUID, fault and no-network utilities. */
export * as unit4 from "./unit4/index.js";
/** Unit 5 synthetic fixtures (opaque evidence references, deterministic digests, D3 fault phase). */
export * as unit5 from "./unit5/index.js";
/** U6-foundation synthetic fixtures (static adapter identities, synthetic provider-family inputs). */
export * as unit6 from "./unit6/index.js";
