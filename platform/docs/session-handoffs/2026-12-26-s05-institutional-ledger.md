# Institutional platform ledger, 26 December 2026

Restartable record for the 49 issues of the institutional services assignment. No issue is closed. Closing needs a merge, green required checks and an independent review.

All data in this work is synthetic. No application was submitted, no funder contacted, and nothing was deployed.

## Open stack, in merge order

Each PR contains the ones above it. Use merge commits. They include main `586c28843`.

**Hosted checks, 27 December.** On the heads before these, the image scan was the only failure. #2167, now on main, fixes it. The checks of the heads below had not run yet when this was written.

| PR | Head | Migration | What it adds |
|---|---|---|---|
| #2164 | `edbd04b0e` | 0065 to 0068 | Joins #2126, #2131, #2135 and #2137 (funding, reports, schedules, control register) to main |
| #2170 | `247df8317` | 0069 | Stored upload quarantine (#1536) |
| #2173 | `6f9da1af9` | 0070 | Bounded audit exports (#1557) |
| #2177 | `8c43d849a` | 0071 | Funding gaps calculated from approved cash results (#1568) |
| #2179 | `6b7f81fa0` | 0072 | Dated CSV uploads and stored dated views (#1538) |
| #2184 | `a555f5df2` | none | Journey from an uploaded file to an audit export and the exit (#1579), with two fixes to the exit export |
| #2186 | `68eee519c` | 0073 | Temporary project access that a second owner or admin approves (#1517) |
| #2187 | `8a046d98d` | 0074 | A trial run and a receipt for each change of a person's access (#1517) |

**27 December, second part.** #2201 joins these eight PRs with main in one branch. The screens stand on it, in this order. None of them has a migration.

| PR | Screen | Issues |
|---|---|---|
| #2205 | `/data/uploads`: send, check, second-person admission, withdrawal, dated views | #1536, #1538 |
| #2212 | `/admin/access`: temporary access, a trial and a receipt for each change | #1517 |
| #2214 | `/funding/applications`: funding gap, application, review, file, award duties | #1568 to #1573 |
| #2215 | `/governance/controls`: control register | #1555 |
| #2218 | `/admin/activity/exports`: audit exports with a file check | #1557 |
| #2220 | The rehearsal in the browser, and figures that leave with the data (below) | #1579, #1537 |
| #2240 | `/data/cash-plan`: ask to use accepted files in a cash model, a second person decides, end it, and calculate a scenario. It has migration 0080 | #1536, #1537 |
| #2245 | `/data/setup`: who may send files, a dataset, and its terms. No migration | #1536, #1537 |
| #2252 | None. The withheld-figures matrix across reports, results, exports and funding | #1537, #1579 |
| #2256 | `/reports`: get a report's saved files and check them | #1552, #1557 |
| #2258 | `/admin/access`: ending a person's access also ends their right to send data | #1517 |
| #2270 | `/funding/applications`: calls for grants compared with the project's facts and its gap, private shortlist, saved searches. It has migration 0081 | #1569 |
| #2275 | `/funding/awards`: award terms, receipts, costs split between awards, reviewed reports and their files. It has migration 0082 | #1573 |
| #2277 | `/governance/controls`: requests for evidence with a person and a day, all evidence in order, and the register as a file. It has migration 0083 | #1555 |
| #2278 | The rehearsal with funding and governance, and [the evidence for each workflow](../evidence/institutional/README.md) | #1579 |
| #2283 | `/funding/sponsored`: offers from a brief, claims, work for a stored version, independent decisions, disputes and documents about money. It has migration 0084 | #1570 |
| #2286 | `/funding/applications`: a grant, a credit and new shares compared against a stored gap. It has migration 0085 | #1568 |
| #2287 | `/reviews/cash` and `/funding/applications`: questions about one version that stop its approval, with a list for the person asked. It has migration 0086 | #1558 |
| #2289 | `/data/setup`: what the terms allow for each accepted file, and what stops the rest | #1537 |
| #2291 | `/admin/activity/exports`: access to the audit history of one project only | #1557 |
| #PRNUM | `/funding/applications`: a funding need keeps apart the money left from awards | #1568, #1573 |

**Files for a cash model.** Before, only an operator could allow a file, in the database, and a model's first run had no page. Now a person with `models:write` asks, and a person with `results:review` who neither asked nor sent a file decides within 7 days. Either kind of person can end it at once. When a later file replaces an earlier one, results made with the earlier file stay readable while that file is still permitted. Ending the permission, withdrawing a file or recalling the model still withholds them, and a new approval does not bring back what an end withheld. The rehearsal now does every step on a page, except the exit package and the restore, which are operator commands.

Not covered: the amounts of a calculation are entered by a person. No service reads them from the file or compares the two.

Numbers held by other open PRs: #2051 and #1972 use 0056 and 0057, #2130 uses 0058, #2111 uses 0060 and 0061, #2154 uses 0063 and 0064. The journal must stay in time order. If a lower number merges after this stack, its journal time must be moved later.

## Local results

The rows are the heads each suite last ran on. The last row is the current top of the stack, #2187, and includes every PR below it.

