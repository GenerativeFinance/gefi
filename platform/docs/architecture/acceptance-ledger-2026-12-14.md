# Acceptance ledger for #57 and #1250, 14 December 2026

Refs #57, #1250. Generated 14 December 2026 (S01) from live GitHub state and `main` at
`7ea8ec5531817c3022e870ff180d952d09533ff6`. It covers every issue and PR that the bodies of
#57 and #1250 reference (269 numbers). It is a snapshot of open PRs taken at about 17:35 UTC. Between 17:39 and 18:07 UTC parallel
sessions opened PRs #1299 to #1356, so a re-run of the script on the same commit moves 32
issues into "PR in review" (for example #1277, #1281, #1288, #1289 and #1231). Re-generate it
rather than editing it by hand. Day 1 of the plan is 15 December 2026, so on this date no phase of #1250 has started
and no default has applied.

## Method

- Issue state, close reason and labels: `gh api repos/GenerativeFinance/gefi/issues/<n>` for
  each number found in the two bodies.
- Open PRs naming an issue: the title and body of each of the 18 open PRs.
- "`main` commits referencing it": commits reachable from `7ea8ec55` whose message contains
  `#<n>`. A reference is evidence that code was merged *for* the issue, not that its acceptance
  criteria are met.
- Nothing here re-runs an issue's acceptance checks. "Closed" rows are not re-verified.

## Categories

| Category | Meaning | Count |
|---|---|---|
| Owner decisions | #1254 to #1258; answer or dated default required | 5 |
| Umbrella trackers | #57, #1250 | 2 |
| Blocked | `state:blocked`; waits on a decision, predecessor or external action | 52 |
| PR in review | open PR names it; unverified until merged and read back | 16 |
| Merged code, acceptance not verified | open, with commits on `main` that reference it | 54 |
| Not started | open, no PR, no referencing commit | 22 |
| Closed as completed | traceability only | 68 |
| Closed as not planned | | 4 |
| Referenced PRs (open / closed) | | 5 / 42 |

## Held work (from #1250, not issues)

These are filed only when their trigger fires or at the day-90 review (14 March 2027). None is
filed on 14 December 2026.

| Held | Trigger |
|---|---|
| Result contract v2; request logs and traces; redacted log receipt | Day-90 review |
| Security headers and per-principal rate limits | Day-90 review, or a gap the external test finds |
| CI evidence archive | Evidence older than 7 days needed, or #970 sets retention |
| Model-class checks, holdout ledger, deflated Sharpe; evaluation reader page | A strategy or non-deterministic workflow |
| Scheduled statistical tier under #971 | #1268 lands, after #963, #966, #967 |
| Idempotency classes; job API; working-set budgets; per-request tenancy | An unclassified retry; a slow producer; shared tenancy |
| Artifact and snapshot store | A public source confirmed, or "go" for customer files |
| ECB admission handoff and as-of library | ECB confirmed and needed by a workflow |
| ALFRED, EDGAR, scorecard and bitemporal sources | A workflow needs the source |
| Customer file registration behind an off switch | #1287 "go" and #1253 merged |
| Audit feed export; OpenAPI from schemas | A partner or external consumer asks |
| Fund workflow (GF-M40 child) | #775 merges and fund is confirmed |
| Language-model work | #1257 names a provider and thresholds |
| SLOs; isolated-execution ADR; listing contract | Regular staging use; marketplace gate opens |
| Cost per run, Stripe test mode, entitlements, usage report | A signed pilot |
| 92-model identity in `@gefi/schemas`; per-model prompts | The #328 brief built beyond #1280; day-90 review |

Freeze (15 Dec 2026 to 14 Mar 2027): no model id from GF-M93 on; no new feature lanes; no
federation or cryptography work; #63, #64 and #78 keep refusing.

## Closure map for #1250

#1250 closes only after the day-90 review is recorded and every phase-1-to-4 item is either
merged with evidence, or recorded `blocked`/`not_run` with its owner. It does **not** close when
this session's slices land.

| Phase (dates) | Exit evidence required | Depends on | External or owner evidence |
|---|---|---|---|
| 1 · 15-29 Dec 2026 | Day-15 decisions settled; #1288, #1277, first #1281 register merged; sweep posted; two partners counted or `not_run` | #1254, #1255 parts 1 and 3, #1256 day-15 rows, #1258 | Owner answers or dated defaults; two named partners (owner) |
| 2 · 30 Dec 2026-28 Jan 2027 | Bundles for cash, valuation, GF-M runs; manifest v2; reviews refuse self and AI review; wrong issuer 401; missing MFA refused | Phase 1; #1262 PR 1, #1050 | ADR-0002 section 11 MFA claim check (operator) |
| 3 · 29 Jan-27 Feb 2027 | #1279 identical digests; declared origin on every result; offline-verifiable export; #1274 tests required | #1263; #777, #891; #1256 settled | — |
| 4 · 28 Feb-14 Mar 2027 | #1270 record; #1269 baselines; 5 tests and 2 proposals; every P0 row owned or `not_run`; day-90 review | #1279, #1267; #1251 protocol approved; #1255 part 2 | Owner approval of the protocol; counsel review of the pilot template; partner sessions (people) |
| 5 · months 4-6 | #1287 go or no-go | Day-90 review | External security reviewer and penetration test (#1258 rows 7, 9) |
| 6 · months 7-12 | Month-12 criteria | "Go" | A human second engineer; a paying customer |

**Issues that must stay open after S01's PRs merge:** #57 and #1250 (umbrellas); #1254 to
#1258 (until answered or defaulted on their dates); #1291 (PR 2 unmet); #1251 (owner approval,
counsel review, counts); #94 (boards not exported or tested).

