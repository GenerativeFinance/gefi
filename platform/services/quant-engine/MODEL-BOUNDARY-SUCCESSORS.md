# Capital budgeting, fund returns and realised-risk successors

The repository owner approved these three Python entry points on 22 December 2026 (#1246, #1247, #1248). Approval covers the model rules below. It does not add an API route or an experiment result: GF-M40, GF-M41 and GF-M70 experiments keep their registered status. Their tests use retained public synthetic inputs. The existing declarations, API dispatch and registered experiment outcomes continue to identify the original versions.

## GF-M41 capital budgeting 1.0.1

`gefi_quant.capital_budgeting_101.capital_budget` uses the original exact allocator and returns independent copies of each project's dependency list. The result reconciles selected commitments from the input against the reported commitment. If those agree, the residual checks selected commitments plus unused capital against the original budget. The residual is a signed integer string in minor units.

The seven-row reference profile `capital-budgeting-101-2026-12-15` uses the same cases as the earlier s04 profile. A regression compares the complete observations between versions, permitting only the version change. The zero residual remains at all valid fixture observations. A separate corruption test verifies that a one-cent discrepancy remains visible.

**Approved rules (#1246).** This module is the fix route; the 1.0.0 bytes stay unchanged. `capitalResidualMinor` stays as a real check. `capital_budgeting_dates` and `capital_budgeting_sensitivity` stay on `capital-budgeting-1.0.0`, which the shared list does not affect.

## GF-M40 fund performance 1.0.1

`gefi_quant.fund_performance_101.fund_performance` keeps the original gross/net validation, dated cash ledger and ACT/365F search. It independently reprices the two final decimal bracket endpoints against the dated cash ledger and chooses the endpoint with the smaller absolute residual.

For a unique result, `gross.irr.annualRate` and `net.irr.annualRate` are authoritative JSON decimal strings. The bracket endpoints and minor-unit NPV residual are decimal strings, and the residual is evaluated using the exported rate. If neither endpoint meets the residual bound, the rate is null and the state is inconclusive. Other undefined and unavailable states retain their original meanings. Consumers must preserve the string for calculations and can convert it for display.

**Approved rules (#1247).** The decimal string is authoritative. The 18 existing declarations that pin `dated_returns.py` stay on that solver; moving one is a separate model-version change.

**Contract for the 1.0.1 rate**

| Field of `gross.irr` and `net.irr` | JSON type | Meaning |
|---|---|---|
| `annualRate` | string, or null when not unique | Authoritative rate, ACT/365F, as a decimal ratio |
| `lowerAnnualRate`, `upperAnnualRate` | string | Final bracket; it contains `annualRate` |
| `npvResidualMinor` | string | Net present value at exactly `annualRate`, in minor units |

**Float tolerance review.** The financial conformance profile `fund-performance` compares float fields with an absolute tolerance of 1e-12. That setting measures agreement between two runs of 1.0.0, not the accuracy of its rate, and it stays unchanged for 1.0.0. It must not be carried over to 1.0.1: the rate, bracket and residual are strings, so a 1.0.1 profile compares them exactly and needs a tolerance of 0 for them.

**Declaration.** `declarations/fund-performance-1.0.1.json` carries this contract, with the Founder as accountable owner (named by the repository owner on 22 December 2026). It adds no API route and moves no dependent model. It pins `dated_returns.py` too, because 1.0.1 runs that solver before choosing the exported rate.

## GF-M70 realised evaluation 1.1.0

`gefi_quant.risk_parity_realised_110.risk_parity_realised` uses `market.asOfDate` as the allocation date. Date-only observations must be strictly later. Before or on that date the producer refuses with `EVALUATION_NOT_AFTER_ALLOCATION` on `realisedReturns.dates`.

The proposal, equal weight and constrained minimum variance each stop at their own first observation with zero or negative equity. A breached evaluation returns `capital_exhausted`, its observed return prefix, the breach date, and signed equity and nonnegative shortfall as exact fractions of initial capital. The cumulative return uses equity at the breach and the realised dispersion fields are null. This is a period-close evaluation without an intraperiod margin or liquidation model. Healthy evaluations retain the previous exact statistics.

**Approved rules (#1248).** `market.asOfDate` is the decision time, and a return dated on that day is refused. Equity of exactly zero is a breach. GF-M70 has no declaration or API run path; adding either is separate work.

## GF-M60 fixed-income relative value 1.0.1

`gefi_quant.fixed_income_arb_101.fixed_income_arb` runs version 1.0.0 and replaces only the spread and the convergence label. It calculates the spread from the exact supplied yields.

Version 1.0.0 subtracts two binary yields. In 80 of 315 cases where both yields moved by the same amount, it called the unchanged spread `non_convergence_widened`. In 238 of 315 cases where the spread met the target exactly, it did not report `converged`. Prices, amounts, risk figures and refusals were not affected, and version 1.0.1 returns the same ones.

**Not yet approved.** The rule needs the repository owner's review (#172). Version 1.0.0, its declaration and its results stay unchanged.

## GF-M59 convertible bond 1.0.1

`gefi_quant.convertible_arb_101.convertible_arb` keeps the method of version 1.0.0 and changes five things.

1. **Equal amounts.** Version 1.0.0 multiplies its way to each share price of the tree. When conversion is worth exactly the redemption amount or the call price, the last binary digit decides whether that amount is discounted as equity or as debt. For a five-year bond convertible at par, at a rate of 3%, a spread of 2% and 200 steps, this lowered the value of a single tree in 29 of the 51 volatilities from 0.10 to 0.60, by up to 0.23 per 100. The published value averages two trees, so about half of that remains. Version 1.0.1 takes each share price from its distance to the start and treats amounts that agree to 1e-12 as equal: the holder then converts, the issuer does not call and the holder does not put.
2. **Hedge.** `hedgeRatioShares` was the hedge divided by the conversion ratio, not a number of shares. `hedgeSharesPerBond` replaces it and is the number of shares per bond.
3. **Scenario names.** Two scenarios with one name are refused with `DUPLICATE_SCENARIO_ID`.
4. **Size.** Trees have at most 300 steps. Version 1.0.0 accepts 1,000, which can take longer than a project run may last.
5. **Checks near zero.** The checks of delta, gamma and slope ignore differences below 1e-9 of the bond value per unit of share price (per unit squared for gamma). Version 1.0.0 uses a fixed 1e-12, so with a low share price rounding alone can report a gamma of zero as inconsistent.

The result also states when a call, a put and a conversion take place: before the coupon of the same tree step is paid. This is the timing of version 1.0.0, which did not state it. Refusals of scenarios now come before the tree is calculated.

**What stays.** Close to an equal amount, but not at it, the value of a finite tree still moves in steps. Without a call these shrink as the tree grows. With a call and a credit spread they do not, although the limitation text of 1.0.1 says so. Version 1.0.1 therefore has no declaration and is not offered to projects. See `evaluation/GFM59-CALL-CONVERGENCE.md`.

**Not yet approved.** These rules need the repository owner's review (#171). Version 1.0.0, its declaration and its results stay unchanged.
