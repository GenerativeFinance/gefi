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

## Actual retained outcomes

Development at `540bc98b` passed all three point non-inferiority criteria on
48/48 origins. Its report was committed/published as `8c5cf6bb` before accessing
final. Final at `8c5cf6bb` **failed** the registered accuracy criterion on 96/96
origins; no source, thresholds or population were changed after development.
Every target has 32 scored final origins, no unavailable factor output, and
zero integrity/canary failures over 192 genuine producer calls.

| Target (own declared units) | Factor MAE | Last-release MAE | MAE ratio | Factor RMSE | 80% interval coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| GDP qoq percent | 0.419555623432 | 0.3075 | 1.364408531488 | 0.501919404670 | 13/32 = 40.625% |
| Inflation yoy percent | 0.173743035769 | 0.150625 | 1.153480735398 | 0.194912413225 | 17/32 = 53.125% |
| Unemployment percent of labour force | 0.179857434072 | 0.193125 | 0.931300629502 | 0.230676849696 | 22/32 = 68.75% |

All three stress-regime MAE ratios exceed 1 (GDP 1.674, inflation 1.217,
unemployment 1.144). Final change-direction accuracy is 50%, 46.667% and 80%,
with denominators 32, 30 and 30; actual zero changes are excluded and counted.
The unchanged OLS bridge is available on only 42/96 final origins (14/target);
its common-origin metrics and all 54 unavailable states are retained. These
denominators cannot be conflated with the complete factor sample.

Development took 2.106 seconds, peak process RSS 36,585,472 bytes; final took
4.056 seconds, RSS 39,518,208 bytes on macOS arm64/Python3.12.14/NumPy2.2.6.
Raw attempts retain source, input, executable, NumPy build and lock hashes.
Seven new development-only harness tests pass, including an intentionally
leaky wrapper that correctly makes every canary fail. Actual CLI existing-file
and wrong-development-source checks exit 2 before final generation.

Required integration failure retained: two secondary Node-driven workflow jobs
collected the new quant tests with bare Python3.14 lacking NumPy. Their source
is already dependency-declared; tests were not skipped or removed. S02 handoff:
#67 comments 7488333012 and 7488628956. The adopted correction moves all sixteen
unchanged numerical methods to
`evaluation/tests/test_gfm01_factor_bridge_numerics.py`, the existing locked
canonical suite. Their class/method ASTs are identical; no assertions or skips
changed. Direct invocation of the canonical collection/count helper reports
16 collected/16 passed/0 failed/0 skipped. Shared workflows remain unchanged.

The original proposal to add Python setup to both secondary jobs was not
needed after respecting this existing suite boundary. Full local bare Python
discovery (no NumPy installed) collects 1400 cases on both current-main source
and candidate, with the same two archived floating-output equality failures
(`fund-pme-2026-12-04`, `stat-arb-deterministic-2026-12-04`); no import error.
Those outcomes remain failures, with baseline/candidate logs retained. They
are not reported as a full local pass. Hosted Linux result is checked
separately after the correction reaches the PR.
