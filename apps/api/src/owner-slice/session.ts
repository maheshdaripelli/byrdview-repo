import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type AccountSession = {
  tenantId: string;
  principalId: string;
  locationId: string | null;
  accountKind: "OPERATOR" | "STAFF";
  exp: number;
};

export function sealSession(
  session: Omit<AccountSession, "exp">,
  secret: string,
  now = Date.now(),
) {
  const body = Buffer.from(
    JSON.stringify({
      ...session,
      exp: now + 12 * 60 * 60 * 1000,
    } satisfies AccountSession),
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readSession(token: string, secret: string, now = Date.now()) {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right))
    return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as Partial<AccountSession>;
    if (
      typeof parsed.tenantId !== "string" ||
      typeof parsed.principalId !== "string" ||
      typeof parsed.exp !== "number" ||
      (parsed.accountKind !== "OPERATOR" && parsed.accountKind !== "STAFF") ||
      !(parsed.locationId === null || typeof parsed.locationId === "string")
    )
      return null;
    if (parsed.exp < now) return null;
    return parsed as AccountSession;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, secure: boolean) {
  const parts = [
    `byrd_session=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=43200",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(secure: boolean) {
  const parts = [
    "byrd_session=",
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export type VisitorPass = "register" | "door";

export type VisitorSession = {
  visitorId: string;
  exp: number;
  passUntil: number | null;
  passBy: VisitorPass | null;
  passSlug: string | null;
};

const VISITOR_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sealVisitor(
  visitorId: string,
  secret: string,
  pass: { until: number; by: VisitorPass; slug: string } | null = null,
  now = Date.now(),
) {
  const body = Buffer.from(
    JSON.stringify({
      visitorId,
      exp: now + 30 * 24 * 60 * 60 * 1000,
      passUntil: pass?.until ?? null,
      passBy: pass?.by ?? null,
      passSlug: pass?.slug ?? null,
    } satisfies VisitorSession),
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readVisitor(token: string, secret: string, now = Date.now()) {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right))
    return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as Partial<VisitorSession>;
    if (
      typeof parsed.visitorId !== "string" ||
      !VISITOR_ID.test(parsed.visitorId) ||
      typeof parsed.exp !== "number" ||
      parsed.exp < now ||
      !(
        parsed.passUntil === null ||
        typeof parsed.passUntil === "number"
      ) ||
      !(
        parsed.passBy === null ||
        parsed.passBy === "register" ||
        parsed.passBy === "door"
      ) ||
      !(
        parsed.passSlug === null ||
        (typeof parsed.passSlug === "string" &&
          /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parsed.passSlug))
      )
    )
      return null;
    return parsed as VisitorSession;
  } catch {
    return null;
  }
}

export function visitorPass(
  session: VisitorSession,
  slug: string,
  now = Date.now(),
) {
  if (session.passSlug !== slug) return null;
  if (session.passBy !== "register" && session.passBy !== "door") return null;
  if (session.passUntil === null || session.passUntil <= now) return null;
  return session.passBy;
}

export function visitorCookie(token: string, secure: boolean) {
  const parts = [
    `byrd_visitor=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=2592000",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearVisitorCookie(secure: boolean) {
  const parts = [
    "byrd_visitor=",
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function matchPlatformKey(given: string) {
  const expected = process.env.BYRDVIEW_PLATFORM_KEY ?? "";
  if (expected.length < 16) return "unset" as const;
  if (given.length < 1 || given.length > 256) return "no" as const;
  const left = createHash("sha256")
    .update(`platform-key\0${given}`)
    .digest();
  const right = createHash("sha256")
    .update(`platform-key\0${expected}`)
    .digest();
  return timingSafeEqual(left, right) ? ("yes" as const) : ("no" as const);
}

export function sealPlatform(secret: string, now = Date.now()) {
  const body = Buffer.from(
    JSON.stringify({ desk: "platform", exp: now + 12 * 60 * 60 * 1000 }),
  ).toString("base64url");
  const sig = createHmac("sha256", secret)
    .update(`platform.${body}`)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function readPlatform(token: string, secret: string, now = Date.now()) {
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", secret)
    .update(`platform.${body}`)
    .digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right))
    return false;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as { desk?: string; exp?: number };
    return (
      parsed.desk === "platform" &&
      typeof parsed.exp === "number" &&
      parsed.exp >= now
    );
  } catch {
    return false;
  }
}

export function platformCookie(token: string, secure: boolean) {
  const parts = [
    `byrd_platform=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=43200",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearPlatformCookie(secure: boolean) {
  const parts = [
    "byrd_platform=",
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function readCookie(header: string | undefined, name: string) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}
