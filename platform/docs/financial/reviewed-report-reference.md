# Reviewed report reference

Offline reference for [#1551](https://github.com/GenerativeFinance/gefi/issues/1551), [#1552](https://github.com/GenerativeFinance/gefi/issues/1552) and [#1553](https://github.com/GenerativeFinance/gefi/issues/1553). It follows one result from several people's decisions, to a frozen report, to a copy made for one recipient. Nothing in the product calls it, and every record in its tests is fictional.

The code is `review-decisions.ts` and `reviewed-reports.ts` in `platform/packages/schemas/src/domain/`.

## Decisions

- A review binds the run, assumptions, evidence, attachments and scope by digest. Any change to them is a new review.
- The preparer, a conflicted reviewer, an expired or revoked grant, and a decision on another revision are refused. The refusal is kept in the history.
- Dissent stays with the result. The policy says whether it blocks use or travels with it.
- A condition is met only by the approved amount, on time. A different amount or a late event needs reassessment, and only the reviewer who set the condition can clear that, by deciding again.
- Revoking a reviewer stops new decisions. Their past decision stays.
- Reassignment is possible only before a decision, and copies no signature.

## Reports

- Every figure carries its source field, formula, run digest and caveats. `tables.csv` leaves out the formula and does not say whether the report is a draft; the page and `projection.json` do.
- The newest review of a run and its assumptions decides, whatever order the reviews arrive in.
- An unreviewed run, changed assumptions or a second currency keeps the report in draft, with the reasons listed.
- A section with a missing value shows the reason and no total. A total that would count a part twice is refused.
- `projection.json`, `tables.csv` and `report.html` come from the same frozen projection. `verifyPackage` reopens them with only the manifest digest recorded at issue, and draws the tables and page again to compare.
- An amount in a currency other than the report's is not printed. The row says which currency the source uses.
- `report.html` is one page with no script and nothing to load. Each note sits under its own figure, table headers repeat on every printed page, and a missing or withheld row is named. Sections with 2 to 24 amounts also get bars; the table before them is the full text alternative.
- Printing the page from Chromium gives a tagged PDF. The PDF itself is not in the package: its bytes depend on the browser and the time, so the manifest covers the page it was printed from.
- Text that a spreadsheet would run as a formula is neutralized.

## Recipient copies

- A copy is a new projection. A withheld row leaves only a count, and its section total is withheld too.
- Values with too few contributors are withheld even when the policy lists them.
- The entity's own figure needs no contributor count. A total cannot be called the entity's own when any of its parts has a count. A figure listed without its parts cannot be checked this way, so that label depends on whoever supplies it.
- A copy is refused when the shown sums give a withheld value away, or give the sum or difference of a group of people smaller than the minimum. The check covers declared components only. It adds people across figures, so a person counted in two of them counts twice.
- It does not cover what a recipient already knows, what copies of different runs reveal together, or what a sign reveals: a total of zero over amounts that cannot be negative shows that every part is zero.
- The caller names the figures the same recipient has from earlier copies, and the check counts them.
- `readCopy` trusts the files it is given. The caller checks them with `verifyPackage`.
- A second person approves the exact copy. Each read checks the recipient, purpose, expiry, revocation, source permission and both approvals again.
- Copies already downloaded are outside our control. `correctionRecipients` lists who needs a notice.

## Not done

- No workbook or deck. No job makes or stores the PDF, and no person has checked it with a screen reader.
- No stored definitions, reviews or grants, no route and no UI.
- Caller-supplied times and identities are trusted here. A service must supply both.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/review-decisions.test.ts src/domain/reviewed-reports.test.ts
```
