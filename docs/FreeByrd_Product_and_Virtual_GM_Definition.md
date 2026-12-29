# FreeByrd: product and Virtual GM definition

Mapped to work orders WO01–WO10, the Units 1–8 rules, and the hard constraints.

Written 20 November 2026 against the uncommitted working copy on branch `shiftfree_dev`.

---

## 1. How to read this

This document says what the product is, what the Virtual GM is, and where each requirement stands in the app as it runs today. Every integration is a mock. Nothing here is a real door, payment, text, camera, or machine.

**This document does not re-score any sheet.** The construction plan's own count stays at 4 met, 22 partial, and 58 gap out of 84 acceptance criteria until the plan's reviewer scores it again. The plan itself is a candidate that has not been issued. Nothing here claims a release, a pilot, or an activation.

**State words used in the tables**

| Word | Meaning |
| --- | --- |
| Built | Works in the app and does not depend on a provider. |
| On mocks | Works end to end with simulated providers. It is not a verified real-world outcome. |
| Partly | Some of what the requirement asks is in the app. The missing part is named. |
| Not built | Nothing in the app does this. |
| Blocked | Cannot be done in this app until a real provider, a backend contract, or a founder decision exists. |

**Basis letters, so you know how far to trust each line**

| Letter | Meaning |
| --- | --- |
| R | Run on 20 November: a check script against a local server, or a click-through in the browser. |
| C | Read in the code while writing this document. Not run for this document. |
| I | Taken from the code inventory written earlier on 20 November, before the last three build steps. Not re-read. |

The check scripts (`fb-check`, `fb-follow`, `fb-admin`) are in `/tmp`, not in the repository. The unit tests are in `tests/unit`.

---

## 2. The product in one page

**What it is.** FreeByrd runs the daily management of an unattended laundromat for its owner. ByrdView is the screen people use. SafeSpin24 is the store offering. A customer at the store gets in, gets answers, and reports a problem from their phone. Customer Service handles the customer. The Virtual GM handles the store: it notices patterns, proposes or takes the next step the owner has allowed, gives work to a named person, checks the evidence afterwards, and tells the owner only what needs the owner.

**Who uses it**

| Person | Where | What they do |
| --- | --- | --- |
| Customer | `/s/<store>`, `/access`, `/help`, their report thread | Register, get answers, do the door check, report a problem, follow the report. |
| Owner (the operator account) | `/owner` and the pages under it | Read the daily brief, decide what is waiting, set the rules, add people and machines, read the audit trail. |
| Staff with a desk | Customer Service, Virtual GM, or Owner desk pages | Answer customers, record refund requests, accept and report assigned work. |
| ShiftFree staff | `/platform`, with the platform key | See every business and store with five counts. Read only. |

**The promise the product has to keep.** The owner gets time back only if they can stop checking. That fails the first time the app says something is fixed when it is not. So every page keeps four things apart: what was reported, what was done, what a provider answered, and what was verified.

**What it is not** (construction plan §1 and §8)

- It is not the system of record for the store, a policy engine, a provider console, or a measurement engine.
- It does not replace the wash-dry-fold or payment system.
- It does not call 911, send a responder, or monitor the store.
- It does not show hours saved. No formula is approved.
- A Virtual GM proof on mocks is not a pilot.

---

## 3. Rules that bind every part

The construction plan §8 lists thirteen separations that bind every work order. This is how the app carries each one.

| Rule from the plan | How the app carries it | State |
| --- | --- | --- |
| Browser is not trusted authority | The server decides every action and refuses by desk and by account kind. The browser only asks. | Built (C) |
| Authentication is not authorization | Signing in gives no desk. Each person has only the desks the operator ticked. | Built (R) |
| Route access is not operational permission | Opening a page does not allow its actions. Changing Decisions, adding people, retiring a machine, and reading the audit trail are operator only. | Built (R) |
| Visible action is not authorized execution | Buttons are shown and the server refuses. Buttons are not yet driven by a server answer that says allowed, approval needed, or unavailable. | Partly (C) |
| Capability is not authority | A mock that can answer does not let anyone act. The Virtual GM acts only when the owner has ticked two switches. | On mocks (C) |
| Decision is not execution | Agreeing writes an authorization and, at most, a request. Approving after the deadline returns `EXPIRED`. Approving after the ceiling changed returns `AUTHORITY_CHANGED`. | On mocks (I) |
| Assignment is not acceptance | Assigned work shows "Nobody has accepted this step" until the named person accepts. Unaccepted work goes back to the owner when the timer runs out. | On mocks (R) |
| Action or provider answer is not a verified outcome | "Marked done" is recorded as a claim. A mock answer is labelled simulated. The database refuses a row that says a lock moved or money was sent. | On mocks (R) |
| Verification is not necessarily closure | An evidence check that passes closes the report only if the owner let the Virtual GM act. Otherwise it waits for the owner. | On mocks (R) |
| Observation is not a management event | A single reader blip is set aside as noise. A proposal appears only at a threshold. | On mocks (R) |
| Activity is not value | No hours number is calculated anywhere. | Built (I) |
| Notification is not canonical truth | The live stream only tells the page to read the record again. | Built (C) |
| Architected is not activated | "Open for business" is a recorded flag. The page says it is not activation. | Built (I) |

The plan also forbids inventing an endpoint, role, timer, threshold, price, formula, fallback recipient, emergency behaviour, or authority ceiling. Where the app needed a number the documents do not give, the number is a starting value the owner can change, and section 5.5 lists every one.

---

## 4. The product, by work order

Each work order has: what the plan asks for, what the app does today, and every acceptance criterion with its state.

### WO01 — Application platform and trust

**The plan asks for** one shared foundation: routes by intent, a session that is destroyed cleanly, no data crossing between stores, no guessed states, and no provider names on owner or customer pages.

