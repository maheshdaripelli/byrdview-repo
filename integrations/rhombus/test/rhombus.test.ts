import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  acceptWebhook,
  createIngressLog,
  createRhombusIntegration,
  ingestStompMessage,
  noteActivity,
  openStompSession,
  parseStompFrame,
  recordHeartbeatGap,
  RhombusIntegrationError,
  subscribeFrame,
} from "../src/rhombus/index.ts";
import type { TenantContext } from "../src/rhombus/context.ts";
import type { Unit4Grant } from "../src/rhombus/access.ts";

const CLIENT = "abcdefghij1234567890AB";
const OTHER = "ZZZZZZZZZZ1234567890zz";

function context(overrides: Partial<TenantContext> = {}): TenantContext {
  return {
    region: "us",
    clientRuuid: CLIENT,
    credential: { mode: "partner-api-token", apiKey: "secret-key" },
    ruleId: "rule-1",
    ...overrides,
  };
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function grant(now: number, overrides: Partial<Unit4Grant> = {}): Unit4Grant {
  return {
    ruleId: "rule-1",
    ruleVersion: "v3",
    clientRuuid: CLIENT,
    targetDoorUuid: "door-1",
    action: "unlock",
    evidenceFreshUntilMs: now + 10_000,
    airoePassed: true,
    revalidatedAtMs: now,
    ...overrides,
  };
}

describe("tenant and allowlist", () => {
  it("sends the client RUUID on client calls and omits it for partner discovery", async () => {
    const seen: { url: string; headers: Headers; body: unknown }[] = [];
    const integration = createRhombusIntegration({
      fetchImpl: async (url, init) => {
        seen.push({
          url: String(url),
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body)),
        });
        return jsonResponse(200, {
          clients: [{ clientOrgUuid: CLIENT, clientOrgName: "Site" }],
        });
      },
    });
    await integration.partner.getClientsV2(context());
    await integration.customEvents.findPromptConfigurations(context());
    assert.equal(seen[0].headers.get("x-auth-org"), null);
    assert.equal(seen[0].headers.get("x-auth-scheme"), "partner-api-token");
    assert.equal(seen[1].headers.get("x-auth-org"), CLIENT);
    assert.equal(seen[1].headers.has("authorization"), false);
  });

  it("rejects a display name, an unpinned EU origin, and live camera paths before any request", async () => {
    let calls = 0;
    const integration = createRhombusIntegration({
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(200, {});
      },
    });
    await assert.rejects(
      () =>
        integration.customEvents.findPromptConfigurations(
          context({ clientRuuid: "Acme HQ" }),
        ),
      RhombusIntegrationError,
    );
    await assert.rejects(
      () =>
        integration.customEvents.findPromptConfigurations(
          context({ region: "eu" }),
        ),
      /EU REST origin/,
    );
    await assert.rejects(
      () =>
        integration.client.call(
          context(),
          "/api/org/generateFederatedSessionToken",
          { deviceUUid: "x" },
        ),
      (error: unknown) =>
        error instanceof RhombusIntegrationError &&
        error.code === "LIVE_CAMERA_EXCLUDED",
    );
    await assert.rejects(
      () => integration.client.call(context(), "/api/camera/getFootage", {}),
      (error: unknown) =>
        error instanceof RhombusIntegrationError &&
        error.code === "LIVE_CAMERA_EXCLUDED",
    );
    assert.equal(calls, 0);
  });
});

