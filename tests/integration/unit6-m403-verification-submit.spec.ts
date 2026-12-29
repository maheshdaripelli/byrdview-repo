import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  AD,
  ADAPTER_RUNTIME,
  asScope,
  buildCaptureEnvelope,
  buildSubmit,
  buildVerification,
  callPort,
  count,
  expectFailure,
  IN,
  inScope,
  LOCAL_ADAPTER,
  M403_DIRECT_DML_PROBES,
  insertUnacknowledgedObservation,
  seedFutureMapping,
  messageDigestFor,
  revokeAdapterMapping,
  revokeConnection,
  seedCursor,
  seedM403Scenario,
  setConnectionLifecycleFixture,
  startU6M403Database,
  submitPort,
  verificationPort,
  verifyAndSubmit,
  verifyInbound,
  type U6M403Database,
  type U6M403Scenario,
} from "../fixtures/unit6/m403-harness.js";
import * as adapters from "../../packages/modules/provider-adapters/src/unit6/index.js";
import { unit6 as kit6 } from "../../packages/testkit/src/index.js";

let db: U6M403Database;
beforeAll(async () => {
  db = await startU6M403Database("unit6-m403-verification-submit");
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

const audits = (objectId: unknown) =>
  count(
    db.pool,
    "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE object_id = $1",
    [objectId],
  );
const verificationRows = (s: U6M403Scenario) =>
  count(
    db.pool,
    `SELECT 1 FROM ${AD}.adapter_inbound_verification WHERE tenant_id = $1`,
    [s.scope.tenantId],
  );
const observationRows = (s: U6M403Scenario) =>
  count(
    db.pool,
    `SELECT 1 FROM ${AD}.adapter_source_observation WHERE tenant_id = $1`,
    [s.scope.tenantId],
  );
const lineageRows = (s: U6M403Scenario) =>
  count(
    db.pool,
    `SELECT 1 FROM ${IN}.ingress_lineage WHERE captured_by_principal_ref = $1`,
    [s.scope.principalId],
  );
const cursorOf = async (s: U6M403Scenario) =>
  (
    await db.pool.query(
      `SELECT next_sequence::int, expected_version::int, cursor_state FROM ${AD}.adapter_read_cursor
       WHERE adapter_read_cursor_id = $1`,
      [s.cursor.cursorId],
    )
  ).rows[0] as {
    next_sequence: number;
    expected_version: number;
    cursor_state: string;
  };
const utc = async (sql: string, id: unknown) =>
  String((await db.pool.query(sql, [id])).rows[0].t);

describe("§8.1 record_adapter_inbound_verification_v1", () => {
  it("valid local-synthetic verification: one immutable VERIFIED row, one audit, server record digest; replay returns it", async () => {
    const s = await seedM403Scenario(db.pool);
    const message = messageDigestFor(s, "v-positive");
    const { row, request } = await verifyInbound(db.pool, s, message);
    expect(row).toMatchObject({
      request_id: request.request_id,
      verification_result: "VERIFIED",
      classification: "SUCCESS",
      reason_code: "U6_INBOUND_VERIFIED",
    });
    const id = row.adapter_inbound_verification_id;
    expect(await verificationRows(s)).toBe(1);
    expect(await audits(id)).toBe(1);
    const recordedText = await utc(
      `SELECT to_char(verified_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS t
       FROM ${AD}.adapter_inbound_verification WHERE adapter_inbound_verification_id = $1`,
      id,
    );
    expect(row.verification_record_digest).toEqual(
      adapters.inboundVerificationRecordDigest({
        request_id: request.request_id,
        adapter_inbound_verification_id: String(id),
        verification_result: "VERIFIED",
        classification: "SUCCESS",
        reason_code: "U6_INBOUND_VERIFIED",
        recorded_at_utc: recordedText,
      }),
    );
    const stored = (
      await db.pool.query(
        `SELECT request_id, idempotency_key, request_digest, message_digest FROM ${AD}.adapter_inbound_verification
         WHERE adapter_inbound_verification_id = $1`,
        [id],
      )
    ).rows[0];
    expect(stored).toEqual({
      request_id: request.request_id,
      idempotency_key: request.idempotency_key,
      request_digest: request.request_digest,
      message_digest: message,
    });
    // Same key + same digest (a lost committed reply) returns the stored row; no second row or audit.
    const replay = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope, request.correlation_id),
      async (c) => (await verificationPort(c, request))[0]!,
    );
    expect(replay).toEqual(row);
    expect(await verificationRows(s)).toBe(1);
    expect(await audits(id)).toBe(1);
    // Same key, changed digest: nonretryable conflict.
    const changed = buildVerification(s, request.correlation_id, message, {
      request_id: request.request_id,
      idempotency_key: request.idempotency_key,
      causation_id: request.causation_id,
      message_digest: kit6.u6SyntheticDigest("other-message"),
    });
    const conflict = await expectFailure(
      inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(s.scope, request.correlation_id),
        (c) => verificationPort(c, changed),
      ),
    );
    expect(conflict.message).toBe("FB_U6_IDEMPOTENCY_CONFLICT");
    // The verification never calls U5, writes an observation or moves the cursor.
    expect(await lineageRows(s)).toBe(0);
    expect(await observationRows(s)).toBe(0);
    expect(await cursorOf(s)).toEqual({
      next_sequence: 0,
      expected_version: 1,
      cursor_state: "UNINITIALIZED",
    });
  });

  it("malformed/mismatched local evidence is REJECTED (durable restrictive row + one audit)", async () => {
    const s = await seedM403Scenario(db.pool);
    const message = messageDigestFor(s, "v-rejected");
    const cases: Array<
      [Partial<adapters.U6AdapterInboundVerificationRequestV1>, string]
    > = [
      [
        { local_fixture_digest: kit6.u6SyntheticDigest("wrong-fixture") },
        "U6_LOCAL_FIXTURE_MISMATCH",
      ],
      [
        { transport_auth_claim_digest: kit6.u6SyntheticDigest("wrong-claim") },
        "U6_TRANSPORT_CLAIM_MISMATCH",
      ],
      [
        { mapping_revision_digest: kit6.u6SyntheticDigest("wrong-mapping") },
        "U6_MAPPING_REVISION_MISMATCH",
      ],
      [
        { adapter_registry_id: kit6.U6_FIXTURE_ADAPTERS.NULL_READ_ADAPTER },
        "U6_ADAPTER_REGISTRY_MISMATCH",
      ],
      [
        { adapter_implementation_digest: kit6.u6SyntheticDigest("wrong-impl") },
        "U6_ADAPTER_IMPLEMENTATION_MISMATCH",
      ],
      [
        { expected_connection_digest: kit6.u6SyntheticDigest("wrong-conn") },
        "U6_CONNECTION_DIGEST_MISMATCH",
      ],
      [{ expected_connection_version: 7 }, "U6_CONNECTION_VERSION_MISMATCH"],
      [
        { adapter_mapping_revision_id: randomUUID() },
        "U6_MAPPING_REVISION_NOT_FOUND_OR_OUT_OF_SCOPE",
      ],
    ];
    let persisted = 0;
    for (const [overrides, reason] of cases) {
      const { row } = await verifyInbound(db.pool, s, message, overrides);
      expect({
        reason,
        row: [row.verification_result, row.classification, row.reason_code],
      }).toEqual({
        reason,
        row: ["REJECTED", "RESTRICTED", reason],
      });
      if (row.adapter_inbound_verification_id !== null) {
        persisted += 1;
        expect(await audits(row.adapter_inbound_verification_id)).toBe(1);
      }
    }
    // Only the unknown-mapping case cannot bind a durable row (no in-scope mapping to reference).
    expect(persisted).toBe(cases.length - 1);
    expect(await verificationRows(s)).toBe(cases.length - 1);
    expect(await lineageRows(s)).toBe(0);
    expect((await cursorOf(s)).expected_version).toBe(1);
  });

  it("revoked connection and cross-scope connection are REJECTED; the cross-scope request binds no row", async () => {
    const s = await seedM403Scenario(db.pool);
    const other = await seedM403Scenario(db.pool);
    const message = messageDigestFor(s, "v-cross");
    const cross = await verifyInbound(db.pool, s, message, {
      provider_connection_id: other.connection.providerConnectionId,
      expected_connection_digest: other.connection.connectionDigest,
    });
    expect(cross.row).toMatchObject({
      adapter_inbound_verification_id: null,
      verification_result: "REJECTED",
      reason_code: "U6_CONNECTION_NOT_FOUND_OR_OUT_OF_SCOPE",
    });
    expect(await verificationRows(s)).toBe(0);
    await revokeConnection(db.pool, s.scope, s.connection);
    const revoked = await verifyInbound(db.pool, s, message);
    expect(revoked.row).toMatchObject({
      verification_result: "REJECTED",
      classification: "RESTRICTED",
      reason_code: "U6_PROVIDER_CONNECTION_REVOKED",
    });
    expect(await audits(revoked.row.adapter_inbound_verification_id)).toBe(1);
  });

  it("missing/indeterminate lifecycle, registry or mapping truth is UNKNOWN", async () => {
    const s = await seedM403Scenario(db.pool);
    const message = messageDigestFor(s, "v-unknown");
    const unknownRegistry = await verifyInbound(db.pool, s, message, {
      adapter_registry_id: randomUUID(),
    });
    expect(unknownRegistry.row).toMatchObject({
      verification_result: "UNKNOWN",
      classification: "RESTRICTED",
      reason_code: "U6_ADAPTER_REGISTRY_UNAVAILABLE",
    });
    // A mapping revision that is not yet effective.
    const future = await seedFutureMapping(db.pool, s);
    const notEffective = await verifyInbound(db.pool, s, message, {
      adapter_mapping_revision_id: future.adapterMappingId,
      mapping_revision_digest: future.adapterMappingDigest,
    });
    expect(notEffective.row).toMatchObject({
      verification_result: "UNKNOWN",
      reason_code: "U6_MAPPING_REVISION_NOT_EFFECTIVE",
    });
    await setConnectionLifecycleFixture(
      db.pool,
      s.scope,
      s.connection,
      "SUSPENDED",
    );
    const suspended = await verifyInbound(db.pool, s, message);
    expect(suspended.row).toMatchObject({
      verification_result: "UNKNOWN",
      classification: "RESTRICTED",
      reason_code: "U6_CONNECTION_SUSPENDED",
    });
    expect(await lineageRows(s)).toBe(0);
    expect(await observationRows(s)).toBe(0);
  });

  it("invalid envelope, context, digest or a pre-commit fault writes nothing; the same request then succeeds", async () => {
    const s = await seedM403Scenario(db.pool);
    const message = messageDigestFor(s, "v-invalid");
    const attempt = (
      mutate: (r: adapters.U6AdapterInboundVerificationRequestV1) => unknown,
      setup?: string,
    ) =>
      expectFailure(
        inScope(
          db.pool,
          ADAPTER_RUNTIME,
          asScope(s.scope),
          async (c, correlationId) => {
            if (setup) await c.query(setup);
            const request = buildVerification(s, correlationId, message);
            return verificationPort(
              c,
              mutate(request) as adapters.U6AdapterInboundVerificationRequestV1,
            );
          },
        ),
      );
    expect(
      (await attempt((r) => ({ ...r, contract_name: "freebyrd.u6.other" })))
        .message,
    ).toBe("FB_U6_CONTRACT_UNSUPPORTED");
    expect(
      (await attempt((r) => ({ ...r, contract_version: "2" }))).message,
    ).toBe("FB_U6_CONTRACT_UNSUPPORTED");
    expect((await attempt((r) => ({ ...r, actor_ref: null }))).message).toBe(
      "FB_U6_REQUEST_INCOMPLETE",
    );
    expect(
      (await attempt((r) => ({ ...r, principal_ref: randomUUID() }))).message,
    ).toBe("FB_U6_SCOPE_CONTEXT_MISMATCH");
    expect(
      (await attempt((r) => ({ ...r, scope_kind: "LOCATION" }))).message,
    ).toMatch(/SCOPE/);
    expect(
      (await attempt((r) => ({ ...r, message_digest: Buffer.alloc(31) })))
        .message,
    ).toBe("FB_U6_REQUEST_INVALID");
    expect(
      (
        await attempt((r) => ({
          ...r,
          request_digest: kit6.u6SyntheticDigest("forged"),
        }))
      ).message,
    ).toBe("FB_U6_REQUEST_DIGEST_MISMATCH");
    expect(await verificationRows(s)).toBe(0);
    // Pre-commit fault (injected frozen-audit failure) rolls the row back; the identical request is retryable.
    const fixed = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope),
      async (_c, correlationId) => buildVerification(s, correlationId, message),
    );
    const fault = await expectFailure(
      inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(s.scope, fixed.correlation_id),
        async (c) => {
          await c.query(
            "SELECT set_config('app.unit2_inject_audit_failure','true',true)",
          );
          return verificationPort(c, fixed);
        },
      ),
    );
    expect(fault.message).toBe("FB_UNIT2_INJECTED_AUDIT_FAILURE");
    expect(await verificationRows(s)).toBe(0);
    const retried = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope, fixed.correlation_id),
      async (c) => (await verificationPort(c, fixed))[0]!,
    );
    expect(retried.verification_result).toBe("VERIFIED");
    expect(await verificationRows(s)).toBe(1);
  });
});

