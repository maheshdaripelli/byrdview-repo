import type { IncomingMessage, ServerResponse } from "node:http";
import {
  claimsFor,
  currentSeed,
  listOutbox,
  resetSpecWorld,
  runSpecJobs,
  seedSpecWorld,
  setProviderMode,
  setSpecClock,
  specNow,
  type FixtureName,
} from "./spec-world.js";

export interface TestControlDeps {
  readBody: (req: IncomingMessage) => Promise<unknown>;
  sendJson: (
    res: ServerResponse,
    status: number,
    body: unknown,
    extra?: Record<string, string>,
  ) => void;
  sendEmpty: (
    res: ServerResponse,
    status: number,
    extra?: Record<string, string>,
  ) => void;
  staffCookie: (personId: string) => string | null;
}

export function testMode() {
  return process.env.TEST_MODE === "1";
}

function asRecord(value: unknown) {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function isFixture(value: unknown): value is FixtureName {
  return (
    value === "single-store" ||
    value === "two-tenants" ||
    value === "onboarding-store"
  );
}

export async function handleTestControl(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  url: URL,
  deps: TestControlDeps,
) {
  if (method === "POST" && url.pathname === "/__test/reset") {
    resetSpecWorld();
    deps.sendEmpty(res, 204);
    return;
  }
  if (method === "GET" && url.pathname === "/__test/clock") {
    deps.sendJson(res, 200, { now: new Date(specNow()).toISOString() });
    return;
  }
  if (method === "POST" && url.pathname === "/__test/clock") {
    const body = asRecord(await deps.readBody(req));
    const iso = typeof body.setIso === "string" ? body.setIso : undefined;
    const advance = typeof body.advanceMs === "number" ? body.advanceMs : undefined;
    if (!setSpecClock(iso, advance)) {
      deps.sendJson(res, 400, { error: "BAD_CLOCK" });
      return;
    }
    deps.sendJson(res, 200, { now: new Date(specNow()).toISOString() });
    return;
  }
  if (method === "POST" && url.pathname === "/__test/seed") {
    const body = asRecord(await deps.readBody(req));
    if (!isFixture(body.fixture)) {
      deps.sendJson(res, 400, { error: "BAD_FIXTURE" });
      return;
    }
    deps.sendJson(res, 200, seedSpecWorld(body.fixture));
    return;
  }
  if (method === "POST" && url.pathname === "/__test/login") {
    const body = asRecord(await deps.readBody(req));
    const personId = typeof body.personId === "string" ? body.personId : "";
    if (!claimsFor(personId) || !currentSeed()) {
      deps.sendJson(res, 404, { error: "UNKNOWN_PERSON" });
      return;
    }
    const cookie = deps.staffCookie(personId);
    if (!cookie) {
      deps.sendJson(res, 404, { error: "UNKNOWN_PERSON" });
      return;
    }
    deps.sendEmpty(res, 204, { "set-cookie": cookie });
    return;
  }
  if (method === "GET" && url.pathname === "/__test/outbox") {
    deps.sendJson(res, 200, {
      messages: listOutbox({
        to: url.searchParams.get("to") ?? undefined,
        channel: url.searchParams.get("channel") ?? undefined,
      }),
    });
    return;
  }
  if (method === "POST" && url.pathname === "/__test/run-jobs") {
    runSpecJobs();
    deps.sendJson(res, 200, { processed: 1 });
    return;
  }
  const provider = url.pathname.match(
    /^\/__test\/providers\/([a-z0-9-]+)\/behavior$/,
  );
  if (method === "POST" && provider?.[1]) {
    const body = asRecord(await deps.readBody(req));
    if (typeof body.mode === "string") setProviderMode(provider[1], body.mode);
    deps.sendEmpty(res, 204);
    return;
  }
  if (method === "POST" && url.pathname === "/__test/camera-api/evaluations") {
    await deps.readBody(req);
    deps.sendEmpty(res, 204);
    return;
  }
  deps.sendJson(res, 404, { error: "NOT_FOUND" });
}