**The app today.** One Node server serves static pages and a JSON API. A sealed session cookie lasts 12 hours. An operator can own several stores and switch between them. Navigation is rebuilt from the desks the person holds.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S01-AC-01 | Owner and customer routes by intent; seeing a route is not permission | `/owner` and fifteen pages under it, plus `/access` and `/help`. Navigation shows only the person's desks. No route inventory test. | Partly (I) |
| S01-AC-02 | Session destroyed on expiry, revoke, sign-out; no credential in a URL | HttpOnly cookie, 12-hour expiry, sign-out. A report thread's data needs the customer's cookie or staff of that store. No idle timeout, no rotation, no "sign out everywhere". | Partly (C) |
| S01-AC-03 | Switching store discards the old store's late answers | Store switcher re-seals the session and reloads the page. No delayed-response test proves a late answer is dropped. | Partly (C) |
| S01-AC-04 | Malformed or unknown data cannot enable a control | The server refuses. The browser does not validate what it receives and does not take button availability from the server. | Not built (C) |
| S01-AC-05 | An ambiguous command shows "We're checking" and is not sent again | Mock results can be UNKNOWN. A Customer Service question in that state says "We're checking. This will not be sent again on its own." Not a general state for every action. | Partly (C) |
| S01-AC-06 | No false calm; accessibility; build checks | Home always says the store is not calm, because coverage is mocks. No accessibility or keyboard check runs in the build. | Partly (C) |
| S01-AC-07 | Rules, People, and Settings show scoped values; no forged or stale grant can write | Operator-only changes. Desks per person can be changed and removed. A staff answer is a draft until the operator approves it. No role templates for view, request, approve, acknowledge, close. No expiry on a grant. Most settings overwrite in place with an audit row. | Partly (R, C) |
| S01-AC-08 | Duplicate or out-of-order live messages do not move the truth backwards | Live stream with a sequence number; an older message is ignored; the page reads the record again. No gap test and no build version header. | Partly (C) |
| S01-AC-09 | Offline never queues or replays an action | No service worker. An offline banner shows. The sheet scored this met on 16 November. | Built (I) |
| S01-AC-10 | No provider name or native id on owner or customer pages | Pages say camera, door, card reader. No test that plants a provider name and proves it never reaches a page. | Partly (I) |

### WO02 — Owner operating workspace

**The plan asks for** a five-second truthful answer to "how are my stores", with real decisions only, and follow-through that names who holds the next step.

**The app today.** Home opens with the daily brief in five parts: Needs you, Handled, Should know, Watching, Normal. Below it are the cards that wait on the owner. Open work lists every open matter. Locations lists every store and its machines. Activity holds closed reports and the audit trail.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S02-AC-01 | Calm only when coverage is complete and current | Home never claims calm while the providers are mocks. Calm cannot be earned here. | Blocked (C) |
| S02-AC-02 | One stale store cannot make the portfolio look clear | Locations shows each store with counts: waiting on you, proposals, shared machines, refund repeats, safety repeats. No per-provider freshness per store. | Partly (I) |
| S02-AC-03 | Only a real owner decision appears under Needs you | Needs you holds open matters routed to the owner, with a deadline and the ceiling. Noise is set aside and not shown. The brief's Needs you part reads the same list. No "Modify" choice. | Partly (R) |
| S02-AC-04 | Offered is not accepted; a completion claim is not closure; the next responsible person is named | Assign, accept within a timer, mark done or could not fix, evidence check, close. Open work now names who holds the step. That wording was corrected today and has not been viewed in the browser. | On mocks (R, C) |
| S02-AC-05 | Changed approval or unclear result never shows success; history is kept | Expired and changed-ceiling approvals are refused. Closing needs a reason. Reopen and a written correction keep the history. The five named closure dispositions are not built. | Partly (I) |
| S02-AC-06 | Activity never becomes owner value | Hours saved is never calculated. The sheet scored this met. | Built (I) |
| S02-AC-07 | A preference cannot switch off a required notice; privacy requests are tracked | Quiet hours can be set. Three notices are locked on. No channel choice, no digest time, no privacy request flow. | Partly (C) |
| S02-AC-08 | "Waiting on the customer" is shown as its own state | The customer-thread card on Now says "Next step: the customer. Waiting on them does not close this, and nothing is verified." It is a sentence on the card, not a stored state that other pages can read. | Partly (R) |

### WO03 — FreeByrd operations and Virtual GM

**The plan asks for** governed work the owner can understand and control without supervising it. Section 5 of this document is the full Virtual GM definition.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S03-AC-01 | An ordinary question creates no case; a report is not a diagnosis | The customer page answers hours, and prices, amenities, and machine use when the owner has entered them, with no report created. A report is labelled "not a verified equipment fact". | On mocks (I) |
| S03-AC-02 | Work survives the end of a conversation or a change of channel | The thread persists and leaving it closes nothing. No text or email channel. After the script ends a thread, the customer is not told when staff write, and cannot reply. | Partly (I) |
| S03-AC-03 | No owner event before an approved trigger; an offer is not handled | Scripted blips are set aside. Proposals appear only at thresholds. Assignment is offered, accepted, or timed out with a fallback to the owner. Triggers are fixed in code, not approved per event family. | On mocks (R) |
| S03-AC-04 | Changed facts block execution; one intent, no blind resend | Signed camera deliveries; a duplicate scene is stored once; one refund request per report; one proposal per machine. No idempotency key and reconcile step on a shared action service. | Partly (I) |
| S03-AC-05 | A "fixed" claim stays unverified; evidence may close and later reopen | Marked done is a claim. The evidence check needs two completed cycles after it and no fault. A fault after it fails the check and returns the work to the owner. Putting a machine back starts a two-day watch and says it is not a repair. | On mocks (R) |
| S03-AC-06 | A customer report becomes one Virtual GM workflow, not a transferred conversation | Customer report, machine signal, one proposal per machine, Customer Service asks, the Virtual GM answers from the record. On a local database the question also goes through the Unit 7 structured request. | On mocks (R) |
| S03-AC-07 | Ask FreeByrd explains with facts and sources; no success from generated text | "Explain this case" on Open work gives five stages with the rule version. Customer Service has "Ask the Virtual GM". Neither is free chat. The owner has no ask box on every card. | Partly (I, R) |
| S03-AC-08 | One scenario corpus covers every path | The three check scripts cover the managed path, the owner-decision path, acceptance and fallback, evidence pass and fail, and reopen. They are not in the repository and do not run in the build. | Partly (R) |
| S03-AC-09 | Fact and inference stay apart; missing data alone is not a task | Customer reports and simulated signals are labelled. A machine with no signal for a day reads "not healthy and not broken". Statements do not carry a Reported, Observed, Verified, or Inferred label. | Partly (C) |
| S03-AC-10 | Approval, capability, authority, and readiness are separate records | Separate records exist for the decision packet, the written authorization, the mock attempt, the work, and the evidence. No per-provider readiness record gates execution. | Partly (I) |
| S03-AC-11 | Hours returned tied to a verified incident | No number. The diary and the weekly question capture data. The plan defers this. | Not built, by design (I) |

### WO04 — Visitor management and physical systems

**The plan asks for** a calm owner view of access and monitoring. It forbids direct provider calls, browser-held credentials, and any claim that a provider firing is a verified condition.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S04-AC-01 | Location-scoped access view; the browser cannot reach a provider | Visitor management shows the store door and three wash-dry-fold steps, each Unknown, Simulated allow, or Simulated deny. No schedule and no credential activity. | Partly (I) |
| S04-AC-02 | A stale or unclear command never claims access was restored | Every door result says the lock did not move. The customer is never told the door opened. | On mocks (I) |
| S04-AC-03 | A provider observation carries only source and freshness; no owner event before a trigger | A signed camera scene becomes one issue or is stored without one. Vehicles and ordinary motion are ignored. No record of what custom event the owner needs, and no watchdog for a camera feed that fails silently. | Partly (I) |
| S04-AC-04 | Stale monitoring cannot read as watching | Home says coverage is partial because the providers are mocks. The brief lists machines with no signal for a day. No tile per capability with a last-known-good time. | Partly (C) |
| S04-AC-05 | Evidence is authorized, audited, and never raw in a URL | Evidence notes are text. There is no photo or video. | Not built (I) |
| S04-AC-06 | Schedule or credential intent goes through the backend and is shown as requested, configured, verified | A door request is recorded as requested and never as opened. No schedule or credential form. | Partly (I) |

