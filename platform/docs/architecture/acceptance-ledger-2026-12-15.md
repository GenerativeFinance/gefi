# Acceptance ledger for #57 and #1250, 15 December 2026

Refs #57, #1250. Reconciled 15 December 2026 (S01) against live GitHub state (GET only) and
`main` at `49803a8932c1f57b92a8af2047cb36ede35c4fba` (15 Dec 2026, 13:46 UTC). It supersedes
nothing: the 14 December ledger (`acceptance-ledger-2026-12-14.md`) stays as written, and this
file is the next snapshot. Day 1 of #1250 is today; no default of #1254 to #1258 has applied,
and only the #1255 part 2 partner-results-store default may apply from today (see
`blocked-decision-map-2026-12-15.md`).

## Classes

Every acceptance checkbox gets exactly one class.

| Class | Meaning |
|---|---|
| delivered | Proof on `main`: a merged PR on `main` that names the item (title, body or commit message), a closing PR, or a named file or test on `main`. A PR title alone never counts. For a closed issue, "delivered" means the issue was closed and merged work on `main` names it; this ledger does not re-run each issue's acceptance checks. |
| partial | Some merged work on `main` names the item, but the item is open or its criterion is not fully met. |
| blocked | Waits on an owner decision, an operator or human action, or a predecessor: `state:blocked` on the issue, or a decision or person named in #1250. |
| unverified | No proof on `main` either way: nothing merged names it, it is not due yet, or it was closed without evidence that meets its criteria. Work in an open PR alone is unverified. |

## Summary

- **#57** has 156 checkboxes: 147 work items (36 engineering, 19 design, 92 models), 5 checked
  "publication coverage" items and 4 unchecked "programme delivery" items. The 147 work items:
  **delivered 60, partial 64, blocked 14, unverified 9**.
- **#1250 has no checkboxes.** Its acceptance criteria are the exit criteria of its six phases,
  the owner actions in "Owner decisions" and the five items of the day-90 review. They are
  listed below as 35 rows: 3 delivered, 7 partial, 16 blocked, 9 unverified (six of the
  unverified rows are the day-90 review, not due until 14 March 2027).
- No issue is closed by this ledger, and none should be: #57 and #1250 stay open.

### Findings that change how earlier counts read

1. **Nine #57 work items were closed by GitHub from a negated sentence.** When a PR merges into
   `main`, GitHub closes any issue named after "close", "fix" or "resolve", even inside "does not
   close #N" or "use Closes #N on the final PR". Each of these was closed within two seconds of
   the merge of a PR whose body says it does not (yet) close the issue: #93 (#1314, 15 Dec 09:46 UTC), #107 (#460), #111 (#597), #114 (#719),
   #116 (#722), #124 (#654), #187 (#698), #190 (#573) and #196 (#906). #1216 (referenced by #1250)
   was closed the same way by #1312 ("Resolves #1216 group 1"). They are classed `unverified`
   here, not `delivered`. Reopening is the issue owner's decision; this session changed no issue.
2. **#1277 is closed (Fixes, #1359) but its drift check is not green on `main`.** The register
   (`platform/docs/financial/model-evidence-register.json`) and its check
   (`platform/ci/model-evidence-register.mts`) are on `main`. On `49803a89` the hosted
   `Platform / Financial fixture conformance` job (152577677992) fails earlier, at
   `declaration_accountability_missing:vendor-dependencies-1.0.0.json`, so the register check's
   result is not observed there; open PR #1418 reports the register is also stale and regenerates
   it. `Platform / Required` is red on `main` (job 152590872328). Not fixed here.
3. **The 14 December ledger lists #1250 as `priority:P0`.** The issue events API shows
   `priority:P1` and `state:ready` applied at creation (14 Dec 04:20 UTC) and no label change
   since, so that row was wrong when written. It is left untouched; this file records the
   correct labels.
