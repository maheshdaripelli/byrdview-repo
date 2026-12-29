import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as tenantLocation from "../../packages/modules/tenant-location/src/index.js";
import * as identityScope from "../../packages/modules/identity-scope/src/index.js";
import * as audit from "../../packages/modules/evidence-audit/src/index.js";
import * as ledger from "../../packages/modules/action-ledger-delivery/src/index.js";
const root = resolve(process.cwd());
describe("Unit 2 module ownership contracts", () => {
  it("declares disjoint table owners and the bounded reservation/outbox states", () => {
    const all = [
      ...tenantLocation.ownedTables,
      ...identityScope.ownedTables,
      ...audit.ownedTables,
      ...ledger.ownedTables,
    ];
    expect(new Set(all).size).toBe(all.length);
    expect(ledger.outboxPersistenceStates).toEqual(["PENDING"]);
    expect(ledger.reservationStates).toEqual([
      "RESERVED",
      "CANCELLED",
      "EXPIRED",
    ]);
    expect(audit.integrityHashVersion).toBe(1);
  });
  it("keeps module exports declarative and without direct database-write imports", async () => {
    const modules = [
      "tenant-location",
      "identity-scope",
      "evidence-audit",
      "action-ledger-delivery",
    ];
    const text = (
      await Promise.all(
        modules.map((name) =>
          readFile(
            resolve(root, "packages/modules", name, "src/index.ts"),
            "utf8",
          ),
        ),
      )
    ).join(String.fromCharCode(10));
    expect(text).not.toMatch(/\b(?:pg|kysely|node-pg-migrate)\b/i);
    expect(text).not.toMatch(/\b(?:query|insert|update|delete|execute)\s*\(/i);
  });
});
