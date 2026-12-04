# GF-M73 slice 2: bounded tabular Q-learning schedule policy (issue #185)

`gefi_quant.execution_policy.train_and_evaluate_policy`, version `execution-policy-1.0.0`. It trains a deterministic tabular Q-learning schedule policy on declared training scenarios of the slice-1 simulator (`execution-sim-1.0.0`, unchanged). The greedy policy is then evaluated on held-out scenarios next to the slice-1 TWAP, VWAP and front-loaded baselines. Simulation only: `routing: not_supported_simulation_only`. GF-M73 stays `experimentStatus: not_run`. Complete-workload proof is `unsupported_complete_workload`, and `requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.

## Inputs and compute bounds (validated, returned in `computeBounds`)
- `order` (slice-1 format), `forecastVolumes` (2–50 buckets, `BUCKET_BOUND`), `participationCap`.
- `trainScenarios` and `heldOutScenarios`: 1–20 each, `{id, buckets, temporaryImpact, permanentImpact, impactFamily}`, with the same horizon as the forecast. Training scenarios must use `linear` impact. Held-out scenarios may use `linear` or `square_root`.
- `learning`: `seed` (0..2^64-1), `episodes` (1..5000, `EPISODE_BOUND`), `learningRate` (0,1], `epsilon` [0,1], `remainingBins` (1..20, `BIN_BOUND`), `actionGrid` (1..11 strictly increasing decimals in [0,1], `ACTION_BOUND`), `curveChunk` (1..episodes).

## Decision rules (also returned in `rules`)
- **State.** `(bucket t, min(nBins-1, floor(nBins*remaining/Q)))`. Decisions are made in buckets 0..H-2. Remaining is the agent's own actual fills.
- **Action.** `a` in the grid. The proposed slice is `min(remaining, floor(a*floor(cap*forecast_t)))`. The policy and the baselines see only the forecast, the cap and their own fills, never scenario paths.
- **Final bucket.** Rule `force_remaining_up_to_cap`: propose `min(remaining, floor(cap*forecast_{H-1}))`. Its cost, plus the opportunity cost of any unfilled shares, is added to the reward of the last decision.
- **Reward.** `-10000 * incremental shortfall / (arrival * Q)`, in bps. Episode return = -totalShortfallBps under the slice-1 definitions.
- **Update.** One-step undiscounted Q-learning, `Q <- (1-alpha)Q + alpha(r + max Q(next))`, with next = 0 at the terminal step or when remaining = 0. Q starts at 0.0, and Q values are IEEE doubles. Greedy ties go to the lowest action index, so unvisited states choose `actionGrid[0]`. The number of such decisions is reported as `unvisitedStateDecisions`.
- **Exploration.** Constant-epsilon greedy with a self-contained 64-bit LCG seeded by `learning.seed`; no `random` module is used. Training episode e uses `trainScenarios[e mod nTrain]`.
- **Simulator.** Stepping is done by `_Env`, which mirrors slice-1 `_run` arithmetic exactly. Every held-out linear run is cross-checked against slice-1 `_run` (total bps, fills, violations); a mismatch raises `SIMULATOR_CONSISTENCY`.
- **Square-root family (evaluation only).** `fillPrice = impactedMid*(1 + s*eta*sqrtT(participation))`, where `sqrtT(x) = floor(sqrt(x)*10^12)/10^12` is computed by integer `isqrt`. It is deterministic, exact rational, and uses no floats. Permanent impact is the slice-1 linear rule.
- **Data split.** Ids must be unique across the two splits (`DUPLICATE_SCENARIO_ID`). A held-out scenario identical in content to a training scenario is rejected (`HELD_OUT_CONTENT_OVERLAP`). `scenarioAccess` counts simulator runs per scenario and phase, and any training access to a non-training id raises `HELD_OUT_LEAKAGE`.

## Output
- `training`: seed, episodes, decision steps, a `curve` of the exact mean episode return per declared chunk, and the full `qTable` with visits and greedy action.
- `heldOut.results`: per scenario, the learned greedy schedule, plus learned/TWAP/VWAP/front-loaded runs. Each run has proposed and executed schedules, status, fills, completion, execution/opportunity/total bps and violations by type.
- `heldOut.summary` and `heldOut.byFamily` (with `trainedOnFamily`): mean and worst bps, completion rate, violations, and learned - baseline mean bps.
- `rankingClaim: none`. Units are declared in `units`; money and bps are exact ratios. Inputs are never mutated, and the same seed gives identical output.

## Failure states
`INPUT_FIELDS`, `INVALID_INTEGER`, `INVALID_DECIMAL`, `INVALID_SEED`, `EPISODE_BOUND`, `BUCKET_BOUND`, `BIN_BOUND`, `ACTION_BOUND`, `ACTION_RANGE`, `ACTION_GRID_ORDER`, `LEARNING_RATE_RANGE`, `EPSILON_RANGE`, `CURVE_CHUNK_RANGE`, `FORECAST_PROFILE_ZERO`, `SCENARIO_COUNT`, `SCENARIO_HORIZON_MISMATCH`, `INVALID_IMPACT_FAMILY`, `TRAINING_FAMILY_NOT_LINEAR`, `DUPLICATE_SCENARIO_ID`, `HELD_OUT_CONTENT_OVERLAP`, `HELD_OUT_LEAKAGE`, `SIMULATOR_CONSISTENCY`, `QUANTITY_CONSERVATION`, plus the slice-1 order, bucket and impact codes.

## Tests and reference studies
`tests/test_execution_policy.py` has 12 methods:
- hand-derived two-bucket rising case (trade all in bucket 0) and falling case (wait);
- a greedy training curve with epsilon 0 (-750, 0);
- square-root arithmetic, checked against an independent Decimal sqrt;
- the stepper against slice-1 `simulate_execution` on 60 pseudo-random schedules;
- same-seed identity and different-seed difference;
- bounds and error codes;
- held-out isolation through counters, with the training object unchanged when the held-out set changes;
- quantity conservation;
- `proof_required` and immutability;
- both reference-study specs.

New input specs:
- `tests/reference_studies/execution-sim-2026-12-04-inputs.json`: 7 cases for `simulate_execution`;
- `tests/reference_studies/execution-policy-2026-12-04-inputs.json`: 8 cases.

No receipts are recorded here.

Observed: 12/12 for the module. The full quant suite ran 410 tests, all OK; this worktree ran 398 tests before the change.

## Not claimed / limitations
- These are arithmetic and determinism conformance tests on synthetic scenarios. They give no evidence of predictive or investment utility, and no ranking is inferred.
- The reward inherits the slice-1 total-shortfall definition, which marks unfilled shares at the final impacted mid and has no completion penalty. A learned policy can therefore prefer under-execution; an unrecorded exploratory 50-bucket run did so. Read every result together with its completion rate.
- Tabular states ignore prices and volumes. Constant epsilon and alpha are used, with no convergence guarantee and no hyperparameter search. The worst-case cost at the bounds is about 245k simulated steps.
- There is no latency, spread, queue or adverse-selection model. Preregistered splits and acceptance thresholds are still required before any statistical run.

Gates are unchanged:
- #81: versioned contracts.
- #73: result envelope and evidence.
- #67: CI tiers.

No TypeScript/UI integration is included.
