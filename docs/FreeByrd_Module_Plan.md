# Commercial launch, by module

One store. Three engineers. Freeze the week of 5 July 2027. The account opener records the store open the week of 2 August 2027.

Each module has one owner. Open the link, read that section, and that is the work. The week codes (W0–W12) are the rows in the gap sheet, so Connor can map this plan back to his estimate.

## The three jobs

| Engineer | Owns | Modules |
| --- | --- | --- |
| Suresh | The store, after a case exists | Cases, owner desk, Virtual GM, cameras, doors, machines, payments, release |
| Engineer 2 | The person | Sign-in, texts and calls, customer help |
| Engineer 3 | The business | Rules, onboarding, HubSpot, billing, wash-dry-fold, support desk, scorecard |

Suresh leads the July proof. Each engineer fixes only their own modules.

## Where to click

These four files cover every module. The phase sheets are inside the index workbook.

- [Gap sheet, W0–W12 and DEC-A–H](ByrdView_R1_Gap_Traceability_CONFIDENTIAL.xlsx) — the week list and the open decisions
- [Engineering index, Phase 01–10](<SafeSpin24 — Engineering Document Master Index & 10-Phase Handoff.xlsx>) — Connor’s module list, with the Drive link on each row
- [18 Nov live test workbook](FreeByrd_Live_vs_Spec_18Nov_CONFIDENTIAL.xlsx) — the 148 tests, sheet “Remaining work”
- [Construction plan R1](https://drive.google.com/file/d/1FtOXEWwAeJ3p7J3Uw2rz15ctk_Y19G6w/view) — work orders WO01–WO10 and the acceptance lines S01–S10

Published rules, used by more than one module:

- [PMD V1.2](https://drive.google.com/file/d/1KHZG4GVzCuv-CVfBXTYkfMiI05ZV3v3q/view)
- [Permission matrix V1.4](https://drive.google.com/file/d/1OuQPtU-BtanywZuxllP4hMYPe5tLHFrR/view)
- [Master handoff V1.4](https://drive.google.com/file/d/1iqcqreEfYWHksuYphqrY6ey5v5vpQBwG/view)
- [Boundary contract V1.2](https://drive.google.com/file/d/1ZiTBonDpLxmqn7vidXEl-cDouN_rkM7C/view)

---

## Suresh — the store

### 1. Cases

Week **W2**. Phase 03 in the index.

Open: [R1, work order for FreeByrd ops, acceptance in §7](https://drive.google.com/file/d/1FtOXEWwAeJ3p7J3Uw2rz15ctk_Y19G6w/view) and [closure and escalation matrix](https://drive.google.com/file/d/1BEnENuVXysXJPE1p-Sdwew_k6HtTsni2/view). In the gap sheet, rows **SCEM V1.3 §2, §4, §8.1** and **PMD-10**.

A case has the real states, a priority, a history, and one incident per machine per day. An invalid move is refused. A timeout stays unknown and is not sent again.

Already recorded on this console: priority, one machine-day incident, explain, a work order left unknown. Still to build: the full state list, invalid-transition guards, and an audit that can be searched.

### 2. Owner desk

Week **W5**. Phase 02 in the index.

Open: [R1 owner workspace, S02 acceptance](https://drive.google.com/file/d/1FtOXEWwAeJ3p7J3Uw2rz15ctk_Y19G6w/view) and [product blueprint v2](https://drive.google.com/file/d/1-3THmrXEc5Z9edbNDooIlgl0s1PesATI/view). Gap sheet row **W5**. Tests 96–107, 126, 146, 147 in the 18 Nov workbook.

Home shows what needs the owner, with freshness. Security and operations are separate lists. A quiet page is one sentence, and it says the store is calm only when coverage is complete.

Already recorded: Needs you, a quiet sentence, the decision packet on the card. Still to build: the two queues, machine chips from the live machine, “This wasn’t right,” and Ask FreeByrd from the case in front of the owner.

### 3. Virtual GM

Week **W8**. Phase 03 in the index. Decision **DEC-A**.

Open: [Virtual GM operating brain v1.1](https://drive.google.com/file/d/1_IuZAfaCcDtCrZEf-8saQ-6pgxstgzkF/view) and [permission matrix, F1 for dispatch, purchase, disable, reset](https://drive.google.com/file/d/1OuQPtU-BtanywZuxllP4hMYPe5tLHFrR/view). Gap sheet rows **W8** and **D11**. Tests 131–143 in the 18 Nov workbook. Vertical proof is R1 §139, acceptance S10-AC-04.

The Virtual GM proposes from a live camera, door, or machine result. The account opener agrees, unless Decisions says the Virtual GM may act. Acting records a request. It does not unlock a door, send money, dispatch a technician, or close the case. A repeat within 7 days reopens the same incident.

Already recorded: propose, act-as-request, F1 cannot be saved as F2, 24-hour check, 7-day reopen. Still to build: the port (D11), the eight families from live sources, assignment and fallback, and one live proposal on the staffed day.

### 4. Cameras, doors, machines, payments

Week **W9**, these four providers. Phase 04 for cameras and doors. Phase 09 for health.

Open: [Rhombus architecture B1.1](https://drive.google.com/file/d/1ewrZtCqQFlC0wcB1upC1l7D5iodWg-uE/view), [event adapter acceptance v1.2](https://drive.google.com/file/d/1Hcxxsh8bHkmiSE8agIhatgltqoq5zwgY/view), and the local copy [Rhombus plan](Rhombus_Integration_Architecture_and_Plan_CONFIDENTIAL.pdf). Refunds: [PMD V1.2, PMD-05](https://drive.google.com/file/d/1KHZG4GVzCuv-CVfBXTYkfMiI05ZV3v3q/view). Decisions **DEC-D** and **DEC-E**.

The provider’s own reply is the result. A mock acceptance is not an open lock, a paid refund, or a verified repair. Money uses the counters in PMD-05, not only the $10 event ceiling.

Already recorded: signed camera ingress and eight mocks that say the lock did not move and no money was sent. Still to build: the live camera path (dedupe, quarantine, shadow, heartbeat), one on-site door check, machine up/down/fault, and a payment receipt before anyone records money sent.

### 5. Release

Week **W12**. Phase 10 in the index.

Open: [R1 §7, S10-AC-01 through S10-AC-07](https://drive.google.com/file/d/1FtOXEWwAeJ3p7J3Uw2rz15ctk_Y19G6w/view) and [Phase II validation](https://drive.google.com/file/d/1WzLvC8ttIARMvE3KpKO4vGSHuvf4J6Xq/view). Gap sheet rows **W12** and **SCEM G1–G8**.

Failure injection, load, restore, runbooks, then a pen test after the July freeze. A test stays open if the only way to pass it is to mark a text sent, a door open, or money paid before that provider says so.

---

## Engineer 2 — the person

### 6. Sign-in

Weeks **W0** and **W1**. Phase 01 in the index.

Open: [effective FE-R1](https://drive.google.com/file/d/1XFKT-tClZQgZInKD4yaZhtnHG_w4aZoF/view) and [R1, S01-AC-01 through S01-AC-10](https://drive.google.com/file/d/1FtOXEWwAeJ3p7J3Uw2rz15ctk_Y19G6w/view). Gap sheet rows **W0**, **W1**, **D2**, **N2**, **N5**, **N6**. Tests 12–23 in the 18 Nov workbook. Identity reference: [identity and scale report](https://docs.google.com/document/d/19oQuxMpwmsYTSePmc4g3C4GEzyz3w14V/edit).

A second person cannot take over a phone without the SMS code. The code is sent by SMS and is not returned by the API. Sessions expire and can be revoked. Staging has TEST_MODE so the suite can run. Render stays the demo (**DEC-G**).

Already recorded: the job menu, `/access`, people list, and HSTS on this build. Still to build: SMS codes, rate limits, MFA, invites, session revoke, the Origin check, and the staging harness.

### 7. Texts and calls

Week **W3**, plus phone in **W9**. Schedule C is named in the gap sheet row **W3**. Decision **DEC-F**.

Open: [master handoff](https://drive.google.com/file/d/1iqcqreEfYWHksuYphqrY6ey5v5vpQBwG/view) for the ladder, and [CSA architecture v1.1](https://drive.google.com/file/d/1z--z3RtMI7e7oaW7UViVLJucRMaZtSUL/view) §§11 and 21. Tests 65–75 in the 18 Nov workbook.

P1 waits 5 minutes, P2 waits 30, P3 is the next business day, unless the owner saves another timer. Acknowledgement stops the ladder. A failed text moves to the next person. A call counts only after the phone provider accepts it.

Already recorded: the ladder as “not sent,” with backup at 5 minutes and owner at 10. Still to build: real SMS delivery, the daily digest, email, and the phone provider.

### 8. Customer help

Week **W4**. Phase 06 in the index.

Open: [CSA architecture v1.1](https://drive.google.com/file/d/1z--z3RtMI7e7oaW7UViVLJucRMaZtSUL/view), [CSA handoff v1.2 §§21–22](https://drive.google.com/file/d/1xR5hlTXiWO6ZSDXYBuRA8kzhV2sshckK/view), and [R1 WO06](https://drive.google.com/file/d/1FtOXEWwAeJ3p7J3Uw2rz15ctk_Y19G6w/view). Templates: [PMD V1.2, PMD-06](https://drive.google.com/file/d/1KHZG4GVzCuv-CVfBXTYkfMiI05ZV3v3q/view), Schedule D §§8–9. Safety: gap sheet **N4**, **PMD-07**, decision **DEC-C**.

Help answers from approved templates and does not restate a report as fact. Access shows “Ready to go in?” and the lock’s own result. The emergency line stays the draft until Connor accepts the UC-05 words.

Already recorded: `/access`, the draft 911 line, and a door request that says the lock did not move. Still to build: the template registry, email intake, the restricted-customer path, and labels at 44 px.

---

## Engineer 3 — the business

### 9. Rules and people

Week **W6**. Phase 01 shared configuration, acceptance **S01-AC-07**.

Open: [permission matrix V1.4, UI-01 through UI-09](https://drive.google.com/file/d/1OuQPtU-BtanywZuxllP4hMYPe5tLHFrR/view) and [PMD V1.2, PMD-09](https://drive.google.com/file/d/1KHZG4GVzCuv-CVfBXTYkfMiI05ZV3v3q/view). Gap sheet row **W6**. Decision **DEC-H**.

Each action shows the ceiling, the configured level, and the effective level. A manager cannot approve configuration. Safety cannot be set to ignore. History keeps a diff and can roll back.

Already recorded: drafts, history, the safety lock, and F1 refused as F2. Still to build: the matrix screen, the five-verb rights, and the counters beyond $10.

### 10. Onboarding

Week **W7**. Phase 05 in the index.

Open: [base B.2](https://drive.google.com/file/d/1It8Ef8DNw__xZijA5lSFC5B_OdS2QHlx/view), [SF-ONB-001](https://drive.google.com/file/d/1SFI_dMzF4-yjXcXFcqPuml2aTx1-A4c_/view), and [OI-10](https://drive.google.com/file/d/1JXraM_qb8dgjx7KFGriwRjupLJkJ_8O_/view). Gap sheet row **W7**. Tests 107–116 in the 18 Nov workbook.

Questions are exactly Q01–Q20 and stay missing until answered. An answer from anyone except the account opener stays pending. The five readiness stages read live facts and block “Open for business” while a required provider is still a mock. Drills DRL-001 through DRL-015 are passed or not passed.

Already recorded: the question page and five stages as a list. Still to build: the completion gate, the site-assessment upload, the equipment list, the drills, and the owner summary email.

### 11. HubSpot and billing

Commercial launch. Decision **DEC-B**. The gap sheet currently leaves HubSpot out. Connor strikes that line in writing, or this module comes off the August date.

HubSpot, backend only: Closed Won opens the onboarding record, the company crosswalk, and the welcome email. No laundromat-customer data in the browser. One of Stripe or QuickBooks: subscription, billing profile, past due. Four meetings stay forms unless Connor also asks for voice.

### 12. Wash-dry-fold

Week **W9**, the WDF part. Phase 07 in the index.

Open: [master handoff WF-11](https://drive.google.com/file/d/1iqcqreEfYWHksuYphqrY6ey5v5vpQBwG/view) and [matrix UI-15](https://drive.google.com/file/d/1OuQPtU-BtanywZuxllP4hMYPe5tLHFrR/view). Acceptance **S07-AC-08**.

Store entry, restricted zone, and order release are three separate results. An order is released only when the operator’s system confirms it. Laundry Club stays deferred.

### 13. Support desk

Week **W10**. Phase 08 in the index.

Open: [R1, S08-AC-01 through S08-AC-09](https://drive.google.com/file/d/1FtOXEWwAeJ3p7J3Uw2rz15ctk_Y19G6w/view) and [AIROE contract v1.0](https://drive.google.com/file/d/1iwH0FoNyAd8c8t9OthoOeB1TXdWO8oaO/view). Gap sheet row **W10**.

A support grant is required before anyone searches another store. The desk shows the onboarding queue, dead letters, provider health, and the audit. AIROE usage has a hard limit. The key-gated `/platform` page is not this desk.

### 14. Scorecard

Week **W11**. Phase 09 in the index.

Open: [effectiveness measures v1.0](https://drive.google.com/file/d/1XZ0I42rvTyAh9WAX71SAwpyrOQvmXgH2/view) and [master handoff DEC-012](https://drive.google.com/file/d/1iqcqreEfYWHksuYphqrY6ey5v5vpQBwG/view). Gap sheet row **W11**. Acceptance **S09-AC-01 through S09-AC-09**.

Days 0, 30, 60, 90, and 120. A 14-day diary. Hours saved stays blank until Connor gives the formula.

Already recorded: the scorecard page, Day 0 counts, hours saved marked “not calculated.”

---

## Order

Engineer 2 starts with sign-in, because the customer page and the texts depend on it. Suresh starts with cases, because the owner desk and the Virtual GM read cases. Engineer 3 starts with rules, because onboarding saves into those rules.

Cameras, doors, SMS registration, HubSpot, and billing are filed the week of 23 November 2026. If any of those is more than three weeks late, the August date moves by the same amount.

## Connor decides these before the module can finish

| Decision | Module it blocks | Link |
| --- | --- | --- |
| DEC-A Virtual GM in the pilot | Virtual GM | [Gap sheet](ByrdView_R1_Gap_Traceability_CONFIDENTIAL.xlsx) |
| DEC-B strike the “no HubSpot” line | HubSpot and billing | Same sheet |
| DEC-C accept the emergency words | Customer help | [PMD-07](https://drive.google.com/file/d/1KHZG4GVzCuv-CVfBXTYkfMiI05ZV3v3q/view) |
| DEC-D human refunds, receipt required | Payments | [PMD-05](https://drive.google.com/file/d/1KHZG4GVzCuv-CVfBXTYkfMiI05ZV3v3q/view) |
| DEC-E name the door vendor | Doors | [Rhombus plan](https://drive.google.com/file/d/1ewrZtCqQFlC0wcB1upC1l7D5iodWg-uE/view) |
| DEC-F timers, or the owner’s own | Texts and calls | [Gap sheet](ByrdView_R1_Gap_Traceability_CONFIDENTIAL.xlsx) |
| DEC-G production is not Render | Sign-in | [Open questions](https://drive.google.com/file/d/1-3VSOJNQbGytOIclizKOCuC7GJiv7Vw5/view) |
| DEC-H which matrix version | Rules and people | [Matrix V1.4](https://drive.google.com/file/d/1OuQPtU-BtanywZuxllP4hMYPe5tLHFrR/view) |
| Stripe or QuickBooks | HubSpot and billing | Connor |
| The hours formula | Scorecard | [DEC-012](https://drive.google.com/file/d/1iqcqreEfYWHksuYphqrY6ey5v5vpQBwG/view) |

## Later, and not this date

The 30,000-store table at the bottom of the [gap sheet](ByrdView_R1_Gap_Traceability_CONFIDENTIAL.xlsx): organisation-wide tenancy, a durable timer fleet, and multi-site operations. It is listed so it is not forgotten. It is not in the August date.
