# Unit 3 data dictionary — S3 local/synthetic-only

| Surface                                                | Owner                   | Boundary                                                                                     |
| ------------------------------------------------------ | ----------------------- | -------------------------------------------------------------------------------------------- |
| `configuration_revision` / `configuration_state_event` | configuration-authority | Immutable DRAFT and restrictive owner edges only; no positive ACTIVE or F2 path in Option A. |
| `authority_assignment` / event                         | configuration-authority | M104 atomically permits synthetic owner-created DRAFTER with NULL bootstrap fields only.     |
| `policy_decision`                                      | policy-action           | Deterministic restrictive, atomic audit record; `ALLOW_F2` is prohibited.                    |
| platform mutators                                      | platform-control        | Exact local/synthetic 1→2→3 deny-overlay chain; non-synthetic calls fail closed.             |

The physical manifest is the six-entry S3 successor; M101–M103 retain the accepted S2 preimage hashes.
