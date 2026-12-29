# Funding workflow reference

Offline reference for [#1570](https://github.com/GenerativeFinance/gefi/issues/1570), [#1571](https://github.com/GenerativeFinance/gefi/issues/1571), [#1572](https://github.com/GenerativeFinance/gefi/issues/1572) and the obligations in [#1573](https://github.com/GenerativeFinance/gefi/issues/1573). It never submits an application, contacts a funder, pays anyone or changes a project's cash. Every sponsor, notice and award in its tests is fictional.

The code is `funding-workflow.ts` and `funding-lifecycle.ts` in `platform/packages/schemas/src/domain/`. It continues from the [funding scope](funding-scope-reference.md) reference and the merged notice, eligibility and funding-gap references.

## Sponsorships and bounties

- They are separate types. Both state the rights, evaluation rules, reviewer, maintenance owner, withdrawal and dispute terms.
- Saving needs the digest of the preview and a project chosen by id. Fixtures cannot be imported.
- An exclusive task has one claimant. A competition has several, and at most one accepted submission.
- The reviewer is never the sponsor or a contributor. A rights dispute reopens an accepted submission.
- Requested, documented and received amounts are separate totals for each currency. Accepted work changes none of them.

## Application package

- The budget must equal the request and the match contribution.
- A recipient sees only permitted claims and attachments. Confidential lines are merged into one amount. A single confidential line is refused, because the merged amount would show it.
- An approval belongs to one package digest. Any change to a reviewed part invalidates it.
- The notice revision, state, deadline, currency and ceiling, the reviewer's grant, open conditions and project access are checked again at export.

## Source evidence

- An application names the digest of one funding-gap calculation (#1568). Export recomputes that digest from the output it is given. That only shows that the file agrees with its own digest. The stored service below also requires a gap that GeFi calculated itself.
- The calculation must be for the same project and currency, and both of its source runs must still be approved. A corrected run, or one whose approval was withdrawn, stops the export.
- `gapCoverage` compares the request with the gap. Money expected on or after the breach day leaves the whole gap open. It says nothing about whether an award is likely.
- The tests read the output of the Python calculation, and a Python test reproduces that file.

## Stages

| Stage | Meaning |
|---|---|
| Draft | An export check fails, a reviewer refused it, or the funder returned it. The detail names which. |
| Approved | Every export check passes now. A person may submit it. |
| Submitted | A person stated a submission. The detail says whether it has been checked. |
| Awarded | An award is recorded: conditional, confirmed or disputed. |
| Rejected | The funder declined it. |
| Withdrawn | Before or after submission. |

## Submissions

- A portal visit, an export, a stated submission and an independently checked acknowledgment are four different records.
- A resubmission is a separately reviewed package, linked to one that was returned. A second submission that names no earlier one is refused.
- A submission cannot be dated before its export. One dated after the notice deadline is accepted without a mark, because a funder may allow it.
- One award is recorded. A contradictory amount becomes a dispute for a reviewer, and the first documented amount stays.
- A receipt that contradicts an acknowledged one reopens the discrepancy. A late receipt is kept and does not revive a withdrawn application.

## After an award

- Each obligation cites a clause of the accepted terms. Every milestone in the submitted package needs one, due no later than the package promised.
- Each obligation names the time zone in which its due day ends.
- An obligation is met when all its evidence is present and its reviewer, who is not its owner, accepts it. Corrected or withdrawn evidence cancels that acceptance.
- Only a document from the funder moves a date or waives a duty. Accepted late evidence stays marked late, even if it is recorded again with an earlier day.
- Meeting an obligation records no payment. Spending and receipts have their own entries (below).

## Money under an award (#1573)

`/funding/awards` and `/v1/projects/:projectId/funding/awards/**`. Every entry is a new version in `domain_award_records` (migration 0082); nothing is overwritten.

- **Terms.** Someone copies the money terms from the accepted document: days, kinds of cost with budgets, and what is paid only at the end. The amount comes from the funder's recorded answer. New accepted terms stop the figures until they are entered again. A different amount is a dispute, and nothing counts until it is settled.
- **Receipts and costs.** Each names its document. A bank reference counts once, and so does an invoice. A cost can be split between awards up to the part an award may pay.
- **What stops counting.** A corrected invoice, a document that may no longer be used, a day or a kind of cost outside the terms, another currency. The page names each one.
- **Reports.** A report keeps the figures of its last day. A reviewer with no entry of their own in it approves or returns it. If an entry behind it changes, the report is out of date and gets no more files; the old version and the list of known recipients stay.
- **Files.** A file is made for one fictional recipient and names what was left out. It never names people of the project. Making it sends nothing.
- **Cash.** The page never adds an award to available cash. A funding need reads what was left of each award before the day its cash result starts (`GET …/funding/awards/unspent/:day`) and fills it in as cash that may not be spent, with the digest of the award books as its source. A person can change it, because the money may be in an account outside the cash result. An award whose figures do not count now is named, never taken as zero. The service does not check the entered amount against the books.
- One document is one cost, so an invoice with several kinds of cost needs one document for each.

## Stored sponsorships and bounties (#1570)

`/funding/sponsored` and `/v1/projects/:projectId/funding/sponsored/**`. Offers, steps and amounts are versions in `domain_sponsored_records` (migration 0084); nothing is overwritten.

- **Import.** A brief from the browser tab fills in the form. It names no real person or project, so the sponsor chooses those. The page shows exactly what would be saved and in which project. Saving needs the digest of that preview.
- **Who sees it.** Only the people an offer names. In a competition, a contributor sees how many others take part, and another person's work only once it is accepted. Project audit events do not name the offer.
- **Terms.** They can change while nobody has taken on the work and nothing was handed in. If two people save at once, the second keeps their text and sees what changed.
- **Claims.** The database lets one person hold an exclusive task. The sponsor can free it only when that person lost access, and access that comes back does not bring the claim back.
- **Work.** It names a model or dataset version stored in this project. The service takes that version's digest. Work cannot be accepted once the version is gone or different.
- **Decisions.** The reviewer decides once. A dispute needs another reviewer. A sponsor can replace a reviewer only after a conflict of interest, a dispute or lost access. If part of accepted work may belong to somebody else, it stops counting as accepted.
- **Amounts.** Asked for, promised in a document, and received with bank evidence are separate, for each currency. Accepted work changes none of them, approves no model and starts no service.
- **Limits.** A digest shows that a file did not change, not that its content is right. GeFi keeps no copy of the file. Nobody is told by email when a step is due.

## Not done

- The brief page still keeps its drafts in the browser tab.
- Permitted funding activities depend on #1254, which is unanswered.
- Caller-supplied times, grants and notices are trusted here. A service must supply them.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/funding-workflow.test.ts src/domain/funding-lifecycle.test.ts
```

## Stored applications

`apps/api/src/funding-records.ts` keeps each application as one append-only history in `domain_funding_records` (migration `0065_funding_records`). It stores the package and its funding-gap calculation, the notice check, the review, the export, the manual submission records and the award obligations. `funding-routes.ts` serves it.

- **Rules:** the service applies the reference functions above. The database repeats the ones a direct writer could skip: the order of the history, an independent reviewer, an approved package and the reviewed notice before an export, an export before a stated submission, and nothing after a withdrawal or a deletion. It cannot check who a direct writer claims to be.
- **People:** the server sets the actor and the time. Reading needs `runs:read` and `evidence:read`; writing adds `evidence:write`; reviewing needs `results:review` instead. No new permission was added.
- **Review:** a reviewer can read the whole package, the notice and the calculation first. The approval covers the notice facts on record at that moment, so a changed deadline, ceiling or state needs a new review. One reviewer's refusal stands until that person approves or a new package is prepared.
- **Source evidence:** an export needs both cash results behind the gap calculation to have an approved review at that moment, by the rules of the cash service. A later rejection, or a reviewer who loses access, stops the next export. The gap must also be one that GeFi calculated and stored, or the export stops with `gap_not_calculated_here`.
- **Obligations:** newly accepted terms need a new set of obligations, with its own evidence and review. Until then the old set is marked as not current.
- **Shortlist:** lists the project's applications and their stages, for people who can read that project. It does not rank them. One damaged history is named as unavailable and does not hide the others. An application id belongs to its project.
- **Deletion:** the only permitted change to a row is `gefi_operator` clearing `record`. The digests, people, times and audit events stay. After that the application cannot be read, exported or continued. The job that clears content must take the organization's write lock, so that no write is in progress. Nothing here decides when deletion is due.

`scripts/test-funding-records.sh` runs the tests as the restricted application role, restarts PostgreSQL and reads the records back. The cash approvals in that test are inserted rows, not the result of real cash runs.

## Stored funding gaps (#1568)

`apps/api/src/funding-gaps.ts` calculates a 13-week gap from two stored cash results and keeps it in `domain_funding_gaps` (migration `0071_funding_gaps`). The routes are `POST` and `GET /v1/projects/:projectId/funding/gaps` and `GET …/gaps/:gapId`.

- **What the caller gives:** the two run ids, the entity, the cutoff, the first day, the reserve, the restricted part of the opening balance with its source, the class of every one-off receipt, and up to 12 hypothetical contributions. The amounts and dates come only from the stored results.
- **What is refused:** a result that is not approved now, data from after the cutoff, data whose use is no longer permitted, an unclassified one-off receipt, runs of different scenarios, and a plan whose monthly totals differ.
- **Same day:** a result records days, not hours. Payments count before receipts of the same day.
- **Not counted:** restricted cash, and any grant, credit or equity that is not settled. They stay listed with a zero cash effect. Hypothetical contributions are separate cases and never change the base.
- **Reading** one gap calculates it again. A changed approval, source or data right stops it. The list shows digests, not amounts.
- `project-funding-gap.ts` returns the same output and digest as `gefi_quant.project_funding_gap`. The test compares both on the committed fixture, a real run and 300 generated schedules.

Limits:

- The restricted amount and the receipt classes are the caller's statements. A reviewer has to check them.
- With one run as both schedules, the monthly comparison only shows that the run agrees with itself. The answer says so in `planIsIndependent`.
- A contribution is one receipt without costs. The comparison below has the costs.
- Project, infrastructure and renewable cases (GF-M42 to GF-M44) are not supported.

### Questions about an application

An open important question stops the approval and the export file. See [the stored questions](control-audit-handoff-reference.md#stored-questions-1558).

### Ways to close a gap

`GET` and `POST …/gaps/:gapId/comparisons` compare up to 12 options against one stored gap and keep the result in `domain_financing_comparisons` (migration `0085_financing_comparisons`). The rules are in `financing-comparison.ts`. The gap, its figures and its digest do not change, and an application cites only the gap.

- **Terms.** A person types them in and names where they come from. Each option has an amount, the day it is paid out, the calendar days until it can be spent, and fees. A credit also has repayments, what is owed already and a debt limit. New shares have the number of shares before and after, and a limit.
- **Days.** What is due on a day counts before that day's other amounts, and the new money after them. Money that arrives on the day of the shortfall is therefore too late.
- **What stops an option.** Another currency or company (then no figures are given), arrival after the 91 days, a restricted grant, more debt or dilution than the limit, a repayment before the money arrives. Limits are compared exactly, before rounding.
- **What stays open.** A grant nobody awarded, a missing limit, repayments that do not cover the amount, and payments after the 91 days. The page names each one.
- **Reading** calculates the gap and the comparison again, so both disappear together when an approval or a data right ends.
- An option without costs gives the same balances as the calculation that is checked against Python. The parts with fees, repayments and dilution are checked with amounts worked out by hand, not by a second program.
- Interest is an amount from the term sheet. GeFi does not calculate it from a rate. Tax, share classes and covenants other than one debt limit are not covered.

`scripts/test-institutional-reports.sh` runs the tests with real cash runs.
