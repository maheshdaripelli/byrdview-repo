# FreeByrd / ByrdView — fix and build backlog

CONFIDENTIAL — internal use only. Companion to *FreeByrd_Build_Review_CONFIDENTIAL.docx*.
Sources: test run on https://byrdview.onrender.com (Nov 16, 2026) and the Engineering Document Master Index workbook (journeys, Phase 03/05/06 acceptance criteria, CSA Workflow Trace, Decisions and Gaps).

**How to read this.** Each item has a priority, a size (S ≤ 1 day, M 2–4 days, L 1–2 weeks, XL longer), what is wrong, what to build, and acceptance criteria written as tests. "Demo" items can be fixed in the current Render build. "Platform" items need the governed backend, real providers or outside parties.

**Realistic timing.** P0 (all demo fixes) is about 3–5 working days for one or two engineers with AI assistance. P1 is 2–3 weeks. P2 is where "production ready for real stores" is actually decided (real door, payments, machine data, verification, security review, compliance): plan in weeks to months, gated by vendors and outside review, not by coding speed. Per the workbook, Connor decided on 2026-11-15 that the Render console remains a demo, so P2 is built on the governed backend.

---

## P0 — fix in the demo now (days 1–5)

### P0-01 Separate customer conversations on the same machine — Critical — M — Demo
**Problem.** Second customer reporting `WILL_NOT_START` on `washer-1` got `created:false` and the first customer's `/talk/<token>`; their message was appended to the first customer's thread. Situation key is `visit:<machine>:<kind>`.
**Build.** One conversation per customer per case. Link reports to a machine case (`machine_case_id`) separately. Count distinct reporters on the machine case.
**Acceptance.**
- Two customers report the same machine and problem → two separate `/talk` tokens; neither can read the other's messages.
- Owner desk shows one machine card: "Washer 1 — 2 customers reported 'won't start'", with both customers listed.
- Same customer reporting twice → reuses their own conversation, never another customer's.

### P0-02 Verify the phone before recognizing a returning customer — Critical — M — Demo (SMS provider sandbox)
**Problem.** Typing a registered number with any name shows "Welcome back, <original name>" and runs the door check.
**Build.** One-time code by SMS (Twilio Verify or equivalent; test mode in demo). Signed, short-lived device session after verification. Lookup endpoints never return a name before verification. Add email per S06-AC-01.
**Acceptance.**
- Unverified number → no name returned by `/api/places/:slug/me` or `/register`.
- Wrong code 5 times → locked for 15 minutes; rate-limited per number and per IP.
- Verified device returns within session lifetime without re-verifying (S06-AC-08).
- First visit asks only name, email and mobile before verification (S06-AC-01).

### P0-03 Scope custom problem types to the operator — High — S — Demo
**Problem.** A problem added by operator B appeared in operator A's Policy page with B's store name.
**Build.** `custom_problem.operator_id` required; reads filtered by operator. Global catalog only through ShiftFree-admin promotion.
**Acceptance.** Operator B adds a problem → not visible to operator A (UI and API); no other operator's store name ever appears.

### P0-04 Idempotent actions — High — S — Demo
**Problem.** Two clicks on "Record a refund request" created two requests.
**Build.** Idempotency key per (case, action type); server returns the existing request on repeat. Disable the button after success and show the existing request.
**Acceptance.** Ten rapid clicks or concurrent POSTs → exactly one refund request; response includes its ID and status (S06-AC-05, S03-AC-04).

### P0-05 Enforce PMD-05 ceilings server-side — High — S — Demo
**Problem.** Credit limit accepted $100.
**Build.** Server validation against published ceilings ($10 per event; customer/machine frequency limits per OI-05). UI shows the ceiling.
**Acceptance.** Setting > $10 is rejected with a clear message; limits are versioned with who changed them and when.

### P0-06 Attribute every event to the real actor — High — S — Demo
**Problem.** Owner notes and owner closes are recorded/displayed as "Virtual manager"; actor is derived from the endpoint (`/api/manager/notes` → MANAGER).
**Build.** Actor = authenticated principal (owner, staff, CSA agent, VGM agent, system). Screens do not define actors.
**Acceptance.** A note typed by the owner on any screen shows "Owner (name)"; only agent-generated events show the agent. Audit log stores actor ID and type.

