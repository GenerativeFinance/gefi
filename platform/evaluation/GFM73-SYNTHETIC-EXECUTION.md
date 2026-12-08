# GF-M73-SYN1: held-out synthetic execution study

Refs #185 and #81. **The registered study failed for all five seeds.** This is
a completed conditional simulator experiment, not market evidence or complete
GF-M73 delivery. The full empirical market experiment remains `not_run`.
Existing execution producers, accepted numerical studies and shared contracts
remain unchanged. No order routing or brokerage connection exists.

## Registration before scoring

Frozen evaluator/protocol/input source:
`3467c184522deabe20d457aeddb0a7b678c9d57c`, based on maine3493188.
Registration was pushed and GitHub read back before final training. The
[registration comment](https://github.com/GenerativeFinance/gefi/issues/185#issuecomment-7487839601)
was created at2026-12-07T15:58:46Z. Saved server metadata verifies that this
preceded every actual attempt's `startedAt`.

- Protocol canonical SHA256:
  `76ce8b12dba4f43ec06b9fdc303b96a73026ca6e71b75291b04105e85f9f8d5f`.
- Input canonical SHA256:
  `ff7cb752be086a7abff83b6b94b5ef47b98eade0ec1f0365297800b3ab4079f6`.
- Exact attempts: `final-seed-7301` through `final-seed-7305`, all predeclared.
- Only toy/development seed185999 and two-bucket arithmetic tests ran before
  registration. No final outcome selected inputs, thresholds or a winning seed.

The protocol uses the existing `ProtocolLedger` attempt/holdout rules. Its
2020/2021/2022/2023 windows are **synthetic split labels**, not observed market
dates. The split has4 training IDs, no validation/model selection and20 test
IDs. Harness features are fixed forecast volumes; its dummy labels bind the
population only and are never predictive targets or MSE scores.

This is local reference registration. Atomic durable admission, tenant policy,
shared result-envelope acceptance and product availability were not performed.

## Declared model and cohort

Unchanged `execution-policy-1.0.0` learns tabular Q values from4 linear-impact
training scenarios. Five fixed learning seeds each run500 episodes, alpha.2,
epsilon.3,5 remaining bins and actions0/.25/.5/1 over8 buckets. The original
training reward has no completion penalty and is deliberately not tuned here.

The authored generator `random.Random(18507301)` independently draws4 held-out
market paths, then derives5 cases each: base, price/liquidity shock, two missing
buckets, all liquidity unavailable and thin infeasible liquidity. Two paths
use linear impact, two square-root impact with separately specified parameters.
They share an implementation; they are **not independently calibrated market
simulators**. There are no external, personal or licensed market records.
The scenario process is untrained synthetic, not a learned generative model.

Buy400 shares vs arrival10000 USD minor/share, cap.1, forecast1000 per bucket.
Impact parameters and100bps per-unfilled-share penalty are explicit. Spread,
broker fee, latency and borrow/funding are **excluded with declared zero inputs**,
not measured to be zero. Horizon realized volume normalizes the simulator's
impact model; it is not an observable/calibrated execution feature for a live
policy. Baselines see the forecast, not future realized volume.

TWAP and forecast-volume VWAP have the **same schedule** under this flat volume
forecast; their identical cost comparisons are not two independent benchmarks.
Arrival front-loaded results are also retained. A different forecast-profile
study needs a new protocol and independently frozen holdout, not reuse for tuning.

The12 cases with input capacity at least400 enter completion and paired mean
cost criteria. All20 enter exact cash/constraint checks and equally weighted
0.9 VaR/expected shortfall. No case is dropped because of its observed outcome.
Derived cases share4 market clusters and seeds share the same test cohort;
100 seed/case combinations are not100 independent market observations.

## Actual outcome

| Seed | Feasible full completion | Penalized learned minus TWAP/VWAP (bps) | Full-cohort0.9 ES (bps) | Study status |
|---|---:|---:|---:|---|
| 7301 | 0/12 | +29.610789 | 228.341481 | failed |
| 7302 | 0/12 | +42.791430 | 280.277192 | failed |
| 7303 | 0/12 | +50.655363 | 285.674899 | failed |
| 7304 | 0/12 | +44.712972 | 268.402429 | failed |
| 7305 | 0/12 | +45.340938 | 269.098889 | failed |

Positive cost difference is worse. Full-cohort penalized VaR is119bps for all
five seeds; exact rational ES and every case's completion trajectory are saved.
The registered requirements were at least95% full completion on feasible cases
and no worse mean penalized cost than TWAP/VWAP. Every seed fails both.

All attempts have zero population mismatches, independent cash/quantity
comparison mismatches, tail mismatches, executed constraint violations and
training-identity leakage. Executed constraints differ from **proposed** slices
that the simulator clips; all proposal-clip counts remain visible. A passing
bookkeeping check does not override the failed policy result.

No winning seed, retuning or final rerun followed. Descriptive seed ranges are
retained, with no market confidence interval or significance claim. The original
unpenalized reward permits under-execution; these results establish failure on
this cohort, not a general causal attribution or market-profit conclusion.

## Independent verification and provenance

The evaluator reconstructs shocks and missing-liquidity cases from inputs and
recomputes quantities, price impact, cash shortfall, terminal opportunity cost,
completion penalty and VaR/ES using exact Fractions without producer helpers.
It checks10 returned cash/quantity fields per case/policy: **4000 comparisons**
across5 attempts. It checks40 tail summaries and3200 executed bucket constraints.
The square-root family uses its explicitly specified12-decimal floor rule.

Each seed's direct policy run retains Q table, visits and training curve. The
stress wrapper performs a second, preregistered deterministic training execution;
configuration and learned schedules must agree. Actual totals: **35000 training
decision steps,800 retained policy-result rows**,1200 stepper evaluation rollouts
plus600 internal linear `_run` consistency checks. These are implementation
executions, not independent statistical samples. The sum of five recorded
attempt wall times is0.541499917046167 seconds on CPython3.11.16/macOS arm64.

Evidence:

- `protocols/gfm73-synthetic-execution-v1*.json`: frozen registration/inputs.
- `results/gfm73-synthetic-execution-v1/`: immutable started records, five complete
  attempts, raw input snapshot and summary with actual file digests.
- `results/gfm73-synthetic-execution-verification/`: GitHub registration readback,
  environment/binary identity, actual commands/logs and independent read-only
  attempt/input/configuration/seed/population/criteria verification.
- `execution_holdout_readback.py`: verifies all declared attempt identities and
  measurements **without retraining or rescoring the model**.

Actual tests:5 development methods before registration;8 study/readback methods
after execution; **45/45 including existing harness/backtest integration tests**.
Mutation cases detect altered cash, quantities, tails, training access, case
population, seeds, input/configuration digests, split, protocol/criteria, summaries
and fabricated full-model success. Read-only tests prohibit model training and
execution calls. Existing PR collection picks up the new evaluation tests.

```sh
# Already executed once from clean committed source; do not repeat final scoring.
PYTHONPATH=platform/evaluation /private/tmp/s03-phaseb-python/bin/python \
  platform/evaluation/execution_holdout_study.py --run-final
# Normal reproducible verification; consumes retained outcomes without training.
PYTHONPATH=platform/evaluation /private/tmp/s03-phaseb-python/bin/python \
  platform/evaluation/execution_holdout_readback.py
PYTHONPATH=platform/evaluation:platform/evaluation/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_execution_holdout_study test_execution_holdout_retained test_harness test_backtest -v
```

## Remaining original acceptance

S02 can review these fixed per-attempt expected criteria, observed values,
denominators, units, population and artifacts for shared ingestion. Preserve
each failed status, the distinct study scope and full-model `not_run`. S01 must
provide durable authorized execution/attempt admission under the existing
contracts; the reference ledger is not a concurrency or tenant boundary.

Remaining #185 criteria include closed production declaration/admission,
durable result envelopes and genuine shared product exposure, approved realistic
timestamped fill/impact/latency/borrow assumptions, independent calibrated
execution environments and broader permitted-data validation. A completion-aware
reward or new state/action policy is a new candidate needing reviewed study
identity and an independent holdout. Nothing here upgrades privacy, proof,
profitability, live trading or full model acceptance. The issue remains open.
