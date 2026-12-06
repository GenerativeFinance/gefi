# GF-M01 synthetic vintage replay

The [protocol](protocols/gfm01-vintage-replay-v1.json) froze exact generator parameters at `0fad1a51`, before any execution. `macro_nowcast-1.0.0` forecasts separate GDP growth, inflation and unemployment series on two synthetic geographies. It replays the first and second indicator horizons using timestamps and rolling eight-quarter training. The benchmark is the latest target release available at each origin. Scores use the first release of the target, and an unseen-value canary changes every future release without changing the information set, model estimate, interval, benchmark or news. The configuration digest correctly changes with the input bytes.

The development attempt passed. The [final attempt](results/gfm01-vintage-replay/final-attempt-1.json) at `24e12358` scored all 96 origins, with zero released targets at their forecast origin and zero future-release canary mismatches. The registered result is `failed`. The unemployment model's MAE exceeded the matching benchmark. No pooled score combines the three target units.

| Target | Scored | Model MAE | Last-release MAE | Empirical coverage |
| --- | ---: | ---: | ---: | ---: |
| GDP growth | 32 | 0.3424 | 0.6381 | 90.6% |
| Inflation | 32 | 0.4263 | 0.4663 | 84.4% |
| Unemployment | 32 | 0.3965 | 0.3619 | 93.8% |

Retained files include RMSE, coverage and absolute revision by geography and horizon and exact per-origin estimates and labels. The initial development invocation stopped before writing an artifact because the producer path was resolved below the evaluation directory. The path fix did not change the study, population, metrics, or thresholds. Separate development and final artifacts were written once after the fix. Eleven model and replay checks passed with Python 3.12.14.

Real validation needs a licensed, timestamped, geography-specific indicator snapshot plus GDP, inflation and unemployment releases with authentic first and revised vintages. Each target needs an approved transform and release convention. Deployment also requires durable model and data identity, reviewed metrics and a connected UI. The complete-workload proof remains unsupported. This synthetic failure is retained without an empirical or product-level claim.
