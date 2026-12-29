# ByrdView manual regression checklist

CONFIDENTIAL — internal use only. Run before each release, on a phone (customer pages) and a laptop (owner pages). Record pass/fail and the build tested.

Build / commit: ________  Environment: ________  Tester: ________  Date: ________

## A. Owner — setup (owner journey 01–04)
| # | Step | Expected | ✓/✗ |
|---|---|---|---|
| A1 | Open /register; enter name, business, email, 12+ character password | Account created; store setup page opens | |
| A2 | Enter store name, city, address | Owner desk opens; store name in header | |
| A3 | Look at the desk | "Nothing is waiting"; Customer help page link; verification pending and activation off shown | |
| A4 | Open People; add a person | Person can sign in to this store only (after P1-11: email invite, role chosen) | |
| A5 | Open Policy; change one problem's handling; reload | Choice persists | |
| A6 | Set credit limit to 11 | Rejected; ceiling $10 shown (D5) | |
| A7 | Add a custom problem; sign in as another operator | Not visible to the other operator (D3) | |

## B. Customer — first visit and report (customer journey 01–03)
| # | Step | Expected | ✓/✗ |
|---|---|---|---|
| B1 | Open the store link (or QR) on a phone | Store name shown; name and mobile requested (after P0-02: plus code verification and email) | |
| B2 | Register | Help sheet opens; plain language; door did not open | |
| B3 | Read Answers | Hours, refund guidance, 911 guidance; no issue opened | |
| B4 | Report Washer 1 "It did not start" with a note | Thread opens; nothing called fixed; no refund | |
| B5 | Open the store link again | (After P0-07) Washer 1 marked as reported / may be out of service | |
| B6 | Second phone: register a different customer, report Washer 1 the same way | Separate thread; cannot see the first customer's messages (D1) | |

## C. Owner — desk, Virtual GM, Customer Service (owner journey 05–06; customer 04–05)
| # | Step | Expected | ✓/✗ |
|---|---|---|---|
| C1 | Refresh owner desk | Report shown with customer name and last 4 digits, live | |
| C2 | "I've seen this" | Issue stays open; customer does NOT receive internal "seen" text (D9) | |
| C3 | Virtual GM: same open work; keep a note | Note saved and labeled with the owner's name, not Virtual GM (D7); no refund button | |
| C4 | Customer reports "My card was charged and it did not start" | Charge report shows in Customer Service with "Record a refund request" | |
| C5 | Reply to the customer | Reply appears in the customer thread | |
| C6 | Record a refund request; click again | One request only (D4); shows amount and reason (P0-13) | |
| C7 | Ask the Virtual GM | Request accepted with visible status (D11) | |
| C8 | Close an issue | A resolution reason is required; customer gets an appropriate message (D8) | |

## D. Customer — return visit
| # | Step | Expected | ✓/✗ |
|---|---|---|---|
| D1 | "This is not me"; enter the same number | (After P0-02) code sent; no name shown before verification (D2) | |
| D2 | Verify; "Check me at the door" | Door check recorded; lock did not move (demo) | |
| D3 | Enter someone else's registered number | No name revealed; cannot proceed without that phone's code | |

## E. Simulations
| # | Step | Expected | ✓/✗ |
|---|---|---|---|
| E1 | Camera: vehicle on the lot | No issue opened | |
| E2 | Camera: safety alert | Owner issue; cannot be delegated | |
| E3 | Doors and WDF: set Store entry to Simulated allow | Zone and Order release stay Unknown; activation stays Off | |

## F. Quality and language (no automation yet)
| # | Check | Expected | ✓/✗ |
|---|---|---|---|
| F1 | Read every customer screen aloud | Plain, warm language; no internal terms (verified, seam, desk, simulation) (P0-11) | |
| F2 | Read every owner screen | Owner words; honest states kept ("Seen — not fixed yet") | |
| F3 | Policy settings | Each one changes behavior or says "Not active yet" (P0-12) | |
| F4 | Screen reader (VoiceOver / TalkBack) on customer pages | All fields and buttons announced with labels (P0-13) | |
| F5 | iPhone Safari and Android Chrome | Layout fits, no horizontal scroll, buttons reachable | |
| F6 | Spanish (after P1-08) | All customer text translated | |
| F7 | Slow network (throttle to 3G) | Pages usable; clear loading and error messages | |