describe("§8.2 submit_adapter_read_result_v1", () => {
  it("positive submit: one U5 capture returned verbatim, one observation, one cursor step, one submit audit", async () => {
    const s = await seedM403Scenario(db.pool);
    const { row, request, verification } = await verifyAndSubmit(
      db.pool,
      s,
      "s-positive",
      0,
      1,
    );
    expect(row).toMatchObject({
      request_id: request.request_id,
      adapter_inbound_verification_id:
        verification.adapter_inbound_verification_id,
      verification_record_digest: verification.verification_record_digest,
      lineage_state: "RAW_RECORDED",
      classification: "SUCCESS",
      reason_code: "RAW_RECORDED",
      cursor_next_sequence: "1",
      cursor_expected_version: "2",
      cursor_state: "ACTIVE",
    });
    // The contiguous eight U5 fields equal the durable U5 lineage/evidence facts.
    const lineage = (
      await db.pool.query(
        `SELECT lineage_id, raw_evidence_reference_id, evidence_reference_digest, current_state, capture_idempotency_key,
           to_char(created_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created
         FROM ${IN}.ingress_lineage WHERE lineage_id = $1`,
        [row.lineage_id],
      )
    ).rows[0];
    expect(lineage).toMatchObject({
      raw_evidence_reference_id: row.evidence_reference_id,
      evidence_reference_digest: row.evidence_reference_digest,
      current_state: "RAW_RECORDED",
      capture_idempotency_key: request.idempotency_key,
    });
    const obs = (
      await db.pool.query(
        `SELECT observation_state, source_sequence::int, cursor_fence::int, raw_ingress_reference_id, raw_ingress_hash,
           raw_evidence_reference_id, raw_evidence_reference_digest, u5_lineage_state, u5_capture_result_digest,
           source_observation_digest, request_digest,
           to_char(observed_at_utc AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS observed
         FROM ${AD}.adapter_source_observation WHERE adapter_source_observation_id = $1`,
        [row.adapter_source_observation_id],
      )
    ).rows[0];
    expect(obs).toMatchObject({
      observation_state: "SUBMITTED_TO_U5",
      source_sequence: 0,
      cursor_fence: 1,
      raw_ingress_reference_id: row.lineage_id,
      raw_ingress_hash: request.raw_ingress_envelope.request_digest,
      raw_evidence_reference_id: row.evidence_reference_id,
      u5_lineage_state: "RAW_RECORDED",
      source_observation_digest: row.source_observation_digest,
      request_digest: request.request_digest,
    });
    expect(obs.observed).toBe(lineage.created);
    const resultRow = {
      request_id: request.request_id,
      adapter_source_observation_id: String(row.adapter_source_observation_id),
      adapter_inbound_verification_id: String(
        row.adapter_inbound_verification_id,
      ),
      verification_record_digest: row.verification_record_digest as Buffer,
      lineage_id: String(row.lineage_id),
      evidence_reference_id: String(row.evidence_reference_id),
      evidence_reference_digest: row.evidence_reference_digest as Buffer,
      lineage_state: "RAW_RECORDED",
      classification: "SUCCESS",
      reason_code: "RAW_RECORDED",
      recorded_at_utc: String(obs.observed),
      cursor_next_sequence: 1,
      cursor_expected_version: 2,
      cursor_state: "ACTIVE",
    };
    expect(obs.u5_capture_result_digest).toEqual(
      adapters.u5CaptureResultDigest(resultRow),
    );
    const observationDigest = adapters.sourceObservationDigest({
      ...resultRow,
      source_observation_digest: null,
    });
    expect(row.source_observation_digest).toEqual(observationDigest);
    expect(row.server_result_digest).toEqual(
      adapters.readResultServerDigest({
        ...resultRow,
        source_observation_digest: observationDigest,
      }),
    );
    expect(await cursorOf(s)).toEqual({
      next_sequence: 1,
      expected_version: 2,
      cursor_state: "ACTIVE",
    });
    expect(await audits(row.adapter_source_observation_id)).toBe(1);
    expect(await lineageRows(s)).toBe(1);
    // Next exact sequence continues ACTIVE -> ACTIVE.
    const next = await verifyAndSubmit(db.pool, s, "s-positive-2", 1, 2);
    expect(next.row).toMatchObject({
      classification: "SUCCESS",
      cursor_next_sequence: "2",
      cursor_expected_version: "3",
    });
  });

  it("same-key replay and a lost committed reply return the stored result with no second capture/observation/step/audit", async () => {
    const s = await seedM403Scenario(db.pool);
    const first = await verifyAndSubmit(db.pool, s, "s-replay", 0, 1);
    const replay = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope, first.request.correlation_id),
      async (c) => (await submitPort(c, first.request))[0]!,
    );
    expect(replay).toEqual(first.row);
    expect(await observationRows(s)).toBe(1);
    expect(await lineageRows(s)).toBe(1);
    expect(await audits(first.row.adapter_source_observation_id)).toBe(1);
    expect(await cursorOf(s)).toEqual({
      next_sequence: 1,
      expected_version: 2,
      cursor_state: "ACTIVE",
    });
    const changed = { ...first.request, lease_generation: 9 };
    changed.request_digest = adapters.readResultRequestDigest(changed);
    const conflict = await expectFailure(
      inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(s.scope, first.request.correlation_id),
        (c) => submitPort(c, changed),
      ),
    );
    expect(conflict.message).toBe("FB_U6_IDEMPOTENCY_CONFLICT");
  });

  it("concurrent same-sequence submissions advance exactly once; concurrent identical requests share one result", async () => {
    const s = await seedM403Scenario(db.pool);
    const prepare = async (label: string) => {
      const { row: v } = await verifyInbound(
        db.pool,
        s,
        messageDigestFor(s, label),
      );
      return inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(s.scope),
        async (_c, correlationId) =>
          buildSubmit(s, correlationId, {
            label,
            verificationId: String(v.adapter_inbound_verification_id),
            verificationDigest: v.verification_record_digest as Buffer,
            sequence: 0,
            cursorVersion: 1,
          }),
      );
    };
    const a = await prepare("s-race-a");
    const b = await prepare("s-race-b");
    const run = (r: adapters.U6AdapterReadResultRequestV1) =>
      inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(s.scope, r.correlation_id),
        async (c) => (await submitPort(c, r))[0]!,
      );
    const results = await Promise.all([run(a), run(b), run(a)]);
    const classes = results.map((r) => r.classification).sort();
    expect(classes).toEqual(["RESTRICTED", "SUCCESS", "SUCCESS"]);
    const winners = results.filter((r) => r.classification === "SUCCESS");
    expect(winners[0]).toEqual(winners[1]);
    expect(
      results.find((r) => r.classification === "RESTRICTED")!.reason_code,
    ).toBe("U6_CURSOR_VERSION_FENCE");
    expect(await observationRows(s)).toBe(1);
    expect(await lineageRows(s)).toBe(1);
    expect(await cursorOf(s)).toEqual({
      next_sequence: 1,
      expected_version: 2,
      cursor_state: "ACTIVE",
    });
  });

  it("every precondition failure restricts with no U5 capture, observation, cursor step or audit", async () => {
    const s = await seedM403Scenario(db.pool);
    const submitWith = async (
      label: string,
      overrides: Partial<adapters.U6AdapterReadResultRequestV1>,
      verificationOverrides: Partial<adapters.U6AdapterInboundVerificationRequestV1> = {},
      sequence = 0,
    ) => {
      const { row: v } = await verifyInbound(
        db.pool,
        s,
        messageDigestFor(s, label),
        verificationOverrides,
      );
      return inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(s.scope),
        async (c, correlationId) => {
          const request = buildSubmit(s, correlationId, {
            label,
            verificationId: String(
              v.adapter_inbound_verification_id ?? randomUUID(),
            ),
            verificationDigest:
              (v.verification_record_digest as Buffer | null) ??
              kit6.u6SyntheticDigest("none"),
            sequence,
            cursorVersion: 1,
            overrides,
          });
          return (await submitPort(c, request))[0]!;
        },
      );
    };
    const cases: Array<[string, Promise<Record<string, unknown>>, string]> = [];
    const add = (
      label: string,
      p: () => Promise<Record<string, unknown>>,
      reason: string,
    ) => cases.push([label, p(), reason]);
    add(
      "p-fixture",
      () =>
        submitWith("p-fixture", {
          local_fixture_digest: kit6.u6SyntheticDigest("x"),
        }),
      "U6_LOCAL_FIXTURE_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-rate",
      () =>
        submitWith("p-rate", {
          rate_window_reference_digest: kit6.u6SyntheticDigest("x"),
        }),
      "U6_RATE_WINDOW_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-null-adapter",
      () =>
        submitWith("p-null-adapter", {
          adapter_registry_id: kit6.U6_FIXTURE_ADAPTERS.NULL_READ_ADAPTER,
        }),
      "U6_ADAPTER_REGISTRY_NOT_CURRENT_LOCAL_SYNTHETIC",
    );
    await cases.at(-1)![1];
    add(
      "p-future-adapter",
      () =>
        submitWith("p-future-adapter", { adapter_registry_id: randomUUID() }),
      "U6_ADAPTER_REGISTRY_NOT_CURRENT_LOCAL_SYNTHETIC",
    );
    await cases.at(-1)![1];
    add(
      "p-impl",
      () =>
        submitWith("p-impl", {
          adapter_implementation_digest: kit6.u6SyntheticDigest("x"),
        }),
      "U6_ADAPTER_REGISTRY_NOT_CURRENT_LOCAL_SYNTHETIC",
    );
    await cases.at(-1)![1];
    add(
      "p-n2-digest",
      () =>
        submitWith("p-n2-digest", {
          expected_connection_digest: kit6.u6SyntheticDigest("x"),
        }),
      "U6_CONNECTION_DIGEST_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-n2-version",
      () => submitWith("p-n2-version", { expected_connection_version: 5 }),
      "U6_CONNECTION_VERSION_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-mapping",
      () =>
        submitWith("p-mapping", {
          mapping_revision_digest: kit6.u6SyntheticDigest("x"),
        }),
      "U6_MAPPING_REVISION_UNAVAILABLE",
    );
    await cases.at(-1)![1];
    add(
      "p-rejected-verification",
      () =>
        submitWith(
          "p-rejected-verification",
          {},
          { local_fixture_digest: kit6.u6SyntheticDigest("x") },
        ),
      "U6_INBOUND_VERIFICATION_NOT_VERIFIED_OR_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-unknown-verification",
      () =>
        submitWith(
          "p-unknown-verification",
          {},
          { adapter_registry_id: randomUUID() },
        ),
      "U6_INBOUND_VERIFICATION_NOT_VERIFIED_OR_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-verification-digest",
      () =>
        submitWith("p-verification-digest", {
          verification_record_digest: kit6.u6SyntheticDigest("x"),
        }),
      "U6_INBOUND_VERIFICATION_NOT_VERIFIED_OR_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-message",
      () =>
        submitWith(
          "p-message",
          {},
          { message_digest: kit6.u6SyntheticDigest("other-content") },
        ),
      "U6_INBOUND_VERIFICATION_NOT_VERIFIED_OR_MISMATCH",
    );
    await cases.at(-1)![1];
    add(
      "p-cursor-version",
      () => submitWith("p-cursor-version", { expected_cursor_version: 4 }),
      "U6_CURSOR_VERSION_FENCE",
    );
    await cases.at(-1)![1];
    add(
      "p-gap",
      () =>
        submitWith("p-gap", { expected_next_sequence: 1, source_sequence: 1 }),
      "U6_CURSOR_SEQUENCE_GAP",
    );
    await cases.at(-1)![1];
    add(
      "p-skip",
      () => submitWith("p-skip", { source_sequence: 3 }),
      "U6_CURSOR_SEQUENCE_GAP",
    );
    await cases.at(-1)![1];
    add(
      "p-lease-token",
      () =>
        submitWith("p-lease-token", {
          lease_token_hash: kit6.syntheticLeaseTokenHash("stolen"),
        }),
      "U6_CURSOR_LEASE_STALE",
    );
    await cases.at(-1)![1];
    add(
      "p-lease-generation",
      () => submitWith("p-lease-generation", { lease_generation: 2 }),
      "U6_CURSOR_LEASE_STALE",
    );
    await cases.at(-1)![1];
    add(
      "p-cursor-partition",
      () =>
        submitWith("p-cursor-partition", {
          cursor_partition_code: "OTHER_PARTITION",
        }),
      "U6_CURSOR_UNAVAILABLE_OR_MISMATCH",
    );
    await cases.at(-1)![1];
    for (const [label, promise, reason] of cases) {
      const row = await promise;
      expect({
        label,
        got: [
          row.classification,
          row.reason_code,
          row.adapter_source_observation_id,
          row.lineage_id,
          row.cursor_state,
        ],
      }).toEqual({
        label,
        got: ["RESTRICTED", reason, null, null, null],
      });
    }
    expect(await observationRows(s)).toBe(0);
    expect(await lineageRows(s)).toBe(0);
    expect(await cursorOf(s)).toEqual({
      next_sequence: 0,
      expected_version: 1,
      cursor_state: "UNINITIALIZED",
    });
    expect(
      await count(
        db.pool,
        "SELECT 1 FROM freebyrd_evidence_audit.audit_event WHERE event_type = 'U6_ADAPTER_READ_RESULT_SUBMITTED' AND tenant_id = $1",
        [s.scope.tenantId],
      ),
    ).toBe(0);
  });

  it("expired lease, revoked/suspended connection, revoked mapping and a consumed verification all restrict", async () => {
    const s = await seedM403Scenario(db.pool);
    // Expired lease on a second cursor.
    const expired = await seedCursor(db.pool, s, {
      leaseExpiresInSeconds: -1,
      partition: "EXPIRED_PARTITION",
    });
    const { row: v1 } = await verifyInbound(
      db.pool,
      s,
      messageDigestFor(s, "r-expired"),
    );
    const expiredRow = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope),
      async (c, correlationId) =>
        (
          await submitPort(
            c,
            buildSubmit({ ...s, cursor: expired }, correlationId, {
              label: "r-expired",
              verificationId: String(v1.adapter_inbound_verification_id),
              verificationDigest: v1.verification_record_digest as Buffer,
              sequence: 0,
              cursorVersion: 1,
            }),
          )
        )[0]!,
    );
    expect(expiredRow.reason_code).toBe("U6_CURSOR_LEASE_STALE");
    // Consumed verification: one success, then reuse of the same verification on the next sequence.
    const ok = await verifyAndSubmit(db.pool, s, "r-consume", 0, 1);
    expect(ok.row.classification).toBe("SUCCESS");
    const reuse = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope),
      async (c, correlationId) =>
        (
          await submitPort(
            c,
            buildSubmit(s, correlationId, {
              label: "r-consume",
              verificationId: String(
                ok.verification.adapter_inbound_verification_id,
              ),
              verificationDigest: ok.verification
                .verification_record_digest as Buffer,
              sequence: 1,
              cursorVersion: 2,
            }),
          )
        )[0]!,
    );
    expect(reuse.reason_code).toBe("U6_INBOUND_VERIFICATION_ALREADY_CONSUMED");
    // Mapping revocation wins over prior registration and a prior VERIFIED record.
    const { row: v2 } = await verifyInbound(
      db.pool,
      s,
      messageDigestFor(s, "r-mapping"),
    );
    await revokeAdapterMapping(db.pool, s.scope, s.connection, s.mapping);
    const mappingRow = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope),
      async (c, correlationId) =>
        (
          await submitPort(
            c,
            buildSubmit(s, correlationId, {
              label: "r-mapping",
              verificationId: String(v2.adapter_inbound_verification_id),
              verificationDigest: v2.verification_record_digest as Buffer,
              sequence: 1,
              cursorVersion: 2,
            }),
          )
        )[0]!,
    );
    expect(mappingRow.reason_code).toBe("U6_MAPPING_REVISION_UNAVAILABLE");
    // Connection suspension then revocation win over the stale digest/version.
    const t = await seedM403Scenario(db.pool);
    const { row: v3 } = await verifyInbound(
      db.pool,
      t,
      messageDigestFor(t, "r-suspend"),
    );
    const submitT = (label: string, v: Record<string, unknown>) =>
      inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(t.scope),
        async (c, correlationId) =>
          (
            await submitPort(
              c,
              buildSubmit(t, correlationId, {
                label,
                verificationId: String(v.adapter_inbound_verification_id),
                verificationDigest: v.verification_record_digest as Buffer,
                sequence: 0,
                cursorVersion: 1,
              }),
            )
          )[0]!,
      );
    await setConnectionLifecycleFixture(
      db.pool,
      t.scope,
      t.connection,
      "SUSPENDED",
    );
    expect((await submitT("r-suspend", v3)).reason_code).toBe(
      "U6_CONNECTION_SUSPENDED",
    );
    await revokeConnection(db.pool, t.scope, t.connection);
    expect((await submitT("r-suspend", v3)).reason_code).toBe(
      "U6_PROVIDER_CONNECTION_REVOKED",
    );
    expect(await observationRows(t)).toBe(0);
    expect(await cursorOf(t)).toEqual({
      next_sequence: 0,
      expected_version: 1,
      cursor_state: "UNINITIALIZED",
    });
    // A revoked connection's cursor cannot advance; no M403 path un-revokes it.
    expect(
      (
        await db.pool.query(
          `SELECT connection_lifecycle FROM freebyrd_provider_capability_health.provider_connection WHERE provider_connection_id = $1`,
          [t.connection.providerConnectionId],
        )
      ).rows[0].connection_lifecycle,
    ).toBe("REVOKED");
  });

  it("incomplete, unequal or invalid nested U5 envelopes are rejected before any write", async () => {
    const s = await seedM403Scenario(db.pool);
    const { row: v } = await verifyInbound(
      db.pool,
      s,
      messageDigestFor(s, "n-env"),
    );
    const attempt = (
      mutate: (
        r: adapters.U6AdapterReadResultRequestV1,
      ) => adapters.U6AdapterReadResultRequestV1,
      resign = true,
    ) =>
      expectFailure(
        inScope(
          db.pool,
          ADAPTER_RUNTIME,
          asScope(s.scope),
          async (c, correlationId) => {
            const base = buildSubmit(s, correlationId, {
              label: "n-env",
              verificationId: String(v.adapter_inbound_verification_id),
              verificationDigest: v.verification_record_digest as Buffer,
              sequence: 0,
              cursorVersion: 1,
            });
            const changed = mutate(base);
            if (resign)
              changed.request_digest =
                adapters.readResultRequestDigest(changed);
            return submitPort(c, changed);
          },
        ),
      );
    const env = (
      r: adapters.U6AdapterReadResultRequestV1,
      patch: Record<string, unknown>,
      resignNested = true,
    ) => {
      const nested = {
        ...r.raw_ingress_envelope,
        ...patch,
      } as adapters.U6NestedRawIngressEnvelope;
      if (resignNested)
        nested.request_digest = adapters.nestedRawIngressEnvelopeDigest(nested);
      return { ...r, raw_ingress_envelope: nested };
    };
    expect(
      (await attempt((r) => env(r, { provenance_digest: null }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_INCOMPLETE");
    expect(
      (await attempt((r) => env(r, { contract_name: "freebyrd.u5.other" })))
        .message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_INCOMPLETE");
    expect(
      (await attempt((r) => env(r, { request_id: randomUUID() }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_MISMATCH");
    expect(
      (await attempt((r) => env(r, { idempotency_key: randomUUID() }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_MISMATCH");
    expect(
      (await attempt((r) => env(r, { causation_id: randomUUID() }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_MISMATCH");
    expect(
      (await attempt((r) => env(r, { actor_ref: randomUUID() }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_MISMATCH");
    expect(
      (await attempt((r) => env(r, { classification: "SECRET" }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_INVALID");
    expect(
      (await attempt((r) => env(r, { source_kind: "FUTURE_ADAPTER" }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_INVALID");
    expect(
      (await attempt((r) => env(r, { content_sha256: Buffer.alloc(16) })))
        .message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_INVALID");
    expect(
      (await attempt((r) => env(r, { content_byte_length: -1 }))).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_INVALID");
    expect(
      (
        await attempt((r) =>
          env(r, { claimed_source_reference: "https-like://x" }),
        )
      ).message,
    ).toBe("FB_U6_NESTED_U5_ENVELOPE_INVALID");
    expect(
      (await attempt((r) => env(r, { content_byte_length: 999 }, false)))
        .message,
    ).toBe("FB_U6_NESTED_U5_DIGEST_MISMATCH");
    expect(
      (
        await attempt(
          (r) => ({ ...r, request_digest: kit6.u6SyntheticDigest("forged") }),
          false,
        )
      ).message,
    ).toBe("FB_U6_REQUEST_DIGEST_MISMATCH");
    expect(
      (await attempt((r) => ({ ...r, tenant_id: randomUUID() }))).message,
    ).toBe("FB_U6_SCOPE_CONTEXT_MISMATCH");
    expect(
      (await attempt((r) => ({ ...r, cursor_partition_code: "lower-case" })))
        .message,
    ).toBe("FB_U6_REQUEST_INVALID");
    expect(
      (await attempt((r) => ({ ...r, source_sequence: -1 }))).message,
    ).toBe("FB_U6_REQUEST_INVALID");
    expect(await observationRows(s)).toBe(0);
    expect(await lineageRows(s)).toBe(0);
  });

  it("typed U5 DUPLICATE_SUCCESS advances once; typed U5 RESTRICTED/REJECTED records a restrictive observation without advance", async () => {
    const s = await seedM403Scenario(db.pool);
    // DUPLICATE_SUCCESS: the identical raw delivery was already captured directly by the U5 ingress runtime.
    await inScope(
      db.pool,
      "fb_ingress_runtime",
      asScope(s.scope),
      async (c, correlationId) =>
        callPort(
          c,
          `${IN}.capture_raw_ingress_v1`,
          `${IN}.fb_u5_raw_ingress_envelope_v1`,
          buildCaptureEnvelope(s.scope, correlationId, "u5-dup", {
            actor_ref: s.scope.principalId,
          }),
        ),
    );
    const dup = await verifyAndSubmit(db.pool, s, "u5-dup", 0, 1);
    expect(dup.row).toMatchObject({
      classification: "DUPLICATE_SUCCESS",
      reason_code: "CAPTURE_ALREADY_RECORDED",
      lineage_state: "RAW_RECORDED",
      cursor_next_sequence: "1",
      cursor_state: "ACTIVE",
    });
    // RESTRICTED: same delivery key, different content was captured first.
    await inScope(
      db.pool,
      "fb_ingress_runtime",
      asScope(s.scope),
      async (c, correlationId) =>
        callPort(
          c,
          `${IN}.capture_raw_ingress_v1`,
          `${IN}.fb_u5_raw_ingress_envelope_v1`,
          buildCaptureEnvelope(s.scope, correlationId, "u5-collision", {
            actor_ref: s.scope.principalId,
            content_sha256: kit6.u6SyntheticDigest("different-content"),
          }),
        ),
    );
    const before = await cursorOf(s);
    const restricted = await verifyAndSubmit(db.pool, s, "u5-collision", 1, 2);
    expect(restricted.row).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "SOURCE_DELIVERY_KEY_COLLISION",
      lineage_id: null,
      evidence_reference_id: null,
      lineage_state: null,
      cursor_next_sequence: "1",
      cursor_expected_version: "2",
      cursor_state: "ACTIVE",
    });
    expect(restricted.row.adapter_source_observation_id).not.toBeNull();
    expect(await cursorOf(s)).toEqual(before);
    expect(await audits(restricted.row.adapter_source_observation_id)).toBe(1);
    const restrictedState = (
      await db.pool.query(
        `SELECT observation_state, raw_ingress_reference_id, u5_capture_result_digest FROM ${AD}.adapter_source_observation
         WHERE adapter_source_observation_id = $1`,
        [restricted.row.adapter_source_observation_id],
      )
    ).rows[0];
    expect(restrictedState).toMatchObject({
      observation_state: "RESTRICTED",
      raw_ingress_reference_id: null,
    });
    expect(restrictedState.u5_capture_result_digest).toHaveLength(32);
    // Replay of the restricted submit reconstructs the identical typed reply.
    const replay = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope, restricted.request.correlation_id),
      async (c) => (await submitPort(c, restricted.request))[0]!,
    );
    expect(replay).toEqual(restricted.row);
    // REJECTED: the outer/nested idempotency key was already used by a different U5 capture.
    const t = await seedM403Scenario(db.pool);
    const usedKey = randomUUID();
    await inScope(
      db.pool,
      "fb_ingress_runtime",
      asScope(t.scope),
      async (c, correlationId) =>
        callPort(
          c,
          `${IN}.capture_raw_ingress_v1`,
          `${IN}.fb_u5_raw_ingress_envelope_v1`,
          buildCaptureEnvelope(t.scope, correlationId, "u5-key-a", {
            idempotency_key: usedKey,
          }),
        ),
    );
    const rejected = await verifyAndSubmit(db.pool, t, "u5-key-b", 0, 1, {
      overrides: { idempotency_key: usedKey },
    });
    expect(rejected.row).toMatchObject({
      classification: "REJECTED",
      reason_code: "IDEMPOTENCY_CONFLICT",
      cursor_next_sequence: "0",
      cursor_expected_version: "1",
      cursor_state: "UNINITIALIZED",
    });
    expect(await cursorOf(t)).toEqual({
      next_sequence: 0,
      expected_version: 1,
      cursor_state: "UNINITIALIZED",
    });
    // Disclosed limitation: the restricted observation holds that source_sequence (M402 unique constraint).
    const again = await verifyAndSubmit(db.pool, t, "u5-key-c", 0, 1);
    expect(again.row.reason_code).toBe("U6_SOURCE_OBSERVATION_COLLISION");
    // The local atomic path writes only SUBMITTED_TO_U5 or RESTRICTED; never UNKNOWN/CAPTURED/DUPLICATE/QUARANTINED.
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${AD}.adapter_source_observation WHERE observation_state NOT IN ('SUBMITTED_TO_U5','RESTRICTED')`,
      ),
    ).toBe(0);
  });

  it("a duplicate raw delivery through a fresh verification is a canonical collision (restrict, no advance)", async () => {
    const s = await seedM403Scenario(db.pool);
    await verifyAndSubmit(db.pool, s, "c-collision", 0, 1);
    const again = await verifyAndSubmit(db.pool, s, "c-collision", 1, 2);
    expect(again.row).toMatchObject({
      classification: "RESTRICTED",
      reason_code: "U6_SOURCE_OBSERVATION_COLLISION",
    });
    expect(await cursorOf(s)).toEqual({
      next_sequence: 1,
      expected_version: 2,
      cursor_state: "ACTIVE",
    });
    expect(await lineageRows(s)).toBe(1);
  });

  it("pre-commit fault and lock-timeout cancellation roll back U5 capture, observation, cursor and audit; retry succeeds", async () => {
    const s = await seedM403Scenario(db.pool);
    const { row: v } = await verifyInbound(
      db.pool,
      s,
      messageDigestFor(s, "f-fault"),
    );
    const request = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope),
      async (_c, correlationId) =>
        buildSubmit(s, correlationId, {
          label: "f-fault",
          verificationId: String(v.adapter_inbound_verification_id),
          verificationDigest: v.verification_record_digest as Buffer,
          sequence: 0,
          cursorVersion: 1,
        }),
    );
    const fault = await expectFailure(
      inScope(
        db.pool,
        ADAPTER_RUNTIME,
        asScope(s.scope, request.correlation_id),
        async (c) => {
          await c.query(
            "SELECT set_config('app.unit2_inject_audit_failure','true',true)",
          );
          return submitPort(c, request);
        },
      ),
    );
    expect(fault.message).toBe("FB_UNIT2_INJECTED_AUDIT_FAILURE");
    expect(await observationRows(s)).toBe(0);
    expect(await lineageRows(s)).toBe(0);
    expect(await cursorOf(s)).toEqual({
      next_sequence: 0,
      expected_version: 1,
      cursor_state: "UNINITIALIZED",
    });
    // Cancellation: a competing holder of the cursor lock forces a lock timeout before any write.
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [
          `u6-adapter-cursor|${s.connection.providerConnectionId}|${s.cursor.cursorId}|${s.cursor.partition}`,
        ],
      );
      const cancelled = await expectFailure(
        inScope(
          db.pool,
          ADAPTER_RUNTIME,
          asScope(s.scope, request.correlation_id),
          async (c) => {
            await c.query("SET LOCAL lock_timeout = '300ms'");
            return submitPort(c, request);
          },
        ),
      );
      expect(cancelled.code).toBe("55P03");
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect(await observationRows(s)).toBe(0);
    expect(await lineageRows(s)).toBe(0);
    const retried = await inScope(
      db.pool,
      ADAPTER_RUNTIME,
      asScope(s.scope, request.correlation_id),
      async (c) => (await submitPort(c, request))[0]!,
    );
    expect(retried.classification).toBe("SUCCESS");
    expect(await observationRows(s)).toBe(1);
    expect(await lineageRows(s)).toBe(1);
    expect(await audits(retried.adapter_source_observation_id)).toBe(1);
  });

  it("the M403 acknowledgement check rejects an incomplete SUBMITTED_TO_U5 row even for the table owner", async () => {
    const s = await seedM403Scenario(db.pool);
    const { row: v } = await verifyInbound(
      db.pool,
      s,
      messageDigestFor(s, "a-ack"),
    );
    const verificationId = String(v.adapter_inbound_verification_id);
    const failure = await expectFailure(
      insertUnacknowledgedObservation(
        db.pool,
        s,
        verificationId,
        "SUBMITTED_TO_U5",
      ),
    );
    expect(failure.message).toMatch(
      /adapter_source_observation_m403_u5_ack_ck/,
    );
    // M402's accepted state check still refuses UNKNOWN (the local atomic path never needs it).
    const unknownState = await expectFailure(
      insertUnacknowledgedObservation(db.pool, s, verificationId, "UNKNOWN"),
    );
    expect(unknownState.message).toMatch(
      /adapter_source_observation_observation_state_check/,
    );
  });

  it("the adapter runtime reaches only its two ports: no relation, U5, crosswalk or other U6/U4 port", async () => {
    const s = await seedM403Scenario(db.pool);
    const denied = async (sql: string) =>
      (
        await expectFailure(
          inScope(db.pool, ADAPTER_RUNTIME, asScope(s.scope), (c) =>
            c.query(sql),
          ),
        )
      ).message;
    for (const relation of [
      "adapter_read_cursor",
      "adapter_inbound_verification",
      "adapter_source_observation",
      "adapter_mapping_revision",
      "provider_entity_crosswalk",
      "adapter_registry",
    ])
      expect(await denied(`SELECT 1 FROM ${AD}.${relation}`)).toMatch(
        /permission denied/,
      );
    expect(await denied(M403_DIRECT_DML_PROBES.cursorAdvance)).toMatch(
      /permission denied/,
    );
    expect(await denied(`SELECT 1 FROM ${IN}.ingress_lineage`)).toMatch(
      /permission denied/,
    );
    expect(
      await denied(
        `SELECT 1 FROM freebyrd_provider_capability_health.reconciliation_readback`,
      ),
    ).toMatch(/permission denied/);
    for (const fn of [
      `${AD}.register_provider_crosswalk_v1(NULL::${AD}.fb_u6_provider_crosswalk_registration_request_v1)`,
      `${AD}.read_provider_entity_crosswalk_binding_v1(NULL::${AD}.fb_u6_provider_entity_crosswalk_binding_read_request_v1)`,
      `${AD}.read_adapter_registry_fact_v1(NULL::${AD}.fb_u6_adapter_registry_fact_read_request_v1)`,
      `${IN}.capture_raw_ingress_v1(NULL::${IN}.fb_u5_raw_ingress_envelope_v1)`,
      `${IN}.publish_canonical_event_v1(NULL)`,
      `freebyrd_provider_capability_health.record_reconciliation_readback_v1(NULL)`,
      `freebyrd_provider_capability_health.read_u4_restrictive_capability_fact_v1(NULL)`,
    ])
      expect(await denied(`SELECT * FROM ${fn}`)).toMatch(/permission denied/);
    expect(LOCAL_ADAPTER).toBe(
      kit6.U6_FIXTURE_ADAPTERS.LOCAL_SYNTHETIC_READ_ADAPTER,
    );
  });
});
