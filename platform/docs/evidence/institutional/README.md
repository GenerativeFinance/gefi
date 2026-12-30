# Evidence for the institutional workflows, 27 December 2026

What was tried for each workflow, what happened, and what an owner still has to decide. All people, companies, funders, rules and amounts are made up. Nothing was sent, paid or deployed. This is not a certification and not the independent review that closing an issue needs.

- **Commit:** `839db2ba1`, the top of an open stack of pull requests (#2212 to #2278). Most of it is not on main yet.
- **Where:** local PostgreSQL 16, Node 22, Chromium, the real web relay and the real API. People sign in with fixture tokens, not a real login.
- **Browser checks do not run in hosted CI** (#1230). The database suites do.

## Results on that commit

| Browser check in `apps/web/scripts` | Result |
|---|---|
| `dataset-setup-browser-check.mjs` | passed |
| `dataset-uploads-browser-check.mjs` | passed |
| `cash-data-browser-check.mjs` | passed |
| `institutional-reports-browser-check.mjs` | passed |
| `funding-records-browser-check.mjs` | passed |
| `grant-shortlist-browser-check.mjs` | passed |
| `award-accounts-browser-check.mjs` | passed |
| `sponsored-work-browser-check.mjs` | passed, on the commit that adds the page |
| `project-questions-browser-check.mjs` | passed, on the commit that adds the questions |
| `control-register-browser-check.mjs` | passed |
| `audit-exports-browser-check.mjs` | passed |
| `access-control-browser-check.mjs` | passed |
| `institutional-rehearsal-browser-check.mjs` | passed, 23 steps, [record](rehearsal-2026-12-27.json) |

| Database suite, as the restricted application role | Cases passed |
|---|---|
| `scripts/test-dataset-uploads.sh` | 9 + 6 + 1 |
| `scripts/test-institutional-reports.sh` (reports, schedules, access changes, cash files, dataset terms, withheld figures, funding gaps, grants, journey, restores) | 22 + 1 + 10 + 7 + 7 + 7 + 7 + 5 + 7 + 15 + 2 |
| `scripts/test-funding-records.sh` | 15 + 1 + 4 + 8 |
| `scripts/test-control-records.sh` | 9 + 1 + 4 |
| `scripts/test-audit-exports.sh` | 7 + 1 |
| `scripts/test-row-level-security.sh` (every table, then every route as every kind of person) | 22 + 219 |

`scripts/test-persistence.sh` also passed. It holds the access, member and project administration suites, which run as a superuser and so do not test row-level security.

These two scripts ran one commit later, after a fix to two tests: the number of protected tables was out of date, and the longest governance case had too little time on a busy runner. Hosted CI had failed on both (#2252, #2258). Two privacy suites (`test-privacy-ledger.sh`, `test-privacy-mechanism.sh`) did not run here.

## The whole case

One institution goes from its own file to its exit, and its people do every step on a page. The exit package and the database restore are an operator's commands.

File and terms → comparison with the books → second person accepts → permission for a cash model → plan and challenger → two reviewers each → report → correction → funding need → application → obligation, evidence request and test → audit export → a reviewer leaves → the file is withdrawn → exit package → restore.

| Tried | Answer |
|---|---|
| Decide on one's own request | "Someone with permission to review results has to decide." |
| Send figures from the institution's own file to someone else | "The data behind this report may be used inside the project but not passed on." |
| Make a funder's file from the same data | "The data behind a cash result may be used here but not passed to a funder" |
| A removed reviewer reads the report on a page that was open | "You are no longer a member of this organization." |
| Read the result or the rows after the withdrawal | 403 and 410. The report, the calculation and the application no longer show the figure |

After the restore, nothing that had ended came back, the control register read the same, and the auditor's saved export still matched. No row of a second institution changed.

Not measured: cost for each workflow (#1523), a real person's time, and wrong decisions by people. No thresholds are registered, so the rehearsal decides no release (#1579).

## Each workflow

### Dataset terms, files and dated views (#1536, #1538)

- **Pages:** `/data/setup`, `/data/uploads`
- **Permission tests:**
  - "resumes an interrupted upload, reconciles it, and lets only a second person make it selectable"
  - "asks for the right again at every step, so a revoked or expired right stops later access"
  - "lets the project's manager say who may send files, and nobody else"
  - "ends the right to send with the access it rests on, and does not bring it back"
  - "follows new terms and a withdrawn file at once when it says what may be done"
- **Owner decides:** retention periods, after counsel's review (#1257). Who carries out a deletion (#85).
- **Missing:** workbooks, a timer that expires files, a scanner in an isolated job (#1521).

### Files for a cash model, plan and challenger (#1537)

- **Page:** `/data/cash-plan`
- **Permission tests:**
  - "calculates nothing until a second person has allowed the file, and one person cannot do both"
  - "lets only somebody other than the file's sender decide, whoever asked"
  - "ends the use at once, withholds every result, and does not bring back what ended when files are allowed again"
- **Owner decides:** nothing new.
- **Missing:** no service reads the amounts from the file. A person types them in.

### Reports, corrections, schedules and copies (#1551 to #1554, #1556)

- **Pages:** `/reports/institutional`, `/reports`
- **Permission tests:**
  - "releases a report only after the panel approves, with every figure taken from the stored run"
  - "gives one named reader only the approved figures, and tells nobody else that the copy exists"
  - "stops at download time for a lapsed reviewer, a former member, a revoked copy and a withdrawn report"
- **Owner decides:** whether a report must also look at a rejection in another review of the same run. A funding package does, a report does not.
- **Missing:** nothing runs the schedule sweep on a timer (#1521). Only cash results have a report.

### Figures that stop together (#1537)

- **Test:** `withheld-figures.test.ts` asks every route that shows a figure, across reports, results, exports and funding.
  - "withholds every figure while the model is recalled"
  - "withholds every figure once the permission has expired"
  - "withholds every figure for good when the provider withdraws the data"
  - "stops everything that leaves the project, or that rests on the review, when a reviewer leaves"
- **Owner decides:** may results from an institution's own data be passed on? Until then no report copy or funding file can be made from them (#1257).
- **Missing:** a file that a person saved earlier cannot be called back. Pages name who has one.

### Funding need, grants and applications (#1568, #1569, #1571, #1572)

- **Page:** `/funding/applications`
- **Permission tests:**
  - "keeps the preparer, the reviewer, outsiders and the other organization apart"
  - "stops the export when the calculation, the notice, the reviewer or the package changes"
  - "stops reading a gap when a review, the source bytes or the data right changes"
  - "compares ways to close a gap from its stored figures, and shows them only while the gap may be shown"
  - "keeps the list from other projects and institutions, and refuses writes that skip the service"
- **Owner decides:** the home jurisdiction and counsel's review before a real funder is accepted (#1254). Whether a notice read 7 days ago still counts as current.
- **Missing:** nothing reads a funder's website or submits anything. Interest is typed in, not calculated from a rate.

### Award money and reports (#1573)

- **Page:** `/funding/awards`
- **Permission tests:**
  - "names what is left of each award before a day, for the opening balance of a funding need"
  - "splits one cost between awards but never charges it twice, and books one transfer once"
  - "keeps an approved report for its known recipient when an invoice is corrected, and asks for a new review"
  - "keeps the books from others, and refuses writes that skip the service"
- **Owner decides:** nothing new. Real funders wait for #1254.
- **Missing:** the service does not refuse a funding need that keeps apart less than the award books say. The page fills the amount in.

### Sponsorships and bounties (#1570)

- **Page:** `/funding/sponsored`
- **Permission tests:**
  - "shows an offer only to the people it names"
  - "gives an exclusive task to one of two claims at the same time, and a competition to both"
  - "answers somebody who lost access with nothing, and lets the sponsor go on without them"
  - "refuses writes that skip the service, and keeps other institutions out"
- **Owner decides:** nothing new. Real sponsors and payments wait for #1254.
- **Missing:** the handed-in file is not kept in GeFi, only its digest. No notifications.

### Questions about a result or an application (#1558)

- **Pages:** `/reviews/cash`, `/funding/applications`
- **Permission tests:**
  - "keeps an approval of a cash result back until somebody else answers the question about an assumption"
  - "stops an application until a question is answered, and asks it again of a corrected version with both amounts"
  - "lists open questions by due date without their text, and drops them when the person or the data loses access"
  - "answers only people with a part in the project, and takes only questions that can be answered"
  - "keeps the record: a changed row stops the approval, and nobody rewrites, skips or forges a step"
- **Owner decides:** an approved destination for messages outside the page.
- **Missing:** questions about controls and backtests. Questions about reports are on the report page.

### Control register (#1555)

- **Page:** `/governance/controls`
- **Permission tests:**
  - "turns a failed test into a case that closes only after an independent retest"
  - "shows a restricted auditor only the granted entities and stops when the grant ends"
  - "asks a person for evidence by a day, takes the answer from the file, and waits again when it is taken back"
  - "gives each reader a file of exactly what they may see, and records that it was made"
- **Owner decides:** the companies, activities and territories in scope, after counsel's review (#1254). Until then only made-up obligations are accepted.
- **Missing:** reminders.

### Audit exports (#1557)

- **Page:** `/admin/activity/exports`
- **Permission tests:**
  - "asks for the grant again at every page and records each refused attempt"
  - "lets only an owner or admin decide, never for themselves, and shows an auditor only their own"
  - "keeps a protected record out, and closes an export that already contained it"
  - "limits an auditor to one project, and leaves out what names no project or another one"
- **Owner decides:** an approved destination for a monitoring feed.
- **Missing:** a read-only auditor role. Any member can be given this access.

### Temporary access, role changes and removal (#1517)

- **Page:** `/admin/access`
- **Permission tests:**
  - "lets nobody in alone, and opens the project once another owner or admin approves"
  - "takes the right to send data with it when it ends or runs out"
  - "makes the confirmed change once, keeps the receipt, and closes everything it named"
  - "asks again when the access changed after the trial"
- **Owner decides:** the identity provider, and with it the mapping of groups to roles.
- **Missing:** sign-in through an institution's own provider.

## Not covered by any row

- Hosted sign-in, a hosted database and production settings.
- The walkthroughs at 1440, 1024 and 320 px and at 200% zoom that several issues ask for. The checks use 1280 and 390 px.
- A person outside this work who repeats it.

## Repeat it

Each browser check names its fixture server and commands in its first lines. For the whole case, from `apps/api`:

```sh
REPORT_FIXTURE_DATABASE_URL=postgres://…/rehearsal_test REHEARSAL_PG_BIN=/usr/lib/postgresql/16/bin TEST_REPORT_PYTHON=/abs/python3 \
  node_modules/.bin/tsx ../web/scripts/institutional-rehearsal-fixture-server.mts 4406
```

Then, from `apps/web`, with the web app built and started with `API_INTERNAL_URL=http://127.0.0.1:4406`:

```sh
WEB_TEST_URL=http://127.0.0.1:3000 FIXTURE_URL=http://127.0.0.1:4406 node scripts/institutional-rehearsal-browser-check.mjs
```
