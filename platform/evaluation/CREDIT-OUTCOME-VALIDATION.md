# Competing exits and dated workouts

The #1561 research check accepts one first exit per loan at a fixed horizon,
with an independent availability date. The cohort must mature by the as-of
date. Duplicate facility IDs fail and incomplete follow-up retains its
denominator while withholding the rates. The code has no generic probability
field. It reports the complete-cohort default incidence and a separately named
net default estimate under prepayment censoring.

For 100 invented loans with 50 prepaid before 20 defaulted and 30 active at
the horizon, the observed incidence is 20 / 100 = **20%**. Treating all 50
prepayments as censoring leaves a default risk set of 50. The hypothetical
net estimate is **40%** under the non-informative censoring assumption.
This assumption requires separate validation for real mortgages.

The workout check discounts each dated recovery and cost to default by
`amount / (1 + annualRate × days / 365)` under an explicit, simple ACT/365
research convention. Calculations use exact rational minor units. For a
10,000-minor-unit exposure, a 6,600 recovery after exactly 365 days and a
1,000 immediate expense, net present recovery is 5,000 at 10% and loss
is 5,000. Moving the same recovery to default changes the loss to 4,400.
The as-of view excludes cash before its publication. It withholds realized
loss and LGD until both resolution and the supplied cash ledger are available
at the same cutoff. Net recoveries or losses outside customary bounds are
shown without clamping.

From `platform/` with Python 3.12.14:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation:services/quant-engine \
  python3 -m unittest discover -s evaluation/tests -p test_credit_outcome_validation.py -v
```

These synthetic checks do not measure the calibration of a credit model.
Borrower-group split admission, cohort calibration, source-authenticated
workout evidence and a reviewed discount policy remain open. The check makes
no lending or regulatory determination.
