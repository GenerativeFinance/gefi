# Vendor replay outcome maturity

The opt-in `vendor-risk-replay-2.0.0` evaluator reuses the existing scoring
rules and incident-history baseline. It requires a caller-declared label
snapshot ID, evidence freeze, and the last date through which incident outcomes
are complete. A checkpoint is scored only when its entire future window,
including its last day, is covered. Incident reports become eligible on
their report date. A checkpoint outside the covered window remains pending
and is excluded from the precision and missed-incident denominators.

In the existing invented replay, one of three alert checkpoints precedes a
recorded material incident. If coverage is available through March 3, only
the January 1 and February 1 windows have matured. Observed alert precision
is 1/2 on those two windows. Counting the March 1 window would report 1/3
before its March 31 outcome horizon. A report dated after the freeze leaves
the scored replay unchanged. Its incident chronology can be tested only in
a later snapshot. With all windows pending, the evaluator returns an
inconclusive status with no precision.

The real source owner must attest to publication completeness, including
reporting delays. A missing label can otherwise be mistaken for a false
positive. Alert precision measures the match to recorded incidents at a
declared horizon and threshold. It provides no clearance, assurance,
causal explanation or calibrated incident probability. The retained GF-M09
experiment and scoring rules remain on their original versions.

From `platform/` on Python 3.12.14:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=services/quant-engine \
  python3 -m unittest discover -s services/quant-engine/tests -p 'test_vendor_risk*.py' -v
```
