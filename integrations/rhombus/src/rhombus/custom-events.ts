import type { RhombusClient, ProviderCall } from "./client.ts";
import type { TenantContext } from "./context.ts";
import { RhombusIntegrationError } from "./errors.ts";
import {
  asReportOnly,
  assertPromptType,
  normalizeObservation,
  type BoundedCategoryMapping,
  type NormalizedObservation,
} from "./observations.ts";
import {
  CHECK_OPERATORS,
  REPORT_INTERVALS,
  TRIGGER_DELTA_MAX_COUNT,
  TRIGGER_DELTA_MAX_SECONDS,
  TRIGGER_DELTA_MIN_SECONDS,
  type CheckOperator,
  type PromptType,
  type ReportInterval,
} from "./register.ts";

export type CheckCondition = { operator: CheckOperator; value: string };

export type PromptConfiguration = {
  uuid?: string;
  orgUuid?: string;
  name?: string;
  shortName?: string;
  description?: string;
  prompt?: string;
  promptType?: PromptType;
  active?: boolean;
  reportsEnabled?: boolean;
  scheduleUuid?: string;
  checkCondition?: CheckCondition;
  cameraConfigurations?: unknown[];
  trigger?: { activity?: string; value?: string | null };
  minuteTriggerRate?: number;
  multiImageTimeDeltasSeconds?: number[];
};

export type CustomEventsApi = {
  createPromptConfiguration(
    context: TenantContext,
    promptConfiguration: PromptConfiguration,
  ): Promise<ProviderCall<unknown>>;
  updatePromptConfiguration(
    context: TenantContext,
    promptConfiguration: PromptConfiguration,
  ): Promise<ProviderCall<unknown>>;
  selectiveUpdatePromptConfiguration(
    context: TenantContext,
    patch: PromptConfiguration & { uuid: string },
  ): Promise<ProviderCall<unknown>>;
  deletePromptConfiguration(
    context: TenantContext,
    promptUuid: string,
  ): Promise<ProviderCall<unknown>>;
  findPromptConfigurations(
    context: TenantContext,
  ): Promise<ProviderCall<unknown>>;
  getPromptConfiguration(
    context: TenantContext,
    promptUuid: string,
  ): Promise<ProviderCall<unknown>>;
  triggerPrompt(
    context: TenantContext,
    request: TriggerPromptRequest,
  ): Promise<ProviderCall<unknown> & { observation?: NormalizedObservation }>;
  adHocPrompt(
    context: TenantContext,
    request: AdHocPromptRequest,
  ): Promise<ProviderCall<unknown> & { observation?: NormalizedObservation }>;
  optimizePromptChat(
    context: TenantContext,
    request: { currentMessage: string; history?: unknown[]; context?: unknown },
  ): Promise<ProviderCall<unknown>>;
  getCustomEventsReport(
    context: TenantContext,
    request: ReportWindow & {
      promptUuid: string;
      deviceFacetUuids?: string[];
      locationUuid?: string;
      extendedResponse?: boolean;
    },
  ): Promise<ProviderCall<unknown> & { report?: ReportHold }>;
  getBinaryCounts(
    context: TenantContext,
    request: CountWindow,
  ): Promise<ProviderCall<unknown> & { report?: ReportHold }>;
  getNumericCounts(
    context: TenantContext,
    request: CountWindow,
  ): Promise<ProviderCall<unknown> & { report?: ReportHold }>;
};

type ReportHold = {
  kind: "aggregate";
  receiptTimeMs: number;
  body: unknown;
  physicalProof: false;
  executable: false;
};

type ReportWindow = { startTimeMs: number; endTimeMs: number };
type CountWindow = ReportWindow & {
  promptUuid: string;
  interval: ReportInterval;
};
type TriggerPromptRequest = {
  deviceFacetUuid: string;
  prompt: string;
  promptType: PromptType;
  timestampMs: number;
  region?: { coordinates: unknown[] };
  multiImageTimeDeltasSeconds?: number[];
};
type AdHocPromptRequest = {
  deviceFacetUuid: string;
  promptUuid: string;
  timestampMs: number;
  promptType: PromptType;
};

