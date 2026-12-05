# GF-M08 mortgage default and prepayment as competing outcomes (#121)

**Final attempt 1: failed.** The registered model beats constant hazards on prepayment in all three test populations,
but not on default. In two populations it is worse than the baseline on expected investor cash.

All seven integrity criteria passed: reconciliation, censoring accounting, canaries, split, re-execution, producer
cross-check and fit availability.

The findings apply only to the declared synthetic process `synthetic-mortgage-dgp-1.0.0`. They do not apply to any
real servicer, market or borrower population.

| | |
|---|---|
| Protocol | `protocols/gfm08-mortgage-competing-risk-v1.json`, registered 2026-12-05T12:11:00Z in commit `236c7be`, sha256 `6bf730752d2b37c0217ca0928cda142ba0c2797ee856f14512fb316580c12cc9` |
| Dataset | `synthetic-mortgage-dgp-1.0.0`, seed 121: 10,800 loans, 401,389 loan-month records, sha256 `6a429ad058b186145ba623947929f98b13dc9633b65ffc13cb5292da904633ff` |
| Producer | `gefi_quant.mortgage_hazard` `mortgage-hazard-1.0.0`; file digests below |
| Attempts | `results/gfm08-mortgage-competing-risk/development-attempt-1.json` (development_inconclusive) and `final-attempt-1.json` (failed). Both runs are retained and neither has been rerun. |
| Final run | source `713a082`, clean tree, Python 3.13.18; 192.6 s wall, 191.1 s CPU, 513 MB max RSS |

Producer file sha256:

| File | sha256 |
|---|---|
| `gefi_quant/mortgage_hazard.py` | `ff61cae7f4f61ec60b6376c5fb18164ed8e95ea7bcc536a06fdf52e2b7489f1d` |
| `gefi_quant/glm_fit.py` | `68504c989576fe258942c7ee6f199e20ab07165fe77c87191ee718607163dc77` |
| `gefi_quant/cash.py` | `4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f` |
| `gefi_quant/reference_common.py` | `92756ad81238b21b7dcd78ed8a7e3262a61d87755ed7ebc03779197f09e1047c` |
| `gefi_quant/forecast_common.py` | `ef8438dcbc7be2adc02c7bb952f5ee4d3058a35b41af9f8ef7192551f1590fb9` |

## Commands

From `platform/`:

```bash
# PR-CI (reduced population, development partitions only; about 7 s)
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest evaluation/tests/test_mortgage_competing_risk_experiment.py
```

```bash
# Development attempt (about 45 s)
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/mortgage_competing_risk_experiment.py --stage development
```

```bash
# Full study (about 3.5 min; needs the committed protocol and a clean tree; appends final-attempt-N.json)
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/mortgage_competing_risk_experiment.py --stage final
```

The PR-CI tests are in the existing `python-evaluation-tests` lane of `ci/run.py`.

## Design (as registered before any run)

**Data.** The data is a synthetic population of fixed-rate, 30-year level-payment mortgages:
- 6 servicers, each originating 30 loans a month from 2027-01 to 2031-12, observed monthly to 2033-12.
- 3 regions with declared house-price paths. Region R2 falls 0.8% a month from 2030-01 to 2031-06.
- A declared market-rate path that falls to 2029-12 and rises to 2031-06.

Each month at age 1 or more, a loan stays current, defaults or prepays, from multinomial-logit hazards in:
- age (a hump for default, a ramp for prepayment);
- current LTV;
- an S-curve in rate incentive;
- a servicer effect.

The hump, the S-curve and the servicer effects are not linear terms of the producer's model.

**Outcomes and window.** Default and prepayment are competing terminal events. Follow-up starts at a start month s and
covers months s+1 to min(s+36, the data as-of date). Results are reported at 12, 24 and 36 months.

**Right censoring.** Observation ends in three ways other than an event:
- *Servicing transfer.* The month's outcome is unknown, so the loan is observed through the month before.
- *The data as-of date, 2033-12.* Loans originated in 2031 cannot reach 36 months.
- *The training information cutoff.* Training months after it are never read.

