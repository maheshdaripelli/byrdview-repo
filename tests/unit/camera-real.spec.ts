import { describe, expect, it } from "vitest";
import {
  cameraAlertLabel,
  cameraFacts,
  ruleLabel,
  ruleTitles,
  webhookLogLine,
} from "../../apps/api/src/owner-slice/ingress.js";
import {
  RhombusError,
  createCameraNames,
  createRhombus,
  firingLine,
  rhombusConfig,
} from "../../apps/api/src/owner-slice/rhombus-api.js";

const RULE = "AAAAAAAAAAAAAAAAAAAAAA";
const FIRING = "BBBBBBBBBBBBBBBBBBBBBB";
const CAMERA = "CCCCCCCCCCCCCCCCCCCCCC";
const ALERT = "DDDDDDDDDDDDDDDDDDDDDD";
const KEY = "test-key-not-a-real-one";

const ruleWebhook = {
  uuid: FIRING,
  orgUuid: "EEEEEEEEEEEEEEEEEEEEEE",
  ruleUuid: RULE,
  triggeredTimestampMs: 1796925949705,
  deviceEvents: [
    {
      deviceUuid: `${CAMERA}.v0`,
      locationUuid: "FFFFFFFFFFFFFFFFFFFFFF",
      timestampMs: 1796925948998,
      activities: ["MOTION", "MOTION_ANIMAL", "not a name\nINJECTED"],
    },
  ],
  ruleTriggers: [],
};

describe("what a signed camera delivery says", () => {
  it("reads a rule firing", () => {
    expect(cameraFacts(ruleWebhook)).toEqual({
      shape: "RULE",
      ruleUuid: RULE,
      eventUuid: FIRING,
      alertUuid: null,
      deviceUuid: `${CAMERA}.v0`,
      activities: ["MOTION", "MOTION_ANIMAL"],
      summary: null,
      atMs: 1796925948998,
      firedAtMs: 1796925949705,
    });
  });

  it("reads an organization alert and keeps its summary on one line", () => {
    const facts = cameraFacts({
      version: "2",
      activityTrigger: "MOTION_HUMAN",
      summary: "Person seen\nat the deck",
      deviceUuid: CAMERA,
      timestampMs: 1712678400000,
      alertUuid: ALERT,
    });
    expect(facts).toMatchObject({
      shape: "ORGANIZATION",
      ruleUuid: null,
      eventUuid: ALERT,
      alertUuid: ALERT,
      deviceUuid: CAMERA,
      summary: "Person seen at the deck",
      atMs: 1712678400000,
      firedAtMs: null,
    });
  });

  it("refuses a body that names no rule, camera or alert", () => {
    expect(cameraFacts({ hello: "there" })).toBeNull();
    expect(cameraFacts([ruleWebhook])).toBeNull();
    expect(cameraFacts("text")).toBeNull();
    expect(cameraFacts({ ruleUuid: "too-short" })).toBeNull();
  });

  it("still reads a rule firing that names no camera", () => {
    expect(
      cameraFacts({ ruleUuid: RULE, triggeredTimestampMs: 1796925949705 }),
    ).toMatchObject({
      shape: "RULE",
      deviceUuid: null,
      atMs: 1796925949705,
    });
    // A time before the year 2000 is not a camera time.
    expect(
      cameraFacts({ ruleUuid: RULE, triggeredTimestampMs: 5 })?.atMs,
    ).toBeNull();
  });
});

