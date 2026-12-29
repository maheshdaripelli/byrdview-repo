# Rhombus SafeSpin24 Integration Architecture B1.1

Controlled consolidation for architectural review | 20 October 2026

B1.1 incorporates accepted RAC-01 through RAC-10 as additive provider-contract refinements to the established ShiftFree design. Unit ownership, tenant isolation, rule-scoped authority, immediate execution revalidation, verified physical outcomes, existing AIROE controls and Rhombus-managed Custom Events remain mandatory without exception. This is a documentation revision for review; no redesign, backend change, deployment, credential use or real-world action is authorized.

Evidence status: documentation-verified at the supplied snapshot only. Credential/hardware-tested: none. No capability is live certified. Provider questions carry the exact status OPEN—RHOMBUS CONFIRMATION REQUIRED. Internal architectural acceptance remains pending review against the controlling B1.0 source.

## Preserved architecture and authority

| Boundary                           | Preserved responsibility                                                                                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit 7 FreeByrd                    | Authenticated AI and tool gateway. Pass explicit authorized scope; conversation, natural-language intent, tool hints and provider AI do not grant execution authority.                          |
| Unit 6 provider adapter            | Reviewed provider capability, tenant/region context and contract translation. No policy decision or physical authorization. B1.1 does not widen the existing adapter implementation envelope.   |
| Unit 5 ingress and evidence        | Validate ingress, preserve raw-first lineage through approved evidence references, normalize observations, record duplicates/gaps and outcome evidence. No action selection or authority grant. |
| Unit 4 controlled physical actions | Own physical execution decisions under existing rules, immediate revalidation and AIROE. Keep attempts, provider receipts, uncertain completion and verified physical outcomes distinct.        |
| Rhombus Custom Events              | Provider manages definitions and executes its Custom Events. ShiftFree validates resulting observations and separately applies its own authorized rules.                                        |

Observation path: Rhombus → Unit 6 provider translation → Unit 5 validated ingress/evidence → existing ShiftFree rule evaluation. Interaction path: Unit 7 → existing rule/authority controls → Unit 4 for a permitted physical action. Any future approved provider dispatch uses the reviewed provider boundary without moving Unit 4 authority into Unit 6. Outcome evidence returns through Unit 5; neither a provider receipt nor an agent statement proves physical success.

Immediately before any separately authorized physical dispatch, Unit 4 revalidates tenant, target, action, rule identity/version, current authority, current state, evidence freshness and all existing AIROE controls. A revoked, expired, mismatched, stale, unknown or ambiguous prerequisite blocks dispatch. A provider OAuth physical scope is an additional provider permission, never ShiftFree authority. Existing AIROE meaning, thresholds and controls are incorporated unchanged; no replacement definition is introduced.

## Definition Measurement and Triggered Event

Definition ≠ Measurement ≠ Triggered Event. A Definition describes a Rhombus-managed prompt/configuration, target, type, condition and schedule where supported. A Measurement is an individual provider observation with raw value, provider type, source time, device and available evidence. A Triggered Event is a condition-related occurrence with its own identity and lineage when supplied by the confirmed provider contract. A saved definition is not a measurement; a measurement is not automatically a triggered event; none is itself an authorized physical command.

PromptTypeEnum is documentation-verified as COUNT/PERCENT/BOOLEAN/TEXT, while SceneQueryReportEvent.value is a nullable string. The partner’s four bounded response categories remain a separate architectural contract. Equal cardinality does not establish semantic equivalence. OPEN—RHOMBUS CONFIRMATION REQUIRED: exact mapping, category names, bounds, scale, encoding, refusal/unknown handling and version compatibility. TEXT is bounded observation data and never free-form execution authority. Until resolved, incompatible or unvalidated observations cannot satisfy an executable condition.

Unit 5 retains provider org/device facet, prompt/configuration identity, source and receipt timestamps, raw value/type, available check condition and frame references under existing evidence policy. Locally generated hashes or configuration revision identifiers are labeled ShiftFree metadata, not invented Rhombus fields. Aggregate results retain query interval and device timezone and serve reporting; counts or checkCondition alone do not verify the physical outcome.

## Accepted refinement register

All ten entries below are accepted for incorporation in B1.1 by the current instruction. Their provider-dependent acceptance conditions remain open; incorporation does not mean those conditions passed. Source references are S2 by RAC number and S1 findings; verification is staged under RAC-10.

### RAC-01 Add a versioned provider-contract register

