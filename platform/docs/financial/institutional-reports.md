# Stored institutional reports

Issues: #1551 (review and dissent), #1552 (board, committee and risk reports), #1553 (disclosure to named readers), #1556 (errors and corrections) and #1558 (questions).
Synthetic data only. Counsel review of the data policy is still outstanding (#1257).

## What it does

1. A project member builds a report from one approved cash run. The request names the run and the panel, never a figure.
2. At least two people who prepared neither the report nor the run decide on that exact version. Dissent, conditions and changed decisions stay with it.
3. A member prepares a copy for one named reader. A panel reviewer who is neither its preparer nor its reader approves the exact copy.
4. The reader opens it without gaining access to the project. Each opening is recorded, and so is each refusal. A repeated request with the same key counts as one opening, and the audit log records each time the file was handed over.
5. A person who can review results may record an error in a run. Every report, copy and funding application that uses it stops at once. Someone else must lift the hold. Both need a role that reviews results.
6. A corrected version keeps the earlier one, lists exact differences, ends the earlier copies and asks each reader who opened one to confirm the notice.
   A confirmation answers one event. A later error or correction, or opening the copy again, needs a new one. The same figures can go to a new panel, for example when a reviewer has left.
7. Anyone who prepares or reviews reports can ask a question about a version or one figure. An important question stops approval and release
   until the person asked, who cannot be the one who asked it, answers it with evidence. A corrected version asks it again.

`packages/db/tests/institutional-journey.test.ts` runs one institution's whole case on stored records (#1513): run, report, copy, funding application, error,
correction, submission record, award, withdrawal of the data and a database restore. Every step, funding included, goes through the HTTP routes. GeFi stores
no dated 13-week run either, so the test sets the days inside each month.

The same case also covers (#1579):

- the institution's own ledger file: quarantine, check, admission by a second person, a run on that snapshot, a reviewed report, and withdrawal of the file;
- an audit export to an auditor, checked against the stored events and on its own;
- the exit package from the original and from the restored database, with the same rows and digests;
- a calculation that fails: it stays a recorded failure, cannot be reviewed, and the same request never turns into a success;
- a person's request limit: the refused request leaves no row, and reading still works;
- a recalled model: no new run, no report, no funding package. Lifting the recall brings back the same report;
- calculation switched off and on again, with every row unchanged;
- a second institution where the same three people work. After the whole case each of its rows is the same as before.

**Recall is an operator's step.** An operator sets `revoked_at` on the model's cash policies in the database. There is no route or screen for it, and it leaves no
audit event. A revoked model activation does not stop cash runs. **Calculation is switched off for a whole server**, not for one institution, and reports go with it.
The request limit counts requests. The spending cap (#1523) covers queued jobs, and a cash run is not one, so no spending cap was rehearsed here.

**Own data stays inside.** The source register does not let results from a member's own file be passed on. So a report on such a run can be released in the project, but no copy and no funding package leaves. Only [#1257](https://github.com/GenerativeFinance/gefi/issues/1257) can change that. The copies and the funding package in this case use a repository-owned fixture source.

**Not enforced.** No service compares the opening cash of a run with the closing cash of the file it names. The test does.

## Month-end reports (#1554)

A schedule names the audience, reviewers, readers, their figures, the due time and time zone, holidays and the oldest data allowed. Every change is a new version.

- A person issues each month from an approved run that covers it. The database allows one report per schedule and month.
- A month that is early, paused, stale or not covered by the run is refused and leaves nothing behind. A missed month needs an explicit late issue.
- Each reader's copy is prepared and approved separately. One refused reader stops nobody else. "Opened" needs a recorded opening.
- A reader taken off the schedule can no longer open the copies they got through it, and gets no new ones.
- A correction is a new version of the same month's report, and needs new copies.
- `POST .../report-schedules/:scheduleId/due-periods` sweeps the due months. A month is issued only when exactly one approved, unheld run covers it. Two
  approved scenarios, no approved run, or a missed month are left to a person, and the answer says which. Each month has its own transaction and derived key,
  so a retried or concurrent sweep issues it once.
- Nothing calls the sweep on a timer, and nothing is emailed. Session 01's queue outbox (#1522) is merged but has no caller in the running platform, and real
  dispatch waits on #1521 and hosting (#1256). Until a timer calls the sweep, #1554 is not complete.

Service: `apps/api/src/report-schedules.ts`. Rules: `packages/schemas/src/domain/report-schedules.ts`. Migration `0067_report_schedules.sql`.

Page: `/reports/institutional`. Service: `apps/api/src/institutional-reports.ts`. Storage: migration `0066_report_records.sql`.

## What is checked on every use

The run's bytes and digest, every figure, the run's own approval, dataset rights, the panel's current access, holds, withdrawal, the copy's approval, expiry,
the reader's membership and purpose. The stored history, and that of any recorded error, is hashed again before anything is shown.

Calculating with a dataset does not allow passing the result on. A copy needs the dataset policy to permit `marketplace_redistribution` of
`aggregate_metrics`, the same right that publishing a result's evidence needs. Without it the report stays inside its project.

A copy is refused when the shown figures would reveal a withheld one. The check includes what the same reader has, or can still open, from other copies of the
same run. The preparer is told which figure it is. It does not compare different runs, so a corrected run may show more than the first one did.

The database repeats the order of the history, the panel, expiry, rejection and error rules. It cannot check who a direct writer claims to be, or whether a
person still has access; the service does.

### When the right to the data ends

A report, a revision or a prepared copy shows amounts only while the policy its run was made under still holds. After a withdrawal, an ended
provider permission or a model recall, the report keeps its history, its reviewers and its reason, and every amount is replaced by
"The permission to use this data has ended". A funding application withholds its amounts in the same way. What was agreed with the funder stays,
so the award and its duties can still be recorded. A report that only waits for an approval keeps its amounts, because its reviewers need them.
Files a reader has already saved cannot be recalled.

## Limits

- Only cash runs feed a report, for at most 24 months. Valuation, portfolio and risk-model results have no path yet.
- Nothing is emailed. No report is issued on a timer: the due-month sweep runs only when somebody with write access asks for it.
- A file that was opened cannot be recalled. The notice records only that its reader confirmed it.
- A database restored from before a withdrawal does not know about that withdrawal. Recorded deletions and withdrawals must be applied again before it serves anyone (#1539).
- A question can only be asked about a report. Other work in a project has no question list yet.
- Nobody is notified outside the page. The list of open questions carries no question text or amount.
- A run with no dataset behind it has no provider terms to check, so its report can be shared. Publishing evidence follows the same rule.

## Run the checks

`scripts/test-institutional-reports.sh` starts and removes its own PostgreSQL. It needs the server binaries and an absolute `TEST_REPORT_PYTHON`.
`apps/web/scripts/institutional-reports-browser-check.mjs` runs the same journey in a browser.

`apps/web/scripts/institutional-rehearsal-browser-check.mjs` takes one synthetic institution through its whole case in a browser (#1579): upload,
comparison, second person, plan and challenger, reviews, report, corrected version, audit export, a reviewer who leaves, withdrawal, exit
package and restore, with a second institution that must not change. It writes `rehearsal.json` with each step's time, each refusal, the steps
that have no page and what was not measured. Its times are a script's, not a person's. It sets no threshold and makes no release decision.

## Checking saved files

`/reports/institutional` shows the SHA-256 of a report's files, and offers the files after it has checked them. A reader who opens their copy sees the SHA-256 of that copy, and the project sees the same one. Anyone can later check saved files on the page, without access and without asking the service. The check recomputes every file and draws the page and the table again from the figures. It proves that the files are the ones recorded. It does not prove that the report is still in force.

## Where a figure can be read, and when it is withheld

`packages/db/tests/withheld-figures.test.ts` makes one approved result and sends every request that restates it, before, during and after each cause. It searches each complete answer for every amount of the calculation.

| Cause | The result, its replays, review and export | Report page | Report files and copies | Funding need | Application |
|---|---|---|---|---|---|
| Data withdrawn, permission expired, or model recalled | refused | reason in place of each amount | refused | refused | amounts withheld, export refused |
| The reader's access ends or expires | refused | not found | not found | not found | not found |
| A reviewer leaves | result readable; review and reviewed export refused | "Not released", figures stay for the project | files stay for the project; a recipient's copy is refused | refused | export refused |

After a recall is lifted, or access returns, the same requests answer as before. A withdrawal is final for the results made before it.