## Ledger

### owner decision: open (5)

Owner or counsel must answer on the issue; no default has applied on 14 Dec 2026.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #1254 | Decide the contracting entity, jurisdictions, regulated-activity stance, certification wor | priority:P0,state:ready | — | 0 |
| #1255 | Decide the first paid workflow, persona, public wording, display labels, catalogue freeze, | priority:P0,state:ready | — | 0 |
| #1256 | Decide hosting, region, identity provider and MFA, token verifier, session issuer, tenancy | priority:P0,state:ready | — | 0 |
| #1257 | Decide data classes before and after the gate, first sources and licence routing, language | priority:P1,state:blocked | — | 0 |
| #1258 | Decide the evidence and gate policy: thresholds, retrospective access, review scopes, inde | priority:P0,state:ready | — | 0 |

### umbrella tracker: open (2)

Programme trackers; stay open until every child is settled.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #1250 | Research plan (14 Dec 2026): tracker for the evidence engine, the first paid workflow and the P0 gate | priority:P0 | — | 0 |
| #57 | GenerativeFinance programme — audit remediation, Claude Design and 92 model experiments | priority:P1,state:ready | #1212 #1211 #1210 #898 | 0 |

### open: blocked (52)

Labelled `state:blocked`: waits on an owner decision, a predecessor PR or an external action named in the issue.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #78 | Harden participant-local aggregation inputs and replace canonical SecAgg placeholders | priority:P1,state:blocked | — | 11 |
| #90 | Define defensible contribution reward methods and stop presenting proxy scores as measured | priority:P2,state:blocked | — | 10 |
| #92 | Preserve upstream licenses and distinguish code rights from dataset/model permissions | priority:P2,state:blocked | — | 36 |
| #93 | Create an exact-artifact release pipeline with configuration, restore and rollback gates | priority:P1,state:blocked | — | 24 |
| #95 | [Claude Design 01] Build the workspace shell, role context, navigation and onboarding | priority:P1,state:blocked | — | 9 |
| #96 | [Claude Design 02] Unify design tokens, components, states and coherent fixture data | priority:P1,state:blocked | — | 31 |
| #98 | [Claude Design 04] Design evidence-linked AI review and human approval decisions | priority:P1,state:blocked | — | 25 |
| #99 | [Claude Design 05] Create Scenario Studio for calculated and generated financial outcomes | priority:P1,state:blocked | — | 9 |
| #100 | [Claude Design 06] Connect data-provider registration, metadata, versioning and permitted  | priority:P1,state:blocked | — | 20 |
| #101 | [Claude Design 08] Build the capability matrix and scoped privacy/proof evidence inspector | priority:P1,state:blocked | — | 10 |
| #102 | [Claude Design 07] Design federation setup, participant readiness and training recovery | priority:P1,state:blocked | — | 8 |
| #103 | [Claude Design 09] Unify financial validation, model evaluation and backtesting | priority:P1,state:blocked | — | 13 |
| #106 | [Claude Design 11] Consolidate marketplace discovery, evidence, licenses and publishing | priority:P2,state:blocked | — | 11 |
| #108 | [Claude Design 14] Design source-bound reports, risk views and honest export states | priority:P2,state:blocked | — | 19 |
| #112 | [Claude Design 18] Design administration and complete the cross-module integration review | priority:P2,state:blocked | — | 25 |
| #1220 | The `release` validation tier skips financial conformance and the container build: require | priority:P1,state:blocked | — | 0 |
| #1225 | Study discovery lists registered studies whose results are retained as having no attempts  | priority:P1,state:blocked | — | 0 |
| #1233 | Metering fixture: one logical compute operation produces one bill | priority:P1,state:blocked | — | 0 |
| #1252 | Add a source-terms register and bind each new snapshot to its source and retrieval | priority:P0,state:blocked | — | 0 |
| #1253 | Enforce dataset field classes, retention and deletion on stored records | priority:P0,state:blocked | — | 0 |
| #1259 | [Claude Design 19] Design one evidence-status legend, result-origin label and model status | priority:P1,state:blocked | — | 0 |
| #1260 | [Claude Design 20] Design the run record: where a result came from, from data to review | priority:P1,state:blocked | — | 0 |
| #1261 | [Claude Design 21] Design the venture round pack: VC method pricing with the company's run | priority:P1,state:blocked | — | 0 |
| #1262 | Move the admission-bundle code into `@gefi/schemas` and define the twelve-item evidence bu | priority:P0,state:blocked | — | 0 |
| #1263 | Add manifest v2 with typed protocol, cutoff, split, seed, dependency and environment ident | priority:P0,state:blocked | — | 0 |
| #1264 | Bind one review model to evidence-bundle digests across cash, valuation and experiment res | priority:P0,state:blocked | — | 0 |
| #1265 | Add exact replay for valuation runs and one reproduce command for any evidence bundle | priority:P0,state:blocked | — | 0 |
| #1266 | Record each run's input origin and as-of on the run path, and refuse unbound runs for mode | priority:P0,state:blocked | — | 0 |
| #1267 | Export a digest-bound evidence pack with an investment-committee summary and verify it off | priority:P0,state:blocked | — | 0 |
| #1268 | Adopt a closed research-protocol schema with the preregistration fields and validate new s | priority:P1,state:blocked | — | 0 |
| #1269 | Register benchmark suites for the venture round pack and run each from one harness command | priority:P1,state:blocked | — | 0 |
| #1270 | Rehearse reproducing the venture round pack results from their exported evidence bundles a | priority:P0,state:blocked | — | 0 |
| #1271 | Replace the unconditional production refusal with checked start criteria and a durable sta | priority:P0,state:blocked | — | 0 |
| #1272 | Accept tokens only from configured OIDC issuers and require the configured MFA assurance c | priority:P0,state:blocked | — | 0 |
| #1273 | Add server-side session revocation and rotation to the web workspace | priority:P0,state:blocked | — | 0 |
| #1274 | Enforce tenant isolation in PostgreSQL with forced row-level security and a restricted app | priority:P0,state:blocked | — | 0 |
| #1275 | Route all audit events through one writer in `@gefi/audit-events` and hash-chain them per  | priority:P0,state:blocked | — | 0 |
| #1276 | Add audited project creation and archive, organisation membership, invitations, role chang | priority:P1,state:blocked | — | 0 |
| #1278 | Publish a JSON Schema for model-version declarations with owner, intended use and data fie | priority:P0,state:blocked | — | 0 |
| #1279 | Prove the venture round pack (GF-M31, GF-M32, GF-M38) reproduces on frozen inputs through  | priority:P0,state:blocked | — | 0 |
| #1280 | Show register evidence on the public model detail page and generate model cards for the ve | priority:P1,state:blocked | — | 0 |
| #1283 | Write reviewable infrastructure-as-code for the staging environment chosen in ADR-0002 | priority:P0,state:blocked | — | 0 |
| #1284 | Apply staging and deploy one exact image set from a named commit with readback evidence | priority:P0,state:blocked | — | 0 |
| #1285 | Schedule backups, automate restore checks and run a measured disaster-recovery exercise on | priority:P0,state:blocked | — | 0 |
| #1286 | Generate CycloneDX SBOMs and image scans for platform images and pin base images by digest | priority:P0,state:blocked | — | 0 |
| #1287 | Hold the P0 security gate review and record go or no-go before real customer financial dat | priority:P0,state:blocked | — | 0 |
| #1290 | Add a public claims register and one claim-phrase lint over served pages and design source | priority:P1,state:blocked | — | 0 |
| #1291 | Keep one decision register, correct stale platform docs, and archive the stale claim sourc | priority:P1,state:blocked | — | 0 |
| #1292 | Show the run record and evidence-status labels for authorized valuation and runway runs in | priority:P1,state:blocked | — | 0 |
| #1293 | Add a web staging mode that limits the pilot workspace to the venture round pack, labels e | priority:P1,state:blocked | — | 0 |
| #1294 | Build the venture round pack page on the GF-M32 and GF-M38 project routes | priority:P1,state:blocked | — | 0 |
| #1295 | Add reviewer decisions and evidence-pack export to the workspace for valuation and runway  | priority:P1,state:blocked | — | 0 |

