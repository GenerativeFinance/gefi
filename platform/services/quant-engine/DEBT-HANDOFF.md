# GF-M48 numerical handoff — debt-1.0.0

Refs #160. This is a partial, pure Python numerical component in
`gefi_quant.debt.debt_schedule`, stacked on the cash/runway/working-capital
components. It does not extend the shared service contract. Session 01 owns
API/persistence; Session 02 owns versioned registry/result contracts; Session 05
owns presentation. GF-M48 remains `not_run`; complete-workload assurance remains
`unsupported_complete_workload`. Covenants require lender definitions and are
explicitly `not_evaluated_definitions_required`.

## Supported contract

Every key in the hand fixtures is required; unknown keys fail. Money is canonical
signed int64 minor-unit strings; principal, fees and commitments are nonnegative.
Currency and decimal precision are explicit and inherited by every facility.
Annual rates use integer parts per million; money rounds half to even once per
facility per accrual period. No float enters cash or principal arithmetic.
Dates are real Gregorian dates. Periods are adjacent, one to 366 days, with at
most 120 periods and 20 uniquely prioritized facilities.

Supported day counts are ACT/360, ACT/365F and ACT/ACT_ISDA. The latter splits
actual days at calendar-year boundaries with the appropriate 365/366 denominator.
Start dates are included and end dates excluded. Named methods follow the
[OpenGamma Strata day-count definitions](https://strata.opengamma.io/day_counts/)
and [DayCounts reference](https://strata.opengamma.io/apidocs/com/opengamma/strata/basics/date/DayCounts.html).
Ambiguous ACT/ACT, 30/360 variants and missing rate observations fail.

Draw requests occur at period start, capped to commitment, with denied amounts
reported. No automatic revolver draw is inferred. Rates reset on their declared
effective date. The floor applies to the reference rate before adding the spread.
Negative resulting coupons need additional terms and fail. Principal after start
draws is the accrual basis through period end. Reset segments retain exact year
fractions. Undrawn fees use unused commitment on the declared day count; explicit
fixed fees are added separately.

Period operating cash is an aggregate available before debt service; this does
not establish intraperiod liquidity. All mandatory payments are processed in
facility priority, with fees, interest, then principal inside each facility.
Only afterwards is the explicit sweep percentage of cash above reserve allocated
in facility priority to facilities permitting prepayment. Maturity must coincide
with a boundary; its closing payment includes the entire remaining principal.
Scheduled principal above the outstanding balance is capped, not overpaid.

Interest and fees do not become principal. Closing negative cash and unpaid
amounts remain visible. Funding shortfall is unpaid mandatory service plus the
cash needed to reach reserve. Continuing after missed mandatory service is
blocked pending default/arrears clauses. The only supported prepayment-fee and
capitalization policies are explicit `none`; unsupported clauses fail rather
than becoming sample assumptions. Annualized accrual cost is an exact ratio
of current interest plus current fees to borrowed principal times year fraction;
it excludes old arrears and is undefined without borrowed principal.

## Integration

Results expose principal and cash residuals, rate segments, paid versus due
amounts, maturity concentration and undrawn capacity. Debt cash events use the
start date for draws and `endExclusive` for service settlement. A caller joining
them to cash projections must include those settlement dates in the cash horizon;
it must not silently drop the final boundary event or assign it to a different
monthly label. The startup adapter uses debt periods directly to preserve this
convention. Covenant headroom, automatic financing, discounting, taxes and
intraday liquidity are outside this slice.

## Executed evidence

The fixture file contains eleven independent, hand-reconciled examples: fixed
amortization, rate reset, negative reference/floor/spread, leap-year accrual,
priority sweep, capacity exhaustion, mandatory shortfall, maturity balloon,
undrawn/fixed fees and both half-even tie directions. `test_debt.py` adds exact
Fraction references, 100 seeded conservation cases, linked periods and invalid
contract cases. `debt-observed.json` records the actual complete observations,
source revision, Python environment and zero minor-unit tolerance. This evidence
does not measure forecast accuracy or complete GF-M48 acceptance. Integration
gates #81, #73 and #67 remain open requirements for the complete model.