describe("custom events", () => {
  it("keeps the raw value, drops image bytes, and refuses to execute TEXT or an unmapped count", async () => {
    const integration = createRhombusIntegration({
      now: () => 1_700_000_000_000,
      fetchImpl: async () =>
        jsonResponse(200, {
          event: {
            value: "3",
            timestampMs: 10,
            checkCondition: true,
            image: "base64-frame",
            imageOffsets: [1],
          },
        }),
    });
    const result = await integration.customEvents.triggerPrompt(context(), {
      deviceFacetUuid: "device-1",
      prompt: "count people",
      promptType: "COUNT",
      timestampMs: 10,
    });
    assert.equal(result.observation?.rawValue, "3");
    assert.equal(result.observation?.executable, false);
    assert.equal(result.observation?.mediaOmitted, true);
    assert.equal(result.observation?.physicalProof, false);
    assert.equal(JSON.stringify(result.body).includes("base64-frame"), false);
    const text = await integration.customEvents.adHocPrompt(context(), {
      deviceFacetUuid: "device-1",
      promptUuid: "prompt-1",
      promptType: "TEXT",
      timestampMs: 10,
    });
    assert.equal(text.observation?.executable, false);
    assert.match(text.observation?.rejection ?? "", /TEXT/);
  });

  it("executes only a reviewed non-text category and keeps aggregates out of physical proof", async () => {
    const integration = createRhombusIntegration({
      now: () => 50,
      mapping: {
        categories: ["clear", "hold", "blocked", "unknown"],
        classify: ({ rawValue }) => (rawValue === "1" ? "clear" : null),
      },
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        if (body.promptType === "BOOLEAN")
          return jsonResponse(200, { event: { value: "1", timestampMs: 40 } });
        return jsonResponse(200, { reports: { door: 4 } });
      },
    });
    const observation = await integration.customEvents.triggerPrompt(
      context(),
      {
        deviceFacetUuid: "device-1",
        prompt: "door closed",
        promptType: "BOOLEAN",
        timestampMs: 40,
        multiImageTimeDeltasSeconds: [0, 5, 5, 10],
      },
    );
    assert.equal(observation.observation?.executable, true);
    const counts = await integration.customEvents.getBinaryCounts(context(), {
      promptUuid: "prompt-1",
      interval: "HOURLY",
      startTimeMs: 0,
      endTimeMs: 100,
    });
    assert.equal(counts.report?.physicalProof, false);
    assert.equal(counts.report?.executable, false);
    await assert.rejects(
      () =>
        integration.customEvents.triggerPrompt(context(), {
          deviceFacetUuid: "device-1",
          prompt: "x",
          promptType: "COUNT",
          timestampMs: 1,
          multiImageTimeDeltasSeconds: [1, 2, 3, 4, 5, 6],
        }),
      /at most five/,
    );
  });

  it("treats an HTTP 200 application error and a plain-text 429 as provider failures", async () => {
    let attempt = 0;
    const integration = createRhombusIntegration({
      fetchImpl: async () => {
        attempt += 1;
        if (attempt === 1)
          return jsonResponse(200, {
            error: true,
            errorCode: "VALIDATION_FAILED",
            errorMsg: "bad",
            txid: "tx-1",
          });
        return new Response("slow down", {
          status: 429,
          headers: { "retry-after": "3" },
        });
      },
    });
    const failed = await integration.customEvents.getPromptConfiguration(
      context(),
      "prompt-1",
    );
    assert.equal(failed.disposition, "application_failure");
    assert.equal(failed.txid, "tx-1");
    const limited = await integration.customEvents.getPromptConfiguration(
      context(),
      "prompt-1",
    );
    assert.equal(limited.disposition, "provider_rejection");
    assert.equal(limited.httpStatus, 429);
    assert.equal(limited.retryAfterSeconds, 3);
  });
});