### open: PR in review (16)

An open PR names the issue; nothing merged closes it yet. Evidence is unverified until the PR merges and its checks are read back.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #85 | Implement dataset snapshots, provenance, rights and participant-local data contracts | priority:P1,state:in-progress | #1050 | 7 |
| #120 | [Model 07] Liquidity Stress Engine — implement and validate GF-M07 | priority:P2,state:ready | #771 | 8 |
| #121 | [Model 08] Mortgage Default & Prepay — implement and validate GF-M08 | priority:P2,state:in-progress | #837 | 9 |
| #123 | [Model 10] Fraud Graph — implement and validate GF-M10 | priority:P2,state:ready | #1210 | 9 |
| #125 | [Model 12] Claim Fraud Vision — implement and validate GF-M12 | priority:P2,state:ready | #1212 | 11 |
| #128 | [Model 15] KYB Graph — implement and validate GF-M15 | priority:P2,state:ready | #1210 | 10 |
| #129 | [Model 16] Tax Residency Classifier — implement and validate GF-M16 | priority:P2,state:ready | #1211 #909 | 7 |
| #138 | [Model 25] Spin-Off Model — implement and validate GF-M25 | priority:P2,state:ready | #811 | 14 |
| #144 | [Model 31] Startup Financial Model — implement and validate GF-M31 | priority:P2,state:ready | #775 | 6 |
| #145 | [Model 32] VC Method Valuation — implement and validate GF-M32 | priority:P2,state:ready | #777 #775 | 3 |
| #151 | [Model 39] Fund Cash-Flow Modeler — implement and validate GF-M39 | priority:P2,state:in-progress | #775 | 4 |
| #154 | [Model 42] Project Finance Modeler — implement and validate GF-M42 | priority:P2,state:ready | #898 | 6 |
| #159 | [Model 47] Lease vs. Buy Analyzer — implement and validate GF-M47 | priority:P2,state:ready | #793 | 7 |
| #171 | [Model 59] Convertible Arbitrage Modeler — implement and validate GF-M59 | priority:P2,state:ready | #919 | 2 |
| #176 | [Model 64] Options Volatility Arbitrage Engine — implement and validate GF-M64 | priority:P2,state:ready | #1187 #790 | 11 |
| #178 | [Model 66] HFT Signal Research Engine — implement and validate GF-M66 | priority:P2,state:ready | #925 | 12 |

