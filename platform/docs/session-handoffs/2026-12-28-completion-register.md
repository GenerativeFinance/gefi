# Completion register, 28 December 2026

Read from GitHub on 28 December at 22:09 UTC, with `main` at `52b8ce7ae`: **304 open issues and 62 open pull requests.** The tables are a snapshot. GitHub is the authority.

- **Issues:** 110 ready, 99 in progress, 95 blocked. 84 have at least one open pull request.
- **Reviews:** no open pull request has an approving review on GitHub. Sessions have reviewed each other's work, which does not count as an independent human review.
- **Checks:** "green", "red" and "waiting" are the state of `Platform / Required` on the pull request's current head, and "none" means that it has not started there.

## Integration order

Steps 1, 2, 3, 5 and 8 of the register of 27 December have landed: #2193, #2199, #2232, #2236 and #2154.

| Step | Pull request | Holds | Before merging |
|---|---|---|---|
| 1 | #2348, #2349, #2339, #2343, #2345, #2344 | Pilot term, support cases, browser check names, write paths, round pack tests, spending record | The last hosted check of each. All six were tested together on `52b8ce7ae` |
| 2 | #2252 | Institutional pages, with migrations 0080 to 0086 | It has to be pointed at `main` through its stack, and take in 0079 |
| 3 | #2237 | 20 pull requests: people and access, approved runs, backtests, agent interface | Step 2, because its migrations are 0087 and 0088. A person reviews the access changes |
| 4 | #2212 | The page for access changes, temporary access and access reviews | A person reviews it, together with step 3 |
| 5 | #2169 | The section 1 to 9 designs | Conflicts with `main`. A person reviews its sign-in return paths |
| 6 | #2130, draft | Accepted suggestions as permanent revisions | Its migration 0058 becomes 0089 |

**Migrations:** `main` ends at 0079. 0080 to 0086 are #2252, 0087 and 0088 are #2237, and 0089 is kept for #2130. A database skips a migration that is older than the newest one it has, without an error, so a later number must not land first. #1972 and #2051 still hold 0075 and 0076; #2237 replaces both.

## Red pull requests

| Pull request | Cause |
|---|---|
| #2142, draft | Its Python job was cancelled on an old base; needs `main` merged in |
| #2195, draft | Python and dependency checks on an old base; needs `main` merged in |
| #2196 | The proof verifier did not come back after a restart in the container test. Three other branches had the same failure. #2237 holds this change |
| #2228, draft | The same proof verifier failure as #2196 |

## Issues with an open pull request

