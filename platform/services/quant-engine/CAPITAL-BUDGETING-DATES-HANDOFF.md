# GF-M41 slice 3 handoff — capital-budgeting-dates-1.0.0

Refs #153. `gefi_quant.capital_budgeting_dates.capital_budgeting_dates` adds
dated cash flows, explicit discount-date conventions and valuation residuals
against declared known NPVs. It calls Session 03's `capital-budgeting-1.0.0`
unchanged; `capital-budgeting-sensitivity-1.0.0` is not touched. GF-M41 stays
`not_run`.

Input: the slice-1 config with `projects[].cashFlows` replaced by
`datedCashFlows` (1–64 `{date, amountMinor}` rows, any order, same-day rows
allowed, dates on or after `valuationDate`) and `referenceNpvMinor` (`null` or an
exact `{numerator, denominator}` known NPV), plus `requestedAssurance`.
`proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`.

Decision rules:
- Same-date rows are netted exactly. Each date's offset `d` days is located on the
  slice-1 grid `valuationDate + k*periodDays`; `fractionalPeriods = d/periodDays`
  is reported exactly with the day shifts. Delayed starts and gaps become explicit
  zero observations; dates are never snapped silently.
- `startOfPeriod` moves each flow back to the grid date on or before it,
  `endOfPeriod` forward to the one on or after it. Each mapping is a full slice-1
  `capital_budget` run (NPV, PI, payback, all IRRs, exact selection, committed and
  unused capital). On-grid flows give identical runs.
- Actual-day fractional compounding `sum C_d (1+r)^(-d/periodDays)` (ACT/365F
  XNPV style when `periodDays` is 365) is irrational off the grid and is never
  computed or rounded. Since `(1+r)^(-x)` is monotone in x for every r > -1,
  each term lies between its two bucket values, giving an exact certified bracket
  (`exact` when the width is zero, else `certified_bracket`).
- Valuation residual = computed minus reference. On an exact value: `exact_match`,
  `matches_first_flow_discounted_one_period` (reference equals NPV/(1+r), the
  spreadsheet NPV() date convention) or `residual_nonzero`. On a bracket:
  `reference_within_actual_day_bracket` / `reference_outside_actual_day_bracket`
  with residuals to both bounds. No residual threshold is assumed.
- Convention comparison reports NPV rank changes and whether the selected set
  differs between the two bucket conventions. Agreement of the two bucket runs
  does not certify the actual-day value or selection.

Units: integer minor units with exact ratios, PPM rate per explicit period,
calendar days, exact fractional periods, grid period index, competition ranks.
Invalid inputs: `DATED_FLOW_LIMIT`, `FLOW_BEFORE_VALUATION_DATE`,
`DATED_HORIZON_LIMIT` (end-of-period index above 12), `REFERENCE_NPV`,
`AMOUNT_RANGE` (netted sums), `DATE_RANGE`, `INPUT_FIELDS`, `INVALID_DATE`,
`INVALID_AMOUNT`, plus every slice-1 code.

Not claimed: no actual-day NPV point value, no actual-day IRR or payback, and no
actual-day selection (only the two bucket selections). Calendar-month or 30/360
grids, taxes, currency conversion and nominal/real restatement of dated flows are
not handled here. Known NPVs are caller-declared, not verified sources. No
universal ranking rule, predictive or investment utility. Complete-workload proof
is unsupported. Gates #81 (contracts), #73 (result schema/evidence) and #67 (CI
tiers) remain open.

Evidence: `tests/test_capital_budgeting_dates.py` collects 11 methods with hand
references: delayed start with netting and known NPV 0; off-grid bracket [0, 100]
containing an independent 50-digit Decimal ACT/365F value (~48.94); a convention
flip of ranking and selection; mixed-sign bracket [-100, 100] with both bucket
NPVs 0; negative-rate direction; spreadsheet residual 100/11. The unrecorded
reference study `capital-budgeting-dates-2026-12-04` has 8 cases; receipts are
for the integrator. Full quant suite observed with pytest: 961 passed (340
subtests) before, 972 passed (352 subtests) after.
