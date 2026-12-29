import type { ProviderCall, RhombusClient } from "./client.ts";
import type { TenantContext } from "./context.ts";
import { resolveTenant } from "./context.ts";
import { RhombusIntegrationError } from "./errors.ts";
import {
  REVALIDATION_MAX_AGE_MS,
  UNLOCK_ERROR_TYPES,
  type UnlockErrorType,
} from "./register.ts";

export type Unit4Grant = {
  ruleId: string;
  ruleVersion: string;
  clientRuuid: string;
  targetDoorUuid: string;
  action: "unlock";
  evidenceFreshUntilMs: number;
  airoePassed: boolean;
  revalidatedAtMs: number;
};

export type UnlockOutcome = {
  call?: ProviderCall<{
    type?: "SUCCESS" | "ERROR";
    errorType?: UnlockErrorType;
  }>;
  providerDisposition:
    | "not_sent"
    | "accepted"
    | "application_failure"
    | "provider_rejection"
    | "transport_failure"
    | "unknown_completion";
  physicalOutcome: "unverified";
  reason: string;
};

export function createAccess(client: RhombusClient) {
  return {
    async unlock(
      context: TenantContext,
      grant: Unit4Grant,
      nowMs: number,
    ): Promise<UnlockOutcome> {
      const blocked = blockReason(context, grant, nowMs);
      if (blocked) {
        return {
          providerDisposition: "not_sent",
          physicalOutcome: "unverified",
          reason: blocked,
        };
      }
      const call = await client.call<{
        type?: "SUCCESS" | "ERROR";
        errorType?: UnlockErrorType;
      }>(context, "/api/accesscontrol/unlockAccessControlledDoor", {
        accessControlledDoorUuid: grant.targetDoorUuid,
      });
      if (call.disposition === "transport_failure") {
        return {
          call,
          providerDisposition: "transport_failure",
          physicalOutcome: "unverified",
          reason:
            "Transport failed. Do not retry the physical command blindly.",
        };
      }
      if (
        call.disposition === "provider_rejection" ||
        call.disposition === "application_failure"
      ) {
        const errorType = call.body?.errorType;
        const known =
          errorType &&
          (UNLOCK_ERROR_TYPES as readonly string[]).includes(errorType)
            ? ` ${errorType}`
            : "";
        return {
          call,
          providerDisposition: call.disposition,
          physicalOutcome: "unverified",
          reason: `Provider did not accept a completed unlock.${known} Revalidate before any later attempt.`,
        };
      }
      if (call.body?.type === "SUCCESS") {
        return {
          call,
          providerDisposition: "accepted",
          physicalOutcome: "unverified",
          reason:
            "SUCCESS means the provider accepted the request. It does not prove the door changed state.",
        };
      }
      return {
        call,
        providerDisposition: "unknown_completion",
        physicalOutcome: "unverified",
        reason:
          "Completion is unknown. Reconcile with a sensor readback before another attempt.",
      };
    },
  };
}

function blockReason(
  context: TenantContext,
  grant: Unit4Grant,
  nowMs: number,
): string | undefined {
  let tenant;
  try {
    tenant = resolveTenant(context);
  } catch (error) {
    if (error instanceof RhombusIntegrationError) return error.message;
    throw error;
  }
  if (grant.action !== "unlock") return "Unit 4 grant is not for unlock.";
  if (!grant.airoePassed) return "AIROE did not pass.";
  if (grant.clientRuuid !== tenant.clientRuuid)
    return "Tenant changed after approval. Dispatch blocked.";
  if (grant.ruleId !== tenant.ruleId)
    return "Rule identity changed after approval. Dispatch blocked.";
  if (!grant.targetDoorUuid.trim()) return "Unlock target is missing.";
  if (!grant.ruleVersion.trim()) return "Rule version is missing.";
  if (grant.evidenceFreshUntilMs <= nowMs)
    return "Evidence is stale. Dispatch blocked.";
  if (
    nowMs < grant.revalidatedAtMs ||
    nowMs - grant.revalidatedAtMs > REVALIDATION_MAX_AGE_MS
  ) {
    return "Revalidation is not immediate. Dispatch blocked.";
  }
  return undefined;
}
