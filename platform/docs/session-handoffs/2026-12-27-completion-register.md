# Completion register, 27 December 2026

Read from GitHub on 27 December at 16:45 UTC, with `main` at `1ed6cbea4`: **270 open issues and 128 open pull requests.** The tables are a snapshot. GitHub is the authority.

- **Issues:** 100 ready, 81 in progress, 89 blocked. 145 have at least one open pull request.
- **Reviews:** no open pull request has an approving review on GitHub. Sessions have reviewed each other's work, which does not count as an independent human review.
- **Checks:** "green", "red" and "waiting" are the state of `Platform / Required` on the pull request's current head.

## Integration order

| Step | Pull request | Holds | Tested together, locally | Before merging |
|---|---|---|---|---|
| 1 | #2193 | #2156, #2158, #2159, #2188, #1843, #1904, #2030 | 2,430 CI, 2,224 web, 1,014 schema tests | Hosted checks; the owner's yes |
| 2 | #2199 | #2193, #2113, #2123, #2157, #2191 | 2,436 CI, 2,224 web, 1,014 schema tests | Hosted checks; the owner's yes |
| 3 | #2232 | Three gaps in CI evidence (#1223, #1224) | 2,429 CI tests | Hosted checks; the owner's yes |
| 4 | #2237 | 20 pull requests: people and access, institutional pages, approved runs, backtests, lock under load | 2,428 CI, 2,247 web, 917 API, 227 route permission tests twice, 13 database suites | A person reviews the access changes; hosted checks |
| 5 | #2236, draft | 35 model pull requests | The complete financial lane, 2,440 CI, 2,202 web tests | #2147 is marked ready; hosted checks |
| 6 | #2169, draft | The section 1 to 9 designs | Merges cleanly after step 3 | A person reviews its sign-in return paths; keep both sides of six files after step 4 |
| 7 | #2130, draft | Accepted suggestions as permanent revisions | Conflicts with `main` | Renumber its migration from 0058 to 0077 |
| 8 | #2154 | Jobs, freeze of a leaving organisation, restore check | 2,446 CI, 116 database tests on `main` | After step 7; a person reviews it |

**Migrations:** `main` ends at 0074. 0075 is #1972, 0076 is #2051, 0077 is #2130, and 0078 and 0079 are #2154. A database applies them in that order, so a later number must not land first.

## Red pull requests

| Pull request | Goes green through | Cause |
|---|---|---|
| #1865 | #2236 | Stale base or evidence register; solved in the join |
| #1867 | #2236 | Stale base or evidence register; solved in the join |
| #1868 | #2236 | Stale base or evidence register; solved in the join |
| #1876 | #2236 | Stale base or evidence register; solved in the join |
| #1886 | #2236 | Stale base or evidence register; solved in the join |
| #1891 | #2236 | Stale base or evidence register; solved in the join |
| #1897 | #2236 | Stale base or evidence register; solved in the join |
| #1902 | #2236 | Stale base or evidence register; solved in the join |
| #2030 | #2193 | Stale base or evidence register; solved in the join |
| #2044 | its own branch | Most of its files equal `main` already; 48 of 158 differ. Its session decides what to keep |
| #2056 | its own branch | Needs `main` merged in |
| #2124 | its own branch | Docker Hub refused the runner; #2191, inside #2199, fixes that |
| #2130 | its own branch | Written before the renumbering of migrations; conflicts with `main` |
| #2142 | its own branch | Needs `main` merged in |
| #2149 | its own branch | Needs `main` merged in |
| #2182 | its own branch | Its run was cancelled by a newer push |
| #2183 | its own branch | Its run was cancelled by a newer push |
| #2195 | its own branch | Needs `main` merged in |
| #2200 | its own branch | Needs `main` merged in: a replay row that #2190 added |
| #2202 | its own branch | Needs `main` merged in: a replay row that #2190 added |
| #2209 | its own branch | Needs `main` merged in: a replay row that #2190 added |
| #2213 | its own branch | Needs `main` merged in: a replay row that #2190 added |
| #2216 | its own branch | Needs `main` merged in: a replay row that #2190 added |
| #2219 | its own branch | Needs `main` merged in: a replay row that #2190 added |
| #2222 | its own branch | Needs `main` merged in: a replay row that #2190 added |

## Issues with an open pull request

"Lands through" names the join that carries the pull request.

