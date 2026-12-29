# Unit 5 / U6 Foundation G4 Run Record (single-use finite validation)

**Status:** G4 **PASS**. The single authorized run was consumed once. It is not to be repeated without a new disposition and authorization.
**Run ID:** `U5U6-G4-20261004T132328Z` (2026-10-04, 13:23:28Z–13:25:25Z; official command 13:23:40Z–13:25:11Z).
**Authorization:** Founder authorization of 2026-10-04 following Assurance2 "ACCEPT FOR G4 WITH NON-BLOCKING FINDINGS" on the G1–G3 package.
**Code under test:** commit `c6c3e5676817f5b97f3a9994a23c3cd285ccd35b` (tree `8d4624510a02b88c27a20a305068ccec3424726a`), clean working tree. This is the independently reviewed head itself (diff vs reviewed head: none). Relative to gate commit `fab9b9b4b1b0de9aaf17e5e16f4d54a8a44c91a9` the only differences are three documentation files (`docs/evidence/unit5-g1-g3-gate-record.md`, `docs/source-control/unit5-g1-g3-assurance-review-request.md`, `docs/source-control/unit5-traceability.md`). The run script verified this and would have aborted on any non-documentation difference.
**Claim ceiling:** `LOCAL_SYNTHETIC` only. No provider, credential, webhook, network, real data, external effect or activation.

## 1. Pre-execution byte check

| Check                                                            | Result                                                                                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Local HEAD = remote `claude/unit5-u6-foundation` = reviewed head | `c6c3e567…5b` on all three                                                                                                                  |
| Working tree                                                     | clean (0 entries)                                                                                                                           |
| Source/DDL/test/fixture change since reviewed head               | none                                                                                                                                        |
| Bound artifact hashes (`bound-artifacts.sha256`)                 | identical to `docs/evidence/unit5-g1-g3-gate-record.md` §1 (M301–M304, M401–M402, role fixture, both manifests, verification SQL, lockfile) |

## 2. Environment controls

| Control                   | Evidence                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Toolchain banner          | Node `v24.21.0`, pnpm `10.34.6`, Vitest `4.1.11`, testcontainers `12.2.0`, @testcontainers/postgresql `12.2.0`, Docker `29.6.2`, PostgreSQL `17.11 (Debian 17.11-1.pgdg12+2)`                    |
| No engine before the run  | `PRE_ENGINE=0`                                                                                                                                                                                   |
| Isolated engine           | Docker started for this run only with `--ip-forward=false --ip-masq=false`                                                                                                                       |
| No outside network        | Probe container on the default bridge to `1.1.1.1:443`: `EGRESS_BLOCKED`. The script would not have run the official command otherwise.                                                          |
| No image pull             | Daemon proxy set to unreachable `127.0.0.1:9`; pinned images cached (`postgres@sha256:639ab7ce…b652`, `redis@sha256:976ab0f0…68c8`, `testcontainers/ryuk:0.14.0`); image list identical pre/post |
| Fresh database            | Testcontainers created new PostgreSQL 17.11 containers from the pinned digest; 0 containers existed before the run                                                                               |
| Deadline and exit capture | `timeout --preserve-status 30m`; exit captured by `EXIT=$?` as the next command                                                                                                                  |

## 3. Official command and result

`FREEBYRD_U5_CATALOG_EXPORT_DIR=<run>/export FREEBYRD_U4_CATALOG_EXPORT_DIR=<run>/export timeout --preserve-status 30m pnpm run test:integration --reporter=verbose --no-file-parallelism --maxWorkers=1`

(The two environment variables only select the directory for the metadata-only catalog exports.)

**Exit 0.** Test files 12/12; tests **142/142** passed; 0 failed; 0 skipped. Duration 89.3 s.

| File                                            | Passed |
| ----------------------------------------------- | -----: |
| `unit5-ingress-canonical.spec.ts`               |     24 |
| `unit5-acl-rls-scope.spec.ts`                   |     10 |
| `unit5-migration-catalog.spec.ts`               |      7 |
| `unit6-foundation-connection-crosswalk.spec.ts` |     14 |
| **Unit 5 / U6 foundation subtotal**             | **55** |
| Unit 4 regression (4 files)                     |     53 |
| Units 1–3 regression (4 files)                  |     34 |

## 4. Ordered apply and catalog exports

Apply order recorded in migration metadata (post export): `unit5:202610010301`, `unit6_foundation:202610010401`, `unit6_foundation:202610010402`, `unit5:202610010302`, `unit5:202610010303`, `unit5:202610010304`. This is the Rev-5 executable order.

Metadata-only exports (no table data) were written for each tranche spec, before and after M301–M304/M401–M402, plus the Unit 4 catalog export. The `unit5-migration-catalog` pair:

| Dimension          | Pre | Post | Added | Removed |
| ------------------ | --: | ---: | ----: | ------: |
| role_attributes    |  28 |   28 |     0 |       0 |
| role_memberships   |  15 |   15 |     0 |       0 |
| parameter_acl      |   3 |    3 |     0 |       0 |
| schema_acl         |  80 |  104 |    24 |       0 |
| relation_acl       | 412 |  711 |   299 |       0 |
| column_acl         |  14 |   29 |    15 |       0 |
| policies           |  42 |   67 |    25 |       0 |
| types              |  29 |   80 |    51 |       0 |
| functions          | 101 |  145 |    44 |       0 |
| indexes            | 110 |  217 |   107 |       0 |
| constraints        | 371 |  738 |   367 |       0 |
| comments           |  64 |  112 |    48 |       0 |
| triggers           | 249 |  545 |   296 |       0 |
| migration_metadata |   0 |    6 |     6 |       0 |

