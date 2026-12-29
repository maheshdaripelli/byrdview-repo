import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as ledger from "../../packages/modules/action-ledger-delivery/src/index.js";
import * as reconciliation from "../../packages/modules/verification-reconciliation/src/index.js";
import * as workerMain from "../../apps/worker/src/main.js";
import * as providerMain from "../../apps/provider-action/src/main.js";
import {
  unit4PortCatalog,
  unit4Tables,
  unit4Types,
} from "../../apps/migration/src/unit4.js";

const root = resolve(process.cwd());
const read = (path: string) => readFile(resolve(root, path), "utf8");
const M201 =
  "db/migrations/unit4/202610010201_unit4_action_intent_and_action_root.sql";
const M202 = "db/migrations/unit4/202610010202_unit4_lifecycle_and_recheck.sql";
const M204 =
  "db/migrations/unit4/202610010204_unit4_receipt_result_and_reconciliation.sql";
const M205 =
  "db/migrations/unit4/202610010205_unit4_acl_ports_and_catalog_assertions.sql";

describe("Unit 4 wire contracts match the migration-owned SQL catalog", () => {
  it("keeps every TypeScript composite field order identical to the M201 CREATE TYPE definitions", async () => {
    const sql = await read(M201);
    for (const [typeName, fields] of Object.entries(
      ledger.unit4.U4_COMPOSITE_FIELD_ORDER,
    )) {
      const match = sql.match(
        new RegExp(
          `CREATE TYPE freebyrd_action_ledger_delivery\\.${typeName} AS \\(([\\s\\S]*?)\\n\\);`,
        ),
      );
      expect(match, typeName).not.toBeNull();
      const columns = match![1]
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => line.split(/\s+/)[0]);
      expect(columns, typeName).toEqual([...fields]);
    }
    expect(Object.keys(ledger.unit4.U4_COMPOSITE_FIELD_ORDER).sort()).toEqual(
      [...unit4Types].sort(),
    );
  });

  it("binds each of the seven ports to exactly its one runtime in contracts, runner and M205 grants", async () => {
    const sql = await read(M205);
    const grants = [
      ...sql.matchAll(
        /GRANT EXECUTE ON FUNCTION freebyrd_action_ledger_delivery\.([a-z0-9_]+)\(freebyrd_action_ledger_delivery\.(fb_u4_[a-z0-9_]+)\) TO ([a-z_]+);/g,
      ),
    ].map((match) => [match[1], match[3]]);
    expect(Object.fromEntries(grants)).toEqual(
      ledger.unit4.U4_PORT_RUNTIME_MATRIX,
    );
    expect(
      Object.fromEntries(
        unit4PortCatalog.map((port) => [port.name, port.runtime]),
      ),
    ).toEqual(ledger.unit4.U4_PORT_RUNTIME_MATRIX);
    expect(grants).toHaveLength(7);
    for (const port of unit4PortCatalog) {
      expect(sql, port.name).toContain(
        `CREATE FUNCTION freebyrd_action_ledger_delivery.${port.name}(`,
      );
      const definition = sql.slice(
        sql.indexOf(
          `CREATE FUNCTION freebyrd_action_ledger_delivery.${port.name}(`,
        ),
      );
      expect(definition.slice(0, 600), port.name).toContain(
        "LANGUAGE plpgsql SECURITY DEFINER\nSET search_path = pg_catalog, freebyrd_action_ledger_delivery, pg_temp",
      );
    }
  });

  it("keeps the twelve-state vocabulary, lane-open set and result-state map identical to M202/M204", async () => {
    const m202 = await read(M202);
    const inserted = [
      ...m202.matchAll(/\('([A-Z_]+)',(true|false),(true|false),'([A-Z_]+)'/g),
    ];
    expect(inserted.map((match) => match[1])).toEqual([
      ...ledger.unit4.U4_ACTION_STATES,
    ]);
    expect(
      inserted.filter((match) => match[2] === "true").map((match) => match[1]),
    ).toEqual([...ledger.unit4.U4_LANE_OPEN_STATES]);
    const m204 = await read(M204);
    for (const [resultClass, state] of Object.entries(
      ledger.unit4.U4_RESULT_STATE_MAP,
    )) {
      if (state === "UNKNOWN")
        expect(m204).toContain(
          "result_class IN ('TIMEOUT','PARTIAL','CONTRADICTORY') AND resulting_state='UNKNOWN'",
        );
      else
        expect(m204).toContain(
          `(result_class='${resultClass}' AND resulting_state='${state}')`,
        );
    }
    for (const disposition of reconciliation.unit4
      .U4_RECONCILIATION_DISPOSITIONS)
      expect(m204).toContain(`'${disposition}'`);
    for (const kind of reconciliation.unit4.U4_HANDOFF_KINDS)
      expect(m204).toContain(`'${kind}'`);
  });

  it("declares U4-owned tables disjoint from Unit 2 ownership and keeps Unit 2 exports unchanged", () => {
    expect(ledger.ownedTables).toEqual([
      "freebyrd_action_ledger_delivery.normalized_consequence",
      "freebyrd_action_ledger_delivery.action_reservation",
      "freebyrd_action_ledger_delivery.canonical_event_outbox",
    ]);
    expect(ledger.reservationStates).toEqual([
      "RESERVED",
      "CANCELLED",
      "EXPIRED",
    ]);
    expect(ledger.outboxPersistenceStates).toEqual(["PENDING"]);
    const all = [...ledger.ownedTables, ...ledger.unit4.unit4OwnedTables];
    expect(new Set(all).size).toBe(all.length);
    expect(
      ledger.unit4.unit4OwnedTables.map((name) => name.split(".")[1]).sort(),
    ).toEqual([...unit4Tables].sort());
  });

  it("exposes only non-autostarting factories and the sealed NULL adapter from app entrypoints", () => {
    expect(Object.keys(workerMain).sort()).toEqual([
      "applyU4Scope",
      "createU4DispatchWorker",
      "workerMode",
    ]);
    expect(Object.keys(providerMain).sort()).toEqual([
      "U4_NULL_ADAPTER",
      "createU4ProviderActionComposition",
      "denyProviderMutation",
    ]);
    expect(providerMain.U4_NULL_ADAPTER.code).toBe("NULL_ADAPTER");
    expect(() => providerMain.denyProviderMutation()).toThrow(
      "BASELINE_1_PROVIDER_MUTATION_UNAVAILABLE",
    );
    expect(reconciliation.unit4.U4_HANDOFF_TRUTH.closesCase).toBe(false);
  });
});
