# Portfolio current-to-target transition

Refs #115. Fixed display-conformance plan, before execution of the new synthetic
case. Existing GF-M02 solver, original studies, #679 final population, #728
regime-risk work, #901 contract reader and infeasibility tests are unchanged.

Extend the existing /portfolio workspace with a separate read-only GF-M02 retained
reference panel. These are synthetic continuous target proposals, not PF-01 paper
holdings or account positions. Source identity is pinned to input/output bytes and
configuration; do not infer authorization or cost support from a numerical pass.

Fixed population and independent expectations:

- Retained turnover: current a/b=1/2,1/2; target3/5,2/5; changes+1/10,-1/10;
  one-way turnover=sum(abs(target-current))/2=1/10; gross weight change1/5;
  turnover notional130 USD minor on capital1300 (USD1.30), not a fee.
- Retained zero_turnover:1/2,1/2 unchanged; all changes and turnover0.
- Retained two_asset: targets9/13,4/13; currentWeights is null. Starting weights,
  deltas, trade direction, turnover and turnover notional are unavailable, never0.
- New synthetic-zero-weight-exit: original singular-case positive input plus
  current1/2,1/2 and maxTurnover1. Identical asset risks give a flat objective;
  declared lexicographic tie chooses0,1. Delta−1/2,+1/2, one-way turnover1/2,
  gross change1, notional650 USD minor. Render zero target as a full proposed exit,
  not an absent row. Do not extrapolate to omitted assets outside this universe.

All weights dimensionless; percentage-point changes distinct from percent returns;
notionals at the single fixed supplied portfolio capital in currency minor units,
not fills or post-fee exposures. No FX, prices, lots, market impact, taxes, fees or
cost model. Costs always explicitly unavailable/unsupported, never assumed zero.
No new statistical or holdout scoring. All four cases are authored mechanics,
no measured real-market or predictive performance.

Checks: exact rational BigInt display reconciliation; source hashes/extract drift;
asset-ID alignment and duplicates/missing rows; incompatible versions/currency/
period/config identity, missing currentWeights, altered oneWayTurnover/exposures;
old selection/download remains bound after switching. Current/target/change and
turnover labels from same selected source. Browser at1440/1024/390, keyboard,
URL/back and failed/unknown selection recovery. Existing PF-01 flow preserved.

Remaining acceptance: #901 contract reader review, S01 admitted/current-authorized
source and runtime activation (ordinary valuation allowlist excludes portfolio),
durable snapshots/attempts/artifacts, reviewed source/covariance/constraint/cost
policy and permitted empirical validation. No producer/control/solver changes.
