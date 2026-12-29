import { createHash } from "node:crypto";
import { RhombusIntegrationError } from "./errors.ts";
import { PROMPT_TYPES, type PromptType } from "./register.ts";

export type PromptTypeName = PromptType;

export type SceneEvent = {
  checkCondition?: boolean | null;
  image?: string | null;
  imageOffsets?: unknown;
  prompt?: string | null;
  timestampMs?: number | null;
  value?: string | null;
};

export type NormalizedObservation = {
  kind: "measurement";
  promptType: PromptType;
  rawValue: string | null;
  sourceTimeMs?: number;
  receiptTimeMs: number;
  checkCondition?: boolean;
  prompt?: string;
  deviceFacetUuid?: string;
  promptUuid?: string;
  /** ShiftFree metadata. Rhombus does not supply this hash. */
  shiftfreeEvidenceHash: string;
  mediaOmitted: boolean;
  executable: boolean;
  rejection?: string;
  physicalProof: false;
};

export type BoundedCategoryMapping = {
  /** Exactly four ShiftFree category names. This adapter does not invent them. */
  categories: readonly [string, string, string, string];
  classify: (input: {
    promptType: PromptType;
    rawValue: string;
  }) => string | null;
};

export function assertPromptType(value: string): PromptType {
  if (!(PROMPT_TYPES as readonly string[]).includes(value)) {
    throw new RhombusIntegrationError(
      `Unsupported prompt type ${value}.`,
      "INVALID_REQUEST",
    );
  }
  return value as PromptType;
}

export function normalizeObservation(input: {
  promptType: PromptType;
  event: SceneEvent | null | undefined;
  receiptTimeMs: number;
  deviceFacetUuid?: string;
  promptUuid?: string;
  mapping?: BoundedCategoryMapping;
}): NormalizedObservation {
  const event = input.event ?? {};
  const rawValue = event.value ?? null;
  const mediaOmitted =
    Boolean(event.image) ||
    (Array.isArray(event.imageOffsets) && event.imageOffsets.length > 0);
  const hash = createHash("sha256")
    .update(input.promptType)
    .update("\0")
    .update(rawValue ?? "")
    .update("\0")
    .update(String(event.timestampMs ?? ""))
    .digest("hex");

  let executable = false;
  let rejection: string | undefined;
  if (input.promptType === "TEXT") {
    rejection = "TEXT is observation data and cannot authorize an action.";
  } else if (rawValue === null || rawValue.trim() === "") {
    rejection = "Missing or blank observation value.";
  } else if (!input.mapping) {
    rejection = "Bounded response semantics are unconfirmed.";
  } else {
    const category = input.mapping.classify({
      promptType: input.promptType,
      rawValue,
    });
    if (!category || !input.mapping.categories.includes(category)) {
      rejection = "Observation did not map to a reviewed bounded category.";
    } else {
      executable = true;
    }
  }

  return {
    kind: "measurement",
    promptType: input.promptType,
    rawValue,
    sourceTimeMs:
      typeof event.timestampMs === "number" ? event.timestampMs : undefined,
    receiptTimeMs: input.receiptTimeMs,
    checkCondition:
      typeof event.checkCondition === "boolean"
        ? event.checkCondition
        : undefined,
    prompt: event.prompt ?? undefined,
    deviceFacetUuid: input.deviceFacetUuid,
    promptUuid: input.promptUuid,
    shiftfreeEvidenceHash: hash,
    mediaOmitted,
    executable,
    rejection,
    physicalProof: false,
  };
}

/** Aggregates stay available for reporting and never close a physical outcome. */
export function asReportOnly<T extends object>(body: T, receiptTimeMs: number) {
  return {
    kind: "aggregate" as const,
    receiptTimeMs,
    body,
    physicalProof: false as const,
    executable: false as const,
  };
}
