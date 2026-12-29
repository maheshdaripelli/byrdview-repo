# ByrdView end-to-end and regression tests

CONFIDENTIAL — internal use only.

Automated tests for the FreeByrd / ByrdView demo (owner, customer, Virtual GM and Customer Service journeys), written from the Nov 16, 2026 review. Every run creates its own operators, stores and customers, so tests never depend on existing data.

## Setup (once)

```bash
cd byrdview-e2e
npm install
npx playwright install chromium
```

## Run

```bash
# Everything against the Render demo (default)
npx playwright test

# Against another environment
BASE_URL=https://staging.example.com npx playwright test

# Parts
npm run test:journeys      # UI journeys (desktop + phone viewport for customer pages)
npm run test:security      # isolation, auth, webhook signing, escaping, headers
npm run test:defects       # regression tests for the 15 known defects

# Open the HTML report (screenshots, video and trace for failures)
npx playwright show-report
```

Optional variables:

| Variable | Meaning |
|---|---|
| `BASE_URL` | App under test. Default `https://byrdview.onrender.com`. |
| `TEST_PASSWORD` | Password used for test operators (≥ 12 characters). |
| `FIXED` | Comma list of defect IDs to treat as fixed, e.g. `FIXED=D1,D4`. |
| `RUN_RATE_LIMIT=1` | Also run the rate-limit test (sends many requests; use a test environment). |

## What the suites cover

| File | Covers | Status today |
|---|---|---|
| `tests/journeys/owner-onboarding.spec.ts` | Register → open store → owner desk; verification/activation shown as separate states; sign out | Should pass |
| `tests/journeys/customer-report.spec.ts` | First visit → report washer → thread (nothing called fixed, no refund) → owner desk shows name + last 4 → "I've seen this" keeps it open; FAQ opens no case | Should pass |
| `tests/journeys/customer-return-visit.spec.ts` | "This is not me" → same number → door check → lock did not move | Should pass |
| `tests/journeys/vgm-and-service.spec.ts` | VGM shows open work, notes don't verify, no refund button; CSA reply reaches customer; refund request recorded, not sent | Should pass |
| `tests/security.spec.ts` | Tenant isolation (404), owner APIs need a session (401), signed webhooks, no email enumeration, HTML escaped, security headers, unguessable thread tokens | Should pass |
| `tests/simulation.spec.ts` | WDF seams independent and activation stays off; vehicle opens no issue; safety alert goes to owner and is locked; repeat sighting not duplicated | Should pass |
| `tests/known-defects.spec.ts` | D1–D14 from the review, written as the correct behavior | Expected to fail until fixed |

## How the known-defect tests work

Each defect test asserts what *should* happen and is marked with `knownDefect('D#', ...)`, which wraps Playwright's `test.fail()`:

- While the defect exists, the test is reported as **expected to fail** (the run stays green).
- When a fix ships, Playwright reports **"expected to fail, but passed"** (the run goes red). Delete that `knownDefect(...)` line; the test is now a permanent regression guard.
- To check a fix without editing code: `FIXED=D1 npm run test:defects`.

| ID | Backlog | Defect |
|---|---|---|
| D1 | P0-01 | Second customer merged into the first customer's private thread |
| D2 | P0-02 | Phone number alone reveals and assumes a customer identity |
| D3 | P0-03 | Custom problem types shared across operators |
| D4 | P0-04 | Duplicate refund requests |
| D5 | P0-05 | Credit limit above PMD-05 $10 accepted |
| D6 | P0-07 | Reported machine still shown as available |
| D6b | P0-01/07 | Owner can't see the second reporter (OI-05) |
| D7 | P0-06 | Owner's note attributed to the Virtual GM |
| D8 | P0-08 | Close needs no resolution reason |
| D9 | P0-09 | Internal "seen" status sent to the customer |
| D11 | P0-10 | Ask the Virtual GM fails (503) |
| D13 | P1-01 | Customer link derived from the store name |
| D14 | P1-02 | Hours silently default to 6 AM–10 PM |

Defects 10, 12 and 15 from the review (policy without effect, staff passwords, polish/accessibility) are covered by the manual checklist; add automated tests once the intended behavior is specified.

## Notes

- **Rate limits.** Customer registration is rate-limited per IP. The helpers back off and retry on HTTP 429, and the suite runs one worker. On a dedicated test environment, raise the limit or allow the CI IP.
- **Cold starts.** Render free instances can take 30–60 s to wake; timeouts are set to 90 s.
- **Test data.** Emails are `qa-…@example.com`, phones are fictional 512-555-01xx numbers, store names start with `QA `. Clean up periodically by those patterns. **Note:** the D3 test creates a custom problem type that, while D3 is open, every operator can see — run it against a test environment, or delete items titled `D3 scope check …` afterwards.
- **Time of day.** Camera "person" routing depends on store hours; the tests only assert hour-independent behavior.
- **Accessibility.** Add `@axe-core/playwright` and an axe scan per page once P0-13 is done.
- The Render console is a demo (Connor, 2026-11-15). Point `BASE_URL` at the governed build when it exists; the same journeys and defect tests apply.
