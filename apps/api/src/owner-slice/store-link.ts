import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import {
  asAdministrator,
  asBuffer,
  asRole,
  callPort,
  canonicalDigest,
  syntheticDigest,
} from "./port-session.js";
import {
  buildCameraUnitRequest,
  buildCameraVerification,
  type CameraConnection,
} from "./unit-port.js";

const ADAPTER = "b6000000-0000-4000-8000-000000000002";
const FAMILY = "LOCAL_SYNTHETIC_FAMILY";
const SOURCE_SCHEMA = "u5.synthetic.source/1";
const CANONICAL = {
  name: "freebyrd.u5.synthetic-canonical-event",
  version: "1",
  eventType: "SYNTHETIC_OBSERVATION",
};
const FACTS = [
  ["OBSERVED_COUNT", "INTEGER", "INTERNAL"],
  ["OBSERVED_LABEL", "TEXT", "INTERNAL"],
  ["OBSERVED_AMOUNT", "NUMERIC", "CONFIDENTIAL"],
  ["OBSERVED_FLAG", "BOOLEAN", "PUBLIC"],
] as const;

export type StoreScope = {
  tenantId: string;
  principalId: string;
  locationId: string;
};

const uuid = (value: string | null) =>
  value === null ? null : value.toLowerCase();
const hex = (value: Buffer | null) =>
  value === null ? null : value.toString("hex");
const fixtureRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../tests/fixtures",
);
const fixtureText = new Map<string, Promise<string>>();

function deskFixture(unit: "unit6" | "unit7", file: string) {
  const key = `${unit}/${file}`;
  const pending =
    fixtureText.get(key) ?? readFile(join(fixtureRoot, unit, file), "utf8");
  fixtureText.set(key, pending);
  return pending;
}

function registrationDigest(input: {
  tenantId: string;
  locationId: string;
  principalId: string;
  configuration: Buffer;
  absence: Buffer;
}) {
  return canonicalDigest("freebyrd.u6.provider-connection-registration/1|", [
    uuid(input.tenantId),
    uuid(input.locationId),
    "LOCATION",
    uuid(input.principalId),
    null,
    uuid(ADAPTER),
    FAMILY,
    "LOCAL_SYNTHETIC",
    hex(input.configuration),
    null,
    hex(input.absence),
  ]);
}

function absenceDigest(tenantId: string, locationId: string) {
  return canonicalDigest("freebyrd.u6.connection-absence/1|", [
    uuid(tenantId),
    uuid(locationId),
    FAMILY,
  ]);
}

export async function ensureStoreLinks(pool: Pool) {
  const missing = await pool.query<{
    tenant_id: string;
    location_id: string;
    principal_id: string;
  }>(
    `SELECT sp.tenant_id, sp.location_id, a.principal_id
       FROM freebyrd_tenant_location.store_profile sp
       JOIN freebyrd_identity_scope.principal_scope ps
         ON ps.tenant_id = sp.tenant_id
        AND ps.location_id = sp.location_id
        AND ps.scope_kind = 'LOCATION'
        AND ps.lifecycle_status = 'ACTIVE'
       JOIN freebyrd_identity_scope.account a
         ON a.tenant_id = ps.tenant_id
        AND a.principal_id = ps.principal_id
        AND a.account_kind = 'OPERATOR'
       LEFT JOIN byrdview.camera_binding b ON b.location_id = sp.location_id
      WHERE b.location_id IS NULL`,
  );
  for (const row of missing.rows) {
    await linkStore(pool, {
      tenantId: row.tenant_id,
      principalId: row.principal_id,
      locationId: row.location_id,
    });
  }
  return missing.rowCount ?? 0;
}