### P0-07 Machine status after reports — High — M — Demo
**Problem.** Reported machines remain `AVAILABLE` to customers.
**Build.** Precautionary status "Reported — may be out of service" after one report; "Suspected out of service — pending review" after two reports from distinct customers within the window (OI-05); owner one-tap confirm or restore.
**Acceptance.** Customer picker shows the warning and suggests an available machine of the same type; owner sees the reason and can restore (`/api/machines/:id/restore` already exists).

### P0-08 Closure needs a resolution — Medium — S — Demo
**Problem.** "Take it off this desk" closes the customer's thread with "Taken off the open desk … no refund was sent."
**Build.** Close requires a reason (fixed and verified / refunded / duplicate / no fault found / customer unreachable). Customer receives a reason-appropriate message. Reopen allowed (S03-AC-05).
**Acceptance.** Closing without a reason is impossible; the customer never receives internal wording; history is kept on reopen.

### P0-09 Customer-safe messages only — Medium — S — Demo
**Problem.** Owner's "Seen on the open list. The outcome is not verified." is shown to the customer.
**Build.** Map internal events to customer messages explicitly; default is no customer message.
**Acceptance.** Seen, notes and internal state changes produce no customer message unless mapped.

### P0-10 Fix "Ask the Virtual GM" — Medium — S — Demo
**Problem.** `POST /api/service/questions` → 503; UI: "The question was not accepted."
**Build.** Bind CSA and VGM desks at store creation (the code expects `DESK_UNBOUND`); typed errors; request status (asked / answered / escalated) with a deadline.
**Acceptance.** On a new store, Ask the Virtual GM succeeds and shows status; failures show a specific reason and are logged.

### P0-11 Plain-language copy pass — Medium — M — Demo
**Problem.** Customer and owner screens describe internal rules ("Your words stay your account", "A clear desk is not a clear store", "Hours saved are not shown, because no formula is approved"). Blueprint v2: "Human language over system language".
**Build.** Rewrite every customer and owner string. Keep the honest states, in plain words ("Seen — not fixed yet", "Refund requested — not sent yet"). Move system language to an internal "details" view.
**Acceptance.** Copy review sign-off by the founder; no customer screen mentions verification, seams, desks or simulation except a single small "demo" badge.

### P0-12 Policy settings must change behavior or say they don't — Medium — S — Demo
**Problem.** Setting card-charged reports to "Let the virtual manager talk" and a credit limit did not change the customer response.
**Acceptance.** Each setting either changes a visible behavior covered by a test, or is labeled "Not active yet".

### P0-13 Polish and accessibility — Low — S — Demo
Labels on all inputs; consistent input styles; full-width reply box; inline confirmations on the card; owner/store messages visually distinct from the customer's; refund request shows amount (machine price) and reason. **Acceptance:** axe scan with zero serious issues on all pages.

---

## P1 — complete the journeys (weeks 1–3)