describe("how a camera rule is named on the desk", () => {
  it("uses the rule's own name, then longer names if that one is taken", () => {
    expect(ruleTitles("Pike on the chair", RULE)).toEqual([
      "Pike on the chair",
      "Pike on the chair (camera rule)",
      "Pike on the chair (camera rule AAAAAAAA)",
    ]);
  });

  it("falls back to part of the rule id when the name is unknown", () => {
    expect(ruleTitles(null, RULE)[0]).toBe("Camera rule AAAAAAAA");
    expect(ruleTitles("  ", RULE)[0]).toBe("Camera rule AAAAAAAA");
    expect(ruleTitles("Hi", RULE)[0]).toBe("Camera rule Hi");
  });

  it("keeps every title between 3 and 80 characters and on one line", () => {
    for (const title of ruleTitles(`${"x".repeat(200)}\nsecond line`, RULE)) {
      expect(title.length).toBeGreaterThanOrEqual(3);
      expect(title.length).toBeLessThanOrEqual(80);
      expect(title).not.toMatch(/[\r\n]/);
    }
  });

  it("adds the camera only when its name is known", () => {
    expect(ruleLabel("High tide in the marsh", "Marsh")).toBe(
      "High tide in the marsh (camera: Marsh)",
    );
    expect(ruleLabel("High tide in the marsh", null)).toBe(
      "High tide in the marsh",
    );
    expect(cameraAlertLabel("PERSON_PRESENT", "Deck")).toBe(
      "A person on camera: Deck",
    );
    expect(cameraAlertLabel("CAMERA_OFFLINE", "Deck")).toBe("Camera Deck");
    expect(cameraAlertLabel("PERSON_PRESENT", null)).toBeNull();
    expect(cameraAlertLabel("BAD_ACTOR", "Deck")).toBeNull();
  });

  it("prints looked-up names in the webhook log line", () => {
    const line = webhookLogLine({
      connectionId: "c",
      status: 201,
      result: "ISSUE_OPENED",
      ruleName: "Pike on the chair",
      cameraName: "Deck",
    });
    expect(JSON.parse(line.slice("Camera webhook ".length))).toMatchObject({
      ruleName: "Pike on the chair",
      cameraName: "Deck",
    });
  });
});

describe("camera lookup settings", () => {
  it("is off without a key and says why without printing anything secret", () => {
    expect(rhombusConfig({})).toEqual({
      config: null,
      off: "BYRDVIEW_RHOMBUS_API_KEY is not set",
    });
    const short = rhombusConfig({ BYRDVIEW_RHOMBUS_API_KEY: "short-key" });
    expect(short.config).toBeNull();
    expect(short.off).not.toContain("short-key");
  });

  it("defaults to the Rhombus API with an API token", () => {
    expect(rhombusConfig({ BYRDVIEW_RHOMBUS_API_KEY: KEY }).config).toEqual({
      origin: "https://api2.rhombussystems.com",
      apiKey: KEY,
      scheme: "api-token",
      org: null,
    });
  });

  it("allows a plain http address only for a local test, never in production", () => {
    const local = {
      BYRDVIEW_RHOMBUS_API_KEY: KEY,
      BYRDVIEW_RHOMBUS_API_ORIGIN: "http://127.0.0.1:9999",
    };
    expect(rhombusConfig(local).config?.origin).toBe("http://127.0.0.1:9999");
    expect(
      rhombusConfig({ ...local, BYRDVIEW_ENV: "production" }).config,
    ).toBeNull();
    expect(
      rhombusConfig({
        BYRDVIEW_RHOMBUS_API_KEY: KEY,
        BYRDVIEW_RHOMBUS_API_ORIGIN: "http://example.com",
      }).config,
    ).toBeNull();
  });

  it("sends the organization only with a partner token", () => {
    const org = "GGGGGGGGGGGGGGGGGGGGGG";
    expect(
      rhombusConfig({
        BYRDVIEW_RHOMBUS_API_KEY: KEY,
        BYRDVIEW_RHOMBUS_AUTH_SCHEME: "partner-api-token",
        BYRDVIEW_RHOMBUS_ORG: org,
      }).config,
    ).toMatchObject({ scheme: "partner-api-token", org });
    expect(
      rhombusConfig({
        BYRDVIEW_RHOMBUS_API_KEY: KEY,
        BYRDVIEW_RHOMBUS_ORG: org,
      }).config?.org,
    ).toBeNull();
    expect(
      rhombusConfig({
        BYRDVIEW_RHOMBUS_API_KEY: KEY,
        BYRDVIEW_RHOMBUS_AUTH_SCHEME: "bearer",
      }).config,
    ).toBeNull();
  });
});