Censoring is independent of the loan's events by construction.

**Partitions.**

| Population | Servicers | Vintages | Start | Observed through |
|---|---|---|---|---|
| Training | S1–S4 | 2027–2029 | — | 2029-12 |
| Later vintages | S1–S4 | 2030–2031 | origination | 2033-12 |
| Held-out servicers | S5–S6 | 2027–2029 | origination | 2033-12 |
| Later calendar period | S1–S4 | 2027–2029 | 2030-01, loans current then | 2033-12 |

The development stage fits S1–S4 vintages 2027–2028 through 2028-12, and validates on the 2029 vintage through 2029-12.

**Projection.** Each test loan is projected from its scheduled balance at its age at s, with its remaining term. The
scenario is matched to the realised path over its window:
- the mean market rate;
- the region's geometric mean house-price change;
- the property value indexed to s;
- the mean loss severity of training defaults (0.338134).

**Baseline.** Constant monthly hazards, log(defaults/current) and log(prepays/current), from the same 62,910 training
loan-months. The baseline uses the same projection call and the same scenario.

**Metrics.** The study reports:
- *Aalen-Johansen cumulative incidence* against the mean predicted incidence.
- *IPCW integrated Brier score per cause.* The censoring Kaplan-Meier G is estimated once per population. The score
  covers months with G ≥ 0.2, which here is every month 1–36 in each population.
- *Expected against realised investor cash* over each loan's observed months.
- *Loan bootstrap intervals*: 1,000 replications at 95%.

## Training fit (final)

The training set is 4,200 loans. Another 120 loans were originated in the cutoff month, so they have no month at risk.

The fit used 62,910 loan-months: 107 defaults, 906 prepayments and 61,897 current. A further 167 servicing-transfer
months were excluded and counted. The fit converged.

| Hazard | Intercept | Age | LTV | Incentive |
|---|---|---|---|---|
| Default | −9.914 | +0.0565 | +4.021 | −0.187 |
| Prepay | −4.423 | +0.0347 | −1.037 | +0.415 |

The training window covers ages up to 35 months only, where default hazard is still rising. The linear age term then
carries that rise into ages the training window never reached.

## Results (final attempt 1)

### Event counts

| Population | Loans | Defaults | Prepaid | Censored < 36 | Reached 36 | Excluded |
|---|---|---|---|---|---|---|
| Later vintages | 2,880 | 165 | 587 | 1,075 | 1,053 | 0 |
| Held-out servicers | 2,160 | 141 | 703 | 151 | 1,165 | 0 |
| Later calendar period | 3,060 | 192 | 644 | 240 | 1,984 | 1,260 not current at 2030-01 (already terminated or censored) |

Most censoring before 36 months in later vintages is administrative: the 2031 vintage reaches the as-of date first. The
censoring survival G(36) is 0.52 for later vintages, 0.91 for held-out servicers and 0.91 for the later calendar period.

### Cumulative incidence at 12 / 24 / 36 months

Observed values are Aalen-Johansen estimates, with 95% bootstrap intervals at 36 months. Model and baseline values are
mean projected probabilities. Survival + default + prepay = 1 at every month, for every projection and every
Aalen-Johansen estimate.

| Population | Outcome | Observed | Model | Baseline |
|---|---|---|---|---|
| Later vintages | Default | 1.9% / 4.1% / 6.6% [5.6, 7.5] | 2.0% / 5.2% / 9.8% | 1.9% / 3.4% / 4.7% |
| | Prepay | 6.0% / 14.5% / 23.1% [21.3, 24.8] | 7.9% / 18.6% / 31.8% | 15.8% / 28.9% / 39.6% |
| Held-out servicers | Default | 2.2% / 4.7% / 6.8% [5.7, 7.9] | 1.9% / 4.9% / 9.3% | 1.9% / 3.4% / 4.7% |
| | Prepay | 10.4% / 23.7% / 34.1% [32.1, 36.2] | 9.6% / 22.1% / 36.9% | 15.8% / 28.9% / 39.6% |
| Later calendar period | Default | 2.5% / 4.9% / 6.6% [5.7, 7.5] | 4.5% / 10.9% / 18.8% | 1.9% / 3.4% / 4.7% |
| | Prepay | 12.9% / 17.6% / 21.8% [20.3, 23.4] | 11.9% / 25.4% / 38.6% | 15.8% / 28.9% / 39.6% |