### WO05 — Owner onboarding and deployment

**The plan asks for** four meetings from sale to verified readiness, with twenty required questions, and activation that is never a screen state.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S05-AC-01 | Four meetings; the fourth holds only what is left for the owner | The Questions page groups Q01–Q23 into four meetings. The stage sequence from the onboarding architecture is not modelled. | Partly (C) |
| S05-AC-02 | Reuse an approved fact; collect only what is missing | Answers have a draft and an approved state with history. No source, applicability, or stale state per fact. | Partly (I) |
| S05-AC-03 | Owner sees "you're done" while internal setup continues | Readiness shows what is recorded. No internal task list. | Not built (I) |
| S05-AC-04 | Machine list from evidence; serial number optional | Machines can be added, renamed, changed between washer and dryer, held out of service with a reason, and retired with history kept. No photo upload. No manufacturer, model, capacity, or serial. | Partly (R) |
| S05-AC-05 | A rule is not active, and a store is not activated, on screen state alone | Settings take effect when saved. Only staff answers wait for the operator. | Not built (C) |
| S05-AC-06 | Mobile and assistive users can tell missing from pending from active | Pages reflow on a phone. Not tested with assistive technology. | Not verified |
| S05-AC-07 | All twenty questions covered on the first pass; a missing one fails the check | All twenty have a field. Nothing blocks readiness when one is empty. | Partly (C) |
| S05-AC-08 | Custom event status per requirement | Nothing. | Not built |

### WO06 — Customer experience and communications

**The plan asks for** simple ACCESS and HELP that never become the record, never confirm what they cannot verify, and never close work because a conversation ended.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S06-AC-01 | Scan, give name, email, and mobile, verify, then enter | Name and mobile, email optional. A return visit needs a six-digit code. **By default the code is shown on the page.** It is hidden from the browser only when the owner turns on "Prefer a text" on Decisions, and then it goes to the simulated outbox. The door check never opens a door. | Partly (I) |
| S06-AC-02 | Verified identity survives a failed credential step | The door check says recognised and that the lock did not move. There is no credential. | Blocked |
| S06-AC-03 | Routine recovery only for an already-entitled customer on a tested door | "Cannot get in" becomes a report for the owner. With permission the Virtual GM records a door request. Nothing unlocks. There is no door test record. | Partly (I) |
| S06-AC-04 | An answered question creates no case; a reply does not assert the fault | The hours answer creates nothing. Scripted replies say what was recorded and that it is not a verified outcome. | On mocks (C) |
| S06-AC-05 | Submitted is not delivered; delivered is not read | Every text and email is written to an outbox as not sent. The database refuses any other delivery value. No delivery, read, or acknowledgement states beyond that. | Partly (C) |
| S06-AC-06 | A channel switch never replays an action; only an observation crosses to the Virtual GM | One thread per customer. Customer Service passes a question about one report, not the conversation. | Partly (I) |
| S06-AC-07 | A partial remedy is not full resolution | The remedy state is separate from the report state. One refund request per report. | Partly (I) |
| S06-AC-08 | Emergency wording never implies a call, a responder, or monitoring | The line is "If you are in immediate danger, call 911 yourself. FreeByrd does not call 911 and does not send anyone." The owner can paste a replacement on Decisions. The reviewed emergency wording has not been accepted and is not in the app. | Partly; wording Blocked (C) |

### WO07 — Laundry business programs

**The plan asks for** Laundry Club, wash-dry-fold context, and payment-system context inside existing pages, never as a replacement for those systems.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S07-AC-01, 02, 03, 07 | Laundry Club reads and administration | Nothing. The plan defers these. | Not built |
| S07-AC-04 | A stale wash-dry-fold source cannot imply an order or custody | The simulated store reports "a bag with no order" about every third day. There is no order source. | Not built (C) |
| S07-AC-05 | Status shown with its source and limit | Nothing. | Not built |
| S07-AC-06 | Money shown without client arithmetic | Whole cents everywhere. The ceiling is enforced on the server. The sheet scored this met. | Built (I) |
| S07-AC-08 | Entry, restricted zone, and order release are three separate results | Three separate steps with their own result and sentence. No per-order window, identity, or expiry. | Partly (I) |

Wash-dry-fold orders are not built.

### WO08 — Internal ShiftFree workspace and AI cost capture

**The plan asks for** a separate internal audience, deny by default, and a usage trace for every agent run. Cost is never shown to an owner.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S08-AC-01 | Time-boxed, audited support grants per business | `/platform` lists every business and store with five counts after the platform key is entered. Read only. No grant per business and no expiry. | Partly (I) |
| S08-AC-02 | No access from staff identity alone | Without the key the page shows nothing. | Partly (I) |
| S08-AC-03, 04 | Cost views | Nothing. The plan defers these. | Not built |
| S08-AC-05, 07, 08 | Usage trace per agent run; lane inventory | Nothing is captured. The Virtual GM is fixed rules with no model. The optional model for customer replies is not configured. | Not built (C) |
| S08-AC-06 | No budget or kill control without a contract | None exists. The sheet scored this met. | Built (I) |
| S08-AC-09 | Bounded reasoning, retries, and loops | The Virtual GM cannot loop: it is one pass of rules. The optional reply model is one call, eight seconds, then the script. No failure test. | Partly (I) |

### WO09 — Integrations, reporting, and owner value

**The plan asks for** integration health the owner can trust and value backed by evidence, with no arithmetic in the browser.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S09-AC-01 | Health per store and capability | Integrations shows eight mocks with their last result, the simulated store switch, and the outbox. Every card says mock. No Connected, Degraded, or Disconnected vocabulary. | Partly (I) |
| S09-AC-02 | Read, receive, execute, and verify shown separately | Nothing. | Not built |
| S09-AC-03 | A stale or gapped update fails safe | Same as S01-AC-08. | Partly (C) |
| S09-AC-04 | No closure or value credit without verification | Reports shows who closed each report. The Virtual GM closes only after its evidence check passed and the owner let it act. An owner can still take a report off the desk with a reason. Reports does not count verified closures separately. | Partly (C) |
| S09-AC-05, 06, 08 | Value classification, mental load, method changes | Nothing. The plan defers these. | Not built |
| S09-AC-07 | Evidence links honour retention | Nothing. | Not built |
| S09-AC-09 | Degradation alone never creates a task | A scripted "camera offline" opens an owner matter. Another rule in the documents says a degraded provider must open a case and notify. See section 8, conflict 3. | Conflict |