export function createCustomEvents(
  client: RhombusClient,
  options: { now?: () => number; mapping?: BoundedCategoryMapping } = {},
): CustomEventsApi {
  const now = options.now ?? Date.now;
  return {
    createPromptConfiguration(context, promptConfiguration) {
      validateConfiguration(promptConfiguration);
      return client.call(context, "/api/scenequery/createPromptConfiguration", {
        promptConfiguration,
      });
    },
    updatePromptConfiguration(context, promptConfiguration) {
      validateConfiguration(promptConfiguration);
      return client.call(context, "/api/scenequery/updatePromptConfiguration", {
        promptConfiguration,
      });
    },
    selectiveUpdatePromptConfiguration(context, patch) {
      if (!patch.uuid)
        throw new RhombusIntegrationError(
          "Selective update needs a prompt uuid.",
          "INVALID_REQUEST",
        );
      if (patch.promptType) assertPromptType(patch.promptType);
      if (patch.checkCondition) validateCheck(patch.checkCondition);
      return client.call(
        context,
        "/api/scenequery/selectiveUpdatePromptConfiguration",
        patch,
      );
    },
    deletePromptConfiguration(context, promptUuid) {
      requireUuid(promptUuid, "promptUuid");
      return client.call(context, "/api/scenequery/deletePromptConfiguration", {
        promptUuid,
      });
    },
    findPromptConfigurations(context) {
      return client.call(
        context,
        "/api/scenequery/findPromptConfigurations",
        {},
      );
    },
    getPromptConfiguration(context, promptUuid) {
      requireUuid(promptUuid, "promptUuid");
      return client.call(context, "/api/scenequery/getPromptConfiguration", {
        promptUuid,
      });
    },
    async triggerPrompt(context, request) {
      const promptType = assertPromptType(request.promptType);
      const deltas = normalizeDeltas(request.multiImageTimeDeltasSeconds);
      const result = await client.call<{
        event?: Parameters<typeof normalizeObservation>[0]["event"];
      }>(context, "/api/scenequery/triggerPrompt", {
        ...request,
        promptType,
        multiImageTimeDeltasSeconds: deltas,
      });
      if (result.disposition !== "accepted") return result;
      return {
        ...result,
        observation: normalizeObservation({
          promptType,
          event: {
            ...(result.body?.event ?? {}),
            image: result.mediaRedacted ? "redacted" : undefined,
          },
          receiptTimeMs: now(),
          deviceFacetUuid: request.deviceFacetUuid,
          mapping: options.mapping,
        }),
      };
    },
    async adHocPrompt(context, request) {
      const promptType = assertPromptType(request.promptType);
      requireUuid(request.promptUuid, "promptUuid");
      const result = await client.call<{
        event?: Parameters<typeof normalizeObservation>[0]["event"];
      }>(context, "/api/scenequery/adHocPrompt", {
        deviceFacetUuid: request.deviceFacetUuid,
        promptUuid: request.promptUuid,
        timestampMs: request.timestampMs,
      });
      if (result.disposition !== "accepted") return result;
      return {
        ...result,
        observation: normalizeObservation({
          promptType,
          event: {
            ...(result.body?.event ?? {}),
            image: result.mediaRedacted ? "redacted" : undefined,
          },
          receiptTimeMs: now(),
          deviceFacetUuid: request.deviceFacetUuid,
          promptUuid: request.promptUuid,
          mapping: options.mapping,
        }),
      };
    },
    optimizePromptChat(context, request) {
      if (!request.currentMessage.trim()) {
        throw new RhombusIntegrationError(
          "Prompt optimization needs a message.",
          "INVALID_REQUEST",
        );
      }
      return client.call(
        context,
        "/api/scenequery/optimizePromptChat",
        request,
      );
    },
    async getCustomEventsReport(context, request) {
      requireWindow(request);
      requireUuid(request.promptUuid, "promptUuid");
      const result = await client.call(
        context,
        "/api/report/getCustomEventsReport",
        request,
      );
      return result.disposition === "accepted"
        ? { ...result, report: asReportOnly(result.body ?? {}, now()) }
        : result;
    },
    async getBinaryCounts(context, request) {
      validateCount(request);
      const result = await client.call(
        context,
        "/api/report/getCustomEventsBinaryCounts",
        request,
      );
      return result.disposition === "accepted"
        ? { ...result, report: asReportOnly(result.body ?? {}, now()) }
        : result;
    },
    async getNumericCounts(context, request) {
      validateCount(request);
      const result = await client.call(
        context,
        "/api/report/getCustomEventsNumericCounts",
        request,
      );
      return result.disposition === "accepted"
        ? { ...result, report: asReportOnly(result.body ?? {}, now()) }
        : result;
    },
  };
}

function validateConfiguration(configuration: PromptConfiguration) {
  if (configuration.promptType) assertPromptType(configuration.promptType);
  if (configuration.checkCondition) validateCheck(configuration.checkCondition);
  if (configuration.multiImageTimeDeltasSeconds)
    normalizeDeltas(configuration.multiImageTimeDeltasSeconds);
}

function validateCheck(check: CheckCondition) {
  if (!(CHECK_OPERATORS as readonly string[]).includes(check.operator)) {
    throw new RhombusIntegrationError(
      `Unsupported check operator ${check.operator}.`,
      "INVALID_REQUEST",
    );
  }
}

function requireWindow(request: { startTimeMs: number; endTimeMs: number }) {
  if (
    !Number.isFinite(request.startTimeMs) ||
    !Number.isFinite(request.endTimeMs) ||
    request.endTimeMs < request.startTimeMs
  ) {
    throw new RhombusIntegrationError(
      "Report window needs a start and an end at or after the start.",
      "INVALID_REQUEST",
    );
  }
}

function validateCount(request: CountWindow) {
  requireWindow(request);
  requireUuid(request.promptUuid, "promptUuid");
  if (!(REPORT_INTERVALS as readonly string[]).includes(request.interval)) {
    throw new RhombusIntegrationError(
      `Unsupported report interval ${request.interval}.`,
      "INVALID_REQUEST",
    );
  }
}

function requireUuid(value: string, label: string) {
  if (!value || !value.trim())
    throw new RhombusIntegrationError(
      `${label} is required.`,
      "INVALID_REQUEST",
    );
}

export function normalizeDeltas(
  deltas: number[] | undefined,
): number[] | undefined {
  if (!deltas || deltas.length === 0) return undefined;
  const unique = [...new Set(deltas.filter((delta) => delta !== 0))];
  if (unique.length > TRIGGER_DELTA_MAX_COUNT) {
    throw new RhombusIntegrationError(
      "triggerPrompt accepts at most five image deltas.",
      "INVALID_REQUEST",
    );
  }
  for (const delta of unique) {
    if (
      !Number.isInteger(delta) ||
      delta < TRIGGER_DELTA_MIN_SECONDS ||
      delta > TRIGGER_DELTA_MAX_SECONDS
    ) {
      throw new RhombusIntegrationError(
        `Image delta ${delta} is outside [${TRIGGER_DELTA_MIN_SECONDS}, ${TRIGGER_DELTA_MAX_SECONDS}] seconds.`,
        "INVALID_REQUEST",
      );
    }
  }
  return unique;
}