| ID | Item | Size | Journey stage / source |
|---|---|---|---|
| P1-01 | QR codes per door and per machine; machine QR pre-selects the machine; printable QR pack per store; stable non-guessable location ID instead of name slug | M | Customer 01; S06-AC-01 |
| P1-02 | Onboarding wizard: machines (types, numbers, prices), hours or 24/7 (default 24/7 for unattended), doors/zones, cameras, POS; written summary to confirm (four meetings, S05-AC-01/02) | L | Owner 01–03 |
| P1-03 | Distinct states visible and driven: requirements complete → setup → verification → readiness → activation | M | Owner 04; WO05 |
| P1-04 | Owner desk split into Needs You (genuine owner decision) and Open Work (in progress, who acts next) | M | Owner 05; S03-AC-09 |
| P1-05 | One-tap owner actions on cards: confirm out of service, approve refund within limit, dispatch vendor, reply | M | Owner 05–06 |
| P1-06 | Owner alerts by SMS/push with urgency, quiet hours, primary/backup routing and acknowledgment (OD-04); morning digest | M | Customer 05; Owner 06 |
| P1-07 | Customer updates by SMS with a link back to their conversation; "Your open reports" on return | M | Customer 02, 05; C-07 |
| P1-08 | Spanish on every customer surface; language auto-detect; i18n framework for more | M | CSA architecture: adapt to language |
| P1-09 | Virtual GM repeat-failure playbook: distinct-customer count → precautionary status → one maintenance case → owner decision → vendor dispatch (F1 = owner approves) → verification from next successful use | L | S03-AC-06, OI-05, VGM Brain v1.1 |
| P1-10 | Customer Service: full thread inline, AI-drafted replies for approval, saved replies, refund with amount/reason/approval path, SLA timers | M | WO06 |
| P1-11 | Staff invites by email, roles (owner, manager, attendant, vendor), per-store scope, MFA for owners | M | Security |
| P1-12 | Photo upload on reports (evidence, C-08) | S | Customer 03 |
| P1-13 | Test suite from the CSA Workflow Trace (§12 families: duplicates, identity isolation, adversarial text, timeouts, honest closure) | L | CSA trace |

---

## P2 — production for real stores (weeks to months; gated by vendors and reviews)

| ID | Item | Gate |
|---|---|---|
| P2-01 | Move the experience onto the governed backend (Units 1–8 + API, identity, workers); Render stays demo | Connor decision 2026-11-15 |
| P2-02 | Real door access (SecureDoor24/Guardian) with readback verification, UNKNOWN reconciliation, emergency rules | Vendor API + test hardware; PMD-04 |
| P2-03 | Real refunds within PMD-05 via POS/payment provider, reconciliation (OI-04) | POS sandbox; finance review |
| P2-04 | Machine status and errors from POS / Speed Queen Insights / Huebsch Command | Vendor access |
| P2-05 | Rhombus scoped partner API and Custom Events | Rhombus confirmations; Jan 5, 2027 sunset |
| P2-06 | AI runtime behind the Agent Gateway; eval suite incl. 150-scenario corpus once identified | Focused Gaps: corpus identity |
| P2-07 | Owner value (Net Owner Hours) with approved methodology | Connor approval (DEC-012) |
| P2-08 | Security: external penetration test, threat model, secrets, audit log immutability | Outside firm |
| P2-09 | Compliance: SMS consent and STOP/HELP (TCPA), A2P 10DLC or toll-free registration, privacy policy and terms, camera/audio notices, data retention | Counsel |
| P2-10 | Operations: monitoring per tenant, on-call, runbooks, status page, backups and restore drill | — |
| P2-11 | Qualified safety review of emergency wording (OD-02 / OI-13) | Outside reviewer |

---

## P3 — scale to 30,000 laundromats

| ID | Item |
|---|---|
| P3-01 | Cell-based deployment (a few thousand stores per cell, own DB and workers) |
| P3-02 | Event pipeline for machine/camera events (queue → stream processing → state changes only) |
| P3-03 | Managed real-time (pub/sub or WebSocket service) instead of SSE from app servers |
| P3-04 | Per-tenant rate limits, quotas and noisy-neighbor protection |
| P3-05 | SMS throughput: short code or high-volume toll-free; cost per store tracked |
| P3-06 | AI cost per store tracked and capped (AIROE); small-model-first routing |
| P3-07 | Multi-region, infrastructure as code, blue-green deploys, automated rollback |
| P3-08 | SOC 2 readiness for multi-store and franchise customers |

---

## Regression checks to keep (passed today)
- Second operator cannot read or act on another operator's issues (404).
- Unsigned or bad-signature webhooks rejected (401).
- Registration and door check rate-limited (429).
- Sign-in error identical for wrong password and unknown email.
- HTML in customer text is escaped; strict CSP.

## Test data to delete
Operators `qa-review-1116@example.com` and `qa-review-1116-b@example.com`; stores "QA Review Wash" (Austin, Dallas); customers "Test Customer" and "Second Customer"; the custom problem **"QA shared list scope test"** (visible to all operators — delete first).
