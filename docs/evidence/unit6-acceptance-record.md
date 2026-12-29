# Unit 6 M403 Founder Acceptance Record

**Unit:** FreeByrd Backend Unit 6 M403 (provider read, ingress, readback and final ACL), local/synthetic.
**Founder decision:** "Founder authorization — Unit 6 M403 PR preparation and creation" (2026-10-04), following the independently accepted G4 evidence and the paired G5 closure. It authorizes documentation-only commits on `claude/unit6-m403` (the G4 run record and this record), their push, PR creation to `main`, and observation of the required PR checks. It does **not** authorize merge, release, deployment, activation, provider/network/credential use, real data or effects, implementation/source changes, changes to `main`, or a change to the GitHub linear-history setting.

## Bound review chain

| Record                                             | Reviewer          |  Bytes | SHA-256                                                            | Disposition                                                               |
| -------------------------------------------------- | ----------------- | -----: | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| M403 Work Order V1.0 (effective)                   | Architecture      | 56,627 | `86ecfa21fcbd702e38e20eb7da87100a2f040ac8e1e6746470f33181196d6263` | Effective implementation envelope                                         |
| M403 Composition and Atomicity Ruling              | Architecture      | 10,153 | `d81a472c41fc1175a792d6c323e0da7512b30144c3613f23831f379b905c6390` | Bound interpretation                                                      |
| G0 Erratum Confined Assurance Confirmation         | Assurance Agent 2 |  4,127 | `cdc33b43d216316422a51d1fe7e00821a706b0ad6192c563573effe122f373e6` | CONFIRMED (`unit6.ts` fingerprint only)                                   |
| G1–G3 Independent Assurance Disposition            | Assurance Agent 2 | 10,060 | `d047ea0f0e703f6d97a09f870eb7ea7801956334c13d17973f025f29afe924d0` | ACCEPT WITH NON-BLOCKING FINDINGS (N1–N8)                                 |
| Founder U6-G4 Finite Local/Synthetic Authorization | Founder           |  2,446 | `8fc679c6fd2e951fefba19a654f521b729e0adf531ea55e242337334880e28da` | Single-use G4 authorized                                                  |
| G4 Independent Assurance Disposition               | Assurance Agent 2 | 11,417 | `6e708e0b0c2ffecc4a15974f0d2eb06a490d8544616cff1d7fa6bfa8e20655aa` | ACCEPT                                                                    |
| G5 Architecture Review Disposition                 | Architecture      |  9,637 | `4a5a4c96371f21936adea57354404b02a99617c53777eec35cc4c32724dd8aa7` | ACCEPT                                                                    |
| G5 Evidence Handoff Manifest and Paired Closure    | Assurance Agent 2 |      — | `feb489ecfb6aa4816b4529288c9b5ed25a352a8728a0eaae70eafe44fd141726` | §10.1–§10.5 met; M403 implementation-complete as local/synthetic evidence |

## Bound evidence

| Item                                       | Identity                                                                                                                                                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline / protected `main`                | `efcb5d784185d42e29bc34e91e8b0f8862be86fe` (tree `5aa4c0354c395149449e48594d20a2173ebfbc6f`)                                                                                                                                                  |
| G3-reviewed code commit                    | `e6de8171fca7f3496e1189f3be43074c958a8f64` (tree `639a1e175eac024b783e8751d1836c1eb2fa0a3e`)                                                                                                                                                  |
| G4 executed commit                         | `24ed91743fe57d7b318b803a3a178648be6c5ffe` (tree `be66fa85446edee1d305471fc6b4d79d1351da71`); difference from the reviewed code commit is `docs/evidence/unit6-g1-g3-gate-record.md` only                                                     |
| G4 run                                     | `U6M403-G4-20261004T175026Z`; official command exit 0; 15/15 files, 183/183 tests (M403 41); 0 skipped; zero catalog removals; zero residue                                                                                                   |
| G4 evidence package                        | `FreeByrd_Backend_Unit_6_M403_G4_Evidence_Package_20261004.zip`, 826,117 bytes, SHA-256 `58e5ad0f5725177715f6de4d559a8ad324e8ed1b83cb788e9f16d22576f71bdc`                                                                                    |
| Inner evidence bundle                      | `U6M403-G4-20261004T175026Z-evidence.tgz`, 828,211 bytes, SHA-256 `788472eec037c7238de53243e84f1dd1ba91284a91df7536bf3d401c8e7e2711`; inner `MANIFEST.sha256` `537f0c68b673ab6d722a70936ddc9d67a98e0d294f35c88e1f1cf0dd0700736c` (51 entries) |
| G4 run record (as reviewed in the package) | `unit6-g4-run-record.md`, 10,230 bytes, SHA-256 `fad0ee2de7550b8780eeafecb387f7a4126002529f834dd2ccac131604dcfe5d`; committed at `docs/evidence/unit6-g4-run-record.md`                                                                       |

## Preservation of the sealed G4 run record

`docs/evidence/unit6-g4-run-record.md` is committed **byte-for-byte unchanged** (SHA-256 `fad0ee2de7550b8780eeafecb387f7a4126002529f834dd2ccac131604dcfe5d`, 10,230 bytes): the exact Assurance-reviewed evidence artifact from the sealed G4 package. Its markdown table padding differs from Prettier style, and reformatting would change its reviewed hash. By Founder direction it is treated as a sealed evidence artifact and is never run through Prettier.

The only exclusion is a new root `.prettierignore` that lists this one exact path. Prettier 3 still applies `.gitignore` alongside it, and no glob, directory or other file is excluded. Source code, configuration and every other document (including this record) remain subject to `pnpm format-check`.

The G4 run is consumed once and must not be re-run without a new disposition and authorization.

## Carried-forward open items (non-blocking)

- G1–G3 findings N1–N8, unchanged:
  - N1/N2: pre-commit failure raises and rolls back; `RETRYABLE_FAILURE` is defensive and unreachable.
  - N3: idempotency is frozen only for row-bearing requests.
  - N4: two structurally unreachable branches.
  - N5: a held sequence stalls permanently, so a future unit must decide on a single skip/reissue authority.
  - N6: the no-network/no-secret scan is not yet pinned in the repository.
  - N7: fixture-created facts remain unproven product paths.
  - N8: the Unit 4/5 point-in-time verifiers permanently report the two required M403 deltas.
- G4 findings:
  - F1: Redis is evidenced by pinned image digest.
  - F2: "identical additions" excludes the migration-metadata timestamp field.
  - F5: Assurance did not re-execute the engine.
- Limitations: no advisory-database refresh, dedicated SAST/secret-scanning engine or SBOM regeneration; the Baseline-1 `testcontainers` inventory limitation remains disclosed and unresolved.
- Records process: archive the G4 evidence package through the Master Register. The shared corpus has reached the standing archive threshold (191 files), and no archive action has been taken.

## Authority boundary after acceptance

- Git: documentation-only commits and push to `claude/unit6-m403`, and PR creation to `main`. Merge, tag, release and any other ref remain separately controlled; the merge method is decided separately after the PR is green.
- No deployment, activation, provider/credential/network contact, real data or real effect.
