import type { ProviderCall, RhombusClient } from "./client.ts";
import type { TenantContext } from "./context.ts";

export type PartnerClient = {
  clientOrgUuid?: string;
  clientOrgName?: string;
  clientAccessAllowed?: boolean;
  deactivated?: boolean;
  authorityUuid?: string;
};

/** Discovery only. A client row is not execution authority. */
export function createPartner(client: RhombusClient) {
  return {
    getClientsV2(
      context: TenantContext,
      includeDeactivated = false,
    ): Promise<ProviderCall<{ clients?: PartnerClient[] }>> {
      return client.call(context, "/api/partner/getClientsV2", {
        includeDeactivated,
      });
    },
  };
}
