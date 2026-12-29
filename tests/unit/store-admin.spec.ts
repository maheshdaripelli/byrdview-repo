import { describe, expect, it } from "vitest";
import {
  AUDIT_CSV_NOTE,
  auditCsv,
  auditLine,
  auditRange,
  auditWhat,
  auditWho,
  cleanReason,
  nextMachineId,
} from "../../apps/api/src/owner-slice/store-admin.js";
import {
  eventsBetween,
  weakMachine,
} from "../../apps/api/src/owner-slice/mock-world.js";

describe("machine ids", () => {
  it("counts up within a kind", () => {
    expect(nextMachineId("WASHER", ["washer-1", "washer-2", "dryer-1"])).toBe(
      "washer-3",
    );
    expect(nextMachineId("DRYER", ["washer-1"])).toBe("dryer-1");
  });

  it("never reuses the id of a retired machine", () => {
    // washer-3 was retired; its id is still in the list the caller passes.
    expect(nextMachineId("WASHER", ["washer-1", "washer-3"])).toBe("washer-4");
  });

  it("ignores ids that are not numbered", () => {
    expect(nextMachineId("WASHER", ["washer-x", "washer-"])).toBe("washer-1");
  });
});

describe("a reason typed by a person", () => {
  it("keeps one clean line", () => {
    expect(cleanReason("  Sold  to\nanother store ")).toBe(
      "Sold to another store",
    );
  });

  it("refuses an empty, short, long or non-text reason", () => {
    expect(cleanReason("")).toBeNull();
    expect(cleanReason("no")).toBeNull();
    expect(cleanReason("x".repeat(201))).toBeNull();
    expect(cleanReason(42)).toBeNull();
  });
});

describe("the audit line", () => {
  it("does not show a staff member's click as the owner's", () => {
    expect(auditWho({ actor: "OWNER", detail: { by: "STAFF" } })).toBe("Staff");
    expect(auditWho({ actor: "OWNER", detail: { by: "OPERATOR" } })).toBe(
      "Owner",
    );
    expect(auditWho({ actor: "SIMULATOR", detail: {} })).toBe(
      "Simulated store",
    );
  });

  it("never reports an outcome for a claim", () => {
    expect(
      auditWhat({ action: "work_reported", detail: { outcome: "DONE" } }),
    ).toBe(
      "The assignee marked the work done. That is a claim, not a verified repair.",
    );
    expect(auditWhat({ action: "machine_restored", detail: {} })).toContain(
      "not a verified repair",
    );
    expect(auditWhat({ action: "work_assigned", detail: { to: "STAFF" } })).toBe(
      "Work was assigned to a staff member. Nobody was sent.",
    );
    expect(
      auditWhat({ action: "mock_call", detail: { source: "door", result: "OPENED" } }),
    ).toContain("The lock did not move");
  });

  it("says when the evidence is simulated and who closed", () => {
    expect(
      auditWhat({
        action: "evidence_passed",
        detail: { closed: true, simulated: true },
      }),
    ).toBe(
      "The evidence check passed and the Virtual GM closed the report under the owner's permission. The evidence is simulated.",
    );
    expect(
      auditWhat({
        action: "evidence_passed",
        detail: { closed: false, simulated: false },
      }),
    ).toBe("The evidence check passed. The report stayed open for the owner.");
  });

  it("says a held or retired machine was not touched", () => {
    expect(
      auditWhat({ action: "machine_held", detail: { reason: "Leaking hose" } }),
    ).toBe(
      "A machine was taken out of service on this desk: Leaking hose. No real machine was switched off.",
    );
    expect(
      auditWhat({ action: "machine_retired", detail: { reason: "Sold" } }),
    ).toBe("A machine was retired: Sold. Its history is kept.");
  });

  it("names desks in the words on the page", () => {
    expect(
      auditWhat({
        action: "person_desks_changed",
        detail: { email: "sam@example.test", desks: ["MANAGER", "SERVICE"] },
      }),
    ).toBe(
      "The desks for sam@example.test were changed to: Virtual GM, Customer Service.",
    );
    expect(
      auditWhat({
        action: "person_removed",
        detail: { email: "sam@example.test", workReturned: 2 },
      }),
    ).toBe(
      "sam@example.test was removed from this store. Unfinished work went back to the owner: 2.",
    );
    expect(
      auditWhat({ action: "person_added", detail: { desks: ["OWNER"] } }),
    ).toBe("A person was added with these desks: Owner. No email was sent.");
  });

  it("has a sentence for an action it does not know", () => {
    expect(auditWhat({ action: "some_new_thing", detail: {} })).toBe(
      "Recorded: some new thing.",
    );
  });

  it("does not print values it was not asked for", () => {
    const line = auditLine({
      at: new Date("2026-11-20T10:00:00Z"),
      actor: "CUSTOMER",
      action: "return_code",
      detail: { visitorId: "abc", code: "123456" },
      subject: null,
    });
    expect(JSON.stringify(line)).not.toContain("123456");
    expect(line.who).toBe("Customer");
  });
});

