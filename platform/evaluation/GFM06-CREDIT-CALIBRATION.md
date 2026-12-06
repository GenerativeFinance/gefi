# GF-M06 credit calibration study (#119)

**Question.** When the scorecard assigns a group of loans a 10% probability of default, how often does default
actually occur within the stated 12-month horizon?

**Short answer (final attempt 1, status `inconclusive`).** The training-period band is well calibrated, but loans
originated later default more often than predicted. The table covers loans scored between 8% and 12% (mean PD
9.8% in every population).

| Population | Loans | Defaults | Observed | Wilson 95% | If censored loans all / never defaulted |
|---|---|---|---|---|---|
| Training lenders, training period (in-sample) | 3,224 | 296 | 9.2% | 8.2–10.2% | 9.0–11.2% |
| **Training lenders, later origination (2030-01 to 2031-06)** | 1,626 | 225 | **13.8%** | 12.2–15.6% | 13.5–16.1% |
| **Held-out lenders, training period** | 1,316 | 149 | **11.3%** | 9.7–13.1% | 11.0–13.6% |
| Held-out lenders, later origination | 676 | 99 | 14.6% | 12.2–17.5% | 14.3–16.5% |

In the later-origination period, a "10%" loan defaulted at about 14%. For the held-out lenders in the training period,
the observed rate was 11.3%, an interval that includes 10%, but it differs sharply by lender (below). The registered
tolerance is ±3 percentage points:
- **Later origination: inconclusive.** The error is +4.0 pp, with interval +2.4 to +5.8 pp. That interval is not
  entirely outside ±3 pp, so the registered rule cannot call it failed.
- **Held-out lenders: inconclusive.** The error is +1.6 pp, with interval −0.0 to +3.4 pp. The interval crosses
  +3 pp, so the rule cannot call it passed.

The model ranks risk better than the baseline in every population. Its probabilities are too low after the
training period, and too low for some lenders.

## What was evaluated

- **Protocol:** `protocols/gfm06-credit-calibration-v1.json`, registered in commit `5ac4757` before any held-out
  lender or later-origination loan was scored. Its sha256 is `a9e2e0533af376fdb480bbce7f47b694f08555a9b92763496866b2231b361f5e`.
- **Population:** the explicit synthetic process `synthetic_loan_dgp.py` (`synthetic-loan-dgp-1.0.0`, seed 119).
  - 29,400 consumer instalment loans from 10 simulated lenders, originated 2027-01 to 2031-12 on the generator's own
    calendar. Labels are observed through 2032-06-30.
  - Dataset sha256 (canonical JSON of every loan): `8d919090d0b65414e843a09ddb6eb1d38ba3ff987d1eb7cb2ecf009af6dfa3a4`.
  - No real borrower, lender or bureau data is used.
- **Outcome:** 90 or more days past due within 12 months of origination. A loan repaid in full inside the window is a
  non-default.
