# Unit 5 / U6 Foundation — G1–G3 Assurance2 review request

**Requested by:** Founder disposition 2026-10-04 ("G4: NOT YET … first send the completed G1–G3 package to Assurance2").
**Scope:** independent review of G1–G3 for the combined U5 M301–M304 / U6 M401–M402 tranche, and of the implementation choices disclosed in `docs/evidence/unit5-g1-g3-gate-record.md` §6. G4 has not been run and will not be run until Assurance clears G1–G3.
**Source state:** gate commit `fab9b9b4b1b0de9aaf17e5e16f4d54a8a44c91a9` (tree `d0d51a1b95cc7e91975fb32e6329272eae3fc2ad`); records added afterwards are documentation only. Branch `claude/unit5-u6-foundation` (save-only). Baseline `cb07288e026011facedb34db6e6cd56f0cd13249`.
**Governing set:** Work Order V1.0 (`788f0283a41d4af92746a9f6ee5cb9e2e003678c6bbdc8917249ec4233b1cbab`), D1–D6 Binding Annex, N2 Binding Annex, N2 B1/B2 Assurance confirmation, D1–D6 ruling and Assurance dispositions.

## Package

The review package is a ZIP with a non-self-listed `MANIFEST.sha256` (SHA-256 of every other file in the package). The package's own SHA-256 is reported separately with the delivery, not inside it.

| Folder              | Contents                                                                                                                                                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source/`           | Every path changed since the baseline, as listed in `CHANGED_PATHS.txt` (migrations, role fixture, schema artifacts, verification SQL, runners, module/testkit sources, fixtures, tests, boundary validator, records), copied from the delivered commit. |
| `gates/`            | G1–G3 logs and summaries exactly as captured (`toolchain.txt`, `g1*.txt/log`, `g2*.txt/log`, `g3-scan.txt`).                                                                                                                                             |
| `non-evidence/`     | The last dev (non-evidence) run log of the exact G4 command (142/142), included only as disclosure. It is not gate evidence and does not consume G4.                                                                                                     |
| `CHANGED_PATHS.txt` | `git diff --name-status --no-renames` baseline → delivered commit.                                                                                                                                                                                       |

## Questions for Assurance

1. Do G1, G2 and G3 (with the carried-forward option (b) limitations stated in the record §4) pass as recorded?
2. Do the six implementation choices in record §6 conform to the work order and annexes? The three most material:
   - **Usage rights accompanying literal grants (§6 item 1):** M304 adds schema/type `USAGE` so the literal EXECUTE grants are callable — notably type `USAGE` on `fb_u5_evidence_access_request_v1` for the ingress definer (annex §2.2 internal call) and schema `USAGE` on `freebyrd_evidence_audit` for `fb_evidence_access_audit_runtime`. No table, column, sequence or additional EXECUTE privilege is granted.
   - **Test-only lifecycle states (§6 item 2):** M401 has no port promoting `DRAFT → OBSERVING/CERTIFIED/SUSPENDED`; N2 derivation for those states is proved via the D2 administrator fixture in `tests/fixtures/unit6/**` only.
   - **Unverified-scope disposition reads (§6 item 4):** a lineage without a verified scope snapshot is always `DENIED/SCOPE_NOT_VERIFIED`, and one access-audit row is still appended.
3. Is anything required to change before G4 is authorized?

## Response format requested

A table of questions 1–3 (and each §6 item), each `CONSISTENT` or `CORRECTION REQUIRED BEFORE G4` with direction. Any correction is applied, re-verified through G1–G3 (with non-evidence dev runs under the confirmed carry-forward), and resubmitted before G4 is requested.
