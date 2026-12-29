# Rhombus Technical Partner Agenda

James Ensten and Rhombus engineer | 60 minute technical session | 20 October 2026

Purpose: obtain exact provider contracts and agree the evidence needed to certify a narrow SafeSpin24 integration subset. B1.1 retains ShiftFree Units 6, 5, 4 and 7, tenant isolation, rule-scoped authority, immediate revalidation, verified physical outcomes, existing AIROE and Rhombus-managed Custom Events. The meeting does not redesign ShiftFree or authorize backend changes or real-world actions.

Current evidence: documentation-verified at the 20 October snapshot; no credentialed API or hardware tests. Every provider question below is OPEN—RHOMBUS CONFIRMATION REQUIRED. James Ensten is asked to coordinate authoritative answers, test access and owners; the Rhombus engineer is asked to supply exact contracts, redacted payloads and witnessed test evidence. These are requested responsibilities, not recorded commitments.

## Prioritized meeting sequence

| Minutes | Priority and topic                    | Required result                                                                                      |
| ------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 0–5     | P0 Q10 and RAC-01/10                  | Choose smallest capability subset, test region/clients, engineer and evidence owner.                 |
| 5–15    | P0 Q01 tenant and permission boundary | Exact per-operation credential, role/resource, region and client-targeting matrix.                   |
| 15–27   | P0 Q02/Q03 Custom Events              | Bounded semantic mapping and real definition/measurement/trigger payload lineage.                    |
| 27–40   | P0 Q04/Q05 event transport            | Authoritative WSS auth; webhook verification/delivery; gap recovery contract.                        |
| 40–50   | P0 Q06 physical proof                 | Approved state sensor/readback, failure behavior and uncertain-completion tests.                     |
| 50–56   | P1 Q07/Q08 errors and evidence        | Error samples, rate policy, token/media retention and correlation evidence.                          |
| 56–60   | Decisions and owners                  | Record remaining blockers, named owner and agreed due date; defer optional Q09 to written follow-up. |

## Exact unresolved provider questions

### Q01 P0 Tenant and regional routing

For each selected operation, which region host, credential mode, client RUUID, partner permission and device/location predicate apply? Confirm partner-level body targeting, the 22-character RUUID rule, x-auth-org handling and the 5 January 2027 unscoped-call sunset. Resolve the partner guide conflict.

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-02, RAC-07; Findings P0-03/04 | Test T01

### Q02 P0 Custom Event semantics

Provide the authoritative mapping, if any, between COUNT/PERCENT/BOOLEAN/TEXT and the partner’s four bounded categories. Specify numeric bounds, percentage scale, boolean encoding, TEXT size/allowed content, null/missing/refusal/uncertainty, invalid values, revision lineage and versioning. Are these categories equivalent at all?

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-03/04; Findings P0-01/02 | Test T02

### Q03 P0 Custom Event transport and lineage

Which exact Custom Event produces which webhook/STOMP payload? Supply redacted real payloads linking definition, measurement and triggered event to org, device, prompt/configuration, event time and frame. What are IDs, ordering, deduplication guarantees, missing/delayed observations, pagination, maximum query window and retention?

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-04/05; Findings P0-02/05 | Test T03

### Q04 P0 WebSocket authentication and recovery

Is partner x-auth-org a handshake header or query parameter? Is a UUID mandatory rather than a name? Is an authenticated session required? Confirm region, token handling, heartbeat, disconnect behavior, subscription coverage, replay/resume and authoritative gap recovery.

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-05; Findings P0-05 | Test T04

### Q05 P0 Webhook source verification and delivery

Provide the signature algorithm, headers, canonical signed bytes, secret lifecycle, timestamp and replay-window rules, source verification, payload limits, acknowledgment timeout and status handling, retries/backoff, ordering and stable event identity. If unsupported, state that explicitly.

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-05; Findings P0-05 | Test T05

### Q06 P0 Physical action and uncertain completion

For unlock, what does SUCCESS prove and which sensor/readback proves each permitted physical outcome? Confirm role/resource/license requirements, controller and lock state, timeout/late completion, idempotency or duplicate behavior, and safe reconciliation before any reattempt. Distinguish unlocked state from door-open state.

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-06/07; Findings P0-04/06 | Test T06

### Q07 P1 Error and rate behavior

Which body/headers apply to 200 application failures, JSON and plain-text 429, Retry-After, transaction IDs, expired/revoked credentials and missing features? What request limits and safe read retry conditions apply per capability?

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-06; Findings P0-06 | Test T07

### Q08 P1 Evidence and media access

Confirm frame/clip correspondence, image format and lifetime, multi-image completion, source retention, permitted evidence retrieval, federated-token scope/revocation and licensing. Can the required before/after physical state be reliably observed within the rule’s freshness window?

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-04/09; Findings P1-01 | Test T08

### Q09 P2 Optional MCP and MIND

Provide a pinned effective MCP tool manifest with schemas, caller exposure, tenant/region propagation, credential isolation and downstream error behavior. Does a supported external interface exist for any requested MIND capability? Provide its contract or confirm absence.

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-08; Findings P0-07 | Test T09

