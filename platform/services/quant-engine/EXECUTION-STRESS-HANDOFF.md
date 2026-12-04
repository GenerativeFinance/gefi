# GF-M73 slice 3: stress cases, completion penalty and tail cost (issue #185)

`gefi_quant.execution_stress.evaluate_execution_stress`, version `execution-stress-1.0.0`. It runs supplied schedules, the slice-1 TWAP/VWAP/front-loaded baselines and, optionally, the slice-2 learned policy on the same declared stress cases. It reports the unchanged slice-1 shortfall next to a declared completion-penalty accounting and exact empirical tail measures. `execution-sim-1.0.0` and `execution-policy-1.0.0` are called unchanged. Simulation only: `routing: not_supported_simulation_only`. GF-M73 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Inputs
- `order`, `forecastVolumes`, `participationCap`: slice-1 formats.
- `markets`: 1–5 base markets `{id, buckets, temporaryImpact, permanentImpact, impactFamily}` (`linear` or `square_root`).
- `cases`: 1–20 cases `{id, market, kind, ...}`. The kinds are:
  - `base`: the market as declared.
  - `market_shock` with `startBucket`, `priceShockMinor` and `volumeMultiplier` in [0,10].
  - `missing_liquidity` with `missingBuckets`.
- `policies`: 0–10 static schedules `{id, schedule}`. The ids `twap`, `vwap`, `arrival_front_loaded` and `learned` are reserved.
- `learnedPolicy`: `null`, or `{trainScenarios, learning}` in slice-2 format. The stress cases become slice-2 `heldOutScenarios`, so the slice-2 bounds apply (horizon 2–50, at most 20 cases).
- `completionPenaltyBps`: a decimal >= 0. `tailQuantile`: alpha in (0,1).

## Decision rules (also returned in `rules`)
- **Market shock.** From `startBucket` on, `mid + priceShockMinor` (must stay > 0) and `volume -> floor(volume*multiplier)`. Null volumes stay null and earlier buckets are unchanged. **Missing liquidity** sets the listed bucket volumes to null.
- **Scenario status.** Each case is retained with `unavailable_no_liquidity` (every volume null or 0), `infeasible_full_completion` (sum of floor(cap*volume) < Q, so no schedule can complete) or `completion_feasible`, plus `capacityShares`.
- **Unchanged metric.** `totalShortfallBps` is the slice-1 definition: unfilled shares are marked at the final impacted mid, with no penalty.
- **Completion penalty.** `penaltyMinor = unfilled * arrival * completionPenaltyBps / 10000` and `penaltyBps = completionPenaltyBps * unfilled / Q`. `penalisedShortfall = total + penalty`, reported in both minor units and bps.
- **Tail.** For each policy over its N case runs, equally weighted and sorted ascending: `k = ceil(alpha*N)`, `VaR = x_(k)` and `CVaR = VaR + sum(max(x_i - VaR, 0)) / ((1-alpha)*N)` (Rockafellar-Uryasev expected shortfall, with fractional weights at the boundary). Both are computed for total and penalised bps. `tailResolution` is `worst_scenario_only` when k = N.
- **Simulation.** The slice-2 stepper is used. Every linear-family run is cross-checked against slice-1 `_run`, and a mismatch raises `SIMULATOR_CONSISTENCY`. Learned greedy proposals are taken from slice 2, re-simulated here and cross-checked against slice 2's reported bps and fills. Slice-2 baselines must equal the ones used here.
- **Comparison.** `policyMinusBaseline` gives policy - baseline for each supplied/learned policy against each baseline: mean total, mean penalised, worst penalised, CVaR total, CVaR penalised and completion rate. `rankingClaim: none`.

## Output and units
- `scenarios`: the derived volumes and mids, with status.
- `policies.<name>`: `runs` per case, with proposed/executed schedule, fills, violations by type (including `after_horizon`), total, penalty and penalised values. `summary` adds means, worsts, `tail`, completion rate and unfilled shares, and `byCaseKind` breaks these down by case kind.
- `learnedPolicyProvenance`: the slice-2 version, its configuration digest, train ids, seed, episodes and `scenarioAccess`.
- Units are declared in `units`. Money and bps are exact ratios. Inputs are never mutated.

## Failure states
`PENALTY_RANGE`, `TAIL_QUANTILE_RANGE`, `MARKET_COUNT`, `DUPLICATE_MARKET_ID`, `CASE_COUNT`, `INVALID_CASE_KIND`, `UNKNOWN_MARKET`, `MISSING_BUCKETS`, `VOLUME_MULTIPLIER_RANGE`, `NONPOSITIVE_PRICE`, `DUPLICATE_SCENARIO_ID`, `SCENARIO_HORIZON_MISMATCH`, `POLICY_COUNT`, `POLICY_ID_RESERVED`, `DUPLICATE_POLICY_ID`, `INVALID_SCHEDULE`, `SIMULATOR_CONSISTENCY`, `INVALID_IMPACT_FAMILY`, plus the slice-1/2 order, bucket, impact and learning codes.

## Tests and reference study
`tests/test_execution_stress.py` has 13 methods:
- derived cases and baselines;
- hand-computed TWAP/VWAP/front-loaded total and penalised bps on base, shock and gap cases;
- the tail rule at alpha .5 and .9, and fractional-weight tail cases (115/3, 30);
- a supplied under-executing policy against TWAP and by case kind;
- an after-horizon count;
- a sell-side negative shock;
- unavailable and infeasible cases retained;
- the square-root family (353.553390593 bps);
- a slice-2 learned policy on the same cases;
- 14 error codes;
- `proof_required` and immutability;
- the reference-study spec.

The spec is `tests/reference_studies/execution-stress-2026-12-04-inputs.json` (8 cases, with hand references). No receipt is recorded here.

Observed: 13/13 for the module. The full quant suite (`python -m pytest -q`) went from 1206 tests before this change to 1219 after, all passing, with 392 subtests.

## Not claimed / limitations
- These are arithmetic conformance tests on synthetic cases. They give no evidence of predictive or investment utility, and no ranking is inferred.
- The penalty level and alpha are caller-declared, not calibrated. The tail is an empirical order statistic over a handful of declared cases, with equal weights and no sampling uncertainty.
- The slice-2 reward is unchanged, so the policy is still trained without the completion penalty. The penalty is applied only in this evaluation.
- Shocks are deterministic level shifts and volume scalings. There is no latency, spread, queue or adverse-selection model.
- Preregistered splits and acceptance thresholds are still required before any statistical run.

Gates are unchanged:
- #81: versioned contracts.
- #73: result envelope and evidence.
- #67: CI tiers.

No TypeScript/UI integration is included.