describe("the audit export", () => {
  const lines = [
    {
      at: "2026-11-20T10:00:00.000Z",
      who: "Owner",
      action: "machine_added",
      what: 'A machine was added: Big "Bertha". It is not connected to anything.',
      subject: null,
    },
    {
      at: "2026-11-20T09:00:00.000Z",
      who: "Customer",
      action: "event",
      what: "A report was recorded.",
      subject: "=HYPERLINK(\"http://x\")",
    },
  ];

  it("quotes every cell and doubles quotes", () => {
    const csv = auditCsv(lines);
    expect(csv.split("\r\n")[0]).toBe(
      '"When (UTC)","Who","Action","What was recorded","Report"',
    );
    expect(csv).toContain('Big ""Bertha""');
  });

  it("stops a spreadsheet from running a cell as a formula", () => {
    expect(auditCsv(lines)).toContain("\"'=HYPERLINK(");
  });

  it("ends by saying it is not proof", () => {
    const rows = auditCsv(lines).trimEnd().split("\r\n");
    expect(rows[rows.length - 1]).toBe(`"${AUDIT_CSV_NOTE}"`);
  });
});

describe("the audit date range", () => {
  it("defaults to the last 7 days up to the store's today", () => {
    expect(auditRange(null, null, "2026-11-20")).toEqual({
      from: "2026-11-14",
      to: "2026-11-20",
    });
  });

  it("accepts a single day", () => {
    expect(auditRange("2026-11-20", "2026-11-20", "2026-11-20")).toEqual({
      from: "2026-11-20",
      to: "2026-11-20",
    });
  });

  it("refuses a reversed, malformed, impossible or too long range", () => {
    expect(auditRange("2026-11-21", "2026-11-20", "2026-11-20")).toBeNull();
    expect(auditRange("11/20/2026", null, "2026-11-20")).toBeNull();
    expect(auditRange("2026-02-31", "2026-03-05", "2026-11-20")).toBeNull();
    expect(auditRange("2026-01-01", "2026-11-20", "2026-11-20")).toBeNull();
    expect(auditRange("2026-08-21", "2026-11-20", "2026-11-20")).not.toBeNull();
  });
});

describe("the scripted failing machine stays the same machine", () => {
  const machines = [
    { id: "dryer-1", name: "Dryer 1" },
    { id: "dryer-2", name: "Dryer 2" },
    { id: "washer-1", name: "Washer 1" },
    { id: "washer-2", name: "Washer 2" },
    { id: "washer-3", name: "Washer 3" },
  ];
  const seed = 4242;
  const startedAt = Date.UTC(2026, 10, 1);
  const window = {
    seed,
    startedAt,
    from: startedAt,
    to: startedAt + 14 * 24 * 60 * 60 * 1000,
  };
  const faulty = (events: ReturnType<typeof eventsBetween>) =>
    new Set(
      events
        .filter(
          (event) =>
            event.type === "SIGNAL" &&
            (event.kind === "FAULT" || event.kind === "DOWN"),
        )
        .map((event) => (event.type === "SIGNAL" ? event.machineId : "")),
    );

  it("keeps failing the pinned machine after a machine is added", () => {
    const weak = weakMachine(seed, machines);
    expect(weak).not.toBeNull();
    const grown = [...machines, { id: "washer-4", name: "Washer 4" }];
    const events = eventsBetween({
      ...window,
      machines: grown,
      weakId: weak?.id ?? null,
    });
    expect([...faulty(events)]).toEqual([weak?.id]);
  });

  it("fails no machine once the pinned machine is retired", () => {
    const weak = weakMachine(seed, machines);
    const left = machines.filter((machine) => machine.id !== weak?.id);
    const events = eventsBetween({
      ...window,
      machines: left,
      weakId: weak?.id ?? null,
    });
    expect(faulty(events).size).toBe(0);
    // The other machines still report cycles.
    expect(events.some((event) => event.type === "SIGNAL")).toBe(true);
  });

  it("chooses by seed when nothing is pinned, as before", () => {
    const weak = weakMachine(seed, machines);
    const events = eventsBetween({ ...window, machines });
    expect([...faulty(events)]).toEqual([weak?.id]);
  });
});