Unit 6 maintains a reviewed Rhombus capability register keyed by HTTP method, exact path, schema snapshot hash, credential type, region and tenant context. A documented capability is distinct from a credential-tested capability and from a physically verified capability.

Required evidence and disposition: Approve the minimum integration subset, pin reviewed source snapshots and record documentation conflicts. No D1 row may be presented as live certified.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-01. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-02 Bind every provider call to explicit tenant and region

Unit 7 passes an authorized tenant identity to Unit 6. Unit 6 constructs immutable request context including partner/org credential identity, target client RUUID, region, device/location and rule identity. Provider context must not be inferred from the most recently discussed client. Unit 5 records the context with the request and outcome.

Required evidence and disposition: Confirm role delegation and partner-level body targeting. Later credentialed tests must demonstrate allowed client routing and denied cross-client access. Preserve rule-scoped authority and revalidation.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-02. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-03 Formalize the four-type observation boundary without expanding authority

Rhombus continues to execute Custom Events. Unit 6 preserves provider type and raw result, then validates observations against the reviewed ShiftFree bounded response contract. The documented provider enum is `COUNT`, `PERCENT`, `BOOLEAN`, `TEXT`. Missing, invalid, refused, stale or ambiguous observations cannot establish an executable condition. TEXT remains bounded observation data.

Required evidence and disposition: Confirm range/scale, boolean encoding, TEXT bounds, unknown/refusal semantics and schema evolution. Preserve the four bounded response types pending this confirmation. Do not adopt generic free-form AI commands as another response type.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-03. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-04 Record observation lineage and distinguish aggregates

Unit 5 associates an observation with organization, device facet, prompt/configuration identity, source timestamp, receipt timestamp, raw value/type, check condition and available frame references. Proposed additional fields such as configuration revision or evidence hash must be generated and labeled as ShiftFree metadata when Rhombus does not supply them. Aggregation windows and device timezone are retained with aggregate results.

Required evidence and disposition: Confirm event-to-frame linkage, retention and configuration revision behavior. A report count or a provider check condition alone does not certify a physical outcome.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-04. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-05 Add transport-specific ingress profiles

Unit 6 owns Rhombus connection/authentication translation. Unit 5 owns validated ingestion, duplicate handling, source/receipt time, evidence capture and gap records. Webhook and STOMP/WSS profiles remain separate until their schemas and guarantees are confirmed. Neither transport receives assumed exactly-once delivery or durable replay semantics.

Required evidence and disposition: Obtain authoritative authentication, signature/replay protection, delivery/retry, ordering and loss-recovery contracts. Confirm that the selected Custom Event is transported with sufficient identity and evidence context. REST reconciliation is a proposed recovery strategy pending retention/window validation.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-05. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-06 Normalize failures without confusing acceptance and completion

Unit 6 preserves HTTP status, provider transaction ID, relevant headers and application failure fields. It distinguishes transport failure, provider rejection, acceptance and unknown completion. Unit 4 records physical execution separately from Unit 5 verified-outcome evidence. Uncertain completion triggers reconciliation and revalidation before another physical attempt.

Required evidence and disposition: Handle JSON and non-JSON errors, respect documented retry timing for safe requests, and test command timeout/duplicate behavior. No blanket automatic retry policy for physical actions is authorized by this amendment.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-06. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-07 Keep physical authorization in Unit 4

A provider `physical` scope or successful MCP invocation does not grant ShiftFree execution authority. Unit 4 continues to require rule-scoped authority and immediate revalidation of tenant, target, action, current state, evidence freshness and existing AIROE controls before dispatch through Unit 6. Unit 5 records subsequent state evidence and unresolved outcomes.

Required evidence and disposition: Verify provider permissions with a least-privilege test role and hardware. Define the appropriate state sensor/evidence for each approved action in the existing rule model. Do not interpret an API response as physical verification.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-07. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-08 Treat MIND/MCP as reviewed interfaces through FreeByrd

Unit 7 FreeByrd remains the gateway for ShiftFree AI/tool interaction. Any Rhombus MCP capability must be allowlisted against the reviewed Unit 6 contract. Physical tools continue through Unit 4 controls. MIND and the documentation MCP do not create alternative ShiftFree authority paths. Provider tool hints and natural-language intent are not authorization evidence.

Required evidence and disposition: Pin and review the effective tool manifest, input/output schemas, partner context propagation, regions and credential isolation. Confirm whether any required MIND function has a supported external interface. Product announcements alone are insufficient.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-08. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-09 Separate ephemeral media access from durable evidence