export async function linkStore(pool: Pool, scope: StoreScope) {
  const configuration = syntheticDigest(
    "freebyrd.u6.synthetic|",
    `config|${scope.tenantId}`,
  );
  const absence = absenceDigest(scope.tenantId, scope.locationId);
  const requestId = randomUUID();
  const registered = await asRole(
    pool,
    "fb_provider_capability_setup_runtime",
    scope,
    async (client, correlationId) => {
      const request = {
        contract_name: "freebyrd.u6.provider-connection-registration",
        contract_version: "1",
        request_id: requestId,
        idempotency_key: randomUUID(),
        tenant_id: scope.tenantId,
        location_id: scope.locationId,
        scope_kind: "LOCATION",
        principal_ref: scope.principalId,
        actor_ref: null,
        correlation_id: correlationId,
        causation_id: null,
        adapter_registry_id: ADAPTER,
        provider_family_code: FAMILY,
        connection_kind: "LOCAL_SYNTHETIC",
        configuration_input_digest: configuration,
        credential_reference_id: null,
        expected_absence_digest: absence,
        request_digest: registrationDigest({
          tenantId: scope.tenantId,
          locationId: scope.locationId,
          principalId: scope.principalId,
          configuration,
          absence,
        }),
      };
      return (
        await callPort(
          client,
          "freebyrd_provider_capability_health.register_provider_connection_v1",
          "freebyrd_provider_capability_health.fb_u6_provider_connection_registration_request_v1",
          request,
        )
      )[0];
    },
  );
  if (!registered || registered.classification !== "SUCCESS") {
    throw new Error(`CONNECTION_REFUSED ${registered?.reason_code ?? "NONE"}`);
  }
  const connectionId = String(registered.provider_connection_id);
  const connectionDigest = asBuffer(registered.connection_configuration_digest);
  const connectionVersion = Number(registered.connection_version);
  const ingressId = randomUUID();
  const ingressDigest = syntheticDigest(
    "freebyrd.u5.synthetic|",
    `ingress-mapping|${ingressId}`,
  );
  const adapterId = randomUUID();
  const adapterDigest = syntheticDigest(
    "freebyrd.u6.synthetic|",
    `adapter-mapping|${adapterId}`,
  );
  const cursorId = randomUUID();
  const leaseHash = syntheticDigest(
    "freebyrd.u6.synthetic|",
    `lease-token|${cursorId}`,
  );
  const adapterMapping = await deskFixture(
    "unit6",
    "local-desk-adapter-mapping.sql",
  );
  const adapterCursor = await deskFixture(
    "unit6",
    "local-desk-adapter-cursor.sql",
  );
  await asAdministrator(pool, scope, async (client) => {
    await client.query(
      `INSERT INTO freebyrd_event_ingress_normalization.ingress_mapping_revision(
         ingress_mapping_revision_id, tenant_id, location_id, scope_kind, source_system_code,
         source_schema, canonical_contract_name, canonical_contract_version, canonical_event_type,
         fact_field_codes, fact_value_kinds, fact_classifications, mapping_digest, mapping_status,
         effective_from_utc, approval_basis_ref)
       VALUES ($1,$2,$3,'LOCATION','LOCAL_SYNTHETIC_SOURCE',$4,$5,$6,$7,$8,$9,$10,$11,
         'LOCAL_SYNTHETIC_ONLY', clock_timestamp() - interval '1 minute', $12)`,
      [
        ingressId,
        scope.tenantId,
        scope.locationId,
        SOURCE_SCHEMA,
        CANONICAL.name,
        CANONICAL.version,
        CANONICAL.eventType,
        FACTS.map((fact) => fact[0]),
        FACTS.map((fact) => fact[1]),
        FACTS.map((fact) => fact[2]),
        ingressDigest,
        randomUUID(),
      ],
    );
    await client.query(adapterMapping, [
      adapterId,
      connectionId,
      scope.tenantId,
      scope.locationId,
      SOURCE_SCHEMA,
      ingressId,
      ingressDigest,
      adapterDigest,
      randomUUID(),
    ]);
    await client.query(adapterCursor, [
      cursorId,
      connectionId,
      adapterId,
      scope.tenantId,
      scope.locationId,
      leaseHash,
    ]);
  });
  const objectId = randomUUID();
  const objectDigest = syntheticDigest(
    "freebyrd.u6.synthetic|",
    `object|${objectId}`,
  );
  const keyHash = syntheticDigest(
    "freebyrd.u6.synthetic|",
    `external-key|${randomUUID()}`,
  );
  const basis = randomUUID();
  const basisDigest = syntheticDigest(
    "freebyrd.u6.synthetic|",
    `verification|${basis}`,
  );
  await asRole(
    pool,
    "fb_provider_adapters_definer",
    scope,
    async (client, correlationId) => {
      const request = {
        contract_name: "freebyrd.u6.provider-crosswalk-registration",
        contract_version: "1",
        request_id: randomUUID(),
        idempotency_key: randomUUID(),
        tenant_id: scope.tenantId,
        location_id: scope.locationId,
        scope_kind: "LOCATION",
        principal_ref: scope.principalId,
        actor_ref: null,
        correlation_id: correlationId,
        causation_id: null,
        provider_connection_id: connectionId,
        expected_connection_digest: connectionDigest,
        expected_connection_version: connectionVersion,
        external_entity_type: "SYNTHETIC_ENTITY",
        external_key_hash: keyHash,
        canonical_object_type: "SYNTHETIC_OBJECT",
        canonical_object_id: objectId,
        canonical_object_digest: objectDigest,
        adapter_mapping_revision_id: adapterId,
        mapping_revision_digest: adapterDigest,
        verification_basis_ref: basis,
        verification_basis_digest: basisDigest,
      };
      const signed = {
        ...request,
        request_digest: canonicalDigest(
          "freebyrd.u6.provider-crosswalk-registration/1|",
          [
            uuid(scope.tenantId),
            uuid(scope.locationId),
            "LOCATION",
            uuid(scope.principalId),
            null,
            uuid(connectionId),
            hex(connectionDigest),
            String(connectionVersion),
            "SYNTHETIC_ENTITY",
            hex(keyHash),
            "SYNTHETIC_OBJECT",
            uuid(objectId),
            hex(objectDigest),
            uuid(adapterId),
            hex(adapterDigest),
            uuid(basis),
            hex(basisDigest),
          ],
        ),
      };
      const row = (
        await callPort(
          client,
          "freebyrd_provider_adapters.register_provider_crosswalk_v1",
          "freebyrd_provider_adapters.fb_u6_provider_crosswalk_registration_request_v1",
          signed,
        )
      )[0];
      if (row?.classification !== "SUCCESS")
        throw new Error(`CROSSWALK_REFUSED ${row?.reason_code ?? "NONE"}`);
    },
  );
  const desk = await seedDesks(pool, scope);
  await pool.query(
    `INSERT INTO byrdview.camera_binding(
       location_id, tenant_id, principal_id, provider_connection_id, connection_digest,
       connection_version, mapping_revision_id, mapping_digest, cursor_id, cursor_partition,
       cursor_version, next_sequence, lease_generation, lease_token_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'SYNTHETIC_PARTITION',1,0,1,$10)
     ON CONFLICT (location_id) DO NOTHING`,
    [
      scope.locationId,
      scope.tenantId,
      scope.principalId,
      connectionId,
      connectionDigest,
      connectionVersion,
      adapterId,
      adapterDigest,
      cursorId,
      leaseHash,
    ],
  );
  await pool.query(
    `INSERT INTO byrdview.desk_binding(location_id, tenant_id, bundle)
     VALUES ($1,$2,$3::jsonb) ON CONFLICT (location_id) DO NOTHING`,
    [scope.locationId, scope.tenantId, JSON.stringify(desk)],
  );
  return { connectionId, desk };
}

