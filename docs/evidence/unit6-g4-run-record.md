# Unit 6 M403 G4 Run Record (single-use finite local/synthetic validation)

**Status:** G4 **PASS**. The single authorized run was consumed once. It is not to be repeated without a new disposition and authorization.
**Run ID:** `U6M403-G4-20261004T175026Z` (2026-10-04, 17:50:26Z–17:52:52Z; official command 17:50:37Z–17:52:38Z).
**Authorization:** Founder U6-G4 Finite Local/Synthetic Authorization Record (`8fc679c6fd2e951fefba19a654f521b729e0adf531ea55e242337334880e28da`), read inside work order `86ecfa21…6263` §7.5 and ruling `d81a472c…6390`, after the G1–G3 Independent Assurance Disposition `d047ea0f0e703f6d97a09f870eb7ea7801956334c13d17973f025f29afe924d0` (ACCEPT WITH NON-BLOCKING FINDINGS). Received in governing set `U6_M403_G4_GOVERNING_SET_20261004.zip` (`781da699…0dfc`; internal manifest `2f06b300…6cba`; 16/16 members verified before the run).
**Claim ceiling:** `LOCAL_SYNTHETIC` only. No provider, credential, webhook, network, real data, external effect or activation.
**Git:** none. The authorization permits no additional Git action, so this record and the evidence bundle are delivered outside the repository. The work order §3.1 path for this record is `docs/evidence/unit6-g4-run-record.md`; placing it there needs a separate Git authorization.

## 1. Code under test and byte binding (G1–G3 finding F1 pattern)

| Item | Value |
| --- | --- |
| Executed commit | `24ed91743fe57d7b318b803a3a178648be6c5ffe` (tree `be66fa85446edee1d305471fc6b4d79d1351da71`), clean working tree before and after |
| G3/Assurance-reviewed code commit | `e6de8171fca7f3496e1189f3be43074c958a8f64` (tree `639a1e175eac024b783e8751d1836c1eb2fa0a3e`) |
| Difference executed vs reviewed | `docs/evidence/unit6-g1-g3-gate-record.md` only. The script aborts on any non-`docs/` difference, a dirty tree, or a different head. |
| Bound artifacts | `bound-artifacts.sha256` `d0f591be…c852` (M403 SQL, manifest, verification SQL, runner; M301–M304; M401–M402; `unit6.ts`; both predecessor manifests; role fixture; U6 fixtures; M403 specs; lockfile) |

## 2. Environment controls

| Control | Evidence |
| --- | --- |
| Toolchain | Node `v24.21.0`, pnpm `10.34.6`, Vitest `4.1.11`, testcontainers `12.2.0`, @testcontainers/postgresql `12.2.0`, Docker `29.6.2`, PostgreSQL `17.11 (Debian 17.11-1.pgdg12+2)` |
| No engine before the run | `PRE_ENGINE=0`, Docker socket absent; the script aborts otherwise |
| Isolated engine | started for this run only with `--ip-forward=false --ip-masq=false`; daemon proxy set to unreachable `127.0.0.1:9` |
| No outside network | probe container to `1.1.1.1:443`: `EGRESS_BLOCKED` (the official command would not have run otherwise) |
| No image pull | pinned images cached: `postgres@sha256:639ab7ce…b652`, `redis@sha256:976ab0f0…68c8`, `testcontainers/ryuk:0.14.0` (plus unrelated cached `postgres:17`, unused); image list identical pre/post |
| Fresh databases | Testcontainers created new PostgreSQL 17.11 and Redis 7.4.7 containers from the pinned digests; 0 containers existed before the run |
| Deadline and exit capture | `timeout --preserve-status 30m`; exit captured by `EXIT=$?` as the next command |

## 3. Official command and result

`FREEBYRD_U6_CATALOG_EXPORT_DIR=<run>/export FREEBYRD_U5_CATALOG_EXPORT_DIR=<run>/export FREEBYRD_U4_CATALOG_EXPORT_DIR=<run>/export timeout --preserve-status 30m pnpm run test:integration --reporter=verbose --no-file-parallelism --maxWorkers=1`