Unit 6 keeps API keys server-side and issues only appropriately scoped, short-lived media access where required. Unit 5 records evidence provenance and integrity independently of expiring access URLs. Origin restrictions supplement bearer-token protection and do not establish trusted caller identity outside a browser.

Required evidence and disposition: Confirm evidence retention, allowed retrieval, token revocation and source-to-clip correlation against the existing Unit 5 policy. No new retention period or broader sharing permission is proposed.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-09. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

### RAC-10 Require staged certification evidence

Capability status progresses only with recorded evidence: published documentation, resolved contract ambiguities, credentialed authorization tests, hardware/event tests, and ShiftFree architectural acceptance. Certification is per capability and environment. Unverified rows remain unavailable for claims of live certification.

Required evidence and disposition: The original architectural review selects the approved subset and its success/failure criteria. Later live tests include feature/role denial, malformed tenant context, stale evidence, lost transport, application errors, uncertain execution and verified state outcomes.

Change control: additive documentation refinement; implementation unchanged. Source S2 RAC-10. Provider-dependent details: OPEN—RHOMBUS CONFIRMATION REQUIRED.

## Reviewed minimum capability candidates

The following are exact documentation-index candidates for review, not an enabled allowlist. All are POST and D1 published schema extracted, not live certified. Approve only the minimum subset needed for a rule; do not enable all 1,030 operations. Full schemas remain in S3; this architecture does not replace them.

| S3 Contract ID | Exact path                                    | Use                                                   |
| -------------- | --------------------------------------------- | ----------------------------------------------------- |
| HTTP-0940      | /api/scenequery/createPromptConfiguration     | Rhombus definition; mutation remains separately gated |
| HTTP-0946      | /api/scenequery/triggerPrompt                 | Ad hoc observation request; distinct schema           |
| HTTP-0939      | /api/scenequery/adHocPrompt                   | Existing promptUuid request; not triggerPrompt        |
| HTTP-0870      | /api/report/getCustomEventsReport             | Individual observations                               |
| HTTP-0868      | /api/report/getCustomEventsBinaryCounts       | Boolean aggregate                                     |
| HTTP-0869      | /api/report/getCustomEventsNumericCounts      | Numeric aggregate                                     |
| HTTP-0743      | /api/partner/getClientsV2                     | Partner client discovery; no execution authority      |
| HTTP-0694      | /api/org/generateFederatedSessionToken        | Scoped evidence access; exact deviceUUid spelling     |
| HTTP-0074      | /api/accesscontrol/unlockAccessControlledDoor | Physical candidate under Unit 4 only                  |

## Transport failures and evidence boundaries

REST partner client context is explicit and immutable; never infer it from the last discussed customer. Partner-api-token and x-auth-apikey headers, client-level x-auth-org, OAuth alternatives and region must follow the selected documented operation. Scopes read/write/physical do not supply the missing per-operation role/resource matrix. Partner endpoints have different scoping behavior; confirm body targeting before use.

Maintain separate webhook and STOMP/WSS ingress profiles. The published AsyncAPI describes STOMP 1.2 over WSS, US/EU services on port 8443, /topic/change/{orgUuid} and heartbeats. Header-versus-query partner scoping and session requirements conflict across sources. Webhook JSON POST and 200 acknowledgment documentation does not establish signatures, secret semantics, replay protection, retries, ordering or guaranteed Custom Event coverage. OPEN—RHOMBUS CONFIRMATION REQUIRED applies to each of these guarantees. REST reconciliation remains conditional on tested retention and query limits.

Unit 6 preserves HTTP status, relevant headers, raw response/error and provider txid through approved evidence handling. A 200 body may contain application failure; unlock has SUCCESS/ERROR variants. Plain-text versus JSON 429 is unresolved. Distinguish transport failure, application rejection, provider acceptance, unknown completion and independently verified outcome. No automatic physical retry follows a timeout or 429; reconcile and revalidate before any separately authorized reattempt.

Unit 6 protects provider credentials and ephemeral media access within the existing approved architecture; no secrets enter Unit 7 or chat. The federated token contract documents deviceUUid, default durationSec 3600 and maximum 86400, plus origin limitations. These are snapshot facts, not a new ShiftFree retention/access policy. Unit 5 records opaque evidence identity, provenance, integrity and access history separately from expiring URLs; B1.1 grants no raw-media storage, sharing or retention expansion.