async function seedDesks(pool: Pool, scope: StoreScope) {
  const csa = await seedAgent(pool, scope, "CSA");
  const vgm = await seedAgent(pool, scope, "VGM");
  const csaChain = await seedChain(
    pool,
    scope,
    csa,
    "SDR_CREATE",
    "SDR_RECIPIENT",
    vgm.principalId,
  );
  const vgmChain = await seedChain(
    pool,
    scope,
    vgm,
    "SDR_RESPOND",
    "SDR_ORIGIN_PRINCIPAL",
    csa.principalId,
  );
  return { csa, vgm, csaChain, vgmChain };
}

async function seedAgent(pool: Pool, scope: StoreScope, lane: "CSA" | "VGM") {
  const principalId = randomUUID();
  const laneGrantId = randomUUID();
  const laneDigest = syntheticDigest(
    "freebyrd.u7.synthetic|",
    `lane|${laneGrantId}`,
  );
  const agentPrincipal = await deskFixture(
    "unit7",
    "local-desk-agent-principal.sql",
  );
  const agentLane = await deskFixture("unit7", "local-desk-agent-lane.sql");
  await asAdministrator(pool, scope, async (client) => {
    await client.query(
      `INSERT INTO freebyrd_identity_scope.principal(tenant_id, principal_id, lifecycle_status, schema_version)
       VALUES ($1,$2,'ACTIVE',1)`,
      [scope.tenantId, principalId],
    );
    await client.query(agentPrincipal, [
      principalId,
      scope.tenantId,
      scope.locationId,
      syntheticDigest("freebyrd.u7.synthetic|", `identity|${principalId}`),
      lane,
      randomUUID(),
      syntheticDigest("freebyrd.u7.synthetic|", `configuration|${principalId}`),
    ]);
    await client.query(agentLane, [
      laneGrantId,
      principalId,
      scope.tenantId,
      scope.locationId,
      lane,
      randomUUID(),
      syntheticDigest("freebyrd.u7.synthetic|", `issuer|${laneGrantId}`),
      laneDigest,
    ]);
  });
  return { principalId, laneGrantId, laneDigest: laneDigest.toString("hex") };
}

