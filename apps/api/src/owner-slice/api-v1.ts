import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AccountSession } from "./session.js";
import {
  acceptCase,
  acknowledgeCase,
  addCustomerLine,
  addNote,
  addReport,
  addStaffMessage,
  assignCase,
  caseFor,
  closeCase,
  conversationFor,
  correctCase,
  draftChange,
  forgetVisitor,
  homeView,
  hoursAnswer,
  notificationSettings,
  openWork,
  orgVisible,
  placeById,
  placeByPublicId,
  providerEvents,
  providerMode,
  publicLocation,
  quarantineItems,
  rememberUnlock,
  reopenCase,
  requestRefund,
  serviceDesk,
  specNow,
  startAccess,
  verifyAccess,
  visitorById,
  withinHours,
} from "./spec-world.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ApiV1Deps {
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
  staff: (req: IncomingMessage) => AccountSession | null;
  customerId: (req: IncomingMessage) => string | null;
  sealCustomer: (visitorId: string, publicId: string) => string;
  clearCustomer: () => string;
}

function fail(
  deps: ApiV1Deps,
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  extra?: Record<string, string>,
  limit?: string,
) {
  deps.sendJson(
    res,
    status,
    {
      error: { code, message, correlationId: randomUUID(), ...(limit ? { limit } : {}) },
    },
    extra,
  );
}

