# #93 against the ADR-0002 runtime: what stays, what moves, what is proposed obsolete (S05 T1)

Written 14 December 2026 on main `7ea8ec55`. **ADR-0002 is not decided.** #1256 has no answer, and its default
applies only from 29 December 2026: Pages for the web; API, workers and PostgreSQL in one managed region; the
`gefi-api` and `gefi-compliance` Worker deploy jobs retired. Every disposition below was written as a **proposal under that
default**, for #93's owner to confirm or decline on #93. Nothing here changes #93's body, labels or criteria.

**Update, 23 December 2026.** The owner chose that hosting (row 1256-1 in
[`decisions.md`](../architecture/decisions.md)). The dispositions below still need #93's owner, and the answer authorizes no deployment.

## #93 acceptance criteria

| # | Criterion | Retained offline guarantees (on main) | Added by S05 (this branch) | Delivered by, under the default | Still needs |
|---|---|---|---|---|---|
| 1 | No promotion without required current evidence or approved configuration | `assessRelease` refuses missing, failed, fixture-only, other-candidate and over-age evidence and unapproved configuration (`releases.ts`); the CLI refuses without broker and plan (`ci/assess-release.mts`) | `buildReleaseManifest`/`verifyReleaseManifest`: one digest over every image digest, the configuration digest and secret names, and the ordered migration file digests; any packaging change is refused against the approved digest | #93 (broker, plan, signing); #1220 for exact-commit financial and container evidence | Broker and plan; release owner's #1220 decision; signing |
| 2 | Migration/restore and rollback preserve accepted state, artifact references and audit continuity | PostgreSQL recovery driver and drill (`recovery-driver.ts`, `release-recovery-drill.integration.ts`) | `migrationManifestEntries` gives the ordered migration list with file digests for the manifest and `ReleasePolicy.migrationManifestDigest`. The restore-check job is in PR #1303 | Restore on staging: #1285 (proposed in the 14 Dec comment). Migration and rollback stay with #93 | Staging (#1283, #1284); #1275 chain verifier |
| 3 | Post-deploy smoke identifies the actual service version and fails on demo, memory or stub fallbacks | `release-api-smoke.py` (production rule kept); `assessPromotionReadback` | `assessComponentReadback`: per component (api, quant, verifier, web), the image digest, revision label and readiness against the manifest, in the expected mode; every component keeps its result, an unexpected component fails. `linkStagedRelease`: a release links to a staged manifest only when the revision, migrations and every component's image match | Staging readback: #1284 (proposed); production smoke stays with #93 | Images with revision labels (#1284 build record); #1271 staging mode |
| 4 | Deployment outcome recorded separately from build/test success and financial approval | `publication`, `deployment` and `financialUseApproval` are distinct and `not_run` | Readback results carry `deployment: "not_run"`; they compare, they never deploy | #93 | A deployment |

## The 9 December scope extension (rows 5–11, the Cloudflare Worker release chain)

| Row | Item | State on main | Proposed disposition under the #1256 default (owner decides) |
|---|---|---|---|
| 5 | `Platform / Python` passes `test_cloudflare_release.py` | Delivered (#1009, extended by #1206) | Keep as history; keep the tests while any Worker deploy job exists |
| 6 | `verify` uploads per-component bundles and a manifest; `Deploy` skipped | Partly, via #1206's candidate step | **Obsolete for `gefi-api` and `gefi-compliance`** if their deploy jobs are retired; keep for `gefi-auth`, which the default keeps as verifier |
| 7 | Probe-branch staging dispatch fails `candidate_ref_not_main` | Observed on #1206's pull-request run, not on a dispatch | Same as row 6 |
| 8 | Main SHA to staging with per-component version readback | Never dispatched | **Replaced** by #1284's container staging readback (`assessComponentReadback`) for the canonical API; for `gefi-auth` only if it keeps a release chain |
| 9 | Staging drill records `rolled_back` | Not run | **Replaced** by #1285's restore check and exercise for PostgreSQL; D1 roll-forward only if a Worker keeps D1 state |
| 10 | Same manifest to prod behind `cloudflare-prod` approval | Not run | **Obsolete** for retired Workers; the canonical production path is #93's after #1287's gate |
| 11 | `Platform / Required` name and `needs` unchanged; `main_protection.py check` passes | Guarding | Keep as a standing rule |

The 13 December findings 1–7 on #93 (candidate helper, smoke and drill reader) stay true for whatever Worker chain
remains. Finding 8 is #1220.

## Not claimed

Nothing was built, signed, published, deployed or read back from a running service. The manifest and readback
functions run only against synthetic digests in tests.