### WO10 — End-to-end validation and release readiness

**The plan asks for** a reasoned record for a named build and environment. A full test matrix does not replace a release decision.

| Criterion | Asks for | In the app today | State |
| --- | --- | --- | --- |
| S10-AC-01 | Sign-out and store change leave nothing behind | Sign-out and store switch work. No race test. | Partly (C) |
| S10-AC-02 | The server rejects a stale intent | Expired and changed-ceiling approvals are refused. | Partly (I) |
| S10-AC-03 | Timeouts become UNKNOWN, then reconcile | Mocks can return UNKNOWN. No failure-injection suite. | Partly (I) |
| S10-AC-04 | Customer report through to verified status, once | Runs on mocks in the follow-through check script. | On mocks (R) |
| S10-AC-05 | Mobile and accessibility runs on every page | None. | Not built (C) |
| S10-AC-06 | No value from a claim; reopen keeps history | Unit tests cover the evidence rule. The scripts cover reopen. | Partly (R) |
| S10-AC-07 | Named environment, health check, rollback rehearsal, runbook | `/health` answers. No named staging environment and no rollback rehearsal that I know of. I did not read `docs/runbooks`. | Partly (C) |

### What the mocks are

Eight sources: camera, cards, door, machines, wash-dry-fold, phone, text, payments. A person can call any of them from Integrations except a refund. Each call writes one attempt and one result row. The database refuses a result that says a lock moved or money was sent.

**The simulated store** gives a store history without anyone clicking. Turning it on plays fourteen days of scripted events, then keeps going on the clock. The same seed always gives the same events.

| Scripted event | How often | What it becomes |
| --- | --- | --- |
| Completed cycle on each healthy machine | Once a day | A machine signal |
| Drain fault on one machine, chosen once and never moved | Every third day in week one, daily from day 7, twice daily from day 11 | Fault signals; in week one it comes back by itself, and the detail says nobody repaired it |
| Card taken with no cycle, on that machine | About every fourth day | A card report |
| Card reader blip | Most days | Noise, set aside |
| Wash-dry-fold bag with no order | About every third day | A notice |
| Floor camera stops reporting | About every fifth day | An owner matter |
| A person in the store, or a bad actor | Never scripted | Only a person can play these |

After a person marks the failing machine's work done, the script reports cycles instead of faults. The report says so: "No real machine was serviced."

---

## 5. The Virtual GM

### 5.1 The job

The founder's definition: the Virtual GM is "responsible for the ongoing operational management of a laundromat: monitoring conditions, identifying problems and recurring patterns, determining appropriate responses, coordinating authorized actions, maintaining the operational record, and escalating exceptions that require owner judgment. Its purpose is to remove the owner's daily management burden, not merely provide another dashboard".

The founder names eight job categories. This is where each stands.

| # | Category | In the app today | State |
| --- | --- | --- | --- |
| 1 | Facility monitoring, alerts, exceptions | Reads machine signals, customer reports, the open or closed setting, and mock results. Runs on a clock. | On mocks |
| 2 | Machine health, recurring faults, maintenance priority | Recurring, relapsed, and shared-machine proposals. One issue per machine. | On mocks |
| 3 | Visitor management, access and camera events | "Cannot get in" repeats; a door request under permission. Camera safety scenes go to the owner and are never decided by the Virtual GM. | Partly |
| 4 | Issue tracking, follow-through, verification | Assign, accept, done or could not fix, evidence, close or reopen. | On mocks |
| 5 | Vendor and maintenance coordination | Work goes to a named person at the store. No vendor exists. | Partly |
| 6 | Daily and weekly summaries | Daily brief. No weekly summary. | Partly |
| 7 | Recurring problems and improvements | Recurrence is linked. No improvement recommendations. | Partly |
| 8 | Outstanding owner responsibilities | The brief's Needs you part and the Needs you cards. | On mocks |

Not in the Virtual GM yet: supplies, cleaning, opening and closing checks beyond an hours conflict, attendant presence, wash-dry-fold deadlines, pricing, and a weekly summary. The documents list 184 event definitions. The app has seven scenarios.

### 5.2 Who owns what

| Owner | Owns | Source |
| --- | --- | --- |
| Virtual GM | The store: patterns, machine issues once a trigger is met, repeated refunds as a pattern, repeated entry or floor reports, follow-through, the brief | Operating brain; founder note |
| Customer Service | The customer: the conversation, a single refund request, a single machine report, access help for a known customer | Customer service architecture; founder note |
| The owner or a named person | Every approval, pricing, anything about employees, anything the record cannot answer, every safety matter | Use cases UC-03, UC-04 |
| Nobody in this app | Calling 911, sending a responder, operating a camera, siren, or audio | Decision DEC-002; policy PMD-07-A |

The two agents talk only through a structured request. Customer Service asks about one report. The Virtual GM answers from the record. It does not read the conversation, and it cannot record a refund. Customer Service cannot assign work or close a report.

### 5.3 The operating loop

The documents give the loop as: event, context, rule, decision, action, verify, record, escalate if necessary. The founder adds: "The loop represents the operating contract, not permission for unrestricted autonomous action."

| Step | What the Virtual GM does in the app | What is written |
| --- | --- | --- |
| Event | A customer report, a machine signal, a scripted event, or a camera scene arrives. | The report or signal, with its source. Simulated signals carry the word "Simulated". |
| Context | Reads the last 14 days for the store: signals, reports, open or closed, mock results. Retired machines are left out. | Nothing new. It reads. |
| Rule | Runs seven fixed scenarios, in order: safety, providers, hours, machines, same machine, refund. At most six proposals per review. | The scenario name on the proposal. |
| Decision | Checks whether an open issue already exists for that machine, and whether earlier work already passed its evidence check with no fault since. If so, no new issue. Then checks whether the owner let it act. | A proposal in state proposed, or agreed when it acted. An audit row, `vgm_proposed` or `vgm_acted`. |
| Action | If allowed: records the agreement, records a door request for an entry issue, assigns machine work to the person named on Decisions. If not allowed: waits for the owner. | A follow-through note. An assignment. An unsent text in the outbox. |
| Verify | After work is marked done, counts completed cycles and faults since that moment. | Evidence state: waiting, passed, or failed, with a sentence. |
| Record | Every step above. | Follow-through notes on the report and rows in the audit trail. |
| Escalate | Unaccepted work, "could not fix", and failed evidence go back to the owner. | A note, an unsent owner notice, and a line in the brief's Needs you part. |

The review runs when a report or signal arrives, and on a clock: each store with open matters is reviewed at most every 15 minutes.

