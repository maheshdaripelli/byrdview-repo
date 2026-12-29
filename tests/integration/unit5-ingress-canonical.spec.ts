import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  AD,
  armPublicationFault,
  buildNormalization,
  callPort,
  capture,
  captureAndNormalize,
  count,
  deliveryStatus,
  EV,
  expectFailure,
  IN,
  inScope,
  asScope,
  normalize,
  readDisposition,
  registerCrosswalk,
  replayDelivery,
  replayNormalization,
  revokeAdapterMapping,
  revokeConnection,
  seedScenario,
  startU5Database,
  subscribeDelivery,
  type U5Database,
  type U5Scenario,
} from "../fixtures/unit5/harness.js";
import * as ingress from "../../packages/modules/event-ingress-normalization/src/unit5/index.js";
import * as evidence from "../../packages/modules/evidence-audit/src/unit5/index.js";
import {
  unit5 as kit5,
  unit6 as kit6,
} from "../../packages/testkit/src/index.js";

let db: U5Database;
let scenario: U5Scenario;

beforeAll(async () => {
  db = await startU5Database("unit5-ingress-canonical");
  scenario = await seedScenario(db.pool);
}, 600_000);
afterAll(async () => {
  await db?.pool.end();
  await db?.container.stop();
});

describe("U5 raw-first capture (§11 items 1-3)", () => {
  it("records one opaque evidence reference and one RAW_RECORDED lineage atomically, with one audit append", async () => {
    const auditBefore = await count(
      db.pool,
      `SELECT 1 FROM ${EV}.audit_event WHERE event_type='U5_RAW_INGRESS_CAPTURED'`,
    );
    const { row, envelope } = await capture(
      db.pool,
      scenario.scope,
      "raw-first",
    );
    expect(row.classification).toBe("SUCCESS");
    expect(row.lineage_state).toBe("RAW_RECORDED");
    const lineage = await db.pool.query(
      `SELECT * FROM ${IN}.ingress_lineage WHERE lineage_id=$1`,
      [row.lineage_id],
    );
    expect(lineage.rows).toHaveLength(1);
    expect(lineage.rows[0].current_state).toBe("RAW_RECORDED");
    const ref = await db.pool.query(
      `SELECT * FROM ${EV}.raw_evidence_reference WHERE evidence_reference_id=$1`,
      [row.evidence_reference_id],
    );
    expect(ref.rows).toHaveLength(1);
    expect(ref.rows[0].opaque_storage_reference).toBe(
      envelope.opaque_storage_reference,
    );
    expect(
      evidence
        .evidenceReferenceDigest(String(row.evidence_reference_id), {
          ...envelope,
          classification: envelope.classification,
        })
        .equals(row.evidence_reference_digest as Buffer),
    ).toBe(true);
    // No parse/crosswalk/canonical artefact exists before normalization.
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${IN}.ingress_scope_resolution WHERE lineage_id=$1`,
        [row.lineage_id],
      ),
    ).toBe(0);
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_event_envelope WHERE lineage_id=$1`,
        [row.lineage_id],
      ),
    ).toBe(0);
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${EV}.audit_event WHERE event_type='U5_RAW_INGRESS_CAPTURED'`,
      ),
    ).toBe(auditBefore + 1);
  });

  it("pre-scope raw rows carry no tenant/location column or FK and no guessed scope", async () => {
    for (const table of [
      "freebyrd_evidence_audit.raw_evidence_reference",
      `${IN}.ingress_lineage`,
    ]) {
      const cols = await db.pool.query(
        "SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped",
        [table],
      );
      const names = cols.rows.map((r) => r.attname);
      expect(names).not.toContain("tenant_id");
      expect(names).not.toContain("location_id");
      const fks = await db.pool.query(
        "SELECT confrelid::regclass::text AS target FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f'",
        [table],
      );
      for (const fk of fks.rows)
        expect(String(fk.target)).not.toMatch(/tenant|location|principal/);
    }
  });

  it("same delivery and digest is DUPLICATE_SUCCESS; changed evidence under the same delivery key is restricted", async () => {
    const first = await capture(db.pool, scenario.scope, "idem");
    const replay = await inScope(
      db.pool,
      "fb_ingress_runtime",
      asScope(scenario.scope, first.envelope.correlation_id),
      async (c) =>
        (
          await callPort(
            c,
            `${IN}.capture_raw_ingress_v1`,
            `${IN}.fb_u5_raw_ingress_envelope_v1`,
            first.envelope,
          )
        )[0]!,
    );
    expect(replay.classification).toBe("DUPLICATE_SUCCESS");
    expect(replay.lineage_id).toBe(first.row.lineage_id);
    const changed = await capture(db.pool, scenario.scope, "idem", {
      content_sha256: kit5.syntheticDigest("different-content"),
    });
    expect(changed.row.classification).toBe("RESTRICTED");
    expect(changed.row.reason_code).toBe("SOURCE_DELIVERY_KEY_COLLISION");
    expect(changed.row.lineage_id).toBeNull();
  });

  it("FUTURE_ADAPTER source and PUBLIC raw classification are restrictive and write nothing", async () => {
    const before = await count(db.pool, `SELECT 1 FROM ${IN}.ingress_lineage`);
    const future = await capture(db.pool, scenario.scope, "future", {
      source_kind: "FUTURE_ADAPTER",
    });
    expect(future.row.classification).toBe("RESTRICTED");
    expect(future.row.reason_code).toBe("SOURCE_KIND_NOT_EXECUTABLE");
    const pub = await capture(db.pool, scenario.scope, "public", {
      classification: "PUBLIC",
    });
    expect(pub.row.classification).toBe("RESTRICTED");
    expect(pub.row.reason_code).toBe("RAW_EVIDENCE_PUBLIC_PROHIBITED");
    expect(await count(db.pool, `SELECT 1 FROM ${IN}.ingress_lineage`)).toBe(
      before,
    );
  });

  it("a forged request digest or a raw URI as claimed reference is rejected with no write", async () => {
    await expect(
      capture(db.pool, scenario.scope, "forged", {
        request_digest: kit5.syntheticDigest("forged"),
      }),
    ).rejects.toThrow(/FB_U5_REQUEST_DIGEST_MISMATCH/);
    await expect(
      capture(db.pool, scenario.scope, "uri", {
        claimed_source_reference: "https://example.invalid/x",
      }),
    ).rejects.toThrow(/FB_U5_CAPTURE_REQUEST_INVALID/);
  });
});

describe("U5 scoped canonicalization through the U6 M402 binding read (§11 items 4-7)", () => {
  it("canonicalizes one envelope and an ordered fact set, then publishes under U5 ownership", async () => {
    const { lineage, normalized } = await captureAndNormalize(
      db.pool,
      scenario,
      "canon-1",
    );
    expect(normalized.row.classification).toBe("SUCCESS");
    expect(normalized.row.lineage_state).toBe("PUBLICATION_REQUESTED");
    expect(normalized.row.publication_state).toBe("PUBLICATION_REQUESTED");
    const event = (
      await db.pool.query(
        `SELECT * FROM ${IN}.canonical_event_envelope WHERE lineage_id=$1`,
        [lineage.lineageId],
      )
    ).rows;
    expect(event).toHaveLength(1);
    expect(
      (event[0].canonical_event_digest as Buffer).equals(
        normalized.request.canonical_event_digest,
      ),
    ).toBe(true);
    expect(
      (event[0].canonical_payload_digest as Buffer).equals(
        normalized.request.canonical_payload_digest,
      ),
    ).toBe(true);
    const facts = (
      await db.pool.query(
        `SELECT * FROM ${IN}.canonical_event_fact WHERE canonical_event_id=$1 ORDER BY fact_ordinal`,
        [event[0].canonical_event_id],
      )
    ).rows;
    expect(facts.map((f) => f.field_code)).toEqual([
      "OBSERVED_COUNT",
      "OBSERVED_LABEL",
      "OBSERVED_AMOUNT",
      "OBSERVED_FLAG",
    ]);
    for (const [i, f] of facts.entries())
      expect(
        (f.fact_digest as Buffer).equals(
          ingress.canonicalFactDigest(normalized.request.facts[i]!),
        ),
      ).toBe(true);
    const log = (
      await db.pool.query(
        `SELECT * FROM ${IN}.canonical_publication_log WHERE canonical_event_id=$1`,
        [event[0].canonical_event_id],
      )
    ).rows;
    expect(log).toHaveLength(1);
    const snapshot = await count(
      db.pool,
      `SELECT 1 FROM ${IN}.ingress_scope_binding_snapshot WHERE lineage_id=$1`,
      [lineage.lineageId],
    );
    expect(snapshot).toBe(1);
    // U5-S02: scoped rows carry the scope-spine FK and equal the transaction context.
    expect(event[0].tenant_id).toBe(scenario.scope.tenantId);
    expect(event[0].location_id).toBe(scenario.scope.locationId);
  });

  it("same idempotency key and digest replays DUPLICATE_SUCCESS without a second event", async () => {
    const { lineage, normalized } = await captureAndNormalize(
      db.pool,
      scenario,
      "canon-replay",
    );
    const replay = await replayNormalization(
      db.pool,
      scenario.scope,
      normalized.request,
    );
    expect(replay.classification).toBe("DUPLICATE_SUCCESS");
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_event_envelope WHERE lineage_id=$1`,
        [lineage.lineageId],
      ),
    ).toBe(1);
  });

  it("a second lineage with the same parsed source reference and scope is DUPLICATE of the survivor (never merged)", async () => {
    const first = await captureAndNormalize(db.pool, scenario, "dedup-a", {
      parsed_source_reference_hash: kit5.syntheticDigest("shared-source-ref"),
    });
    const second = await captureAndNormalize(db.pool, scenario, "dedup-b", {
      parsed_source_reference_hash: kit5.syntheticDigest("shared-source-ref"),
    });
    expect(second.normalized.row.lineage_state).toBe("DUPLICATE");
    expect(second.normalized.row.surviving_lineage_id).toBe(
      first.lineage.lineageId,
    );
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_event_envelope WHERE lineage_id=$1`,
        [second.lineage.lineageId],
      ),
    ).toBe(0);
  });

  const restrictive: Array<
    [string, (s: U5Scenario) => Promise<Record<string, unknown>>, string]
  > = [
    [
      "unknown crosswalk key",
      async (s) =>
        (
          await captureAndNormalize(
            db.pool,
            {
              ...s,
              crosswalk: {
                ...s.crosswalk,
                externalKeyHash: kit6.syntheticExternalKeyHash(randomUUID()),
              },
            },
            "q-missing",
          )
        ).normalized.row,
      "U6_BINDING_UNKNOWN",
    ],
    [
      "canonical object collision",
      async (s) =>
        (
          await captureAndNormalize(db.pool, s, "q-collision", {
            canonical_object_id: randomUUID(),
          })
        ).normalized.row,
      "U6_BINDING_UNKNOWN",
    ],
    [
      "classification TBD",
      async (s) =>
        (
          await captureAndNormalize(db.pool, s, "q-tbd", {
            classification: "TBD",
          })
        ).normalized.row,
      "CLASSIFICATION_TBD",
    ],
    [
      "fact set mismatch",
      async (s) => {
        const facts = (await import("../fixtures/unit5/harness.js"))
          .syntheticFacts("q-facts")
          .slice(0, 3);
        return (await captureAndNormalize(db.pool, s, "q-facts", { facts }))
          .normalized.row;
      },
      "FACT_SET_MISMATCH",
    ],
  ];
  for (const [name, run, reason] of restrictive)
    it(`quarantines with zero canonical event on ${name}`, async () => {
      const before = await count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_event_envelope`,
      );
      const row = await run(scenario);
      expect(row.classification).toBe("RESTRICTED");
      expect(row.lineage_state).toBe("QUARANTINED");
      expect(row.reason_code).toBe(reason);
      expect(
        await count(db.pool, `SELECT 1 FROM ${IN}.canonical_event_envelope`),
      ).toBe(before);
      expect(
        await count(
          db.pool,
          `SELECT 1 FROM ${IN}.ingress_quarantine q JOIN ${IN}.ingress_lineage l USING (lineage_id) WHERE l.lineage_id=$1`,
          [row.lineage_id],
        ),
      ).toBe(1);
    });

  it("a cross-scope binding (crosswalk registered for another tenant) restricts", async () => {
    const other = await seedScenario(db.pool);
    const { normalized } = await captureAndNormalize(
      db.pool,
      { ...scenario, connection: other.connection },
      "q-cross-scope",
    );
    expect(normalized.row.lineage_state).toBe("QUARANTINED");
    expect(normalized.row.reason_code).toBe("U6_BINDING_UNKNOWN");
  });

  it("a revoked adapter mapping revision restricts (REVOKED binding)", async () => {
    const s = await seedScenario(db.pool);
    await revokeAdapterMapping(db.pool, s.scope, s.connection, s.mapping);
    const { normalized } = await captureAndNormalize(
      db.pool,
      s,
      "q-mapping-revoked",
    );
    expect(normalized.row.reason_code).toBe("U6_BINDING_REVOKED");
    expect(normalized.row.lineage_state).toBe("QUARANTINED");
  });

  it("a revoked provider connection restricts; the binding is never ACTIVE after revocation", async () => {
    const s = await seedScenario(db.pool);
    const revoked = await revokeConnection(db.pool, s.scope, s.connection);
    expect(revoked.classification).toBe("SUCCESS");
    const { normalized } = await captureAndNormalize(
      db.pool,
      s,
      "q-connection-revoked",
    );
    expect(normalized.row.reason_code).toBe("U6_BINDING_REVOKED");
    // Crosswalk registration also fails closed after revocation.
    await expect(
      registerCrosswalk(
        db.pool,
        s.scope,
        { ...s.connection, connectionVersion: 2 },
        s.mapping,
        {
          ...s.crosswalk,
          externalKeyHash: kit6.syntheticExternalKeyHash(randomUUID()),
        },
      ),
    ).rejects.toThrow(/U6_PROVIDER_CONNECTION_REVOKED/);
  });

  it("a location-scoped scenario canonicalizes with the location scope-spine key", async () => {
    const s = await seedScenario(db.pool, true);
    const { lineage, normalized } = await captureAndNormalize(
      db.pool,
      s,
      "loc-1",
    );
    expect(normalized.row.classification).toBe("SUCCESS");
    const event = (
      await db.pool.query(
        `SELECT * FROM ${IN}.canonical_event_envelope WHERE lineage_id=$1`,
        [lineage.lineageId],
      )
    ).rows[0];
    expect(event.location_id).toBe(s.scope.locationId);
    expect(event.scope_kind).toBe("LOCATION");
  });

  it("does not touch U4 ledger/outbox or U6 tables from U5 canonical delivery", async () => {
    const outbox = await count(
      db.pool,
      "SELECT 1 FROM freebyrd_action_ledger_delivery.canonical_event_outbox",
    );
    await captureAndNormalize(db.pool, scenario, "no-u4");
    expect(
      await count(
        db.pool,
        "SELECT 1 FROM freebyrd_action_ledger_delivery.canonical_event_outbox",
      ),
    ).toBe(outbox);
    expect(
      await count(db.pool, `SELECT 1 FROM ${AD}.adapter_source_observation`),
    ).toBe(0);
    expect(
      await count(db.pool, `SELECT 1 FROM ${AD}.adapter_read_cursor`),
    ).toBe(0);
  });
});