### Registered criteria: IPCW integrated Brier, months 1–36 (model − baseline; below zero favours the model)

| Population | Default difference [95%] | Result | Prepay difference [95%] | Result |
|---|---|---|---|---|
| Later vintages | +0.00030 [−0.00015, +0.00074] | inconclusive | −0.02088 [−0.02251, −0.01920] | passed |
| Held-out servicers | −0.00037 [−0.00090, +0.00016] | inconclusive | −0.00901 [−0.01112, −0.00693] | passed |
| Later calendar period | +0.00362 [+0.00240, +0.00471] | **failed** | −0.01361 [−0.01614, −0.01092] | passed |

### Error in expected mortgage cash flows

Expected investor cash (interest + scheduled principal + prepaid principal + recovery) is compared with realised cash,
summed over each loan's observed months. Relative error = (expected − realised) / realised.

| Population | Realised to 36 months (USD) | Model error 12 / 24 / 36 | Baseline error 12 / 24 / 36 | \|model\| − \|baseline\| at 36 [95%] | Result |
|---|---|---|---|---|---|
| Later vintages | 379,966,169 | +10.6% / +5.8% / +3.4% | +60.9% / +32.1% / +17.2% | −0.138 [−0.145, −0.121] | passed |
| Held-out servicers | 366,751,209 | −11.7% / −16.6% / −16.2% | +18.1% / −3.3% / −13.0% | +0.032 [+0.026, +0.039] | **failed** |
| Later calendar period | 402,956,112 | −9.4% / +11.2% / +21.0% | +2.0% / +12.2% / +12.2% | +0.089 [+0.077, +0.100] | **failed** |

Cash error by component at 36 months (model / baseline):

| Population | Interest | Scheduled principal | Prepaid principal | Recovery |
|---|---|---|---|---|
| Later vintages | −14.0% / −20.5% | −14.7% / −22.4% | +13.1% / +59.4% | +36.6% / −29.4% |
| Held-out servicers | −17.1% / −21.0% | −17.1% / −22.2% | −18.6% / −5.1% | +5.6% / −42.5% |
| Later calendar period | −23.7% / −21.8% | −24.1% / −23.3% | +36.5% / +50.0% | +123.5% / −40.7% |

In every population both projections under-predict interest and scheduled principal. These accrue only on surviving
loans, and both projections under-project 36-month survival:

| Population | Observed | Model | Baseline |
|---|---|---|---|
| Later vintages | 70% | 58% | 55% |
| Held-out servicers | 59% | 54% | 55% |
| Later calendar period | 72% | 43% | 55% |

The model's main cash error in the later calendar period is recovery (+124%). This follows from its 36-month default
projection: 18.8% projected against 6.6% observed.

### By vintage and servicer (36 months; observed / model / baseline)