type Call = { url: string; headers: Record<string, string>; body: unknown };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** A stand-in for the network. It records each call and answers from a script. */
function fakeNet(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      headers: { ...(init?.headers as Record<string, string> | undefined) },
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return Promise.resolve(answer(call));
  }) as typeof fetch;
  return { calls, fetchImpl };
}

function client(answer: (call: Call) => Response) {
  const net = fakeNet(answer);
  const config = rhombusConfig({ BYRDVIEW_RHOMBUS_API_KEY: KEY }).config;
  if (!config) throw new Error("config");
  return { ...net, rhombus: createRhombus(config, net.fetchImpl) };
}

describe("lookups at Rhombus", () => {
  it("reads rule names with the API token headers", async () => {
    const { rhombus, calls } = client(() =>
      json({
        rules: [
          { uuid: RULE, name: "Pike sleeping\non the deck" },
          { uuid: "x", name: "" },
          { name: "no id" },
        ],
      }),
    );
    const names = await rhombus.ruleNames();
    expect([...names]).toEqual([[RULE, "Pike sleeping on the deck"]]);
    expect(calls[0]?.url).toBe(
      "https://api2.rhombussystems.com/api/rules/getRulesForOrg",
    );
    expect(calls[0]?.headers).toMatchObject({
      "x-auth-scheme": "api-token",
      "x-auth-apikey": KEY,
    });
  });

  it("files a camera name under the camera id without its view suffix", async () => {
    const { rhombus } = client(() =>
      json({ cameraStates: [{ uuid: `${CAMERA}.v0`, name: "Deck" }] }),
    );
    expect((await rhombus.cameraNames()).get(CAMERA)).toBe("Deck");
  });

  it("treats error: true inside a 200 as a failure", async () => {
    const { rhombus } = client(() =>
      json({ error: true, errorCode: "NOT_AUTHORIZED" }),
    );
    await expect(rhombus.ruleNames()).rejects.toMatchObject({
      code: "FAILED",
      detail: "NOT_AUTHORIZED",
    });
  });

  it("names a refused key and a rate limit without repeating the key", async () => {
    const refused = client(() => json({}, 401));
    const error = await refused.rhombus.ruleNames().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RhombusError);
    expect((error as RhombusError).code).toBe("REFUSED");
    expect((error as RhombusError).message).not.toContain(KEY);
    const limited = client(() => json({}, 429));
    await expect(limited.rhombus.ruleNames()).rejects.toMatchObject({
      code: "RATE_LIMITED",
    });
  });

  it("finds the record of one rule firing and what the camera's AI answered", async () => {
    const { rhombus, calls } = client(() =>
      json({
        rulesEventRecords: [
          { uuid: "ZZZZZZZZZZZZZZZZZZZZZZ", triggeredTimestampMs: 1 },
          {
            uuid: FIRING,
            triggeredTimestampMs: 2,
            alertActionRecord: { policyAlertUuid: ALERT },
            visionLLMEventRecords: [
              {
                userPrompt: "Is a cat on the chair?",
                fullResponse: "Yes. A grey cat is sitting on the chair.",
                parsedAffirmativeResponse: true,
              },
            ],
          },
        ],
      }),
    );
    const firing = await rhombus.firing(RULE, FIRING, null);
    expect(firing).toEqual({
      prompt: "Is a cat on the chair?",
      answer: "Yes. A grey cat is sitting on the chair.",
      affirmative: true,
      alertUuid: ALERT,
    });
    expect(calls[0]?.body).toEqual({ ruleUuid: RULE, n: 20 });
    expect(firingLine(firing, null)).toBe(
      "Rhombus AI was asked: “Is a cat on the chair?” It answered: “Yes. A grey cat is sitting on the chair.”",
    );
  });

  it("matches a firing by its time when the id is not listed, and says null when neither is", async () => {
    const { rhombus } = client(() =>
      json({
        rulesEventRecords: [{ uuid: "other", triggeredTimestampMs: 77 }],
      }),
    );
    expect(await rhombus.firing(RULE, FIRING, 77)).toMatchObject({
      answer: null,
      alertUuid: null,
    });
    expect(await rhombus.firing(RULE, FIRING, 78)).toBeNull();
  });

  it("reads what Rhombus wrote about an alert", async () => {
    const { rhombus } = client(() =>
      json({ policyAlert: { textDescription: "Motion at Deck" } }),
    );
    const text = await rhombus.alertText(ALERT);
    expect(text).toBe("Motion at Deck");
    expect(firingLine(null, text)).toBe(
      "Rhombus described the alert: “Motion at Deck”",
    );
    expect(firingLine(null, null)).toBeNull();
  });
});

