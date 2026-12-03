# GF-M40 sparse dated IRR handoff — fund-performance-sparse-irr-1.0.0

Refs #152 and #153. `gefi_quant.sparse_dated_returns.fund_performance_with_sparse_irrs`
is an explicit second domain policy over the existing gross/net performance
engine. The required input is `{performance, irrPolicy}`, with
`irrPolicy: all_roots_on_exact_sparse_day_grid_degree_at_most_twelve` and the
unchanged required performance configuration from #242. No shared schema, API,
registry, UI, benchmark or FZKML change is made. This PR stacks directly on #242.

## Scope and numerical method

The original engine still validates currency, exact int64 minor-unit amounts,
dated records, NAV freshness, gross/net bases and metric identities. Its original
function and recorded outputs are unchanged. The new policy replaces only IRR
results, retaining source IDs, cash dates, ratios and unavailable benchmarks.
Zero/all-one-sign cash remains undefined. One sign change keeps the existing
bounded ACT/365F method.

For multiple sign changes, same-day-netted **nonzero** cash offsets are divided
by their exact greatest common divisor in calendar days. Missing grid observations
become explicit zero polynomial coefficients; dates are never moved or made
equally spaced by an approximate month/year conversion. If span/grid exceeds
twelve, the result is unavailable with `sparse_day_polynomial_degree_limit`.

On a supported grid the existing exact Fraction/Sturm method enumerates every
distinct real per-grid rate greater than -1, including repeated roots. The
[NIST polynomial root-counting reference](https://nvlpubs.nist.gov/nistpubs/jres/78B/jresv78Bn1p39_A1b.pdf)
describes the underlying Sturm method. The new optional helper parameter requests
36 decimal places of grid-rate bracket precision; the default 12-place API and
existing observations remain unchanged. Allowed precision is 12–48 places and
the original 256-level isolation bound remains. A limit returns inconclusive,
never zero roots or a guessed single rate.

Annualization is `(1 + gridRate) ** (365 / gridDays) - 1`, preserving ACT/365F
actual-day timing even when observation gaps differ. Exact per-grid brackets and
the original cash-polynomial residual at their discount-factor midpoint are
returned. Annual values/ranges use Decimal precision 80 and are explicitly
**numerical approximations**, not exact rational or certified annual brackets.
The accepted numerical limits are approximate annual range width <=1e-10 and
exact midpoint NPV residual <=1e-8 minor units. Precision failures retain exact
root-count evidence but make the result inconclusive.

Every root retains a decimal annual approximation and log(1+annual rate).
JSON-number display is omitted when it loses more than 1e-10 absolute precision
or rounds to -1/nonfinite. If even the decimal annual value rounds to the -1
domain boundary, the value is null, its log is retained and the result is
inconclusive. Do not turn this null into zero return or -100%. Multiple roots have
no headline scalar `annualRate`; consumers must display alternatives. A repeated
zero root is one distinct root, while no positive discount-factor root returns
`none`, separate from an all-zero/undefined problem.

These root-count facts are arithmetic properties, not whole-model proof or
financial predictive accuracy. Dates follow the
[Microsoft XIRR 365-day convention](https://learn.microsoft.com/en-us/office/vba/api/excel.worksheetfunction.xirr);
this method does not reproduce a guess-dependent spreadsheet selection rule.

## Executed evidence and integration

Six hand fixtures cover 10%/20% annual roots, unequal date gaps with 0%/100%
roots, a repeated zero root, two-year-grid square-root annualization, an
unsupported degree-73 irregular grid and a nonconventional stream with no root.
Five collected methods add independent Decimal square roots, large-money
residuals, date translation/zero-flow invariance, decimal-only extreme rates,
precision bounds and gross/net/metric preservation. Full actual observations,
expected subsets, source and Python environment are retained in
`tests/sparse-fund-performance-observed.json`. Money/ratio tolerance is zero;
expected approximate annual rates use 1e-10 absolute tolerance. The #242-based
stack collects 56 Python methods and retains 43 TS preview tests.

GF-M40 remains `not_run`; complete-workload proof is unsupported. Sessions
01/02/05 own API/persistence, shared registry/results and UI adoption. Preserve
multiple/none/undefined/unavailable/inconclusive states, exact grid bounds, decimal
display fallback and tested source identity. #81/#73/#67 remain integration gates.
Arbitrary long irregular-date all-root problems are still unavailable, and no
authorized PME/comparable benchmark or predictive claim is added.