| Population | Group | Loans | Default | Prepay | Cash error model / baseline |
|---|---|---|---|---|---|
| Later vintages | 2030 | 1,440 | 7.1% / 11.6% / 4.7% | 13.1% / 24.9% / 39.6% | +24.4% / +48.8% |
| | 2031 | 1,440 | 6.1% / 7.9% / 4.7% | 35.8% / 38.8% / 39.6% | −11.9% / −5.7% |
| | S1 | 720 | 7.5% / 9.7% / 4.7% | 19.1% / 31.6% / 39.6% | +13.7% / +29.4% |
| | S2 | 720 | 5.8% / 9.9% / 4.7% | 21.6% / 31.9% / 39.6% | +8.8% / +22.9% |
| | S3 | 720 | 4.7% / 9.6% / 4.7% | 28.2% / 32.0% / 39.6% | −5.3% / +7.3% |
| | S4 | 720 | 8.3% / 9.9% / 4.7% | 23.4% / 31.9% / 39.6% | −1.6% / +11.6% |
| Held-out servicers | 2027 | 720 | 5.7% / 6.2% / 4.7% | 53.2% / 50.0% / 39.6% | −27.5% / −34.9% |
| | 2028 | 720 | 6.5% / 9.1% / 4.7% | 33.4% / 36.9% / 39.6% | −16.3% / −12.8% |
| | 2029 | 720 | 8.3% / 12.6% / 4.7% | 16.0% / 23.7% / 39.6% | +5.9% / +29.7% |
| | S5 | 1,080 | 9.3% / 9.9% / 4.7% | 26.7% / 36.5% / 39.6% | −4.3% / −1.3% |
| | S6 | 1,080 | 4.4% / 8.7% / 4.7% | 41.6% / 37.2% / 39.6% | −26.1% / −22.8% |
| Later calendar period | 2027 | 668 | 5.5% / 20.5% / 4.7% | 42.9% / 62.3% / 39.6% | −0.8% / −32.0% |
| | 2028 | 1,061 | 7.1% / 20.8% / 4.7% | 22.2% / 40.8% / 39.6% | +23.7% / +8.1% |
| | 2029 | 1,331 | 6.7% / 16.4% / 4.7% | 10.9% / 25.0% / 39.6% | +38.7% / +57.9% |
| | S1–S4 | 753–783 each | 5.5–7.8% / 18.2–19.4% / 4.7% | 21.5–22.1% / 37.9–39.1% / 39.6% | +18.8 to +24.3% / +10.4 to +15.0% |

The pooled model does not separate servicers: its projected default for S5 and S6 is 9.9% and 8.7%, against 9.3% and
4.4% observed. S6's prepayment is under-projected. Per-group cells have no intervals; they are descriptive.

### Producer cross-check

`evaluate_hazards` ran on the later-vintage population with the model's projections. It matched the harness's
implementation of its complete-case rule exactly: included and censored counts and Brier per cause at each horizon, 0
mismatches.

Its complete-case integrated Brier (default 0.0475, prepay 0.1200) is not comparable to the IPCW figures above. At 36
months it drops 1,075 censored loans (37%), which are mostly the 2031 vintage.

### Integrity criteria (all passed, value 0)

- **Reconciliation.** Checked on every projected month of every model and baseline projection (8,100 test loans × 36
  months × 2):
  - S + CIF_default + CIF_prepay = 1;
  - each CIF increment equals S(t−1) × hazard;
  - monotonicity;
  - cash components sum to investor cash;
  - defaulted balance = recovery + loss.

  Aalen-Johansen S + CIF = 1 at every month.
- **Censoring accounting.** The fit's loan-months (62,910) and excluded censored months (167) equal the counts in the
  training records. No record follows a terminal or censored record in the 10,800 generated loans.
- **Canaries.** All seven were rejected with the expected codes:
  - `fit_hazards`: EVENT_AFTER_TERMINAL, NON_CONSECUTIVE_PERIODS and EVENT_CLASS_ABSENT;
  - `evaluate_hazards`: SPLIT_LEAKAGE, DOUBLE_ALLOCATION, CUMULATIVE_DECREASE and EVENT_AFTER_TERMINAL.
- **Split.** No held-out servicer, out-of-range vintage or post-cutoff month in training.
- **Re-execution.** Two fits, and two projections of every 25th test loan, gave identical canonical JSON.

### Worked example

Loan `S1-203001-0000` (S1, region R1, originated 2030-01) was projected from age 0 under the matched scenario: market
rate 6.387%, house prices +0.3% a month, severity 0.338134.