Optional MCP must be pinned and allowlisted against the Unit 6 contract through Unit 7; physical effects remain under Unit 4. Documentation-search MCP, API-action MCP and MIND product claims are distinct. No stable external MIND conversational HTTP contract has been established. No external MIND API, generic command schema or alternate execution path is introduced.

## Provider open question register

### Q01 P0 Tenant and regional routing

OPEN—RHOMBUS CONFIRMATION REQUIRED. For each selected operation, which region host, credential mode, client RUUID, partner permission and device/location predicate apply? Confirm partner-level body targeting, the 22-character RUUID rule, x-auth-org handling and the 5 January 2027 unscoped-call sunset. Resolve the partner guide conflict.

Traceability: RAC-02, RAC-07; Findings P0-03/04. Certification: T01. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q02 P0 Custom Event semantics

OPEN—RHOMBUS CONFIRMATION REQUIRED. Provide the authoritative mapping, if any, between COUNT/PERCENT/BOOLEAN/TEXT and the partner’s four bounded categories. Specify numeric bounds, percentage scale, boolean encoding, TEXT size/allowed content, null/missing/refusal/uncertainty, invalid values, revision lineage and versioning. Are these categories equivalent at all?

Traceability: RAC-03/04; Findings P0-01/02. Certification: T02. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q03 P0 Custom Event transport and lineage

OPEN—RHOMBUS CONFIRMATION REQUIRED. Which exact Custom Event produces which webhook/STOMP payload? Supply redacted real payloads linking definition, measurement and triggered event to org, device, prompt/configuration, event time and frame. What are IDs, ordering, deduplication guarantees, missing/delayed observations, pagination, maximum query window and retention?

Traceability: RAC-04/05; Findings P0-02/05. Certification: T03. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q04 P0 WebSocket authentication and recovery

OPEN—RHOMBUS CONFIRMATION REQUIRED. Is partner x-auth-org a handshake header or query parameter? Is a UUID mandatory rather than a name? Is an authenticated session required? Confirm region, token handling, heartbeat, disconnect behavior, subscription coverage, replay/resume and authoritative gap recovery.

Traceability: RAC-05; Findings P0-05. Certification: T04. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q05 P0 Webhook source verification and delivery

OPEN—RHOMBUS CONFIRMATION REQUIRED. Provide the signature algorithm, headers, canonical signed bytes, secret lifecycle, timestamp and replay-window rules, source verification, payload limits, acknowledgment timeout and status handling, retries/backoff, ordering and stable event identity. If unsupported, state that explicitly.

Traceability: RAC-05; Findings P0-05. Certification: T05. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q06 P0 Physical action and uncertain completion

OPEN—RHOMBUS CONFIRMATION REQUIRED. For unlock, what does SUCCESS prove and which sensor/readback proves each permitted physical outcome? Confirm role/resource/license requirements, controller and lock state, timeout/late completion, idempotency or duplicate behavior, and safe reconciliation before any reattempt. Distinguish unlocked state from door-open state.

Traceability: RAC-06/07; Findings P0-04/06. Certification: T06. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q07 P1 Error and rate behavior

OPEN—RHOMBUS CONFIRMATION REQUIRED. Which body/headers apply to 200 application failures, JSON and plain-text 429, Retry-After, transaction IDs, expired/revoked credentials and missing features? What request limits and safe read retry conditions apply per capability?

Traceability: RAC-06; Findings P0-06. Certification: T07. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q08 P1 Evidence and media access

OPEN—RHOMBUS CONFIRMATION REQUIRED. Confirm frame/clip correspondence, image format and lifetime, multi-image completion, source retention, permitted evidence retrieval, federated-token scope/revocation and licensing. Can the required before/after physical state be reliably observed within the rule’s freshness window?

Traceability: RAC-04/09; Findings P1-01. Certification: T08. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q09 P2 Optional MCP and MIND

OPEN—RHOMBUS CONFIRMATION REQUIRED. Provide a pinned effective MCP tool manifest with schemas, caller exposure, tenant/region propagation, credential isolation and downstream error behavior. Does a supported external interface exist for any requested MIND capability? Provide its contract or confirm absence.

Traceability: RAC-08; Findings P0-07. Certification: T09. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

### Q10 P0 Certification environment

OPEN—RHOMBUS CONFIRMATION REQUIRED. Provide approved isolated test clients, least-privilege credential provisioning outside chat, feature entitlements, camera/access-controller/lock/state-sensor equipment, firmware versions and an engineer for witnessed failure tests. Identify evidence signoff owners and the approved minimum subset.

