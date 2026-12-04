# GF-M75 convex trading-cost slice (slice 3)

`gefi_quant.strategy_nonlinear_costs.construct_with_convex_costs`, version `strategy-nonlinear-costs-1.0.0` (issue #187). Model-local synthetic numerical conformance only; GF-M75 `experimentStatus` remains `not_run`. `strategy-construction-1.0.0` and `strategy-outcomes-1.0.0` are unchanged. This module calls `construct_strategy` (and its validator `_parse`) as they are.

## Input

`{construction, convexCostModel, requestedAssurance}`.
- `construction` is an unchanged slice-1 config with `requestedAssurance: 'none'` (`ASSURANCE_POLICY` otherwise). Slice-1 input errors pass through.
- The baseline is the slice-1 run on the same config. Its cost model must be linear (`impactCoefficient` 0), otherwise `BASELINE_COST_NOT_LINEAR`.
- `convexCostModel = {modelId, version, tiers, impactCoefficient, impactExponent}`:
  - `tiers` holds 1–20 `{upToParticipation, marginalRate}` entries. Caps are strictly increasing (`TIER_ORDER`), and only the last tier has a `null` cap (`TIER_UNBOUNDED`). Rates must lie in [0, 1] (`RATE_DOMAIN`) and must be nondecreasing (`COST_NOT_CONVEX`), so the tier cost is convex in |q|.
  - Participation is `|q|/advShares`, using the construction's `costModel.advShares`.
  - `impactExponent` is `'2'` or `'1.5'` (`IMPACT_EXPONENT_POLICY`). `impactCoefficient` must be >= 0.

## Cost formula and exactness

`cost(q) = price*sum_i rate_i*(shares of |q| in band i) + eta*price*|q|*(|q|/ADV)^(p-1)`.
- The tier part and the p = 2 impact are exact rationals.
- For p = 1.5, sqrt(|q|/ADV) is exact when it is a rational square. Otherwise the module computes a certified rational enclosure `[m, m+1]/(1e30*den)` with `m = isqrt(num*den*1e60)`.
- The charged and decision value is the enclosure's upper bound (`certified_upper_bound_sqrt_scale_1e-30`). Both enclosure ends are reported per asset.
- No floats are used.

## Decision rules

1. **Baseline.** The slice-1 output is kept whole under `baseline`. If it has no targets (infeasible or unavailable), the status is `not_run_baseline_<slice-1 status>` and nothing else runs.
2. **Search** (`convex-cost-lot-search-1.0.0`, charges 0). This runs for each slice-1-eligible asset. Candidates are the current holdings, every lot multiple strictly between holdings and the baseline target, and the target itself. Candidates outside the asset's `[lower, upper]` are skipped.
   - The search maximises the slice-1 composite `alphaScale*w*score - riskAversion*(w*vol)^2 - cost(s - held)/NAV`.
   - Ties keep the candidate nearest current holdings.
   - `choiceCertification` is one of: `exact`; `certified_by_enclosure` (the chosen objective at the upper cost bound is >= every other candidate's objective at its lower bound); `uncertified_enclosure_overlap`.
   - Excluded assets keep the baseline target of 0, which liquidates them as in slice 1, and are not searched.
   - If an eligible asset has no candidate within its bounds, the result is `infeasible_cost_aware_constraints`.
   - More than 2000 candidates for an asset gives `unavailable_candidate_limit`. The count is computed lazily.
3. **Limits** (`portfolio-limit-check-1.0.0`, charges 0). This checks per-asset bounds, `maxGross` and the `[minNet, maxNet]` band on the chosen book. Residuals are reported: gross, net, the three slacks and per-asset bound slack. A violation gives `infeasible_cost_aware_constraints`, `targets: null`, `proposedShares` kept and costs `not_run_infeasible_limits`. Violations are not repaired.
4. **Costs** (`convex-cost-model-1.0.0`). The convex cost is charged exactly once, here, on the final cost-aware trades.

The search is separable per asset and never trades beyond the baseline target. It is **not** a joint optimiser, so an infeasible result does not prove that no feasible cost-aware book exists.

## Outputs

- `costAware`: stages, targets (shares, exact exposure, weight, shares minus baseline), residual cash, one-way turnover and objective.
- `comparison`:
  - `baselineLinearCharged`: the slice-1 objective with its linear charge.
  - `baselineUnderConvexCost`: the baseline trades repriced under the convex model, marked `evaluation_only_not_charged`, with per-asset rows.
  - `costAwareUnderConvexCost`.
  - `costAwareMinusBaselineUnderConvexCost`: alpha, risk, cost and net.
  - Baseline turnover.
- `costChargeLedger`: one charge per run, each from its `costs` stage only.
- Units are declared in `units`. All money, weights and objective terms are exact `{numerator, denominator}`.

## Not claimed

No predictive, cost-forecast or investment utility. The tier and impact parameters are caller-declared and not calibrated. Cost improvement over the baseline is arithmetic under a declared model, not evidence. There is no FX, financing or multi-period cost (slice-2 outcomes still use the slice-1 cost). `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`, and the complete workload stays `unsupported_complete_workload`.

## Evidence

- `tests/test_strategy_nonlinear_costs.py` has 13 test methods with independent hand references:
  - Tier choice 140/-40, costs 1320/1540/1440 = 4300, charged once.
  - Baseline repriced to 13250.
  - Net .01866 vs .01272199 (linear-charged baseline .02517299), turnover .31 vs .3995.
  - Residual slacks.
  - A single tier reduces to the baseline (799).
  - Quadratic impact 120/-17, 6610.5. The same choice breaches the net band (slack -.041) and is retained.
  - No candidate within bounds, baseline infeasible, candidate limit (400001).
  - The 1.5 enclosure, certified exactly around 30000/sqrt(3), with width 1e-26 and A = 80 by an independent float brute force.
  - Invalid inputs, immutability and proof_required.
- `tests/reference_studies/strategy-nonlinear-costs-2026-12-04-inputs.json` has 7 cases, including infeasible and invalid ones. No receipt is recorded; the integrator records it.
- Observed: 13/13 module tests pass. The full quant-engine suite has 1219 tests (1206 before + 13), all passing (Linux, Python 3).

## Gates

Integrated acceptance still requires #81 (versioned contracts; this layout is model-local), #73 (result envelope, evidence, receipts) and #67 (CI tiers and collected-test reporting).