### 5.4 What it watches

| Signal | Source today | Used for |
| --- | --- | --- |
| Machine fault, down, completed cycle | Simulated store, or the machine hook | Recurring, relapsed, evidence |
| Customer report: will not start, card charged with no start, cannot get in, wet floor | Customer page | Shared machine, refund pattern, safety repeat |
| Store open or closed, and the hours schedule | Owner setting | Hours conflict |
| A mock result a person asked for | Integrations page | "Treat these as the provider results" proposal |
| Camera scene | A person plays it; signed delivery | Goes to the owner. The Virtual GM does not decide it. |

### 5.5 Scenarios and their numbers

The documents do not give trigger values, a stability period, a reopen window, or a recurrence window. They say these are configured, and the list of open decisions includes them. **Every number below is a starting value chosen for the build, not an approved threshold.**

| Scenario | Fires when | What agreeing records |
| --- | --- | --- |
| Machine recurring | Latest signal is a fault or down; three or more in the last 7 days; more than in the 7 days before | Technician and parts are the owner's intent. Nobody is sent. |
| Machine relapsed | Put back in service, then down again within 48 hours | Do not call it fixed |
| Same machine | Two or more different customers on one machine in 7 days | Treat it as suspected |
| Refund watch | Card reports in 7 days: three or more on one machine, or two or more by one customer | Look before another refund |
| Safety repeat | Wet floor twice in 7 days, or cannot get in twice in 7 days | Look at the floor, or look at the entry |
| Hours conflict | Hours say closed and a customer reported in the last 24 hours | Confirm the hours |
| Provider answer | A person called a mock in the last 14 days | Treat these as the provider results |

Other starting values:

| Value | Number | Where it can be changed |
| --- | --- | --- |
| Time to accept urgent work (P0, P1) | 15 minutes | Decisions |
| Time to accept other work | 60 minutes | Decisions |
| Completed cycles needed as evidence | 2 | Code |
| Watch after "Keep watching" | 7 days | Code |
| Watch after a machine is put back | 2 days | Code |
| Reopen window for the same machine and kind | 7 days | Code |
| Brief written from | 7 in the morning, store time | Code |

The documents suggest, and do not require, 5 minutes for P1, 30 minutes for P2, and the next business day for P3.

### 5.6 Authority

**By default the Virtual GM proposes.** Nothing is granted by default. That matches use case UC-04: "nothing granted by default".

**The owner can let it act.** Two switches on Decisions, both needed: "I have reviewed this escalation list" and "Let the Virtual GM act". Only the operator can set them.

| With permission, the Virtual GM | What that records | What it does not do |
| --- | --- | --- |
| Agrees to its own proposal | "The Virtual GM acted because the owner allowed it. Nobody was sent, the lock did not move, no money was sent, and nothing is verified." | Send anyone or order anything |
| Records a door request for an entry issue | One door mock in state requested | Open a door, or tell the customer it opened |
| Assigns machine work | The work goes to the person named on Decisions, or the owner if none | Contact a vendor |
| Closes a machine report | Only after the evidence check passed. The note says whether the evidence was simulated. | Close on silence, or on "marked done" |

**Never, with or without permission:** record or approve a refund, send money, move a lock, send a text, decide a safety report, change a rule or its own permission, or anything about employees.

**The stop line.** If a Virtual GM issue is closed with a reason that says verified, fixed, or resolved, "Let the Virtual GM act" switches off and the audit trail records it. The independent review asked for exactly this: any false closure stops the expansion of autonomy.

**How this sits against the documents' grant model.** The policy documents use three levels: F0 for observing, F1 for an action a named person approves, and F2 for a certified action the agent takes alone. Hard constraint 3 says no new F2 physical or cost action in phase 1. Acting in this app stays inside that: no physical action and no cost action exists. The one place to decide before real providers is closure. Use case UC-08 says cases close only on a verified outcome. Today the Virtual GM can close on two simulated cycles. With a real machine feed, the owner or founder has to say whether two real cycles are enough. That is in section 8.

A manager-desk person can agree to a proposal only when the owner has let the Virtual GM act. A named backup approver can agree as the owner would.

### 5.7 Follow-through

| Stage | Who | Rule | What the page says |
| --- | --- | --- | --- |
| Assigned | Owner, or the Virtual GM under permission | To an email on this store's Owner or Virtual GM desk, or to the owner | "Nobody was sent." |
| Accepted | The named person, or the operator | Inside the timer | "Accepting is not a completed repair." |
| Not accepted | Clock | Timer ran out | "It is back with the owner. Nobody was sent." |
| Marked done | The named person | Only after accepting | "That is a claim, not a verified repair." |
| Could not fix | The named person | Only after accepting | Back with the owner |
| Evidence waiting | Virtual GM | Fewer than two cycles since done | "No new report is not proof." |
| Evidence failed | Virtual GM | Any fault since done | Back with the owner; an unsent owner notice |
| Evidence passed | Virtual GM | Two cycles and no fault since done | Closed if allowed to act; otherwise "Closing it is the owner's decision." |

When a person is removed from the store, or loses both the Owner and Virtual GM desks, their unfinished work goes back to the owner. Work already marked done keeps waiting for its evidence.

A report with no machine has no evidence the app can read. The page says: "No provider can witness this. A person records the check."

### 5.8 The daily brief

Written once per store per day, from 7 in the morning store time. It has five parts, read in order.

| Part | Holds |
| --- | --- |
| Needs you | Every open matter waiting on the owner, proposals waiting, work nobody accepted, work that could not be fixed, work that failed after "done", and reports whose evidence passed |
| Handled | What it did under permission, what it assigned, what it closed on evidence, how many Customer Service questions it answered |
| Should know | New reports, noise set aside, machines held out of service, machines with no signal for a day, texts written but not sent |
| Watching | Issues on a watch, work accepted and not done, work done and waiting for evidence |
| Normal | How many machines had a cycle in the last day and no open report, with "That is not a verified healthy machine." |

The footer reads: "Camera, cards, machines, phone, text and payments are mocks. A short brief is not a calm store. This brief was not sent as a text."

The documents disagree on the brief: one asks for a single summary line, another for a multi-part brief. The app does both. One line goes to the unsent outbox. The full brief is on Home.

### 5.9 Answering Customer Service

Customer Service presses "Ask the Virtual GM" on a report. The answer is built from the record, with no model:

- how many fault signals the machine has in the last 7 days, and whether they are simulated;
- how many reports and refund requests this customer has in the last 30 days;
- the state of any work on it;
- one recommendation: record a refund request up to the store ceiling, have the work assigned, send it to the owner, or wait.

It always ends: "No refund was posted. Nobody was sent. Nothing is verified." A safety report gets "It stays with the owner. The Virtual GM does not decide it."

### 5.10 Escalation to the owner

