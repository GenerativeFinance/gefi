# GF-M41 numerical handoff — capital-budgeting-1.0.0

Refs #153. `gefi_quant.capital_budgeting.capital_budget` appraises up to 16
indivisible projects and exhaustively chooses an exact-NPV maximum under an
explicit commitment budget, required-project dependencies and exclusion groups.
Dependencies may form jointly selected bundles. The empty set is feasible;
lexicographically smallest sorted ID tuples break exact ties. Capital commitment
is a separate explicit budget charge, not inferred from net cash flows.

Every input in `tests/capital-budgeting-fixtures.json` is required. Money is
canonical int64 minor-unit strings in an explicit currency/precision. Cash-flow
dates must equal valuation date plus index times explicit `periodDays` (1–366).
There are at most 13 observations including time zero. A delayed-start project
must include zero observations on earlier grid dates. This is a regular fixed-day
slice, not arbitrary-date XIRR or calendar-month discounting. The explicit rate
is PPM **per period**, greater than -100% and at most 1000%; it is not implicitly
annualized. Nominal/real after-tax basis must be selected consistently with that
rate; taxes, inflation and currency conversion are not inferred.

`discounting.npv` uses exact Fraction sums `sum(C[t]/(1+r)**t)`, including the
undiscounted initial flow. Reported money rounds half to even only at output;
selection uses unrounded exact values. Profitability index is discounted positive
flows divided by absolute discounted negative flows, undefined without costs.
Payback is the first nonnegative cumulative observation after a negative balance;
there is no invented interpolation. Later reversals do not erase that first
observation. Never recovered capital returns `not_reached`; no investment returns
undefined. The initial-flow distinction agrees with the
[Microsoft NPV reference](https://support.microsoft.com/en-us/excel/functions/npv-function).

`discounting.periodic_irrs` isolates all distinct real rates greater than -1,
using the cash-flow polynomial in x=1/(1+r), a rational Sturm sequence, removal
of repeated factors, a Cauchy bound and exact rational bisection. The
[NIST polynomial-root paper](https://nvlpubs.nist.gov/nistpubs/jres/78B/jresv78Bn1p39_A1b.pdf)
describes Sturm root counting. Reported roots have certified rate brackets of
width at most 1e-12; approximate floats are confined to rate display. Residuals
evaluate the original cash polynomial at the bracket midpoint. All-zero NPV is
undefined, no positive x-root returns none, and multiple roots remain multiple.
Degree is bounded at twelve and isolation at 256 bisection levels. A limit error
is not an accepted missing root. IRR is per period and is not a universal ranking
or profitability criterion.

Five hand-reconciled fixture cases and five collected methods cover known exact
NPV, two IRRs, repeated/negative roots, no payback, delayed starts, capital
dependencies/exclusions and rate sensitivity. Independent Decimal discount sums
use 60-digit precision; IRR checks use known factorized polynomials and 1e-12
absolute rate tolerance. Money tolerance is zero. `capital-budgeting-observed.json`
records complete actual observations, source revision and Python environment.
The whole numerical stack collects 30 methods. This is partial evidence;
GF-M41 stays `not_run`, and complete-workload proof is unsupported.

These are domain helpers for reuse in lease/project/fund models, not a competing
shared service contract. Session 01 owns API/persistence, Session 02 registry and
results, Session 05 UI. Preserve unavailable/multiple states, exact money and
period units when adapting. #81/#73/#67 and those integrations remain acceptance
gates; no WACC library, permissioned approval or predictive experiment is claimed.
