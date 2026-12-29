# Rhombus Integration Findings

Research snapshot: October 20, 2026. Prepared for return to the original ShiftFree–Rhombus chat for architectural review.

## Decision supported

The public API supports a concrete documentation-level integration plan for Custom Events, reporting, event transport, evidence retrieval, and access control. It does **not** establish a live certified ShiftFree integration. No credentials, customer tenant, Rhombus equipment, physical actuation, or account configuration were tested. No backend code was changed.

The controlling architecture is the baseline supplied in this request: Unit 6 provider adapter, Unit 5 ingress/evidence, Unit 4 controlled physical execution, Unit 7 FreeByrd gateway, rule-scoped authority and revalidation, verified outcomes, AIROE, Rhombus-managed Custom Events, and four bounded response types pending schema confirmation. Unit mappings below are **inferences/proposals**, not Rhombus API facts. AIROE is retained as an established requirement; its detailed definition was not available and is not reinvented here.

The referenced chat was read, but its assistant turns resolve to content-reference placeholders rather than full architectural prose. The only synced local reference is a website HTML file. This report does not claim to have independently reconciled an unseen architecture specification.

## Evidence and workbook scope

The downloaded [production OpenAPI](https://api2.rhombussystems.com/api/openapi/public.json) contains **1,030 operations on 1,030 paths: 1,029 POST and one GET**, plus **4,301 component schemas**. The GET is `/api/oauth/authorize`. OpenAPI information version is `1.0`; this is not a unique release identifier. The [documentation index](https://api-docs.rhombus.community/llms.txt) advertises 987 reference pages, illustrating why page counts should not be used as the contract inventory.

The workbook lists every extracted HTTP operation, with P0 capabilities first (201 operations), then evidence/events and the broader API inventory. It includes request/response references, operation-level security alternatives and OAuth scopes, parameters, errors, inferred Unit mapping, status, and source pointers. `Operation JSON` preserves complete operation objects. `Schemas` preserves exact component JSON, including nested references, nullable flags, composition, enums, examples, and descriptions. `Priority fields` expands top-level request/success fields for P0/P1 operations. It is an index, not a fully flattened substitute for composed schemas. `Auth and errors` holds security schemes, shared responses and the global error catalog. `Event transport` holds the published AsyncAPI servers, channel, operation and component definitions.

Absence from a `required` array is reported literally. It does not establish that the server accepts omission. Operation prose can impose requirements that schemas leave nullable. An endpoint's scheme enumeration also does not prove that every scheme is accepted for that operation. API-key security and OAuth security are alternatives, not simultaneous requirements. Exact role functionality and resource permissions generally remain unknown even where OAuth scopes are explicit.

### Snapshot fingerprints (SHA-256)

| Source               | Fingerprint                                                        |
| -------------------- | ------------------------------------------------------------------ |
| Production OpenAPI   | `b60289e42db172f87429795c155a42d7e57384e984f7070c36ee39a1933c3171` |
| Published AsyncAPI   | `8bf02b6ee17aeca1bad8fc4727ce590bc14ea647b62fe1d5782aababcd04230a` |
| Official CLI OpenAPI | `cfaa61c601ea39036e9e0dc007a290743129b0e1b957c64015879b8f7474a405` |

The [official CLI repository specification](https://github.com/RhombusSystems/rhombus-cli/blob/main/openapi.json) was downloaded separately. It has 891 paths; 142 production paths are absent from it, and three CLI paths are absent from the production snapshot. Main-branch sources are mutable and no commit was pinned. The production snapshot takes precedence for this extraction; the CLI is corroboration rather than an interchangeable generated client contract.

## Priority findings

### P0-01 — Custom Events has a documented scene-query contract

**Documented:** All of these are POST operations in the production OpenAPI:

- `/api/scenequery/createPromptConfiguration`, `/updatePromptConfiguration`, `/selectiveUpdatePromptConfiguration`, `/deletePromptConfiguration`, `/findPromptConfigurations`, and `/getPromptConfiguration` under the same prefix.
- `/api/scenequery/triggerPrompt`, `/adHocPrompt`, and `/optimizePromptChat`.
- `/api/report/getCustomEventsReport`, `/getCustomEventsBinaryCounts`, and `/getCustomEventsNumericCounts` under `/api/report`.

`PromptConfigurationType` includes `uuid`, `orgUuid`, `prompt`, `promptType`, `cameraConfigurations`, `checkCondition`, `trigger`, `scheduleUuid`, `active`, `reportsEnabled`, and other configuration fields. `PromptTypeEnum` is exactly `COUNT`, `PERCENT`, `BOOLEAN`, `TEXT`. The [Insights launch article](https://www.rhombus.com/blog/rhombus-insights/) describes camera prompts managed in Console and API-accessible results; its original number/percentage/boolean description is narrower than the current enum.

**Proposed mapping:** Rhombus remains the Custom Events execution and configuration provider. Unit 6 translates that contract; Unit 5 stores observations/evidence. ShiftFree rules govern downstream authority. Documented support for `TEXT` does not make arbitrary text an executable instruction.

**Unknown:** Strict numeric ranges, percentage scale, boolean string normalization, maximum text length, refusal/uncertainty representations, schema versioning, prompt revision lineage, and complete Custom Event alert/webhook coverage. Preserve all four bounded ShiftFree response categories pending confirmation of these semantics. No free-text physical execution is proposed.

### P0-02 — Raw observations and aggregates require distinct handling

**Documented:** `SceneQueryReportEvent.value` is a nullable string. It also exposes nullable `timestampMs`, `checkCondition`, `image`, `imageOffsets`, and `prompt`. Its enclosing `SceneQueryReport` associates a prompt and device facet. Binary counts accept boolean prompt types; numeric counts accept numeric prompt types. The operation descriptions require time windows and describe aggregation in each device's local timezone, although request schemas do not consistently express these requirements as `required` arrays. Source: [production schemas and operation descriptions](https://api2.rhombussystems.com/api/openapi/public.json).

`triggerPrompt` accepts `deviceFacetUuid`, `prompt`, `promptType`, `region`, `timestampMs`, and optional multi-image deltas. Its documented limits are at most five deltas in `[-30, 3600]` seconds, with the base frame included and zero/duplicate deltas deduplicated. These limits appear in descriptions rather than complete machine-enforceable constraints. `adHocPrompt` runs an existing `promptUuid`; it is not the same request contract.

**Proposed mapping:** Store original value and prompt type before normalization. Keep source event time, receipt time, query interval, device timezone, prompt/configuration identity and image/frame relationships. Aggregates support reporting; use original observations and suitable evidence for outcome verification.

**Unknown:** Query pagination/window limits, retention, missing observations, event ordering, image encoding/lifetime, delayed multi-image completion, and whether `checkCondition` can ever prove the specific physical outcome required by a ShiftFree rule.

### P0-03 — Partner tenant context must be explicit

**Documented:** REST partner credentials use `x-auth-scheme: partner-api-token` with `x-auth-apikey`. Client-level calls use `x-auth-org`. `/api/partner/...` operates at partner level and the guide says it ignores that header. `/api/partner/getClientsV2` discovers client identifiers. Current parameter descriptions specify a 22-character RUUID, `400 INVALID_AUTH_ORG`, `403 PARTNER_CLIENT_ACCESS_DENIED`, and deprecated unscoped partner behavior outside partner endpoints, with `Sunset: Tue, 05 Jan 2027 00:00:00 GMT`. Source: [production OpenAPI](https://api2.rhombussystems.com/api/openapi/public.json).

**Conflict:** The [partner guide](https://api-docs.rhombus.community/partner-api-calls) says `x-auth-org` is absent from OpenAPI and describes unscoped calls targeting the partner organization. Current OpenAPI now includes the header and its sunset. Treat the guide's omission statement as stale; validate effective runtime behavior before integration approval.

**Proposed mapping:** Bind region, partner identity, client org and target device/location to the authorized rule and execution request. Unit 6 must receive explicit immutable tenant context for each call. Unit 5 should preserve it in evidence. Unit 7 must not rely on conversational client selection as execution authority.

### P0-04 — Published permission scopes are useful but incomplete

**Documented:** OAuth defines `read`, `write`, and `physical`. For example, Custom Events reporting requires `read`; scene-query mutations/triggers require `write`; `POST /api/accesscontrol/unlockAccessControlledDoor` requires `physical`. The OAuth security description specifies `403` plus `WWW-Authenticate: Bearer error="insufficient_scope"` for missing scope. Current-user and current-partner permission endpoints expose functionality lists and device/location/client permission maps. Source: [OpenAPI security and permission schemas](https://api2.rhombussystems.com/api/openapi/public.json).

**Unknown:** The exact functionality/resource predicate for every operation, effective API-key role behavior, partner support-role restrictions, feature/licensing dependencies, and how quickly revocations affect existing sessions. Scope is not a complete permission matrix. The workbook makes this gap explicit per endpoint.

**Proposed mapping:** Retain ShiftFree rule-scoped authority and immediate revalidation before Unit 4 dispatch. Rhombus authorization is an additional provider check, not a replacement for AIROE or ShiftFree authorization.

### P0-05 — Event transport is documented; delivery certification remains open

**Documented:** [AsyncAPI 3.0](https://api-docs.rhombus.community/rhombus_asyncapi.json) defines US/EU WSS services at `ws[.eu].rhombussystems.com:8443/websocket`, STOMP 1.2, `/topic/change/{orgUuid}`, and `receiveOrgChanges`. It models generic changes and policy-alert changes. It requires a token API key in handshake headers, auth scheme in query parameters, CONNECT/CONNECTED and SUBSCRIBE, and describes 10-second heartbeats. Certificate credentials are unsupported for WebSocket.

**Conflict:** AsyncAPI places partner `x-auth-org` in the query; its description even says name or UUID. The [WebSocket authentication guide](https://api-docs.rhombus.community/websocket/authentication) places it in a header and describes an authenticated session prerequisite. The partner guide uses a query parameter. Confirm the supported placement, strict identifier format and session behavior with Rhombus. Do not silently accept a name as the tenant authority identifier.

**Documented:** [Webhooks](https://api-docs.rhombus.community/webhooks) send JSON POSTs to a customer URL and expect `200 OK`. The sample links rule UUID, trigger, organization and device events. It is an example whose fields vary by trigger. OpenAPI includes webhook integration read/update/delete operations, V2 secret fields, and rules APIs. The customer-chosen URL is not a fixed Rhombus API endpoint.

**Unknown:** Webhook signature algorithm/header, secret use, replay window, retry/backoff policy, source identity verification, ordering, deduplication key guarantees, maximum payload and retention. A field named `webhookSecret` is not proof of an HMAC contract. For WebSocket, durable replay, resume cursors and guaranteed Custom Event coverage are not established. Proposed Unit 5 deduplication, gap detection and REST reconciliation require testing rather than assumed exactly-once delivery.

### P0-06 — HTTP success can contain application failure

**Documented:** Shared errors use `ApiErrorResponse`, including `error`, `errorCode`, `errorMsg`, `status`, `timestamp`, and `txid`, with legacy aliases. The catalog explicitly includes status-200 application failures. Door unlock success/error responses use a `type` discriminator (`SUCCESS`/`ERROR`) and error variants including `FAILED_SENDING_ACU_UNLOCK_REQUEST`, `DOOR_NOT_CONFIGURED_WITH_LOCK`, and `ACD_LICENSE_UNASSIGNED_OR_EXPIRED`. Source: [production error and unlock schemas](https://api2.rhombussystems.com/api/openapi/public.json).

**Conflict:** [Rate-limit guidance](https://api-docs.rhombus.community/rate-limits) documents a plain-text 429 and `Retry-After` in seconds, while current OpenAPI references a JSON `ApiErrorResponse` for 429. Preserve raw status, headers and body; confirm both forms. The global error catalog is not a promise that every listed code occurs on every operation.

**Proposed mapping:** Unit 6 distinguishes transport failure, application failure, accepted request and observed outcome. A successful unlock response cannot alone certify that a door physically changed state. On uncertain command completion, revalidate and reconcile before considering another attempt; do not blindly replay physical commands.

### P0-07 — MIND and MCP capabilities do not confer ShiftFree authority

**Documented product claim:** The October 14, 2026 [vendor-hosted MIND announcement](https://testcsp.rhombus.com/blog/rhombus-mind/) describes Console/mobile AI, real actions, user permissions and MCP. This vendor testcsp host is weaker publication evidence than a stable developer contract. Its availability and AI-policy conditions should be reconfirmed. No distinct stable external MIND conversational HTTP contract was established in this review.

The [API MCP guide](https://api-docs.rhombus.community/rhombus-mcp) describes a beta action server using an API key. It differs from the documentation-search MCP. Its tool descriptions are capability summaries, not complete HTTP endpoint contracts.

**Official source review:** [getTools.ts](https://github.com/RhombusSystems/rhombus-node-mcp/blob/main/src/tools/getTools.ts) separates shared, console and partner tool loading. This supports reviewing tool exposure explicitly; it does not prove enforcement at each downstream API. [get-org-information-tool.ts](https://github.com/RhombusSystems/rhombus-node-mcp/blob/main/src/tools/get-org-information-tool.ts) returns MCP `isError` when the provider body reports an error, otherwise JSON text plus `structuredContent`, with an open organization output record. These are source observations, not proof that every tool has equivalent checks.

Raw MCP source/API retrieval returned 404 despite browsable cached repository pages. Selected source was readable through the web index; no current commit or full tool-to-endpoint manifest could be pinned. Do not certify MCP partner header propagation, region selection, credential isolation or a complete tool inventory from this evidence.

**Proposed mapping:** FreeByrd in Unit 7 remains the gateway. Reviewed MCP requests go through Unit 6 and existing authority checks; physical effects stay under Unit 4. Tool hints such as `readOnlyHint` do not replace enforcement. MIND and external MCP are optional interfaces, not a new execution control plane.

### P1-01 — Evidence access has a scoped bearer-token boundary

**Documented:** `POST /api/org/generateFederatedSessionToken` accepts the exact field spelling `deviceUUid`, optional `domain`, and `durationSec` (default 3600, maximum 86400, longer values clamped). The domain is an origin including scheme, with no path/query/fragment. Invalid origins produce `400 VALIDATION_FAILED`; mismatches produce `403 DOMAIN_NOT_ALLOWED`. The description explicitly says Origin/Referer checking is not a security boundary against a non-browser token holder. Source: [token schema](https://api2.rhombussystems.com/api/openapi/public.json).

The [official player example](https://github.com/RhombusSystems/player-example/blob/main/ai-context.md) and [React SDK](https://github.com/RhombusSystems/rhombus-react-sdk) corroborate server-held API keys, media URI discovery and federated media access. They are examples, not permission certifications.

**Proposed mapping:** Unit 6 controls provider tokens and media discovery. Unit 5 retains evidence identity, source times, retrieval provenance, integrity hashes and access history under the existing architecture. Keep ephemeral media URLs separate from durable evidence records. Clip availability/progress, licensing, source retention and frame-to-event correspondence require live verification.

## Certification interpretation and next gates

All workbook HTTP rows are **D1: published schema extracted; not live certified**. This means extraction and local reference validation, not an endorsement by Rhombus. Conflicts and missing constraints prevent calling the entire runtime contract complete.

| Gate                               | Required evidence                                                                                                               | Present status                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Documentation extraction           | Exact method/path, schemas, operation security, documented errors and source identity                                           | Complete for downloaded OpenAPI; zero unresolved local operation references |
| Vendor contract clarification      | Role/resource matrix, transport conflicts, four-type semantics, secret/signature and delivery contract                          | Open                                                                        |
| Credentialed API validation        | US/EU routing, correct client context, denied cross-client calls, revoked/expired credentials, malformed inputs and body errors | Not run                                                                     |
| Equipment validation               | Actual events, latency, media/evidence correspondence, physical state before/after, lost connectivity and failed execution      | Not run                                                                     |
| ShiftFree architectural acceptance | Rule-scoped authority, revalidation, AIROE, controlled execution and verified-outcome evidence                                  | Pending original-chat review                                                |

Ask the Rhombus technical partner first for: (1) the exact per-operation role/resource matrix; (2) authoritative WebSocket partner auth and replay behavior; (3) webhook verification and retry specification; (4) Custom Event TEXT/range/unknown semantics and event transport examples; (5) credentials and test equipment with appropriate feature entitlements. Then select a small, explicitly authorized test matrix covering read-only discovery, prompt observation, evidence retrieval, and finally controlled physical execution. No credentials should be pasted into the original chat.

Bring back all three deliverables together. Review the proposed change log against the established ShiftFree baseline before adopting any amendment.