| Month | Survival | Cumulative default | Cumulative prepay |
|---|---|---|---|
| 12 | 0.9176 | 0.0351 | 0.0473 |
| 24 | 0.7987 | 0.0869 | 0.1144 |
| 36 | 0.6386 | 0.1586 | 0.2028 |

Each row sums to 1. The loan was observed current through all 36 months.

## Development attempt 1

Training used S1–S4 vintages 2027–2028 through 2028-12: 29,727 loan-months, 48 defaults and 351 prepayments. Validation
used the 2029 vintage, 1,440 loans with at most 11 months observed: 6 defaults and 69 prepayments. The IPCW floor kept
months 1–9.

All three differences had intervals containing 0:
- default −0.00001;
- prepay −0.00019;
- cash −0.020 [−0.252, +0.187].

All integrity criteria passed. Nothing was changed after development.

## Where the findings apply, and limitations

- **Synthetic process only.** The process was declared and its parameters fixed on generated event rates before any
  model was fitted. The results describe how this producer behaves when its linear-logit hazard is misspecified in a
  known way:
  - an age hump;
  - an incentive S-curve;
  - servicer effects;
  - a regional house-price fall.

  They are not evidence about real mortgages.
- **Default is the weak side.** Training holds only 107 defaults, and the linear age term extrapolates the early rise in
  default hazard. The result:
  - over-projection of default whenever the window reaches ages beyond those in training, worst for seasoned loans from
    2030-01;
  - recovery cash overstated by up to 124%.

  The constant-hazard baseline under-projects default, but by less. On default, the model is no better than the
  baseline for later vintages and held-out servicers, and worse for the later calendar period.
- **Prepayment is the strong side.** The model beats the baseline on prepayment Brier in all three populations,
  although it still over-projects prepayment at 36 months for later vintages (31.8% against 23.1%).
- **The scenario is matched to the realised path.** The errors exclude macro forecast error. They are conditional on
  knowing the mean rate and house-price drift over each window.
- **The projection holds rate incentive constant** within the window, while realised incentive moved with the market
  rate. Separately, both projections under-project survival, so interest and scheduled principal are under-projected by
  about 14–24% in every population.
- **No servicer term.** The producer pools servicers, so held-out servicer effects (S5 higher default, S6 higher
  prepay) are not represented.
- **Cash flows are scored over observed months.** This is unbiased under independent censoring only. The scheduled
  instalment and interest come from each loan's own schedule. There is no recovery lag, cure or modification.
- **Producer complete-case rule.** `evaluate_hazards` counts a loan censored at month h as surviving at h. The harness
  reproduces that rule only for the cross-check; its own estimates treat that month as unobserved.
- **Per-group intervals.** Vintage and servicer breakdowns carry no intervals; only the registered population-level
  differences do.

## Canonical integration handoff

The declaration and actual Python request/response example are in `services/quant-engine/declarations/mortgage-hazard-1.0.0.json` and `services/quant-engine/declarations/mortgage-hazard-1.0.0-example.json`. They identify the existing producer, its accepted input shape, units, horizon, missing values and rounding. The declaration pins the original protocol and both attempt files. The PR-tier test checks byte digests, validates the example against both schemas and exercises the proof-required refusal.

The producer emits `experimentStatus: not_run` for an individual computation. The separate retained registered study records `failed` for its synthetic final population. The repository catalogue remains `planned`. Display the registered study status alongside its synthetic scope and metrics if admitted by S02. Project execution requires S01 to approve and bind the configured producer, permissions, current dataset rights, runtime identity, manifest, attempt and artifact. S03 can use the example for integration while availability remains planned.

The [archived-attempt criterion projection](results/gfm08-mortgage-competing-risk/final-attempt-1.contract.json) is accepted by the existing shared `Criterion` and `Metric` schemas. The shared evaluator recomputes `failed` directly from the archived numerical observations and intervals. The archived strict-zero intervals have no endpoint equal to zero, so the shared inclusive comparator agrees for these attempts. Original reports retain their population counts, provenance, and decision rules. Dataset/holdout identity and a durable admission receipt remain separate gates.
