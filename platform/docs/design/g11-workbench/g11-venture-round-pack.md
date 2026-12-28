# G11 · Venture round pack

> Board specification for implementation (#1261). Written from the executed Northwind fixture and the merged request rules; not exported from a design canvas. The page is on `main` (#1294). "Checked and not checked" below says what was tested in a browser.

**Route:** `/venture-round-pack?project=<project id>` · **File:** `(workspace)/venture-round-pack/page.tsx`

**Decision:** the repository owner chose this as the first paid workflow on 23 December 2026 (#1255 part 1, first row). The persona, the public wording, the model display labels and the origin words were decided on 23 and 24 December 2026 (#1255 parts 1 and 3).

**Fixture:** "Fictional fixture" on every screen: Northwind Series A, project PRJ-014 Atlas Runway Plan. Every figure comes from [`data/northwind-vc.json`](data/northwind-vc.json), which was made by running GF-M32 and GF-M38. Tables marked "generated" come from [`data/g11-venture-round-pack.json`](data/g11-venture-round-pack.json). To change them, change the source or `apps/web/scripts/venture-round-pack-board.mjs` and run it with `--write`.

## The two questions

1. What pre-money can we offer and still reach our target return after later rounds dilute us?
2. Can this company reach its next round on the cash it has?

An analyst answers them. A partner reviews the pack. The page gives no advice to invest or pass, uses no comparables or market data, and does not call any result a fair value.

| Role | Can do here | API permission |
|---|---|---|
| Analyst | Enter inputs, calculate, send for review | project read and run creation |
| Reviewer | Read the pack and open the review | project read; the decision is #98 and #1264 |
| Project owner | Read the pack | project read |
| Anyone without a current grant | See an access message and no figures | none |

## Journey

1. Enter the round: `G11-S20`
2. See when dilution happens: `G11-S21`
3. Read the implied value: `G11-S22`
4. See how it changes with the exit multiple and the number of rounds: `G11-S23`
5. Compare cash with the next round: `G11-S24`
6. See how the model was checked: `G11-S25`
7. Send for review: `G11-S26`

## Every figure and its source

Generated. "You edit" is an input field; "Calculated" is output text. A value missing from the file reads "Not in the fixture file". On the real page the same fields come from the stored run's input and output.

<!-- generated:figures -->
| Screen | Field | Kind | Value | Path in `northwind-vc.json` | Hint |
|---|---|---|---|---|---|
| G11-S20 | Investment | You edit | USD 5,000,000.00 | `results.valuation.base.input.investmentMinor` | Amount offered in this round |
| G11-S20 | Exit metric (revenue) | You edit | USD 25,000,000.00 | `results.valuation.base.input.exitMetricMinor` | Your assumption for the exit year |
| G11-S20 | Exit multiple | You edit | 6× | `results.valuation.base.input.exitMultiplePpm` | Your assumption; no market data is read |
| G11-S20 | Net debt at exit | You edit | USD 1,500,000.00 | `results.valuation.base.input.exitNetDebtMinor` | Negative means net cash |
| G11-S20 | Valuation date | You edit | 2027-01-01 | `results.valuation.base.input.valuationDate` | Date of this round |
| G11-S20 | Exit date | You edit | 2032-12-31 | `results.valuation.base.input.exitDate` | Must follow every future round |
| G11-S20 | Target multiple | You edit | 10× | `results.valuation.base.input.target.valuePpm` | Fixed multiple; takes no day count |
| G11-S20 | First future round, date | You edit | 2028-07-01 | `results.valuation.base.input.dilutionRounds[0].date` | Also the next round in the runway panel |
| G11-S20 | First future round, dilution | You edit | 20% | `results.valuation.base.input.dilutionRounds[0].dilutionPpm` | Share sold in that round |
| G11-S20 | Second future round, date | You edit | 2030-01-01 | `results.valuation.base.input.dilutionRounds[1].date` | In date order |
| G11-S20 | Second future round, dilution | You edit | 15% | `results.valuation.base.input.dilutionRounds[1].dilutionPpm` | Share sold in that round |
| G11-S21 | Retained after the first round | Calculated | 80.0% (4/5) | `results.valuation.base.output.dilutionPath[0].retention` | GF-M32 |
| G11-S21 | Retained after the second round | Calculated | 68.0% (17/25) | `results.valuation.base.output.dilutionPath[1].retention` | GF-M32 |
| G11-S22 | Exit enterprise value | Calculated | USD 150,000,000.00 | `results.valuation.base.output.exitEnterpriseValueExactMinor` | Exit metric × exit multiple |
| G11-S22 | Exit equity value | Calculated | USD 148,500,000.00 | `results.valuation.base.output.exitEquityValueExactMinor` | Enterprise value less net debt, not below zero |
| G11-S22 | Implied post-money | Calculated | USD 10,098,000.00 | `results.valuation.base.output.impliedPostMoneyMinor` | GF-M32 |
| G11-S22 | Implied pre-money | Calculated | USD 5,098,000.00 | `results.valuation.base.output.impliedPreMoneyMinor` | Post-money less the investment |
| G11-S22 | Ownership needed now | Calculated | 49.5% (2500/5049) | `results.valuation.base.output.requiredCurrentOwnership` | Investment ÷ post-money |
| G11-S22 | Ownership needed at exit | Calculated | 33.7% (100/297) | `results.valuation.base.output.requiredExitOwnership` | After every future round |
| G11-S24 | Opening cash | You edit | USD 6,500,000.00 | `results.runway.base.input.cash.openingCashMinor` | Balance on the start date |
| G11-S24 | Monthly receipts, first month | You edit | USD 250,000.00 | `results.runway.base.input.cash.monthlyReceiptsMinor` | Collected after the delay you enter |
| G11-S24 | Monthly payments | You edit | USD 520,000.00 | `results.runway.base.input.cash.monthlyPaymentsMinor` | Paid at month end |
| G11-S24 | Monthly receipts growth | You edit | 2% | `results.runway.base.input.cash.growthPpm` | Per month |
| G11-S24 | Collection delay | You edit | 30 days | `results.runway.base.input.cash.collectionDelayDays` | Between earning and receiving cash |
| G11-S24 | First hire, start date | You edit | 2027-03-01 | `results.runway.base.input.hires[0].startDate` | Prorated in the starting month |
| G11-S24 | First hire, monthly cost | You edit | USD 15,000.00 | `results.runway.base.input.hires[0].monthlyCostMinor` | Paid at month end |
| G11-S24 | Second hire, start date | You edit | 2027-06-15 | `results.runway.base.input.hires[1].startDate` | Prorated in the starting month |
| G11-S24 | Second hire, monthly cost | You edit | USD 15,000.00 | `results.runway.base.input.hires[1].monthlyCostMinor` | Paid at month end |
| G11-S24 | Cash floor | You edit | USD 1,000,000.00 | `results.runway.base.input.cash.thresholdMinor` | The balance you want to stay above |
| G11-S24 | Static runway | Calculated | 24.1 months | `results.runway.comparison.staticRunway` | Leaves out growth, hiring and funding |
| G11-S24 | Zero-cash date | Calculated | Not reached | `results.runway.comparison.zeroCashCrossing` | Within the projected months only |
| G11-S24 | First date below the cash floor | Calculated | 2028-10-31 | `results.runway.comparison.thresholdCrossing` | GF-M38 |
| G11-S24 | Next round | You edit | 2028-07-01 | `results.runway.comparison.nextRoundDate` | The first future round above |
| G11-S24 | Projection ends before | Calculated | 2029-01-01 | `results.runway.comparison.horizonEndExclusive` | Nothing is known after this date |
| G11-S24 | Age of the cash balance | Calculated | 12 days | `results.runway.comparison.dataFreshness.ageDays` | Start date less the date you observed it |
<!-- /generated:figures -->

Money is shown in full to the cent. The two exit values are exact fractions of a cent: divide the numerator by the denominator, then round half to even, as GF-M32 does. Never print the numerator alone: it is the value only when the denominator is 1, as it is here. Ownership shows one decimal place, then the exact fraction. Rounding is for display only and is never fed back into a calculation.

## Screens

### G11-S20 · Value the round

- Above the first field: "No dataset: every input entered by you".
- Each field has a visible label, its unit, the words "You edit" and its hint. Hints and errors are tied to the field with `aria-describedby`.
- Target is a choice between a fixed multiple and an annual rate. The day count appears only for an annual rate, so the usual path cannot create the "fixed multiple with a day count" refusal. A copied or imported input still can.
- Future rounds are a list with "Add a round" and "Remove round, <date>". After removal, focus goes to the next round, or to "Add a round" if none is left.
- "Calculate" is always enabled. On an error the page keeps every input and moves focus to the summary, which links to the field.

### G11-S21 · Timeline

Valuation date, each dated round with the share retained after it, then exit. The drawing is spaced by date and has a table with the same three columns: date, event, retained. The table is the accessible version and is always present below the drawing.

### G11-S22 · Results

- In order: implied pre-money, implied post-money, ownership needed now, ownership needed at exit, then exit values.
- Beside the heading: model version, the run-record link (`/workspace/runs`, #1260), the origin label and the calculation state.
- Three chips stay separate. **Calculation** says calculated, undefined or refused. **Experiment** reads "Not run", because the model's output stamps `experimentStatus: "not_run"`. **Evidence** is the row in `G11-S25`. A calculated result never shows "Passed" on the strength of the reference study.

### G11-S23 · Range

Generated: implied pre-money, in the order the inputs are listed.

<!-- generated:grid -->
| Exit multiple | 0 future rounds | 1 future round | 2 future rounds | 3 future rounds |
|---|---|---|---|---|
| 4× | USD 4,850,000.00 | USD 2,880,000.00 | USD 1,698,000.00 | USD 1,028,200.00 |
| 6× | USD 9,850,000.00 | USD 6,880,000.00 | **USD 5,098,000.00** (base case) | USD 4,088,200.00 |
| 8× | USD 14,850,000.00 | USD 10,880,000.00 | USD 8,498,000.00 | USD 7,148,200.00 |
<!-- /generated:grid -->

- Each cell is its own run and links to its own run record. In the fixture that link reads "Fictional record · not a stored run".
- A cell without a run reads "Not run". Nothing is estimated between cells.
- The base case is ringed and also says "base case". Negative values keep their minus sign. An undefined cell prints its reason.
- The table is the only form. If a heat colour is added, it repeats the printed value.

### G11-S24 · Cash to the next round

The panel starts with a sentence, then the figures. For the fixture:

<!-- generated:runway -->
> Cash does not reach zero before the next round on 2028-07-01. It falls below your floor on 2028-10-31.
<!-- /generated:runway -->

Under it: "Payments and hiring costs are posted at month end, so cash can dip within a month." The panel says it compares two stored runs and is not a third calculation.

Use the first row that matches. A known zero-cash date is an answer even when the projection ends before the round.

| Order | Compare | Sentence |
|---|---|---|
| 1 | Zero-cash date before the round | "Cash reaches zero on <date>, before the next round on <date>." |
| 2 | Zero-cash date on the day of the round | `G11-S24.sameday` |
| 3 | Zero-cash date after the round | "Cash reaches zero on <date>, after the next round on <date>." |
| 4 | No zero-cash date, and the round is on or after the projection's end | `G11-S24.beyond` |
| 5 | No zero-cash date, and the round falls inside the projection | "Cash does not reach zero before the next round on <date>." |

If the balance also falls below the cash floor, a second sentence gives that date. "Static runway" keeps its name, with the note that it leaves out growth, hiring and funding, because it can differ from the dated result.

### G11-S25 · Reference check

One row in the style of `G11-S05`, linked to `/models/vc-method-valuation`. This is a real repository study on synthetic inputs, so it is not labelled fictional.

<!-- generated:reference -->
| Label | Study | Outcome | Counts | Origin |
|---|---|---|---|---|
| GeFi reference check | `vc-valuation-2026-12-04` | passed | 24 reference checks, 15 executions | Synthetic fixture |
<!-- /generated:reference -->

Below it: "This checks the arithmetic on example cases. It does not check your inputs or forecast a return."

### G11-S26 · Send for review

Shows the review state and one link. Sending needs a current valuation run and a current runway run. The page does not record approvals. Before both runs exist the panel reads "Calculate both parts before sending for review." (`G11-S26.notready`). A run made later has its own reviews and never takes over earlier ones.

The provenance strip from `G11-S15` closes every screen that shows figures.

## Refusals

Generated from the fixture's refusal cases. A refusal is an answer, not a page error: it names the rule, keeps every input and moves focus to the field that needs a change.

<!-- generated:refusals -->
| State ID | Rule | Code | Run status | Message | Still shown | Focus goes to | Message source |
|---|---|---|---|---|---|---|---|
| `G11-S22.fullfuturedilution` | Full future dilution: no ownership remains after the last round. | `full_future_dilution` | inconclusive | The investor retains no ownership after the final round. Implied valuation and required ownership are undefined. | No value is shown | the round that sells everything | vc-valuation-refusals.ts |
| `G11-S22.ownershipabove100` | Ownership above 100%: the investment exceeds the implied post-money. | `infeasible_ownership_above_one` | blocked | The investment requires more than 100% ownership. The calculated values are retained for diagnosis. | Pre-money USD −3,878,000.00; ownership needed now 445.6% (2500/561) | investment | vc-valuation-refusals.ts |
| `G11-S22.dilutionafterexit` | Dilution after exit: rounds must fall between the valuation date and the exit date. | `DILUTION_DATE_ORDER` | failed | All future dilution rounds must occur before exit. This case produced no valuation. | No value is shown | the round after exit | vc-valuation-refusals.ts |
| `G11-S22.fixedmultiplewithdaycount` | Fixed multiple with a day count: a multiple target takes no day count. | `TARGET_TERMS_REQUIRED` | failed | A fixed multiple target cannot specify a day-count convention. This case produced no valuation. | No value is shown | target | vc-valuation-refusals.ts |
| `G11-S22.annualtargetpartyear` | An annual target needs whole 365-day years between valuation and exit. | `WHOLE_365_DAY_YEARS_REQUIRED` | failed | An annual target needs a whole number of 365-day years between the valuation and exit dates. This case produced no valuation. | No value is shown | exit date | round-pack-results.ts |
| `G11-S22.zeroexitequity` | Zero exit equity: net debt at exit is at least the exit enterprise value. | `no_exit_equity` | inconclusive | Net debt at exit is at least the exit enterprise value, so nothing is left for shareholders. Valuation and ownership are undefined. | No value is shown | net debt at exit | round-pack-results.ts |
| `G11-S22.toomanyrounds` | Too many rounds: at most 50 future rounds. | `DILUTION_LIMIT` | failed | There are more future rounds than the model accepts. This case produced no valuation. | No value is shown | the last round added | round-pack-results.ts |
| `G11-S24.futuredatedinput` | Future-dated runway input: the source observation is after the start date. | `FUTURE_OBSERVATION` | failed | The cash balance is dated after the start date. This case produced no runway. | No value is shown | observation date | round-pack-results.ts |
| `G11-S24.staleinputblocked` | Stale runway input, block policy: the observation is older than the permitted age. | `STALE_INPUT` | failed | The cash balance is older than the age you allow. This case produced no runway. | No value is shown | observation date | round-pack-results.ts |
| `G11-S24.staleinputwarned` | Stale runway input, warn policy: the run is kept with a stale-observation warning. | `stale_source_observation` | passed | The cash balance is older than the age you allow. The runway is shown with this warning because you chose to continue. | The runway panel, with the warning first | observation date | round-pack-view.tsx |
<!-- /generated:refusals -->

## Other states

<!-- generated:states -->
| State ID | State | Shown when | Message | Main action |
|---|---|---|---|---|
| `G11-S20.empty` | Nothing entered | first visit | Enter the round to see a value. No example figures are filled in for you. | Enter the investment |
| `G11-S20.changed` | Inputs changed | an input differs from the calculated run | These results are from before your last change. | Calculate again |
| `G11-S20.reopened` | Earlier run reopened | opened from a run record | You are viewing a stored run. Its inputs cannot be edited. | Copy these inputs to a new round |
| `G11-S22.computed` | Calculated | file state `computed`, feasible | The figures above, with the model version and run record. | Open the run record |
| `G11-S22.loading` | Calculating | request in flight | Calculating the round. | Stop waiting |
| `G11-S22.failedrun` | Failed run kept | run status `failed` | The run failed: <recorded reason>. Your inputs are kept. | Open the run record |
| `G11-S22.unavailable` | Unavailable | no answer from the service | The model service did not answer; nothing is shown in its place. Your inputs are kept. | Try the same request again |
| `G11-S23.notrun` | Cell not run | no run id for the cell | Not run | Run this cell |
| `G11-S24.datesdiffer` | Dates differ | the two runs date the next round differently | These two runs use different dates for the next round, so they are not compared. | Use the round date from the valuation |
| `G11-S24.sameday` | Same day | zero-cash date equals the next round | Cash runs out on the day of the next round. This page does not say whether that is enough. | Review the payment dates |
| `G11-S24.beyond` | Round after the projection | no zero-cash date, and the next round on or after the projection's end | The projection ends before the next round, so it cannot say whether cash lasts. | Lengthen the projection |
| `G11-S26.notready` | Cannot send yet | a result is missing, refused or out of date | Calculate both parts before sending for review. | Go to the part that needs work |
| `G11-S20.noaccess` | No current access | project not in the session's grants | You do not have access to this project now. No figures are shown. | Ask a project owner |
| `G11-S20.signin` | Session ended | service answers 401 | Your session has ended. Sign in to continue. | Sign in again |
<!-- /generated:states -->

## Layout and access

| Width | Inputs and results | Range | Cash panel |
|---|---|---|---|
| 1440 px | inputs left, results right, results stay in view | full table | sentence, then figures beside the dates |
| 1024 px | inputs, then results | full table | sentence, then figures |
| 390 px | one column; results follow "Calculate" | table in a labelled region that scrolls sideways, first column fixed and narrower than half the region | one column |
| 320 px, and 1280 px at four-times zoom | as 390 px | as 390 px | as 390 px |

- Only the range table may scroll sideways. Its last column can be scrolled clear of the fixed one.
- One `h1`; an `h2` for each screen above. Tab order follows the inputs, then "Calculate", results, range, cash panel, review.
- After "Calculate", a `role="status"` message announces the pre-money or the refusal rule, and focus moves to the results heading.
- Focus ring #B3AAFF, 2 px. Targets are at least 24 by 24 px, and buttons 44 px high.
- Dates use one unambiguous format and state no time zone, because the model works in calendar dates.

## Acceptance tests for #1294

1. **Success path.** Enter the fixture's inputs with the keyboard only and calculate. Every figure equals the table above, and each result links to its own run id.
2. **Failure and recovery.** Set the second round after the exit date: the refusal names the rule, every input is kept and focus goes to that round. Correct the date and calculate: a new run id, with the refused run still readable.
3. Each refusal case in the fixture reaches its state, with the listed run status.
4. Leave one range cell without a run: it reads "Not run", and no value is shown for it.
5. Change an input after calculating: `G11-S20.changed` appears and the old figures are marked, not updated.
6. Date the next round differently in the two runs: `G11-S24.datesdiffer`, with no sentence about reaching the round.
7. Time out the request: `G11-S22.unavailable`. Trying again reuses the same request key and creates one run.
8. Repeat 1 and 2 at 1440, 1024, 390 and 320 px.

## Gaps for other issues

| Gap | Effect here | Owner |
|---|---|---|
| Whether cash that ends on the round date is enough depends on the order of payments that day | `G11-S24.sameday` makes no claim | model owner decision, noted in `data/README.md` |
| Origin words | results read "Synthetic fixture" for this fixture only; a real run in a project reads "First-party run" | #1255 part 3 |

## Checked and not checked

- **Checked by test:** `src/lib/m8/venture-round-pack-board.test.mjs` resolves every path again, recalculates the headline values from the inputs without the model, and confirms the data and tables are current. `python3 evaluation/northwind_vc_fixture.py --check` reproduces the fixture.
- **Checked by hand (23 Dec 2026):** the brief's closing "must not appear" list against this file and its data. No category appears. Currency and percentage figures here are traced through `data/DIGESTS.sha256`.
- **Tested in a browser:** `apps/web/scripts/venture-round-pack-browser-check.mjs` goes from the inputs to an approved, exported result against the real owner API and PostgreSQL. It reaches `G11-S22.dilutionafterexit` and `unavailable`, `G11-S20.changed` and `reopened`, `G11-S24.datesdiffer` and `reaches`, and the access states. No CI job starts that service for browser checks yet, so a person has to run it.
- **Not reached by that check:** the other refusals in the table above. A test compares their messages with the page.