(The three variables only select the directory for metadata-only catalog exports.)

**Exit 0.** Test files 15/15; tests **183/183** passed; 0 failed; 0 skipped; 0 todo. Duration 118.3 s.

| Group | Files | Passed |
| --- | ---: | ---: |
| M403 (`unit6-m403-verification-submit` 16, `-readback-capability-fact` 11, `-catalog-acl` 14) | 3 | **41** |
| Unit 5 / U6 foundation | 4 | 55 |
| Unit 4 | 4 | 53 |
| Units 1–3 (incl. PostgreSQL + Redis image harness) | 4 | 34 |

Each M403 suite applied, on its own fresh database, Units 2–4, the role fixture, M301 → M401 → M402 → M302 → M303 → M304, then the isolated M403 runner.

## 4. Catalog exports (metadata only; no table data)

All 22 exports are present. Each M403 suite wrote `pre-m403` and `post-m403` exports covering functions (with ACL), schema/relation/column ACL, relation RLS flags, policies, comments, indexes, constraints, types, triggers, roles, memberships, parameter ACL and migration metadata. Unit 4/5 suites wrote their own tranche exports.

Read-only post-run analysis (`analyze.mjs`, output `catalog-analysis.txt` `59f44479…e40e`) over all three M403 databases:

| Dimension | Pre | Post | Added | Removed |
| --- | ---: | ---: | ---: | ---: |
| functions (rows per grantee) | 145 | 155 | 10 | 0 |
| schema_acl | 104 | 108 | 4 | 0 |
| relation_acl | 711 | 720 | 9 | 0 |
| column_acl | 29 | 36 | 7 | 0 |
| policies | 67 | 73 | 6 | 0 |
| comments | 112 | 117 | 5 | 0 |
| indexes | 217 | 220 | 3 | 0 |
| constraints | 738 | 750 | 12 | 0 |
| types (rows per grantee) | 80 | 95 | 15 | 0 |
| triggers | 545 | 545 | 0 | 0 |
| role_attributes / role_memberships / parameter_acl | 28 / 15 / 3 | same | 0 | 0 |
| migration_metadata | 6 | 7 | 1 (`202610010403`) | 0 |

- **No pre-existing catalog row was removed or altered** in any dimension.
- **Every added row is an enumerated M403 object or grant:**
  - functions: the five functions, each with its owner and its one literal grantee;
  - schema ACL: the four §5 USAGE grants;
  - relation and column ACL: the nine relation grants and the seven cursor `UPDATE` columns;
  - policies: the six `u6_m403_*` policies;
  - comments: the five function comments;
  - indexes: the three `*_m403_key_unique` indexes;
  - constraints: the twelve `*_m403_*` constraints;
  - types: the five request types, each with owner `fb_migration`, its definer and its caller.

  No trigger, role or membership changed.
- **The added set is identical across the three independent fresh databases.** The in-run `unit6-m403-catalog-acl` suite asserts the same roster, and its in-migration assertion block and `unit6-m403-verification.sql` passed.

## 5. Inventory and destruction proof

| Check | Pre | Post (after reaping) | After destroy |
| --- | ---: | ---: | ---: |
| Containers | 0 | 0 | 0 |
| Volumes | 0 | 0 | 0 |
| Networks | 3 (`bridge`, `host`, `none`) | 3 | 3 (same IDs; byte-identical list) |
| Images | 4 | 4 (identical) | not removed (cached pinned images) |

- Run-owned residue after Testcontainers/Ryuk reaping: 0 containers, 0 volumes, 0 networks. Nothing unrelated pre-existed apart from cached images.
- Post-run: engine processes 0; Docker socket absent; listeners on 5432/6379/8080 0; Testcontainers/Ryuk processes 0; `HEAD` unchanged and tree clean.

## 6. Limitations (carried forward verbatim in substance)