describe("one still picture", () => {
  const jpeg = () =>
    new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    });

  it("follows a redirect between Rhombus hosts and returns the picture", async () => {
    const { rhombus, calls } = client((call) => {
      if (call.url.endsWith("/api/video/getExactFrameUri"))
        return json({
          status: "AVAILABLE",
          frameUri: "https://media.rhombussystems.com/frame/1.jpeg",
        });
      if (call.url === "https://media.rhombussystems.com/frame/1.jpeg")
        return new Response(null, {
          status: 307,
          headers: { location: "https://abc.dash.rhombussystems.com/f/1.jpeg" },
        });
      return jpeg();
    });
    const picture = await rhombus.picture(`${CAMERA}.v0`, 1796925948998);
    expect(picture).toMatchObject({ ok: true, type: "image/jpeg" });
    expect(calls[0]?.body).toEqual({
      cameraUuid: `${CAMERA}.v0`,
      timestampMs: 1796925948998,
    });
    expect(calls.map((call) => call.url).slice(1)).toEqual([
      "https://media.rhombussystems.com/frame/1.jpeg",
      "https://abc.dash.rhombussystems.com/f/1.jpeg",
    ]);
    expect(calls[2]?.headers["x-auth-apikey"]).toBe(KEY);
  });

  it("says there is no picture when Rhombus has none for that moment", async () => {
    const { rhombus, calls } = client(() => json({ status: "UNAVAILABLE" }));
    expect(await rhombus.picture(CAMERA, 1)).toEqual({
      ok: false,
      reason: "UNAVAILABLE",
    });
    expect(calls).toHaveLength(1);
  });

  it("never sends the key to a host that is not Rhombus", async () => {
    for (const frameUri of [
      "https://media.rhombussystems.com.example.com/1.jpeg",
      "http://media.rhombussystems.com/1.jpeg",
      "https://example.com/1.jpeg",
    ]) {
      const { rhombus, calls } = client(() =>
        json({ status: "AVAILABLE", frameUri }),
      );
      await expect(rhombus.picture(CAMERA, 1)).rejects.toMatchObject({
        code: "BAD_MEDIA_HOST",
      });
      expect(calls).toHaveLength(1);
    }
  });

  it("stops at a redirect that leaves Rhombus", async () => {
    const { rhombus, calls } = client((call) => {
      if (call.url.endsWith("/api/video/getExactFrameUri"))
        return json({
          status: "AVAILABLE",
          frameUri: "https://media.rhombussystems.com/frame/1.jpeg",
        });
      return new Response(null, {
        status: 302,
        headers: { location: "https://example.com/steal" },
      });
    });
    await expect(rhombus.picture(CAMERA, 1)).rejects.toMatchObject({
      code: "BAD_MEDIA_HOST",
    });
    expect(calls.some((call) => call.url.includes("example.com"))).toBe(false);
  });

  it("refuses an answer that is not a picture", async () => {
    const { rhombus } = client((call) =>
      call.url.endsWith("/api/video/getExactFrameUri")
        ? json({
            status: "AVAILABLE",
            frameUri: "https://media.rhombussystems.com/frame/1.jpeg",
          })
        : new Response("<html></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
    );
    await expect(rhombus.picture(CAMERA, 1)).rejects.toMatchObject({
      code: "BAD_ANSWER",
    });
  });
});

