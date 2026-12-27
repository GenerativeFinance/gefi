# Institutional platform ledger, 26 December 2026

Restartable record for the 49 issues of the institutional services assignment. No issue is closed. Closing needs a merge, green required checks and an independent review.

All data in this work is synthetic. No application was submitted, no funder contacted, and nothing was deployed.

## Open stack, in merge order

Each PR contains the ones above it. Use merge commits. On 27 December all hosted checks of #2177 passed on `8914b7e3e`, and the required check of #2164 on `a9696619e`. The heads above are newer: they include main `8741668db`, and their hosted checks have not run yet.

| PR | Head | Migration | What it adds |
|---|---|---|---|
| #2164 | `918106a64` | 0065 to 0068 | Joins #2126, #2131, #2135 and #2137 (funding, reports, schedules, control register) to main |
| #2170 | `d61139634` | 0069 | Stored upload quarantine (#1536) |
| #2173 | `e2037ae1b` | 0070 | Bounded audit exports (#1557) |
| #2177 | `cbca60584` | 0071 | Funding gaps calculated from approved cash results (#1568) |
| #2179 | `95d20ec49` | 0072 | Dated CSV uploads and stored dated views (#1538) |
| #2184 | `d4bec68c8` | none | Journey from an uploaded file to an audit export and the exit (#1579), with two fixes to the exit export |

Numbers held by other open PRs: #2051 and #1972 use 0056 and 0057, #2130 uses 0058, #2111 uses 0060 and 0061, #2154 uses 0063 and 0064. The journal must stay in time order. If a lower number merges after this stack, its journal time must be moved later.

## Local results

Every suite below was run again on the new heads and passes. Row-level security, routes and the exit export are 197 cases on the last head.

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

## Defects found

**Funding gap.** A funding package carried its own funding-gap calculation. The export checked that the numbers matched their own digest and named approved runs. It did not check that the numbers came from those runs, so invented amounts passed. The routes in #2137 made this reachable. #2177 fixes it. Do not use the funding routes without #2177.

**Cleared uploads.** In #2170, once retention cleared one upload's records, listing and completing uploads failed for the whole project. #2179 fixes it.

**Exit export.** Main now stops an exit at any unclassified table. This stack adds eight tables, and Git merged that without a conflict. Each PR now classifies its own tables.

## Issues

"Not audited" means the PRs were matched by their references only. Their criteria have not been checked one by one.

### Identity and tenancy

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #61 | On main; no open PR names it | Not audited |
| #83 | #1899 open | Not audited |
| #1231 | #2145, #2151 open | Not audited |
| #1275 | Hash chain on main; #2113, #2148, #2151 open | Not audited |
| #1276 | Projects, members, invitations and grants on main; #2134, #2143, #2148 open | Not audited |
| #1517 | Access review in #1903 | Not audited |
| #1518 | Exit export on main; freeze and restore check in #2154. The stack adds its tables and uploaded files | Not audited |

### Financial data

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #85 | Snapshots, policies and lapses on main | Not audited. #2170 blocks a snapshot whose file was withdrawn |
| #1252 | Register on main; #2123 open | Counsel reviews each source |
| #1253 | Tested rule in #2164 | No scheduled retention job (#1521). Counsel reviews the retention table |
| #1266 | On main; #1926 open | Not audited |
| #1536 | #2170 and #2179, CSV only | Workbooks, an isolated job (#1521), a timer for expiry |
| #1537 | Rule in #2164. Enforced for calculation, reports, uploads, dated views, funding gaps and funding exports | AI use and the remaining export paths |
| #1538 | #2179 stores views over admitted files | No run reads a view yet; backtest inputs are in #2051 |
| #1539 | Offline reference in #2164 | A buyer has to choose the connector |
| #1540 | Tested rule on main | Stored profiles, study and appeals |
| #1515 | Rule in #2164 | Counsel and signed provider evidence |

### Reports and compliance

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #1551, #1552, #1553, #1556 | Stored, served and tested in #2164 | Independent review. Only cash results have a report path, not valuation or risk results |
| #1554 | #2164, with a sweep of due months | Nothing calls the sweep on a timer (#1521) |
| #1555 | #2164, synthetic obligations only | Real obligations wait for #1254 |
| #1557 | #2173 | An approved monitoring destination, a project limit, a screen |
| #1558 | Tested rule on main; report questions in #2164 | Stored handoffs and deadlines |

### Funding and commercial

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #1566 | Tested rule on main. The service accepts only fictional funders | The home jurisdiction and counsel (#1254) |
| #1567 | Notice checks in #2164 | Import and change tracking of official notices |
| #1568 | #2177 | Fees, repayment, debt limits and dilution; GF-M42 to GF-M44 |
| #1569, #1571, #1572, #1573 | Stored, served and tested in #2164 | Independent review and a screen |
| #1570 | Tested rule in #2164 | Stored sponsorships and bounties |
| #1576 | #2047 open, synthetic invoice | Not audited |
| #1233 | No PR runs the fixture | The owner names the component under test |

### AI, assurance and qualification

| Issue | Where it stands | Next step or blocker |
|---|---|---|
| #1574 | #2140 open | Not audited |
| #1575 | #2130 open, conflicts with main | Not audited |
| #1577 | No open PR | Offline receipt check and a two-architecture run |
| #1578 | Synthetic part on main (#1948) | Federation is deferred by the owner (1257-6) |
| #1269 | No open PR names it | Not audited |
| #1270 | #2156 and #2044 mention it | A human engineer outside the programme for the final reproduction |
| #1579 | Journey test in #2164; #1914 open | Upload, backtest, audit export and tenant exit are not in one rehearsal yet |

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
2. Read the hosted checks of the five PRs and fix what they find.
3. #1538: bind a stored view to a backtest once #2051 is on main.
4. #1579, after #2184: a backtest or challenger, a failed job, a cap breach, a recalled model, rollback, and the freeze from #2154.
5. #1257 (owner and counsel): may results from an institution's own uploaded data be passed on? Until then no report copy or funding package can be made from them.
6. #1537 on AI use, then #1558, #1567, #1570 and #1540.
7. Audit the issues marked "Not audited" criterion by criterion.