describe("webhook and stomp ingress", () => {
  it("stores an unsigned webhook as non-authoritative and rejects the wrong tenant", () => {
    const log = createIngressLog();
    const accepted = acceptWebhook({
      context: context(),
      rawBody: JSON.stringify({
        uuid: "evt-1",
        orgUuid: CLIENT,
        ruleUuid: "rule-9",
        trigger: "custom",
        deviceUuid: "cam-1",
      }),
      headers: {},
      log,
      now: 80,
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.record.authoritative, false);
    assert.equal(accepted.record.authenticity, "uncertified");
    assert.equal(accepted.record.physicalProof, false);
    const duplicate = acceptWebhook({
      context: context(),
      rawBody: JSON.stringify({ uuid: "evt-1", orgUuid: CLIENT }),
      headers: {},
      log,
      now: 81,
    });
    assert.equal(duplicate.record.duplicate, true);
    const wrong = acceptWebhook({
      context: context(),
      rawBody: JSON.stringify({ uuid: "evt-2", orgUuid: OTHER }),
      headers: {},
      log,
      now: 82,
    });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.record.kind, "rejected");
  });

  it("requires an explicit org placement and records a heartbeat gap without a replay cursor", () => {
    const session = openStompSession({
      context: context(),
      placement: "query",
    });
    assert.match(session.endpoint, /x-auth-org=abcdefghij1234567890AB/);
    assert.equal(session.connectFrame.includes("x-auth-org:"), false);
    const headerSession = openStompSession({
      context: context(),
      placement: "header",
    });
    assert.equal(headerSession.endpoint.includes("x-auth-org"), false);
    assert.match(
      headerSession.connectFrame,
      /x-auth-org:abcdefghij1234567890AB/,
    );
    assert.match(
      subscribeFrame(context()),
      /\/topic\/change\/abcdefghij1234567890AB/,
    );
    assert.throws(
      () =>
        openStompSession({
          context: context({ clientRuuid: "Acme" }),
          placement: "header",
        }),
      /RUUID/,
    );
    const log = createIngressLog();
    noteActivity(session, 1_000);
    assert.equal(recordHeartbeatGap(session, log, 5_000), undefined);
    const gap = recordHeartbeatGap(session, log, 12_000);
    assert.equal(gap?.kind, "gap");
    assert.match(gap?.reason ?? "", /No resume cursor/);
    const frame = parseStompFrame(
      'MESSAGE\ndestination:/topic/change/x\n\n{"uuid":"m-1","orgUuid":"abcdefghij1234567890AB"}\0',
    );
    assert.ok(frame);
    const ingested = ingestStompMessage({
      context: context(),
      frame,
      log,
      now: 13_000,
    });
    assert.equal(ingested.authoritative, false);
    assert.equal(ingested.physicalProof, false);
  });
});

describe("door unlock", () => {
  it("does not send a command when revalidation fails, and does not treat SUCCESS as physical proof", async () => {
    let calls = 0;
    const integration = createRhombusIntegration({
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(200, { type: "SUCCESS" });
      },
    });
    const now = 5_000;
    const blocked = await integration.access.unlock(
      context(),
      grant(now, { clientRuuid: OTHER }),
      now,
    );
    assert.equal(blocked.providerDisposition, "not_sent");
    assert.equal(calls, 0);
    const stale = await integration.access.unlock(
      context(),
      grant(now, { revalidatedAtMs: now - 6_000 }),
      now,
    );
    assert.match(stale.reason, /Revalidation/);
    assert.equal(calls, 0);
    const accepted = await integration.access.unlock(
      context(),
      grant(now),
      now,
    );
    assert.equal(accepted.providerDisposition, "accepted");
    assert.equal(accepted.physicalOutcome, "unverified");
    assert.match(accepted.reason, /does not prove/);
    assert.equal(calls, 1);
  });

  it("holds an application ERROR without a second attempt", async () => {
    let calls = 0;
    const integration = createRhombusIntegration({
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(200, {
          type: "ERROR",
          errorType: "DOOR_NOT_CONFIGURED_WITH_LOCK",
        });
      },
    });
    const now = 9_000;
    const outcome = await integration.access.unlock(context(), grant(now), now);
    assert.equal(outcome.providerDisposition, "application_failure");
    assert.equal(outcome.physicalOutcome, "unverified");
    assert.match(outcome.reason, /DOOR_NOT_CONFIGURED_WITH_LOCK/);
    assert.equal(calls, 1);
  });

  it("redacts a webhook secret returned by the configuration call", async () => {
    const integration = createRhombusIntegration({
      fetchImpl: async () =>
        jsonResponse(200, { webhookSecret: "super-secret", warningMsg: "ok" }),
    });
    const result = await integration.webhooks.update(context(), {
      webhookUrl: "https://example.test/hook",
    });
    assert.equal(result.secretRedacted, true);
    assert.equal(JSON.stringify(result.body).includes("super-secret"), false);
    assert.equal(result.rawBody.includes("super-secret"), false);
  });
});
