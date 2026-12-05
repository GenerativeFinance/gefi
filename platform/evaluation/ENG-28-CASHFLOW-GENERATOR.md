# ENG-28 (#87): conditional cash-flow generator experiment

**Result:** final holdout attempt 1 **passed** every registered criterion of protocol
`eng28-cashflow-generator` v1 for `cashflow-generator-1.3.0`. The claims cover this explicit
synthetic population only. No real-world forecasting, benefit or profitability claim is made.
The complete generator's proof status is **unsupported**: `proof_required` returns
`blocked` / `UNSUPPORTED_CAPABILITY`.

## What is generated

| Item | Declaration |
|---|---|
| Target | Monthly operating receipts and payments in USD minor units for the 6 months from the origin. Closing operating cash = observed opening cash + cumulative receipts − payments, exact in integers. The scored quantity is the 6-month cumulative net. |
| Conditioning | Reported monthly history before the origin (receipts, payments, stress flags), opening cash at the origin, and the scenario condition: a stress flag per horizon month (scored with the realised macro stress path). |
| Generator | `gefi_quant.cashflow_generator`, method `seasonal_ar_bootstrap`. Per entity, log receipts are regressed on a trend, one annual harmonic and stress, refitted without outlier months. AR(1) residuals are driven by bootstrapped innovations, and outlier months are drawn as jumps. Payments are fixed plus variable cost with paired residuals. Coefficient uncertainty is drawn per path. |
| Baseline | Method `seasonal_naive_bootstrap`: the last observed same month, scaled by one bootstrapped year-over-year log change per path. Same inputs; it ignores the condition by design. |
| Data | `evaluation/synthetic_cashflow_dgp.py` (`synthetic-cashflow-dgp-1.0.0`, seed 87). 240 entities, 2019-01..2026-12, three declared stress episodes, 1% missing reports, lump receipts, a quarterly pattern and December bonuses. The generator does not model the quarterly pattern or the bonuses; it approximates lumps only by drawing detected outlier months as jumps. Entity growth `trend` is Gaussian with mean 0.003 and SD 0.004 per month (see the correction below). |
| Partitions | Development: entities e000–e079, origins 2023-01..2024-04. Final: entities e080–e239, origins 2025-01..2026-07, quarterly. Entity and time holdout. |
| Cutoff | Data for months before the origin only. The producer refuses later months (`HISTORY_CUTOFF`), `backtest.rolling_origin` checks feature, vintage and horizon timestamps, and a canary future month must be refused. |
| Cash semantics (#65/#113) | Static runway (opening cash ÷ last observed monthly net burn: `finite`, `unbounded`, `missing`, `nonpositive_opening_cash`) is reported beside, never as, the projected zero-cash crossing of generated paths (closing operating cash ≤ 0, absent new financing). |

## Final holdout, attempt 1

Provenance:
- Run from clean commit `5d0a743`, which is also the protocol registration commit.
- Protocol digest `523d8b74…5f14`; synthetic data digest `3be93cd4…eda8`; fold manifest `b847ebd5…06e6`.
- Population: 976 scored units from 153 entities. 144 units were excluded by the registered rules: 89 with ineligible history, 55 with missing labels. All excluded units are listed in the result file.

### Registered criteria

| Criterion | Value | Denominator | Threshold | Outcome |
|---|---|---|---|---|
| Scaled CRPS, model − baseline | −0.195 months of receipts; 95% entity-cluster interval [−0.220, −0.172] | 976 units, 153 clusters | interval < 0 | passed |
| Accounting identity violations | 0 | 5,856,000 path-months | = 0 | passed |
| Negative flow violations | 0 | 5,856,000 path-months | = 0 | passed |
| Re-execution mismatches | 0 | 1,952 outputs | = 0 | passed |
| Information-cutoff violations | 0 | 976 units + canary | = 0 | passed |
| Missing generator outputs | 0 | 976 units | = 0 | passed |
| 90% interval coverage | 0.868 | 976 | [0.86, 0.94] | passed |
| 50% interval coverage | 0.454 | 976 | [0.44, 0.56] | passed |
| Realised below model 5% quantile | 0.052 | 976 | [0.02, 0.08] | passed |
| Stress-sensitivity sign violations | 0 | 976 | = 0 | passed |
| Wall time | 107 s | — | ≤ 900 s | passed |
| Peak RSS | 71 MB | — | ≤ 1 GiB | passed |

### Descriptive (not thresholded)

- **Mean scaled CRPS:** model 0.212, baseline 0.408. By regime, the difference is −0.182 for normal horizons (562 units) and −0.214 for stress horizons (414).
- **Seed dispersion:** across seeds 8701, 8702 and 8703 the primary difference is −0.197 to −0.195, sample SD 0.0009.
- **Lower tail:** the model's 5% pinball loss minus the baseline's is −0.032 months of receipts, interval [−0.035, −0.028].
- **Baseline calibration:** baseline 90% coverage is 0.948. The baseline is too wide, while the model is slightly narrow.
- **Zero-cash crossing:** only 11 crossings were observed among 976 units, so this is weak evidence.
  - Brier scores: model 0.00014, baseline 0.0022.
  - The static-runway rule (runway ≤ 6 months ⇒ crossing) scores 0.0114 on 969 units with a runway.
  - Static runway statuses: 776 `unbounded`, 193 `finite`, 7 `missing`.
- **Stress effect:** with common random numbers, the median relative error of the generated stress effect against the true effect is 8.4%.
- **Disclosure:** 0 of 488,000 generated paths copy a 6-month window of the entity's own history exactly. The data are synthetic, so this is a sanity check only.
- **Secondary #86 comparison** (`compare_forecasts`, medians, absolute loss):
  - Status `passed`: mean loss difference −0.271, block-bootstrap interval [−0.308, −0.234].
  - Diebold–Mariano statistic −17.4.
  - Caveat: this interval and statistic treat the 976 rows as one series ordered by origin. Entities scored at several origins are not resampled as clusters, which the registered primary does.
  - Post-hoc entity-cluster reanalysis (#86 cluster resampling; `eng28_secondary_reanalysis.py`, output `results/eng28/final-attempt-1.secondary-cluster-reanalysis.json`). It first reproduces the stored moving-block result exactly, then reruns the comparison with one cluster per entity. Result: interval [−0.303, −0.238], 153 clusters; cluster-robust t −15.8 on 152 degrees of freedom; status still `passed`. Per-entity persistence in this loss difference is weak, so the secondary conclusion is unchanged. This is not a registered criterion and not a new holdout read.
  - The retained file's `secondaryComparison.limitations` contains the #86 library's fixture text "no model experiment advanced". It does not describe this run. Later runs replace it with this run's own limitations; the retained attempt is not rewritten.

### Representative failure cases (model worse than baseline)

- **`e093@2025-07` (stress):** the realised cumulative net was USD 446,267, far above the model's 5–95% range of 87,565–188,868.
- **`e089@2025-04` (stress):** the realised value was +USD 16,090 against a model range of −92,013 to −45,825.
- **`e092@2025-01` (normal):** the realised value was USD 176,424 against a model 95% quantile of 83,018.

In all three the realised value lies above the model's upper quantile. The causes are not attributed.
The worst five are listed in the result file.

### Limitations

- The intervals remain somewhat narrow: 0.868 and 0.454 against nominal 0.90 and 0.50, inside their bands.
- The generator's functional form is close to the synthetic process, which favours it. The quarterly pattern and bonuses are unmodelled; lumps are approximated by an empirical jump draw.
- Coefficient uncertainty is a Gaussian approximation with an AR(1) inflation.
- Bitwise reproducibility is claimed for one platform and Python build only (CPython 3.13, Linux x86_64).
- Nothing here is evidence about real entities.

## Corrections after the final attempt (review, 2026-12-04)

The retained result files are unchanged. These corrections change no registered criterion, threshold or outcome.

- **Declared DGP semantics.** The protocol's `"trend": [0.003, 0.004]` looks like the other [low, high] ranges, but the process draws it as N(mean 0.003, SD 0.004). Under seed 87 the entity trends run from −0.0094 to +0.0142 per month: 44 of 240 are negative and 29 lie inside [0.003, 0.004]. The final attempt was produced under this Gaussian draw. The registered protocol file is not edited, because its digest identifies the registration.
- **Generator 1.3.1.** Generated amounts, running balances and cumulative net are now checked against the int64 minor-unit range (`AMOUNT_RANGE`). A horizon past 9999-12 raises `DATE_RANGE`. Version 1.3.0 returned `computed` with out-of-range closing cash on extreme valid inputs. On the development population, 1.3.1 reproduces development attempt 4 (1.3.0) exactly: same unit-score digest, metrics and decision, apart from wall time and memory. The final result stays a 1.3.0 result. The runner now refuses a final stage whose protocol binds a different generator version, so protocol v1 admits no further holdout run.
- **#73 handoff.** `states.computation` is now the #73 plan-level rule applied to the mapped criteria, so it is always a #73 `Status`. `registeredStatus` keeps the protocol's status: development attempt 1 is `incomplete` there and `failed` under #73. The primary criterion's threshold is the largest float below 0, so #73 `lte` passes exactly when the upper bound is < 0. One boundary still differs (`boundaryNote`): a lower bound of exactly 0.0 is inconclusive in the protocol and failed in #73.
- **Attempt numbering.** `final-attempt-1.contract.json` matched the old attempt glob, which would have numbered the next holdout read 3. Only `<stage>-attempt-N.json` files now count.

## All attempts (retained)

| Attempt | Generator | Status | Finding |
|---|---|---|---|
| development 1 | 1.0.0 | incomplete | False `singular_design` on unscaled minor-unit columns (4 units); lump receipts collapsed the AR estimate (0.05 vs a true mean of 0.40); coverage 0.73/0.35 |
| development 2 | 1.1.0 | failed | Scaled, outlier-robust fit; coverage 0.81/0.40 |
| development 3 | 1.2.0 | failed | Moving-block innovations narrowed the intervals (0.75/0.39); withdrawn |
| development 4 | 1.3.0 | passed | Coefficient uncertainty propagated; coverage 0.862 (bound 0.86) |
| **final 1** | **1.3.0** | **passed** | This page |

Thresholds, baseline, partitions, seeds and the synthetic process are unchanged since the first committed protocol. Before that commit, one reduced development smoke run (100 paths, not retained) preceded only the development-purpose wording and the registration flag. The holdout was read once.

## Files and commands

- Protocol: `evaluation/protocols/eng28-cashflow-generator-v1.json`. Results: `evaluation/results/eng28/*.json`.
- `final-attempt-1.contract.json` maps the result to #73 `ExperimentPlan` criteria and `ExperimentResult` metrics. Each `within` band becomes a gte and an lte criterion. The primary becomes lte on its interval, with the largest float below 0 as threshold. A test checks, for all five stored attempts, that the #73 rule reproduces every registered per-criterion outcome and gives the plan-level computation state. It also tests the primary boundaries.
- `example-output.json` is an actual generator output (1.3.0) for holdout unit `e089@2025-07`, with paths reduced to 3 for display. Its static runway is `unbounded` while the stress-conditioned paths project about −USD 112k cumulative net, which shows why the two are kept apart.
- Bounded PR suite: `evaluation/tests/test_cashflow_generator_experiment.py` (16 tests, about 2 s) and `services/quant-engine/tests/test_cashflow_generator.py` (10 tests).
- Larger evaluation (about 2 minutes on one CPU), from `platform/`:
  - `PYTHONPATH=evaluation:services/quant-engine python3 evaluation/cashflow_generator_experiment.py --stage development`
  - `PYTHONPATH=evaluation:services/quant-engine python3 evaluation/cashflow_generator_experiment.py --stage final`
  - The final stage requires a registered, committed protocol, a clean tree and a protocol that binds the current generator version; it then appends a new attempt. Protocol v1 binds 1.3.0 and the code is 1.3.1, so v1 admits no further final run.

## Not established

- Durable protocol and holdout-use storage and ExperimentResult admission (Session 01 lifecycle, Session 02 admission through #73).
- Catalogue or UI availability.
- Real or permitted datasets.
- Financing events in generated paths.
- Multi-entity dependence.
- Any proof relation for the generator.
