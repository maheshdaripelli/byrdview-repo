/**
 * Unit 8 migration-readiness source module (source-only per the accepted packaging ruling: no package metadata, no
 * package-local project, no build artifact). Imported only by explicit relative source path from the Unit 8 tests.
 */
export const moduleBoundary = Object.freeze({
  name: "migration-readiness",
  phase: "U8_SOURCE_ONLY_LOCAL_SYNTHETIC" as const,
});
export * as unit8 from "./unit8/index.js";
