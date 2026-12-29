# Unit 5 data dictionary (M301–M304)

Scope: `LOCAL_SYNTHETIC` only. Governing set: Unit 5 / U6 Foundation Work Order V1.0 (`788f0283…`), D1–D6 binding annex, N2 binding annex. Executable order: M301 → U6 M401 → U6 M402 → M302 → M303 → M304. All relations are owned by `fb_migration`, `ENABLE` + `FORCE ROW LEVEL SECURITY`, `PUBLIC`-revoked, with no sequence and no runtime table privilege. Every row carries `retention_disposition_code = PRESERVE_PENDING_GOVERNING_RETENTION_DISPOSITION`.

## 1. Roles (fixture `tests/fixtures/unit5/u5_u6_role_bootstrap.sql`)

All nine roles are `NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`. Each definer has exactly one membership: `fb_migration` with `ADMIN FALSE, INHERIT FALSE, SET TRUE`. Runtimes have no membership.

| Role                                     | Kind       | Direct EXECUTE (non-owner)                                                                                                |
| ---------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------- |
| `fb_evidence_audit_definer`              | U5 definer | owns the two evidence-audit functions                                                                                     |
| `fb_event_ingress_normalization_definer` | U5 definer | `record_raw_evidence_reference_v1`, `record_evidence_access_v1` (annex §2.2), `read_provider_entity_crosswalk_binding_v1` |
| `fb_ingress_runtime`                     | U5 runtime | `capture_raw_ingress_v1`, `resolve_and_normalize_ingress_v1`                                                              |
| `fb_event_ingress_query_runtime`         | U5 runtime | `read_ingress_disposition_v1`                                                                                             |
| `fb_evidence_access_audit_runtime`       | U5 runtime | `record_evidence_access_v1`                                                                                               |
| `fb_provider_adapters_definer`           | U6 definer | `capture_raw_ingress_v1` (M304), `read_provider_connection_lifecycle_fact_v1` (N2)                                        |

## 2. Relations

### `freebyrd_evidence_audit` (M301, new tables in the existing schema)

| Relation                 | Purpose                                                                                                             | Key constraints                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `raw_evidence_reference` | Immutable pre-scope opaque evidence reference. No tenant/location column, no bytes/JSON/URI/credential/external ID. | `opaque_storage_reference ~ '^opaque:[0-9a-f]{64}$'`; class `LOCAL_SYNTHETIC_OPAQUE_REFERENCE`; unique `(source_system_code, content_sha256)`; classification excludes `PUBLIC`. Definer policy only. |
| `evidence_access_audit`  | Append-only purpose-bound access decision.                                                                          | Optional tenant/location scope-spine FKs; `RAW_CONTENT` is always `DENIED`; unique `(request_id, evidence_reference_id, principal_ref)`.                                                              |

### `freebyrd_event_ingress_normalization`

