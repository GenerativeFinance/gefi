# GF-M75 strategy outcomes slice (slice 2)

`gefi_quant.strategy_outcomes.strategy_outcomes`, version `strategy-outcomes-1.0.0` (issue #187). Model-local synthetic numerical conformance only; GF-M75 `experimentStatus` remains `not_run`. The slice-1 module `strategy-construction-1.0.0` is unchanged. Each period's construction is a full slice-1 config passed to `construct_strategy` as-is, and the slice-1 result is kept whole under `periods[i].construction`.

## Input

`{periods, requestedAssurance}`. `periods` has 1–60 entries `{periodId, construction, covarianceModel, realised, periodYearFraction}`. Each nested construction must declare `requestedAssurance: 'none'` (`ASSURANCE_POLICY` otherwise). Top-level `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Covariance risk model

`covarianceModel = {modelId, version, asOf, assetIds, covariance}`. Covariances are annualised decimal-return-squared strings. Validation is exact, with tolerance 0 and no PSD projection:
- `asOf > decisionDate` is `LOOK_AHEAD`.
- `assetIds` must cover the period's universe exactly, in any order. Extra ids are `UNKNOWN_ASSET`, missing ids are `MISSING_ASSET`, repeated ids are `DUPLICATE_ASSET`. At most 10 assets (`ASSET_LIMIT`).
- The matrix must be symmetric (`COVARIANCE_ASYMMETRIC`), and every principal minor must be >= 0 (`COVARIANCE_NOT_PSD`). This is the rule from `portfolio_math.market` and uses its `determinant`. Singular PSD matrices are accepted.

The covariance model does **not** change construction: slice-1 risk scaling still uses its diagonal volatility model. On the slice-1 final (post-lot-rounding) weights w, the output reports:
- `covarianceRiskTerm = riskAversion*w'Σw`, split into a diagonal part and an off-diagonal part.
- The slice-1 diagonal term `slice1DiagonalRiskTerm`.
- `differenceCovarianceMinusSlice1`, plus `diagonalMismatchCovarianceMinusSlice1`, which separates a Σ_ii vs vol² mismatch from the correlation effect.
- Both net objectives (`alpha - risk - cost`).

## Multi-period evaluation

- **Realised returns.** `realised = {startDate, endDate, returns}` holds simple returns per asset for every universe asset, each >= -1 (`SIMPLE_RETURN_RANGE`). The window must start strictly after `decisionDate`; a start at or before it is `LOOK_AHEAD`. `endDate < startDate` is `PERIOD_ORDER`.
- **Period order.** Periods must be in strictly increasing decision order, and each decision must fall on or after the previous window's `endDate` (`PERIOD_ORDER`). The currency is constant (`CURRENCY_MISMATCH`).
- **Year fraction.** `periodYearFraction` is caller-declared, with 0 < yf <= 10 (`YEAR_FRACTION_DOMAIN`). It is not derived from the dates.
- **Holdings continuity (`HOLDINGS_CONTINUITY`).** Each period's `currentShares` must equal the carried book for every asset in either universe; an absent asset counts as 0 shares. The carried book is the previous period's `targetShares` when that period produced targets (`matches_previous_targets`). Otherwise it is the previous period's own `currentShares` (`matches_previous_untraded_holdings`), because an infeasible or unavailable period trades nothing.
- **Per-period outcome.** A period is evaluated only when slice 1 returns targets (`computed_provisional` -> `evaluated`; `..._rounding_breach` -> `evaluated_rounding_breach`). It reports:
  - `predictedVariance = w'Σw*yf`, exact, and `predictedVol = sqrt` as a float.
  - `grossReturn = sum(targetExposure*r)/NAV`.
  - `netReturn = gross - slice1TotalCost/NAV`. The cost is the slice-1 cost, charged once at that period's rebalance.
  
  Residual cash earns zero, and short P&L is `exposure*r` with no borrow fee. Every other period is kept with status `not_evaluated_<slice1 status>` and null `objectiveRisk`/`prediction`/`outcome`.
- **NAV continuity is a diagnostic, not a rule.** It reports `carriedNavMinor = prevNAV*(1+prevNet)` and `declaredMinusCarriedMinor`. If the previous period was not evaluated, the status is `unavailable_previous_period_not_evaluated`.
- **Aggregate.** The aggregate gives period counts by construction status and by outcome status, evaluated and not-evaluated counts, and the not-evaluated period ids. Over evaluated periods only, it gives the exact mean gross and mean net return and the total cost. It also reports `realisedVol` (sample std, n-1, of evaluated gross returns), `meanPredictedVol` and their ratio. `volComparisonStatus` is one of `computed`, `computed_unequal_period_lengths`, `unavailable_fewer_than_two_evaluated_periods`, `unavailable_zero_predicted_vol` or `unavailable_no_evaluated_periods`. The top-level status is `computed_provisional`, `computed_provisional_with_unevaluated_periods` or `unavailable_no_evaluated_periods`.

Units are declared in the top-level `units` dict. Money and returns are exact `{numerator, denominator}`; vol statistics are floats.

## Not claimed

- No predictive, risk-forecast or investment utility. A realised-to-predicted vol ratio over a handful of synthetic periods is arithmetic, not a test of the risk model.
- The NAV, prices, year fractions and returns are caller-declared, and their mutual consistency is not enforced beyond the reported NAV residual.
- Held-book returns in non-evaluated periods are not computed.
- No FX, financing or borrow costs.
- Source and model identities are caller-declared. Complete-workload proof is `unsupported_complete_workload`.
- Any real predicted-versus-realised claim requires permitted data and a registered experiment.

## Reference-study inputs

- `tests/reference_studies/strategy-construction-2026-12-04-inputs.json`: 7 cases for slice-1 `construct_strategy`.
- `tests/reference_studies/strategy-outcomes-2026-12-04-inputs.json`: 7 cases, including infeasible and invalid-input cases.

Expected values are hand-derived. No receipts are recorded here; the integrator records them.

## Tests

`tests/test_strategy_outcomes.py` has 12 test methods:
- 2x2 covariance: w'Σw = .0075, risk term .015 vs diagonal .025.
- Predicted vol sqrt(.001875).
- Single period: gross 1/40, net 19/1000.
- Two-period continuity: 463/-242 targets, cost 345, gross -35629/1019000, NAV residual 0.
- An infeasible third period, retained and counted.
- Realised vs predicted vol.
- Carry after an infeasible period, and the continuity errors.
- Diagonal mismatch.
- Covariance and window validation.
- No evaluated periods.
- Immutability and proof_required.
- Execution of both spec files.

Observed: 12/12 pass. The full quant-engine suite has 410 tests (398 before this change + 12), all OK.

## Gates

Integrated acceptance still requires #81 (versioned contracts; this layout is model-local), #73 (result envelope, evidence, receipts) and #67 (CI tiers and collected-test reporting).