function asRecord(value: unknown) {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function headerValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

async function discard(req: IncomingMessage) {
  for await (const chunk of req) {
    void chunk;
  }
}

function jsonMedia(req: IncomingMessage) {
  const type = req.headers["content-type"];
  return (
    typeof type === "string" && type.toLowerCase().startsWith("application/json")
  );
}

export async function handleApiV1(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  url: URL,
  deps: ApiV1Deps,
) {
  if (method === "POST" || method === "PUT" || method === "PATCH") {
    if (!jsonMedia(req)) {
      await discard(req);
      fail(
        deps,
        res,
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Send application/json.",
      );
      return;
    }
  }

  const publicPlace = url.pathname.match(
    /^\/api\/v1\/public\/locations\/([^/]+)$/,
  );
  if (method === "GET" && publicPlace?.[1]) {
    const place = placeByPublicId(decodeURIComponent(publicPlace[1]));
    if (!place) {
      fail(deps, res, 404, "NOT_FOUND", "Unknown location.");
      return;
    }
    deps.sendJson(res, 200, publicLocation(place));
    return;
  }

  const accessStart = url.pathname.match(
    /^\/api\/v1\/public\/locations\/([^/]+)\/access\/start$/,
  );
  if (method === "POST" && accessStart?.[1]) {
    const body = asRecord(await deps.readBody(req));
    const started = startAccess({
      publicId: decodeURIComponent(accessStart[1]),
      firstName: text(body.firstName),
      lastName: text(body.lastName),
      email: text(body.email),
      phone: text(body.phone),
    });
    if (started.status === 202) {
      deps.sendJson(res, 202, started.body);
      return;
    }
    const message =
      started.code === "LOCATION_NOT_ACTIVE"
        ? "This location is not activated."
        : started.code === "RATE_LIMITED"
          ? "Too many attempts."
          : "The request was not accepted.";
    fail(
      deps,
      res,
      started.status,
      started.code,
      message,
      started.status === 429 ? { "retry-after": "60" } : undefined,
    );
    return;
  }

  if (method === "POST" && url.pathname === "/api/v1/access/verify") {
    const body = asRecord(await deps.readBody(req));
    const checked = verifyAccess(text(body.verificationId), text(body.code));
    if (checked.status !== 200) {
      fail(
        deps,
        res,
        checked.status,
        checked.code,
        "The code was not accepted.",
        checked.status === 429 ? { "retry-after": "60" } : undefined,
      );
      return;
    }
    deps.sendJson(res, 200, checked.body, {
      "set-cookie": deps.sealCustomer(checked.visitor.id, checked.visitor.publicId),
    });
    return;
  }

  if (url.pathname === "/api/v1/access/me") {
    const visitorId = deps.customerId(req);
    const visitor = visitorId ? visitorById(visitorId) : null;
    if (method === "DELETE") {
      if (visitorId) forgetVisitor(visitorId);
      deps.sendEmpty(res, 204, { "set-cookie": deps.clearCustomer() });
      return;
    }
    if (!visitor) {
      fail(deps, res, 401, "UNAUTHENTICATED", "Sign in required.");
      return;
    }
    const place = placeByPublicId(visitor.publicId);
    deps.sendJson(res, 200, {
      state: place && withinHours(place) ? "ACCESS_READY" : "VERIFIED",
      firstName: visitor.firstName,
      locationPublicId: visitor.publicId,
    });
    return;
  }

  if (method === "POST" && url.pathname === "/api/v1/access/unlock") {
    const visitorId = deps.customerId(req);
    const visitor = visitorId ? visitorById(visitorId) : null;
    if (!visitor) {
      await discard(req);
      fail(deps, res, 401, "UNAUTHENTICATED", "Sign in required.");
      return;
    }
    const key = req.headers["idempotency-key"];
    const idempotency = Array.isArray(key) ? key[0] : key;
    if (!idempotency) {
      await discard(req);
      fail(
        deps,
        res,
        400,
        "IDEMPOTENCY_KEY_REQUIRED",
        "Send an Idempotency-Key.",
      );
      return;
    }
    const body = asRecord(await deps.readBody(req));
    const raw = JSON.stringify(body);
    const place =
      placeByPublicId(text(body.publicId)) ?? placeByPublicId(visitor.publicId);
    let result = "REQUESTED";
    if (!place || !withinHours(place, specNow())) result = "OUTSIDE_HOURS";
    else if (providerMode("door") === "UNKNOWN") result = "UNKNOWN";
    else if (providerMode("door") === "FAIL") result = "FAILED";
    const saved = rememberUnlock(idempotency, raw, result);
    if ("conflict" in saved) {
      fail(deps, res, 409, "IDEMPOTENCY_KEY_REUSED", "That key was already used.");
      return;
    }
    deps.sendJson(
      res,
      202,
      { requestId: saved.requestId, result: saved.result },
      saved.replay ? { "idempotent-replay": "true" } : undefined,
    );
    return;
  }

  if (method === "POST" && url.pathname === "/api/v1/help/conversations") {
    const body = asRecord(await deps.readBody(req));
    const answered = hoursAnswer(text(body.publicId), text(body.text));
    if (answered.status === 201) {
      deps.sendJson(res, 201, answered.body);
      return;
    }
    fail(deps, res, answered.status, answered.code, "Unknown location.");
    return;
  }

  if (method === "POST" && url.pathname === "/api/v1/help/reports") {
    const body = asRecord(await deps.readBody(req));
    const visitorId = deps.customerId(req);
    const recorded = addReport({
      visitorId,
      publicId: text(body.publicId),
      kind: text(body.kind),
      text: text(body.text),
      machineId: text(body.machineId) || undefined,
    });
    if (recorded.status === 201) {
      deps.sendJson(res, 201, recorded.body);
      return;
    }
    fail(deps, res, recorded.status, recorded.code, "The report was not accepted.");
    return;
  }

  const conversationMessage = url.pathname.match(
    /^\/api\/v1\/help\/conversations\/([^/]+)\/messages$/,
  );
  if (method === "POST" && conversationMessage?.[1]) {
    const body = asRecord(await deps.readBody(req));
    const visitorId = deps.customerId(req);
    if (!visitorId) {
      fail(deps, res, 401, "UNAUTHENTICATED", "Sign in required.");
      return;
    }
    const added = addCustomerLine(
      decodeURIComponent(conversationMessage[1]),
      visitorId,
      text(body.text),
    );
    if (added.status === 201) {
      deps.sendJson(res, 201, { ok: true });
      return;
    }
    fail(deps, res, added.status, added.code, "Unknown conversation.");
    return;
  }

  const conversation = url.pathname.match(
    /^\/api\/v1\/help\/conversations\/([^/]+)$/,
  );
  if (method === "GET" && conversation?.[1]) {
    const row = conversationFor(
      decodeURIComponent(conversation[1]),
      deps.customerId(req),
    );
    if (!row) {
      fail(deps, res, 404, "NOT_FOUND", "Unknown conversation.");
      return;
    }
    deps.sendJson(res, 200, row);
    return;
  }

  const staff = deps.staff(req);
  if (!staff) {
    if (method !== "GET" && method !== "HEAD") await discard(req);
    fail(deps, res, 401, "UNAUTHENTICATED", "Sign in required.");
    return;
  }

  if (method === "GET" && url.pathname === "/api/v1/me") {
    deps.sendJson(res, 200, {
      personId: staff.principalId,
      orgId: staff.tenantId,
      roles: staff.accountKind === "OPERATOR" ? ["OWNER"] : ["STAFF"],
      locationIds: staff.locationId ? [staff.locationId] : [],
    });
    return;
  }

  const casePath = url.pathname.match(/^\/api\/v1\/cases\/([^/]+)(\/.*)?$/);
  if (casePath?.[1]) {
    const id = decodeURIComponent(casePath[1]);
    if (!UUID.test(id)) {
      if (method !== "GET") await discard(req);
      fail(deps, res, 400, "INVALID_ID", "That id is not valid.");
      return;
    }
    const row = caseFor(id, staff.tenantId);
    if (!row && method === "GET" && !casePath[2]) {
      fail(deps, res, 404, "NOT_FOUND", "Unknown case.");
      return;
    }
    const idempotency = headerValue(req.headers["idempotency-key"]);
    const suffix = casePath[2] ?? "";
    if (method === "GET" && !suffix) {
      if (!row) {
        fail(deps, res, 404, "NOT_FOUND", "Unknown case.");
        return;
      }
      deps.sendJson(res, 200, row);
      return;
    }
    if (method === "POST" && suffix === "/acknowledge") {
      const result = acknowledgeCase(id, staff.tenantId, staff.principalId);
      if (result.status !== 200) {
        fail(deps, res, result.status, result.code, "The case was not acknowledged.");
        return;
      }
      deps.sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "POST" && suffix === "/assign") {
      const body = asRecord(await deps.readBody(req));
      const result = assignCase(
        id,
        staff.tenantId,
        staff.principalId,
        text(body.personId),
      );
      if (result.status !== 200) {
        fail(deps, res, result.status, result.code, "The case was not assigned.");
        return;
      }
      deps.sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "POST" && suffix === "/accept") {
      const result = acceptCase(id, staff.tenantId, staff.principalId);
      if (result.status !== 200) {
        fail(deps, res, result.status, result.code, "The case was not accepted.");
        return;
      }
      deps.sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "POST" && suffix === "/notes") {
      const body = asRecord(await deps.readBody(req));
      const result = addNote(id, staff.tenantId, text(body.text));
      if (result.status !== 201) {
        fail(deps, res, result.status, result.code, "The note was not saved.");
        return;
      }
      deps.sendJson(res, 201, { ok: true });
      return;
    }
    if (method === "POST" && suffix === "/customer-messages") {
      const body = asRecord(await deps.readBody(req));
      const result = addStaffMessage(
        id,
        staff.tenantId,
        staff.principalId,
        text(body.text),
      );
      if (result.status !== 201) {
        fail(deps, res, result.status, result.code, "The message was not sent.");
        return;
      }
      deps.sendJson(res, 201, { ok: true });
      return;
    }
    if (method === "POST" && suffix === "/refund-requests") {
      if (!idempotency) {
        await discard(req);
        fail(deps, res, 400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key.");
        return;
      }
      const body = asRecord(await deps.readBody(req));
      const result = requestRefund(
        id,
        staff.tenantId,
        body.amountCents,
        text(body.reason),
        JSON.stringify(body),
        idempotency ?? "",
      );
      if (result.status !== 201 && result.status !== 200) {
        fail(
          deps,
          res,
          result.status,
          ("code" in result && result.code) || "NOT_RECORDED",
          "The refund request was not recorded.",
          undefined,
          "limit" in result ? result.limit : undefined,
        );
        return;
      }
      deps.sendJson(
        res,
        result.status,
        result.payload,
        result.replay ? { "idempotent-replay": "true" } : undefined,
      );
      return;
    }
    if (method === "POST" && suffix === "/close") {
      if (!idempotency) {
        await discard(req);
        fail(deps, res, 400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key.");
        return;
      }
      const body = asRecord(await deps.readBody(req));
      const result = closeCase(
        id,
        staff.tenantId,
        staff.principalId,
        staff.accountKind,
        body,
        JSON.stringify(body),
        idempotency ?? "",
      );
      if (!("payload" in result)) {
        fail(deps, res, result.status, result.code, "The case was not closed.");
        return;
      }
      deps.sendJson(
        res,
        result.status,
        result.payload,
        result.replay ? { "idempotent-replay": "true" } : undefined,
      );
      return;
    }
    if (method === "POST" && suffix === "/reopen") {
      const body = asRecord(await deps.readBody(req));
      const result = reopenCase(id, staff.tenantId, staff.principalId, text(body.reason));
      if (result.status !== 200) {
        fail(deps, res, result.status, result.code, "The case was not reopened.");
        return;
      }
      deps.sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "POST" && suffix === "/corrections") {
      const body = asRecord(await deps.readBody(req));
      const result = correctCase(id, staff.tenantId, staff.principalId, text(body.reason));
      if (result.status !== 200) {
        fail(deps, res, result.status, result.code, "The correction was not recorded.");
        return;
      }
      deps.sendJson(res, 200, { ok: true });
      return;
    }
    if (method !== "GET") await discard(req);
    fail(deps, res, 404, "NOT_FOUND", "Unknown route.");
    return;
  }

  const locationPath = url.pathname.match(/^\/api\/v1\/locations\/([^/]+)(\/.*)?$/);
  if (locationPath?.[1]) {
    const place = placeById(decodeURIComponent(locationPath[1]));
    if (!place || !orgVisible(staff.tenantId, place.orgId)) {
      fail(deps, res, 404, "NOT_FOUND", "Unknown location.");
      return;
    }
    if (method === "GET" && locationPath[2] === "/open-work") {
      const queue = url.searchParams.get("queue") ?? "OPERATIONS";
      deps.sendJson(res, 200, {
        items: openWork(place.id, staff.tenantId, queue) ?? [],
      });
      return;
    }
    if (method === "GET" && locationPath[2] === "/service-desk") {
      deps.sendJson(res, 200, {
        items: serviceDesk(place.id, staff.tenantId) ?? [],
      });
      return;
    }
    if (method === "GET" && locationPath[2] === "/notification-settings") {
      deps.sendJson(res, 200, notificationSettings());
      return;
    }
    if (method === "POST" && locationPath[2] === "/config/drafts") {
      const body = asRecord(await deps.readBody(req));
      const changes = asRecord(body.changes);
      const drafted = draftChange(changes);
      if (drafted.status !== 201) {
        fail(deps, res, drafted.status, drafted.code, "That change is locked.");
        return;
      }
      deps.sendJson(res, 201, drafted.body);
      return;
    }
    if (method === "GET" && locationPath[2] === "/home") {
      deps.sendJson(res, 200, homeView(place.id, staff.tenantId));
      return;
    }
  }

  if (method === "GET" && url.pathname === "/api/v1/ops/provider-events") {
    deps.sendJson(res, 200, { items: providerEvents() });
    return;
  }
  if (method === "GET" && url.pathname === "/api/v1/ops/quarantine") {
    deps.sendJson(res, 200, { items: quarantineItems() });
    return;
  }

  const orgPeople = url.pathname.match(/^\/api\/v1\/orgs\/([^/]+)\/people$/);
  if (method === "GET" && orgPeople?.[1]) {
    if (!orgVisible(staff.tenantId, decodeURIComponent(orgPeople[1]))) {
      fail(deps, res, 404, "NOT_FOUND", "Unknown organization.");
      return;
    }
  }

  if (method !== "GET" && method !== "HEAD") await discard(req);
  fail(deps, res, 404, "NOT_FOUND", "Unknown route.");
}