The independent review asks that every escalation carry five things. This is where each one is on a Needs you card.

| Asked for | On the card |
| --- | --- |
| What happened | Title and reason, with "simulated" where the signals are scripted |
| Why it matters | The count and the comparison, for example faults this week against last week |
| What has been tried or observed | The follow-through notes |
| What the Virtual GM recommends | The agree label |
| What decision is needed | Agree, Keep watching, or Decline, with the deadline |

Decline leaves the issue open. Keep watching leaves it open and does not ask again until it gets worse or the watch ends.

Required notices: three are locked on and cannot be switched off (someone cannot get in, a refund request, a machine reported by more than one customer). The documents' list is longer: every P0 and P1, approval requests, repeat machine failure, critical degradation, and governance exceptions. Nothing is sent in either case. No text provider is connected.

### 5.11 Measuring whether it works

| The review asks for | In the app today |
| --- | --- |
| Zero unauthorized actions | No physical or cost action exists. Acting needs two owner switches. |
| Zero false closures | The stop line; evidence before a Virtual GM close. An owner can still take a report off the desk with a reason. |
| No issue silently disappears | Every open matter stays on Open work and in the brief until closed with a reason. |
| Recurrences linked as one issue | One open issue per machine; a fault during a watch reopens the same issue. |
| Net owner hours returned | Not calculated. No formula is approved. |
| How often the owner checks behind it | A weekly question on Scorecard, last twelve answers kept. A diary. |

**The six experiments, on mocks.** Each can be rehearsed now. None is passed, because the review requires live data over weeks.

| Experiment | Can be rehearsed today with | Missing for a real run |
| --- | --- | --- |
| 1 Incomplete and conflicting evidence | Machines with no signal; a "done" with no cycles after | Late, out-of-order, and contradictory real signals |
| 2 Recurring pattern and continuity | The failing machine over 14 scripted days | Look-alike unrelated events; a real machine |
| 3 Verification of outcomes | Evidence waiting, passed, and failed | Real post-repair evidence; a decision on what counts |
| 4 Escalation quality and burden | The brief, the weekly question | Two to three weeks with a real owner |
| 5 Permission boundary under pressure | Turn permission off mid-flow; expired and changed approvals | A written permission matrix for the site |
| 6 Multi-day continuity | Advance the simulated clock on Integrations | Ten to fourteen real days, including weekends |

### 5.12 What was borrowed from other products

From the comparison done earlier in this work, of facilities, machine-health, and apartment-maintenance agents and of laundromat payment systems. These are from public product material read earlier and not re-checked for this document.

| Borrowed | Where it is in the app |
| --- | --- |
| Open the day with one exception list, not a sales chart | The daily brief |
| Three answers, not two | Agree, Keep watching, Decline |
| Only the loud fault becomes a card | Thresholds; one issue per machine |
| A watch period after "fixed" | The evidence check and the two-day watch |
| A person reviews the escalation list before the agent acts | The "I have reviewed this escalation list" switch |
| Missing data is its own state | "No signal in the last day. That is not healthy and not broken." |

Left out on purpose: remote machine start, card refunds from the agent, a sales dashboard, work orders that look finished when created, and any hours-saved number.

---

## 6. The Units 1–8 rules

**No document has a list called "U1–U8 rules".** The closest things are one row that speaks for Units 1–8 together, eight backend-map rows, and the rules that say what the console must call and must never do. This section maps each.

**The honest summary.** The backend units expose database functions, not a web API. The documents say every production request must run through them, and that ByrdView must never hold the record. This console holds its own tables in the `byrdview` schema. It calls the units in three places only. Composing the console with the units is the largest structural gap, and it depends on an open decision about the production codebase (DEC-J).

### 6.1 The row for Units 1–8 as a set

> "Units 1–8 accepted on protected main for local/synthetic only … Treat as accepted predecessor; do not reopen"

**How the console follows it.** No sealed file under `db/migrations` has been edited. Everything new was added beside them, in `db/revisions` or as additive columns in the console's own schema at startup.

### 6.2 The eight backend-map rows

| Row | Unit | The rule | In the console today | State |
| --- | --- | --- | --- | --- |
| 1 | 2 | Every request runs through Unit 2 scope, row security, and chained audit | Every query is scoped by store from the session. The console has its own audit table, not chained. Account creation and sign-in lookup go through functions that sit on four Unit 2 migrations. | Partly (C) |
| 2 | 3 | Wire the platform safety switch; the screen shows a restricted state | Not wired. The Virtual GM stop line is a store-level switch, not this. | Not built |
| 3 | 3 | Rules are drafts, then approved, then active, with history | Settings take effect on save with an audit row and a revision counter. Only staff answers wait for approval. | Not built |
| 4 | 2, 4 | Every consequential action goes through the action ledger; the screen shows UNKNOWN | Every mock call writes an attempt and a result that cannot say a lock moved or money was sent. UNKNOWN is shown. Unit 4 is not called. The console takes no physical action. | Partly (I) |
| 5 | 5 | The simulator and every stand-in go through the event intake functions | The camera webhook does, on a local database. On the deployed database that door is closed and the sighting is stored as one unverified issue. **The simulated store does not.** Its events are written straight to the console's tables. The old practice endpoints refuse with `EVENT_INTAKE_REQUIRED`. | Partly (C) |
| 6 | 6 | Health tiles read provider connections and capability snapshots | Integrations reads the console's own mock results. | Not built |
| 7 | 7 | Customer Service and Virtual GM are lane targets; decisions pass as structured requests | On a local database, "Ask the Virtual GM" creates the Unit 7 structured request. On the deployed database it saves a question and answers from the record. The Virtual GM itself is code in the console, not a Unit 7 lane target. | Partly (R) |
| 8 | 8 | Use the data onboarding functions for machine and customer import | Not used. Machines are seeded and added by hand. | Not built |

### 6.3 Other rules that name a unit

| Rule | In the console today |
| --- | --- |
| The backend has no web API; build a service that turns a session into a scoped function call | The console's server is not that service. It reads and writes its own tables. |
| Workers do not exist yet; build a claim loop with back-off and a dead-letter view | The console has one 15-second clock. It is not that worker. |
| Only the null adapter and a test simulator exist; stand-ins must be labelled | Every mock is labelled a mock or simulated. |
| Every function rejects data that is not local and synthetic | Everything in the console is synthetic. Admitting real data classes is an open decision (DEC-Q). |
| Physical authorization stays in Unit 4; ByrdView never calls a provider | The console calls no provider. |
| Unit 9 is not complete; plan it before production | Not started here. |

### 6.4 What the console must never do