PostgreSQL 16 on an unprivileged user, Node 22. Hosted CI uses Node 24.

| Head | Suite | Result |
|---|---|---|
| `a9696619e` | funding, reports, schedules, journey, control register, with restarts and restores | 20, 42 and 12 pass |
| `1bdfae858` | uploads; dataset rights; cash runs with restore | 9, 22 and 34 pass |
| `701330b58` | audit exports | 8 pass |
| `8914b7e3e` | reports, schedules, funding gaps, journey, with restores; funding records and routes | 47 and 20 pass |
| `8914b7e3e` | row-level security and routes; schemas; API | 178, 953 and 833 pass |
| `c9919e080` | uploads and dated views; dataset rights; funding records | 15, 22 and 20 pass |
| `c9919e080` | row-level security and routes; schemas; API | 182, 962 and 833 pass |
| `3cad1f3f1` | funding records and routes; reports, schedules, journey, restore; API | 20, 42 and 847 pass |
| `74f7d55c0` | funding records, routes; reports, schedules, funding gaps, journey, restore; CI unit tests | 20, 55 and 2,362 pass |
| `f47bfc8b6` | temporary access; project, member and review suites; row-level security, routes, exit; API; reports and journey | 9, 31, 201, 847 and 55 pass |
| `8a046d98d` | access changes; temporary access; project and member suites; security, routes, exit; reports to restore; funding; API; CI unit tests | 7, 9, 27, 204, 55, 20, 847 and 2,370 pass |

## Defects found

**Funding gap.** A funding package carried its own funding-gap calculation. The export checked that the numbers matched their own digest and named approved runs. It did not check that the numbers came from those runs, so invented amounts passed. The routes in #2137 made this reachable. #2177 fixes it. Do not use the funding routes without #2177.

**Cleared uploads.** In #2170, once retention cleared one upload's records, listing and completing uploads failed for the whole project. #2179 fixes it.

**Recalled model.** After a model's cash policy was revoked, its report stopped, but a funding package on the same run could still be exported. #2164 and #2177 now use the cash service's rule. The #1579 rehearsal found it.

**Lost rejection.** A funding export ignored a cash rejection once its author had lost access. If another review of the same run was approved, removing the person who objected let the export through. #2164 now counts every rejection.

**Open question.** A report names one cash review. It does not look at a rejection in another review of the same run, while a funding package does. The owner should say which rule holds.

**Figures after a withdrawal.** When an institution withdrew its file, its report was stopped, but the report and the funding application still showed the amounts to people with access. The rehearsal in the browser found it. Both now withhold the amounts and say why. What was agreed with a funder stays, so award duties can still be recorded. If the first reviewer had left as well, the report named only the lost approval; it now names both reasons.

**Exit export.** Main now stops an exit at any unclassified table. This stack adds eight tables, and Git merged that without a conflict. Each PR now classifies its own tables.

## Issues

The rows below were checked against main `8741668db` on 27 December: #61, #83, #85, #1231, #1266, #1269, #1275, #1276, #1517, #1574, #1575 and #1576. The check read the code, the test names and the recorded results. It is not the independent review that closing needs.

### Identity and tenancy

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #61 | Sign-in, relay and refusals on main, on fixture providers. Tenant isolation and outage tests on main | Hosted sign-in needs the owner: OAuth settings, secrets and a relay deployment |
| #83 | Governance reviews on main: a stale scope, a failed or missing proof or evaluation and a wrong actor are refused (`governance.test.ts`). One review per evidence bundle (#1899) is on main too | Criterion 4: no deployment adapter is configured, so nothing has really been promoted. Owner decision, then an independent review |
| #1231 | Every sign-in state has a named test. Cases SR-01 to SR-04 cover stored cash, fund-cash and valuation runs. All on main | Check the dataset-rights part surface by surface, then an independent review |
| #1275 | **Closed** 27 December, with hosted results | None |
| #1276 | **Closed** 27 December, with hosted results | None |
| #1517 | The access review is on main, but the head of #1903 has one more commit. #2186 adds temporary access with a second approver. #2187 adds the trial run and receipt | The screen is in #2212. The identity connection and group mapping wait for the owner's choice of provider. The owner also decides whether making someone an owner or admin needs a second person |
| #1518 | Exit export on main. Freeze and restore check in #2154. The stack adds its tables and uploaded files | #2154 |

