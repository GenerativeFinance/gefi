# GF-M02 bounded portfolio optimiser — Session03

Entry `gefi_quant.portfolio_optimiser.portfolio_optimiser`, algorithm `portfolio-optimiser-1.0.0`, study `portfolio-2026-12-03`. Base #311 at7d1009c. This is a numerical proposal from supplied assumptions. Full GF-M02 experiment remains not_run; registered permitted data and held-out evaluation, shared contracts/API and operational acceptance remain separate.

Supported:1–4 uniquely aligned assets, one currency, fully invested long-only continuous weights; minimum variance or `riskAversion/2 * effectiveVariance - expectedReturn`. Exact decimal inputs, simple-return period, covariance date/source/asset order, return and squared-return units are mandatory. All principal minors check PSD exactly; symmetry and PSD tolerance0. Optional nonnegative diagonal ridge is explicit; objective uses effective covariance, risk output also reports original covariance. No annualization or implicit estimator/PSD repair.

Constraints: lower/upper per asset, up to2 overlapping group caps, optional current weights with exact budget1 and maximum one-way turnover `sum(abs(w-current))/2`. All linear turnover facets are enumerated. An infeasible budget or conflicting valid bounds produces `infeasible` and null weights. Covariance/configuration errors raise controlled NumericalError. Proof-required inputs return blocked/UNSUPPORTED_CAPABILITY.

Every independent active face up to n−1 inequalities is solved using exact rational Gaussian elimination plus the budget equality. Singular faces are retained as singular attempts; their boundary faces/vertices are also enumerated. Convexity and compactness of this bounded long-only polytope provide the optimality argument. Feasible candidates are compared by exact objective; flat objectives use the declared deterministic lexicographic enumerated tie. No failed iterate is normalized. This deliberately bounded exhaustive solver is not a large-universe optimiser.

Weights, objective, variance, expected returns, budget/constraint slack and turnover use numerator/denominator string ratios. Volatility is an explicitly approximate sqrt of exact original variance; fixtures use exact checks unless a declared absolute tolerance is provided. Capital is signed-64-bit nonnegative integer minor units, including zero; exposures are rational minor units so no executable-lot rounding or trade claim is made. Original inputs remain unchanged.

Independent reference: derivative of `.04*w² + .09*(1-w)²` yields9/13 and4/13, variance9/325. Mean variance with means.1/.2 and riskAversion2 gives4/13 and9/13, objective−159/1300. Diagonal3-asset inverse-variance reference gives2/3,1/6,1/6 and variance1/150. Binding caps/turnover, singular/zero covariance, zero capital, permutations, malformed units/dates/identity and infeasible constraints are collected tests.

Actual 8 model test methods and10 complete reference observations are in tests/reference_studies/portfolio-2026-12-03-{inputs,observed}.json and its tests.txt transcript. The recorder command is `PYTHONPATH=platform/services/quant-engine python3 platform/services/quant-engine/tests/record_reference_study.py portfolio-2026-12-03 --pattern test_portfolio_optimiser.py`; receipt records actual Python/OS/source tree/module/input/log digests. Receipts cannot be silently overwritten: version a subsequent study. `reference_study.replay("portfolio-2026-12-03")` rechecks the independent values, complete observations and input immutability. Original154/39 and194/44 queue profiles/builders/reference bytes are untouched.

Session02 contract handoff: new model-local input unit context `/market` and result root; capital/exposures are explicitly minor-unit quantities, weights/returns dimensionless, covariance squared period returns, risk period-return units. The existing fixed17-component financial adapter has no selector/coverage plan for this slice. Its adoption and the shared evidence envelope remain Session02's responsibility. No registry receipt or catalogue availability was manufactured.

Method reference: Boyd & Vandenberghe, Convex Optimization, quadratic programming and equality-constrained minimisation: https://web.stanford.edu/~boyd/cvxbook/. Fixture values above are independently derived from documented synthetic inputs, not calculator-produced expected answers. No market dataset or old ticker simulator supplies an oracle.


Final full-suite regression: 194 collected methods, zero failures/skips, tested source `1692b467ae6eb08c3cda6a9896f0804fb0c9376c`; actual command/runtime/log digest in tests/reference_studies/portfolio-2026-12-03-regression.json. The shared reference harness rejects optimized Python before assertions can be disabled. All existing numerical files relative to #311 remain byte-unchanged.

## S15-T01 residual checks (2026-12-14, Refs #115)

Test-only slice on base `7ea8ec55`; `portfolio-optimiser-1.0.0`, its declaration, the registered protocol and the retained attempts are unchanged.

- `tests/test_portfolio_turnover_refusals.py` pins the turnover refusals (`TURNOVER_CONTEXT` for a cap without current weights or outside [0, 1]; `CURRENT_DIMENSION` and `CURRENT_BUDGET` for wrong-length, negative or non-unit current weights), reports a cap that conflicts with bounds as `infeasible` with null weights/objective/constraint report and no turnover/budget keys, keeps a unit cap non-binding (9/13, 4/13, turnover 5/26), and checks exact budget residual 0, bounds, `lhs + slack = upper` with `binding` iff slack 0, the re-derived `sum|w - current|/2 <= cap`, capital-times-weight exposures and the exact `variance`/`effectiveVariance` of a correlated and a ridged covariance.
- `../../evaluation/tests/test_gfm02_heldout_readback.py` reads the final attempt back without recomputing it: its bytes are SHA-256 pinned; the primary metric equals `holdout.meanReduction` (0.16016) and lies inside [0.0866, 0.2376]; 40/40 solved; equal weight was better in 14 of 40 universes and inverse variance in 18 of 40; the descriptive comparisons are as recorded. Per-universe rows are not retained, so no independent bootstrap is claimed.

Still blocked, with decision owners: authorized run path, dataset snapshot binding and activation (S01 with S04/S06 and #85); admission of the retained attempts into the financial tier (S02, S09); scheduled/release-tier statistical runs (S02); catalogue state beyond `planned` (S09/S13, S12 for pages); empirical results on permitted data and covariance/cost/liquidity policy (repository owner via #1257 and #1258). Any behaviour change needs an owner-approved successor version.

## black-litterman-returns-1.0.0 (#115)

`gefi_quant.black_litterman_returns.black_litterman_returns` combines an equilibrium prior with investor views into expected returns, as `docs/financial/portfolio-optimiser-research.md` asks: a separate versioned step, not another optimiser objective. `portfolio-optimiser-1.0.0` is unchanged and can read `optimiserExpectedReturns`.

- Prior: `riskAversion x covariance x equilibrium weights`. Views are excess returns on a row of asset exposures, with a full covariance so correlated views are supported.
- Every asset's change is split exactly by view. `viewCovarianceScales` shows how the answer moves with view confidence.
- Contradictory certain views have no unique answer and are refused (`VIEW_SYSTEM_SINGULAR`).
- `optimiserExpectedReturns` is rounded half-even to 12 places, the most the optimiser accepts. Exact ratios are also returned.
- `meanEstimateCovariance` is the uncertainty of the mean. It is not added to the return covariance.

Views are caller statements, not validated forecasts. No study was run. Pooling views across institutions is not supported.