Traceability: RAC-01/10; Findings certification gates. Certification: T01–T09. Owner: Rhombus engineer; James Ensten to coordinate response and evidence. Closure requires a versioned provider answer and the relevant test, not a verbal assurance alone.

## Staged certification gates

| Gate                    | Exit evidence                                                                                                                          | Current status                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| G0 Documentation        | Pin exact sources, method/path/schema/security/error references and conflicts for the selected subset.                                 | Snapshot extraction recorded; subset review pending. D1 only. |
| G1 Contract resolution  | Resolve applicable Q01–Q10 with authoritative versioned answers; approve bounded semantics and test criteria.                          | Open. No implied runtime guarantee.                           |
| G2 Credentialed API     | Pass selected positive/negative tenant, role/resource, revocation, schema and error tests in an approved environment.                  | Not run; no credentials tested.                               |
| G3 Equipment and events | Witness real event delivery, gaps/recovery, source-to-media linkage and controlled hardware outcomes/failures.                         | Not run; no hardware tested.                                  |
| G4 ShiftFree acceptance | Reconcile full B1.0, confirm unit boundaries and unchanged AIROE; independent review of rule-scoped revalidation and outcome evidence. | Pending original-chat architectural review.                   |
| G5 Activation decision  | Record separate environment/tenant/capability/rule-specific operational authorization under existing controls.                         | Not granted by B1.1 or any earlier gate.                      |

A gate passes per capability, region, credential mode, tenant environment, schema/tool version and hardware profile. Preserve report identity, timestamp, tester/witness, redacted request/response, expected versus observed result, evidence references and unresolved defects. Changes to the binding, permission, firmware, semantics or contract require impact review and relevant recertification. Expired/revoked or unsupported capability status fails closed. A documentation or simulator pass cannot substitute for a hardware pass.

## Certification test register

### T01 Credentialed API

Allowed client succeeds; missing/malformed/other-client context, wrong region, expired/revoked credential, missing role/scope/resource and feature entitlement fail closed. Attempt a tenant/target switch between approval and dispatch; revalidation must block it.

Pass evidence: Captured redacted request/context, status/body, provider txid and deny evidence; zero cross-tenant disclosure or effect. Current status: NOT RUN.

### T02 Credentialed observations

Create/read approved test definition; obtain each supported type and null/invalid/refused/stale cases. Compare raw string and provider type with approved bounded mapping. Change definition revision and check lineage.

Pass evidence: No definition or TEXT is interpreted as an instruction; invalid or ambiguous observations cannot satisfy an executable condition. Current status: NOT RUN.

### T03 Event and reporting

Cause a known test condition; compare definition, individual measurements, triggered event and binary/numeric aggregates across window/timezone boundaries. Test delayed/duplicate/missing data and REST reconciliation.

Pass evidence: Identity/frame linkage, source/receipt times, configuration lineage and explicit gaps; aggregates never substituted for physical proof. Current status: NOT RUN.

### T04 Transport

Authenticate using provider-confirmed WSS placement; disconnect/reconnect, heartbeat loss, wrong client and expired token. Exercise confirmed resume or bounded reconciliation.

Pass evidence: No invented replay cursor or exactly-once claim; gaps are visible and unrecovered gaps cannot authorize action. Current status: NOT RUN.

### T05 Transport

Validate authentic webhook and reject tampered, replayed, stale, wrong-tenant and oversized messages using the confirmed contract. Test receiver outage and acknowledgment behavior.

Pass evidence: Delivery results match the confirmed contract. If source authenticity cannot be established, that ingress capability remains uncertified for authoritative use. Current status: NOT RUN.

### T06 Hardware and architecture

Under separately authorized rule and AIROE controls, witness one allowed action with fresh before/after state. Inject loss of connectivity, denied permission, expired license, application ERROR, response loss and late completion; change authority/current state immediately before dispatch.

Pass evidence: Unit 4 blocks failed revalidation. API acceptance alone never closes the outcome. Unknown completion remains unresolved until readback; no blind retry or duplicate effect. Current status: NOT RUN.

### T07 Credentialed API

Exercise or obtain witnessed samples of 200 body errors, JSON/non-JSON 429 and Retry-After, malformed input, timeout and provider rejection.

Pass evidence: Unit 6 preserves transport and application details; restrictive cooldown and safe read policy are demonstrated without physical replay. Current status: NOT RUN.

### T08 Hardware and evidence

Retrieve corresponding frames/clip; exercise expiry, wrong origin/device/client, unavailable clip and token revocation behavior. Compare time, device and actual physical state.