describe("U5 publication uncertainty and reconciliation (§11 items 8, 9, 16)", () => {
  it("D3 fault after durable publication yields PUBLICATION_UNCONFIRMED; same key reconciles after a pool restart with no second event", async () => {
    const captured = await capture(db.pool, scenario.scope, "fault-1");
    const lineage = {
      lineageId: String(captured.row.lineage_id),
      stateVersion: 1,
      contentSha256: captured.envelope.content_sha256,
    };
    const request = buildNormalization(
      scenario,
      randomUUID(),
      lineage,
      "fault-1",
    );
    const fixtureId = await armPublicationFault(
      db.pool,
      scenario.scope,
      lineage.lineageId,
      request.idempotency_key,
      request.request_digest,
    );
    const first = await replayNormalization(db.pool, scenario.scope, request);
    expect(first.classification).toBe("UNKNOWN_TARGET_OUTCOME");
    expect(first.lineage_state).toBe("PUBLICATION_UNCONFIRMED");
    expect(first.reason_code).toBe("PUBLICATION_ACK_UNCONFIRMED");
    const fixture = (
      await db.pool.query(
        `SELECT * FROM ${IN}.publication_fault_fixture WHERE publication_fault_fixture_id=$1`,
        [fixtureId],
      )
    ).rows[0];
    expect(fixture.consumption_count).toBe(1);
    const logCount = () =>
      count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_publication_log l JOIN ${IN}.canonical_event_envelope e USING (canonical_event_id) WHERE e.lineage_id=$1`,
        [lineage.lineageId],
      );
    expect(await logCount()).toBe(1);
    const sequenceBefore = (
      await db.pool.query(
        `SELECT last_source_sequence, checkpoint_version FROM ${IN}.canonical_producer_checkpoint WHERE tenant_id=$1`,
        [scenario.scope.tenantId],
      )
    ).rows[0];
    // Restart: a brand-new pool/client re-enters with the identical key and digest.
    const restarted = new Pool({
      connectionString: db.container.getConnectionUri(),
      max: 2,
    });
    try {
      const second = await replayNormalization(
        restarted,
        scenario.scope,
        request,
      );
      expect(second.lineage_state).toBe("PUBLICATION_REQUESTED");
      expect(second.reason_code).toBe("PUBLICATION_RECONCILED");
      const third = await replayNormalization(
        restarted,
        scenario.scope,
        request,
      );
      expect(third.classification).toBe("DUPLICATE_SUCCESS");
    } finally {
      await restarted.end();
    }
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_event_envelope WHERE lineage_id=$1`,
        [lineage.lineageId],
      ),
    ).toBe(1);
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_event_fact f JOIN ${IN}.canonical_event_envelope e USING (canonical_event_id) WHERE e.lineage_id=$1`,
        [lineage.lineageId],
      ),
    ).toBe(4);
    expect(await logCount()).toBe(1);
    const sequenceAfter = (
      await db.pool.query(
        `SELECT last_source_sequence, checkpoint_version FROM ${IN}.canonical_producer_checkpoint WHERE tenant_id=$1`,
        [scenario.scope.tenantId],
      )
    ).rows[0];
    expect(sequenceAfter).toEqual(sequenceBefore);
    const attempts = (
      await db.pool.query(
        `SELECT a.outcome FROM ${IN}.canonical_event_publication_attempt a JOIN ${IN}.canonical_event_publication_request r USING (publication_request_id) WHERE r.lineage_id=$1 ORDER BY attempt_no`,
        [lineage.lineageId],
      )
    ).rows.map((r) => r.outcome);
    expect(attempts).toEqual(["UNKNOWN", "DUPLICATE_SUCCESS"]);
    // Same key with a changed request digest is IDEMPOTENCY_CONFLICT, never recovery.
    const changed = buildNormalization(
      scenario,
      request.correlation_id,
      lineage,
      "fault-1",
      {
        provenance_digest: kit5.syntheticDigest("changed-provenance"),
        idempotency_key: request.idempotency_key,
      },
    );
    const conflict = await replayNormalization(
      db.pool,
      scenario.scope,
      changed,
    );
    expect(conflict.classification).toBe("REJECTED");
    expect(conflict.reason_code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("D3 fixture cannot be armed, read or mutated by any runtime or by the ingress definer directly", async () => {
    const { lineage, normalized } = await captureAndNormalize(
      db.pool,
      scenario,
      "fault-acl",
    );
    for (const role of [
      "fb_ingress_runtime",
      "fb_event_ingress_query_runtime",
      "fb_provider_adapter_runtime",
    ])
      expect(
        (
          await expectFailure(
            inScope(db.pool, role, asScope(scenario.scope), (c) =>
              c.query(`SELECT 1 FROM ${IN}.publication_fault_fixture`),
            ),
          )
        ).code,
      ).toBe("42501");
    const arm = await expectFailure(
      inScope(
        db.pool,
        "fb_event_ingress_normalization_definer",
        asScope(scenario.scope),
        (c) =>
          c.query(
            `INSERT INTO ${IN}.publication_fault_fixture(publication_fault_fixture_id, lineage_id, origin_idempotency_key, origin_request_digest, fault_phase, fixture_digest) VALUES ($1,$2,$3,$4,'AFTER_DURABLE_PUBLICATION_BEFORE_ACK',$5)`,
            [
              randomUUID(),
              lineage.lineageId,
              normalized.request.idempotency_key,
              normalized.request.request_digest,
              kit5.syntheticDigest("x"),
            ],
          ),
      ),
    );
    expect(arm.code).toBe("42501");
  });

  it("an aborted normalization transaction leaves no partial canonical artefact", async () => {
    const captured = await capture(db.pool, scenario.scope, "abort-1");
    const lineage = {
      lineageId: String(captured.row.lineage_id),
      stateVersion: 1,
      contentSha256: captured.envelope.content_sha256,
    };
    await inScope(
      db.pool,
      "fb_ingress_runtime",
      asScope(scenario.scope),
      async (c, correlationId) => {
        const request = buildNormalization(
          scenario,
          correlationId,
          lineage,
          "abort-1",
        );
        await c.query(
          `SELECT * FROM ${IN}.resolve_and_normalize_ingress_v1(jsonb_populate_record(NULL::${IN}.fb_u5_ingress_normalization_request_v1, $1::jsonb))`,
          [
            JSON.stringify(
              (await import("../fixtures/unit5/harness.js")).toRecordJson(
                request,
              ),
            ),
          ],
        );
      },
      false,
    );
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${IN}.canonical_event_envelope WHERE lineage_id=$1`,
        [lineage.lineageId],
      ),
    ).toBe(0);
    const state = (
      await db.pool.query(
        `SELECT current_state FROM ${IN}.ingress_lineage WHERE lineage_id=$1`,
        [lineage.lineageId],
      )
    ).rows[0];
    expect(state.current_state).toBe("RAW_RECORDED");
    const retried = await normalize(db.pool, scenario, lineage, "abort-1");
    expect(retried.row.classification).toBe("SUCCESS");
  });

  it("delivery subscription/status/replay are U5-owned, contiguous and redacted", async () => {
    const s = await seedScenario(db.pool);
    await captureAndNormalize(db.pool, s, "deliver-1");
    await captureAndNormalize(db.pool, s, "deliver-2");
    const sub = await subscribeDelivery(db.pool, s.scope, {
      max_classification: "INTERNAL",
    });
    expect(sub.classification).toBe("SUCCESS");
    const status = await deliveryStatus(
      db.pool,
      s.scope,
      String(sub.subscription_id),
    );
    expect(status.source_sequence).toBe("2");
    const rows = await replayDelivery(
      db.pool,
      s.scope,
      String(sub.subscription_id),
    );
    expect(rows.map((r) => r.source_sequence)).toEqual(["1", "2"]);
    for (const r of rows) {
      expect(Object.keys(r)).toEqual([
        ...ingress.U5_CANONICAL_DELIVERY_V1_FIELDS,
      ]);
      const serialized = JSON.stringify(r);
      for (const sentinel of kit5.U5_LEAK_SENTINELS)
        expect(serialized).not.toContain(sentinel);
    }
    // INTERNAL subscription never receives the CONFIDENTIAL fact.
    expect(String(rows[0]!.facts)).not.toContain("OBSERVED_AMOUNT");
    const ahead = await replayDelivery(
      db.pool,
      s.scope,
      String(sub.subscription_id),
      5,
    );
    expect(ahead[0]!.delivery_status).toBe("GAP");
  });
});