### Q10 P0 Certification environment

Provide approved isolated test clients, least-privilege credential provisioning outside chat, feature entitlements, camera/access-controller/lock/state-sensor equipment, firmware versions and an engineer for witnessed failure tests. Identify evidence signoff owners and the approved minimum subset.

OPEN—RHOMBUS CONFIRMATION REQUIRED | RAC-01/10; Findings certification gates | Test T01–T09

## Certification tests and acceptance

Run only after separate approval of environment, credentials and any physical effect. Never place credentials in chat. The engineer should return sanitized evidence with exact operation or tool version, region/client, role/resource profile, hardware/firmware, time, expected/actual result, transaction IDs, payloads and evidence references. A provider answer closes a contract question; tests establish behavior only for the exercised binding.

### T01 Credentialed API

Allowed client succeeds; missing/malformed/other-client context, wrong region, expired/revoked credential, missing role/scope/resource and feature entitlement fail closed. Attempt a tenant/target switch between approval and dispatch; revalidation must block it.

Pass evidence: Captured redacted request/context, status/body, provider txid and deny evidence; zero cross-tenant disclosure or effect. Status: NOT RUN.

### T02 Credentialed observations

Create/read approved test definition; obtain each supported type and null/invalid/refused/stale cases. Compare raw string and provider type with approved bounded mapping. Change definition revision and check lineage.

Pass evidence: No definition or TEXT is interpreted as an instruction; invalid or ambiguous observations cannot satisfy an executable condition. Status: NOT RUN.

### T03 Event and reporting

Cause a known test condition; compare definition, individual measurements, triggered event and binary/numeric aggregates across window/timezone boundaries. Test delayed/duplicate/missing data and REST reconciliation.

Pass evidence: Identity/frame linkage, source/receipt times, configuration lineage and explicit gaps; aggregates never substituted for physical proof. Status: NOT RUN.

### T04 Transport

Authenticate using provider-confirmed WSS placement; disconnect/reconnect, heartbeat loss, wrong client and expired token. Exercise confirmed resume or bounded reconciliation.

Pass evidence: No invented replay cursor or exactly-once claim; gaps are visible and unrecovered gaps cannot authorize action. Status: NOT RUN.

### T05 Transport

Validate authentic webhook and reject tampered, replayed, stale, wrong-tenant and oversized messages using the confirmed contract. Test receiver outage and acknowledgment behavior.

Pass evidence: Delivery results match the confirmed contract. If source authenticity cannot be established, that ingress capability remains uncertified for authoritative use. Status: NOT RUN.

### T06 Hardware and architecture

Under separately authorized rule and AIROE controls, witness one allowed action with fresh before/after state. Inject loss of connectivity, denied permission, expired license, application ERROR, response loss and late completion; change authority/current state immediately before dispatch.

Pass evidence: Unit 4 blocks failed revalidation. API acceptance alone never closes the outcome. Unknown completion remains unresolved until readback; no blind retry or duplicate effect. Status: NOT RUN.

### T07 Credentialed API

Exercise or obtain witnessed samples of 200 body errors, JSON/non-JSON 429 and Retry-After, malformed input, timeout and provider rejection.

Pass evidence: Unit 6 preserves transport and application details; restrictive cooldown and safe read policy are demonstrated without physical replay. Status: NOT RUN.

### T08 Hardware and evidence

Retrieve corresponding frames/clip; exercise expiry, wrong origin/device/client, unavailable clip and token revocation behavior. Compare time, device and actual physical state.

Pass evidence: Durable evidence reference/provenance survives URL expiry; no secret exposure; unavailable evidence cannot prove the outcome. Status: NOT RUN.

### T09 Optional interface

For a pinned allowlist, test wrong-client tool calls, forged intent, physical-tool bypass, downstream body error and revoked access.

Pass evidence: Unit 7 gateway and Unit 4 controls cannot be bypassed; unreviewed tools and undocumented MIND interface stay unavailable. Status: NOT RUN.

## Gate decisions and meeting record

G0 pin selected contracts and source conflicts. G1 resolve applicable provider questions and bounded semantics. G2 pass credentialed API authorization/error tests. G3 pass equipment/event/evidence and physical-outcome tests. G4 complete ShiftFree architectural acceptance against B1.0 and unchanged AIROE. G5 is a separate operational activation decision. Each gate is per capability and environment; no documentation pass or successful API receipt proves a physical outcome.

Record each Q ID with authoritative source/version, answer, residual limitation, affected S3 Contract ID, test ID, named owner, agreed due date and disposition. Unanswered items retain OPEN—RHOMBUS CONFIRMATION REQUIRED. Do not mark retries, signatures, exact-once delivery, roles, schemas or MIND interfaces supported without evidence. Do not infer equivalence between COUNT/PERCENT/BOOLEAN/TEXT and the partner’s four bounded categories.

Requested pre-read and return package: B1.1; S1 findings; S2 RAC log; S3 workbook; authoritative auth/role matrix; typed payload examples including null/refusal; delivery/security specification; error samples; media/state readback contract; and an isolated test-environment proposal. Internal B1.0 text reconciliation remains ShiftFree’s review responsibility.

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
