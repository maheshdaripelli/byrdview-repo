import { RUUID_PATTERN, US_REST_ORIGIN, type Region } from "./register.ts";
import { RhombusIntegrationError } from "./errors.ts";

export type Credential =
  | { mode: "partner-api-token"; apiKey: string }
  | { mode: "oauth"; accessToken: string };

export type TenantContext = {
  region: Region;
  /** Required for EU. US defaults to the documented api2 origin when omitted. */
  baseUrl?: string;
  clientRuuid: string;
  credential: Credential;
  ruleId: string;
  deviceOrLocationId?: string;
};

export type ResolvedTenant = TenantContext & { baseUrl: string };

export function resolveTenant(context: TenantContext): ResolvedTenant {
  if (!context.ruleId.trim()) {
    throw new RhombusIntegrationError(
      "Every provider call needs a rule identity.",
      "INVALID_TENANT",
    );
  }
  if (!RUUID_PATTERN.test(context.clientRuuid)) {
    throw new RhombusIntegrationError(
      "Client identity must be a 22-character RUUID. A display name is not a tenant.",
      "INVALID_TENANT",
    );
  }
  if (
    context.credential.mode === "partner-api-token" &&
    !context.credential.apiKey
  ) {
    throw new RhombusIntegrationError(
      "Partner API token is empty.",
      "INVALID_TENANT",
    );
  }
  if (context.credential.mode === "oauth" && !context.credential.accessToken) {
    throw new RhombusIntegrationError(
      "OAuth access token is empty.",
      "INVALID_TENANT",
    );
  }
  if (context.region === "eu" && !context.baseUrl) {
    throw new RhombusIntegrationError(
      "EU REST origin is not pinned in the 20 October snapshot. Pass baseUrl explicitly.",
      "INVALID_TENANT",
    );
  }
  const baseUrl = (context.baseUrl ?? US_REST_ORIGIN).replace(/\/$/, "");
  if (!/^https:\/\//.test(baseUrl)) {
    throw new RhombusIntegrationError(
      "Provider origin must be https.",
      "INVALID_TENANT",
    );
  }
  return { ...context, baseUrl };
}

export function authHeaders(
  context: ResolvedTenant,
  partnerLevel: boolean,
): Record<string, string> {
  if (context.credential.mode === "oauth") {
    return { authorization: `Bearer ${context.credential.accessToken}` };
  }
  const headers: Record<string, string> = {
    "x-auth-scheme": "partner-api-token",
    "x-auth-apikey": context.credential.apiKey,
  };
  if (!partnerLevel) {
    headers["x-auth-org"] = context.clientRuuid;
  }
  return headers;
}