### Financial data

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #85 | Snapshots, corrections, lapsed rights and their recorded handling on main. #2170 blocks a snapshot whose file was withdrawn | The owner must say whether a declared input origin meets criterion 1 (proposed 14 December). Carrying out a deletion stays with an operator |
| #1252 | Register on main; #2123 open | Counsel reviews each source |
| #1253 | Tested rule in #2164 | No scheduled retention job (#1521). Counsel reviews the retention table |
| #1266 | Cash (#1435) and valuation (#1926) paths are on main with tests for every code criterion. #1926 still shows as open, but its head is in main | The owner's reading of #85, criterion 1. Then an independent review |
| #1536 | #2170 and #2179, CSV only | The screen is in #2205. Workbooks, an isolated job (#1521), a timer for expiry |
| #1537 | Rule in #2164. Enforced for calculation, reports, uploads, dated views, funding gaps, funding exports, and the figures shown in reports and funding applications. `/data/setup` says beforehand what may be done with a file (#2289) | Terms that name a recipient, a territory or a kind of total are a tested rule without a route. AI use stays off (#1574) |
| #1538 | #2179 stores views over admitted files | The screen is in #2205. No run reads a view yet; backtest inputs are in #2051 |
| #1539 | Offline reference in #2164 | A buyer has to choose the connector |
| #1540 | Tested rule on main | Stored profiles, study and appeals |
| #1515 | Rule in #2164 | Counsel and signed provider evidence |

### Reports and compliance

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #1551, #1552, #1553, #1556 | Stored, served and tested in #2164 | Independent review. Only cash results have a report path, not valuation or risk results |
| #1554 | #2164, with a sweep of due months | Nothing calls the sweep on a timer (#1521) |
| #1555 | #2164, synthetic obligations only | The screen is in #2215. Real obligations wait for #1254 |
| #1557 | #2173 | The screen is in #2218, and the limit to one project in #2291. An approved monitoring destination |
| #1558 | Tested rule on main. Questions with a deadline, their blockers and an inbox are stored and shown for reports (#2164), cash results and funding applications (#2287) | Other objects, such as controls and backtests. Messages outside the page need an approved destination |

### Funding and commercial

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #1566 | Tested rule on main. The service accepts only fictional funders | The home jurisdiction and counsel (#1254) |
| #1567 | Notice checks in #2164 | Import and change tracking of official notices |
| #1568 | #2177, with a screen in #2214. Fees, repayment, a debt limit and dilution are in #2286 | GF-M42 to GF-M44, after their models qualify (#154 to #156) |
| #1569, #1571, #1572 | Stored, served and tested in #2164 | The screen is in #2214. Independent review |
| #1573 | Award terms, receipts, costs, reports and files are stored, served and on a screen | Independent review. A funding need reads the unspent amount since #PRNUM |
| #1570 | Offers, claims, work, decisions, disputes and amounts are stored, served and on a screen | Independent review |
| #1576 | #2047: an offline reference on synthetic events. The API makes none of the entitlement checks | Start condition not met: no approved pilot or test billing. The owner confirms the billable unit (a job or an attempt) |
| #1233 | No PR runs the fixture | The owner names the component under test |

### AI, assurance and qualification

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #1574 | The gate, the operation list and 18 + 12 cases are on main. The gate is off and connected to no route or provider. #2140 is open | An approved provider and counsel (#1257). The case texts are ours, because the R25 set is not in the repository. Accuracy is not measured |
| #1575 | Rules for mapping, explanation, scenario and draft are on main, with no route. Storage is in #2130, which is open | #2130 needs main merged. Real suggestions wait on #1574 |
| #1577 | No open PR | Offline receipt check and a two-architecture run |
| #1578 | Synthetic part on main (#1948) | Federation is deferred by the owner (1257-6) |
| #1269 | On main. Session 06 checked every criterion on 25 December: all met except the agreed merge order, partly met | The owner accepts that row, then it can close |
| #1270 | #2156 and #2044 mention it | A human engineer outside the programme for the final reproduction |
| #1579 | #2184: own file, reports, funding, correction, audit export, exit and restore, a failed calculation, a request limit, a recalled model, shutdown and a second institution. The rehearsal in the browser adds a challenger run, a corrected version and a reviewer who leaves | Measured thresholds, a spending cap on a job, and the freeze from #2154 |

### Owner decisions and trackers

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #1254, #1255, #1257 | Every row is answered; #2064 and #2123 record the answers | See the next section |
| #1250 | Tracker | The day-15 comment is due on 29 December 2026 |
| #1251 | Protocol, template and schema on main | Design partners, counsel's review of the template, owner approval |
| #1516 | No open PR | Partner tests from #1251 |
| #1513 | Roadmap epic, 66 criteria | Its child issues |

## What the owner's answers still leave open

No new decision request is needed. #2064 lists these items, and none is answered here.

| Row | Missing |
|---|---|
| 1254-2 | Which jurisdiction is "home". It also fixes the production region (1256-5) |
| 1254-1 to 1254-6 | Counsel's review |
| 1255-2 | Counsel's review, the pilot fee, the private store, and the date the 12 closed months of the marketplace start |
| 1257-1 to 1257-6 | Counsel's review, and a review of each source's terms |

The platform treats each missing item as a refusal: only fictional funders, only synthetic obligations, only synthetic or public data.

## Next, in order

1. #2154 and other PRs that add tables must classify them for the exit export too.
2. Read the hosted checks of the eight PRs and fix what they find.
3. #1538: bind a stored view to a backtest once #2051 is on main.
4. #1579, after #2184: a spending cap on a job, measured thresholds, and the freeze from #2154.
5. #1257 (owner and counsel): may results from an institution's own uploaded data be passed on? Until then no report copy or funding package can be made from them.
6. #1567 and #1540.
