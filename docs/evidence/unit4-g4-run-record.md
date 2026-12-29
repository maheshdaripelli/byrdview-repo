# Unit 4 G4 Run Record (single-use finite validation)

**Status:** G4 **PASS**. Run consumed once; not to be repeated without new authorization.
**Run ID:** `U4-G4-20261003T224717Z` (2026-10-03, 22:47:23Z–22:48:28Z).
**Authorization:** Founder, after G1–G3 re-verification (`docs/evidence/unit4-g1-g3-reverification-record.md`).
**Code under test:** HEAD `744492ab21a7e64d5754c1962e67adc6c039b4a4` (tree `7fb91551bc8d54ea6db8eff475c0688738a0468b`), clean. The only difference from gate commit `d1c03d7b…` is the re-verification record (documentation). Bound migration hashes are identical to that record.
**Claim ceiling:** implemented local/synthetic action-support framework only; `SIMULATOR_TEST_ONLY`. No provider, credential, real data, external effect or activation.

## 1. Environment controls

| Control                   | Evidence                                                                                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No engine before the run  | `PRE_ENGINE=0`; `PRE_CONTAINERS=0`                                                                                                                                                       |
| Isolated engine           | Docker 29.6.2 started for this run only with `--ip-forward=false --ip-masq=false`                                                                                                        |
| No outside network        | Probe from a container on the default bridge to `1.1.1.1:443`: `EGRESS_BLOCKED` (the official command would not have run otherwise)                                                      |
| No image pull             | Daemon proxy set to unreachable `127.0.0.1:9`; pinned images (`postgres@sha256:639ab7ce…`, `redis@sha256:976ab0f0…`, `testcontainers/ryuk:0.14.0`) cached; image list identical pre/post |
| Fresh database            | Testcontainers created new PostgreSQL 17.11 containers from the pinned digest; no prior container existed                                                                                |
| Deadline and exit capture | `timeout --preserve-status 30m`; exit captured directly                                                                                                                                  |

## 2. Official command and result

`FREEBYRD_U4_CATALOG_EXPORT_DIR=<run>/export timeout --preserve-status 30m pnpm run test:integration --reporter=verbose --no-file-parallelism --maxWorkers=1`

**Exit 0.** Test files 8/8, tests **87/87** passed, 0 failed, 0 skipped. Duration 42.6 s.

| File                                 | Passed |
| ------------------------------------ | -----: |
| `unit4-controlled-execution.spec.ts` |     27 |
| `unit4-acl-rls-scope.spec.ts`        |      8 |
| `unit4-migration-catalog.spec.ts`    |      9 |
| `unit4-section6-evidence.spec.ts`    |      9 |
| **Unit 4 subtotal**                  | **53** |
| Units 1–3 regression (4 files)       |     34 |

## 3. Catalog exports (before and after M107 + M201–M205)

| Dimension          | Pre | Post | Note                                                                                                                                                                                                                                                                                                  |
| ------------------ | --: | ---: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| role_attributes    |  19 |   19 | unchanged                                                                                                                                                                                                                                                                                             |
| role_memberships   |  11 |   11 | unchanged                                                                                                                                                                                                                                                                                             |
| parameter_acl      |   3 |    3 | unchanged                                                                                                                                                                                                                                                                                             |
| column_acl         |  14 |   14 | unchanged                                                                                                                                                                                                                                                                                             |
| triggers           | 133 |  249 | 116 added, 0 removed; every added trigger is an internal `RI_FKey_*` trigger of a declared U4 FK. Only four attach to frozen relations: tenant ← `controlled_action`, tenant ← `action_consumer_checkpoint`, location ← `controlled_action`, principal ← `controlled_action` (Architecture §6 item 9) |
| migration_metadata |   0 |    6 | M107, M201–M205                                                                                                                                                                                                                                                                                       |
| others             |     |      | schema/relation ACL, policies, types, functions, indexes, constraints, comments grew with the U4 objects; asserted by `unit4-migration-catalog.spec.ts`                                                                                                                                               |

## 4. Destruction verification

| Check                                                          | Result |
| -------------------------------------------------------------- | ------ |
| Containers after Testcontainers/Ryuk reaping                   | 0      |
| Volumes / user networks after destroy                          | 0 / 0  |
| Engine processes (dockerd, containerd, shims, postgres, redis) | 0      |
| Docker socket                                                  | absent |
| Listening sockets on 5432 / 6379 / 8080                        | 0      |
| Testcontainers / Ryuk processes                                | 0      |

**Disclosure:** three orphaned anonymous volumes from earlier non-evidence development runs were present when the engine started (not attached to any container, not used by this run). The count was unchanged after reaping (3) and all were removed in the destroy step. Volume names were not recorded.

## 5. Evidence hashes (SHA-256)

| Artifact                                              | SHA-256                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| Official command log                                  | `8113cb1c7e14c320a3d5383f34b672b17e8d7f0e779c93068e3e84d90cab5de3` |
| Phase log                                             | `22b00a76fa203466da251e0938643fc9973d9f4095f99d844a85b709b778dbdf` |
| Run script                                            | `4f04ac201c5f607751d8cc4364ef6f9a879a6cea7bc11007a42290817cb0da66` |
| Bound artifact hash list                              | `c5d4618e6d16aa2fc615d73161457a057a74589a97fec5ad433e59678e49248a` |
| Catalog export pre                                    | `e30afec7d0443abf14a43977de93eea566fc7838d3e569393fc2aa959d2d7ecd` |
| Catalog export post                                   | `50101f79e261f3dc35867411e539cea512071901ab637200f56e7f1aa120ee4b` |
| Egress probe                                          | `d100e6ef34665a73219606ee3a2f3db8b0e387ab0063e049a5d9dd1e6b01cd17` |
| Image list (pre = post)                               | `5817fe95ed99ab24fa19003536650114617118fd24388298f4990625b18735d0` |
| Engine log                                            | `2f44a28b52d3eeb3b6598cbb8befc054bdc229d96075fb5ef7ebb32eebd14bd7` |
| Evidence bundle `U4-G4-20261003T224717Z-evidence.tgz` | `3adf017cfdf5f5362ea6fcfe328c7d88c96d5ce9a4530cd2c7a42c5b3df71cb4` |

The bundle was handed to the Founder for retention outside the temporary workspace.

## 6. Next step

Architecture and independent Assurance review of this G4 evidence. No PR, merge, release, deployment or activation is authorized.