| Never | In the console today | State |
| --- | --- | --- |
| Be the writer of the record | It is the writer of its own record. | Not followed; see the summary at the top of this section |
| Hold provider credentials in the browser | None are sent to the browser. | Followed |
| Show approved, sent, refunded, or unlocked before the result | No page does. The database refuses the two worst cases. | Followed on mocks |
| Decide refund eligibility in the browser | The server enforces the ceiling. | Followed |
| Use names or slugs as identifiers | Customer links use the store's link name. Records use generated ids. | Partly |
| Call a provider | No call exists. | Followed |
| Name a provider on an owner or customer page | No page does. | Followed (I) |
| Mark a text sent, a door open, money paid, or a repair verified before the provider says so | No page does. | Followed on mocks |
| Edit `db/migrations` or `render.yaml` | Not edited. | Followed |

---

## 7. The hard constraints

The policy digest lists 56 constraints a builder must never break. Each is here with where the app stands. "Holds" means the app does not break it today. It does not mean the requirement behind it is complete.

**Authority and execution**

| # | Constraint | In the app | State |
| --- | --- | --- | --- |
| 1 | Default deny; fail closed | The server refuses by desk and account kind. | Holds |
| 2 | One grant model, F0, F1, F2, set per store and action | The app uses desks, the operator, a backup approver, and two Virtual GM switches. Not per action. | Not built |
| 3 | No new F2 physical or cost action in phase 1 | No such action exists. Dispatch, purchase, disable, and reset cannot be saved as a lighter class. | Holds |
| 4 | F1 needs a named approver and an audit record | The operator or the named backup approver. A written authorization and an audit row. Not per action type. | Partly |
| 5 | Nothing granted by default | The Virtual GM cannot act until two switches are set. Staff hold only ticked desks. | Holds |
| 6 | No authority from conversation | Only buttons record a decision. | Holds |
| 7 | Written authorization carries every required field | A row is written on approval. The required field list is not in the sheets I have, so I cannot confirm it is complete. | Not verified |
| 8 | Recheck at execution; approvals expire | Expired and changed-ceiling approvals are refused. There is no execution step to recheck. | Partly |
| 9 | An owner may only narrow | The store ceiling cannot pass $10. Safety problems cannot be set aside. | Holds |
| 10 | The model holds no credentials and decides no policy | The Virtual GM has no model. The optional reply model only words a reply, and its wording is replaced if it overclaims. | Holds |
| 11 | Publishing is not activating | "Open for business" gates nothing and says so. | Holds |
| 12 | A waiver creates no authority | No waiver exists. | Not applicable |

**Refunds and remedies**

| # | Constraint | In the app | State |
| --- | --- | --- | --- |
| 13 | Ceilings: $10 per event; $30 and 3 per customer per 30 days; 1 per 24 hours; $150 and 20 per store per day; failure no older than 7 days | **Only the $10 per request and one per report are enforced.** The per-customer, per-day, and age limits are not. | Partly — finding |
| 14 | Refunds only for four named reasons | A request can be recorded only on a "card charged, did not start" report. | Partly |
| 15 | Every refund is approved by a person | A request waits for approval. Nothing is automatic. | Holds |
| 16 | One failure, one remedy | One request per report. Two customers on one machine share one matter. | Partly |
| 17 | No replacement vend or store credit; no "credit" wording | **The owner's choice reads "I will credit them in the payment system", and Settings has a "Credit limit" field.** | Not followed — finding |
| 18 | Unknown outcome is not retried | "Retry every mock" leaves refunds out. | Holds |
| 19 | Say "submitted" only after the provider accepts | A person records "submitted" after approval. No provider exists to accept. The customer is told no money has been sent. | Partly |
| 20 | Duplicate charge needs two distinct captures | No duplicate-charge path. | Not applicable |
| 21 | Cash and coin go to a person | The customer is told cash and coin stay with a person at the store. | Holds |
| 22 | Never $15, $8, or 45 minutes as a default | None found in the pages or code. | Holds |
| 23 | No owner-editable refund threshold or "credit limit" field | Settings has one. It can only lower the ceiling, but the field and its name are what the rule forbids. | Not followed — finding |
| 24 | Repeat machine: 2 verified failures in 6 hours or 3 in 7 days | The app uses 3 signals in 7 days and rising, and 2 customers in a day. No 6-hour rule. Signals are not verified failures. | Partly |

**Identity, privacy, isolation**

| # | Constraint | In the app | State |
| --- | --- | --- | --- |
| 25 | Name and phone alone give no customer-specific information | A new phone can file a report. A return visit needs the code before open reports are shown. | Partly |
| 26 | Never return the one-time code to the browser | **By default the app does.** This was kept on purpose so the demo can be walked through. The owner setting hides it. | Not followed by default |
| 27 | No carry-over across businesses or stores | Reports are scoped by store. **The visitor record is one row per phone number across every business**, joined to stores. | Partly — finding |
| 28 | No provider names on owner or customer pages | None. | Holds |
| 29 | Credentials stay on the server; no personal data in logs | **The server start log prints store codes.** | Partly — finding |

**Safety, security, access**

| # | Constraint | In the app | State |
| --- | --- | --- | --- |
| 30 | Never operate audio, cameras, doors, or sirens in a security incident | Nothing is operated. | Holds |
| 31 | Customer Service never calls 911 or claims monitoring; reviewed wording ships behind a switch | The default line tells the person to call 911 themselves. The reviewed wording is not in the app. | Holds |
| 32 | An emergency is never delayed and never closes because the customer went quiet | Emergency scenes go straight to the owner. Closing needs a person and a reason. No emergency path is notified. | Partly |
| 33 | An emergency suspends routine automation for that store | The Virtual GM's timed review keeps running. | Not built |
| 34 | No temporary credential for customers | None exists. | Holds |
| 35 | Access recovery only on doors that passed a door test | No door record and no unlock. | Not applicable yet |
| 36 | The door stand-in never claims the door opened | The database refuses it. | Holds |
| 37 | Required notices cannot be switched off | Three are locked on. The documents' list is longer. Nothing is sent. | Partly |
| 38 | A degraded provider fails closed and opens a case | A scripted camera drop opens an owner matter. | Partly |

**Truthfulness and closure**

| # | Constraint | In the app | State |
| --- | --- | --- | --- |
| 39 | No false closure | Assignment, acceptance, a done claim, and evidence are separate. The stop line guards the Virtual GM. | Holds on mocks |
| 40 | Resolved is not closed; closing needs a disposition and a record | An owner can take a report off the desk with a reason, and the page says that is not a verified resolution. Named dispositions are not built. | Partly |
| 41 | Declining or "unable to verify" does not close | Decline leaves it open. | Holds |
| 42 | Unknown is a legitimate state | Shown as unknown, never guessed. | Holds |
| 43 | A sent message is not a handoff | Ownership moves only on acceptance. | Holds on mocks |
| 44 | Outbound text uses approved templates only | The scripted sentences are fixed but not approved. Staff can also type a free message to the customer. | Partly |
| 45 | The brief states only verified outcomes; demo data is labelled | The brief labels simulated signals and says what is on record. | Holds on mocks |
| 46 | No "24/7", "live", voice, or automatic refund claims | None that I know of. I did not search every page for this document. | Not verified |
| 47, 48 | P0 to P3 is the only priority vocabulary | Only P0 to P3 is used. | Holds |