describe("U5 redacted disposition read and evidence-access audit (§11 item 10, annex §3 item 4)", () => {
  it("a permitted read appends exactly one RECORDED access row and discloses no raw content or locator", async () => {
    const { lineage, captured } = await captureAndNormalize(
      db.pool,
      scenario,
      "read-1",
    );
    const before = await count(
      db.pool,
      `SELECT 1 FROM ${EV}.evidence_access_audit WHERE evidence_reference_id=$1`,
      [captured.row.evidence_reference_id],
    );
    const row = await readDisposition(
      db.pool,
      scenario.scope,
      lineage.lineageId,
    );
    expect(row.classification).toBe("SUCCESS");
    expect(row.access_result).toBe("RECORDED");
    expect(row.lineage_state).toBe("PUBLICATION_REQUESTED");
    const serialized = JSON.stringify(row);
    for (const sentinel of kit5.U5_LEAK_SENTINELS)
      expect(serialized).not.toContain(sentinel);
    expect(Object.keys(row)).not.toContain("opaque_storage_reference");
    expect(
      await count(
        db.pool,
        `SELECT 1 FROM ${EV}.evidence_access_audit WHERE evidence_reference_id=$1`,
        [captured.row.evidence_reference_id],
      ),
    ).toBe(before + 1);
  });

  it("a denied read (wrong purpose, wrong profile, or unverified scope) appends exactly one DENIED row", async () => {
    const { lineage, captured } = await captureAndNormalize(
      db.pool,
      scenario,
      "read-2",
    );
    const ref = captured.row.evidence_reference_id;
    const wrongPurpose = await readDisposition(
      db.pool,
      scenario.scope,
      lineage.lineageId,
      { purpose_code: "U5_SYNTHETIC_EVIDENCE_AUDIT_TEST" },
    );
    expect(wrongPurpose.access_result).toBe("DENIED");
    expect(wrongPurpose.reason_code).toBe("PURPOSE_NOT_PERMITTED");
    expect(wrongPurpose.lineage_state).toBeNull();
    const wrongProfile = await readDisposition(
      db.pool,
      scenario.scope,
      lineage.lineageId,
      { permitted_redaction_profile_version: "OTHER_PROFILE" },
    );
    expect(wrongProfile.reason_code).toBe("REDACTION_PROFILE_MISMATCH");
    const other = await seedScenario(db.pool);
    const crossScope = await readDisposition(
      db.pool,
      other.scope,
      lineage.lineageId,
    );
    expect(crossScope.access_result).toBe("DENIED");
    expect(crossScope.reason_code).toBe("SCOPE_NOT_VERIFIED");
    const rows = (
      await db.pool.query(
        `SELECT access_result FROM ${EV}.evidence_access_audit WHERE evidence_reference_id=$1`,
        [ref],
      )
    ).rows;
    expect(rows.map((r) => r.access_result).sort()).toEqual([
      "DENIED",
      "DENIED",
      "DENIED",
    ]);
  });

  it("the access-audit runtime can record but never release RAW_CONTENT", async () => {
    const { captured } = await captureAndNormalize(db.pool, scenario, "read-3");
    const row = await inScope(
      db.pool,
      "fb_evidence_access_audit_runtime",
      asScope(scenario.scope),
      async (c, correlationId) => {
        const unsigned = {
          contract_name: "freebyrd.u5.evidence-access",
          contract_version: "1",
          request_id: randomUUID(),
          idempotency_key: randomUUID(),
          tenant_id: scenario.scope.tenantId,
          location_id: scenario.scope.locationId,
          scope_kind: scenario.scope.scopeKind,
          principal_ref: scenario.scope.principalId,
          actor_ref: null,
          correlation_id: correlationId,
          causation_id: null,
          evidence_reference_id: String(captured.row.evidence_reference_id),
          purpose_code: "U5_SYNTHETIC_EVIDENCE_AUDIT_TEST",
          requested_redaction_profile_version:
            kit5.U5_SYNTHETIC_REDACTION_PROFILE,
          requested_disclosure: "RAW_CONTENT" as const,
          access_result: "RECORDED" as const,
          reason_code: "SYNTHETIC_RAW_REQUEST",
        };
        const request = {
          ...unsigned,
          request_digest: evidence.evidenceAccessDigest(unsigned),
        };
        const { callPort } = await import("../fixtures/unit5/harness.js");
        return (
          await callPort(
            c,
            `${EV}.record_evidence_access_v1`,
            `${EV}.fb_u5_evidence_access_request_v1`,
            request,
          )
        )[0]!;
      },
    );
    expect(row.access_result).toBe("DENIED");
    expect(row.reason_code).toBe("RAW_CONTENT_NEVER_RELEASED");
    expect(Object.keys(row).sort()).toEqual([
      "access_result",
      "classification",
      "evidence_access_audit_id",
      "reason_code",
      "recorded_at_utc",
      "request_id",
    ]);
  });
});
