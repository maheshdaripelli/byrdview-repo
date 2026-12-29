import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { evidenceGateLine } from "../../apps/api/src/owner-slice/kernel-gate.js";
import {
  buildCameraUnitRequest,
  cameraBindingLine,
  cameraPortLine,
  CAMERA_UNIT_DIGESTS,
  refuseCameraPort,
  type CameraConnection,
} from "../../apps/api/src/owner-slice/unit-port.js";
import { U6_M403_LOCAL_SYNTHETIC_ADAPTER_ID } from "../../packages/modules/provider-adapters/src/unit6/m403-contracts.js";
import {
  nestedRawIngressEnvelopeDigest,
  readResultRequestDigest,
  U6_M403_SEALED_DIGESTS,
} from "../../packages/modules/provider-adapters/src/unit6/m403-digest.js";
import {
  ingressAllowed,
  mapCameraWebhook,
  mapRhombusDelivery,
  signRhombusBody,
} from "../../apps/api/src/owner-slice/ingress.js";
import { rhombusFixture } from "../../apps/api/src/owner-slice/provider-fixture.js";
import {
  agentReply,
  turnFromChoice,
} from "../../apps/api/src/owner-slice/agent.js";
import {
  createNetwork,
  createStore,
  parseStoreDraft,
} from "../../apps/api/src/owner-slice/store.js";

describe("camera and event hooks", () => {
  it("turns a person, a safety alert, and an offline camera into console alerts", () => {
    expect(
      mapCameraWebhook({
        activityTrigger: "MOTION_HUMAN",
        summary: "Human Motion at Round Rock",
        deviceUuid: "cam-floor",
      }),
    ).toEqual({
      source: "CAMERA",
      kind: "PERSON_PRESENT",
      subject: "cam-floor",
    });
    expect(
      mapCameraWebhook({
        summary: "Camera Offline: Floor camera at Round Rock is offline",
        deviceUuid: "cam-floor",
        diagnosticTrigger: "CAMERA_STATUS",
      }),
    ).toEqual({
      source: "CAMERA",
      kind: "CAMERA_OFFLINE",
      subject: "cam-floor",
    });
    expect(
      mapCameraWebhook({
        summary: "Tamper detected at Round Rock",
        deviceUuid: "cam-floor",
      }),
    ).toEqual({ source: "CAMERA", kind: "BAD_ACTOR", subject: "cam-floor" });
    expect(
      mapCameraWebhook({
        summary: "Motion detected at Round Rock",
        deviceUuid: "cam-floor",
      }),
    ).toBe("IGNORE");
    expect(
      mapCameraWebhook({
        summary: "Floor camera at Round Rock is now online",
        deviceUuid: "cam-floor",
      }),
    ).toBe("IGNORE");
  });

  it("accepts the shared ingress secret and rejects a wrong one", () => {
    const secret = "ingress-secret-value";
    expect(
      ingressAllowed({
        sharedHeader: secret,
        sharedSecret: secret,
        signatureHeader: undefined,
        signatureSecret: undefined,
        rawBody: "{}",
      }),
    ).toBe(true);
    expect(
      ingressAllowed({
        sharedHeader: "nope",
        sharedSecret: secret,
        signatureHeader: undefined,
        signatureSecret: undefined,
        rawBody: "{}",
      }),
    ).toBe(false);
  });

  it("reads a rule webhook and checks the vendor signature", () => {
    expect(
      mapRhombusDelivery({
        uuid: "event-1",
        deviceEvents: [
          { deviceUuid: "cam-floor", activities: ["MOTION_HUMAN"] },
          { deviceUuid: "cam-lot", activities: ["MOTION_CAR"] },
        ],
      }),
    ).toEqual([
      { source: "CAMERA", kind: "PERSON_PRESENT", subject: "cam-floor" },
      "IGNORE",
    ]);
    const body = '{"version":"2","summary":"Test webhook"}';
    const secret = "AAAAAAAAAAAAAAAAAAAAAA";
    const signature =
      "5d3808f7c72ed8b6e52c12cf3ae13e72667d316178c6110081d58282828b2482";
    expect(
      ingressAllowed({
        sharedHeader: undefined,
        sharedSecret: undefined,
        signatureHeader: signature,
        signatureSecret: secret,
        rawBody: body,
      }),
    ).toBe(true);
    expect(
      ingressAllowed({
        sharedHeader: undefined,
        sharedSecret: undefined,
        signatureHeader: signature,
        signatureSecret: secret,
        timestamp: "1700000000",
        timestampSignature:
          "563cfefe8be9c694db8df78bbcfcfab89c98a5536a67cee9e85d8053b6a29863",
        rawBody: body,
        nowMs: 1_700_000_000_000,
      }),
    ).toBe(true);
    expect(
      ingressAllowed({
        sharedHeader: undefined,
        sharedSecret: undefined,
        signatureHeader: signature,
        signatureSecret: secret,
        timestamp: "1700000000",
        timestampSignature:
          "563cfefe8be9c694db8df78bbcfcfab89c98a5536a67cee9e85d8053b6a29863",
        rawBody: body,
        nowMs: 1_700_000_000_000 + 301_000,
      }),
    ).toBe(false);
  });

  it("signs a Rhombus-shaped fixture the ingress will accept", () => {
    const person = rhombusFixture("person");
    const later = rhombusFixture("person-later");
    expect(person).not.toBe(later);
    expect(mapRhombusDelivery(JSON.parse(person))).toEqual([
      { source: "CAMERA", kind: "PERSON_PRESENT", subject: "floor-camera" },
    ]);
    expect(mapRhombusDelivery(JSON.parse(later))).toEqual([
      { source: "CAMERA", kind: "PERSON_PRESENT", subject: "floor-camera" },
    ]);
    expect(mapRhombusDelivery(JSON.parse(rhombusFixture("vehicle")))).toEqual([
      "IGNORE",
    ]);
    expect(mapRhombusDelivery(JSON.parse(rhombusFixture("online")))).toEqual([
      "IGNORE",
    ]);
    expect(mapRhombusDelivery(JSON.parse(rhombusFixture("safety")))).toEqual([
      { source: "CAMERA", kind: "BAD_ACTOR", subject: "floor-camera" },
    ]);
    const secret = "AAAAAAAAAAAAAAAAAAAAAA";
    const nowMs = 1_700_000_000_000;
    const signed = signRhombusBody(secret, person, nowMs);
    expect(
      ingressAllowed({
        sharedHeader: undefined,
        sharedSecret: undefined,
        signatureHeader: signed.signature,
        signatureSecret: secret,
        timestamp: signed.timestamp,
        timestampSignature: signed.timestampSignature,
        rawBody: person,
        nowMs,
      }),
    ).toBe(true);
    expect(
      ingressAllowed({
        sharedHeader: undefined,
        sharedSecret: undefined,
        signatureHeader: signed.signature,
        signatureSecret: secret,
        timestamp: signed.timestamp,
        timestampSignature: signed.timestampSignature,
        rawBody: later,
        nowMs,
      }),
    ).toBe(false);
    const sha1 = createHmac("sha1", secret).update(person).digest("hex");
    expect(
      ingressAllowed({
        sharedHeader: undefined,
        sharedSecret: undefined,
        signatureHeader: undefined,
        signatureSecret: secret,
        sha1Header: sha1,
        rawBody: person,
        nowMs,
      }),
    ).toBe(true);
    expect(
      ingressAllowed({
        sharedHeader: undefined,
        sharedSecret: undefined,
        signatureHeader: undefined,
        signatureSecret: secret,
        sha1Header: sha1,
        rawBody: later,
        nowMs,
      }),
    ).toBe(false);
  });

  it("accepts a store record with hours and rejects a short code", () => {
    expect(
      parseStoreDraft({
        name: "South Congress",
        slug: "south-congress",
        city: "Austin",
        code: "store-code-1",
        openMinute: 360,
        closeMinute: 1320,
      }),
    ).toMatchObject({ slug: "south-congress", timezone: "America/Chicago" });
    expect(() =>
      parseStoreDraft({
        name: "South Congress",
        slug: "South Congress",
        city: "Austin",
        code: "short",
        openMinute: 360,
        closeMinute: 1320,
      }),
    ).toThrow("BAD_SETTINGS");
  });
});

