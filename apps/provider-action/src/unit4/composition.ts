import { createHash } from "node:crypto";
import {
  U4_NULL_ADAPTER,
  type U4ExecutionAdapter,
  type U4SimulatorFact,
} from "./adapters.js";

/**
 * Unit 4 provider-action composition: fenced recheck/begin, then (only on ALLOW_LOCAL_SIMULATOR
 * with the LOCAL_SIMULATOR adapter) one in-process simulator invocation and result record.
 * Non-autostarting; the NULL_ADAPTER default never reaches a simulator or provider. The request carries no
 * health, revocation or other fixture field: those are sealed server-side fixtures resolved by the port.
 */
export interface U4SqlExecutor {
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}

export type U4ProviderScope = Readonly<{
  tenantId: string;
  locationId: string | null;
  scopeKind: "TENANT" | "LOCATION";
  principalId: string;
  correlationId: string;
}>;

export type U4ClaimHandle = Readonly<{
  actionId: string;
  attemptId: string;
  claimToken: string;
  leaseGeneration: string;
}>;

export type U4RecheckResult = Readonly<{
  actionId: string;
  attemptId: string;
  recheckId: string;
  classification: "ALLOW_LOCAL_SIMULATOR" | "BLOCKED" | "UNKNOWN_HOLD";
  state: string;
}>;

export type U4RecordedResult = Readonly<{
  actionId: string;
  receiptId: string | null;
  resultId: string;
  classification: "RECORDED" | "DUPLICATE";
  state: string;
  fact: U4SimulatorFact;
}>;

export type U4AttemptOutcome = Readonly<{
  recheck: U4RecheckResult;
  result: U4RecordedResult | null;
}>;

export type U4ProviderActionOptions = Readonly<{
  executor: U4SqlExecutor;
  adapter?: U4ExecutionAdapter;
  newRequestId: () => string;
}>;

const RECHECK_SQL =
  "SELECT * FROM freebyrd_action_ledger_delivery.recheck_and_begin_simulated_attempt_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_execution_attempt_request_v1, $1::jsonb))";
const RESULT_SQL =
  "SELECT * FROM freebyrd_action_ledger_delivery.record_simulator_result_v1(jsonb_populate_record(NULL::freebyrd_action_ledger_delivery.fb_u4_simulator_result_v1, $1::jsonb))";

const opaque = (label: string, value: string): string =>
  createHash("sha256").update(`${label}|${value}`, "utf8").digest("hex");

export function createU4ProviderActionComposition(
  options: U4ProviderActionOptions,
) {
  const adapter: U4ExecutionAdapter = options.adapter ?? U4_NULL_ADAPTER;
  const scopeFields = (scope: U4ProviderScope) => ({
    request_id: options.newRequestId(),
    tenant_id: scope.tenantId,
    location_id: scope.locationId,
    scope_kind: scope.scopeKind,
    principal_id: scope.principalId,
    correlation_id: scope.correlationId,
  });
  const recheckAndBegin = async (
    scope: U4ProviderScope,
    claim: U4ClaimHandle,
  ): Promise<U4RecheckResult> => {
    const result = await options.executor.query(RECHECK_SQL, [
      JSON.stringify({
        contract_version: "freebyrd.u4.execution-attempt/1",
        ...scopeFields(scope),
        action_id: claim.actionId,
        attempt_id: claim.attemptId,
        claim_token: claim.claimToken,
        lease_generation: claim.leaseGeneration,
        adapter_code: adapter.code,
      }),
    ]);
    const row = result.rows[0] ?? {};
    return {
      actionId: String(row.action_id),
      attemptId: String(row.attempt_id),
      recheckId: String(row.recheck_id),
      classification: row.classification as U4RecheckResult["classification"],
      state: String(row.state),
    };
  };
  const recordResult = async (
    scope: U4ProviderScope,
    claim: U4ClaimHandle,
    fact: U4SimulatorFact,
  ): Promise<U4RecordedResult> => {
    const result = await options.executor.query(RESULT_SQL, [
      JSON.stringify({
        contract_version: "freebyrd.u4.simulator-result/1",
        ...scopeFields(scope),
        action_id: claim.actionId,
        attempt_id: claim.attemptId,
        claim_token: claim.claimToken,
        lease_generation: claim.leaseGeneration,
        result_class: fact.resultClass,
        origin: fact.origin,
        claim_ceiling: fact.claimCeiling,
        authoritativeness: fact.authoritativeness,
        protocol_version: fact.protocolVersion,
        fixture_version: fact.fixtureVersion,
        redaction_version: fact.redactionVersion,
        simulator_digest: fact.simulatorDigest,
        run_reference: fact.runReference,
      }),
    ]);
    const row = result.rows[0] ?? {};
    return {
      actionId: String(row.action_id),
      receiptId:
        row.receipt_id === null || row.receipt_id === undefined
          ? null
          : String(row.receipt_id),
      resultId: String(row.result_id),
      classification:
        row.classification === "DUPLICATE" ? "DUPLICATE" : "RECORDED",
      state: String(row.state),
      fact,
    };
  };
  /** Recheck, then invoke the simulator only when the fresh recheck allows a local attempt. */
  const runAttempt = async (
    scope: U4ProviderScope,
    claim: U4ClaimHandle,
  ): Promise<U4AttemptOutcome> => {
    const recheck = await recheckAndBegin(scope, claim);
    if (
      recheck.classification !== "ALLOW_LOCAL_SIMULATOR" ||
      adapter.code !== "LOCAL_SIMULATOR"
    )
      return { recheck, result: null };
    const fact = adapter.invoke({
      actionDigest: opaque("action", claim.actionId),
      claimDigest: opaque(
        "attempt",
        `${claim.attemptId}|${claim.leaseGeneration}`,
      ),
      referenceDigest: opaque("recheck", recheck.recheckId),
    });
    const recorded = await recordResult(scope, claim, fact);
    return { recheck, result: recorded };
  };
  return Object.freeze({
    adapterCode: adapter.code,
    recheckAndBegin,
    recordResult,
    runAttempt,
  });
}
