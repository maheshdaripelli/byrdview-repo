/**
 * Unit 4 local/synthetic dispatch worker composition. Non-autostarting: no timer, loop, daemon,
 * listener, external queue, credential or network client. It may only claim a causal-lane head
 * and release an expired pre-attempt claim through the two worker-granted U4 ports.
 */

/** Minimal transaction-bound SQL executor (structurally compatible with a pg client). */
export interface U4SqlExecutor {
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}

export type U4WorkerScope = Readonly<{
  tenantId: string;
  locationId: string | null;
  scopeKind: "TENANT" | "LOCATION";
  principalId: string;
  correlationId: string;
}>;

export type U4ClaimResult = Readonly<{
  classification: "CLAIMED" | "NONE_ELIGIBLE";
  actionId: string | null;
  attemptId: string | null;
  claimToken: string | null;
  leaseGeneration: string | null;
  leaseExpiresAt: Date | null;
}>;

export type U4ReleaseResult = Readonly<{
  classification: "RELEASED_PRE_ATTEMPT" | "UNKNOWN_POST_ATTEMPT";
  actionId: string;
  leaseGeneration: string;
  state: string;
}>;

export type U4DispatchWorkerOptions = Readonly<{
  executor: U4SqlExecutor;
  workerId: string;
  leaseSeconds: number;
  newRequestId: () => string;
}>;

const CLAIM_SQL =
  "SELECT * FROM freebyrd_action_ledger_delivery.claim_local_dispatch_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_dispatch_claim_request_v1, $1::jsonb))";
const RELEASE_SQL =
  "SELECT * FROM freebyrd_action_ledger_delivery.release_expired_local_claim_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_claim_recovery_request_v1, $1::jsonb))";

/** Sets the transaction-local scope context; the caller owns BEGIN/COMMIT. */
export async function applyU4Scope(
  executor: U4SqlExecutor,
  scope: U4WorkerScope,
): Promise<void> {
  await executor.query(
    "SELECT set_config('app.tenant_id',$1,true), set_config('app.principal_id',$2,true), set_config('app.correlation_id',$3,true), set_config('app.location_id',$4,true)",
    [
      scope.tenantId,
      scope.principalId,
      scope.correlationId,
      scope.locationId ?? "",
    ],
  );
}

const asStringOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : String(value);

/** Creates the worker composition. Nothing runs until a method is called. */
export function createU4DispatchWorker(options: U4DispatchWorkerOptions) {
  if (!Number.isInteger(options.leaseSeconds) || options.leaseSeconds < 1)
    throw new Error("FB_U4_WORKER_LEASE_INVALID");
  return Object.freeze({
    mode: "U4_LOCAL_SYNTHETIC_NON_AUTOSTARTING" as const,
    async claimNext(scope: U4WorkerScope): Promise<U4ClaimResult> {
      const result = await options.executor.query(CLAIM_SQL, [
        JSON.stringify({
          contract_version: "freebyrd.u4.dispatch-claim/1",
          request_id: options.newRequestId(),
          tenant_id: scope.tenantId,
          location_id: scope.locationId,
          scope_kind: scope.scopeKind,
          principal_id: scope.principalId,
          correlation_id: scope.correlationId,
          worker_id: options.workerId,
          lease_seconds: options.leaseSeconds,
        }),
      ]);
      const row = result.rows[0] ?? {};
      return {
        classification:
          row.classification === "CLAIMED" ? "CLAIMED" : "NONE_ELIGIBLE",
        actionId: asStringOrNull(row.action_id),
        attemptId: asStringOrNull(row.attempt_id),
        claimToken: asStringOrNull(row.claim_token),
        leaseGeneration: asStringOrNull(row.lease_generation),
        leaseExpiresAt:
          row.lease_expires_at instanceof Date ? row.lease_expires_at : null,
      };
    },
    async releaseExpired(
      scope: U4WorkerScope,
      actionId: string,
      leaseGeneration: string,
    ): Promise<U4ReleaseResult> {
      const result = await options.executor.query(RELEASE_SQL, [
        JSON.stringify({
          contract_version: "freebyrd.u4.claim-recovery/1",
          request_id: options.newRequestId(),
          tenant_id: scope.tenantId,
          location_id: scope.locationId,
          scope_kind: scope.scopeKind,
          principal_id: scope.principalId,
          correlation_id: scope.correlationId,
          action_id: actionId,
          lease_generation: leaseGeneration,
          worker_id: options.workerId,
        }),
      ]);
      const row = result.rows[0] ?? {};
      return {
        classification:
          row.classification === "UNKNOWN_POST_ATTEMPT"
            ? "UNKNOWN_POST_ATTEMPT"
            : "RELEASED_PRE_ATTEMPT",
        actionId: String(row.action_id),
        leaseGeneration: String(row.lease_generation),
        state: String(row.state),
      };
    },
  });
}
