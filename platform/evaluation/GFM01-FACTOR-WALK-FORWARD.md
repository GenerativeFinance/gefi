# GF-M01 registered synthetic factor-bridge study

Refs #114 #73 #81. This extends the existing macro factor component PR. It is
raw reproducible evaluation evidence, pending the existing owner's experiment
admission and authorized source/run/result binding. It creates no parallel
registry or ledger. The original GF-M01 unemployment failure remains retained.

The exact protocol was first committed at
`902256d63b2f9f948137f21cae6daebf162a6ed0` and published on the component PR
before implementing this runner. No producer or dependency bytes have changed
since registration. The runner resolves that commit from full Git history and
requires its unchanged protocol blob, ancestor relationship and actual UTC
commit time. Final requires matching retained development source hashes and a
committed development report; publish that report before final access.

Use the hash-locked Python 3.12 environment from `platform/ci/requirements.lock`:

```sh
cd platform
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm01_factor_walk_forward.py -v
python evaluation/gfm01_factor_walk_forward.py --stage development --out /tmp/gfm01-factor-development.json
# Retain, commit and publish development before opening final.
python evaluation/gfm01_factor_walk_forward.py --stage final --development-report evaluation/results/gfm01-factor-walk-forward/development.json --out /tmp/gfm01-factor-final.json
```

The command requires a clean committed checkout, full history and a fresh output
path. It never overwrites an attempt. Unit tests use seed 999, neither registered
stage seed. The 120-second wall limit is enforced with SIGALRM; the 1-GiB memory
budget is declared and peak process RSS observed, not an enforced memory cap.

Two invented geographies, ragged monthly indicators, delayed/revised releases
and three target definitions implement the protocol's integer synthetic process.
Every origin refits only its preceding eight quarters with the vintages visible
at that time. The outcome is the later first target release. All future-release
values are substituted with a valid 999 canary at every origin; substantive
output must remain unchanged. Full generated inputs, request reconstruction,
input hashes, outputs, unavailability and canary results are retained.

Metrics use the existing `evaluate_nowcasts` and numerical error helpers.
GDP, inflation and unemployment are evaluated separately. The naive comparator
is the same-origin latest visible target release. Old OLS is reported only on
explicit common available origins. No unavailable result is replaced with zero.
The predeclared MAE ratio limit is 1 separately for each target. Coverage,
direction, revisions, geography/horizon and the predefined regime break are
reported. Overlapping horizons/rolling windows are dependent; conditional
80% intervals have no independent-binomial or empirical calibration guarantee.

This is synthetic mechanics and forecasting on the declared invented process.
It is not official-data performance, full likelihood EM, GDP temporal
aggregation, financial approval, privacy execution, complete-workload proof,
an admitted shared experiment, or #114 completion. Final results must be
preserved even if failed; never tune the producer to a final score.