4. **ADR-0002 merged on `main` as Proposed** (#1351, 15 Dec 10:59 UTC) before the #1256 day-15
   answer, which its own "How this draft becomes a decision" says it should not. Its status line
   still says "Proposed (draft). Not accepted." Open PR #1420 records that it merged as a
   proposal only. No row of #1256 is decided.

## Changed since 14 December

Base moved from `7ea8ec55` (14 Dec) to `49803a89`: 268 commits, 92 PRs merged into `main`
(including S01's #1348, #1349, #1351 and #1361). Re-running `platform/scripts/acceptance-ledger.py`
on `49803a89` covers the same 270 numbers as on 14 December (none added or removed).

- **Issues that changed state:** #93 closed 15 Dec 09:46 UTC (negated keyword, finding 1);
  #1216 closed 15 Dec 09:46 UTC (qualified keyword, finding 1); #1277 closed 15 Dec 11:26 UTC
  by #1359 (finding 2). No issue was reopened.
- **Referenced PRs that merged:** #777 and #789 (15 Dec 09:42 UTC), #1050 (15 Dec 10:41 UTC,
  migration `0032`), #1159 (14 Dec 22:28 UTC). #775 is the one referenced PR still open.
- **Labels:** `state:blocked` on open items went from 52 to 51 (only #93 left the set, by
  closing). No open item gained or lost `state:blocked`.
- **Decision issues:** #1254, #1255, #1256, #1257 and #1258 still have 0 comments. #1251 has
  one (15:27 UTC), a session's progress note on draft PR #1459; it is not an owner approval.
  #1250 gained 2 comments (migration numbers, 13:34 UTC; the #1288 report-only sweep from PR
  #1340, 14:47 UTC).
- **Open PRs:** 18 at the 14 Dec snapshot; 78 now (37 draft). Most "PR in review" moves below
  are new PRs naming an issue, not a change in the issue.

Script categories (its own taxonomy, kept for comparison with the 14 December file):

| Script category | 14 Dec (`7ea8ec55`, 17:35 UTC PR snapshot) | 15 Dec (`49803a89`, 15:11-15:15 UTC) |
|---|---:|---:|
| owner decision: open | 5 | 5 |
| umbrella tracker: open | 2 | 2 |
| open: blocked | 52 | 51 |
| open: PR in review | 16 | 63 |
| open: code merged (Refs), acceptance not verified | 54 | 26 |
| open: not started | 22 | 1 |
| closed: completed | 68 | 71 |
| closed: not_planned | 4 | 4 |
| PR open | 5 | 1 |
| PR closed | 42 | 46 |
| **total** | 270 | 270 |

Moves between script categories (numbers whose category changed):

| From (14 Dec) | To (15 Dec) | Numbers |
|---|---|---:|
| open: code merged (Refs), acceptance not verified | open: PR in review | 40 |
| open: not started | open: code merged (Refs), acceptance not verified | 10 |
| open: not started | open: PR in review | 9 |
| PR open | PR closed | 4 |
| open: PR in review | open: code merged (Refs), acceptance not verified | 2 |
| open: not started | closed: completed | 2 |
| open: blocked | closed: completed | 1 |

## #57: programme checkboxes

### Publication coverage (5, checked in the issue)

The proof these five name is the published issue set on GitHub, not code, so the evidence is
GitHub state checked today.

| # | Criterion | Class | Evidence | Next action |
|---|---|---|---|---|
| 1 | Every engineering finding and acceptance gap has a linked scoped issue | unverified | The findings are in the supplied audit PDFs, which are not in the repository; 36 engineering issues are listed, nothing on `main` maps findings to them | None required; the owner checked it at publication |
| 2 | Master design prompt and all 18 module prompts published in full | delivered | 19 design checkboxes (DESIGN-00 to DESIGN-18) each name an issue that exists; "in full" was not re-read | None |
| 3 | Every model GF-M01 to GF-M92 has its own issue | delivered | 92 model checkboxes, keys GF-M01 to GF-M92, all distinct, each issue exists | None |
| 4 | Each active work item has a priority, milestone, gates, acceptance criteria and validation | partial | All 78 open #57 children carry a `priority:` label and a milestone (checked live); gates, criteria and validation sections were not re-read per issue | None unless an issue owner finds a gap |
| 5 | The 152-issue publication was checked; 1 Dec correction left 148 open and moved four writing tasks out | delivered | #205 to #208 closed `not_planned` on 1 Dec 2026 00:55 UTC; the count is historical | None |

### Programme delivery (4, unchecked in the issue)

| # | Criterion | Class | Evidence | Next action |
|---|---|---|---|---|
| 1 | Resolve and validate engineering issues; attach implementation and evidence | partial | Engineering rows below: delivered 26, partial 6, blocked 3, unverified 1 | Close the partial rows with evidence; owners act on blocked rows |
| 2 | Complete and review the connected UI modules | partial | Design rows below: delivered 5, partial 1, blocked 11, unverified 2. No exported board is recorded for any module | Boards wait on #1255 part 3 and on their evidence issues (#1250 run order) |
| 3 | Implement and execute each scheduled model experiment; keep failed, blocked and inconclusive outcomes | partial | Model rows below: delivered 29, partial 57, blocked 0, unverified 6 | Model lanes return evidence per issue; the 90-day freeze (#1250) keeps the catalogue at GF-M92 |
| 4 | Complete milestone exit criteria before reporting a capability delivered | unverified | All nine milestones are open (M1 25 open / 9 closed issues, M2 7/4, M3 3/6, M4 0/4, M5 3/2, M6 11/2, M7 59/36, M8 16/7, M9 4/0); no milestone exit record exists | Owner reviews M4 (no open issue) against its exit criteria before closing it |

### Engineering remediation and platform delivery (36 checkboxes)

| # | Criterion (checkbox) | Class | Evidence (live GitHub, `main` `49803a89`) | Next action |
|---|---|---|---|---|
| 1 | #58 `ENG-01` P0: Require authentication and tenant ownership throughout the canonical platform… | delivered | closed 2026-12-05 by hand; merged PRs naming it: #500, #513, #1033 (+8 more) | None (acceptance not re-run here) |
| 2 | #59 `ENG-02` P0: Wire durable PostgreSQL repositories, migrations and restart-safe privacy sta… | delivered | closed 2026-12-05 by hand; merged PRs naming it: #379, #1033, #1343 (+2 more) | None (acceptance not re-run here) |
| 3 | #63 `ENG-03` P0: Enforce enrolled participant identity, signed contributions and immutable rou… | partial | open; on `main`: #1091, #1100, #1177 (+9 more); open PR #1422 | Review the open PR; close only with the criteria evidence |
| 4 | #75 `ENG-04` P0: Replace proof-shaped success with fail-closed verification of actual FZKML ev… | delivered | closed 2026-12-06 at the merge of PR #526 ("Closes #75") | None (acceptance not re-run here) |
| 5 | #76 `ENG-05` P0: Make round acceptance atomic, idempotent and conditional on required verifica… | delivered | closed 2026-12-07 by hand; merged PRs naming it: #521, #526, #588 (+6 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 6 | #62 `ENG-06` P1: Publish and validate shared TypeScript, Python and Rust service contracts | delivered | closed 2026-12-01 at the merge of PR #211 ("Closes #62") | None (acceptance not re-run here) |
| 7 | #64 `ENG-07` P0: Replace illustrative privacy accounting with a declared mechanism and durable… | partial | open; on `main`: #1122, #1168, #1177 (+20 more); open PR #1353, #1422 | Review the open PR; close only with the criteria evidence |
| 8 | #78 `ENG-08` P1: Harden participant-local aggregation inputs and replace canonical SecAgg plac… | blocked | `state:blocked`; prerequisites open: #63; on `main`: #1122, #1176, #1177 (+10 more); open PR #1422 | Land #63, then relabel |
| 9 | #65 `ENG-09` P1: Define financial units, timing, missing values and TypeScript/Python numerica… | delivered | closed 2026-12-06 at the merge of PR #507 ("Closes #65"); label `state:blocked` left on | None (acceptance not re-run here) |
| 10 | #66 `ENG-10` P1: Make AI financial tools validate, persist and return real artifacts | delivered | closed 2026-12-05 at the merge of PR #463 ("Closes #66") | None (acceptance not re-run here) |
| 11 | #67 `ENG-11` P1: Add canonical platform CI with meaningful TypeScript, Python, Rust and negati… | delivered | closed 2026-12-06 at the merge of PR #569 ("Closes #67") | None (acceptance not re-run here) |
| 12 | #60 `ENG-12` P0: Remediate production dependency advisories with applicability and compatibili… | delivered | closed 2026-12-02 by hand; merged PRs naming it: #209, #212 | None (acceptance not re-run here) |
| 13 | #61 `ENG-13` P0: Complete Cloudflare identity integration and separate participant service aut… | partial | open; on `main`: #1121, #1311, #1345 (+18 more); open PR #1416, #1426; `state:in-progress` | Review the open PR; close only with the criteria evidence |
| 14 | #77 `ENG-14` P0: Remove unsupported Cloudflare privacy and hardware-attestation success claims | delivered | closed 2026-12-05 at the merge of PR #506 ("Closes #77") | None (acceptance not re-run here) |
| 15 | #68 `ENG-15` P1: Make Cloudflare contribution artifacts immutable and verify stored payload di… | delivered | closed 2026-12-05 by hand; merged PRs naming it: #337, #361, #459 | None (acceptance not re-run here) |
| 16 | #90 `ENG-16` P2: Define defensible contribution reward methods and stop presenting proxy score… | blocked | `state:blocked`; prerequisites open: #63, #64; on `main`: #1128, #1177, #1183 (+12 more); open PR #1422 | Land #63, #64, then relabel |
| 17 | #71 `ENG-17` P1: Bind billing prices to server entitlements and persist request idempotency | delivered | closed 2026-12-05 at the merge of PR #457 ("Closes #71"); label `state:blocked` left on | None (acceptance not re-run here) |
| 18 | #91 `ENG-18` P2: Distinguish evidence retrieval, deterministic replay and approximate inferenc… | delivered | closed 2026-12-06 at the merge of PR #564 ("Closes #91") | None (acceptance not re-run here) |
| 19 | #69 `ENG-19` P1: Repair canonical Docker contexts and fail closed on missing runtime configura… | delivered | closed 2026-12-01 at the merge of PR #214 ("Closes #69") | None (acceptance not re-run here) |
| 20 | #82 `ENG-20` P1: Connect the canonical model workspace to durable model, scenario and run APIs | partial | open; on `main`: #1396, #1399, #1400 (+45 more); open PR #1401, #1402, #1416 (+8 more); `state:in-progress` | Review the open PR; close only with the criteria evidence |
| 21 | #70 `ENG-21` P1: Reconcile repository generations around one canonical platform and language o… | delivered | closed 2026-12-01 at the merge of PR #213 ("Closes #70") | None (acceptance not re-run here) |
| 22 | #72 `ENG-22` P1: Introduce immutable execution manifests and a connected model-run artifact li… | delivered | closed 2026-12-05 by hand; merged PRs naming it: #502, #510, #514 (+5 more) | None (acceptance not re-run here) |
| 23 | #73 `ENG-23` P1: Implement experiment-result schemas, evidence ingestion and truthful publicat… | delivered | closed 2026-12-06 by hand; merged PRs naming it: #1120, #1399, #1400 (+61 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 24 | #74 `ENG-24` P1: Package a pinned FZKML Python/Rust adapter with an executable capability regi… | delivered | closed 2026-12-06 at the merge of PR #526 ("Closes #74") | None (acceptance not re-run here) |
| 25 | #79 `ENG-25` P1: Run a bounded federation pilot across isolated roles with authenticated confi… | delivered | closed 2026-12-07 by hand; merged PRs naming it: #642, #1069, #1100 (+19 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 26 | #80 `ENG-26` P1: Gate FZKML integration on genuine proof, context, replay and bounded-resource… | delivered | closed 2026-12-06 at the merge of PR #588 ("Closes #80") | None (acceptance not re-run here) |
| 27 | #86 `ENG-27` P1: Build time-aware financial evaluation and backtesting with baselines and decl… | delivered | closed 2026-12-06 by hand; merged PRs naming it: #442, #443, #496 (+12 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 28 | #87 `ENG-28` P1: Implement the first generative cash-flow scenario experiment against a simple… | delivered | closed 2026-12-05 by hand; merged PRs naming it: #495, #557, #668 (+7 more) | None (acceptance not re-run here) |
| 29 | #81 `ENG-29` P1: Create a versioned model definition and capability registry for the 92-model… | delivered | closed 2026-12-07 by hand; merged PRs naming it: #953, #955, #1400 (+75 more) | None (acceptance not re-run here) |
| 30 | #83 `ENG-30` P1: Implement scoped reviews, immutable audit history and controlled deployment p… | partial | open; on `main`: #1085, #1109, #1181 (+15 more); open PR #1362 | Review the open PR; close only with the criteria evidence |
| 31 | #84 `ENG-31` P1: Add bounded durable jobs, cancellation, recovery and operational measurements | delivered | closed 2026-12-07 by hand; merged PRs naming it: #524, #525, #538 (+14 more) | None (acceptance not re-run here) |
| 32 | #85 `ENG-32` P1: Implement dataset snapshots, provenance, rights and participant-local data co… | partial | open; on `main`: #1392, #1393, #1396 (+38 more); open PR #1397, #1398, #1415 (+6 more); `state:in-progress` | Review the open PR; close only with the criteria evidence |
| 33 | #93 `ENG-33` P1: Create an exact-artifact release pipeline with configuration, restore and rol… | unverified | closed by GitHub when PR #1314 merged; that PR says "This PR does not close #93." (keyword parsed from a negated sentence) | Issue owner reopens it or posts the evidence that meets its criteria |
| 34 | #88 `ENG-34` P1: Deliver one authenticated persisted cash-flow and runway workflow end to end | delivered | closed 2026-12-07 by hand; merged PRs naming it: #644, #659, #666 (+16 more) | None (acceptance not re-run here) |
| 35 | #89 `ENG-35` P1: Protect main with verified required checks and recoverable delivery rules | delivered | closed 2026-12-07 by hand; merged PRs naming it: #405, #494, #569 (+3 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 36 | #92 `ENG-36` P2: Preserve upstream licenses and distinguish code rights from dataset/model per… | blocked | `state:blocked`; prerequisites open: #85; on `main`: #1207, #1296, #1365 (+23 more) | Land #85, then relabel |

### Design interface programme, DESIGN-00 to DESIGN-18 (19 checkboxes)

| # | Criterion (checkbox) | Class | Evidence (live GitHub, `main` `49803a89`) | Next action |
|---|---|---|---|---|
| 1 | #94 `DESIGN-00` P1: Adopt the shared product brief and canonical application contract | partial | open; on `main`: #1095, #1175, #1361 (+46 more); open PR #1414, #1415, #1416 (+3 more) | Review the open PR; close only with the criteria evidence |
| 2 | #95 `DESIGN-01` P1: Build the workspace shell, role context, navigation and onboarding | blocked | `state:blocked`; prerequisites open: #94; on `main`: #999, #1121, #1143 (+9 more); open PR #1327, #1416 | Land #94, then relabel |
| 3 | #96 `DESIGN-02` P1: Unify design tokens, components, states and coherent fixture data | blocked | `state:blocked`; prerequisites open: #94, #95; on `main`: #1199, #1200, #1300 (+57 more); open PR #1327, #1341 | Land #94, #95, then relabel |
| 4 | #97 `DESIGN-03` P1: Design the model registry and financial Model Builder | delivered | closed 2026-12-05 at the merge of PR #431 ("Closes #97"); label `state:blocked` left on | None (acceptance not re-run here) |
| 5 | #98 `DESIGN-04` P1: Design evidence-linked AI review and human approval decisions | blocked | `state:blocked`; prerequisites open: #94, #96; on `main`: #1182, #1192, #1319 (+23 more); open PR #1327 | Land #94, #96, then relabel |
| 6 | #99 `DESIGN-05` P1: Create Scenario Studio for calculated and generated financial outcomes | blocked | `state:blocked`; prerequisites open: #94, #96; on `main`: #1138, #1330, #1345 (+11 more) | Land #94, #96, then relabel |
| 7 | #100 `DESIGN-06` P1: Connect data-provider registration, metadata, versioning and permitted use | blocked | `state:blocked`; prerequisites open: #94, #95, #96; on `main`: #1127, #1198, #1297 (+19 more); open PR #1415 | Land #94, #95, #96, then relabel |
| 8 | #102 `DESIGN-07` P1: Design federation setup, participant readiness and training recovery | blocked | `state:blocked`; prerequisites open: #94, #96, #100, #101; on `main`: #1166, #1297, #1328 (+11 more) | Land #94, #96, #100, #101, then relabel |
| 9 | #101 `DESIGN-08` P1: Build the capability matrix and scoped privacy/proof evidence inspector | blocked | `state:blocked`; prerequisites open: #94, #96; on `main`: #1081, #1141, #1186 (+21 more); open PR #1341 | Land #94, #96, then relabel |
| 10 | #103 `DESIGN-09` P1: Unify financial validation, model evaluation and backtesting | blocked | `state:blocked`; prerequisites open: #94, #96, #99, #100; on `main`: #1141, #1199, #1345 (+15 more) | Land #94, #96, #99, #100, then relabel |
| 11 | #105 `DESIGN-10` P2: Design release, deployment, monitoring and incident recovery | delivered | closed 2026-12-06 by hand; merged PRs naming it: #491, #572, #600 (+2 more) | None (acceptance not re-run here) |
| 12 | #106 `DESIGN-11` P2: Consolidate marketplace discovery, evidence, licenses and publishing | blocked | `state:blocked`; prerequisites open: #94, #96, #103; on `main`: #872, #945, #1017 (+10 more) | Land #94, #96, #103, then relabel |
| 13 | #107 `DESIGN-12` P2: Design coherent portfolios, rebalancing and paper-order workflows | unverified | closed by GitHub when PR #460 merged; that PR says "#107 stays open until those gates pass; use Closes #107 on the final qualifying candidate" (keyword parsed from a sentence that defers closing) | Issue owner reopens it or posts the evidence that meets its criteria |
| 14 | #104 `DESIGN-13` P1: Connect governance cases, model/data audits and scoped decisions | delivered | closed 2026-12-06 by hand; merged PRs naming it: #334, #581, #600 (+3 more) | None (acceptance not re-run here) |
| 15 | #108 `DESIGN-14` P2: Design source-bound reports, risk views and honest export states | blocked | `state:blocked`; prerequisites open: #94, #96, #103; on `main`: #1055, #1117, #1135 (+31 more) | Land #94, #96, #103, then relabel |
| 16 | #109 `DESIGN-15` P2: Unify projects, teams, invitations and artifact-linked collaboration | delivered | closed 2026-12-06 by hand; merged PRs naming it: #598, #607, #1141 (+2 more) | None (acceptance not re-run here) |
| 17 | #110 `DESIGN-16` P2: Clarify bounties, sponsorship and project-funding workflows | delivered | closed 2026-12-07 by hand; merged PRs naming it: #616, #626, #632 (+2 more) | None (acceptance not re-run here) |
| 18 | #111 `DESIGN-17` P2: Design task-based learning, technical docs and community discovery | unverified | closed by GitHub when PR #597 merged; that PR says "update this final qualifying PR to Closes #111" (keyword parsed from a sentence that defers closing) | Issue owner reopens it or posts the evidence that meets its criteria |
| 19 | #112 `DESIGN-18` P2: Design administration and complete the cross-module integration review | blocked | `state:blocked`; prerequisites open: #94, #95, #96, #98, #99, #100, #102, #101, #103, #106, #108; on `main`: #1194, #1329, #1345 (+16 more); open PR #1340 | Land #94, #95, #96, #98, #99, #100, #102, #101, #103, #106, #108, then relabel |

### Model implementations and experiments, GF-M01 to GF-M92 (92 checkboxes)

| # | Criterion (checkbox) | Class | Evidence (live GitHub, `main` `49803a89`) | Next action |
|---|---|---|---|---|
| 1 | #114 `GF-M01` P2: Macro Nowcast | unverified | closed by GitHub when PR #719 merged; that PR says "This partial PR does not close #114" (keyword parsed from a negated sentence) | Issue owner reopens it or posts the evidence that meets its criteria |
| 2 | #115 `GF-M02` P2: Portfolio Optimiser | partial | open; on `main`: #960, #1148, #1367 (+9 more); open PR #1403 | Review the open PR; close only with the criteria evidence |
| 3 | #116 `GF-M03` P2: Sentiment from Filings | unverified | closed by GitHub when PR #722 merged; that PR says "this partial PR does not close #116" (keyword parsed from a negated sentence) | Issue owner reopens it or posts the evidence that meets its criteria |
| 4 | #117 `GF-M04` P2: Yield-Curve Forecaster | partial | open; on `main`: #1034, #1098, #1144 (+9 more); open PR #1376, #1403 | Review the open PR; close only with the criteria evidence |
| 5 | #118 `GF-M05` P2: Commodities Flow Nowcast | partial | open; on `main`: #910, #973, #1134 (+6 more); open PR #1379, #1403 | Review the open PR; close only with the criteria evidence |
| 6 | #119 `GF-M06` P2: Credit Oracle | partial | open; on `main`: #1106, #1122, #1411 (+15 more); open PR #1427; `state:in-progress` | Review the open PR; close only with the criteria evidence |
| 7 | #120 `GF-M07` P2: Liquidity Stress Engine | partial | open; on `main`: #771, #933, #1093 (+6 more) | Issue owner lists what remains, or closes with evidence |
| 8 | #121 `GF-M08` P2: Mortgage Default & Prepay | partial | open; on `main`: #896, #932, #1147 (+7 more); open PR #837; `state:in-progress` | Review the open PR; close only with the criteria evidence |
| 9 | #122 `GF-M09` P2: Vendor Risk AIOps | partial | open; on `main`: #952, #1073, #1385 (+9 more); open PR #1403, #1418 | Review the open PR; close only with the criteria evidence |
| 10 | #123 `GF-M10` P2: Fraud Graph | partial | open; on `main`: #1120, #1193, #1195 (+8 more); open PR #1210, #1384, #1403 | Review the open PR; close only with the criteria evidence |
| 11 | #124 `GF-M11` P2: Transaction Monitoring Explainer | unverified | closed by GitHub when PR #654 merged; that PR says "This partial interface work does not close #124" (keyword parsed from a negated sentence) | Issue owner reopens it or posts the evidence that meets its criteria |
| 12 | #125 `GF-M12` P2: Claim Fraud Vision | partial | open; on `main`: #1075, #1197, #1212 (+7 more); open PR #1384, #1403 | Review the open PR; close only with the criteria evidence |
| 13 | #126 `GF-M13` P2: Trade Finance Doc AI | partial | open; on `main`: #917, #950, #1092 (+9 more); `state:in-progress` | Issue owner lists what remains, or closes with evidence |
| 14 | #127 `GF-M14` P2: Cross-Border Payment Router | partial | open; on `main`: #994, #1076, #1133 (+8 more) | Issue owner lists what remains, or closes with evidence |
| 15 | #128 `GF-M15` P2: KYB Graph | partial | open; on `main`: #858, #1077, #1191 (+4 more); open PR #1210 | Review the open PR; close only with the criteria evidence |
| 16 | #129 `GF-M16` P2: Tax Residency Classifier | partial | open; on `main`: #909, #1078, #1196 (+4 more); open PR #1211 | Review the open PR; close only with the criteria evidence |
| 17 | #130 `GF-M17` P2: Regulatory Change Summariser | delivered | closed 2026-12-06 by hand; merged PRs naming it: #381 | None (acceptance not re-run here) |
| 18 | #131 `GF-M18` P2: ESG Materiality Scorer | delivered | closed 2026-12-06 by hand; merged PRs naming it: #381 | None (acceptance not re-run here) |
| 19 | #132 `GF-M19` P2: Liquidation Valuation | delivered | closed 2026-12-06 by hand; merged PRs naming it: #510, #543, #670 (+4 more) | None (acceptance not re-run here) |
| 20 | #133 `GF-M20` P2: Real Options Valuation | delivered | closed 2026-12-06 by hand; merged PRs naming it: #543, #670, #746 (+4 more) | None (acceptance not re-run here) |
| 21 | #134 `GF-M21` P2: Merger Model | delivered | closed 2026-12-06 by hand; merged PRs naming it: #404, #408, #481 (+3 more) | None (acceptance not re-run here) |
| 22 | #135 `GF-M22` P2: Accretion / Dilution | delivered | closed 2026-12-06 by hand; merged PRs naming it: #408, #481, #674 (+5 more) | None (acceptance not re-run here) |
| 23 | #136 `GF-M23` P2: LBO Model | delivered | closed 2026-12-06 by hand; merged PRs naming it: #408, #461, #481 (+1 more) | None (acceptance not re-run here) |
| 24 | #137 `GF-M24` P2: MBO Model | delivered | closed 2026-12-06 by hand; merged PRs naming it: #515, #553, #1373 (+4 more) | None (acceptance not re-run here) |
| 25 | #138 `GF-M25` P2: Spin-Off Model | partial | open; on `main`: #954, #1065, #1413 (+6 more); open PR #811 | Review the open PR; close only with the criteria evidence |
| 26 | #139 `GF-M26` P2: Carve-Out Model | partial | open; on `main`: #1051, #1172, #1413 (+5 more) | Issue owner lists what remains, or closes with evidence |
| 27 | #140 `GF-M27` P2: Recapitalization | partial | open; on `main`: #1049, #1173, #1404 (+7 more) | Issue owner lists what remains, or closes with evidence |
| 28 | #141 `GF-M28` P2: Purchase Price Allocation | partial | open; on `main`: #1072, #1141, #1408 (+6 more) | Issue owner lists what remains, or closes with evidence |
| 29 | #142 `GF-M29` P2: Growth Equity Model | partial | open; on `main`: #1052, #1103, #1313 (+5 more) | Issue owner lists what remains, or closes with evidence |
| 30 | #143 `GF-M30` P2: IPO Model | partial | open; on `main`: #1061, #1146, #1313 (+5 more) | Issue owner lists what remains, or closes with evidence |
| 31 | #144 `GF-M31` P2: Startup Financial Model | partial | open; on `main`: #1107, #1122, #1374 (+5 more); open PR #775 | Review the open PR; close only with the criteria evidence |
| 32 | #145 `GF-M32` P2: VC Method Valuation | partial | open; on `main`: #777, #885, #1317 (+1 more); open PR #775 | Review the open PR; close only with the criteria evidence |
| 33 | #146 `GF-M33` P2: VC Portfolio Tracker | delivered | closed 2026-12-04 by hand; merged PRs naming it: #395, #403, #484; label `state:blocked` left on | None (acceptance not re-run here) |
| 34 | #147 `GF-M34` P2: Cap Table Manager | delivered | closed 2026-12-04 by hand; merged PRs naming it: #395, #403, #681; label `state:blocked` left on | None (acceptance not re-run here) |
| 35 | #148 `GF-M35` P2: Waterfall Distribution Engine | delivered | closed 2026-12-04 by hand; merged PRs naming it: #1122, #1310, #1375 (+2 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 36 | #149 `GF-M36` P2: SAFE & Note Conversion | delivered | closed 2026-12-04 by hand; merged PRs naming it: #395, #403; label `state:blocked` left on | None (acceptance not re-run here) |
| 37 | #150 `GF-M37` P2: Follow-On Advisor | delivered | closed 2026-12-04 by hand; merged PRs naming it: #403, #484, #547 (+1 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 38 | #113 `GF-M38` P1: Startup Runway Tracker | partial | open; on `main`: #1097, #1317, #1369 (+20 more); open PR #1299 | Review the open PR; close only with the criteria evidence |
| 39 | #151 `GF-M39` P2: Fund Cash-Flow Modeler | partial | open; on `main`: #703, #780, #878 (+5 more); open PR #775; `state:in-progress` | Review the open PR; close only with the criteria evidence |
| 40 | #152 `GF-M40` P2: Fund Performance Engine | delivered | closed 2026-12-04 by hand; merged PRs naming it: #395, #403, #1307; label `state:blocked` left on | None (acceptance not re-run here) |
| 41 | #153 `GF-M41` P2: Capital Budgeting Engine | delivered | closed 2026-12-04 by hand; merged PRs naming it: #403, #1308, #1375 (+1 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 42 | #154 `GF-M42` P2: Project Finance Modeler | partial | open; on `main`: #819, #1057, #1145 (+4 more); open PR #898, #1410 | Review the open PR; close only with the criteria evidence |
| 43 | #155 `GF-M43` P2: Infrastructure Investment Modeler | partial | open; on `main`: #900, #1059, #1151 (+6 more); open PR #1410 | Review the open PR; close only with the criteria evidence |
| 44 | #156 `GF-M44` P2: Renewable Project Modeler | partial | open; on `main`: #953, #1060, #1152 (+9 more); open PR #1410, #1427 | Review the open PR; close only with the criteria evidence |
| 45 | #157 `GF-M45` P2: RE Development Modeler | partial | open; on `main`: #1043, #1129, #1412 (+11 more) | Issue owner lists what remains, or closes with evidence |
| 46 | #158 `GF-M46` P2: RE Acquisition Underwriter | partial | open; on `main`: #1108, #1170, #1412 (+7 more) | Issue owner lists what remains, or closes with evidence |
| 47 | #159 `GF-M47` P2: Lease vs. Buy Analyzer | partial | open; on `main`: #992, #1036, #1094 (+3 more) | Issue owner lists what remains, or closes with evidence |
| 48 | #160 `GF-M48` P2: Debt Schedule Engine | partial | open; on `main`: #1045, #1115, #1405 (+6 more) | Issue owner lists what remains, or closes with evidence |
| 49 | #161 `GF-M49` P2: Working Capital Forecaster | partial | open; on `main`: #1355, #1373, #1405 (+10 more) | Issue owner lists what remains, or closes with evidence |
| 50 | #162 `GF-M50` P2: Securitization Modeler | partial | open; on `main`: #955, #1373, #1407 (+7 more) | Issue owner lists what remains, or closes with evidence |
| 51 | #163 `GF-M51` P2: Trend Following Engine | partial | open; on `main`: #988, #1013, #1190 (+6 more); open PR #1389, #1403 | Review the open PR; close only with the criteria evidence |
| 52 | #164 `GF-M52` P2: Cross-Sectional Mean Reversion | partial | open; on `main`: #912, #1015, #1160 (+3 more); open PR #1388, #1403 | Review the open PR; close only with the criteria evidence |
| 53 | #165 `GF-M53` P2: Breakout Signal Engine | partial | open; on `main`: #889, #913, #1016 (+3 more); open PR #1389, #1403 | Review the open PR; close only with the criteria evidence |
| 54 | #166 `GF-M54` P2: Reversal Detector | partial | open; on `main`: #914, #969, #1018 (+4 more); open PR #1389, #1403 | Review the open PR; close only with the criteria evidence |
| 55 | #167 `GF-M55` P2: Global Macro Signal Engine | partial | open; on `main`: #1190, #1383, #1391 (+6 more); open PR #1403 | Review the open PR; close only with the criteria evidence |
| 56 | #168 `GF-M56` P2: Carry Trade Optimizer | partial | open; on `main`: #969, #1020, #1391 (+4 more); open PR #1403 | Review the open PR; close only with the criteria evidence |
| 57 | #169 `GF-M57` P2: Statistical Arbitrage Engine | partial | open; on `main`: #834, #1044, #1190 (+3 more); open PR #1394, #1403 | Review the open PR; close only with the criteria evidence |
| 58 | #170 `GF-M58` P2: Pairs Trading Engine | partial | open; on `main`: #990, #1021, #1190 (+6 more); open PR #1388, #1403 | Review the open PR; close only with the criteria evidence |
| 59 | #171 `GF-M59` P2: Convertible Arbitrage Modeler | partial | open; on `main`: #1023, #1185, #1392 (+5 more); open PR #1403 | Review the open PR; close only with the criteria evidence |
| 60 | #172 `GF-M60` P2: Fixed Income Arbitrage Engine | partial | open; on `main`: #920, #961, #1046 (+4 more); open PR #1394, #1403 | Review the open PR; close only with the criteria evidence |
| 61 | #173 `GF-M61` P2: Merger Arbitrage Tracker | partial | open; on `main`: #962, #1025, #1393 (+5 more); open PR #1403 | Review the open PR; close only with the criteria evidence |
| 62 | #174 `GF-M62` P2: FX Triangular Arbitrage Scanner | partial | open; on `main`: #922, #1002, #1010 (+4 more); open PR #1395, #1403 | Review the open PR; close only with the criteria evidence |
| 63 | #175 `GF-M63` P2: Calendar Spread Optimizer | partial | open; on `main`: #1010, #1383, #1396 (+7 more); open PR #1403 | Review the open PR; close only with the criteria evidence |
| 64 | #176 `GF-M64` P2: Options Volatility Arbitrage Engine | partial | open; on `main`: #1149, #1187, #1396 (+7 more); open PR #790, #1403 | Review the open PR; close only with the criteria evidence |
| 65 | #177 `GF-M65` P2: Market Making Engine | partial | open; on `main`: #817, #924, #1010 (+3 more); open PR #1398, #1403 | Review the open PR; close only with the criteria evidence |
| 66 | #178 `GF-M66` P2: HFT Signal Research Engine | partial | open; on `main`: #930, #1028, #1190 (+4 more); open PR #925, #1398, #1403 | Review the open PR; close only with the criteria evidence |
| 67 | #179 `GF-M67` P2: Multifactor Ranking Engine | partial | open; on `main`: #978, #1029, #1190 (+5 more); open PR #1397, #1403 | Review the open PR; close only with the criteria evidence |
| 68 | #180 `GF-M68` P2: Momentum Factor Screener | partial | open; on `main`: #1031, #1190, #1383 (+5 more); open PR #1397, #1403 | Review the open PR; close only with the criteria evidence |
| 69 | #181 `GF-M69` P2: Value & Low-Volatility Screener | delivered | closed 2026-12-04 by hand; merged PRs naming it: #385, #395, #786 (+1 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 70 | #182 `GF-M70` P2: Risk Parity Allocator | delivered | closed 2026-12-04 by hand; merged PRs naming it: #385, #395, #1309 (+2 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 71 | #183 `GF-M71` P2: Gradient-Boosted Alpha Engine | delivered | closed 2026-12-04 by hand; merged PRs naming it: #374, #385, #395; label `state:blocked` left on | None (acceptance not re-run here) |
| 72 | #184 `GF-M72` P2: Transformer Sentiment Alpha | delivered | closed 2026-12-04 by hand; merged PRs naming it: #385, #395, #788 (+2 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 73 | #185 `GF-M73` P2: RL Execution Agent | partial | open; on `main`: #1032, #1190, #1399 (+9 more); open PR #1403; `state:in-progress` | Review the open PR; close only with the criteria evidence |
| 74 | #186 `GF-M74` P2: Alternative Data Alpha Scanner | delivered | closed 2026-12-04 by hand; merged PRs naming it: #385, #395, #676 (+1 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 75 | #187 `GF-M75` P2: Strategy Construction Engine | unverified | closed by GitHub when PR #698 merged; that PR says "this PR does not close #187" (keyword parsed from a negated sentence) | Issue owner reopens it or posts the evidence that meets its criteria |
| 76 | #188 `GF-M76` P2: GeFi Copilot | delivered | closed 2026-12-04 by hand; merged PRs naming it: #385, #395, #486 (+1 more); label `state:blocked` left on | None (acceptance not re-run here) |
| 77 | #189 `GF-M77` P2: IC & Credit Memo Generator | partial | open; on `main`: #942, #1071, #1400 (+5 more); open PR #1403 | Review the open PR; close only with the criteria evidence |
| 78 | #190 `GF-M78` P2: Board & LP Report Generator | unverified | closed by GitHub when PR #573 merged; that PR says "This PR does not close #190." (keyword parsed from a negated sentence) | Issue owner reopens it or posts the evidence that meets its criteria |
| 79 | #191 `GF-M79` P2: Scenario Narrative Engine | partial | open; on `main`: #804, #946, #1066 (+6 more); open PR #1402, #1403 | Review the open PR; close only with the criteria evidence |
| 80 | #192 `GF-M80` P2: Disclosure Drafter | partial | open; on `main`: #905, #948, #1067 (+6 more); open PR #1401, #1403 | Review the open PR; close only with the criteria evidence |
| 81 | #193 `GF-M81` P2: CECL / IFRS 9 ECL Engine | partial | open; on `main`: #1132, #1179, #1409 (+5 more) | Issue owner lists what remains, or closes with evidence |
| 82 | #194 `GF-M82` P2: IRRBB / ALM Modeler | partial | open; on `main`: #998, #1130, #1306 (+8 more); open PR #1427 | Review the open PR; close only with the criteria evidence |
| 83 | #195 `GF-M83` P2: Deposit Behavior Model | partial | open; on `main`: #1123, #1130, #1178 (+5 more) | Issue owner lists what remains, or closes with evidence |
| 84 | #196 `GF-M84` P2: Basel RWA & Capital Calculator | unverified | closed by GitHub when PR #906 merged; that PR says "This does not close #196" (keyword parsed from a negated sentence) | Issue owner reopens it or posts the evidence that meets its criteria |
| 85 | #197 `GF-M85` P2: Wallet Risk Scorer | delivered | closed 2026-12-06 by hand; merged PRs naming it: #375, #407, #414 (+1 more) | None (acceptance not re-run here) |
| 86 | #198 `GF-M86` P2: Stablecoin Depeg Monitor | delivered | closed 2026-12-06 by hand; merged PRs naming it: #375, #407, #414 | None (acceptance not re-run here) |
| 87 | #199 `GF-M87` P2: DeFi Protocol Risk Scorer | delivered | closed 2026-12-06 by hand; merged PRs naming it: #375, #407, #414 | None (acceptance not re-run here) |
| 88 | #200 `GF-M88` P2: Monte Carlo Simulation Service | delivered | closed 2026-12-06 by hand; merged PRs naming it: #533, #560, #565 (+4 more) | None (acceptance not re-run here) |
| 89 | #201 `GF-M89` P2: Volatility Surface Service | delivered | closed 2026-12-06 by hand; merged PRs naming it: #407, #414, #687 (+4 more) | None (acceptance not re-run here) |
| 90 | #202 `GF-M90` P2: LP Treasury & Cash Management | delivered | closed 2026-12-06 by hand; merged PRs naming it: #518, #549, #1373 (+5 more) | None (acceptance not re-run here) |
| 91 | #203 `GF-M91` P2: Underwriting Pricing Engine | delivered | closed 2026-12-06 by hand; merged PRs naming it: #541, #558, #784 (+4 more) | None (acceptance not re-run here) |
| 92 | #204 `GF-M92` P2: Reserving Engine | delivered | closed 2026-12-06 by hand; merged PRs naming it: #530, #540, #562 (+3 more) | None (acceptance not re-run here) |

## #1250: phase exit criteria, owner actions and the day-90 review

#1250 has no checkboxes; these rows are its stated acceptance conditions. "Due" is the phase
end date in #1250. Nothing below is due before 29 December 2026 except the #1255 part 2 store
default, which is a default, not an answer.

| ID | Criterion (from #1250) | Due | Class | Evidence | Next action |
|---|---|---|---|---|---|
| P1-1 | Day-15 decisions settled: #1254, #1255 parts 1 and 3, #1256 rows 1 to 4 (with the MFA claim check), #1258 | 24 Dec (#1255 part 1), 29 Dec | blocked | 0 comments on each issue (live); every row in `decisions.md` is `open`; decision cards in PR #1350 (open, unmerged) | Owner answers on each issue; on each date with no answer, record "default applied, not decided" on #1250 (see the decision map) |
| P1-2 | #1288 merged | 29 Dec | unverified | #1288 open; PR #1340 (head `72a682bf`) open, not merged; nothing on `main` replaces the `/privacy` certification rows | Review and merge #1340 (S11 owns it) |
| P1-3 | #1277 merged | 29 Dec | partial | #1359 merged (Fixes #1277); register JSON and `ci/model-evidence-register.mts` on `main`; drift-check result not observed on `49803a89` (finding 2) | Merge #1418, then read the financial lane on `main` |
| P1-4 | First #1281 register merged | 29 Dec | delivered | #1302 merged 15 Dec 10:57 UTC (commit `efc5af70`): `platform/security/release-gates.json`, `platform/docs/security/platform-threat-model.md`, `platform/ci/tests/test_release_gates.py` (13 tests pass locally). #1281 stays open for its later parts | None for this criterion |
| P1-5 | #1288 claim sweep posted on #1250 | 29 Dec | partial | Comment 7738881707 on #1250 (15 Dec 14:47 UTC), report-only, run from PR #1340's head; `public-claims-sweep.mjs` is not on `main` | Re-post from `main` once #1340 merges |
| P1-6 | Two partners counted, or `not_run` with the reason | 29 Dec | blocked | Owner action "two partners by day 15"; no count posted; count template `platform/docs/commercial/tracker-count-template.md` on `main` (#1361) | Owner names two partners privately; day-15 count comment on #1250 on 29 Dec |
| P1-7 | #1289 evidence-status contract (phase 1 item) | 29 Dec | unverified | #1289 open; PR #1341 (head `a799f430`) open, not merged | Review and merge #1341 (S11) |
| P1-8 | #1262 PR 1: admission-bundle code in `@gefi/schemas` | 29 Dec | delivered | #1321 merged 15 Dec 09:49 UTC: `packages/schemas/src/domain/admission-bundle.ts`, `apps/api/src/runtime-ci-imports.test.ts` | None; PR 2 is P2-1 |
| P1-9 | #1251 protocol, template, schema and test (phase 1 item) | 29 Dec | partial | #1348 merged 15 Dec 10:56 UTC: `platform/docs/commercial/workflow-test-protocol.md`, `pilot-template.md`, `partner-results.schema.json`, `platform/ci/tests/test_partner_results_schema.py` (13 tests pass locally). Open: owner approval of a named protocol revision (none on #1251; its one comment is a session note on draft PR #1459, which revises all three documents), counsel review `not_run`, counts | Owner approves on #1251 naming the commit; counsel review of the template (#1254 Q6) |
| P2-1 | Evidence bundles for cash, valuation and GF-M runs (#1262 PR 2) | 28 Jan 2027 | blocked | #1262 `state:blocked`; PR 2 waits on #1258; `evidence-export.ts` only refers to the twelve items | Owner answers #1258 (29 Dec); then #1262 PR 2 |
| P2-2 | Manifest v2 | 28 Jan 2027 | partial | #1352 merged 15 Dec 10:59 UTC (`packages/schemas/src/domain/manifests-v2.test.ts`); #1263 open, `state:blocked` | #1263 owner states what remains, then relabels |
| P2-3 | Review bound to the bundle digest refuses self and AI review (#1264) | 28 Jan 2027 | partial | #1319 merged (provisional bundle-review states and the evidence-pack digest check, `apps/web/src/lib/m8/bundle-review.ts`); #1264 open, `state:blocked` on #1262 PR 2 and #1258 | After #1258 row 4 ("independent"), #1264 |
| P2-4 | Wrong issuer returns 401; missing MFA refused (#1272) | 28 Jan 2027 | blocked | #1272 `state:blocked` on #1256 rows 2 and 3; draft PR #1332; the ADR-0002 section 11 claim check has not run | Operator runs the section 11 check; owner answers #1256 day-15 rows |
| P2-5 | Phase 2 entry: #1050 merged | 29 Dec | delivered | #1050 merged 15 Dec 10:41 UTC (`fb30c9be`), migration `0032` (#1250 comment, 13:34 UTC) | None |
| P3-1 | #1279 green with identical digests | 27 Feb 2027 | blocked | #1279 `state:blocked` (#1255 part 1, #1262, #1265); #777 and #891 merged | Owner answers #1255 part 1 (24 Dec) |
| P3-2 | No result without a declared origin (#1266) | 27 Feb 2027 | blocked | #1266 `state:blocked` on #1263, #1265, #1278, #1252 | Land the predecessors |
| P3-3 | #1267 export verifies offline | 27 Feb 2027 | partial | #1358 merged: `packages/schemas/src/domain/evidence-export.ts`, `scripts/verify-evidence-export.mts` ("PR 1, part"); #1267 open, `state:blocked` | #1267 remaining PR after #1264 and #1265 |
| P3-4 | #1274 tests required | 27 Feb 2027 | blocked | #1274 `state:blocked` on #1256 (tenancy, day 45); draft PRs #1360 and #1406 | Owner answers #1256 row 6 by 28 Jan 2027 |
| P4-1 | #1270 reproduction record | 14 Mar 2027 | blocked | #1270 `state:blocked` on #1267, #1279. An AI-session rehearsal does not meet the human second-engineer criterion | Land predecessors; keep the human criterion open |
| P4-2 | #1269 baselines | 14 Mar 2027 | blocked | #1269 `state:blocked` on #1279, #1268 (#1268 on #1258) | Owner answers #1258 |
| P4-3 | Five partner tests and two proposals | 14 Mar 2027 | blocked | Needs the owner's protocol approval (#1251), counsel review of the template (#1254 Q6), #1255 part 2 and partners (people) | Owner and counsel actions in the decision map |
| P4-4 | Every P0 row owned or `not_run` | 14 Mar 2027 | partial | `platform/security/release-gates.json` on `main`: 11 P0 rows, each `not_run` with an owner field; 9 of the 11 name a temporary session lane, not an accountable person; 2 name the owner (with counsel, or an assessor to be engaged) | Owner assigns an accountable person per P0 row before the day-90 review |
| P4-5 | Day-90 review recorded on #1250 | 14 Mar 2027 | unverified | Not due | Record on 14 Mar 2027 |
| P5-1 | #1287 records "go" or "no-go" | mid-Jun 2027 | blocked | #1287 `state:blocked`; PR #1338 (no-go packet draft) open; needs #1258 rows 7 and 9 and an external tester | Owner engages a tester by month 4 |
| P5-2 | One partner on staging with synthetic data | mid-Jun 2027 | blocked | #1284 `state:blocked` on #1283, #1271, #1272, #1293; staging credentials are an owner action | Owner provides staging credentials by day 60 |
| P5-3 | Customer data only after "go" | standing | unverified | A standing rule, not a deliverable; the production start-up refusal is on `main` and no customer data is recorded | Keep; re-check at each phase |
| P6-1 | Month-12 criteria, including a human second engineer and one paid use renewing | mid-Dec 2027 | blocked | Needs people: a second engineer and a paying customer. No AI session counts | Filed at the day-90 and month-6 reviews |
| OA-1 | Owner names an incident contact | 13 Jan 2027 (day 30) | blocked | Owner action; none recorded | Owner records the role privately; #1282 references it |
| OA-2 | Owner provides staging credentials | 12 Feb 2027 (day 60) | blocked | Owner or operator action; none recorded (else #1284 moves to month 4) | Owner or operator, through the secret store, never in the repository |
| OA-3 | Owner engages an external tester | month 4 | blocked | Owner action; none recorded | Owner, after #1258 row 9 |
| R-1 | Day-90 review: held items filed, merged or dropped | 14 Mar 2027 | unverified | Not due | — |
| R-2 | Day-90 review: partner measures (five tests, two proposals) | 14 Mar 2027 | unverified | Not due | — |
| R-3 | Day-90 review: #1270 and #1269 records; human criterion stays open | 14 Mar 2027 | unverified | Not due | — |
| R-4 | Day-90 review: go/no-go path per P0 row | 14 Mar 2027 | unverified | Not due | — |
| R-5 | Day-90 review: next workflow and the freeze | 14 Mar 2027 | unverified | Not due | — |

## Method and reproduction

- Script re-run, read first, GET only (`gh api` and `git log`; it writes a TSV to stdout and no
  file): `python3 platform/scripts/acceptance-ledger.py origin/main > ledger.tsv` at
  `49803a89`, 15 Dec 2026 15:11 to 15:15 UTC. Exit 0, 270 rows. The TSV is not committed (the
  script writes no file by design).
- Per checkbox: `gh api repos/GenerativeFinance/gefi/issues/<n>` and `.../issues/<n>/timeline`
  for state, close time and cross-referencing PRs; `gh api .../pulls?state=closed` for every
  merged PR, kept only when its merge commit is reachable from `49803a89`.
- A merged PR "names" an item through `#<n>` in its title, body or the commit messages it
  merged, an `#a-#b` range or a GF-M key in its title. PRs whose title marks a handoff, ledger,
  closeout or crosswalk, and PRs naming more than 20 issues, count only for items named in
  their title.
- A closed issue whose close time is within six seconds of a PR merge was checked against that
  PR's text (finding 1). Other closes were manual, after merged work that names the issue.
- Not re-run here: each issue's own acceptance checks. "delivered" never rests on a PR title.
- Regenerate rather than edit: the next snapshot is due at the day-20 check (3 Jan 2027).