| Relation                              | Migration | Purpose                                                                                                                                                                                                          |
| ------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit5_migration_metadata`            | M301      | Migration-control register (M301–M304).                                                                                                                                                                          |
| `ingress_lineage`                     | M301      | Pre-scope raw-first lineage; root is self; partial unique root delivery key `(source_system_code, source_delivery_key_hash)`; unique `capture_idempotency_key`. Only state fields mutate, only through U5 ports. |
| `ingress_scope_binding_snapshot`      | M302      | Immutable per-lineage snapshot of the U6 M402 binding-read result (crosswalk UUID + digest, binding/lifecycle digests). Tenant/location FKs.                                                                     |
| `ingress_dedup_key`                   | M302      | One surviving lineage per `(source_system_code, source_reference_hash, tenant, location, scope)`.                                                                                                                |
| `ingress_scope_resolution`            | M302      | Append-only decision (`SCOPE_RESOLVED`/`CANONICALIZED`/`DUPLICATE`/`QUARANTINED`/`RESTRICTED`); unique `idempotency_key`; restrictive rows carry reason-only diagnostics.                                        |
| `ingress_quarantine`                  | M302      | Immutable quarantine decision; copies no locator or content.                                                                                                                                                     |
| `ingress_mapping_revision`            | M303      | Versioned closed fact field set (parallel arrays `fact_field_codes`, `fact_value_kinds`, `fact_classifications`); only `LOCAL_SYNTHETIC_ONLY` is callable; revocation is a `REVOKED` successor row.              |
| `canonical_event_envelope`            | M303      | Immutable canonical envelope; unique per lineage and per `(tenant, canonical_event_digest)`. No JSON, locator, credential or external ID column.                                                                 |
| `canonical_event_fact`                | M303      | Ordered redacted facts; exactly one typed value per row.                                                                                                                                                         |
| `canonical_event_publication_request` | M303      | One per event; states `PENDING`/`PUBLICATION_UNCONFIRMED`/`PUBLICATION_REQUESTED`/`RESTRICTED`; write-once ledger reference; origin key/digest.                                                                  |
| `canonical_event_publication_attempt` | M303      | Append-only attempt outcomes.                                                                                                                                                                                    |
| `canonical_producer_checkpoint`       | M303      | Per-tenant producer checkpoint (current).                                                                                                                                                                        |
| `canonical_publication_log`           | M303      | Immutable U5-owned publication log with contiguous per-tenant `source_sequence` (XCOMP-B; never a U4 ledger/outbox).                                                                                             |
| `canonical_delivery_subscription`     | M303      | Delivery subscription (`U7_AGENT_GATEWAY`, `U9_READ_MODEL_EXPORT`, `LOCAL_SYNTHETIC_TEST`); owner-only callable in this tranche.                                                                                 |
| `publication_fault_fixture`           | M303      | D3 sealed one-shot fault (`AFTER_DURABLE_PUBLICATION_BEFORE_ACK`). Armed only by the disposable bootstrap administrator; read/consumed only by `publish_canonical_event_v1`.                                     |

## 3. Functions (all `SECURITY DEFINER`, `LANGUAGE plpgsql`, one composite `IN` argument, no default/overload, `PUBLIC` revoked)

| Function                                                                                               | Owner            | Fixed `search_path`                                                                                    | Non-owner grantees                                   |
| ------------------------------------------------------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `freebyrd_evidence_audit.record_raw_evidence_reference_v1`                                             | evidence definer | `pg_catalog, freebyrd_evidence_audit, freebyrd_control, pg_temp`                                       | ingress definer                                      |
| `freebyrd_evidence_audit.record_evidence_access_v1`                                                    | evidence definer | same                                                                                                   | `fb_evidence_access_audit_runtime`, ingress definer  |
| `capture_raw_ingress_v1`                                                                               | ingress definer  | `pg_catalog, freebyrd_event_ingress_normalization, freebyrd_control, freebyrd_evidence_audit, pg_temp` | `fb_ingress_runtime`, `fb_provider_adapters_definer` |
| `resolve_and_normalize_ingress_v1`                                                                     | ingress definer  | same                                                                                                   | `fb_ingress_runtime`                                 |
| `request_canonical_event_publication_v1`                                                               | ingress definer  | same                                                                                                   | none (owner-internal)                                |
| `read_ingress_disposition_v1`                                                                          | ingress definer  | same                                                                                                   | `fb_event_ingress_query_runtime`                     |
| `publish_canonical_event_v1`                                                                           | ingress definer  | same                                                                                                   | none (owner-internal)                                |
| `subscribe_canonical_delivery_v1`, `read_canonical_delivery_status_v1`, `replay_canonical_delivery_v1` | ingress definer  | same                                                                                                   | none (owner-only; hard M304 negative)                |

Response classes: `SUCCESS`, `DUPLICATE_SUCCESS`, `REJECTED`, `RESTRICTED`, `UNKNOWN_TARGET_OUTCOME`. Invalid input raises `P0001` with an `FB_U5_*` message; restrictive outcomes are returned as rows.

## 4. Contracts and canonical digests

Serialization: `sha256(prefix || concat(octet_length(part) || ':' || part))`, NULL = `-1:`, UTF-8. UUIDs lowercase text; bytea lowercase hex; timestamps `YYYY-MM-DD"T"HH24:MI:SS.US"Z"` (UTC); numerics `numeric(20,6)::text`. The server recomputes every request digest; a mismatch raises `FB_U5_REQUEST_DIGEST_MISMATCH`. TypeScript mirrors: `packages/modules/{evidence-audit,event-ingress-normalization}/src/unit5/digest.ts`.

| Contract (`contract_name` / version)                                               | Digest prefix                                  |
| ---------------------------------------------------------------------------------- | ---------------------------------------------- |
| `freebyrd.u5.raw-evidence-reference-write` / `1`                                   | `freebyrd.u5.raw-evidence-reference-write/1\|` |
| `freebyrd.u5.evidence-access` / `1`                                                | `freebyrd.u5.evidence-access/1\|`              |
| `freebyrd.u5.raw-ingress-envelope` / `1`                                           | `freebyrd.u5.raw-ingress-envelope/1\|`         |
| `freebyrd.u5.ingress-normalization` / `1`                                          | `freebyrd.u5.ingress-normalization/1\|`        |
| `freebyrd.u5.ingress-disposition-read` / `1`                                       | `freebyrd.u5.ingress-disposition-read/1\|`     |
| `freebyrd.canonical-delivery` / `1` (subscribe)                                    | `freebyrd.canonical-delivery/1\|subscribe\|`   |
| `freebyrd.u5.publication-request` / `1`, `freebyrd.u5.canonical-publication` / `1` | owner-internal (no runtime caller)             |

Server-derived digests: evidence reference (`freebyrd.u5.evidence-reference/1|`), canonical fact (`freebyrd.u5.canonical-fact/1|` over ordinal, field code, value kind, value text, classification), payload (`freebyrd.u5.canonical-payload/1|` + concatenated fact digest hex), event (`freebyrd.u5.canonical-event/1|` over tenant, location, scope, contract name/version, event type, object type/id, lineage, source system, parsed reference hash, content hash, classification, payload), publication key (`freebyrd.u5.publication-key/1|tenant|event-hex`), producer checkpoint chain and delivery digest.

## 5. State machine (lineage)

`RAW_RECORDED` → (`QUARANTINED` | `DUPLICATE` | `CANONICALIZED` → (`PUBLICATION_REQUESTED` | `PUBLICATION_UNCONFIRMED` → `PUBLICATION_REQUESTED` by same-key reconciliation)). Terminal restrictive states carry `terminal_reason_code`. No path creates a second canonical event, fact set, source sequence or delivery for a lineage.
