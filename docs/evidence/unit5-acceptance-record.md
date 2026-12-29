# Unit 5 / U6 Foundation Acceptance Record

**Unit:** FreeByrd Backend Unit 5 (event ingress, normalization, evidence) with the U6 foundation (M401–M402).
**Founder acceptance:** granted 2026-10-04 on the basis of the completed G1–G3 independent Assurance review, the successful single-use G4 evidence run, Assurance acceptance of G4 and Architecture acceptance of G5. The same disposition authorizes **PR creation only** against `main` from `claude/unit5-u6-foundation`. It does not authorize merge, release, deployment, activation or any additional G4 execution.

## Bound review chain

| Record                                         | Reviewer             |     Bytes | SHA-256                                                            | Disposition                              |
| ---------------------------------------------- | -------------------- | --------: | ------------------------------------------------------------------ | ---------------------------------------- |
| G1–G3 Independent Assurance Disposition        | Assurance Agent 2    |     9,442 | `b9649a82c8ea1e1b9ddf0ecfef66432898bc48f010da7e9221d1501fd18d8d95` | ACCEPT FOR G4 WITH NON-BLOCKING FINDINGS |
| G4 Evidence Assurance Disposition (final)      | Assurance Agent 2    |     6,790 | `7c650f77923b41f4119fa8008b281f7e790927fbb7ef1b99eff008e0353922ef` | ACCEPT at the unit boundary              |
| G5 Independent Architecture Review Disposition | Architecture Agent 1 |    14,624 | `6d4737da2e8e573a958775bf7752e5b2465e0f94c5401fd8e73c33bf046989e7` | ACCEPT                                   |
| Current Backend Governing Package rev3         | (package)            | 1,821,347 | `9f9156177ba69387d2d31f24b91197138a66151c5b8b4c0fc019999c1338db4b` | 52/52 payload members verified           |

**Governing inputs:** Work Order V1.0 `788f0283a41d4af92746a9f6ee5cb9e2e003678c6bbdc8917249ec4233b1cbab`; D1–D6 ruling `2b2146f9…`; D1–D6/N1 binding annex `bcf14173…`; N2 ruling `981d9cee…`; N2 annex `1d9d9528…`; Rev-5 specification `059363a3…` and matrix `75045ccc…`.
**Baseline / protected `main`:** `cb07288e026011facedb34db6e6cd56f0cd13249`. **Gate commit:** `fab9b9b4b1b0de9aaf17e5e16f4d54a8a44c91a9`. **Code under G4 (reviewed head):** `c6c3e5676817f5b97f3a9994a23c3cd285ccd35b` (tree `8d4624510a02b88c27a20a305068ccec3424726a`). Later commits on the branch add documentation only (the G4 run record and this record).
**G4:** run `U5U6-G4-20261004T132328Z`, 142/142, evidence bundle `U5U6-G4-20261004T132328Z-evidence.tgz`, 338,616 bytes, SHA-256 `a98392e64e33edb8dc9d996c2388bdce6e312b8d948a163e40e18e30b8f7b35e` (inner `MANIFEST.sha256` `7557dda7697645c2afb33b6089ad3372a4aae862b9e177993838cba26c8c1aee`, 37 members). G4 is consumed once and must not be re-run without a new disposition and authorization.

## G4 claim discipline (preserved verbatim from `docs/evidence/unit5-g4-run-record.md`)

> **Status:** G4 **PASS**. The single authorized run was consumed once. It is not to be repeated without a new disposition and authorization.

> **Claim ceiling:** `LOCAL_SYNTHETIC` only. No provider, credential, webhook, network, real data, external effect or activation.

> Control review of this G4 evidence. No PR, merge, release, deployment, activation or `main` change is authorized.

The no-PR statement was accurate at the time of the run. The Founder has since accepted the unit and authorized PR creation only; merge still requires a separate explicit Founder authorization. No release, deployment, provider activation, credential or real-data authority exists.

## Limitations carried forward (Assurance F2, verbatim in substance)

This evidence remains limited to local/offline checks. It does **not** include an advisory-database refresh, a dedicated SAST or secret-scanning engine, or SBOM regeneration. The existing Baseline-1 `testcontainers` inventory limitation remains disclosed and unresolved.

## Non-blocking findings carried forward

| #               | Finding                                                                                                                                                                                | Unit 5 status                                                                                                                              | Future-unit requirement                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| G1–G3 F1        | Bind both the gate commit and the commit G4 runs on.                                                                                                                                   | Done: the G4 run record binds reviewed head `c6c3e567` and gate commit `fab9b9b4`, with the documentation-only delta listed.               | Every run record binds the gate commit and the executed commit.                                                           |
| G1–G3 F2        | G3 limitations must be repeated verbatim so they are not silently upgraded.                                                                                                            | Done in the G4 run record §6 and above.                                                                                                    | Each future G3/G4 restates which limitations still apply.                                                                 |
| G1–G3 F3        | `read_canonical_delivery_status_v1` / `replay_canonical_delivery_v1` validate envelope, contract and scope but do not recompute a request digest; they are owner-only in this tranche. | Recorded; no product effect.                                                                                                               | The U7/U9 work order that grants these ports must decide whether a request digest is required before any non-owner grant. |
| G1–G3 F4        | G4 needed the disposable engine route plus pre/post inventory and destroy proof.                                                                                                       | Done: pre/post container, volume, network and image inventory; run-owned-only destroy; post-run proof.                                     | Keep the run-owned-only destroy and full inventory pattern.                                                               |
| G4 N1           | The official command also set `FREEBYRD_U4_CATALOG_EXPORT_DIR`, consumed only by the frozen Unit 4 harness.                                                                            | Recorded; not a new Unit 5 surface.                                                                                                        | None.                                                                                                                     |
| G4 N2           | The single-use G4 run is consumed.                                                                                                                                                     | Recorded.                                                                                                                                  | Any further Unit 5 engine run needs a new authorization.                                                                  |
| G4 action       | Seal the evidence bundle into a controlled closed-history archive batch and record its hash and member map in the Master Register.                                                     | **Open, owned by the records process** (Founder/Assurance archive route). Bundle hash and member manifest are stated above for that entry. | Archive each unit's G4 bundle through the Register before relying on any single workspace copy.                           |
| Architecture G5 | Register indexing and evidence preservation remain controlled record-management follow-up.                                                                                             | Same open records action as above.                                                                                                         | None beyond the records process.                                                                                          |

## Authority boundary after acceptance

- Git: PR creation from `claude/unit5-u6-foundation` to `main` is authorized. Merge, tag, release and any other ref remain separately controlled.
- No deployment, activation, provider/credential contact, real data or real effect.
- U6 M403 (adapter read, cursor, inbound verification, source observation, readback) remains outside this unit.
