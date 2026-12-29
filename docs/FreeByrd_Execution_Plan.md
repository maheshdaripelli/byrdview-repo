# Execution plan

You lead. Two junior engineers build. AI drafts. You accept or reject every module on staging.

Commercial launch of one store. Freeze the week of 2 August 2027. The account opener records the store open the week of 30 August 2027. The earlier July date assumed three people who could close a module alone. With two juniors, your review is on the critical path, so the date moves four weeks.

Read [How to read the construction plan](How_to_read_the_construction_plan.md) before assigning work. Spec links for each module are in [the module plan](FreeByrd_Module_Plan.md).

## Rules for every task

1. The task names one work order and the acceptance lines to demo. Example: WO06, S06-AC-01 and S06-AC-02.
2. AI may draft the screen and the test. The junior runs it on staging and brings you the result.
3. You reject the change if a text is marked sent, a door is marked open, money is marked paid, or a repair is marked verified before that provider returns that result.
4. A junior does not edit `db/migrations/`, `render.yaml`, or the payment, door, and camera result writers. Those stay with you.
5. A module is done when you have seen each of its acceptance lines on staging, or Connor has deferred that line in writing.

## Who owns which module

| Person | Modules | Work orders |
| --- | --- | --- |
| You | Cases, owner desk, Virtual GM, cameras, doors, machines, payments, staging, release | WO02 with the juniors on layout only, WO03, WO04, WO09 health, WO10 |
| Junior 1, the person | Sign-in screens, texts and calls, customer help | WO01 screens, WO06, the send half of WO03 notices |
| Junior 2, the business | Rules, onboarding, HubSpot, billing, wash-dry-fold, support desk, scorecard | WO05, WO07, WO08, WO09 value |

## Week of 23 November 2026 — start, no feature work

You file the vendor asks: SMS, door, camera webhooks, LaundroWorks, HubSpot, and one of Stripe or QuickBooks. Render stays the demo.

Both juniors read sections 1, 1.1, 3, 5.1, and 8 of the construction plan, using the reading guide. They do not open a feature branch this week.

Connor decides, or the named module waits: DEC-A Virtual GM in the pilot, DEC-B HubSpot is in, DEC-C emergency words, DEC-E the door vendor, Stripe or QuickBooks.

## 7 December 2026 – 15 January 2027 — staging, then screens

You build staging with TEST_MODE, the test control API, the spec error envelope, and a database role that cannot insert a report, a refund, a close, a door result, or a payment around the database function. Done when a location-scoped call on staging hits the real store, and a direct insert from the app role fails.

Junior 1 builds the customer page layout for WO06: visible labels, 44 px targets, email field, data-testids. The return code stays as it is until you and the SMS provider change it. Done when S06-AC-01’s field list is on the page and the lock line still says the lock did not move.

Junior 2 builds the onboarding question list for WO05 so it shows exactly Q01–Q20, each missing until answered. Saving an answer as a non-opener stays pending. Done when S05-AC-07’s question list is visible and a manager cannot approve it.

## 18 January – 26 February 2027 — cases, camera, door, sign-in

You build WO02 and the case half of WO03: real case states, invalid moves refused, security and operations in separate lists, one incident per machine per day. Then the camera path: signature, dedupe, quarantine, shadow, heartbeat as a coverage gap. Then one on-site door check. Done when a camera event creates one case, and the door page shows the lock’s own result.

Junior 1 builds sign-in for WO01 under your review: session expiry, sign-out everywhere, MFA enrollment, invites. SMS codes start only after the provider sandbox answers. A second person cannot take a phone without that code. The API does not return the code. Done when tests 12–23 in the 18 Nov workbook pass on staging.

Junior 2 builds the rules screen for the matrix: ceiling, configured level, effective level, five-verb rights, history with a diff. Safety cannot be set to ignore. Done when a forged role cannot save, and the history shows who changed what.

## 1 March – 23 April 2027 — money, machines, Virtual GM, customer replies, HubSpot

You connect payments and machines. Money is recorded only when the processor returns a receipt. Counters follow PMD-05, including the limits beyond $10. Machine up, down, and fault come from the machine. Then WO03 on live sources: the Virtual GM proposes from a live result, you agree, acting still does not unlock, refund, or close. One work order per incident. A repeat within 7 days reopens the same incident. Done when tests 131–143 pass without a verified repair or a paid refund.

Junior 1 builds approved reply templates and the owner-desk queues on top of your case states. A reply does not restate a report as fact. P1 is 5 minutes, P2 is 30, P3 the next business day, unless the owner saved another timer. Acknowledgement stops the ladder. Done when a failed text moves to the next person and the digest shows the pending decisions.

Junior 2 builds HubSpot and billing, backend only. Closed Won opens the onboarding record and the welcome email. No laundromat-customer data in the browser. One billing system: subscription, billing profile, past due. Then the four meeting forms, the site-assessment upload, and drills DRL-001 through DRL-015 as passed or not passed. Done when a Closed Won creates the onboarding record and a past-due account is visible to the opener.

## 26 April – 18 June 2027 — gates, phone, wash-dry-fold, support, scorecard

You turn the five readiness stages into gates. Open for business stays blocked while a required provider is still a mock. The quiet sentence says the store is calm only when coverage is complete and current. Done when S02-AC-01 and S02-AC-02 both demo: calm with full coverage, and no all-clear when one source is stale.

Junior 1 connects the phone provider. A call counts only after that provider accepts it. Email intake lands on the same case. Done when the owner card does not say someone was called unless the provider accepted the call.

Junior 2 builds wash-dry-fold as three results (entry, zone, order release), the support desk behind a support grant, and scorecard days 0, 30, 60, 90, and 120. Hours saved stays blank until Connor gives the formula. Done when S07-AC-08 shows three separate results, and a person without a support grant sees no other store.

## 21 June – 30 July 2027 — staffed day and soak

One staffed day on the real devices. The Virtual GM makes one live proposal. You agree or decline. The store stays unopened. Then two weeks of soak. Each engineer fixes only their own modules. You keep the rejection rule from the top of this plan.

## Week of 2 August 2027 — freeze

No feature work. Pen test, security review, restore drill, runbooks. WO10 records the named build, the simulated seams, and the residual risk. A green test that required a false “sent,” “open,” or “paid” stays open.

## Week of 30 August 2027 — open

Connor signs the checklist. The account opener records the store open.

If the door vendor, LaundroWorks, HubSpot, or the billing system is more than three weeks late, this date moves by the same amount.

## Later, and not this date

The 30,000-store table in the gap sheet. Laundry Club. Voice meetings, unless Connor asks for them.