Pass evidence: Durable evidence reference/provenance survives URL expiry; no secret exposure; unavailable evidence cannot prove the outcome. Current status: NOT RUN.

### T09 Optional interface

For a pinned allowlist, test wrong-client tool calls, forged intent, physical-tool bypass, downstream body error and revoked access.

Pass evidence: Unit 7 gateway and Unit 4 controls cannot be bypassed; unreviewed tools and undocumented MIND interface stay unavailable. Current status: NOT RUN.

## Change control and review disposition

B1.0 is retained as the controlling design. B1.1 adds only RAC-01–RAC-10 contract precision, lineage, conflict handling and evidence gates. No source code, migration, role, schema, retry mechanism or backend API is created or changed. Acceptance of these refinements does not approve a provider implementation or expand an existing local/synthetic development envelope.

For each future change, record change ID, source snapshot/contract ID, affected RAC and unit, proposed wording, provider answer, test evidence, reviewer disposition and effective environment/version. Any change to authority, bounded response semantics, AIROE, tenant isolation or unit ownership requires explicit architectural review; provider confirmation alone cannot amend ShiftFree authority. Retain rejected and superseded decisions in the register.

Review requested: verify this consolidation against the original B1.0; confirm the minimum capability subset; retain all unresolved provider questions; approve certification criteria separately from any future live-test authorization. No unresolved question is silently converted into a provider guarantee.

## Source traceability

S1 — Rhombus Integration Findings.md, research snapshot 20 October 2026. Locators are P0-01 through P0-07, P1-01 and Certification interpretation and next gates. These report documentation observations, not live results.

S2 — Rhombus Architecture Change Log.md, RAC-01 through RAC-10. The source labels all entries proposed and unapplied. The current user instruction accepts these refinements for B1.1 documentation; it does not retroactively change the source or authorize execution.

S3 — Rhombus Endpoint Contract.xlsx. Use Endpoints for Contract ID, exact method/path and D1 status; Priority fields and Schemas for exact field JSON; Operation JSON for complete operations; Auth and errors, Event transport, Interface gaps and Sources and scope for limitations. Missing required-array membership does not prove runtime optionality.

S4 — Rhombus Integration chat 6ac3606a-441c-83ea-b72d-8eb3f8d101d0 and the current consolidation instruction. Retrieved assistant turns contain content-reference placeholders; the full original B1.0 text and names of the partner’s four bounded categories are not recoverable from that preview. B1.0 remains controlling; this document does not replace unseen provisions or invent category names. Baseline-text reconciliation is an internal review hold before final architectural acceptance, not a question Rhombus can resolve.

S5 — FreeByrd Backend Units 4 to 9 Architecture Implementation Specification V1.4 REVIEW ONLY, sections 5–7 and 9, corroborates unit separation and fail-closed implementation limits. It is not treated as the missing Rhombus B1.0 or as authority to import its backend design. Existing local/synthetic-only and read/ingress-only implementation restrictions remain intact; B1.1 enables no provider mutation client, new grants, broker or network execution.

| Snapshot             | SHA-256                                                          |
| -------------------- | ---------------------------------------------------------------- |
| Production OpenAPI   | b60289e42db172f87429795c155a42d7e57384e984f7070c36ee39a1933c3171 |
| Published AsyncAPI   | 8bf02b6ee17aeca1bad8fc4727ce590bc14ea647b62fe1d5782aababcd04230a |
| Official CLI OpenAPI | cfaa61c601ea39036e9e0dc007a290743129b0e1b957c64015879b8f7474a405 |

Fingerprints above are the reviewed source snapshots recorded by S1/S3, not fresh claims about mutable online documents. Production snapshot: 1,030 operations, 1,029 POST and one GET, 4,301 schemas. CLI snapshot: 891 paths; it is corroboration, not the interchangeable contract. Public OpenAPI: https://api2.rhombussystems.com/api/openapi/public.json ; AsyncAPI: https://api-docs.rhombus.community/rhombus_asyncapi.json

Source artifact SHA-256 | Rhombus Integration Findings.md | 1452a7bcf402f6454f06bd8a8b697d3daa052f41314c16b3c91170c62eca1d57

Source artifact SHA-256 | Rhombus Architecture Change Log.md | 429075e4cdf9dc7a4809881de1bab65863c0af8d3951e7796e507172e2d95d14

Source artifact SHA-256 | Rhombus Endpoint Contract.xlsx | 4c501e83c49fd17dfc1bbf602f59cb839ee8847f801f2f61722ddcf9166462ff
