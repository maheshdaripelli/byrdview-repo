# How to read the construction plan

File: [ByrdView_Frontend_Construction_Plan_and_Work_Orders_R1_20261008.md.odt](ByrdView_Frontend_Construction_Plan_and_Work_Orders_R1_20261008.md.odt)

The copy with ` (1)` in the name is the same file. Open either one.

Identity on the first line: `BV-FE-CONSTRUCTION-20261008-R1`. Status on that same line: correction candidate, hash check still pending, not issued, no runtime activation. The last paragraph says this file grants no construction order, implementation, merge, release, or activation.

Read it in this order. Skip everything else until you need a specific acceptance line.

## 1. First page, section 1

ByrdView is the human experience. It is not a second operating system, a policy engine, or the record of what happened. The owner pages are a job list: Home, Open Work, Locations, Customer Service, Visitor Management, Reports, FreeByrd, Integrations, Rules & Authority, Users & Permissions, Activity, Settings. Customers use Access and Help.

## 2. Section 1.1, the ready / gated table

Each row has three columns. “Ready to construct now” means a shell and fixtures. “Gated” means a live contract (C-01 through C-16) is still required. “Not claimed” is the sentence you must not say. That table is the whole document in one view.

## 3. Section 3, the ten work orders

This is the table of contents. Each work order is one module. The paragraph under it names the R1 section numbers it covers. You do not need the rest of section 3.

| Work order | What it is | R1 sections |
| --- | --- | --- |
| WO01 Platform & trust | Shared shell, session, errors, tests | §§8–28, 133–143 |
| WO02 Owner workspace | Home, Open Work, locations | §§29–39 |
| WO03 FreeByrd & Virtual GM | How agent work is shown | §§49–70, 131–140 |
| WO04 Visitor & physical | Door and camera status | §§55, 64, 78–81 |
| WO05 Onboarding | Four meetings, Q01–Q20 | §§40–44 |
| WO06 Customer | Access and Help | §§45–60 |
| WO07 Laundry programs | Wash-dry-fold, three separate results | §§46–58, 77 |
| WO08 Internal workspace | Support desk and AIROE | §§92–101, 110–118 |
| WO09 Reporting & value | Health and hours, from returned numbers | §§79–102 |
| WO10 Release evidence | Proof for a named build | §§124–142 |

## 4. Section 5.1, the claim boundary

One page. It lists what a screen is allowed to imply. A Virtual GM proof is not a pilot. A camera event is not a verified condition. Wash-dry-fold does not become the store’s order system.

## 5. Section 7, only the work order you are building

Each work order starts with “Outcome and scope,” then “Acceptance requirements (not pre-passed),” then lines `S0x-AC-01` onward. Read the outcome paragraph and those lines. Skip the hash tables.

## 6. Section 8, the rules on every page

Route access is not permission. A visible button is not an authorized action. A decision is not execution. An assignment is not acceptance. A provider acceptance is not a verified result. A passing fixture is not a release.

## What to ignore on a first read

Section 2 is source hashes. Section 4 is the contract queue (C-01 through C-16). Section 6 is evidence seals. Section 9 and 10 are the correction log against the previous draft. None of those tell you what the screen does.