async function seedChain(
  pool: Pool,
  scope: StoreScope,
  agent: { principalId: string; laneGrantId: string; laneDigest: string },
  operation: string,
  objectType: string,
  objectKey: string,
) {
  const policyId = randomUUID();
  const policyDigest = syntheticDigest(
    "freebyrd.u7.synthetic|",
    `redaction|${policyId}`,
  );
  const contractId = randomUUID();
  const contractDigest = syntheticDigest(
    "freebyrd.u7.synthetic|",
    `contract|${contractId}`,
  );
  const dataScopeId = randomUUID();
  const dataScopeDigest = syntheticDigest(
    "freebyrd.u7.synthetic|",
    `data-scope|${dataScopeId}`,
  );
  const fields = ["OBSERVED_COUNT", "OBSERVED_FLAG"];
  const redaction = await deskFixture(
    "unit7",
    "local-desk-agent-redaction.sql",
  );
  const contract = await deskFixture("unit7", "local-desk-agent-contract.sql");
  const dataScope = await deskFixture("unit7", "local-desk-agent-scope.sql");
  await asAdministrator(pool, scope, async (client) => {
    await client.query(redaction, [
      policyId,
      scope.tenantId,
      scope.locationId,
      fields,
      syntheticDigest("freebyrd.u7.synthetic|", `fields|${fields.join(",")}`),
      syntheticDigest(
        "freebyrd.u7.synthetic|",
        `redaction-evidence|${policyId}`,
      ),
      policyDigest,
    ]);
    await client.query(contract, [
      contractId,
      agent.principalId,
      agent.laneGrantId,
      scope.tenantId,
      scope.locationId,
      operation === "SDR_CREATE"
        ? "freebyrd.u7.sdr-create"
        : "freebyrd.u7.sdr-response",
      operation,
      objectType,
      objectKey,
      randomUUID(),
      syntheticDigest("freebyrd.u7.synthetic|", `issuer|${contractId}`),
      contractDigest,
    ]);
    await client.query(dataScope, [
      dataScopeId,
      agent.principalId,
      contractId,
      scope.tenantId,
      scope.locationId,
      policyId,
      policyDigest,
      randomUUID(),
      syntheticDigest("freebyrd.u7.synthetic|", `issuer|${dataScopeId}`),
      dataScopeDigest,
    ]);
  });
  return {
    laneGrantId: agent.laneGrantId,
    laneDigest: agent.laneDigest,
    contractId,
    contractDigest: contractDigest.toString("hex"),
    dataScopeId,
    dataScopeDigest: dataScopeDigest.toString("hex"),
    policyId,
    policyDigest: policyDigest.toString("hex"),
  };
}

