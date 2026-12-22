# Capital budgeting, fund returns and realised-risk successors

These Python entry points are candidates for model-owner review. Their tests use retained public synthetic inputs. The existing declarations, API dispatch and registered experiment outcomes continue to identify the original versions.

## GF-M41 capital budgeting 1.0.1

`gefi_quant.capital_budgeting_101.capital_budget` uses the original exact allocator and returns independent copies of each project's dependency list. The result reconciles selected commitments from the input against the reported commitment. If those agree, the residual checks selected commitments plus unused capital against the original budget. The residual is a signed integer string in minor units.

The seven-row reference profile `capital-budgeting-101-2026-12-15` uses the same cases as the earlier s04 profile. A regression compares the complete observations between versions, permitting only the version change. The zero residual remains at all valid fixture observations. A separate corruption test verifies that a one-cent discrepancy remains visible.

## GF-M40 fund performance 1.0.1

`gefi_quant.fund_performance_101.fund_performance` keeps the original gross/net validation, dated cash ledger and ACT/365F search. It independently reprices the two final decimal bracket endpoints against the dated cash ledger and chooses the endpoint with the smaller absolute residual.

For a unique result, `gross.irr.annualRate` and `net.irr.annualRate` are authoritative JSON decimal strings. The bracket endpoints and minor-unit NPV residual are decimal strings, and the residual is evaluated using the exported rate. If neither endpoint meets the residual bound, the rate is null and the state is inconclusive. Other undefined and unavailable states retain their original meanings. Consumers must preserve the string for calculations and can convert it for display. The existing float tolerance applies to the archived producer. A declaration and any new financial conformance registration require review of the string contract.

## GF-M70 realised evaluation 1.1.0

`gefi_quant.risk_parity_realised_110.risk_parity_realised` proposes `market.asOfDate` as the allocation date. Date-only observations must be strictly later. Before or on that date the producer refuses with `EVALUATION_NOT_AFTER_ALLOCATION` on `realisedReturns.dates`. The date choice and same-day rule are pending model-owner review.

The proposal, equal weight and constrained minimum variance each stop at their own first observation with zero or negative equity. A breached evaluation returns `capital_exhausted`, its observed return prefix, the breach date, and signed equity and nonnegative shortfall as exact fractions of initial capital. The cumulative return uses equity at the breach and the realised dispersion fields are null. This is a period-close evaluation without an intraperiod margin or liquidation model. Healthy evaluations retain the previous exact statistics.