### open: code merged (Refs), acceptance not verified (54)

At least one commit on `main` references the issue, but the issue is open: merged code exists and its acceptance criteria are not all verified.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #61 | Complete Cloudflare identity integration and separate participant service authentication | priority:P0,state:in-progress | — | 5 |
| #63 | Enforce enrolled participant identity, signed contributions and immutable round quorum | priority:P0,state:ready | — | 10 |
| #64 | Replace illustrative privacy accounting with a declared mechanism and durable exposure led | priority:P0,state:ready | — | 20 |
| #82 | Connect the canonical model workspace to durable model, scenario and run APIs | priority:P1,state:in-progress | — | 19 |
| #83 | Implement scoped reviews, immutable audit history and controlled deployment promotion | priority:P1,state:ready | — | 16 |
| #94 | [Claude Design 00] Adopt the shared product brief and canonical application contract | priority:P1,state:ready | — | 14 |
| #113 | [Model 38] Startup Runway Tracker — implement and validate GF-M38 | priority:P1,state:ready | — | 13 |
| #115 | [Model 02] Portfolio Optimiser — implement and validate GF-M02 | priority:P2,state:ready | — | 8 |
| #117 | [Model 04] Yield-Curve Forecaster — implement and validate GF-M04 | priority:P2,state:ready | — | 9 |
| #118 | [Model 05] Commodities Flow Nowcast — implement and validate GF-M05 | priority:P2,state:ready | — | 5 |
| #119 | [Model 06] Credit Oracle — implement and validate GF-M06 | priority:P2,state:in-progress | — | 13 |
| #122 | [Model 09] Vendor Risk AIOps — implement and validate GF-M09 | priority:P2,state:ready | — | 7 |
| #126 | [Model 13] Trade Finance Doc AI — implement and validate GF-M13 | priority:P2,state:in-progress | — | 2 |
| #127 | [Model 14] Cross-Border Payment Router — implement and validate GF-M14 | priority:P2,state:ready | — | 18 |
| #139 | [Model 26] Carve-Out Model — implement and validate GF-M26 | priority:P2,state:ready | — | 14 |
| #140 | [Model 27] Recapitalization — implement and validate GF-M27 | priority:P2,state:ready | — | 11 |
| #141 | [Model 28] Purchase Price Allocation — implement and validate GF-M28 | priority:P2,state:ready | — | 12 |
| #142 | [Model 29] Growth Equity Model — implement and validate GF-M29 | priority:P2,state:ready | — | 10 |
| #143 | [Model 30] IPO Model — implement and validate GF-M30 | priority:P2,state:ready | — | 8 |
| #155 | [Model 43] Infrastructure Investment Modeler — implement and validate GF-M43 | priority:P2,state:ready | — | 6 |
| #156 | [Model 44] Renewable Project Modeler — implement and validate GF-M44 | priority:P2,state:ready | — | 12 |
| #157 | [Model 45] RE Development Modeler — implement and validate GF-M45 | priority:P2,state:ready | — | 11 |
| #158 | [Model 46] RE Acquisition Underwriter — implement and validate GF-M46 | priority:P2,state:ready | — | 12 |
| #160 | [Model 48] Debt Schedule Engine — implement and validate GF-M48 | priority:P2,state:ready | — | 8 |
| #161 | [Model 49] Working Capital Forecaster — implement and validate GF-M49 | priority:P2,state:ready | — | 10 |
| #162 | [Model 50] Securitization Modeler — implement and validate GF-M50 | priority:P2,state:ready | — | 9 |
| #163 | [Model 51] Trend Following Engine — implement and validate GF-M51 | priority:P2,state:ready | — | 14 |
| #164 | [Model 52] Cross-Sectional Mean Reversion — implement and validate GF-M52 | priority:P2,state:ready | — | 5 |
| #165 | [Model 53] Breakout Signal Engine — implement and validate GF-M53 | priority:P2,state:ready | — | 5 |
| #166 | [Model 54] Reversal Detector — implement and validate GF-M54 | priority:P2,state:ready | — | 2 |
| #167 | [Model 55] Global Macro Signal Engine — implement and validate GF-M55 | priority:P2,state:ready | — | 2 |
| #168 | [Model 56] Carry Trade Optimizer — implement and validate GF-M56 | priority:P2,state:ready | — | 2 |
| #169 | [Model 57] Statistical Arbitrage Engine — implement and validate GF-M57 | priority:P2,state:ready | — | 4 |
| #170 | [Model 58] Pairs Trading Engine — implement and validate GF-M58 | priority:P2,state:ready | — | 7 |
| #172 | [Model 60] Fixed Income Arbitrage Engine — implement and validate GF-M60 | priority:P2,state:ready | — | 3 |
| #173 | [Model 61] Merger Arbitrage Tracker — implement and validate GF-M61 | priority:P2,state:ready | — | 9 |
| #174 | [Model 62] FX Triangular Arbitrage Scanner — implement and validate GF-M62 | priority:P2,state:ready | — | 9 |
| #175 | [Model 63] Calendar Spread Optimizer — implement and validate GF-M63 | priority:P2,state:ready | — | 10 |
| #177 | [Model 65] Market Making Engine — implement and validate GF-M65 | priority:P2,state:ready | — | 9 |
| #179 | [Model 67] Multifactor Ranking Engine — implement and validate GF-M67 | priority:P2,state:ready | — | 6 |
| #180 | [Model 68] Momentum Factor Screener — implement and validate GF-M68 | priority:P2,state:ready | — | 5 |
| #185 | [Model 73] RL Execution Agent — implement and validate GF-M73 | priority:P2,state:in-progress | — | 15 |
| #189 | [Model 77] IC & Credit Memo Generator — implement and validate GF-M77 | priority:P2,state:ready | — | 8 |
| #191 | [Model 79] Scenario Narrative Engine — implement and validate GF-M79 | priority:P2,state:ready | — | 8 |
| #192 | [Model 80] Disclosure Drafter — implement and validate GF-M80 | priority:P2,state:ready | — | 12 |
| #193 | [Model 81] CECL / IFRS 9 ECL Engine — implement and validate GF-M81 | priority:P2,state:ready | — | 10 |
| #194 | [Model 82] IRRBB / ALM Modeler — implement and validate GF-M82 | priority:P2,state:ready | — | 12 |
| #195 | [Model 83] Deposit Behavior Model — implement and validate GF-M83 | priority:P2,state:ready | — | 17 |
| #328 | [Claude Design] Redesign GeFi landing and public pages around financial results and privac | priority:P1,state:ready | — | 29 |
| #963 | Make affected container builds fail Platform / Required | priority:P1,state:ready | — | 4 |
| #966 | Put dependency, Cloudflare and playground checks under Platform / Required by applicabilit | priority:P1,state:ready | — | 16 |
| #967 | Report each CI lane's first failure and separate absent evidence from failed assertions | priority:P1,state:ready | — | 12 |
| #970 | Pin non-native workflow actions, align toolchains, schedule advisory audits, tune retentio | priority:P2,state:ready | — | 11 |
| #971 | Actions and CI audit (9 Dec 2026): tracker for merge gate, cleanup, reporting and release  | priority:P1,state:ready | — | 2 |

