import { authHeaders, resolveTenant, type TenantContext } from "./context.ts";
import { RhombusIntegrationError } from "./errors.ts";
import {
  findCapability,
  isLiveCameraPath,
  OPENAPI_SNAPSHOT_SHA256,
} from "./register.ts";

export type CallDisposition =
  | "accepted"
  | "application_failure"
  | "provider_rejection"
  | "transport_failure"
  | "unknown_completion";

export type ProviderCall<T> = {
  path: string;
  contractId: string;
  snapshotSha256: string;
  clientRuuid: string;
  region: string;
  ruleId: string;
  disposition: CallDisposition;
  httpStatus?: number;
  txid?: string;
  retryAfterSeconds?: number;
  errorCode?: string;
  errorMsg?: string;
  rawBody: string;
  body?: T;
  /** True when a webhookSecret was removed before the body left Unit 6. */
  secretRedacted: boolean;
  /** True when image bytes or frame offsets were removed. Live media is not stored. */
  mediaRedacted: boolean;
};

type ApiBody = {
  error?: boolean;
  errorCode?: string;
  errorMsg?: string;
  txid?: string;
  type?: string;
  webhookSecret?: string;
  [key: string]: unknown;
};

export type RhombusClient = {
  call<T>(
    context: TenantContext,
    path: string,
    body: unknown,
  ): Promise<ProviderCall<T>>;
};

export function createClient(fetchImpl: typeof fetch = fetch): RhombusClient {
  return {
    async call<T>(
      context: TenantContext,
      path: string,
      body: unknown,
    ): Promise<ProviderCall<T>> {
      if (isLiveCameraPath(path)) {
        throw new RhombusIntegrationError(
          `${path} is live camera or media access and is excluded from this integration.`,
          "LIVE_CAMERA_EXCLUDED",
        );
      }
      const capability = findCapability(path);
      if (!capability) {
        throw new RhombusIntegrationError(
          `${path} is outside the reviewed non-camera allowlist.`,
          "CAPABILITY_NOT_ENABLED",
        );
      }
      const tenant = resolveTenant(context);
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "application/json",
        ...authHeaders(tenant, capability.partnerLevel),
      };
      let response: Response;
      try {
        response = await fetchImpl(`${tenant.baseUrl}${path}`, {
          method: "POST",
          headers,
          body: JSON.stringify(body ?? {}),
        });
      } catch (error) {
        return {
          path,
          contractId: capability.contractId,
          snapshotSha256: OPENAPI_SNAPSHOT_SHA256,
          clientRuuid: tenant.clientRuuid,
          region: tenant.region,
          ruleId: tenant.ruleId,
          disposition: "transport_failure",
          rawBody: error instanceof Error ? error.message : "transport failure",
          secretRedacted: false,
          mediaRedacted: false,
        };
      }
      const received = await response.text();
      const parsed = parseBody(received);
      const redacted = redactPayload(parsed);
      const rawBody = redacted.secretValue
        ? received.split(redacted.secretValue).join("[redacted]")
        : redacted.mediaRedacted && redacted.body
          ? JSON.stringify(redacted.body)
          : received;
      const retryAfter = response.headers.get("retry-after");
      const retryAfterSeconds =
        retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : undefined;
      const base = {
        path,
        contractId: capability.contractId,
        snapshotSha256: OPENAPI_SNAPSHOT_SHA256,
        clientRuuid: tenant.clientRuuid,
        region: tenant.region,
        ruleId: tenant.ruleId,
        httpStatus: response.status,
        txid:
          typeof redacted.body?.txid === "string"
            ? redacted.body.txid
            : undefined,
        retryAfterSeconds,
        errorCode:
          typeof redacted.body?.errorCode === "string"
            ? redacted.body.errorCode
            : undefined,
        errorMsg:
          typeof redacted.body?.errorMsg === "string"
            ? redacted.body.errorMsg
            : undefined,
        rawBody,
        body: redacted.body as T | undefined,
        secretRedacted: redacted.secretRedacted,
        mediaRedacted: redacted.mediaRedacted,
      };
      if (!response.ok) {
        return { ...base, disposition: "provider_rejection" };
      }
      if (redacted.body?.error === true || redacted.body?.errorCode) {
        return { ...base, disposition: "application_failure" };
      }
      if (redacted.body?.type === "ERROR") {
        return { ...base, disposition: "application_failure" };
      }
      if (
        path.endsWith("unlockAccessControlledDoor") &&
        redacted.body?.type !== "SUCCESS"
      ) {
        return { ...base, disposition: "unknown_completion" };
      }
      return { ...base, disposition: "accepted" };
    },
  };
}

function parseBody(raw: string): ApiBody | undefined {
  if (!raw.trim()) return undefined;
  try {
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === "object" ? (value as ApiBody) : undefined;
  } catch {
    return undefined;
  }
}

function redactPayload(body: ApiBody | undefined): {
  body?: ApiBody;
  secretRedacted: boolean;
  secretValue?: string;
  mediaRedacted: boolean;
} {
  if (!body) return { secretRedacted: false, mediaRedacted: false };
  const secretValue =
    typeof body.webhookSecret === "string" ? body.webhookSecret : undefined;
  const mediaRedacted = containsMedia(body);
  const clone = omitSensitive(body) as ApiBody;
  return {
    body: clone,
    secretRedacted: Boolean(secretValue),
    secretValue,
    mediaRedacted,
  };
}

function containsMedia(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsMedia);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, child]) =>
      key === "image" || key === "imageOffsets" || containsMedia(child),
  );
}

function omitSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(omitSensitive);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "webhookSecret" || key === "image" || key === "imageOffsets")
      continue;
    out[key] = omitSensitive(child);
  }
  return out;
}