| Issue | State | Pull request and required check | Open dependencies |
|---|---|---|---|
| #57 GenerativeFinance programme — audit remediation, Claude Design and 92 model exp… | ready | #1920 green; #1923 green; #1934 draft, green; #2026 draft, green | #61, #83, #90 |
| #61 Complete Cloudflare identity integration and separate participant service authe… | in-progress | #2143 green | none named |
| #63 Enforce enrolled participant identity, signed contributions and immutable round… | ready | #2195 draft, red | none named |
| #64 Replace illustrative privacy accounting with a declared mechanism and durable e… | ready | #2195 draft, red | none named |
| #78 Harden participant-local aggregation inputs and replace canonical SecAgg placeh… | blocked | #2195 draft, red | none named |
| #82 Connect the canonical model workspace to durable model, scenario and run APIs | in-progress | #2169 none; #2200 draft, green | none named |
| #90 Define defensible contribution reward methods and stop presenting proxy scores… | blocked | #2195 draft, red | none named |
| #92 Preserve upstream licenses and distinguish code rights from dataset/model permi… | blocked | #2133 green | none named |
| #94 [Claude Design 00] Adopt the shared product brief and canonical application con… | ready | #1938 none; #2169 none | none named |
| #95 [Claude Design 01] Build the workspace shell, role context, navigation and onbo… | blocked | #1879 green; #1937 green; #2198 draft, green; #2206 green | none named |
| #96 [Claude Design 02] Unify design tokens, components, states and coherent fixture… | blocked | #1937 green; #2339 green | none named |
| #98 [Claude Design 04] Design evidence-linked AI review and human approval decisions | blocked | #1937 green | none named |
| #100 [Claude Design 06] Connect data-provider registration, metadata, versioning and… | blocked | #1937 green | none named |
| #102 [Claude Design 07] Design federation setup, participant readiness and training… | blocked | #1937 green | none named |
| #112 [Claude Design 18] Design administration and complete the cross-module integrat… | blocked | #2169 none; #2198 draft, green; #2206 green | none named |
| #113 [Model 38] Startup Runway Tracker — implement and validate GF-M38 | ready | #1920 green; #2338 draft, green | none named |
| #119 [Model 06] Credit Oracle — implement and validate GF-M06 | in-progress | #2150 draft, green | none named |
| #125 [Model 12] Claim Fraud Vision — implement and validate GF-M12 | ready | #2018 green | none named |
| #127 [Model 14] Cross-Border Payment Router — implement and validate GF-M14 | ready | #2300 draft, none | none named |
| #129 [Model 16] Tax Residency Classifier — implement and validate GF-M16 | ready | #1920 green | none named |
| #138 [Model 25] Spin-Off Model — implement and validate GF-M25 | ready | #1920 green | none named |
| #142 [Model 29] Growth Equity Model — implement and validate GF-M29 | ready | #2182 none | none named |
| #145 [Model 32] VC Method Valuation — implement and validate GF-M32 | ready | #1920 green | none named |
| #151 [Model 39] Fund Cash-Flow Modeler — implement and validate GF-M39 | in-progress | #1920 green; #2022 green | none named |
| #154 [Model 42] Project Finance Modeler — implement and validate GF-M42 | ready | #2182 none | none named |
| #167 [Model 55] Global Macro Signal Engine — implement and validate GF-M55 | ready | #2299 draft, green | none named |
| #328 [Claude Design] Redesign GeFi landing and public pages around financial results… | ready | #1937 green; #2244 draft, green | #96 |
| #1230 Run browser checks on built previews and affected pull requests (informational… | ready | #2339 green | none named |
| #1231 Identity and authorization regression tests: sign-in callback states, tenant sw… | in-progress | #2259 draft, none | none named |
| #1233 Metering fixture: one logical compute operation produces one bill | blocked | #2047 draft, green | none named |
| #1236 Financial test effectiveness: mutation-tested regression suites per model | ready | #2079 draft, green; #2090 draft, green; #2092 draft, green | none named |
| #1237 Backtesting validity: run one set of leakage fixtures against every time-depend… | ready | #2297 draft, green | none named |
| #1238 Data-provider integrity: feed the same bad observations to every entry point th… | ready | #2150 draft, green | none named |
| #1240 Model version regression: pin each declared version's full import closure and r… | ready | #2227 draft, none | none named |
| #1244 GF-M01: apply one input-validation boundary to every nowcast entry point (geogr… | blocked | #1920 green | #1237 |
| #1245 GF-M01 vintage replay v2: define the successor synthetic population by named ta… | ready | #1920 green | #1237, #1244 |
| #1250 Research plan (14 Dec 2026): tracker for the evidence engine, the first paid wo… | ready | #1934 draft, green | #63, #64, #78, #90, #92, #98, #102, #106, #108, #963, #966, #970, #1233, #1234, #1253, #1254, #1255, #1256, #1257, #1266, #1269, #1270, #1271, #1281, #1282, #1283, #1284, #1287, #1291, #1292, #1295 |
| #1253 Enforce dataset field classes, retention and deletion on stored records | blocked | #2142 draft, red | #1250, #1257, #1284, #1287 |
| #1255 Decide the first paid workflow, persona, public wording, display labels, catalo… | ready | #2244 draft, green | #90, #94, #98, #108, #113, #144, #145, #151, #328, #1233, #1250, #1251, #1254, #1291, #1295 |
| #1256 Decide hosting, region, identity provider and MFA, token verifier, session issu… | ready | #2242 draft, green | #61, #1254, #1271, #1283, #1284, #1291 |
| #1270 Rehearse reproducing the venture round pack results from their exported evidenc… | ready | #2044 draft, none | none named |
| #1292 Show the run record and evidence-status labels for authorized valuation and run… | blocked | #2163 green | none named |
| #1513 Institutional roadmap on Cloudflare — from a reproducible model to an approved… | in-progress | #1914 draft, waiting; #2141 draft, green; #2142 draft, red | #1250, #1532, #1538, #1542, #1543, #1544, #1547, #1548, #1549, #1551, #1552, #1555, #1562, #1564, #1565, #1571, #1579 |
| #1517 Provision institutional identities and review delegated access over time | ready | #2212 none | #61, #95, #112, #1231 |
| #1522 Dispatch durable runs through Cloudflare Queues and reconcile cancellations | blocked | #2273 green | #82, #1231, #1521 |
| #1523 Quote capped compute, reserve capacity and settle usage once per operation | blocked | #2344 green | #1233, #1255, #1522 |
| #1529 Simplify the workspace around financial questions and resume the exact pending… | blocked | #2246 none | #95, #96, #112 |
| #1536 Quarantine financial uploads and reconcile ledger exceptions before admitting a… | blocked | #2142 draft, red | #85, #100, #1253, #1287, #1515, #1520, #1525 |
| #1541 Reconcile the 400 research entries with the versioned model register and public… | blocked | #2141 draft, green; #2142 draft, red | #328, #1255 |
| #1542 Persist model definitions and turn approved templates into reproducible financi… | blocked | #1972 green; #2200 draft, green; #2213 none; #2227 draft, none; #2338 draft, green | #82, #99, #1522, #1537, #1541 |
| #1543 Monitor institutional model use and suspend claims when evidence expires | blocked | #2132 green | #83, #1527, #1538, #1541 |
| #1545 Reconcile paper portfolios, risk attribution and rebalance proposals to the led… | blocked | #2338 draft, green | #115, #1538, #1543, #1544 |
| #1548 Execute reproducible evaluations for all four model classes through the project… | blocked | #2051 green | #1237, #1238, #1269, #1522, #1523, #1538, #1547 |
| #1549 Let analysts configure, compare and reopen backtests from each model | blocked | #2051 green | #82, #103, #1230, #1292, #1529, #1530, #1548 |
| #1554 Schedule recurring reports and reconcile delivery after interruption or lost ac… | blocked | #2142 draft, red | #108, #1233, #1522, #1523, #1552, #1553 |
| #1555 Turn applicable obligations into controls, evidence requests and remediation ca… | blocked | #2142 draft, red | #1254, #1281, #1287, #1515, #1517, #1543, #1551 |
| #1559 Separate human forecast edits from corrections, scenarios and financial actions | blocked | #1920 green; #2056 draft, none | #99, #1550, #1551 |
| #1563 Reconcile conversion rights, waterfall payments and fund performance before exp… | blocked | #1920 green | #151, #1243, #1548 |
| #1564 Add independent valuation, macro and liquidity checks to the model family test… | blocked | #1920 green; #2062 draft, green | #1236, #1240, #1241, #1269, #1541, #1548 |
| #1568 Calculate a dated project funding gap from authorized cash and runway runs | blocked | #2273 green | #1266, #1541, #1550, #1560, #1566 |
| #1569 Let project teams compare grant requirements and save a private shortlist | blocked | #2142 draft, red | #1253, #1529, #1567, #1568 |
| #1574 Constrain financial AI to permitted evidence and prove abstention on unsupporte… | blocked | #2259 draft, none | #189, #191, #192, #1257, #1287, #1513, #1520, #1524, #1537, #1543 |
| #1575 Let analysts review cited AI extraction, scenario suggestions and report drafts | blocked | #2130 draft, none | #98, #99, #189, #191, #192, #1542, #1551, #1552, #1574 |
| #1576 Reconcile entitlements, budgets and pilot invoices against accepted work | blocked | #2047 draft, green | #1233, #1254, #1255, #1515, #1516, #1523, #1527 |
| #1593 [GEFI-INT-01][P0] Isolated intelligence architecture and threat model | in-progress | #2133 green | none named |
| #1602 [GEFI-INT-10][P1] GeFi specialist engineering agents | in-progress | #2124 green; #2265 draft, green | none named |
| #1608 [GEFI-INT-01.04][P0] Cost limits, retention and emergency shutdown | in-progress | #2133 green | none named |
| #1610 [GEFI-INT-02.02][P0] Stable assertion IDs and test mapping | in-progress | #2133 green | none named |
| #1614 [GEFI-INT-03.01][P0] Trusted collector redirect and digest controls | in-progress | #2133 green | none named |
| #1616 [GEFI-INT-03.02][P0] Bounded archive and strict JSONL parser | in-progress | #2133 green | none named |
| #1651 [GEFI-INT-10.01][P1] Financial mathematics and corporate finance specialist | in-progress | #2124 green | #1640, #1650 |
| #1652 [GEFI-INT-10.02][P1] Quant, derivatives and econometrics specialist | in-progress | #2124 green | #1642, #1644 |
| #1653 [GEFI-INT-10.03][P1] Portfolio and risk specialist | in-progress | #2124 green | #1643 |
| #1654 [GEFI-INT-10.04][P1] Financial data and reporting specialist | in-progress | #2124 green | #1641, #1646 |
| #1655 [GEFI-INT-10.05][P1] Federation, security and platform specialist | in-progress | #2124 green | #1629, #1645 |
| #1663 [GEFI-INT-12.04][P2] Promotion, revocation and rollback | in-progress | #2133 green | none named |
| #2257 [P0] Recheck specialist approval, caller and release evidence while an explanat… | in-progress | #2259 draft, none | none named |
| #2264 [P1] Index the offline specialist reference library by exact evidence scope | in-progress | #2265 draft, green | none named |
| #2325 [Pilot B1 · P0] Clear old review and export actions immediately when the select… | in-progress | #2345 green | none named |
| #2326 [Pilot B2 · P0] Prevent mixed model revisions when switching or reopening a ven… | in-progress | #2345 green | #2310 |
| #2330 [Pilot D2 · P1] Reconcile a fixed-fee pilot term with workspace access, expiry… | in-progress | #2348 green | #1516, #1576 |
| #2331 [Pilot E1 · P0] Define and test which data-entry paths are allowed in the synth… | in-progress | #2343 green | none named |
| #2332 [Pilot E2 · P1] Reproduce the nightly zoom and focus failure and capture the fa… | in-progress | #2339 green | none named |
| #2334 [Pilot F1 · P1] Give design partners a support route and rehearse a disputed fi… | in-progress | #2349 none | none named |

