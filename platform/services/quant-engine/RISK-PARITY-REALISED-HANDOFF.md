# GF-M70 held-out realised-risk evaluation

`gefi_quant.risk_parity_realised.risk_parity_realised`, version `risk-parity-realised-1.0.0` (Session 04 slice 3).
It calls the unchanged `risk-parity-1.0.1` allocation and evaluates, on the same caller-supplied realised
returns, the proposal's gross weights, the equal-weight baseline and the constrained-minimum-variance baseline
(`portfolio-optimiser-1.0.0`). Full GF-M70 remains `not_run`; this is synthetic numerical conformance.

## Input

`{allocation, realisedReturns, requestedAssurance}`. `realisedReturns` is `{sourceId, assetIds, dates, returns,
returnUnit}`: 1–520 strictly increasing dates, one row of decimal simple returns per date in the allocation's asset
order, unit `decimal_simple_return_per_covariance_period`, each return ≥ −1.

- The first date must be strictly after `market.covarianceAsOfDate` (`LOOK_AHEAD`); estimation data and evaluation
  returns never overlap.
- Asset order and unit mismatches are refused (`ASSET_ALIGNMENT`, `RETURN_UNITS`).

## Decision rules

- Weight policy `constant_weights_each_return_period_rebalancing_costs_not_charged`: each period's portfolio return
  is Σ wᵢrᵢ with fixed weights. Financing and rebalancing costs are not deducted here; use `risk-parity-costs-1.0.0`.
- Exact rational portfolio returns, cumulative return, maximum drawdown of compounded wealth against its running
  peak, sample mean and sample variance (n−1), Euler contributions wᵢ·cov(rᵢ, rₚ) with an exact identity residual,
  and realised risk shares (can be negative).
- Predicted variance uses the original covariance (before any explicit ridge); the realised-to-predicted
  volatility ratio is per return period, not annualised.
- One return period: `insufficient_returns_for_dispersion`, with dispersion fields null.
- Null proposal weights (infeasible, unavailable or failed base): status `proposal_not_available_baselines_only`;
  the baselines are still evaluated as distinct decision rules.

## Evidence

9 test methods in `tests/test_risk_parity_realised.py`. Hand references: equal weight on returns
(.1,.1), (−.3,−.1), (.1,.1) gives variance .03, drawdown .2, cumulative −.032, predicted .0325, contributions
.02/.01 (shares 2/3, 1/3); minimum variance 9/13, 4/13 gives −31/130 in period 2. Versioned inputs:
`tests/reference_studies/risk-parity-realised-2026-12-04-inputs.json` and
`risk-parity-costs-2026-12-04-inputs.json` (6 cases each), recorded with `tests/record_reference_study.py`.

## Not claimed

Returns are caller-supplied; no permitted-data study, registered split or acceptance threshold exists, and no
superiority over the baselines is inferred from any realised path. Complete-workload proof is unsupported
(`proof_required` → `blocked`/`UNSUPPORTED_CAPABILITY`). Gates: #81 contracts, #73 result envelope/evidence,
#67 CI tiers.