describe("kernel evidence gate", () => {
  it("says when Unit 5 is missing from this database", () => {
    expect(evidenceGateLine(false)).toMatch(/is not on this database/);
    expect(evidenceGateLine(true)).toMatch(/is on this database/);
  });

  it("closes a camera webhook until Unit 6 accepts the delivery", () => {
    const absent = refuseCameraPort(false);
    const unbound = refuseCameraPort(true);
    expect(absent).toMatchObject({
      accepted: false,
      error: "UNIT_PORT_ABSENT",
    });
    expect(unbound).toMatchObject({
      accepted: false,
      error: "UNIT6_CONNECTION_UNBOUND",
    });
    expect(cameraPortLine(absent)).toMatch(/submit_adapter_read_result_v1/);
    expect(cameraPortLine(unbound)).toMatch(/no Unit 6 provider connection/);
    expect(cameraBindingLine(0)).toMatch(
      /No store has a Provider adapters connection/,
    );
    expect(cameraBindingLine(2)).toMatch(/2 store bindings/);
    expect(
      CAMERA_UNIT_DIGESTS.adapterFixture.equals(
        U6_M403_SEALED_DIGESTS.adapterFixture,
      ),
    ).toBe(true);
    expect(
      CAMERA_UNIT_DIGESTS.implementation.equals(
        U6_M403_SEALED_DIGESTS.localSyntheticImplementation,
      ),
    ).toBe(true);
    const connection: CameraConnection = {
      tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      principalId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      providerConnectionId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      connectionDigest: Buffer.alloc(32, 1),
      connectionVersion: 1,
      mappingRevisionId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      mappingDigest: Buffer.alloc(32, 2),
      cursorId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      cursorPartition: "CAMERA",
      cursorVersion: 1,
      nextSequence: 0,
      leaseGeneration: 1,
      leaseTokenHash: Buffer.alloc(32, 3),
    };
    const verification = {
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      digest: Buffer.alloc(32, 4),
    };
    const request = buildCameraUnitRequest(
      "11111111-1111-4111-8111-111111111111",
      '{"scenario":"person"}',
      connection,
      verification,
    );
    const again = buildCameraUnitRequest(
      "11111111-1111-4111-8111-111111111111",
      '{"scenario":"person"}',
      connection,
      verification,
    );
    expect(request.adapter_registry_id).toBe(
      U6_M403_LOCAL_SYNTHETIC_ADAPTER_ID,
    );
    expect(request.raw_ingress_envelope.source_kind).toBe("LOCAL_SYNTHETIC");
    expect(request.request_digest.equals(again.request_digest)).toBe(true);
    const { request_digest: envelopeDigest, ...envelope } =
      request.raw_ingress_envelope;
    expect(
      envelopeDigest.equals(nestedRawIngressEnvelopeDigest(envelope)),
    ).toBe(true);
    const { request_digest: outerDigest, ...outer } = request;
    expect(outerDigest.equals(readResultRequestDigest(outer))).toBe(true);
  });
});

