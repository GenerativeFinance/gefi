# Borrower-group and credit vintage admission

The #1561 research population audit binds a declared group holdout to an
origination cutoff and monthly maturity horizon. Training uses only earlier
originations of other borrower groups. Holdout uses only later originations
of declared holdout groups. A group's out-of-window rows are quarantined.
Neither lender shuffling nor row shuffling can reassign the borrower.

Duplicate eligible facility IDs are quarantined across both sides. Post-origin
feature amendments are quarantined before checking duplicates, so they cannot
replace or suppress the earlier eligible feature row. Each vintage retains
every source row in its denominator and identifies the subset with available
labels. Training evidence is evaluated at the training cutoff. Holdout uses
the study as-of date. A default or a documented non-default observation has
a distinct availability date. Immature horizons and unavailable labels
remain unobserved even if a later receipt is included in the archive. A
default at the horizon boundary is inside the outcome window.

The nine-facility synthetic fixture yields two usable labels, one on each
side. The seven withheld rows comprise two group conflicts, two duplicates,
one immature horizon, one late label and one late feature amendment. Delaying
the sole eligible training label one day leaves that split inconclusive.
These are admission checks, not a Brier score, calibration estimate,
regulatory determination, or decision to extend or deny credit. Group
identity, source publication and label semantics still require verification
on an approved evaluation population.

From `platform/`:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation:services/quant-engine \
  python3 -m unittest discover -s evaluation/tests -p test_credit_vintage_admission.py -v
```
