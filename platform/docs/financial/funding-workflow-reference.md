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

- An application names the digest of one funding-gap calculation (#1568). Export recomputes that digest from the output it is given. That shows the file has not changed since its digest was made. It does not show that GeFi made the calculation, so the reviewer has to check the amounts against the source runs.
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
- Meeting an obligation records no payment. Spending and receipts stay in the merged award reconciliation (#1573).

## Not done

- No storage, route or UI. `funding-brief.ts` still keeps drafts in the browser tab.
- Permitted funding activities depend on #1254, which is unanswered.
- Caller-supplied times, grants and notices are trusted here. A service must supply them.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/funding-workflow.test.ts src/domain/funding-lifecycle.test.ts
```

## Stored applications

`apps/api/src/funding-records.ts` keeps each application as one append-only history in `domain_funding_records` (migration 0048). It stores the package and its funding-gap calculation, the notice check, the review, the export, the manual submission records and the award obligations. No route calls it, so no user can reach it yet.

- **Rules:** the service applies the reference functions above. The database repeats the ones a direct writer could skip: the order of the history, an independent reviewer, an approved package and the reviewed notice before an export, an export before a stated submission, and nothing after a withdrawal or a deletion. It cannot check who a direct writer claims to be.
- **People:** the server sets the actor and the time. Reading needs `runs:read` and `evidence:read`; writing adds `evidence:write`; reviewing needs `results:review` instead. No new permission was added.
- **Review:** a reviewer can read the whole package, the notice and the calculation first. The approval covers the notice facts on record at that moment, so a changed deadline, ceiling or state needs a new review. One reviewer's refusal stands until that person approves or a new package is prepared.
- **Source evidence:** an export needs both cash results behind the gap calculation to have an approved review at that moment, by the rules of the cash service. A later rejection, or a reviewer who loses access, stops the next export. The service does not recompute the gap itself; a route needs a gap record written by the server first.
- **Obligations:** newly accepted terms need a new set of obligations, with its own evidence and review. Until then the old set is marked as not current.
- **Shortlist:** lists the project's applications and their stages, for people who can read that project. It does not rank them. One damaged history is named as unavailable and does not hide the others. An application id belongs to its project.
- **Deletion:** the only permitted change to a row is `gefi_operator` clearing `record`. The digests, people, times and audit events stay. After that the application cannot be read, exported or continued. The job that clears content must take the organization's write lock, so that no write is in progress. Nothing here decides when deletion is due.

`scripts/test-funding-records.sh` runs the tests as the restricted application role, restarts PostgreSQL and reads the records back. The cash approvals in that test are inserted rows, not the result of real cash runs.