No pre-existing catalog row was removed or altered in any dimension. Roles and memberships are unchanged by the migrations (the pre export follows the role fixture). All 296 added triggers are internal FK (`RI_FKey_*`) triggers of declared constraints. The only ones attached to pre-existing relations are the declared scope-spine FKs to `freebyrd_tenant_location.tenant` and `freebyrd_tenant_location.location`. None attach to principal or any other frozen relation. Unit 1–4 invariance is also asserted inside the run by `unit5-migration-catalog.spec.ts`: the Unit 4 catalog verifier passes and every pre-tranche Unit 4 export row is preserved.

## 5. Inventory and destruction proof

| Check      |                                  Pre | Post (after reaping) |                               After destroy |
| ---------- | -----------------------------------: | -------------------: | ------------------------------------------: |
| Containers |                                    0 |                    0 |                                           0 |
| Volumes    |                                    0 |                    0 |                                           0 |
| Networks   | 3 (default `bridge`, `host`, `none`) |                    3 |           3 (same IDs, byte-identical list) |
| Images     |                                    4 |        4 (identical) | not removed (cached pinned images retained) |

- Run-owned residue after Testcontainers/Ryuk reaping: 0 containers, 0 volumes, 0 networks. Destruction was limited to run-owned resources, and there were none left to remove.
- Unrelated pre-existing resources: none, apart from the cached images. The image list includes `postgres:17` (`d74eeac9…`), a cached image unrelated to this run; it was not used and is recorded in `images-pre.txt`.
- Post-run: engine processes (dockerd, containerd, shims, postgres, redis) `0`; Docker socket absent; listening sockets on 5432/6379/8080 `0`; Testcontainers/Ryuk processes `0`.

## 6. Limitations (carried forward verbatim in substance from Assurance F2/G3)

This evidence remains limited to local/offline checks. It does **not** include an advisory-database refresh, a dedicated SAST or secret-scanning engine, or SBOM regeneration. The existing Baseline-1 `testcontainers` inventory limitation remains disclosed and unresolved.

## 7. Non-evidence disclosure

All earlier database runs were non-evidence development activity under the Founder-confirmed Unit 4 option (a) carry-forward. That includes the previous 142/142 execution of this same command (log `d498032c2135438597065242b754056046eed83c9dc6da523d33165c81c0148e`). None of them is G4 evidence. This record and its bundle are the only G4 evidence.

## 8. Evidence hashes (SHA-256)

| Artifact                                                                | SHA-256                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Official command log `g4-command.log`                                   | `5393b0fc12fc4db16f346cac3e4eb57f1f3fcdc8edcd147463328cfe1acea879` |
| Phase log `phases.log`                                                  | `1c4e11a4a2ec4a96e5df2112277d9228f984c1bb0e9b65363dfb60a22a9cbb5a` |
| Run script `run.sh`                                                     | `8ac426fe4e0fdf24fb4d38b3c51447d5de6620557110442520cc94f18eb76c29` |
| Bound artifact list                                                     | `85ce935b91469c3ed035942b0e83c0a0ab23987b9fe4adb2b031bfdcfe10804b` |
| Toolchain banner                                                        | `b76a6ce624e2ebd2586e7ca2595daead7ae0a82342cec2e593088d953a6d6fed` |
| Egress/version probe                                                    | `c1adcad16c19faad6577ec0ca373ac00050e9574f82ad2c32a3dbd44ece5ec6f` |
| Engine info                                                             | `89cf4c1c284687692be1799f2fe9ce419ea4dca94a1b1325d6a07f811210083e` |
| Engine log                                                              | `de286cc8a261e0c0975dc5a0dbe2e0c5482e1610e9e5c40247d87b0e02abe039` |
| Image list (pre = post)                                                 | `8d0c345f25bb7484cafaa36b3388e11caae8215931626ccea0deda62a75a9c67` |
| Network list (pre = after destroy)                                      | `0b7dc9e35a6c9549e8cc275aa16ad0f41fffdc612d40f72b6a0e40faea799806` |
| Container/volume lists (pre, post, destroyed; all empty)                | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| Catalog export pre (`unit5-migration-catalog`)                          | `2059174a610e485b830b1302fde7623e9d2c5f98008cb31c738758cbb0328d90` |
| Catalog export post (`unit5-migration-catalog`)                         | `fbb0e25201eba980972047fb007417ec69c74b3bbeef42f3abba50e47d294463` |
| Bundle manifest `MANIFEST.sha256` (every other bundle file)             | `7557dda7697645c2afb33b6089ad3372a4aae862b9e177993838cba26c8c1aee` |
| Evidence bundle `U5U6-G4-20261004T132328Z-evidence.tgz` (338,616 bytes) | `a98392e64e33edb8dc9d996c2388bdce6e312b8d948a163e40e18e30b8f7b35e` |

The bundle is handed to the Founder for retention outside the temporary workspace. This record is not inside the bundle.

## 9. Next step

Control review of this G4 evidence. No PR, merge, release, deployment, activation or `main` change is authorized.