type BindingRow = {
  tenant_id: string;
  principal_id: string;
  provider_connection_id: string;
  connection_digest: Buffer;
  connection_version: number;
  mapping_revision_id: string;
  mapping_digest: Buffer;
  cursor_id: string;
  cursor_partition: string;
  lease_generation: number;
  lease_token_hash: Buffer;
};

export async function submitCamera(
  pool: Pool,
  locationId: string,
  raw: string,
) {
  const found = await pool.query<BindingRow>(
    `SELECT tenant_id, principal_id, provider_connection_id, connection_digest, connection_version,
            mapping_revision_id, mapping_digest, cursor_id, cursor_partition, lease_generation, lease_token_hash
       FROM byrdview.camera_binding WHERE location_id = $1`,
    [locationId],
  );
  const row = found.rows[0];
  if (!row)
    return {
      accepted: false as const,
      error: "UNIT6_CONNECTION_UNBOUND" as const,
    };
  const cursor = await pool.query<{
    next_sequence: number;
    expected_version: number;
  }>(await deskFixture("unit6", "local-desk-adapter-cursor-lease.sql"), [
    row.cursor_id,
  ]);
  const position = cursor.rows[0];
  if (!position)
    return {
      accepted: false as const,
      error: "UNIT6_CONNECTION_UNBOUND" as const,
    };
  const connection: CameraConnection = {
    tenantId: row.tenant_id,
    principalId: row.principal_id,
    providerConnectionId: row.provider_connection_id,
    connectionDigest: asBuffer(row.connection_digest),
    connectionVersion: row.connection_version,
    mappingRevisionId: row.mapping_revision_id,
    mappingDigest: asBuffer(row.mapping_digest),
    cursorId: row.cursor_id,
    cursorPartition: row.cursor_partition,
    cursorVersion: position.expected_version,
    nextSequence: position.next_sequence,
    leaseGeneration: row.lease_generation,
    leaseTokenHash: asBuffer(row.lease_token_hash),
  };
  const scope = {
    tenantId: row.tenant_id,
    principalId: row.principal_id,
    locationId,
  };
  const verificationCorrelation = randomUUID();
  const verification = await asRole(
    pool,
    "fb_provider_adapter_runtime",
    { ...scope, correlationId: verificationCorrelation },
    async (client) => {
      const request = buildCameraVerification(locationId, raw, connection, {
        requestId: randomUUID(),
        idempotencyKey: randomUUID(),
        correlationId: verificationCorrelation,
        causationId: randomUUID(),
      });
      return (
        await callPort(
          client,
          "freebyrd_provider_adapters.record_adapter_inbound_verification_v1",
          "freebyrd_provider_adapters.fb_u6_adapter_inbound_verification_request_v1",
          request,
        )
      )[0];
    },
  );
  if (!verification || verification.verification_result !== "VERIFIED") {
    return {
      accepted: false as const,
      error: "UNIT_PORT_REFUSED" as const,
      reason: String(verification?.reason_code ?? "VERIFICATION"),
    };
  }
  const submitRequest = buildCameraUnitRequest(locationId, raw, connection, {
    id: String(verification.adapter_inbound_verification_id),
    digest: asBuffer(verification.verification_record_digest),
  });
  const submitted = await asRole(
    pool,
    "fb_provider_adapter_runtime",
    { ...scope, correlationId: submitRequest.correlation_id },
    async (client) =>
      (
        await callPort(
          client,
          "freebyrd_provider_adapters.submit_adapter_read_result_v1",
          "freebyrd_provider_adapters.fb_u6_adapter_read_result_request_v1",
          submitRequest,
        )
      )[0],
  );
  if (!submitted || submitted.classification !== "SUCCESS") {
    return {
      accepted: false as const,
      error: "UNIT_PORT_REFUSED" as const,
      reason: String(submitted?.reason_code ?? "SUBMIT"),
    };
  }
  await pool.query(
    `UPDATE byrdview.camera_binding b
        SET cursor_version = c.expected_version, next_sequence = c.next_sequence
       FROM freebyrd_provider_adapters.adapter_read_cursor c
      WHERE b.location_id = $1 AND c.adapter_read_cursor_id = b.cursor_id`,
    [locationId],
  );
  return {
    accepted: true as const,
    lineageId: submitted.lineage_id ? String(submitted.lineage_id) : null,
    reason: String(submitted.reason_code ?? ""),
  };
}

