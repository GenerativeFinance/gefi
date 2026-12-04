# GF-M73 bounded execution-schedule simulator (issue #185)

`gefi_quant.execution_sim.simulate_execution` and `compare_schedules`, version `execution-sim-1.0.0`. This is a deterministic, model-local simulator with simple baseline schedules for the RL Execution Agent catalogue item. It trains no RL policy, runs no inference and routes no orders. Every result carries `routing: not_supported_simulation_only`. GF-M73 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Scope and inputs
- Order: `side` buy|sell, integer `quantity` (1..1e12 shares), decimal `arrivalPriceMinor` (> 0, minor units per share), `currency`, `minorDigits`.
- Market: 1–390 buckets, each `{bucket (must equal its position), marketVolume (integer >= 0, or null = missing liquidity), midPriceMinor (> 0)}`. Also declared `participationCap` in (0,1], temporary impact `eta` in [0,1) and permanent impact `gamma` in [0,1). The horizon is the number of buckets.
- Schedule: 1–1000 integer proposed slices, one per bucket index. The policy output is evaluated as supplied.
- `compare_schedules`: order, supplied schedule, integer `forecastVolumes` (horizon length, positive sum), a shared `participationCap`, and 1–50 scenarios `{id, buckets, temporaryImpact, permanentImpact}`. Each scenario has the same horizon and is independently parameterised.

## Decision rules (also returned in `rules`)
- Enforcement per bucket, in this order: a negative slice becomes 0 (`negative_slice`). A null volume becomes 0 fill (`state: missing_liquidity`); this is counted in `missingLiquidityBuckets`, not as a policy violation. A slice above `floor(cap*volume)` is clipped (`over_participation_cap`). A slice above the remaining quantity is clipped (`exceeds_remaining_quantity`). Nonzero slices at index >= horizon are not executed and are listed (`after_horizon`). Violations are counted by type and never silently accepted.
- Permanent impact (linear): `impactedMid_t = mid_t * (1 + s*gamma*filledBefore_t / H)`, where s = +1 for buy and -1 for sell, and H = the sum of non-null bucket volumes over the horizon (no shift when H = 0).
- Temporary impact (linear): `fillPrice_t = impactedMid_t * (1 + s*eta*executed_t/volume_t)`.
- Cash is signed (+ received, - paid). Execution shortfall is `sum fill*(price-arrival)` for a buy and the reverse for a sell. Execution bps = 10000 * shortfall / (arrival * filled), null when nothing fills.
- Opportunity cost = `unfilled * s*(finalImpactedMid - arrival)`, where finalImpactedMid is the last bucket mid with the permanent impact of all filled shares. Total bps = 10000 * (execution + opportunity) / (arrival * order quantity).
- Conservation: `filled + unfilled == quantity` is checked explicitly (raises `QUANTITY_CONSERVATION`, not an assert), and `quantityResidual` is reported as 0. `executionStatus` is `complete` or `incomplete_unfilled`.
- Baselines are built from `forecastVolumes` only; they never see scenario paths. TWAP gives floor(Q/H) per bucket, with the remainder going one share each to the earliest buckets. VWAP is Q*forecast_i/sum, floored, with the remainder assigned by largest fractional part (ties go to the earliest bucket). Arrival front-loaded is greedy from bucket 0: min(remaining, floor(cap*forecast_i)).
- The comparison reports, per schedule: per-scenario results, mean and worst (max) total shortfall bps, completion rate, and violations by type. `suppliedMinusBaseline` gives supplied - baseline for each metric. `rankingClaim` is "none"; there is no ranking beyond these numbers.

## Units and exactness
Shares are integers. Prices, cash, shortfall, bps, participation and completion are exact `{numerator, denominator}` ratios. A top-level `units` dict declares each unit. Inputs are never mutated.

## Failure states
`INPUT_FIELDS`, `INVALID_SIDE`, `INVALID_INTEGER`, `INVALID_DECIMAL`, `DECIMAL_RANGE`, `NONPOSITIVE_PRICE`, `INVALID_CURRENCY`, `PARTICIPATION_CAP_RANGE`, `IMPACT_RANGE`, `BUCKET_COUNT`, `BUCKET_INDEX`, `SCHEDULE_LENGTH`, `INVALID_SCHEDULE`, `FORECAST_PROFILE_ZERO`, `SCENARIO_COUNT`, `SCENARIO_HORIZON_MISMATCH`, `DUPLICATE_SCENARIO_ID`, `INVALID_ID`, `ASSURANCE_POLICY`.

## Tests
`tests/test_execution_sim.py` has 12 methods:
- hand-computed zero-impact two-bucket buy (50 bps) and sell (-50 bps);
- hand-computed impact case (prices 1030 / 1026.12, 284.48 bps);
- cap clipping, including fractional floor(49.95) = 49;
- negative / excess / after-horizon counts;
- missing liquidity giving `incomplete_unfilled` with opportunity cost;
- 200 deterministic pseudo-random schedules checking conservation and caps;
- TWAP/VWAP/front-loaded rounding;
- a three-scenario comparison (flat, shock with a volume drop, missing-liquidity gap);
- specific error codes;
- `proof_required` blocked;
- immutability.

Observed results: 12/12 for the module; the full quant suite ran 255 tests (243 before), all OK.

## Not claimed
These are arithmetic conformance tests, not evidence of predictive or investment utility. Any reported "savings" depend entirely on the declared fill and linear-impact assumptions. There is no latency, queue position, spread or adverse-selection model. Scenarios are synthetic. No RL training, held-out environment registration, data split or acceptance thresholds exist yet: these must be preregistered before any statistical run.

Gates for integrated acceptance:
- #81: versioned model/numerical contracts. No shared schema is introduced here.
- #73: result envelope and evidence ingestion.
- #67: CI tiers and collected-test enforcement.

No TypeScript/UI integration is included.