This evidence remains limited to local/offline checks. It does **not** include an advisory-database refresh, a dedicated SAST or secret-scanning engine, or SBOM regeneration. The existing Baseline-1 `testcontainers` inventory limitation remains disclosed and unresolved.

G1–G3 Assurance non-blocking findings N1–N8 are unchanged by this run and carried forward. The G4 authorization permits no source or Git change, so none was edited:

- N1/N2: a pre-commit failure raises and rolls back (governed by §4.1/§4.3 and ruling §3.2.5); `RETRYABLE_FAILURE` is defensive and unreachable.
- N3: idempotent replay is guaranteed only for row-bearing requests.
- N4: the cursor →`REVOKED` transition and the persisted-registry `REVOKED` branch are structurally unreachable.
- N5: a held sequence stalls permanently; a future skip/reissue decision is required.
- N6: the ad hoc scan is not yet pinned in the repository. Its exact pattern and scope are in the G1–G3 package (`scan.sh` `5693f268…f427ef91`).
- N7: fixture-created facts remain unproven product paths.
- N8: the Unit 4/5 point-in-time verifiers permanently report the two required M403 deltas.

## 7. Non-evidence disclosure

All earlier database runs were non-evidence development activity under U6-D3. That includes the earlier 183/183 execution of this same command (log `23d163b1…d0b6`). None of them is G4 evidence. This record and its bundle are the only G4 evidence.

## 8. Evidence hashes (SHA-256)

| Artifact | SHA-256 |
| --- | --- |
| Official command log `g4-command.log` | `c456abcb10b0acf78e503489e4bf464681f7b540cf708f8c8be00b1c30426988` |
| Phase log `phases.log` | `8e2a1522bc4c096ba6b7ebaa012e5b9418032560d4999fd47e2022f60f0a0095` |
| Run script `run.sh` | `c7f30a05d0c3e872e5ae2bebd36b1af0c376af1557974c7dde5207f97fd30e76` |
| Bound artifact list | `d0f591be11aa6548cddb94a811402d1e8652dd5bc8985662386a7ccd6dffc852` |
| Toolchain banner | `501933590b6930a95e06fabd052625c80737cffe9433f4ee35aa386abd66eee5` |
| Egress/version probe | `c1adcad16c19faad6577ec0ca373ac00050e9574f82ad2c32a3dbd44ece5ec6f` |
| Engine info | `89cf4c1c284687692be1799f2fe9ce419ea4dca94a1b1325d6a07f811210083e` |
| Engine log | `fa64a8e3a87690dbc7fcf2a4212f08431012b2184fdabde4a33af31e7aa91a9b` |
| Image list (pre = post) | `8d0c345f25bb7484cafaa36b3388e11caae8215931626ccea0deda62a75a9c67` |
| Network list (pre = after destroy) | `f7364cddcd5a6191af58453c0ac071f9403118f411daf1368d2b2c37f6e92bf6` |
| Container/volume lists (all empty) | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| Catalog analysis output / script | `59f444792a04e3afa55eaf8fbada6ab535a9540494951ea2b358881c06b0e40e` / `6880413686ff71e1372f3cb88c07b6ee77a98718f7cbd8dde42d3cf45f50ec9b` |
| Catalog export pre / post M403 (`unit6-m403-catalog-acl`) | `f243dea142ade158a69581c8074ef790e30bd2e303187d94893e09619cc6b307` / `79433da954882dc1da1960991a0507d8ad7fe3ace491e5a2a7844f4b0060a030` |
| Bundle manifest `MANIFEST.sha256` (51 files, every other bundle file) | `537f0c68b673ab6d722a70936ddc9d67a98e0d294f35c88e1f1cf0dd0700736c` |
| Evidence bundle `U6M403-G4-20261004T175026Z-evidence.tgz` (828,211 bytes) | `788472eec037c7238de53243e84f1dd1ba91284a91df7536bf3d401c8e7e2711` |

This record is not inside the bundle.

## 9. Next step

Independent Assurance review of this G4 evidence. No PR, merge, tag, release, deployment, activation, Git action or `main` change is authorized.