| Issue | State | Pull request: checks, lands through | Open dependencies |
|---|---|---|---|
| #96 [Claude Design 02] Unify design tokens, components, states and cohere… | blocked | #1937 waiting; #2159 green, #2193; #2208 draft, waiting | none named |
| #98 [Claude Design 04] Design evidence-linked AI review and human approva… | blocked | #1937 waiting | none named |
| #100 [Claude Design 06] Connect data-provider registration, metadata, vers… | blocked | #1937 waiting | none named |
| #102 [Claude Design 07] Design federation setup, participant readiness and… | blocked | #1937 waiting | none named |
| #103 [Claude Design 09] Unify financial validation, model evaluation and b… | blocked | #1904 green, #2193; #2159 green, #2193 | none named |
| #112 [Claude Design 18] Design administration and complete the cross-modul… | blocked | #2159 green, #2193; #2169 draft, waiting; #2175 draft, waiting; #2198 draft, waiting; #2206 draft, waiting | none named |
| #113 [Model 38] Startup Runway Tracker — implement and validate GF-M38 | ready | #1859 green, #2236; #1920 green; #2202 draft, red | none named |
| #114 [Model 01] Macro Nowcast — implement and validate GF-M01 | in-progress | #1759 green, #2236; #2053 draft, green, #2236; #2147 draft, green, #2236 | none named |
| #115 [Model 02] Portfolio Optimiser — implement and validate GF-M02 | ready | #1859 green, #2236; #2235 draft, waiting | none named |
| #116 [Model 03] Sentiment from Filings — implement and validate GF-M03 | ready | #2013 draft, green, #2236; #2147 draft, green, #2236 | none named |
| #117 [Model 04] Yield-Curve Forecaster — implement and validate GF-M04 | ready | #1859 green, #2236; #2147 draft, green, #2236 | none named |
| #118 [Model 05] Commodities Flow Nowcast — implement and validate GF-M05 | ready | #1859 green, #2236 | none named |
| #119 [Model 06] Credit Oracle — implement and validate GF-M06 | in-progress | #1477 green, #2236; #2147 draft, green, #2236; #2150 draft, green | none named |
| #120 [Model 07] Liquidity Stress Engine — implement and validate GF-M07 | ready | #1859 green, #2236 | none named |
| #122 [Model 09] Vendor Risk AIOps — implement and validate GF-M09 | ready | #1859 green, #2236; #2017 waiting, #2236; #2147 draft, green, #2236 | none named |
| #123 [Model 10] Fraud Graph — implement and validate GF-M10 | ready | #2041 green, #2236; #2147 draft, green, #2236 | none named |
| #124 [Model 11] Transaction Monitoring Explainer — implement and validate… | in-progress | #2017 waiting, #2236; #2147 draft, green, #2236 | none named |
| #125 [Model 12] Claim Fraud Vision — implement and validate GF-M12 | ready | #2017 waiting, #2236; #2018 green, #2236; #2147 draft, green, #2236 | none named |
| #127 [Model 14] Cross-Border Payment Router — implement and validate GF-M14 | ready | #2008 draft, waiting, #2236; #2147 draft, green, #2236 | none named |
| #128 [Model 15] KYB Graph — implement and validate GF-M15 | ready | #2008 draft, waiting, #2236; #2011 draft, green, #2236; #2147 draft, green, #2236 | none named |
| #129 [Model 16] Tax Residency Classifier — implement and validate GF-M16 | ready | #1211 waiting, #2236; #1920 green; #2147 draft, green, #2236 | none named |
| #138 [Model 25] Spin-Off Model — implement and validate GF-M25 | ready | #1920 green | none named |
| #141 [Model 28] Purchase Price Allocation — implement and validate GF-M28 | ready | #2209 draft, red | none named |
| #142 [Model 29] Growth Equity Model — implement and validate GF-M29 | ready | #2182 red | none named |
| #143 [Model 30] IPO Model — implement and validate GF-M30 | ready | #2183 red | none named |
| #144 [Model 31] Startup Financial Model — implement and validate GF-M31 | ready | #2149 draft, red | none named |
| #145 [Model 32] VC Method Valuation — implement and validate GF-M32 | ready | #1920 green | none named |
| #151 [Model 39] Fund Cash-Flow Modeler — implement and validate GF-M39 | in-progress | #1920 green; #2008 draft, waiting, #2236; #2022 green, #2236; #2147 draft, green, #2236 | none named |
| #154 [Model 42] Project Finance Modeler — implement and validate GF-M42 | ready | #2149 draft, red; #2182 red | none named |
| #155 [Model 43] Infrastructure Investment Modeler — implement and validate… | ready | #1891 red, #2236; #2183 red | none named |
| #156 [Model 44] Renewable Project Modeler — implement and validate GF-M44 | ready | #2019 green, #2236; #2147 draft, green, #2236 | none named |
| #157 [Model 45] RE Development Modeler — implement and validate GF-M45 | ready | #2183 red | none named |
| #158 [Model 46] RE Acquisition Underwriter — implement and validate GF-M46 | ready | #2183 red | none named |
| #159 [Model 47] Lease vs. Buy Analyzer — implement and validate GF-M47 | ready | #2183 red | none named |
| #160 [Model 48] Debt Schedule Engine — implement and validate GF-M48 | ready | #2181 waiting | none named |
| #161 [Model 49] Working Capital Forecaster — implement and validate GF-M49 | ready | #2209 draft, red | none named |
| #163 [Model 51] Trend Following Engine — implement and validate GF-M51 | ready | #1886 red, #2236 | none named |
| #164 [Model 52] Cross-Sectional Mean Reversion — implement and validate GF… | ready | #1886 red, #2236 | none named |
| #172 [Model 60] Fixed Income Arbitrage Engine — implement and validate GF-… | ready | #1876 red, #2236 | none named |
| #173 [Model 61] Merger Arbitrage Tracker — implement and validate GF-M61 | ready | #1876 red, #2236; #2219 draft, red | none named |
| #174 [Model 62] FX Triangular Arbitrage Scanner — implement and validate G… | ready | #1897 red, #2236 | none named |
| #175 [Model 63] Calendar Spread Optimizer — implement and validate GF-M63 | ready | #1897 red, #2236; #1902 red, #2236 | none named |
| #177 [Model 65] Market Making Engine — implement and validate GF-M65 | ready | #2219 draft, red | none named |
| #179 [Model 67] Multifactor Ranking Engine — implement and validate GF-M67 | ready | #2081 waiting, #2236; #2147 draft, green, #2236 | none named |
| #189 [Model 77] IC & Credit Memo Generator — implement and validate GF-M77 | ready | #1995 green, #2236 | none named |
| #190 [Model 78] Board & LP Report Generator — implement and validate GF-M78 | ready | #1995 green, #2236 | none named |
| #191 [Model 79] Scenario Narrative Engine — implement and validate GF-M79 | ready | #1995 green, #2236 | none named |
| #192 [Model 80] Disclosure Drafter — implement and validate GF-M80 | ready | #1995 green, #2236 | none named |
| #195 [Model 83] Deposit Behavior Model — implement and validate GF-M83 | ready | #2209 draft, red | none named |
| #196 [Model 84] Basel RWA & Capital Calculator — implement and validate GF… | ready | #2011 draft, green, #2236 | none named |
| #328 [Claude Design] Redesign GeFi landing and public pages around financi… | ready | #1843 green, #2193; #1937 waiting; #2159 green, #2193 | #96 |
| #1216 Give the remaining PostgreSQL-gated db tests a database in CI, or a r… | blocked | #2191 waiting | none named |
| #1223 After "Re-run failed jobs", `Platform / Required` cannot say which at… | in-progress | #2232 waiting | #1220 |
| #1224 Show removed, renamed and deselected tests on every change (informati… | in-progress | #2232 waiting | #1229 |
| #1225 Study discovery lists registered studies whose results are retained a… | blocked | #1987 draft, green, #2236; #2147 draft, green, #2236 | none named |
| #1226 Seven open PRs fail the financial lane on study registration: what ea… | ready | #1987 draft, green, #2236; #2147 draft, green, #2236 | #1225 |
| #1230 Run browser checks on built previews and affected pull requests (info… | ready | #2188 green, #2193; #2208 draft, waiting | none named |
| #1232 Run published model examples against the same versioned fixtures as t… | ready | #2185 green, #2236 | none named |
| #1233 Metering fixture: one logical compute operation produces one bill | blocked | #2047 draft, green | none named |
| #1234 Ratings: publish comparable cohorts only, with sample size, window an… | ready | #1988 draft, green, #2236; #2147 draft, green, #2236 | none named |
| #1236 Financial test effectiveness: mutation-tested regression suites per m… | ready | #2079 draft, green; #2081 waiting, #2236; #2086 draft, green, #2236; #2089 draft, green, #2236; #2090 draft, green; #2092 draft, green; #2149 draft, red | none named |
| #1237 Backtesting validity: run one set of leakage fixtures against every t… | ready | #1902 red, #2236; #2172 waiting, #2236 | none named |
| #1238 Data-provider integrity: feed the same bad observations to every entr… | ready | #1990 draft, green, #2236; #2053 draft, green, #2236; #2089 draft, green, #2236; #2147 draft, green, #2236; #2150 draft, green; #2172 waiting, #2236 | #1244 |
| #1240 Model version regression: pin each declared version's full import clo… | ready | #2001 draft, green, #2236; #2147 draft, green, #2236; #2222 draft, red; #2223 draft, waiting; #2225 draft, waiting; #2227 draft, waiting; #2235 draft, waiting | none named |
| #1244 GF-M01: apply one input-validation boundary to every nowcast entry po… | blocked | #1759 green, #2236; #1920 green | #1237 |
| #1245 GF-M01 vintage replay v2: define the successor synthetic population b… | ready | #1920 green | #1237, #1244 |
| #1250 Research plan (14 Dec 2026): tracker for the evidence engine, the fir… | ready | #1934 draft, green; #2030 draft, red, #2193; #2158 green, #2193; #2159 green, #2193 | #98, #102, #106, #108, #963, #966, #970, #1233 and 25 more |
| #1252 Add a source-terms register and bind each new snapshot to its source… | ready | #2123 green, #2199; #2142 draft, red | #1257 |
| #1253 Enforce dataset field classes, retention and deletion on stored recor… | blocked | #2142 draft, red | #1252, #1257, #1284 |
| #1254 Decide the contracting entity, jurisdictions, regulated-activity stan… | ready | #2207 draft, green | #1251, #1257, #1291 |
| #1255 Decide the first paid workflow, persona, public wording, display labe… | ready | #2207 draft, green; #2231 waiting | #113, #144, #145, #151, #328, #1233, #1254, #1259 and 2 more |
| #1256 Decide hosting, region, identity provider and MFA, token verifier, se… | ready | #2207 draft, green | #1254, #1271, #1283, #1291 |
| #1257 Decide data classes before and after the gate, first sources and lice… | ready | #2123 green, #2199; #2207 draft, green | #1252, #1253, #1254 |
| #1258 Decide the evidence and gate policy: thresholds, retrospective access… | ready | #2156 green, #2193; #2207 draft, green | #98, #103, #1237 |
| #1259 [Claude Design 19] Design one evidence-status legend, result-origin l… | ready | #2158 green, #2193 | none named |
| #1260 [Claude Design 20] Design the run record: where a result came from, f… | ready | #2159 green, #2193 | none named |
| #1261 [Claude Design 21] Design the venture round pack: VC method pricing w… | ready | #2159 green, #2193 | none named |
| #1270 Rehearse reproducing the venture round pack results from their export… | ready | #2044 draft, red | none named |
| #1280 Show register evidence on the public model detail page and generate m… | ready | #2117 green; #2156 green, #2193 | none named |
| #1281 Write the platform threat model and a P0-P2 security gate register wi… | ready | #2234 waiting | #966, #1271, #1286 |
| #1282 Inventory platform secrets and publish the incident-response runbook,… | ready | #2234 waiting | #1281 |
| #1284 Apply staging and deploy one exact image set from a named commit with… | blocked | #2154 waiting | #1271, #1283 |
| #1286 Generate CycloneDX SBOMs and image scans for platform images and pin… | blocked | #2191 waiting | #963, #966, #970, #971, #1281 |
| #1291 Keep one decision register, correct stale platform docs, and archive… | ready | #2158 green, #2193 | #971, #1254, #1255, #1256, #1271 |
| #1292 Show the run record and evidence-status labels for authorized valuati… | blocked | #2156 green, #2193; #2163 waiting, #2237 | #1260 |
| #1294 Build the venture round pack page on the GF-M32 and GF-M38 project ro… | in-progress | #2044 draft, red; #2134 waiting, #2237; #2156 green, #2193; #2159 green, #2193; #2208 draft, waiting | none named |
| #1295 Add reviewer decisions and evidence-pack export to the workspace for… | ready | #2156 green, #2193 | none named |
| #1513 Institutional roadmap on Cloudflare — from a reproducible model to an… | in-progress | #1914 draft, waiting; #2141 draft, green; #2142 draft, red; #2224 waiting | #1532, #1538, #1542, #1543, #1544, #1547, #1548, #1549 and 8 more |
| #1514 Rehearse combined changes against current main before qualifying a re… | ready | #2154 waiting | #971, #1214, #1220, #1223, #1224, #1235 |
| #1517 Provision institutional identities and review delegated access over t… | ready | #2212 green, #2237 | #112, #1231 |
| #1518 Prove tenant exit, service retirement and data deletion across active… | blocked | #2113 green, #2199; #2154 waiting | #1253, #1515 |
| #1521 Run a supervised reference calculation in an isolated Cloudflare Cont… | blocked | #2154 waiting | #1271, #1286, #1519, #1520 |
| #1522 Dispatch durable runs through Cloudflare Queues and reconcile cancell… | blocked | #2154 waiting | #1231, #1521 |
| #1523 Quote capped compute, reserve capacity and settle usage once per oper… | blocked | #2192 waiting, #2237; #2231 waiting | #1233, #1255, #1522 |
| #1524 Harden the Pages and Worker perimeter and verify secret separation | blocked | #2217 waiting, #2237; #2221 waiting, #2237; #2226 waiting, #2237; #2229 waiting, #2237 | #1281, #1282, #1283, #1519 |
| #1525 Publish private R2 artifacts only after verifying current-attempt byt… | blocked | #2154 waiting | #1253, #1520, #1522 |
| #1526 Restore a consistent run across the ledger, R2 and pending Cloudflare… | blocked | #2154 waiting | #1522, #1523, #1525 |
| #1527 Measure delivery and cost per financial result with privacy-safe tele… | blocked | #2211 waiting, #2237 | #1281, #1282, #1522, #1523 |
| #1528 Rebuild and replay an approved quant image without external registries | blocked | #2154 waiting | #1240, #1286, #1521, #1525, #1526 |
| #1536 Quarantine financial uploads and reconcile ledger exceptions before a… | blocked | #2142 draft, red | #100, #1253, #1515, #1520, #1525 |
| #1537 Enforce source permissions throughout calculation, AI, export and wit… | blocked | #2220 green, #2237 | #100, #1252, #1253, #1266, #1515 |
| #1541 Reconcile the 400 research entries with the versioned model register… | blocked | #2141 draft, green; #2142 draft, red; #2235 draft, waiting | #328, #1255, #1280 |
| #1542 Persist model definitions and turn approved templates into reproducib… | blocked | #1972 waiting, #2237; #2200 draft, red; #2202 draft, red; #2213 draft, red; #2216 draft, red; #2219 draft, red; #2222 draft, red; #2225 draft, waiting; #2227 draft, waiting | #99, #1522, #1537, #1541 |
| #1543 Monitor institutional model use and suspend claims when evidence expi… | blocked | #2132 waiting, #2237; #2146 waiting, #2237 | #1258, #1527, #1538, #1541 |
| #1545 Reconcile paper portfolios, risk attribution and rebalance proposals… | blocked | #1973 green, #2236 | #115, #1538, #1543, #1544 |
| #1548 Execute reproducible evaluations for all four model classes through t… | blocked | #1975 green, #2236; #2051 waiting, #2237 | #1237, #1238, #1258, #1269, #1522, #1523, #1538, #1547 |
| #1549 Let analysts configure, compare and reopen backtests from each model | blocked | #2051 waiting, #2237 | #103, #1230, #1259, #1260, #1292, #1529, #1530, #1548 |
| #1551 Carry independent sign-off, conditions and dissent through every down… | blocked | #2224 waiting | #98, #1295, #1517 |
| #1554 Schedule recurring reports and reconcile delivery after interruption… | blocked | #2142 draft, red; #2224 waiting | #108, #1233, #1522, #1523, #1552, #1553 |
| #1555 Turn applicable obligations into controls, evidence requests and reme… | blocked | #2142 draft, red; #2224 waiting | #1254, #1281, #1515, #1517, #1543, #1551 |
| #1559 Separate human forecast edits from corrections, scenarios and financi… | blocked | #1920 green; #2056 draft, red | #99, #1550, #1551 |
| #1560 Calculate drawable project funding and surface payment gaps before co… | blocked | #1865 red, #2236 | #154, #155, #156, #160, #1550 |
| #1561 Validate credit vintages, competing exits, dated recoveries and conce… | blocked | #1867 red, #2236 | #119, #121, #193, #1258, #1548 |
| #1562 Enforce funded positions, executable quotes and independent market re… | blocked | #1868 red, #2236 | #115, #163, #168, #174, #176, #1237, #1258, #1548 |
| #1563 Reconcile conversion rights, waterfall payments and fund performance… | blocked | #1920 green | #151, #1243, #1548 |
| #1564 Add independent valuation, macro and liquidity checks to the model fa… | blocked | #1920 green; #2062 draft, green | #1236, #1240, #1241, #1269, #1541, #1548 |
| #1569 Let project teams compare grant requirements and save a private short… | blocked | #2142 draft, red; #2224 waiting | #1253, #1529, #1567, #1568 |
| #1575 Let analysts review cited AI extraction, scenario suggestions and rep… | blocked | #2130 draft, red | #98, #99, #189, #191, #192, #1542, #1551, #1552 and 1 more |
| #1576 Reconcile entitlements, budgets and pilot invoices against accepted w… | blocked | #2047 draft, green | #1233, #1254, #1255, #1515, #1516, #1523, #1527 |
| #1579 Rehearse the entire institutional workflow and record a scoped releas… | blocked | #2220 green, #2237 | #1514, #1517, #1518, #1526, #1531, #1538, #1549, #1550 and 8 more |
| #1593 [GEFI-INT-01][P0] Isolated intelligence architecture and threat model | in-progress | #2133 green | none named |
| #1598 [GEFI-INT-06][P1] Commit-pinned repository and retrieval intelligence | in-progress | #2160 draft, green | none named |
| #1599 [GEFI-INT-07][P1] Historical failure and verified repair intelligence | in-progress | #2160 draft, green | none named |
| #1600 [GEFI-INT-08][P1] Financial scientific oracle and methodology library | in-progress | #2160 draft, green | none named |
| #1601 [GEFI-INT-09][P1] Local runtime and model qualification | in-progress | #2160 draft, green | none named |
| #1602 [GEFI-INT-10][P1] GeFi specialist engineering agents | in-progress | #2124 red; #2160 draft, green; #2165 draft, waiting | none named |
| #1603 [GEFI-INT-11][P1] Independent evaluation and controlled patch executi… | in-progress | #2160 draft, green | none named |
| #1604 [GEFI-INT-12][P2] Continual improvement and qualification rollback | in-progress | #2160 draft, green | none named |
| #1608 [GEFI-INT-01.04][P0] Cost limits, retention and emergency shutdown | in-progress | #2133 green | none named |
| #1610 [GEFI-INT-02.02][P0] Stable assertion IDs and test mapping | in-progress | #2133 green | none named |
| #1614 [GEFI-INT-03.01][P0] Trusted collector redirect and digest controls | in-progress | #2133 green | none named |
| #1616 [GEFI-INT-03.02][P0] Bounded archive and strict JSONL parser | in-progress | #2133 green | none named |
| #1630 [GEFI-INT-06.01][P1] Pinned file and symbol index | in-progress | #2129 green, #2236 | none named |
| #1634 [GEFI-INT-06.05][P1] Incremental revision invalidation | in-progress | #2129 green, #2236 | none named |
| #1636 [GEFI-INT-07.02][P1] Root-cause and repair receipts | in-progress | #2129 green, #2236 | none named |
| #1637 [GEFI-INT-07.03][P1] Regression replay and negative knowledge | in-progress | #2129 green, #2236 | none named |
| #1638 [GEFI-INT-07.04][P1] Engineering lesson retrieval | in-progress | #2129 green, #2236 | none named |
| #1651 [GEFI-INT-10.01][P1] Financial mathematics and corporate finance spec… | in-progress | #2124 red | #1640, #1650 |
| #1652 [GEFI-INT-10.02][P1] Quant, derivatives and econometrics specialist | in-progress | #2124 red | #1642, #1644 |
| #1653 [GEFI-INT-10.03][P1] Portfolio and risk specialist | in-progress | #2124 red | #1643 |
| #1654 [GEFI-INT-10.04][P1] Financial data and reporting specialist | in-progress | #2124 red | #1641, #1646 |
| #1655 [GEFI-INT-10.05][P1] Federation, security and platform specialist | in-progress | #2124 red | #1629, #1645 |
| #1659 [GEFI-INT-11.04][P1] L0–L5 scoring and regression gates | in-progress | #2129 green, #2236 | none named |
| #1661 [GEFI-INT-12.02][P2] Gap-driven curriculum and experience consolidati… | in-progress | #2129 green, #2236 | #1638 |
| #1663 [GEFI-INT-12.04][P2] Promotion, revocation and rollback | in-progress | #2129 green, #2236; #2133 green | none named |