type GrantChain = {
  contractId: string;
  contractDigest: string;
  dataScopeId: string;
  dataScopeDigest: string;
  policyId: string;
  policyDigest: string;
  laneGrantId: string;
  laneDigest: string;
};
type DeskBundle = {
  csa: { principalId: string; laneGrantId: string; laneDigest: string };
  vgm: { principalId: string; laneGrantId: string; laneDigest: string };
  csaChain: GrantChain;
  vgmChain: GrantChain;
};

export async function askVirtualGm(
  pool: Pool,
  locationId: string,
  interactionRef: string,
) {
  const found = await pool.query<{ tenant_id: string; bundle: DeskBundle }>(
    `SELECT tenant_id, bundle FROM byrdview.desk_binding WHERE location_id = $1`,
    [locationId],
  );
  const row = found.rows[0];
  if (!row) return { entered: false as const, reason: "DESK_UNBOUND" };
  const desk = row.bundle;
  const scope = {
    tenantId: row.tenant_id,
    principalId: desk.csa.principalId,
    locationId,
  };
  const factRef = randomUUID();
  const factDigest = syntheticDigest(
    "freebyrd.u7.synthetic|",
    `fact|${factRef}`,
  );
  const observed = new Date(Date.now() - 60_000);
  const result = await asRole(
    pool,
    "fb_agent_gateway_runtime",
    scope,
    async (client, correlationId) => {
      const expires = new Date(Date.now() + 7_200_000);
      const deadline = new Date(Date.now() + 3_600_000);
      const options = syntheticDigest(
        "freebyrd.u7.synthetic|",
        `options|${correlationId}`,
      );
      const proposed = syntheticDigest(
        "freebyrd.u7.synthetic|",
        `action|${correlationId}`,
      );
      const provenance = syntheticDigest(
        "freebyrd.u7.synthetic|",
        `provenance|${correlationId}`,
      );
      const requestId = randomUUID();
      const idempotency = randomUUID();
      const authority = randomUUID();
      const policy = randomUUID();
      const unsigned = {
        contract_name: "freebyrd.u7.sdr-create",
        contract_version: "1",
        request_id: requestId,
        idempotency_key: idempotency,
        tenant_id: row.tenant_id,
        location_id: locationId,
        scope_kind: "LOCATION",
        principal_ref: desk.csa.principalId,
        actor_ref: desk.csa.principalId,
        correlation_id: correlationId,
        causation_id: null,
        classification: "INTERNAL",
        provenance_digest: provenance,
        occurred_at_utc: null,
        request_mode: "CREATE",
        sdr_id: null,
        expected_state_version: null,
        csa_lane_grant_id: desk.csaChain.laneGrantId,
        csa_lane_grant_version: 1,
        csa_lane_grant_digest: Buffer.from(desk.csaChain.laneDigest, "hex"),
        csa_contract_grant_id: desk.csaChain.contractId,
        csa_contract_grant_version: 1,
        csa_contract_grant_digest: Buffer.from(
          desk.csaChain.contractDigest,
          "hex",
        ),
        csa_data_scope_id: desk.csaChain.dataScopeId,
        csa_data_scope_version: 1,
        csa_data_scope_digest: Buffer.from(
          desk.csaChain.dataScopeDigest,
          "hex",
        ),
        redaction_policy_id: desk.csaChain.policyId,
        redaction_policy_digest: Buffer.from(desk.csaChain.policyDigest, "hex"),
        vgm_principal_id: desk.vgm.principalId,
        vgm_lane_grant_id: desk.vgm.laneGrantId,
        vgm_contract_grant_id: desk.vgmChain.contractId,
        interaction_owner_ref: desk.csa.principalId,
        customer_interaction_type: "CHARGE_QUESTION",
        customer_interaction_ref: interactionRef,
        authority_boundary_ref: authority,
        policy_ref: policy,
        question_code: "REMEDY_APPROVAL",
        options_digest: options,
        proposed_action_digest: proposed,
        facts: [
          {
            fact_ordinal: 1,
            source_label: "U5_CANONICAL_EVENT",
            fact_ref_type: "CANONICAL_EVENT",
            fact_ref: factRef,
            fact_digest: factDigest,
            observed_at_utc: observed,
            fact_classification: "INTERNAL",
          },
        ],
        expires_at_utc: expires,
        response_deadline_utc: deadline,
      };
      const time = (value: Date | null) =>
        value === null ? null : value.toISOString().replace(/Z$/, "000Z");
      const factText = [
        "1",
        "U5_CANONICAL_EVENT",
        "CANONICAL_EVENT",
        uuid(factRef),
        hex(factDigest),
        time(observed),
        "INTERNAL",
      ]
        .map((part) =>
          part === null ? "-1:" : `${Buffer.byteLength(part, "utf8")}:${part}`,
        )
        .join("");
      const digest = canonicalDigest("freebyrd.u7.sdr-create|1|", [
        "freebyrd.u7.sdr-create",
        "1",
        uuid(requestId),
        uuid(idempotency),
        uuid(row.tenant_id),
        uuid(locationId),
        "LOCATION",
        uuid(desk.csa.principalId),
        uuid(desk.csa.principalId),
        uuid(correlationId),
        null,
        "INTERNAL",
        hex(provenance),
        null,
        "CREATE",
        null,
        null,
        uuid(desk.csaChain.laneGrantId),
        "1",
        desk.csaChain.laneDigest,
        uuid(desk.csaChain.contractId),
        "1",
        desk.csaChain.contractDigest,
        uuid(desk.csaChain.dataScopeId),
        "1",
        desk.csaChain.dataScopeDigest,
        uuid(desk.csaChain.policyId),
        desk.csaChain.policyDigest,
        uuid(desk.vgm.principalId),
        uuid(desk.vgm.laneGrantId),
        uuid(desk.vgmChain.contractId),
        uuid(desk.csa.principalId),
        "CHARGE_QUESTION",
        uuid(interactionRef),
        uuid(authority),
        uuid(policy),
        "REMEDY_APPROVAL",
        hex(options),
        hex(proposed),
        factText,
        time(expires),
        time(deadline),
      ]);
      return (
        await callPort(
          client,
          "freebyrd_agent_gateway_orchestration.create_structured_decision_request_v1",
          "freebyrd_agent_gateway_orchestration.fb_u7_sdr_create_request_v1",
          { ...unsigned, request_digest: digest },
        )
      )[0];
    },
  );
  if (
    !result ||
    result.classification == null ||
    result.classification === ""
  ) {
    return {
      entered: false as const,
      state: "UNKNOWN" as const,
      reason: "NO_RESULT",
      correlationId: factRef,
    };
  }
  if (result.classification !== "SUCCESS") {
    const reason = String(result.reason_code ?? "");
    if (!reason) {
      return {
        entered: false as const,
        state: "UNKNOWN" as const,
        reason: "NO_RESULT",
        correlationId: factRef,
      };
    }
    return {
      entered: false as const,
      reason,
    };
  }
  return {
    entered: true as const,
    state: String(result.state ?? "PENDING"),
    reason: String(result.reason_code ?? ""),
  };
}