## Issues without an open pull request

| Issue | State | Open dependencies |
|---|---|---|
| #83 Implement scoped reviews, immutable audit history and controlled deployment pro… | ready | none named |
| #85 Implement dataset snapshots, provenance, rights and participant-local data cont… | in-progress | none named |
| #99 [Claude Design 05] Create Scenario Studio for calculated and generated financia… | blocked | none named |
| #101 [Claude Design 08] Build the capability matrix and scoped privacy/proof evidenc… | blocked | none named |
| #103 [Claude Design 09] Unify financial validation, model evaluation and backtesting | blocked | none named |
| #106 [Claude Design 11] Consolidate marketplace discovery, evidence, licenses and pu… | blocked | none named |
| #108 [Claude Design 14] Design source-bound reports, risk views and honest export st… | blocked | none named |
| #114 [Model 01] Macro Nowcast — implement and validate GF-M01 | in-progress | none named |
| #115 [Model 02] Portfolio Optimiser — implement and validate GF-M02 | ready | none named |
| #116 [Model 03] Sentiment from Filings — implement and validate GF-M03 | ready | none named |
| #117 [Model 04] Yield-Curve Forecaster — implement and validate GF-M04 | ready | none named |
| #118 [Model 05] Commodities Flow Nowcast — implement and validate GF-M05 | ready | none named |
| #120 [Model 07] Liquidity Stress Engine — implement and validate GF-M07 | ready | none named |
| #121 [Model 08] Mortgage Default & Prepay — implement and validate GF-M08 | in-progress | none named |
| #122 [Model 09] Vendor Risk AIOps — implement and validate GF-M09 | ready | none named |
| #123 [Model 10] Fraud Graph — implement and validate GF-M10 | ready | none named |
| #124 [Model 11] Transaction Monitoring Explainer — implement and validate GF-M11 | in-progress | none named |
| #126 [Model 13] Trade Finance Doc AI — implement and validate GF-M13 | in-progress | none named |
| #128 [Model 15] KYB Graph — implement and validate GF-M15 | ready | none named |
| #139 [Model 26] Carve-Out Model — implement and validate GF-M26 | ready | none named |
| #140 [Model 27] Recapitalization — implement and validate GF-M27 | ready | none named |
| #141 [Model 28] Purchase Price Allocation — implement and validate GF-M28 | ready | none named |
| #143 [Model 30] IPO Model — implement and validate GF-M30 | ready | none named |
| #144 [Model 31] Startup Financial Model — implement and validate GF-M31 | ready | none named |
| #155 [Model 43] Infrastructure Investment Modeler — implement and validate GF-M43 | ready | none named |
| #156 [Model 44] Renewable Project Modeler — implement and validate GF-M44 | ready | none named |
| #157 [Model 45] RE Development Modeler — implement and validate GF-M45 | ready | none named |
| #158 [Model 46] RE Acquisition Underwriter — implement and validate GF-M46 | ready | none named |
| #159 [Model 47] Lease vs. Buy Analyzer — implement and validate GF-M47 | ready | none named |
| #160 [Model 48] Debt Schedule Engine — implement and validate GF-M48 | ready | none named |
| #161 [Model 49] Working Capital Forecaster — implement and validate GF-M49 | ready | none named |
| #162 [Model 50] Securitization Modeler — implement and validate GF-M50 | ready | none named |
| #163 [Model 51] Trend Following Engine — implement and validate GF-M51 | ready | none named |
| #164 [Model 52] Cross-Sectional Mean Reversion — implement and validate GF-M52 | ready | none named |
| #165 [Model 53] Breakout Signal Engine — implement and validate GF-M53 | ready | none named |
| #166 [Model 54] Reversal Detector — implement and validate GF-M54 | ready | none named |
| #168 [Model 56] Carry Trade Optimizer — implement and validate GF-M56 | ready | none named |
| #169 [Model 57] Statistical Arbitrage Engine — implement and validate GF-M57 | ready | none named |
| #170 [Model 58] Pairs Trading Engine — implement and validate GF-M58 | ready | none named |
| #171 [Model 59] Convertible Arbitrage Modeler — implement and validate GF-M59 | ready | none named |
| #172 [Model 60] Fixed Income Arbitrage Engine — implement and validate GF-M60 | ready | none named |
| #173 [Model 61] Merger Arbitrage Tracker — implement and validate GF-M61 | ready | none named |
| #174 [Model 62] FX Triangular Arbitrage Scanner — implement and validate GF-M62 | ready | none named |
| #175 [Model 63] Calendar Spread Optimizer — implement and validate GF-M63 | ready | none named |
| #176 [Model 64] Options Volatility Arbitrage Engine — implement and validate GF-M64 | ready | none named |
| #177 [Model 65] Market Making Engine — implement and validate GF-M65 | ready | none named |
| #178 [Model 66] HFT Signal Research Engine — implement and validate GF-M66 | ready | none named |
| #179 [Model 67] Multifactor Ranking Engine — implement and validate GF-M67 | ready | none named |
| #180 [Model 68] Momentum Factor Screener — implement and validate GF-M68 | ready | none named |
| #185 [Model 73] RL Execution Agent — implement and validate GF-M73 | in-progress | none named |
| #187 [Model 75] Strategy Construction Engine — implement and validate GF-M75 | in-progress | none named |
| #189 [Model 77] IC & Credit Memo Generator — implement and validate GF-M77 | ready | none named |
| #190 [Model 78] Board & LP Report Generator — implement and validate GF-M78 | ready | none named |
| #191 [Model 79] Scenario Narrative Engine — implement and validate GF-M79 | ready | none named |
| #192 [Model 80] Disclosure Drafter — implement and validate GF-M80 | ready | none named |
| #193 [Model 81] CECL / IFRS 9 ECL Engine — implement and validate GF-M81 | ready | none named |
| #194 [Model 82] IRRBB / ALM Modeler — implement and validate GF-M82 | ready | none named |
| #195 [Model 83] Deposit Behavior Model — implement and validate GF-M83 | ready | none named |
| #196 [Model 84] Basel RWA & Capital Calculator — implement and validate GF-M84 | ready | none named |
| #963 Make affected container builds fail Platform / Required | ready | none named |
| #964 Diagnose and fix startup_failure on every pages-fork-cleanup.yml run | ready | none named |
| #965 Make fork Pages previews reach a terminal, source-bound status without a 2-hour… | ready | none named |
| #966 Put dependency, Cloudflare and playground checks under Platform / Required by a… | ready | #963 |
| #967 Report each CI lane's first failure and separate absent evidence from failed as… | ready | #963, #966 |
| #968 Remove duplicate platform CI work after measured parity and a published baseline | ready | #963, #964, #966, #967 |
| #970 Pin non-native workflow actions, align toolchains, schedule advisory audits, tu… | ready | #968 |
| #971 Actions and CI audit (9 Dec 2026): tracker for merge gate, cleanup, reporting a… | ready | #963, #964, #965, #966, #967, #968, #970 |
| #1213 Confirm the stricter CI evidence checks on hosted runs and decide the unique-te… | blocked | none named |
| #1214 Select CI work from the whole push range and validate everything when the range… | blocked | #966, #968 |
| #1216 Give the remaining PostgreSQL-gated db tests a database in CI, or a recorded re… | blocked | none named |
| #1219 API Worker `/health` reports healthy with the auth or compliance binding absent… | blocked | none named |
| #1220 The `release` validation tier skips financial conformance and the container bui… | blocked | none named |
| #1222 Native evidence: hold job, resource and genuine readers to their producers' req… | in-progress | none named |
| #1223 After "Re-run failed jobs", `Platform / Required` cannot say which attempt prod… | in-progress | none named |
| #1224 Show removed, renamed and deselected tests on every change (informational test… | in-progress | #1229 |
| #1225 Study discovery lists registered studies whose results are retained as having n… | blocked | none named |
| #1226 Seven open PRs fail the financial lane on study registration: what each needs | ready | #1225 |
| #1227 Coverage view: show experiment-versus-study disagreements in both directions | blocked | none named |
| #1229 Enforce GF-M experiment report detail after a hosted comparison, and bind each… | blocked | none named |
| #1232 Run published model examples against the same versioned fixtures as the model | ready | none named |
| #1234 Ratings: publish comparable cohorts only, with sample size, window and uncertai… | ready | #90 |
| #1235 Weekly mutation check of CI's own critical assertions, on clean and warm caches | blocked | #1229 |
| #1241 Commit a versioned snapshot of the 169 synthetic catalogue cases as regression… | ready | none named |
| #1243 GF-M35 waterfall tests missed rounding and precision faults; extend exact-refer… | blocked | none named |
| #1251 Write the design-partner workflow-test protocol, pilot proposal template and re… | ready | #1233, #1255, #1284 |
| #1254 Decide the contracting entity, jurisdictions, regulated-activity stance, certif… | ready | #1250, #1251, #1257, #1291 |
| #1257 Decide data classes before and after the gate, first sources and licence routin… | ready | #63, #64, #78, #90, #1250, #1253, #1254, #1256, #1287 |
| #1266 Record each run's input origin and as-of on the run path, and refuse unbound ru… | blocked | none named |
| #1269 Register benchmark suites for the venture round pack and run each from one harn… | ready | none named |
| #1271 Replace the unconditional production refusal with checked start criteria and a… | blocked | none named |
| #1281 Write the platform threat model and a P0-P2 security gate register with evidenc… | ready | #63, #64, #78, #966, #1271, #1287 |
| #1282 Inventory platform secrets and publish the incident-response runbook, security.… | ready | #1281 |
| #1283 Write reviewable infrastructure-as-code for the staging environment chosen in A… | blocked | #1256, #1282, #1284, #1287 |
| #1284 Apply staging and deploy one exact image set from a named commit with readback… | blocked | #1250, #1271, #1283 |
| #1287 Hold the P0 security gate review and record go or no-go before real customer fi… | blocked | #966 |
| #1291 Keep one decision register, correct stale platform docs, and archive the stale… | ready | #971, #1254, #1255, #1256, #1271 |
| #1295 Add reviewer decisions and evidence-pack export to the workspace for valuation… | in-progress | #1284 |
| #1514 Rehearse combined changes against current main before qualifying a release | ready | #971, #1214, #1220, #1223, #1224, #1235 |
| #1515 Record enforceable provider rights and procurement evidence for the first pilot | blocked | #92, #1254, #1257, #1281, #1287 |
| #1516 Compare the venture pilot with a recurring cash review and set a paid continuat… | blocked | #1251, #1254, #1255, #1270, #1295, #1515 |
| #1518 Prove tenant exit, service retirement and data deletion across active and resto… | blocked | #1253, #1287, #1515 |
| #1519 Prove Cloudflare storage and API parity against the PostgreSQL reference | ready | #1250, #1256, #1283 |
| #1520 Enforce institutional data location across Cloudflare processing and storage | blocked | #1254, #1256, #1257, #1281, #1519 |
| #1521 Run a supervised reference calculation in an isolated Cloudflare Container | blocked | #1271, #1519, #1520 |
| #1524 Harden the Pages and Worker perimeter and verify secret separation | blocked | #61, #1281, #1282, #1283, #1519 |
| #1525 Publish private R2 artifacts only after verifying current-attempt bytes | blocked | #1253, #1520, #1522 |
| #1526 Restore a consistent run across the ledger, R2 and pending Cloudflare jobs | blocked | #1522, #1523, #1525 |
| #1527 Measure delivery and cost per financial result with privacy-safe telemetry | blocked | #1281, #1282, #1522, #1523 |
| #1528 Rebuild and replay an approved quant image without external registries | blocked | #1240, #1521, #1525, #1526 |
| #1530 Bind metrics, draft changes and comparison decisions to the selected result | blocked | #82, #96, #99, #103, #1292 |
| #1531 Test decision accuracy and accessibility against the 24 proposed product studies | blocked | #94, #96, #112, #1230, #1251, #1292, #1295 |
| #1532 Teach financial decisions through worked cases and independent follow-up exerci… | blocked | #1232, #1530, #1531 |
| #1533 Attach the correct model guide to every version, input and historical result | blocked | #1232, #1530, #1531 |
| #1534 Publish reproducible findings with searchable corrections and withdrawal history | blocked | #1232, #1513, #1532, #1533 |
| #1537 Enforce source permissions throughout calculation, AI, export and withdrawal | blocked | #85, #100, #1253, #1266, #1515 |
| #1538 Build a dated input view that reproduces what an analyst could have known | blocked | #85, #1237, #1238, #1266, #1537 |
| #1539 Reconcile a buyer-selected ERP connector and publish a versioned integration co… | blocked | #1251, #1257, #1536, #1537, #1538 |
| #1540 Compare data providers and developer builds on matched evidence with an appeal… | blocked | #106, #1234, #1255, #1538 |
| #1544 Qualify scenario generation and stress testing with explicit weights and tail l… | blocked | #99, #1530, #1542 |
| #1546 Admit external model contributions with ownership, maintenance and retirement e… | blocked | #92, #106, #1254, #1515, #1528, #1540, #1541, #1543 |
| #1547 Persist benchmark access and reserve the final holdout once per study | blocked | #1237, #1538 |
| #1550 Reconcile the 13-week cash forecast with runway and spendable cash by entity | blocked | #113, #144, #161, #1266, #1548 |
| #1551 Carry independent sign-off, conditions and dissent through every downstream dec… | blocked | #83, #98, #1295, #1517 |
| #1552 Generate board, investment committee and risk reports from approved run evidence | blocked | #108, #190, #1295, #1525, #1541, #1551 |
| #1553 Issue recipient-specific report copies with selective disclosure and revocation | blocked | #1253, #1287, #1537, #1551, #1552 |
| #1556 Trace a financial error to every affected decision and issue reviewed correctio… | blocked | #1253, #1282, #1543, #1552, #1553 |
| #1557 Export a bounded audit trail and verify sequence integrity for an authorized re… | blocked | #112, #1253, #1517, #1555 |
| #1558 Coordinate project handoffs, evidence questions and approval deadlines | blocked | #1517, #1529, #1551 |
| #1560 Calculate drawable project funding and surface payment gaps before coverage rat… | blocked | #154, #155, #156, #160, #1550 |
| #1561 Validate credit vintages, competing exits, dated recoveries and concentration l… | blocked | #119, #121, #193, #1548 |
| #1562 Enforce funded positions, executable quotes and independent market replay windo… | blocked | #115, #163, #168, #174, #176, #1237, #1548 |
| #1565 Have a second engineer reproduce the venture round pack from the exported evide… | blocked | #1250, #1270, #1513 |
| #1566 Enforce the permitted funding activities for each institution and market | blocked | #1250, #1254, #1255, #1257, #1287 |
| #1567 Import official grant notices and track changes, withdrawals and deadlines | blocked | #1250, #1257, #1538, #1566 |
| #1570 Persist corporate research sponsorships and task bounties with reviewable terms | blocked | #92, #1529, #1551, #1566 |
| #1571 Prepare a redacted grant application package for independent approval | blocked | #1295, #1551, #1552, #1553, #1569 |
| #1572 Track manual submissions, external receipts and funding decisions by revision | blocked | #1253, #1571 |
| #1573 Reconcile grant obligations, milestone evidence and post-award reports | blocked | #1253, #1551, #1552, #1553, #1572 |
| #1577 Compare customer-controlled evidence with hosted replay without overstating ass… | blocked | #101, #1257, #1515, #1528, #1543 |
| #1578 Gate optional multi-institution data sharing on consent and measurable privacy… | blocked | #63, #64, #78, #90, #101, #102, #1257, #1537, #1577 |
| #1579 Rehearse the entire institutional workflow and record a scoped release decision | blocked | #1287, #1513, #1514, #1517, #1518, #1526, #1531, #1538, #1549, #1550, #1554, #1555, #1556, #1557, #1565, #1569, #1571, #1573 |
| #1594 [GEFI-INT-02][P0] Versioned CI intelligence artifact sidecar | in-progress | none named |
| #1595 [GEFI-INT-03][P0] Trusted collector and secure ingestion | in-progress | none named |
| #1596 [GEFI-INT-04][P0] Intelligence metadata and research reconciliation | in-progress | none named |
| #1597 [GEFI-INT-05][P0] Independent admission and signed local releases | in-progress | none named |
| #1598 [GEFI-INT-06][P1] Commit-pinned repository and retrieval intelligence | in-progress | none named |
| #1599 [GEFI-INT-07][P1] Historical failure and verified repair intelligence | in-progress | none named |
| #1600 [GEFI-INT-08][P1] Financial scientific oracle and methodology library | in-progress | none named |
| #1601 [GEFI-INT-09][P1] Local runtime and model qualification | in-progress | none named |
| #1603 [GEFI-INT-11][P1] Independent evaluation and controlled patch execution | in-progress | none named |
| #1604 [GEFI-INT-12][P2] Continual improvement and qualification rollback | in-progress | none named |
| #1605 [GEFI-INT-01.01][P0] Isolation boundary and binding allowlist | in-progress | none named |
| #1606 [GEFI-INT-01.02][P0] Least-privilege identities and Access contract | in-progress | none named |
| #1607 [GEFI-INT-01.03][P0] Reviewable IaC and dry-run deployment safeguards | in-progress | none named |
| #1611 [GEFI-INT-02.03][P0] Financial and browser evidence adapters | in-progress | none named |
| #1612 [GEFI-INT-02.04][P0] Coverage and failure fingerprints | in-progress | none named |
| #1613 [GEFI-INT-02.05][P0] Historical backfill checkpoints | in-progress | none named |
| #1617 [GEFI-INT-03.03][P0] Secret redaction and classification | in-progress | none named |
| #1618 [GEFI-INT-03.04][P0] Authenticated ingestion and replay protection | in-progress | none named |
| #1619 [GEFI-INT-03.05][P0] Idempotent queue and DLQ | in-progress | none named |
| #1620 [GEFI-INT-04.01][P0] D1 metadata and provenance migrations | in-progress | none named |
| #1621 [GEFI-INT-04.02][P0] Private content-addressed R2 storage | in-progress | none named |
| #1622 [GEFI-INT-04.03][P0] Master Register import and identity crosswalk | in-progress | none named |
| #1623 [GEFI-INT-04.04][P0] Rights policy and semantic deduplication | in-progress | none named |
| #1624 [GEFI-INT-04.05][P0] Backup and restoration drill | in-progress | none named |
| #1625 [GEFI-INT-05.01][P0] Independent admission state machine | in-progress | none named |
| #1626 [GEFI-INT-05.02][P0] Reviewer authorization and separation of duties | in-progress | none named |
| #1627 [GEFI-INT-05.03][P0] Signed knowledge generations | in-progress | none named |
| #1628 [GEFI-INT-05.04][P0] Local synchronization and revocation | in-progress | none named |
| #1629 [GEFI-INT-05.05][P0] CI24 adversarial qualification | in-progress | none named |
| #1630 [GEFI-INT-06.01][P1] Pinned file and symbol index | in-progress | none named |
| #1631 [GEFI-INT-06.02][P1] Dependency and API graph | in-progress | none named |
| #1632 [GEFI-INT-06.03][P1] Database and migration mapping | in-progress | none named |
| #1633 [GEFI-INT-06.04][P1] Hybrid retrieval and context benchmark | in-progress | none named |
| #1634 [GEFI-INT-06.05][P1] Incremental revision invalidation | in-progress | none named |
| #1635 [GEFI-INT-07.01][P1] Historical failure fingerprints | in-progress | none named |
| #1636 [GEFI-INT-07.02][P1] Root-cause and repair receipts | in-progress | none named |
| #1637 [GEFI-INT-07.03][P1] Regression replay and negative knowledge | in-progress | none named |
| #1638 [GEFI-INT-07.04][P1] Engineering lesson retrieval | in-progress | none named |
| #1639 [GEFI-INT-08.01][P1] Exact monetary arithmetic and unit contracts | in-progress | #1232 |
| #1640 [GEFI-INT-08.02][P1] Corporate valuation and working capital oracles | in-progress | none named |
| #1641 [GEFI-INT-08.03][P1] Debt waterfalls and accounting invariants | in-progress | none named |
| #1642 [GEFI-INT-08.04][P1] Derivatives pricing and calibration oracles | in-progress | none named |
| #1643 [GEFI-INT-08.05][P1] Portfolio optimization and risk fixtures | in-progress | none named |
| #1644 [GEFI-INT-08.06][P1] Point-in-time econometrics and backtesting | in-progress | #1245 |
| #1645 [GEFI-INT-08.07][P1] Federated privacy and secure aggregation fixtures | in-progress | #78 |
| #1646 [GEFI-INT-08.08][P1] Institutional report reproducibility and governance | in-progress | none named |
| #1647 [GEFI-INT-09.01][P1] Local runtime abstraction and hardware discovery | in-progress | none named |
| #1648 [GEFI-INT-09.02][P1] Rights-aware model registry | in-progress | none named |
| #1649 [GEFI-INT-09.03][P1] Memory and inference budget calculator | in-progress | none named |
| #1650 [GEFI-INT-09.04][P1] Fixed-budget model qualification | in-progress | none named |
| #1656 [GEFI-INT-11.01][P1] Isolated execution and capability broker | in-progress | #1629, #1647 |
| #1657 [GEFI-INT-11.02][P1] Restricted held-out fixture custody | in-progress | none named |
| #1658 [GEFI-INT-11.03][P1] Independent patch receipts and human PR approval | in-progress | none named |
| #1659 [GEFI-INT-11.04][P1] L0–L5 scoring and regression gates | in-progress | none named |
| #1660 [GEFI-INT-12.01][P2] Longitudinal paired evaluation | in-progress | none named |
| #1661 [GEFI-INT-12.02][P2] Gap-driven curriculum and experience consolidation | in-progress | #1638 |
| #1662 [GEFI-INT-12.03][P2] Controlled adaptation experiment design | in-progress | none named |
| #2260 [P0] Prove the GF-M38 calculation dependencies used by the specialist and recor… | ready | none named |
| #2261 [P0] Bind specialist arguments to authorized financial fields across the TypeSc… | in-progress | none named |
| #2262 [P1] Reserve specialist tokens and cost once across retries, timeouts and withd… | ready | none named |
| #2263 [P0] Resolve six ambiguous financial outputs before using them as specialist re… | ready | none named |
| #2266 [P0] Replay one GF-M38 explanation against a stored GeFi run and reject mismatc… | ready | #2261 |
| #2267 [P1] Connect the model page and saved run to a cited runway explanation with cl… | ready | none named |
| #2268 [P0 · Integration] Deliver a verifiable runway explanation from the model page… | in-progress | #163, #177 |
| #2305 [A2 · P1] Exercise sign-in, invitation, file admission and revocation through t… | in-progress | none named |
| #2306 [B1 · P1] Bound the database wait queue and release cancelled requests before c… | ready | none named |
| #2307 [B2 · P1] Read a bounded valuation history page without loading the tenant’s en… | ready | none named |
| #2308 [C1 · P0] Apply project model suspensions to both cash execution routes before… | in-progress | none named |
| #2309 [C2 · P1] Prove cutoff handling for each dated field in nested financial inputs | ready | none named |
| #2310 [D1 · P1] Save named scenario comparisons and resume an interrupted batch witho… | ready | none named |
| #2311 [D2 · P1] Paste a spreadsheet of loans or note classes into grouped model input… | ready | none named |
| #2312 [E1 · P1] Connect the project jobs page to read-only attempt observations and r… | ready | none named |
| #2313 [E2 · P1] Open project experiment history from a saved result and compare only… | ready | #1227, #2267 |
| #2314 [F1 · P1] Distinguish no net burn from missing evidence in GF-M38 runway explan… | ready | none named |
| #2315 [F2 · P0] Trace each API route to its exact financial declaration and flag unsu… | in-progress | #179, #1240, #1541, #2260, #2263, #2268 |
| #2316 [P0 · Audit] Coordinate six sessions on model evidence, capacity, financial con… | ready | #179, #1240, #1541, #2260, #2268, #2306, #2308, #2309, #2315 |
| #2323 [Pilot A1 · P0] Correct 21 source revision mismatches before admitting the fina… | ready | none named |
| #2328 [Pilot C2 · P1] Rehearse privacy requests across contact records, personal work… | ready | none named |
| #2336 [Commercial readiness · P0] Deliver the first venture round pilot from enquiry… | ready | #1270, #1282, #1284, #1514, #1526, #1565, #2305 |

A pull request is matched to an issue by its title or by a line that starts with a word such as "Refs". A dependency is an open issue on a line that speaks of depending, blocking or waiting. Both can miss a case. An issue closes only when each of its criteria is met on `main`.
