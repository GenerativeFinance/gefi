# Credit cohort calibration readback

Refs #1561. `credit_cohort_calibration.py` scores supplied default probabilities on the holdout rows that
`credit_vintage_admission.py` admits, one origination month at a time. It fits nothing and changes no scorer, retained
study or outcome.

Each cohort reports its source rows, labels, defaults, borrower groups, withheld rows by reason, observed rate, 95%
Wilson interval, mean prediction, Brier score, and the Brier score of a constant baseline: the default rate of the
admitted training labels.

A cohort is **inconclusive** when any of these holds:

- fewer borrower groups than the acceptance rule registered before scoring;
- too many source rows withheld, for any reason, against the registered completeness floor;
- several loans per borrower, because the interval assumes independent labels;
- no training label, so no baseline.

Otherwise the cohort is tested twice, and both results are shown:

- `rejectedAtPlainLevel`: whether the mean prediction lies outside the 95% interval;
- `verdict`: `calibration_rejected` or `not_rejected` at the corrected level, which is 5% divided by the number of
  cohorts tested (Bonferroni). **This one decides whether the cohort is flagged.** The repository owner chose it on
  24 December 2026 (#1867).

`not_rejected` is not a pass. The result as a whole is `not_rejected` only when every cohort is.

At 5% each, one false alarm is expected among 20 calibrated cohorts. Corrected, the nominal chance of any false alarm is at
most 5%. The price is that a small real miscalibration is easier to miss, so read both results. `multipleCohorts` gives the
counts and levels. All levels are nominal; the exact chance varies with the cohort's size and rate.

Each prediction must name its measure and horizon. A bare probability is refused as `AMBIGUOUS_PROBABILITY`, and a
prediction for a facility outside the population as `PREDICTION_UNKNOWN_FACILITY`.

## Worked fixture

100 borrowers, 20 defaults, every prediction 20%, 2 defaults in 20 training loans. The Brier score is 0.16, the
baseline's is 0.17. The Wilson interval is 13.3% to 28.9%. With 29 borrowers, no defaults and a 90% prediction the
cohort stays inconclusive; with 30 it is rejected. With 5 of 100 outcomes unpublished a 95% floor is met; with 6 it is not.
With 900 of 1,000 loans withheld for late feature amendments, completeness is 10% and the cohort is inconclusive.

## Reproduce

From `platform/`:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation:services/quant-engine \
  python3 -m unittest discover -s evaluation/tests -p test_credit_cohort_calibration.py -v
```

Fifteen tests. All loans are invented. The minimum of 30 groups and the 95% floor are fixture values, not a policy: a real
study registers its own. Permitted mature outcomes, empirical calibration, a method for repeated borrowers and
independent review remain open on #1561. This makes no lending decision and no regulatory filing.