describe("rule and camera names kept in memory", () => {
  function source() {
    const state = {
      ruleCalls: 0,
      cameraCalls: 0,
      rules: new Map<string, string>(),
      cameras: new Map<string, string>(),
      fail: false,
    };
    return {
      state,
      rhombus: {
        ruleNames() {
          state.ruleCalls += 1;
          return state.fail
            ? Promise.reject(new RhombusError("REFUSED", "401"))
            : Promise.resolve(new Map(state.rules));
        },
        cameraNames() {
          state.cameraCalls += 1;
          return Promise.resolve(new Map(state.cameras));
        },
      },
    };
  }

  it("looks names up once and answers the next delivery from memory", async () => {
    const { state, rhombus } = source();
    state.rules.set(RULE, "Landscapers working");
    state.cameras.set(CAMERA, "Deck");
    let clock = 1_000_000;
    const names = createCameraNames(rhombus, () => clock);
    expect(await names.lookup(RULE, `${CAMERA}.v0`)).toEqual({
      rule: "Landscapers working",
      camera: "Deck",
    });
    clock += 5_000;
    await names.lookup(RULE, CAMERA);
    expect(state.ruleCalls).toBe(1);
    expect(state.cameraCalls).toBe(1);
  });

  it("asks again for an unknown rule at most once a minute", async () => {
    const { state, rhombus } = source();
    let clock = 1_000_000;
    const names = createCameraNames(rhombus, () => clock);
    expect(await names.lookup(RULE, null)).toEqual({
      rule: null,
      camera: null,
    });
    clock += 30_000;
    await names.lookup(RULE, null);
    expect(state.ruleCalls).toBe(1);
    state.rules.set(RULE, "Pool company workers");
    clock += 31_000;
    expect((await names.lookup(RULE, null)).rule).toBe("Pool company workers");
    expect(state.ruleCalls).toBe(2);
  });

  it("refreshes after ten minutes so a renamed rule is picked up", async () => {
    const { state, rhombus } = source();
    state.rules.set(RULE, "Low tide");
    let clock = 1_000_000;
    const names = createCameraNames(rhombus, () => clock);
    await names.lookup(RULE, null);
    state.rules.set(RULE, "Low tide in the marsh");
    clock += 10 * 60 * 1000 + 1;
    expect((await names.lookup(RULE, null)).rule).toBe("Low tide in the marsh");
  });

  it("shares one lookup between deliveries that arrive together", async () => {
    const { state, rhombus } = source();
    state.rules.set(RULE, "Connor on the deck");
    const names = createCameraNames(rhombus, () => 1_000_000);
    const both = await Promise.all([
      names.lookup(RULE, null),
      names.lookup(RULE, null),
    ]);
    expect(both.map((found) => found.rule)).toEqual([
      "Connor on the deck",
      "Connor on the deck",
    ]);
    expect(state.ruleCalls).toBe(1);
  });

  it("answers without a name, and reports the failure, when Rhombus refuses", async () => {
    const { state, rhombus } = source();
    state.fail = true;
    state.cameras.set(CAMERA, "Deck");
    const failures: string[] = [];
    const names = createCameraNames(
      rhombus,
      () => 1_000_000,
      (error) => failures.push(error.message),
    );
    expect(await names.lookup(RULE, CAMERA)).toEqual({
      rule: null,
      camera: "Deck",
    });
    expect(failures).toEqual(["REFUSED 401"]);
  });
});