## Issues without an open pull request

| Issue | State | Open dependencies |
|---|---|---|
| #99 [Claude Design 05] Create Scenario Studio for calculated and generated financial outcomes | blocked | none named |
| #101 [Claude Design 08] Build the capability matrix and scoped privacy/proof evidence inspector | blocked | none named |
| #106 [Claude Design 11] Consolidate marketplace discovery, evidence, licenses and publishing | blocked | none named |
| #108 [Claude Design 14] Design source-bound reports, risk views and honest export states | blocked | none named |
| #121 [Model 08] Mortgage Default & Prepay — implement and validate GF-M08 | in-progress | none named |
| #126 [Model 13] Trade Finance Doc AI — implement and validate GF-M13 | in-progress | none named |
| #139 [Model 26] Carve-Out Model — implement and validate GF-M26 | ready | none named |
| #140 [Model 27] Recapitalization — implement and validate GF-M27 | ready | none named |
| #162 [Model 50] Securitization Modeler — implement and validate GF-M50 | ready | none named |
| #165 [Model 53] Breakout Signal Engine — implement and validate GF-M53 | ready | none named |
| #166 [Model 54] Reversal Detector — implement and validate GF-M54 | ready | none named |
| #167 [Model 55] Global Macro Signal Engine — implement and validate GF-M55 | ready | none named |
| #168 [Model 56] Carry Trade Optimizer — implement and validate GF-M56 | ready | none named |
| #169 [Model 57] Statistical Arbitrage Engine — implement and validate GF-M57 | ready | none named |
| #170 [Model 58] Pairs Trading Engine — implement and validate GF-M58 | ready | none named |
| #171 [Model 59] Convertible Arbitrage Modeler — implement and validate GF-M59 | ready | none named |
| #176 [Model 64] Options Volatility Arbitrage Engine — implement and validate GF-M64 | ready | none named |
| #178 [Model 66] HFT Signal Research Engine — implement and validate GF-M66 | ready | none named |
| #180 [Model 68] Momentum Factor Screener — implement and validate GF-M68 | ready | none named |
| #185 [Model 73] RL Execution Agent — implement and validate GF-M73 | in-progress | none named |
| #187 [Model 75] Strategy Construction Engine — implement and validate GF-M75 | in-progress | none named |
| #193 [Model 81] CECL / IFRS 9 ECL Engine — implement and validate GF-M81 | ready | none named |
| #194 [Model 82] IRRBB / ALM Modeler — implement and validate GF-M82 | ready | none named |
| #963 Make affected container builds fail Platform / Required | ready | none named |
| #964 Diagnose and fix startup_failure on every pages-fork-cleanup.yml run | ready | none named |
| #965 Make fork Pages previews reach a terminal, source-bound status without a 2-hour runner wa… | ready | none named |
| #966 Put dependency, Cloudflare and playground checks under Platform / Required by applicabili… | ready | none named |
| #967 Report each CI lane's first failure and separate absent evidence from failed assertions | ready | none named |
| #968 Remove duplicate platform CI work after measured parity and a published baseline | ready | #963, #964, #966, #967 |
| #970 Pin non-native workflow actions, align toolchains, schedule advisory audits, tune retenti… | ready | none named |
| #971 Actions and CI audit (9 Dec 2026): tracker for merge gate, cleanup, reporting and release… | ready | #963, #964, #965, #966, #967, #968, #970 |
| #1213 Confirm the stricter CI evidence checks on hosted runs and decide the unique-test-title r… | blocked | none named |
| #1214 Select CI work from the whole push range and validate everything when the range is unknown | blocked | #966, #968 |
| #1219 API Worker `/health` reports healthy with the auth or compliance binding absent: add a pr… | blocked | none named |
| #1220 The `release` validation tier skips financial conformance and the container build: requir… | blocked | #1223 |
| #1222 Native evidence: hold job, resource and genuine readers to their producers' required case… | ready | none named |
| #1227 Coverage view: show experiment-versus-study disagreements in both directions | ready | none named |
| #1229 Enforce GF-M experiment report detail after a hosted comparison, and bind each experiment… | ready | none named |
| #1231 Identity and authorization regression tests: sign-in callback states, tenant switch, righ… | ready | none named |
| #1235 Weekly mutation check of CI's own critical assertions, on clean and warm caches | blocked | #1229 |
| #1241 Commit a versioned snapshot of the 169 synthetic catalogue cases as regression fixtures w… | ready | none named |
| #1243 GF-M35 waterfall tests missed rounding and precision faults; extend exact-reference cover… | ready | none named |
| #1251 Write the design-partner workflow-test protocol, pilot proposal template and results sche… | ready | #1233, #1255, #1284, #1294 |
| #1266 Record each run's input origin and as-of on the run path, and refuse unbound runs for mod… | blocked | #1252 |
| #1269 Register benchmark suites for the venture round pack and run each from one harness command | ready | none named |
| #1271 Replace the unconditional production refusal with checked start criteria and a durable st… | blocked | none named |
| #1283 Write reviewable infrastructure-as-code for the staging environment chosen in ADR-0002 | blocked | #1256, #1282, #1284 |
| #1287 Hold the P0 security gate review and record go or no-go before real customer financial da… | blocked | #966, #1286 |
| #1515 Record enforceable provider rights and procurement evidence for the first pilot | blocked | #1252, #1254, #1257, #1281 |
| #1516 Compare the venture pilot with a recurring cash review and set a paid continuation rule | blocked | #1251, #1254, #1255, #1258, #1270, #1294, #1295, #1515 |
| #1519 Prove Cloudflare storage and API parity against the PostgreSQL reference | ready | #1256, #1283 |
| #1520 Enforce institutional data location across Cloudflare processing and storage | blocked | #1254, #1256, #1257, #1281, #1519 |
| #1529 Simplify the workspace around financial questions and resume the exact pending task | blocked | #96, #112 |
| #1530 Bind metrics, draft changes and comparison decisions to the selected result | blocked | #96, #99, #103, #1259, #1260, #1292 |
| #1531 Test decision accuracy and accessibility against the 24 proposed product studies | blocked | #96, #112, #1230, #1251, #1292, #1295 |
| #1532 Teach financial decisions through worked cases and independent follow-up exercises | blocked | #1232, #1280, #1530, #1531 |
| #1533 Attach the correct model guide to every version, input and historical result | blocked | #1232, #1280, #1530, #1531 |
| #1534 Publish reproducible findings with searchable corrections and withdrawal history | blocked | #1232, #1532, #1533 |
| #1538 Build a dated input view that reproduces what an analyst could have known | blocked | #1237, #1238, #1266, #1537 |
| #1539 Reconcile a buyer-selected ERP connector and publish a versioned integration contract | blocked | #1251, #1257, #1536, #1537, #1538 |
| #1540 Compare data providers and developer builds on matched evidence with an appeal path | blocked | #106, #1234, #1255, #1538 |
| #1544 Qualify scenario generation and stress testing with explicit weights and tail limits | blocked | #99, #1530, #1542 |
| #1546 Admit external model contributions with ownership, maintenance and retirement evidence | blocked | #106, #1254, #1515, #1528, #1540, #1541, #1543 |
| #1547 Persist benchmark access and reserve the final holdout once per study | blocked | #1237, #1258, #1538 |
| #1550 Reconcile the 13-week cash forecast with runway and spendable cash by entity | blocked | #113, #144, #161, #1255, #1266, #1548 |
| #1552 Generate board, investment committee and risk reports from approved run evidence | blocked | #108, #190, #1295, #1525, #1541, #1551 |
| #1553 Issue recipient-specific report copies with selective disclosure and revocation | blocked | #1253, #1537, #1551, #1552 |
| #1556 Trace a financial error to every affected decision and issue reviewed corrections | blocked | #1253, #1282, #1543, #1552, #1553 |
| #1557 Export a bounded audit trail and verify sequence integrity for an authorized reviewer | blocked | #112, #1253, #1517, #1555 |
| #1558 Coordinate project handoffs, evidence questions and approval deadlines | blocked | #1517, #1529, #1551 |
| #1565 Have a second engineer reproduce the venture round pack from the exported evidence | blocked | #1258, #1270 |
| #1566 Enforce the permitted funding activities for each institution and market | blocked | #1254, #1255, #1257 |
| #1567 Import official grant notices and track changes, withdrawals and deadlines | blocked | #1252, #1257, #1538, #1566 |
| #1568 Calculate a dated project funding gap from authorized cash and runway runs | blocked | #1266, #1294, #1541, #1550, #1560, #1566 |
| #1570 Persist corporate research sponsorships and task bounties with reviewable terms | blocked | #1529, #1551, #1566 |
| #1571 Prepare a redacted grant application package for independent approval | blocked | #1295, #1551, #1552, #1553, #1569 |
| #1572 Track manual submissions, external receipts and funding decisions by revision | blocked | #1253, #1571 |
| #1573 Reconcile grant obligations, milestone evidence and post-award reports | blocked | #1253, #1551, #1552, #1553, #1572 |
| #1574 Constrain financial AI to permitted evidence and prove abstention on unsupported claims | blocked | #189, #191, #192, #1257, #1520, #1524, #1537, #1543 |
| #1577 Compare customer-controlled evidence with hosted replay without overstating assurance | blocked | #101, #1257, #1515, #1528, #1543 |
| #1578 Gate optional multi-institution data sharing on consent and measurable privacy evidence | blocked | #101, #102, #1257, #1537, #1577 |
| #1594 [GEFI-INT-02][P0] Versioned CI intelligence artifact sidecar | in-progress | none named |
| #1595 [GEFI-INT-03][P0] Trusted collector and secure ingestion | in-progress | none named |
| #1596 [GEFI-INT-04][P0] Intelligence metadata and research reconciliation | in-progress | none named |
| #1597 [GEFI-INT-05][P0] Independent admission and signed local releases | in-progress | none named |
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
| #1631 [GEFI-INT-06.02][P1] Dependency and API graph | in-progress | none named |
| #1632 [GEFI-INT-06.03][P1] Database and migration mapping | in-progress | none named |
| #1633 [GEFI-INT-06.04][P1] Hybrid retrieval and context benchmark | in-progress | none named |
| #1635 [GEFI-INT-07.01][P1] Historical failure fingerprints | in-progress | none named |
| #1639 [GEFI-INT-08.01][P1] Exact monetary arithmetic and unit contracts | in-progress | #1232 |
| #1640 [GEFI-INT-08.02][P1] Corporate valuation and working capital oracles | in-progress | none named |
| #1641 [GEFI-INT-08.03][P1] Debt waterfalls and accounting invariants | in-progress | none named |
| #1642 [GEFI-INT-08.04][P1] Derivatives pricing and calibration oracles | in-progress | none named |
| #1643 [GEFI-INT-08.05][P1] Portfolio optimization and risk fixtures | in-progress | none named |
| #1644 [GEFI-INT-08.06][P1] Point-in-time econometrics and backtesting | in-progress | #1245 |
| #1645 [GEFI-INT-08.07][P1] Federated privacy and secure aggregation fixtures | in-progress | none named |
| #1646 [GEFI-INT-08.08][P1] Institutional report reproducibility and governance | in-progress | none named |
| #1647 [GEFI-INT-09.01][P1] Local runtime abstraction and hardware discovery | in-progress | none named |
| #1648 [GEFI-INT-09.02][P1] Rights-aware model registry | in-progress | none named |
| #1649 [GEFI-INT-09.03][P1] Memory and inference budget calculator | in-progress | none named |
| #1650 [GEFI-INT-09.04][P1] Fixed-budget model qualification | in-progress | none named |
| #1656 [GEFI-INT-11.01][P1] Isolated execution and capability broker | in-progress | #1629, #1647 |
| #1657 [GEFI-INT-11.02][P1] Restricted held-out fixture custody | in-progress | none named |
| #1658 [GEFI-INT-11.03][P1] Independent patch receipts and human PR approval | in-progress | none named |
| #1660 [GEFI-INT-12.01][P2] Longitudinal paired evaluation | in-progress | none named |
| #1662 [GEFI-INT-12.03][P2] Controlled adaptation experiment design | in-progress | none named |

A pull request is matched to an issue by its title or by a line that starts with a word such as "Refs". A dependency is an open issue on a line that speaks of depending, blocking or waiting. Both can miss a case. An issue closes only when each of its criteria is met on `main`.
