# GF-M83 deposit balance opening-date validation

The candidate `deposit-behavior-1.0.1` evaluates the in-cutoff account panel.
A balance snapshot earlier than the account's opening date is refused with
`SNAPSHOT_BEFORE_OPEN` and an account-scoped snapshot date field. A snapshot
dated on opening day is eligible. Entire accounts opened after cutoff remain
excluded, and snapshots after cutoff or dated after a known account exit
retain the original balance treatment. No input is rewritten.

The candidate reuses the 1.0.0 input and result shape, with its own
`modelVersion`. The pinned 1.0.0 implementation, declaration and experiment
are preserved. The candidate is a numerical entry point awaiting independent
review, a catalogue declaration and authorized dispatch.

The synthetic baseline has USD 100 at January reference and USD 150 at March
cutoff, for 50% growth. Removing the supplied surge amounts gives USD 90 and
USD 135, also 50%. A USD 50 balance added one day before account B opened
reproduces 0% in 1.0.0 for both views. The candidate refuses the invalid date
before either view is computed. The eligible case preserves the full baseline
result and both account counts.

The opening-date check is data consistency validation. Forecasting,
calibration, source completeness and policy-defined balance treatment after
exit require independent evidence or review.

From `platform/services/quant-engine` on Python 3.12.14:

```sh
PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s tests -p test_deposit_behavior_101.py -v
```
