/** Production OpenAPI snapshot reviewed 20 October 2026. D1 means published schema only. */
export const OPENAPI_SNAPSHOT_SHA256 =
  "b60289e42db172f87429795c155a42d7e57384e984f7070c36ee39a1933c3171";

export const US_REST_ORIGIN = "https://api2.rhombussystems.com";

export const WSS_ENDPOINTS = {
  us: "wss://ws.rhombussystems.com:8443/websocket",
  eu: "wss://ws.eu.rhombussystems.com:8443/websocket",
} as const;

export type Region = "us" | "eu";
export type OauthScope = "read" | "write" | "physical";
export type CapabilityClass =
  | "custom-events"
  | "reporting"
  | "partner"
  | "webhook-config"
  | "access-control";

export type Capability = {
  contractId: string;
  method: "POST";
  path: string;
  scope: OauthScope;
  capabilityClass: CapabilityClass;
  /** Partner-level calls must not send x-auth-org. */
  partnerLevel: boolean;
  /** Physical dispatch stays behind a Unit 4 grant. */
  requiresUnit4: boolean;
  certification: "D1";
};

export const CAPABILITIES: readonly Capability[] = [
  {
    contractId: "HTTP-0940",
    method: "POST",
    path: "/api/scenequery/createPromptConfiguration",
    scope: "write",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0947",
    method: "POST",
    path: "/api/scenequery/updatePromptConfiguration",
    scope: "write",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0945",
    method: "POST",
    path: "/api/scenequery/selectiveUpdatePromptConfiguration",
    scope: "write",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0941",
    method: "POST",
    path: "/api/scenequery/deletePromptConfiguration",
    scope: "write",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0942",
    method: "POST",
    path: "/api/scenequery/findPromptConfigurations",
    scope: "read",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0943",
    method: "POST",
    path: "/api/scenequery/getPromptConfiguration",
    scope: "read",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0946",
    method: "POST",
    path: "/api/scenequery/triggerPrompt",
    scope: "write",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0939",
    method: "POST",
    path: "/api/scenequery/adHocPrompt",
    scope: "write",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0944",
    method: "POST",
    path: "/api/scenequery/optimizePromptChat",
    scope: "write",
    capabilityClass: "custom-events",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0870",
    method: "POST",
    path: "/api/report/getCustomEventsReport",
    scope: "read",
    capabilityClass: "reporting",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0868",
    method: "POST",
    path: "/api/report/getCustomEventsBinaryCounts",
    scope: "read",
    capabilityClass: "reporting",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0869",
    method: "POST",
    path: "/api/report/getCustomEventsNumericCounts",
    scope: "read",
    capabilityClass: "reporting",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0743",
    method: "POST",
    path: "/api/partner/getClientsV2",
    scope: "read",
    capabilityClass: "partner",
    partnerLevel: true,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0616",
    method: "POST",
    path: "/api/integrations/webhooks/getWebhookIntegration",
    scope: "read",
    capabilityClass: "webhook-config",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0620",
    method: "POST",
    path: "/api/integrations/webhooks/updateWebhookIntegrationV2",
    scope: "write",
    capabilityClass: "webhook-config",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0615",
    method: "POST",
    path: "/api/integrations/webhooks/deleteWebhookIntegrationV2",
    scope: "write",
    capabilityClass: "webhook-config",
    partnerLevel: false,
    requiresUnit4: false,
    certification: "D1",
  },
  {
    contractId: "HTTP-0074",
    method: "POST",
    path: "/api/accesscontrol/unlockAccessControlledDoor",
    scope: "physical",
    capabilityClass: "access-control",
    partnerLevel: false,
    requiresUnit4: true,
    certification: "D1",
  },
] as const;

const BY_PATH = new Map(
  CAPABILITIES.map((capability) => [capability.path, capability]),
);

export function findCapability(path: string): Capability | undefined {
  return BY_PATH.get(path);
}

/** Live view, clips, snapshots, and federated media tokens are out of this adapter. */
export function isLiveCameraPath(path: string): boolean {
  const value = path.toLowerCase();
  return (
    value.includes("generatefederatedsessiontoken") ||
    value.includes("/camera") ||
    value.includes("/video") ||
    value.includes("/clip") ||
    value.includes("footage") ||
    value.includes("snapshot") ||
    value.includes("thumbnail") ||
    value.includes("livestream") ||
    value.includes("live-stream") ||
    value.includes("/media") ||
    value.includes("federated") ||
    value.includes("/hls") ||
    value.includes("webrtc")
  );
}

export const PROMPT_TYPES = ["COUNT", "PERCENT", "BOOLEAN", "TEXT"] as const;
export type PromptType = (typeof PROMPT_TYPES)[number];

export const REPORT_INTERVALS = [
  "MINUTELY",
  "QUARTERHOURLY",
  "HOURLY",
  "DAILY",
  "WEEKLY",
  "MONTHLY",
] as const;
export type ReportInterval = (typeof REPORT_INTERVALS)[number];

export const CHECK_OPERATORS = [
  "GT",
  "LT",
  "LTE",
  "GTE",
  "EQ",
  "CONTAINS",
] as const;
export type CheckOperator = (typeof CHECK_OPERATORS)[number];

export const UNLOCK_ERROR_TYPES = [
  "FAILED_SENDING_ACU_UNLOCK_REQUEST",
  "DOOR_NOT_CONFIGURED_WITH_LOCK",
  "ACD_LICENSE_UNASSIGNED_OR_EXPIRED",
] as const;
export type UnlockErrorType = (typeof UNLOCK_ERROR_TYPES)[number];

/** Documented triggerPrompt delta window. Limits live in prose, so the adapter enforces them. */
export const TRIGGER_DELTA_MIN_SECONDS = -30;
export const TRIGGER_DELTA_MAX_SECONDS = 3600;
export const TRIGGER_DELTA_MAX_COUNT = 5;

/** Revalidation must still be current at the moment of dispatch. */
export const REVALIDATION_MAX_AGE_MS = 5_000;

export const RUUID_LENGTH = 22;
export const RUUID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