### open: not started (22)

No `state:blocked` label, no open PR and no commit on `main` referencing it.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #1216 | Give the remaining PostgreSQL-gated db tests a database in CI, or a recorded reason not to | priority:P1,state:ready | — | 0 |
| #1218 | D1 `model_run_attempts` accepts a passed exact replay with no runner identity: add a forwa | priority:P1,state:ready | — | 0 |
| #1219 | API Worker `/health` reports healthy with the auth or compliance binding absent: add a pri | priority:P1,state:ready | — | 0 |
| #1226 | Seven open PRs fail the financial lane on study registration: what each needs | priority:P2,state:ready | — | 0 |
| #1227 | Coverage view: show experiment-versus-study disagreements in both directions | priority:P2,state:ready | — | 0 |
| #1228 | GF-M replay: require a finite, non-negative wall-clock value before classifying a rerun as | priority:P2,state:ready | — | 0 |
| #1229 | Enforce GF-M experiment report detail after a hosted comparison, and bind each experiment  | priority:P1,state:ready | — | 0 |
| #1231 | Identity and authorization regression tests: sign-in callback states, tenant switch, right | priority:P1,state:ready | — | 0 |
| #1234 | Ratings: publish comparable cohorts only, with sample size, window and uncertainty | priority:P2,state:ready | — | 0 |
| #1236 | Financial test effectiveness: mutation-tested regression suites per model | priority:P0,state:ready | — | 0 |
| #1237 | Backtesting validity: run one set of leakage fixtures against every time-dependent entry p | priority:P0,state:ready | — | 0 |
| #1238 | Data-provider integrity: feed the same bad observations to every entry point that consumes | priority:P0,state:ready | — | 0 |
| #1239 | Cross-language numerical consistency: shared, independently derived vectors for the criter | priority:P0,state:ready | — | 0 |
| #1240 | Model version regression: pin each declared version's full import closure and replay every | priority:P1,state:ready | — | 0 |
| #1247 | GF-M40 fund returns: the exported annualRate number does not meet the solver's own residua | priority:P2,state:ready | — | 0 |
| #1249 | Recompute the published Atlas runway table independently in CI (72 balances, three scenari | priority:P2,state:ready | — | 0 |
| #1251 | Write the design-partner workflow-test protocol, pilot proposal template and results schem | priority:P1,state:ready | — | 0 |
| #1277 | Generate a drift-checked evidence register for all 92 catalogue models | priority:P0,state:ready | — | 0 |
| #1281 | Write the platform threat model and a P0-P2 security gate register with evidence links | priority:P0,state:ready | — | 0 |
| #1282 | Inventory platform secrets and publish the incident-response runbook, security.txt and a t | priority:P0,state:ready | — | 0 |
| #1288 | Replace the unbacked certification statuses on /privacy and derive the capability-truth sn | priority:P0,state:ready | — | 0 |
| #1289 | Define one evidence-status contract in `@gefi/schemas` with a derived model display label | priority:P1,state:ready | — | 0 |