describe("one-store owner slice", () => {
  it("opens one situation and marks that machine unavailable", () => {
    const store = createStore(() => new Date("2026-10-27T18:00:00.000Z"));
    const first = store.reportFault("washer-2");
    const again = store.reportFault("washer-2");
    expect(first.created).toBe(true);
    expect(again).toEqual({ situation: first.situation, created: false });
    expect(first.situation).toMatchObject({
      machineId: "washer-2",
      machineName: "Washer 2",
      fault: "WILL_NOT_START",
      status: "OPEN",
      action: "MARK_UNAVAILABLE",
    });
    const washer = store
      .snapshot()
      .machines.find((machine) => machine.id === "washer-2");
    expect(washer?.status).toBe("UNAVAILABLE");
    expect(
      store
        .snapshot()
        .situations.filter((situation) => situation.status === "OPEN"),
    ).toHaveLength(1);
  });

  it("puts the machine back when the owner closes the situation", () => {
    const store = createStore(() => new Date("2026-10-27T18:00:00.000Z"));
    const { situation } = store.reportFault("dryer-1");
    const closed = store.closeSituation(situation.id);
    expect(closed.status).toBe("CLOSED");
    expect(store.closeSituation(situation.id)).toBe(closed);
    expect(
      store.snapshot().machines.find((machine) => machine.id === "dryer-1")
        ?.status,
    ).toBe("AVAILABLE");
  });

  it("rejects an unknown machine and an unknown situation", () => {
    const store = createStore();
    expect(() => store.reportFault("washer-9")).toThrow("UNKNOWN_MACHINE");
    expect(() => store.closeSituation("missing")).toThrow("UNKNOWN_SITUATION");
  });

  it("sets a reader flicker aside and keeps a repeat from opening a situation", () => {
    const store = createStore();
    const first = store.acceptEvent({
      source: "MACHINE",
      kind: "READER_FLICKER",
      subject: "washer-1",
    });
    const again = store.acceptEvent({
      source: "MACHINE",
      kind: "READER_FLICKER",
      subject: "washer-1",
    });
    expect(first).toMatchObject({
      created: true,
      route: "SET_ASIDE",
      situation: null,
    });
    expect(again).toMatchObject({ created: false, notice: first.notice });
    expect(store.snapshot().situations).toHaveLength(0);
    expect(store.snapshot().setAside).toHaveLength(1);
  });

  it("waits on an unmatched bag, then asks the owner if it is still unmatched", () => {
    const store = createStore();
    const bag = {
      source: "POS" as const,
      kind: "UNMATCHED_BAG" as const,
      subject: "B12",
    };
    expect(store.acceptEvent(bag).route).toBe("SET_ASIDE");
    const escalated = store.acceptEvent(bag);
    expect(escalated).toMatchObject({
      created: true,
      route: "OWNER",
      situation: { title: "Bag B12 still has no order" },
    });
    expect(store.snapshot().setAside).toHaveLength(0);
    expect(store.acceptEvent(bag).created).toBe(false);
  });

  it("sets a person aside while the store is open and calls the owner after close", () => {
    const store = createStore();
    const person = {
      source: "CAMERA" as const,
      kind: "PERSON_PRESENT" as const,
      subject: "floor-camera",
    };
    expect(store.acceptEvent(person).route).toBe("SET_ASIDE");
    store.updateSettings({ storeOpen: false });
    expect(store.releaseDue()).toBe(1);
    expect(store.snapshot().setAside).toHaveLength(0);
    expect(store.snapshot().situations[0]).toMatchObject({ route: "OWNER" });
    expect(store.acceptEvent(person).created).toBe(false);
  });

  it("releases a bag and a card when the clock passes, and leaves a flicker set aside", () => {
    let now = new Date("2026-10-27T18:00:00.000Z");
    const store = createStore(() => now);
    const bag = {
      source: "POS" as const,
      kind: "UNMATCHED_BAG" as const,
      subject: "B7",
    };
    expect(store.acceptEvent(bag).route).toBe("SET_ASIDE");
    now = new Date(now.getTime() + 10 * 60 * 1000);
    expect(store.releaseDue()).toBe(1);
    expect(store.snapshot().situations[0]).toMatchObject({
      route: "OWNER",
      title: "Bag B7 still has no order",
    });

    const card = {
      source: "MACHINE" as const,
      kind: "CARD_NO_START" as const,
      subject: "washer-1",
    };
    now = new Date("2026-10-27T18:00:00.000Z");
    expect(store.acceptEvent(card).route).toBe("SET_ASIDE");
    now = new Date(now.getTime() + 2 * 60 * 1000);
    expect(store.releaseDue()).toBe(1);
    expect(
      store.snapshot().machines.find((machine) => machine.id === "washer-1")
        ?.status,
    ).toBe("UNAVAILABLE");

    const flicker = {
      source: "MACHINE" as const,
      kind: "READER_FLICKER" as const,
      subject: "washer-3",
    };
    now = new Date("2026-10-27T18:00:00.000Z");
    expect(store.acceptEvent(flicker).route).toBe("SET_ASIDE");
    now = new Date(now.getTime() + 2 * 60 * 1000);
    expect(store.releaseDue()).toBe(0);
    expect(
      store
        .snapshot()
        .setAside.some((notice) => notice.kind === "READER_FLICKER"),
    ).toBe(true);
  });

  it("closes the doors from store hours and then calls the owner about a person", () => {
    let now = new Date("2026-10-28T17:00:00.000Z");
    const store = createStore(() => now);
    store.updateSettings({
      hoursEnabled: true,
      openMinute: 6 * 60,
      closeMinute: 22 * 60,
      timezone: "America/Chicago",
    });
    expect(store.snapshot().settings.storeOpen).toBe(true);
    const person = {
      source: "CAMERA" as const,
      kind: "PERSON_PRESENT" as const,
      subject: "floor-camera",
    };
    expect(store.acceptEvent(person).route).toBe("SET_ASIDE");
    now = new Date("2026-10-29T04:00:00.000Z");
    expect(store.releaseDue()).toBe(1);
    expect(store.snapshot().settings.storeOpen).toBe(false);
    expect(store.snapshot().situations[0]?.route).toBe("OWNER");
  });

  it("waits on a card that does not start a cycle, then marks the machine unavailable", () => {
    const store = createStore();
    const card = {
      source: "MACHINE" as const,
      kind: "CARD_NO_START" as const,
      subject: "washer-2",
    };
    const first = store.acceptEvent(card);
    expect(first).toMatchObject({ created: true, route: "SET_ASIDE" });
    expect(first.notice?.steps[0]).toMatch(/card was accepted/i);
    expect(
      store.snapshot().machines.find((machine) => machine.id === "washer-2")
        ?.status,
    ).toBe("AVAILABLE");
    const second = store.acceptEvent(card);
    expect(second.situation).toMatchObject({
      route: "SELF",
      action: "MARK_UNAVAILABLE",
    });
    expect(second.situation?.steps).toHaveLength(3);
    expect(
      store.snapshot().machines.find((machine) => machine.id === "washer-2")
        ?.status,
    ).toBe("UNAVAILABLE");
  });

  it("calls the owner when a bad actor enters and does not text a customer", () => {
    const store = createStore();
    const result = store.acceptEvent({
      source: "CAMERA",
      kind: "BAD_ACTOR",
      subject: "floor-camera",
    });
    expect(result.situation).toMatchObject({
      route: "OWNER",
      title: "Someone who does not belong is inside",
    });
    expect(result.situation?.steps.join(" ")).toMatch(/Do not text a customer/);
    expect(
      store.acceptEvent({
        source: "CAMERA",
        kind: "BAD_ACTOR",
        subject: "floor-camera",
      }).created,
    ).toBe(false);
  });

  it("sends an offline camera to the owner and leaves a disallowed machine for the owner", () => {
    const store = createStore();
    expect(
      store.acceptEvent({
        source: "CAMERA",
        kind: "CAMERA_OFFLINE",
        subject: "floor-camera",
      }).route,
    ).toBe("OWNER");
    store.updateSettings({ markUnavailableAllowed: false });
    const waiting = store.acceptEvent({
      source: "MACHINE",
      kind: "WILL_NOT_START",
      subject: "washer-3",
    });
    expect(waiting.situation?.route).toBe("OWNER");
    expect(waiting.situation?.action).toBe("NONE");
    expect(
      store.snapshot().machines.find((machine) => machine.id === "washer-3")
        ?.status,
    ).toBe("AVAILABLE");
  });

  it("sets an unselected problem aside and keeps the machine available", () => {
    const store = createStore();
    store.setProblem("WILL_NOT_START", { enabled: false, path: "SET_ASIDE" });
    const result = store.acceptEvent({
      source: "MACHINE",
      kind: "WILL_NOT_START",
      subject: "washer-1",
    });
    expect(result.route).toBe("SET_ASIDE");
    expect(
      store.snapshot().machines.find((machine) => machine.id === "washer-1")
        ?.status,
    ).toBe("AVAILABLE");
  });

  it("shares a problem added by one store and leaves it off for the other", () => {
    const network = createNetwork();
    const added = network.location("round-rock").addProblem({
      title: "Soap on the floor",
      summary: "A customer reports soap on the floor.",
      source: "CUSTOM",
      customerFacing: true,
      markUnavailable: false,
    });
    expect(added.created).toBe(true);
    expect(
      network
        .location("cedar-park")
        .problems()
        .find((problem) => problem.code === added.code),
    ).toMatchObject({ enabled: false, addedBy: "Round Rock" });
    expect(
      network
        .location("round-rock")
        .problems()
        .find((problem) => problem.code === added.code),
    ).toMatchObject({ enabled: true, path: "MANAGER" });
    const again = network.location("cedar-park").addProblem({
      title: "soap on the floor",
      summary: "Same spill, typed again.",
      source: "CUSTOM",
      customerFacing: false,
      markUnavailable: false,
    });
    expect(again).toEqual({ created: false, code: added.code });
    expect(
      network
        .location("cedar-park")
        .problems()
        .find((problem) => problem.code === added.code)?.enabled,
    ).toBe(true);
  });

  it("gives a charge to Customer Service and does not record a refund", () => {
    const card = {
      source: "MACHINE" as const,
      kind: "CARD_NO_START",
      subject: "washer-2",
    };
    const allowed = createStore();
    allowed.updateSettings({ creditLimitCents: 1000 });
    allowed.setProblem("CARD_NO_START", { enabled: true, path: "MANAGER" });
    expect(allowed.acceptEvent(card).route).toBe("SET_ASIDE");
    const opened = allowed.acceptEvent(card);
    expect(opened.situation).toMatchObject({ route: "MANAGER" });
    expect(opened.situation?.customerPath).toMatch(/^\/talk\//);
    const done = allowed.reply(opened.situation!.id, "Yes, I was charged");
    expect(done.state).toBe("ESCALATED");
    expect(done.messages.at(-1)?.body).toMatch(/Customer Service/);
    expect(done.messages.at(-1)?.body).not.toMatch(/recorded a/);
    expect(allowed.snapshot().situations[0]?.status).toBe("OPEN");
    expect(
      allowed.snapshot().machines.find((machine) => machine.id === "washer-2")
        ?.status,
    ).toBe("UNAVAILABLE");

    const blocked = createStore();
    blocked.setProblem("CARD_NO_START", { enabled: true, path: "MANAGER" });
    blocked.acceptEvent(card);
    const waiting = blocked.acceptEvent(card);
    expect(blocked.reply(waiting.situation!.id, "I was charged").state).toBe(
      "ESCALATED",
    );
    expect(
      blocked.snapshot().situations.find((item) => item.status === "OPEN")
        ?.route,
    ).toBe("OWNER");
  });

  it("holds an unmatched bag under the name the customer gives", () => {
    const store = createStore();
    store.setProblem("UNMATCHED_BAG", { enabled: true, path: "MANAGER" });
    const bag = {
      source: "POS" as const,
      kind: "UNMATCHED_BAG",
      subject: "B12",
    };
    expect(store.acceptEvent(bag).route).toBe("SET_ASIDE");
    const opened = store.acceptEvent(bag);
    const talk = store.reply(opened.situation!.id, "Alex Rivera");
    expect(talk.state).toBe("RESOLVED");
    expect(talk.messages.at(-1)?.body).toMatch(/Alex Rivera/);
    expect(store.snapshot().situations[0]?.status).toBe("OPEN");
  });

  it("refuses to take a safety problem off the owner", () => {
    const store = createStore();
    expect(() =>
      store.setProblem("BAD_ACTOR", { enabled: false, path: "SET_ASIDE" }),
    ).toThrow("BAD_SETTINGS");
    expect(
      store.acceptEvent({
        source: "CAMERA",
        kind: "BAD_ACTOR",
        subject: "floor-camera",
      }).route,
    ).toBe("OWNER");
  });

  it("does not let the virtual manager record a refund", async () => {
    const facts = {
      code: "CARD_NO_START",
      title: "Card used, machine did not start",
      text: "Yes, I was charged",
      state: "AWAITING" as const,
      creditLimitCents: 1000,
      cycleCents: 400,
      action: "MARK_UNAVAILABLE" as const,
      label: "Washer 1",
      history: [],
    };
    expect(
      await agentReply(facts, async () =>
        JSON.stringify({
          action: "record_credit",
          say: "I refunded $40.00 onto your card.",
          name: "",
        }),
      ),
    ).toBeNull();
    const handed = await agentReply(facts, async () =>
      JSON.stringify({
        action: "escalate",
        say: "Customer Service owns a charge. I did not record a refund, and this is not a verified outcome.",
        name: "",
      }),
    );
    expect(handed?.state).toBe("ESCALATED");
    expect(handed?.lines[0]).toMatch(/Customer Service/);
    expect(handed?.lines[0]).not.toMatch(/\$40/);
    expect(await agentReply(facts, async () => "not json")).toBeNull();
  });

  it("hands the conversation to the owner after one unclear reply", () => {
    const turn = turnFromChoice(
      {
        code: "CARD_NO_START",
        title: "Card used, machine did not start",
        text: "huh",
        state: "CLARIFY",
        creditLimitCents: 1000,
        cycleCents: 400,
        action: "MARK_UNAVAILABLE",
        label: "Washer 1",
        history: [],
      },
      "clarify",
      "Can you say more?",
      null,
    );
    expect(turn?.state).toBe("ESCALATED");
  });

  it("holds a bag under the name the agent heard", async () => {
    const turn = await agentReply(
      {
        code: "UNMATCHED_BAG",
        title: "Unmatched bag",
        text: "The name is Alex Rivera",
        state: "AWAITING",
        creditLimitCents: null,
        cycleCents: 0,
        action: "NONE",
        label: "Bag B12",
        history: [],
      },
      async () =>
        JSON.stringify({
          action: "hold_bag",
          say: "Holding it.",
          name: "Alex Rivera",
        }),
    );
    expect(turn?.state).toBe("RESOLVED");
    expect(turn?.resolutionNote).toBe(
      "Hold the bag under the name Alex Rivera.",
    );
    expect(turn?.lines[0]).toMatch(/Alex Rivera/);
  });
});

describe("people and their access scope", () => {
  it("keeps the password verifier comparable and rejects a short password", async () => {
    const { hashPassword, verifyPassword, acceptedPassword, normalizeEmail } =
      await import("../../apps/api/src/owner-slice/accounts.js");
    const stored = hashPassword("correct-horse-battery");
    expect(verifyPassword("correct-horse-battery", stored)).toBe(true);
    expect(verifyPassword("wrong-horse-battery", stored)).toBe(false);
    expect(acceptedPassword("short")).toBe(false);
    expect(normalizeEmail("  Operator@Store.Example ")).toBe(
      "operator@store.example",
    );
    const { normalizeAddress, slugFromName } =
      await import("../../apps/api/src/owner-slice/accounts.js");
    expect(normalizeAddress("  900 E PALM VALLEY BLVD STE 1006  ")).toBe(
      "900 E PALM VALLEY BLVD STE 1006",
    );
    expect(slugFromName("Suresh Kumar Alluru")).toBe("suresh-kumar-alluru");
  });

  it("keeps a customer report and a refund request from claiming an outcome", async () => {
    const {
      EVENT_CEILING_CENTS,
      followBody,
      lookupLine,
      parseVisit,
      refundCustomerLine,
      refundDeskLine,
      visitKey,
      visitOpening,
    } = await import("../../apps/api/src/owner-slice/visit.js");
    const { parseSettings } =
      await import("../../apps/api/src/owner-slice/store.js");
    expect(
      parseVisit({
        machineId: "washer-2",
        kind: "CARD_NO_START",
        text: "  It took my card.  ",
      }),
    ).toEqual({
      machineId: "washer-2",
      kind: "CARD_NO_START",
      text: "It took my card.",
      lookup: { when: null, paid: null, amount: null, last4: null },
    });
    const facts = parseVisit({
      machineId: "washer-2",
      kind: "CARD_NO_START",
      text: "It took my card.",
      lookup: { when: " Just now ", paid: "Card", amount: "About $5", last4: "0148" },
    });
    expect(facts?.lookup).toEqual({
      when: "Just now",
      paid: "Card",
      amount: "About $5",
      last4: "0148",
    });
    expect(lookupLine(facts!.lookup, "desk")).toMatch(
      /How they paid: Card.*not a verified charge/,
    );
    expect(lookupLine(facts!.lookup, "customer")).toMatch(
      /This is what you said/,
    );
    expect(
      parseVisit({
        machineId: "washer-2",
        kind: "CARD_NO_START",
        text: "It took my card.",
        lookup: { last4: "12" },
      }),
    ).toBe(null);
    expect(
      parseVisit({ machineId: "washer-2", kind: "BAD_ACTOR", text: "x" }),
    ).toBe(null);
    const asked = refundCustomerLine(400);
    expect(asked).toBe(
      "You asked about a refund of $4.00. No money has been sent. Nothing is verified.",
    );
    const desk = refundDeskLine(400, "Card charged, machine did not start");
    expect(desk).toMatch(/Reason: Card charged, machine did not start/);
    expect(followBody("CUSTOMER_SERVICE", "REFUND_REQUESTED", desk)).toBe(desk);
    expect(followBody("CUSTOMER_SERVICE", "REFUND_REQUESTED", "")).toBe(null);
    expect(visitKey("visitor-1", "washer-1", "CARD_NO_START")).toBe(
      "visit:visitor-1:washer-1:CARD_NO_START",
    );
    expect(visitKey("visitor-1", null, "WET_FLOOR")).toBe(
      "visit:visitor-1:store:WET_FLOOR",
    );
    expect(EVENT_CEILING_CENTS).toBe(1000);
    expect(visitOpening("CARD_NO_START", "Washer 1", 1000)).toMatch(
      /You told us your card was charged and Washer 1 did not start/,
    );
    expect(visitOpening("WILL_NOT_START", "Washer 1", 1000)).toMatch(
      /Nothing here has been checked/,
    );
    expect(visitOpening("CARD_NO_START", "Washer 1", 1000)).toMatch(/\$10\.00/);
    expect(() => parseSettings({ creditLimitCents: 1001 })).toThrow(
      "BAD_SETTINGS",
    );
    expect(parseSettings({ creditLimitCents: 1000 }).creditLimitCents).toBe(
      1000,
    );
    expect(followBody("VIRTUAL_GM", "REFUND_REQUESTED", "I refunded it")).toBe(
      null,
    );
    expect(followBody("OWNER", "ACKNOWLEDGED", "Fixed")).toMatch(
      /not verified/,
    );
    expect(followBody("VIRTUAL_GM", "NOTE", "  Checked the floor.  ")).toBe(
      "Checked the floor.",
    );
    expect(
      parseVisit({ machineId: "", kind: "WET_FLOOR", text: "By the washers." }),
    ).toEqual({
      machineId: null,
      kind: "WET_FLOOR",
      text: "By the washers.",
      lookup: { when: null, paid: null, amount: null, last4: null },
    });
    expect(
      parseVisit({ machineId: "", kind: "WILL_NOT_START", text: "Stopped." }),
    ).toBe(null);
    expect(
      parseVisit({
        machineId: "",
        kind: "ACCESS_HELP",
        text: "The door stayed shut.",
      }),
    ).toMatchObject({ kind: "ACCESS_HELP", machineId: null });
    const { parseSeamUpdate, seamMeaning } =
      await import("../../apps/api/src/owner-slice/seam.js");
    expect(parseSeamUpdate({ seam: "DOOR", state: "SIMULATED_ALLOW" })).toEqual(
      {
        seam: "DOOR",
        state: "SIMULATED_ALLOW",
      },
    );
    expect(
      parseSeamUpdate({ seam: "ACTIVATION", state: "SIMULATED_ALLOW" }),
    ).toBe(null);
    expect(seamMeaning("WDF_RELEASE", "SIMULATED_ALLOW")).toMatch(
      /No order was released/,
    );
    expect(seamMeaning("DOOR", "SIMULATED_ALLOW")).toMatch(/lock did not move/);
    const { parseServiceLine } =
      await import("../../apps/api/src/owner-slice/visit.js");
    expect(
      parseServiceLine({
        situationId: "aaaaaaaa-0000-4000-8000-000000000001",
        text: "  We have this.  ",
      })?.text,
    ).toBe("We have this.");
    expect(parseServiceLine({ situationId: "nope", text: "Hi" })).toBe(null);
    const { customerTurn } =
      await import("../../apps/api/src/owner-slice/dialogue.js");
    const wet = customerTurn({
      code: "WET_FLOOR",
      text: "It is by the washers",
      state: "AWAITING",
      creditLimitCents: null,
      cycleCents: 0,
      action: "NONE",
      label: "The store",
    });
    expect(wet.state).toBe("AWAITING");
    expect(wet.lines[0]).toMatch(/stay clear/i);
    expect(wet.lines[0]).toMatch(/does not promise cleanup/);
    expect(wet.lines[0]).not.toMatch(/dispatched|cleaned up/i);
  });

  it("treats a repeated camera webhook as the same sighting", async () => {
    const { cameraPortReplay } =
      await import("../../apps/api/src/owner-slice/unit-port.js");
    expect(cameraPortReplay("U6_SOURCE_OBSERVATION_COLLISION")).toBe(true);
    expect(cameraPortReplay("FB_U6_IDEMPOTENCY_CONFLICT")).toBe(true);
    expect(cameraPortReplay("U6_CURSOR_LEASE_STALE")).toBe(false);
  });

  it("repeats a taught handling and does not invent one", async () => {
    const { chooseRepeat, REPEAT_REFUND_LINE } =
      await import("../../apps/api/src/owner-slice/pattern.js");
    expect(
      chooseRepeat(
        [{ handling: "REFUND_REQUEST", taught: 1 }],
        "CARD_NO_START",
        "washer-2",
      ),
    ).toBe("REFUND_REQUEST");
    expect(
      chooseRepeat(
        [{ handling: "REFUND_REQUEST", taught: 1 }],
        "CARD_NO_START",
        null,
      ),
    ).toBe(null);
    expect(
      chooseRepeat(
        [{ handling: "SEEN", taught: 1 }],
        "WILL_NOT_START",
        "washer-1",
      ),
    ).toBe("SEEN");
    expect(chooseRepeat([], "CARD_NO_START", "washer-2")).toBe(null);
    expect(REPEAT_REFUND_LINE).toMatch(/not a refund/);
    expect(REPEAT_REFUND_LINE).toMatch(/portal/);
  });

  it("keeps each account function in one statement", async () => {
    const { readFile } = await import("node:fs/promises");
    const { sqlStatements } =
      await import("../../apps/api/src/owner-slice/install-accounts.js");
    const account = sqlStatements(
      await readFile(
        "db/revisions/people-and-access/202611100001_account.sql",
        "utf8",
      ),
    );
    const register = account.filter((statement) =>
      statement.includes("RETURN QUERY SELECT v_tenant, v_principal"),
    );
    expect(register).toHaveLength(1);
    expect(register[0]).toContain(
      "FUNCTION freebyrd_identity_scope.register_operator_v1",
    );
    expect(register[0]).toContain("FB_ACCOUNT_EMAIL_IN_USE");
    expect(register[0]).not.toContain("onboard_store_v1");
    expect(
      account.some((statement) =>
        statement.includes(
          "CREATE TABLE IF NOT EXISTS freebyrd_identity_scope.account",
        ),
      ),
    ).toBe(true);
    const scope = sqlStatements(
      await readFile(
        "db/migrations/202609300002_unit2_scope_and_rls.sql",
        "utf8",
      ),
    );
    expect(
      scope.some((statement) =>
        statement.includes("CREATE TABLE freebyrd_tenant_location.tenant"),
      ),
    ).toBe(true);
    expect(
      scope.some((statement) => statement.includes("SET ROLE fb_migration")),
    ).toBe(true);
  });

  it("registers a customer by phone and keeps the door check from moving the lock", async () => {
    const { parseVisitor, doorStanding, phoneDigits, DOOR_WINDOW_MS } =
      await import("../../apps/api/src/owner-slice/visitor.js");
    expect(
      parseVisitor({ name: "  Sam Lee  ", phone: "(512) 555-0148" }),
    ).toEqual({ name: "Sam Lee", phone: "5125550148" });
    expect(phoneDigits("+1 512 555 0148")).toBe("5125550148");
    expect(parseVisitor({ name: "A", phone: "555" })).toBe(null);
    const now = 1_000_000;
    expect(
      doorStanding({ registeredAt: now - 1000, lastDoorAt: null, now }),
    ).toBe("registered");
    expect(
      doorStanding({
        registeredAt: now - DOOR_WINDOW_MS - 1,
        lastDoorAt: null,
        now,
      }),
    ).toBe("needed");
    expect(
      doorStanding({
        registeredAt: now - DOOR_WINDOW_MS - 1,
        lastDoorAt: now - 1000,
        now,
      }),
    ).toBe("recognized");
    const { sealVisitor, readVisitor, visitorPass } =
      await import("../../apps/api/src/owner-slice/session.js");
    const visitorId = "33333333-3333-4333-8333-333333333333";
    const open = sealVisitor(visitorId, "session-secret", {
      until: Date.now() + 1000,
      by: "door",
      slug: "round-rock",
    });
    expect(readVisitor(open, "session-secret")).toMatchObject({ visitorId });
    expect(
      visitorPass(readVisitor(open, "session-secret")!, "round-rock"),
    ).toBe("door");
    expect(
      visitorPass(readVisitor(open, "session-secret")!, "cedar-park"),
    ).toBe(null);
    const expired = sealVisitor(visitorId, "session-secret", {
      until: Date.now() - 1000,
      by: "register",
      slug: "round-rock",
    });
    expect(
      visitorPass(readVisitor(expired, "session-secret")!, "round-rock"),
    ).toBe(null);
    expect(readVisitor(sealVisitor(visitorId, "session-secret"), "other")).toBe(
      null,
    );
  });

  it("seals the person, the business, and the store into the session", async () => {
    const { readSession, sealSession } =
      await import("../../apps/api/src/owner-slice/session.js");
    const token = sealSession(
      {
        tenantId: "11111111-1111-4111-8111-111111111111",
        principalId: "22222222-2222-4222-8222-222222222222",
        locationId: null,
        accountKind: "OPERATOR",
      },
      "session-secret",
    );
    expect(readSession(token, "session-secret")).toMatchObject({
      tenantId: "11111111-1111-4111-8111-111111111111",
      locationId: null,
      accountKind: "OPERATOR",
    });
    expect(readSession(token, "other-secret")).toBeNull();
  });
});
