import { createHash } from "node:crypto";
import type { ProviderCall, RhombusClient } from "./client.ts";
import type { ResolvedTenant, TenantContext } from "./context.ts";
import { resolveTenant } from "./context.ts";

export type IngressRecord = {
  id: string;
  transport: "webhook" | "stomp" | "rest";
  kind: "measurement" | "triggered-event" | "gap" | "rejected";
  authoritative: boolean;
  duplicate: boolean;
  orgUuid?: string;
  deviceId?: string;
  ruleUuid?: string;
  trigger?: string;
  sourceTimeMs?: number;
  receiptTimeMs: number;
  shiftfreeEvidenceHash?: string;
  reason?: string;
  /** Webhook signing is unconfirmed unless a verifier is supplied and passes. */
  authenticity: "verified" | "uncertified" | "rejected";
  physicalProof: false;
};

export type WebhookVerifier = (input: {
  rawBody: string;
  headers: Record<string, string>;
}) => boolean;

export type IngressLog = {
  records: IngressRecord[];
  seenIds: Set<string>;
};

export function createIngressLog(): IngressLog {
  return { records: [], seenIds: new Set() };
}

export function createWebhookConfig(client: RhombusClient) {
  return {
    get(context: TenantContext): Promise<ProviderCall<unknown>> {
      return client.call(
        context,
        "/api/integrations/webhooks/getWebhookIntegration",
        {},
      );
    },
    update(
      context: TenantContext,
      request: {
        webhookUrl?: string;
        disabled?: boolean;
        isDiagnostic?: boolean;
        updatedWebhookSettings?: unknown;
      },
    ): Promise<ProviderCall<unknown>> {
      return client.call(
        context,
        "/api/integrations/webhooks/updateWebhookIntegrationV2",
        request,
      );
    },
    remove(context: TenantContext): Promise<ProviderCall<unknown>> {
      return client.call(
        context,
        "/api/integrations/webhooks/deleteWebhookIntegrationV2",
        {},
      );
    },
  };
}

export function acceptWebhook(input: {
  context: TenantContext;
  rawBody: string;
  headers: Record<string, string>;
  log: IngressLog;
  verifier?: WebhookVerifier;
  now?: number;
}): { status: 200 | 400; record: IngressRecord } {
  const tenant = resolveTenant(input.context);
  const receiptTimeMs = input.now ?? Date.now();
  const headers = lowerHeaders(input.headers);
  let payload: Record<string, unknown> | undefined;
  try {
    const parsed = JSON.parse(input.rawBody) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      payload = parsed as Record<string, unknown>;
  } catch {
    payload = undefined;
  }
  if (!payload) {
    return {
      status: 400,
      record: push(
        input.log,
        gap(
          tenant,
          receiptTimeMs,
          "Webhook body is not a JSON object.",
          "rejected",
        ),
      ),
    };
  }
  if (input.verifier && !input.verifier({ rawBody: input.rawBody, headers })) {
    return {
      status: 400,
      record: push(input.log, {
        ...base(tenant, receiptTimeMs, "webhook"),
        kind: "rejected",
        authoritative: false,
        authenticity: "rejected",
        reason: "Webhook verifier rejected the payload.",
      }),
    };
  }
  const orgUuid = stringField(payload, "orgUuid");
  if (orgUuid && orgUuid !== tenant.clientRuuid) {
    return {
      status: 400,
      record: push(input.log, {
        ...base(tenant, receiptTimeMs, "webhook"),
        kind: "rejected",
        orgUuid,
        authoritative: false,
        authenticity: "rejected",
        reason: "Webhook org does not match the bound client.",
      }),
    };
  }
  const providerId = stringField(payload, "uuid");
  if (providerId && input.log.seenIds.has(providerId)) {
    return {
      status: 200,
      record: push(input.log, {
        ...base(tenant, receiptTimeMs, "webhook"),
        kind: "triggered-event",
        duplicate: true,
        authoritative: false,
        authenticity: input.verifier ? "verified" : "uncertified",
        orgUuid,
        reason: "Duplicate provider event id.",
        id: `dup:${providerId}`,
      }),
    };
  }
  if (!providerId) {
    return {
      status: 200,
      record: push(
        input.log,
        gap(
          tenant,
          receiptTimeMs,
          "Webhook has no stable event id. Delivery guarantees are unconfirmed.",
          "uncertified",
        ),
      ),
    };
  }
  input.log.seenIds.add(providerId);
  const record: IngressRecord = {
    ...base(tenant, receiptTimeMs, "webhook"),
    id: providerId,
    kind: "triggered-event",
    authoritative: Boolean(input.verifier),
    authenticity: input.verifier ? "verified" : "uncertified",
    orgUuid: orgUuid ?? tenant.clientRuuid,
    deviceId:
      stringField(payload, "deviceUuid") ?? stringField(payload, "deviceId"),
    ruleUuid: stringField(payload, "ruleUuid"),
    trigger: stringField(payload, "trigger"),
    sourceTimeMs:
      numberField(payload, "timestampMs") ?? numberField(payload, "timestamp"),
    shiftfreeEvidenceHash: createHash("sha256")
      .update(input.rawBody)
      .digest("hex"),
    reason: input.verifier
      ? undefined
      : "No confirmed signature contract. Event is stored and is not authoritative.",
  };
  return { status: 200, record: push(input.log, record) };
}

function gap(
  tenant: ResolvedTenant,
  receiptTimeMs: number,
  reason: string,
  authenticity: IngressRecord["authenticity"],
): IngressRecord {
  return {
    ...base(tenant, receiptTimeMs, "webhook"),
    kind: authenticity === "rejected" ? "rejected" : "gap",
    authoritative: false,
    authenticity,
    reason,
  };
}

function base(
  tenant: ResolvedTenant,
  receiptTimeMs: number,
  transport: IngressRecord["transport"],
): IngressRecord {
  return {
    id: `shiftfree:${transport}:${receiptTimeMs}:${Math.random().toString(36).slice(2, 8)}`,
    transport,
    kind: "gap",
    authoritative: false,
    duplicate: false,
    receiptTimeMs,
    authenticity: "uncertified",
    physicalProof: false,
    orgUuid: tenant.clientRuuid,
  };
}

function push(log: IngressLog, record: IngressRecord): IngressRecord {
  log.records.push(record);
  return record;
}

function lowerHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
}

function stringField(
  payload: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numberField(
  payload: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = payload[key];
  return typeof value === "number" ? value : undefined;
}
