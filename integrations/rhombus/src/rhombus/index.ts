import { createAccess } from "./access.ts";
import { createClient } from "./client.ts";
import { createCustomEvents } from "./custom-events.ts";
import type { BoundedCategoryMapping } from "./observations.ts";
import { createPartner } from "./partner.ts";
import { CAPABILITIES } from "./register.ts";
import { createWebhookConfig, type WebhookVerifier } from "./webhooks.ts";

export { createAccess } from "./access.ts";
export { createClient } from "./client.ts";
export { resolveTenant } from "./context.ts";
export { createCustomEvents, normalizeDeltas } from "./custom-events.ts";
export { RhombusIntegrationError } from "./errors.ts";
export { normalizeObservation } from "./observations.ts";
export { createPartner } from "./partner.ts";
export {
  CAPABILITIES,
  OPENAPI_SNAPSHOT_SHA256,
  isLiveCameraPath,
  findCapability,
} from "./register.ts";
export {
  acceptWebhook,
  createIngressLog,
  createWebhookConfig,
} from "./webhooks.ts";
export {
  ingestStompMessage,
  openStompSession,
  parseStompFrame,
  recordHeartbeatGap,
  subscribeFrame,
  noteActivity,
} from "./stomp.ts";

export function createRhombusIntegration(
  options: {
    fetchImpl?: typeof fetch;
    now?: () => number;
    mapping?: BoundedCategoryMapping;
    webhookVerifier?: WebhookVerifier;
  } = {},
) {
  const client = createClient(options.fetchImpl);
  return {
    capabilities: CAPABILITIES,
    client,
    customEvents: createCustomEvents(client, {
      now: options.now,
      mapping: options.mapping,
    }),
    partner: createPartner(client),
    webhooks: createWebhookConfig(client),
    access: createAccess(client),
    webhookVerifier: options.webhookVerifier,
  };
}