- **Model:** `gefi_quant.credit_oracle` (`credit-oracle-1.0.0`, #402).
  - `fit_scorecard`: ridge 1 on the standardised scale, converged in 7 iterations. It was fitted on the 11,481
    evaluated loans of training lenders 01–07 originated 2027–2029 (1,122 defaults).
  - Standardisation and the reason-code reference values are training means.
  - `score_borrower` scored every evaluated loan.
- **Baseline:** the training default rate, 1,122 / 11,481 = 9.77%, given to every loan.
- **Producer digests (sha256):**

  | File | sha256 |
  |---|---|
  | `credit_oracle.py` | `f420d96b…91f2` |
  | `glm_fit.py` | `68504c98…dc77` |
  | `cash.py` | `4940d617…9f3f` |
  | `reference_common.py` | `92756ad8…047c` |
  | `forecast_common.py` | `ef8438dc…0fb9` |

  The full values are in the attempt file.

### Partitions and denominators

Each loan is in exactly one partition, by lender and origination date. An immature loan is one whose 12-month window
had not closed by the as-of date (2032-06-30). These are excluded from every numerator and denominator, including those
already resolved, because counting only resolved loans would select on the outcome. A censored loan is one whose
servicing transferred inside the window without a default, so its label is unknown. It is excluded and counted, and the
bounds above show its maximum effect.

| Partition | Originated | Ineligible: term < 12 | Ineligible: missing feature | Immature | Censored | **Evaluated** | Defaults |
|---|---|---|---|---|---|---|---|
| train (lenders 01–07, 2027–2029) | 12,420 | 541 | 148 | 0 | 250 | **11,481** | 1,122 |
| laterOrigination (01–07, 2030-01..2031-06) | 6,210 | 233 | 72 | 0 | 145 | **5,760** | 784 |
| heldOutLenders (08–10, 2027–2029) | 5,220 | 205 | 62 | 0 | 110 | **4,843** | 605 |
| heldOutLendersLater (08–10, 2030-01..2031-06) | 2,610 | 102 | 20 | 0 | 60 | **2,428** | 354 |
| immatureByDesign (all, 2031-07..12) | 2,940 | 108 | 38 | 2,794 | 0 | **0** | 0 |

The 2,794 immature loans include 274 that had already defaulted and 115 that had already repaid by 2032-06-30. If they
were scored, the observed default rate in their group would be computed over only part of its outcomes. The identity
originated = ineligible + immature + censored + evaluated holds in every partition (criterion `denominator-identity`).

## Results

### Registered criteria

| Criterion | Population | Value | 95% interval | Outcome |
|---|---|---|---|---|
| Brier(model) − Brier(baseline) | later origination | −0.00379 | −0.00497 to −0.00260 | passed |
| Brier(model) − Brier(baseline) | held-out lenders | −0.00562 | −0.00702 to −0.00429 | passed |
| PR-AUC(model) − PR-AUC(baseline) | later origination | +0.086 | +0.066 to +0.109 | passed |
| PR-AUC(model) − PR-AUC(baseline) | held-out lenders | +0.118 | +0.094 to +0.147 | passed |
| 10% band: observed − mean PD, tolerance ±0.03 | later origination | +0.040 | +0.024 to +0.058 | **inconclusive** |
| 10% band: observed − mean PD, tolerance ±0.03 | held-out lenders | +0.016 | −0.000 to +0.034 | **inconclusive** |
| invalid probabilities, partition violations, denominator identity, score trace, leakage canaries, re-execution, producer cross-check, fit available | all | 0 each | — | passed |

Intervals come from a 1,000-replication loan-level bootstrap (seed 119001) for Brier and PR-AUC, and from the Wilson
interval of the observed rate for the band. Loans are resampled independently, so variation between lenders is not in
the intervals. With three held-out lenders, the per-lender table carries that information.

### Brier and PR-AUC

| Population | Default rate | Brier: model | Brier: baseline | Brier: generator truth | PR-AUC: model | PR-AUC: baseline |
|---|---|---|---|---|---|---|
| laterOrigination | 13.6% | 0.1153 | 0.1191 | 0.1131 | 0.222 | 0.136 |
| heldOutLenders | 12.5% | 0.1044 | 0.1101 | 0.1019 | 0.243 | 0.125 |
| heldOutLendersLater | 14.6% | 0.1187 | 0.1269 | 0.1120 | 0.305 | 0.146 |
| train (in-sample) | 9.8% | 0.0849 | 0.0882 | 0.0845 | 0.191 | 0.098 |

The generator-truth column is a descriptive bound: the Brier score of the generator's own probability, which no model
could see.

### Calibration tables

PD bands with loan count, defaults, mean PD, predicted defaults (sum of PD), observed rate with its Wilson 95% interval,
and censored loans in the band.

**Later origination (training lenders, 2030-01 to 2031-06): 5,760 loans, 784 defaults**

| PD band | Loans | Defaults | Mean PD | Predicted defaults | Observed | Wilson 95% | Censored |
|---|---|---|---|---|---|---|---|
| 0–2% | 43 | 1 | 1.7% | 0.7 | 2.3% | 0.4–12.1% | 0 |
| 2–4% | 452 | 26 | 3.2% | 14.5 | 5.8% | 4.0–8.3% | 12 |
| 4–6% | 909 | 71 | 5.1% | 45.9 | 7.8% | 6.2–9.7% | 32 |
| 6–8% | 1,109 | 116 | 7.0% | 77.2 | 10.5% | 8.8–12.4% | 20 |
| **8–12%** | **1,626** | **225** | **9.8%** | **159.9** | **13.8%** | **12.2–15.6%** | 44 |
| 12–16% | 941 | 169 | 13.7% | 129.3 | 18.0% | 15.6–20.5% | 19 |
| 16–20% | 381 | 89 | 17.6% | 67.1 | 23.4% | 19.4–27.9% | 13 |
| 20–30% | 258 | 68 | 23.4% | 60.5 | 26.4% | 21.4–32.1% | 4 |
| 30–100% | 41 | 19 | 35.3% | 14.5 | 46.3% | 32.1–61.3% | 1 |

**Held-out lenders (08–10, 2027–2029): 4,843 loans, 605 defaults**

| PD band | Loans | Defaults | Mean PD | Predicted defaults | Observed | Wilson 95% | Censored |
|---|---|---|---|---|---|---|---|
| 0–2% | 24 | 0 | 1.7% | 0.4 | 0.0% | 0.0–13.8% | 2 |
| 2–4% | 431 | 13 | 3.2% | 13.8 | 3.0% | 1.8–5.1% | 5 |
| 4–6% | 828 | 53 | 5.1% | 41.9 | 6.4% | 4.9–8.3% | 24 |
| 6–8% | 892 | 76 | 7.0% | 62.2 | 8.5% | 6.9–10.5% | 15 |
| **8–12%** | **1,316** | **149** | **9.8%** | **128.4** | **11.3%** | **9.7–13.1%** | 34 |
| 12–16% | 703 | 143 | 13.8% | 97.1 | 20.3% | 17.5–23.5% | 15 |
| 16–20% | 357 | 78 | 17.7% | 63.1 | 21.8% | 17.9–26.4% | 9 |
| 20–30% | 242 | 74 | 23.4% | 56.5 | 30.6% | 25.1–36.7% | 6 |
| 30–100% | 50 | 19 | 34.0% | 17.0 | 38.0% | 25.9–51.9% | 0 |

The tables for `heldOutLendersLater` and the in-sample training loans are in the attempt file. In-sample, the 8–12% band
observes 9.2% (8.2–10.2%) against 9.8%, and the logistic recalibration slope is 1.00.

Logistic recalibration (descriptive; a slope of 1 and intercept of 0 mean well calibrated):
- later origination: intercept +0.07, slope 0.86;
- held-out lenders: intercept +0.55, slope 1.13.

### Precision and recall at PD cut-offs

| Flag PD ≥ | Later: flagged | Later: precision | Later: recall | Held-out: flagged | Held-out: precision | Held-out: recall |
|---|---|---|---|---|---|---|
| 5% | 4,848 | 0.149 | 0.923 | 4,016 | 0.142 | 0.945 |
| 8% | 3,247 | 0.176 | 0.727 | 2,668 | 0.174 | 0.765 |
| 10% | 2,342 | 0.195 | 0.582 | 1,894 | 0.203 | 0.636 |
| 12% | 1,621 | 0.213 | 0.440 | 1,352 | 0.232 | 0.519 |
| 15% | 867 | 0.238 | 0.263 | 794 | 0.264 | 0.347 |
| 20% | 299 | 0.291 | 0.111 | 292 | 0.318 | 0.154 |

### Where the errors are

| Population | Group | Loans | Observed default rate | Mean PD | Gap (observed − PD) |
|---|---|---|---|---|---|
| held-out lenders | lender-08 | 1,662 | 19.9% | 12.3% | +7.6 pp |
| held-out lenders | lender-09 | 1,662 | 6.5% | 7.8% | −1.3 pp |
| held-out lenders | lender-10 | 1,519 | 10.9% | 9.6% | +1.3 pp |
| later origination | lenders 01–07 | 669–1,013 each | 8.9–18.5% | 8.4–11.8% | +0.5 to +6.8 pp |
| later origination | online / branch | 2,180 / 3,580 | 16.5% / 11.8% | 10.5% / 9.5% | +6.0 / +2.3 pp |
| held-out lenders | online / branch | 2,128 / 2,715 | 17.0% / 9.0% | 11.2% / 8.9% | +5.8 / +0.1 pp |

These errors come from structure the generator declares and the scorecard cannot see: a later macro drift, lender
effects and an online-channel effect. The 3 pp tolerance and the band were registered before those effects were
measured. The study detects all three. The pooled held-out-lender figure hides opposite errors by lender: lender-08 is
under-predicted and lender-09 slightly over-predicted.

### Worked example (registered rule: first loan by id in later origination with 8% ≤ PD < 12%)

Loan `lender-01-203001-0002` (lender-01, branch) was decided on 2030-01-25. Every feature was observed on 2030-01-24,
from source `synthetic-bureau`.

| Feature | Value | Coefficient | Training reference | Coefficient × value | Coefficient × (value − reference) |
|---|---|---|---|---|---|
| dti | 0.487 | 2.777893449397 | 0.302060360596 | 1.352834109856 | **+0.513742612834** |
| utilization | 0.521 | 1.582637366089 | 0.457923090323 | 0.824554067732 | **+0.099827874192** |
| delinquencies_24m | 0 | 0.382916788447 | 0.350927619545 | 0 | −0.134376077054 |
| history_years | 12.8 | −0.031543238724 | 9.454167755422 | −0.403753455667 | −0.105538385221 |
| inquiries_6m | 0 | 0.156055664197 | 1.175158958279 | 0 | −0.183390211771 |
| loan_to_income | 0.247 | 0.860121380717 | 0.242799059315 | 0.212449981037 | **+0.003613318902** |

- **Log-odds:** intercept −4.160899591125 + the sum of coefficient × value = −2.174814888166. The producer and the
  exact-rational recomputation agree to every digit.
- **PD:** logistic(−2.174814888166) = 0.102035028604 (10.2%).
- **Reason codes:** the positive contributions, largest first: dti (+0.514), utilization (+0.100), loan_to_income
  (+0.004). The producer's list is identical.
- **Escalation:** `GREY_BAND_PD`, because 5% ≤ PD < 20%, so the candidate is `manual_escalation` and the outcome
  requires a reviewer decision.
- **Outcome:** no default through 2031-01-25, the end of the window, so y = 0. The generator's own probability for this
  loan was 11.6%.

The same recomputation runs for all 24,512 scored loans: log-odds, PD, reason codes and grey-band escalation have 0
mismatches (`score-trace`). On the population held out by both lender and date, `evaluate_scorecard` reproduces the
harness's count, defaults, Brier, PR-AUC and every band (`producer-cross-check`: 0 mismatches).

## Retained attempts

| Attempt | Stage | Revision | Status | Notes |
|---|---|---|---|---|
| development-attempt-1 | training lenders: fit on 2027–2028, evaluate on 2029 | `5ac4757` | development_passed | 10% band: 9.2% observed against 9.8% mean PD |
| final-attempt-1 | as registered | `259b97b` (clean tree) | **inconclusive** | 37 s wall, 37 s CPU, 306 MB RSS; Python 3.13.18 |

One earlier full development run, before the registration commit, was not retained. Its protocol text differed only in
`registeredAt`. It read no held-out loan.

## Limitations

- **Synthetic population.** Results describe this synthetic process and this scorecard only. They are not evidence
  about real lenders, borrowers or approval policy.
- **Three held-out lenders.** The lender result rests on three simulated lenders. The bootstrap resamples loans, not
  lenders.
- **Deliberate drift.** The later-period miscalibration is driven by a drift the generator declares. Real drift may be
  larger, smaller or in either direction.
- **PD only.** LGD and EAD are fixed assumptions, and expected loss is not evaluated.
- **No fairness claim.** There is no fairness or underwriting-correctness claim. Channel and lender gaps are reported as
  errors, not as protected-group analysis.
- **Shared function.** The score trace recomputes log-odds and reason codes independently, but it shares the producer's
  `logistic` function for the PD at 12 decimals.
- **Proof.** Proof status is `unsupported_complete_workload`.

## Reproduce

From `platform/`:

```bash
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest evaluation/tests/test_credit_calibration_experiment.py
```

```bash
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/credit_calibration_experiment.py --stage final
```

The first command is the PR-CI check: 11 tests, about 1 s, on a reduced population and the development partitions
only. The second is the full study: about 40 s. It needs a clean, committed tree and appends a new attempt file.

## Canonical integration handoff

The declaration and actual Python request/response example are in `services/quant-engine/declarations/credit-oracle-1.0.0.json` and `services/quant-engine/declarations/credit-oracle-1.0.0-example.json`. They identify the existing producer, its accepted input shape, units, horizon, missing values and rounding. The declaration pins the original protocol and both attempt files. The PR-tier test checks byte digests, validates the example against both schemas and exercises the proof-required refusal.

The producer emits `experimentStatus: not_run` for an individual computation. The separate retained registered study records `inconclusive` for its synthetic final population. The repository catalogue remains `planned`. Display the registered study status alongside its synthetic scope and metrics if admitted by S02. Project execution requires S01 to approve and bind the configured producer, permissions, current dataset rights, runtime identity, manifest, attempt and artifact. S03 can use the example for integration while availability remains planned.

The [archived-attempt criterion projection](results/gfm06-credit-calibration/final-attempt-1.contract.json) is accepted by the existing shared `Criterion` and `Metric` schemas. The shared evaluator recomputes `inconclusive` directly from the archived numerical observations and intervals. The archived strict-zero intervals have no endpoint equal to zero, so the shared inclusive comparator agrees for these attempts. Original reports retain their population counts, provenance, and decision rules. Dataset/holdout identity and a durable admission receipt remain separate gates.