### closed: completed (68)

Closed as completed. Listed for traceability; not re-verified here.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #58 | Require authentication and tenant ownership throughout the canonical platform API | priority:P0 | — | 5 |
| #59 | Wire durable PostgreSQL repositories, migrations and restart-safe privacy state | priority:P0,state:in-progress | — | 1 |
| #60 | Remediate production dependency advisories with applicability and compatibility evidence | priority:P0,state:ready | — | 0 |
| #62 | Publish and validate shared TypeScript, Python and Rust service contracts | priority:P1,state:ready | — | 0 |
| #65 | Define financial units, timing, missing values and TypeScript/Python numerical parity | priority:P1,state:blocked | — | 2 |
| #66 | Make AI financial tools validate, persist and return real artifacts | priority:P1 | — | 4 |
| #67 | Add canonical platform CI with meaningful TypeScript, Python, Rust and negative integratio | priority:P1,state:in-progress | — | 8 |
| #68 | Make Cloudflare contribution artifacts immutable and verify stored payload digests | priority:P1 | — | 3 |
| #69 | Repair canonical Docker contexts and fail closed on missing runtime configuration | priority:P1,state:ready | — | 0 |
| #70 | Reconcile repository generations around one canonical platform and language ownership plan | priority:P1,state:ready | — | 0 |
| #71 | Bind billing prices to server entitlements and persist request idempotency | priority:P1,state:blocked | — | 6 |
| #72 | Introduce immutable execution manifests and a connected model-run artifact lifecycle | priority:P1 | — | 3 |
| #73 | Implement experiment-result schemas, evidence ingestion and truthful publication views | priority:P1,state:blocked | — | 14 |
| #74 | Package a pinned FZKML Python/Rust adapter with an executable capability registry | priority:P1 | — | 1 |
| #75 | Replace proof-shaped success with fail-closed verification of actual FZKML evidence | priority:P0 | — | 1 |
| #76 | Make round acceptance atomic, idempotent and conditional on required verification | priority:P0,state:blocked | — | 6 |
| #77 | Remove unsupported Cloudflare privacy and hardware-attestation success claims | priority:P0 | — | 7 |
| #79 | Run a bounded federation pilot across isolated roles with authenticated confidential trans | priority:P1,state:blocked | — | 24 |
| #80 | Gate FZKML integration on genuine proof, context, replay and bounded-resource tests | priority:P1 | — | 2 |
| #81 | Create a versioned model definition and capability registry for the 92-model catalogue | priority:P1,state:in-progress | — | 17 |
| #84 | Add bounded durable jobs, cancellation, recovery and operational measurements | priority:P1,state:in-progress | — | 13 |
| #86 | Build time-aware financial evaluation and backtesting with baselines and declared costs | priority:P1,state:blocked | — | 12 |
| #87 | Implement the first generative cash-flow scenario experiment against a simple baseline | priority:P1 | — | 30 |
| #88 | Deliver one authenticated persisted cash-flow and runway workflow end to end | priority:P1,state:in-progress | — | 11 |
| #89 | Protect main with verified required checks and recoverable delivery rules | priority:P1,state:blocked | — | 0 |
| #91 | Distinguish evidence retrieval, deterministic replay and approximate inference reruns | priority:P2,state:in-progress | — | 5 |
| #97 | [Claude Design 03] Design the model registry and financial Model Builder | priority:P1,state:blocked | — | 3 |
| #104 | [Claude Design 13] Connect governance cases, model/data audits and scoped decisions | priority:P1 | — | 1 |
| #105 | [Claude Design 10] Design release, deployment, monitoring and incident recovery | priority:P2 | — | 3 |
| #107 | [Claude Design 12] Design coherent portfolios, rebalancing and paper-order workflows | priority:P2,state:blocked | — | 2 |
| #109 | [Claude Design 15] Unify projects, teams, invitations and artifact-linked collaboration | priority:P2 | — | 3 |
| #110 | [Claude Design 16] Clarify bounties, sponsorship and project-funding workflows | priority:P2 | — | 5 |
| #111 | [Claude Design 17] Design task-based learning, technical docs and community discovery | priority:P2,state:blocked | — | 4 |
| #114 | [Model 01] Macro Nowcast — implement and validate GF-M01 | priority:P2,state:in-progress | — | 2 |
| #116 | [Model 03] Sentiment from Filings — implement and validate GF-M03 | priority:P2,state:ready | — | 2 |
| #124 | [Model 11] Transaction Monitoring Explainer — implement and validate GF-M11 | priority:P2,state:in-progress | — | 1 |
| #130 | [Model 17] Regulatory Change Summariser — implement and validate GF-M17 | priority:P2,state:ready | — | 5 |
| #131 | [Model 18] ESG Materiality Scorer — implement and validate GF-M18 | priority:P2,state:ready | — | 5 |
| #132 | [Model 19] Liquidation Valuation — implement and validate GF-M19 | priority:P2,state:ready | — | 3 |
| #133 | [Model 20] Real Options Valuation — implement and validate GF-M20 | priority:P2,state:ready | — | 2 |
| #134 | [Model 21] Merger Model — implement and validate GF-M21 | priority:P2,state:ready | — | 2 |
| #135 | [Model 22] Accretion / Dilution — implement and validate GF-M22 | priority:P2,state:ready | — | 1 |
| #136 | [Model 23] LBO Model — implement and validate GF-M23 | priority:P2,state:ready | — | 2 |
| #137 | [Model 24] MBO Model — implement and validate GF-M24 | priority:P2,state:ready | — | 3 |
| #146 | [Model 33] VC Portfolio Tracker — implement and validate GF-M33 | priority:P2,state:blocked | — | 8 |
| #147 | [Model 34] Cap Table Manager — implement and validate GF-M34 | priority:P2,state:blocked | — | 2 |
| #148 | [Model 35] Waterfall Distribution Engine — implement and validate GF-M35 | priority:P2,state:blocked | — | 2 |
| #149 | [Model 36] SAFE & Note Conversion — implement and validate GF-M36 | priority:P2,state:blocked | — | 2 |
| #150 | [Model 37] Follow-On Advisor — implement and validate GF-M37 | priority:P2,state:blocked | — | 2 |
| #152 | [Model 40] Fund Performance Engine — implement and validate GF-M40 | priority:P2,state:blocked | — | 2 |
| #153 | [Model 41] Capital Budgeting Engine — implement and validate GF-M41 | priority:P2,state:blocked | — | 6 |
| #181 | [Model 69] Value & Low-Volatility Screener — implement and validate GF-M69 | priority:P2,state:blocked | — | 3 |
| #182 | [Model 70] Risk Parity Allocator — implement and validate GF-M70 | priority:P2,state:blocked | — | 2 |
| #183 | [Model 71] Gradient-Boosted Alpha Engine — implement and validate GF-M71 | priority:P2,state:blocked | — | 2 |
| #184 | [Model 72] Transformer Sentiment Alpha — implement and validate GF-M72 | priority:P2,state:blocked | — | 3 |
| #186 | [Model 74] Alternative Data Alpha Scanner — implement and validate GF-M74 | priority:P2,state:blocked | — | 2 |
| #187 | [Model 75] Strategy Construction Engine — implement and validate GF-M75 | priority:P2,state:in-progress | #789 | 5 |
| #188 | [Model 76] GeFi Copilot — implement and validate GF-M76 | priority:P2,state:blocked | — | 3 |
| #190 | [Model 78] Board & LP Report Generator — implement and validate GF-M78 | priority:P2,state:ready | — | 4 |
| #196 | [Model 84] Basel RWA & Capital Calculator — implement and validate GF-M84 | priority:P2,state:ready | #1210 | 14 |
| #197 | [Model 85] Wallet Risk Scorer — implement and validate GF-M85 | priority:P2,state:ready | — | 7 |
| #198 | [Model 86] Stablecoin Depeg Monitor — implement and validate GF-M86 | priority:P2,state:ready | — | 5 |
| #199 | [Model 87] DeFi Protocol Risk Scorer — implement and validate GF-M87 | priority:P2,state:ready | — | 5 |
| #200 | [Model 88] Monte Carlo Simulation Service — implement and validate GF-M88 | priority:P2,state:in-progress | — | 6 |
| #201 | [Model 89] Volatility Surface Service — implement and validate GF-M89 | priority:P2,state:ready | — | 0 |
| #202 | [Model 90] LP Treasury & Cash Management — implement and validate GF-M90 | priority:P2,state:ready | — | 0 |
| #203 | [Model 91] Underwriting Pricing Engine — implement and validate GF-M91 | priority:P2,state:in-progress | — | 5 |
| #204 | [Model 92] Reserving Engine — implement and validate GF-M92 | priority:P2,state:in-progress | — | 1 |

### closed: not_planned (4)

Closed as not planned.

| Issue | Title | Labels | Open PRs naming it | `main` commits referencing it |
|---|---|---|---|---|
| #205 | [Book] Maintain the 92-model catalogue and its specification/experiment traceability | priority:P1 | — | 0 |
| #206 | [Book] Publish accepted experiment evidence into a reviewable results edition | priority:P1 | — | 0 |
| #207 | [Book] Expand worked financial examples, model methods and primary-source references | priority:P2 | — | 0 |
| #208 | [Book] Add accurate architecture diagrams, financial figures and accessible research visua | priority:P2 | — | 0 |

### PR open (5)

Pull requests referenced by the trackers that are still open.

#775, #777, #789, #1050, #1159

### PR closed (42)

Pull requests referenced by the trackers that are closed (merged or not).

#210, #382, #444, #478, #485, #490, #529, #531, #563, #568, #570, #589, #599, #603, #608, #609, #614, #619, #643, #656, #665, #669, #676, #682, #704, #741, #744, #770, #840, #844, #847, #849, #850, #855, #857, #859, #861, #888, #891, #982, #1205, #1207