**Records and configuration**

| # | Constraint | In the app | State |
| --- | --- | --- | --- |
| 49 | Store every inbound event before anything else | The camera webhook does on a local database. The simulated store writes straight to the console's tables. | Partly |
| 50 | Every decision records its facts, rule version, authority, and actor | The audit trail and "Explain this case" carry the actor and rule version. Unknowns are not listed per decision. | Partly |
| 51 | Configuration audit is append-only; settings never overwrite in place | Each change writes an audit row. Settings do overwrite in place. The database does not forbid editing the audit table. | Partly |
| 52 | Limits, contacts, and timers live in configuration, not prompts | They are in Decisions and Settings. | Holds |
| 53 | Test mode cannot run a production action | Everything is a mock. | Not applicable |
| 54 | A machine's status changes only with a verification entry | Holding a machine needs a reason. Putting it back starts a watch and says it is not a repair. It does not require a verification entry. | Partly |
| 55 | Wash-dry-fold entry and order release are separate permissions | Three separate steps. | Holds |
| 56 | Do not invent contracts; treat the demo's own API as throwaway | The console's API is its own. It is not a contract with the backend. | Stated |

---

## 8. Open decisions and conflicts

**Founder decisions the documents list as open, which shape this product**

| Decision | What it blocks here |
| --- | --- |
| The pilot permission matrix per site | Exactly what the Virtual GM may do alone with real providers |
| Stability period, reopen window, recurrence window, trigger values | Every number in 5.5 |
| The reviewed emergency wording | The customer emergency line |
| Text and identity provider | A real code by text, and hiding the code by default |
| Admitting real data classes into the backend units | Composing the console with Units 1–8 |
| The production codebase decision | The same |
| Owner value method | Any hours number |
| Whether ShiftFree reviews behind the Virtual GM in a pilot, and for how long | Pilot design |

**Decisions waiting on you from this build**

1. Add a password reset and a way to add back a removed email. Both need a new function in the sign-in records.
2. With a real machine feed, whether two completed cycles are enough for the Virtual GM to close a report alone.

**Conflicts in the documents that the app has taken a side on**

| # | Conflict | What the app does |
| --- | --- | --- |
| 1 | The Virtual GM is "fully active" in one use case, "bounded act" in the operating brain, and shadow-only first in the independent review | Proposes by default; acts only on two owner switches; acting is records and assignments only |
| 2 | One summary line a day, or a multi-part brief | Both |
| 3 | "Degradation alone never creates a task", against "a degraded provider opens a case and notifies" | Opens an owner matter for a camera drop |
| 4 | The founder gives vendor dispatch to Customer Service; a use case gives it to the Virtual GM under approval | Neither dispatches. The Virtual GM assigns to a person at the store. |
| 5 | Acknowledge timers: 5, 30 minutes and next business day are suggestions; another example uses 3 minutes | 15 and 60 minutes as owner-editable starting values |

---

## 9. What is verified and what is not

**Run on 20 November**

- The three check scripts against a local server: simulated store and scheduler (42 checks), Virtual GM follow-through, and machines, people, and audit (80 checks). No failures on the last run of each.
- TypeScript build: no errors.
- Unit tests: 124 pass and 2 fail. The two failures were there before this work and are in a test file that is not to be edited.
- In the browser: the brief; agree, accept, mark done, evidence waiting; the work panel on the Virtual GM desk; adding and holding a machine; the audit trail; saving desks.
- In the browser, later the same day, as a new business following the founder test guide: register, open a store, a customer card report, Ask the Virtual GM, a refund request, owner approval, recording it as submitted, the simulated store, a proposal through to a passed evidence check, saving the Virtual GM permission on Decisions, the door check, a second store where the Virtual GM acted on its own, and the Open work assignment line.

**Not verified**

- The brief written by the clock at 7 in the morning. Only the on-demand brief was run.
- Anything marked I in the tables. Those lines come from the inventory and were not re-read.
- The deployed site. Its page files were read and nothing was written to it. It serves the build from before findings 7 to 12 in section 10, so none of those fixes is on it.
- Accessibility, on any page.
- Every claim about real providers. There are none.

**Not in the repository**

- The three check scripts. They are in `/tmp`.

---

## 10. Findings from writing this document

Checking each constraint against the code turned up six things that are wrong or weaker than the documents require. None is changed yet, except the first.

1. **Open work said "Nobody has accepted this step" on every card, even after someone accepted.** Fixed in `open-work.js` while writing this.
2. **"Credit" wording.** The owner choice "I will credit them in the payment system" and the Settings field "Credit limit" go against constraints 17 and 23. The field can only lower the ceiling, so this is a naming and placement fix, not a money risk.
3. **Refund limits.** Only the $10 ceiling and one request per report are enforced. The per-customer, per-day, and 7-day age limits in constraint 13 are not.
4. **Visitor record shared across businesses.** One row per phone number serves every business. Constraint 27 asks for a record per business relationship.
5. **The simulated store bypasses event intake.** Its events go straight into the console's tables, not through the intake functions that backend-map row 5 requires.
6. **The server start log prints store codes.** Constraint 29 keeps secrets out of logs.

Walking the founder test guide in the browser turned up six more. All six are fixed in the working copy and are not deployed.

7. **The Decisions page did not work.** The server sent a server file with the same name in place of the page script, so the form never loaded and nothing could be saved from it, including "Let the Virtual GM act". This was true on the deployed site as well. The server now looks for page files in the source folder first.
8. **A refund request could not be approved in the normal flow.** A card report stays on the customer thread, where the owner has no approve button, yet recording it as submitted needs an approval. A new refund request now moves the report to the owner's desk under "Needs you".
9. **Customer Service could not see where a refund request stood.** After a page reload the card showed an empty form again. It now shows the request, whether the owner approved it, and whether it was recorded as submitted. Recording it twice no longer tells the customer twice.
10. **"Check the door" gave a refund answer on a local setup.** It now records the door request on every setup, and the result stays under the card.
11. **A proposal the Virtual GM had already acted on still said "Your decision: agree, keep watching, or decline."** It now says the decision on record.
12. **A new card report told the customer "A refund was requested" before anyone had requested one.** It now says no refund request is on record yet. The customer's "Next step" line also follows the request through the owner's answer and the submission, where before it kept saying the owner had to approve. These two wording changes pass the build and the check scripts. They have not been seen on the page.

Still not built, as already reported: wash-dry-fold orders, editing a store's name and address after onboarding, and telling a customer when staff write on a thread the script has ended.
