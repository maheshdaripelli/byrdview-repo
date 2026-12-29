# Rhombus Architecture Change Log

Date: October 20, 2026. **Proposed amendments only. None applied or approved.** No backend code changed. This log is for architectural review in the original ShiftFree–Rhombus chat.

The baseline remains Unit 6 provider adapter, Unit 5 ingress/evidence, Unit 4 controlled physical execution, Unit 7 FreeByrd gateway, rule-scoped authority and revalidation, verified outcomes, AIROE, and Rhombus-managed Custom Events with four bounded response types pending schema confirmation. AIROE's existing meaning and controls remain intact; no new definition is introduced.

## Proposed amendments

### RAC-01 — Add a versioned provider-contract register

**Proposed wording:** Unit 6 maintains a reviewed Rhombus capability register keyed by HTTP method, exact path, schema snapshot hash, credential type, region and tenant context. A documented capability is distinct from a credential-tested capability and from a physically verified capability.

**Evidence:** [Production OpenAPI](https://api2.rhombussystems.com/api/openapi/public.json) contains 1,030 operations; the separately downloaded [official CLI specification](https://github.com/RhombusSystems/rhombus-cli/blob/main/openapi.json) contains 891 paths. Versions and sources drift.

**Acceptance condition:** Approve the minimum integration subset, pin reviewed source snapshots and record documentation conflicts. No D1 row may be presented as live certified.

### RAC-02 — Bind every provider call to explicit tenant and region

**Proposed wording:** Unit 7 passes an authorized tenant identity to Unit 6. Unit 6 constructs immutable request context including partner/org credential identity, target client RUUID, region, device/location and rule identity. Provider context must not be inferred from the most recently discussed client. Unit 5 records the context with the request and outcome.

**Evidence:** OpenAPI describes `x-auth-org`, `INVALID_AUTH_ORG`, `PARTNER_CLIENT_ACCESS_DENIED`, and the January 5, 2027 sunset for unscoped partner calls outside partner endpoints. The [partner guide](https://api-docs.rhombus.community/partner-api-calls) has stale omission wording.

**Acceptance condition:** Confirm role delegation and partner-level body targeting. Later credentialed tests must demonstrate allowed client routing and denied cross-client access. Preserve rule-scoped authority and revalidation.

### RAC-03 — Formalize the four-type observation boundary without expanding authority

**Proposed wording:** Rhombus continues to execute Custom Events. Unit 6 preserves provider type and raw result, then validates observations against the reviewed ShiftFree bounded response contract. The documented provider enum is `COUNT`, `PERCENT`, `BOOLEAN`, `TEXT`. Missing, invalid, refused, stale or ambiguous observations cannot establish an executable condition. TEXT remains bounded observation data.

**Evidence:** `PromptTypeEnum`, `PromptConfigurationType` and string-valued `SceneQueryReportEvent.value` in [production schemas](https://api2.rhombussystems.com/api/openapi/public.json).

**Acceptance condition:** Confirm range/scale, boolean encoding, TEXT bounds, unknown/refusal semantics and schema evolution. Preserve the four bounded response types pending this confirmation. Do not adopt generic free-form AI commands as another response type.

### RAC-04 — Record observation lineage and distinguish aggregates

**Proposed wording:** Unit 5 associates an observation with organization, device facet, prompt/configuration identity, source timestamp, receipt timestamp, raw value/type, check condition and available frame references. Proposed additional fields such as configuration revision or evidence hash must be generated and labeled as ShiftFree metadata when Rhombus does not supply them. Aggregation windows and device timezone are retained with aggregate results.

**Evidence:** Raw reports and numeric/binary count contracts, including local-time aggregation, in [OpenAPI](https://api2.rhombussystems.com/api/openapi/public.json).

**Acceptance condition:** Confirm event-to-frame linkage, retention and configuration revision behavior. A report count or a provider check condition alone does not certify a physical outcome.

### RAC-05 — Add transport-specific ingress profiles

**Proposed wording:** Unit 6 owns Rhombus connection/authentication translation. Unit 5 owns validated ingestion, duplicate handling, source/receipt time, evidence capture and gap records. Webhook and STOMP/WSS profiles remain separate until their schemas and guarantees are confirmed. Neither transport receives assumed exactly-once delivery or durable replay semantics.

**Evidence:** [AsyncAPI](https://api-docs.rhombus.community/rhombus_asyncapi.json), [WebSocket authentication](https://api-docs.rhombus.community/websocket/authentication), and [webhook guide](https://api-docs.rhombus.community/webhooks). Sources conflict on partner `x-auth-org` header versus query placement. Webhook secret fields do not specify a signing algorithm.

**Acceptance condition:** Obtain authoritative authentication, signature/replay protection, delivery/retry, ordering and loss-recovery contracts. Confirm that the selected Custom Event is transported with sufficient identity and evidence context. REST reconciliation is a proposed recovery strategy pending retention/window validation.

### RAC-06 — Normalize failures without confusing acceptance and completion

**Proposed wording:** Unit 6 preserves HTTP status, provider transaction ID, relevant headers and application failure fields. It distinguishes transport failure, provider rejection, acceptance and unknown completion. Unit 4 records physical execution separately from Unit 5 verified-outcome evidence. Uncertain completion triggers reconciliation and revalidation before another physical attempt.

**Evidence:** OpenAPI includes `error/errorCode` within 200 bodies and `SUCCESS/ERROR` unlock discriminators. [Rate-limit guidance](https://api-docs.rhombus.community/rate-limits) conflicts with OpenAPI over the 429 body format.

**Acceptance condition:** Handle JSON and non-JSON errors, respect documented retry timing for safe requests, and test command timeout/duplicate behavior. No blanket automatic retry policy for physical actions is authorized by this amendment.

### RAC-07 — Keep physical authorization in Unit 4

**Proposed wording:** A provider `physical` scope or successful MCP invocation does not grant ShiftFree execution authority. Unit 4 continues to require rule-scoped authority and immediate revalidation of tenant, target, action, current state, evidence freshness and existing AIROE controls before dispatch through Unit 6. Unit 5 records subsequent state evidence and unresolved outcomes.

**Evidence:** The unlock operation requires OAuth `physical`, but the published role/resource predicate is incomplete and the response can report controller-send failure. See [access-control contracts](https://api2.rhombussystems.com/api/openapi/public.json).

**Acceptance condition:** Verify provider permissions with a least-privilege test role and hardware. Define the appropriate state sensor/evidence for each approved action in the existing rule model. Do not interpret an API response as physical verification.

### RAC-08 — Treat MIND/MCP as reviewed interfaces through FreeByrd

**Proposed wording:** Unit 7 FreeByrd remains the gateway for ShiftFree AI/tool interaction. Any Rhombus MCP capability must be allowlisted against the reviewed Unit 6 contract. Physical tools continue through Unit 4 controls. MIND and the documentation MCP do not create alternative ShiftFree authority paths. Provider tool hints and natural-language intent are not authorization evidence.

**Evidence:** [API MCP guide](https://api-docs.rhombus.community/rhombus-mcp), official [tool loader source](https://github.com/RhombusSystems/rhombus-node-mcp/blob/main/src/tools/getTools.ts), and [organization tool source](https://github.com/RhombusSystems/rhombus-node-mcp/blob/main/src/tools/get-org-information-tool.ts). Reviewed source shows distinct caller tool sets and structured/error responses; it does not establish complete enforcement or a pinned release contract.

**Acceptance condition:** Pin and review the effective tool manifest, input/output schemas, partner context propagation, regions and credential isolation. Confirm whether any required MIND function has a supported external interface. Product announcements alone are insufficient.

### RAC-09 — Separate ephemeral media access from durable evidence

**Proposed wording:** Unit 6 keeps API keys server-side and issues only appropriately scoped, short-lived media access where required. Unit 5 records evidence provenance and integrity independently of expiring access URLs. Origin restrictions supplement bearer-token protection and do not establish trusted caller identity outside a browser.

**Evidence:** `Org_GenerateFederatedSessionTokenRequest` documents `deviceUUid`, duration limits and Origin/Referer limitations in [OpenAPI](https://api2.rhombussystems.com/api/openapi/public.json). The [official React SDK](https://github.com/RhombusSystems/rhombus-react-sdk) corroborates backend token issuance and media discovery.

**Acceptance condition:** Confirm evidence retention, allowed retrieval, token revocation and source-to-clip correlation against the existing Unit 5 policy. No new retention period or broader sharing permission is proposed.

### RAC-10 — Require staged certification evidence

**Proposed wording:** Capability status progresses only with recorded evidence: published documentation, resolved contract ambiguities, credentialed authorization tests, hardware/event tests, and ShiftFree architectural acceptance. Certification is per capability and environment. Unverified rows remain unavailable for claims of live certification.

**Evidence:** This exercise performed read-only public-source research and local artifact validation. It had no keys or hardware.

**Acceptance condition:** The original architectural review selects the approved subset and its success/failure criteria. Later live tests include feature/role denial, malformed tenant context, stale evidence, lost transport, application errors, uncertain execution and verified state outcomes.

## Review disposition

All RAC entries remain **Proposed — awaiting original-chat architectural review**. The workbook and findings document provide the supporting evidence and open questions. None alters unit ownership, grants execution authority, replaces AIROE or claims a tested provider deployment.
