# GF-M04 per-tenor readback of the joint-scenario attempts

This document reads back the two retained attempts of the registered synthetic joint-scenario study for [#117](https://github.com/GenerativeFinance/gefi/issues/117). Nothing here was regenerated, rescored or rewritten. [`tests/test_gfm04_tenor_readback.py`](tests/test_gfm04_tenor_readback.py) recomputes every number below from the retained origins and draws using only the standard library. It does not import the study module or its scoring helpers, and it fails if this table drifts from the bytes.

Inputs:

- [Protocol](protocols/gfm04-joint-scenarios-v1.json), sha256 `0b16194e6641bb53c4611f38acb48a443b860384527aaae51bfbe48bdce40b64`.
- [Development attempt](results/gfm04-joint-scenarios/development-attempt-1.json) (24 origins).
- [Final attempt](results/gfm04-joint-scenarios/final-attempt-1.json) (60 origins).
- Study description: [GFM04-JOINT-SCENARIOS.md](GFM04-JOINT-SCENARIOS.md).

## What passed and what did not

The registered criterion is the paired joint energy score of `conditionalJoint` minus `unchanged`. It needs the upper bound of the 95% cluster-bootstrap interval to be strictly negative. Both attempts passed:

| Stage | Paired energy interval (bp) | Mean paired difference (bp) | Status |
| --- | --- | --- | --- |
| development | [-16.48, -4.03] | -9.46 | passed |
| final | [-13.30, -5.72] | -9.11 | passed |

Mean energy score (bp, over the three scored tenors):

| Method | development | final |
| --- | --- | --- |
| `pooledJoint` | 32.94 | 29.48 |
| `conditionalJoint` | 31.96 | 28.75 |
| `conditionalIndependent` | 30.99 | 29.78 |
| `unchanged` | 41.41 | 37.86 |
| `forwardImplied` | 41.85 | 38.27 |

**The point forecasts are worse.** At 12, 60 and 120 months, in both attempts, the conditional joint median has a higher basis-point RMSE than the unchanged curve. The same holds for the pooled joint and conditional independent medians. The forward-implied baseline is close to unchanged. The energy pass is a statement about the whole simulated joint distribution, which a single point cannot express. It does not show better point forecasts, a calibrated interval or any investment utility. The point comparison is descriptive and was not a registered criterion.

## Per-tenor readback

Definitions, all recomputed in the test:

- **Point RMSE**: `sqrt(mean((median - actual)^2))`. The median is the nearest-rank quantile `sorted[ceil(0.5 n) - 1]` of the 48 retained draws at that tenor. A baseline has a single point.
- **80% band**: nearest-rank 0.1 and 0.9 quantiles. **Coverage** counts origins whose realised value lies inside the closed band. A single-point baseline is "covered" only when the realised value equals its point exactly: for `unchanged`, a realised change of exactly zero at that tenor.
- **Width**: the mean band width.
- **CRPS**: the pairwise form `E|X - y| - E|X - X'| / 2`.

All values are in basis points of continuously compounded zero rate.

| Stage | Method | Tenor (months) | Point RMSE (bp) | 80% coverage | 80% width (bp) | CRPS (bp) |
| --- | --- | --- | --- | --- | --- | --- |
| development | `pooledJoint` | 12 | 36.22 | 18/24 | 105.17 | 19.85 |
| development | `pooledJoint` | 60 | 31.04 | 19/24 | 91.92 | 17.84 |
| development | `pooledJoint` | 120 | 28.29 | 21/24 | 82.92 | 16.28 |
| development | `conditionalJoint` | 12 | 44.14 | 22/24 | 80.67 | 18.52 |
| development | `conditionalJoint` | 60 | 39.84 | 20/24 | 70.29 | 17.18 |
| development | `conditionalJoint` | 120 | 36.41 | 19/24 | 68.71 | 16.72 |
| development | `conditionalIndependent` | 12 | 43.22 | 20/24 | 84.17 | 17.44 |
| development | `conditionalIndependent` | 60 | 35.69 | 20/24 | 72.92 | 15.41 |
| development | `conditionalIndependent` | 120 | 33.33 | 19/24 | 69.21 | 15.40 |
| development | `unchanged` | 12 | 35.33 | 1/24 | 0.00 | 23.79 |
| development | `unchanged` | 60 | 30.43 | 0/24 | 0.00 | 22.04 |
| development | `unchanged` | 120 | 27.70 | 0/24 | 0.00 | 20.96 |
| development | `forwardImplied` | 12 | 34.70 | 0/24 | 0.00 | 24.94 |
| development | `forwardImplied` | 60 | 30.28 | 0/24 | 0.00 | 22.26 |
| development | `forwardImplied` | 120 | 27.76 | 0/24 | 0.00 | 21.04 |
| final | `pooledJoint` | 12 | 32.07 | 52/60 | 101.67 | 17.08 |
| final | `pooledJoint` | 60 | 27.15 | 54/60 | 91.32 | 14.81 |
| final | `pooledJoint` | 120 | 27.44 | 52/60 | 85.32 | 14.90 |
| final | `conditionalJoint` | 12 | 35.14 | 47/60 | 83.62 | 16.81 |
| final | `conditionalJoint` | 60 | 31.04 | 48/60 | 72.68 | 14.89 |
| final | `conditionalJoint` | 120 | 30.80 | 49/60 | 67.70 | 14.35 |
| final | `conditionalIndependent` | 12 | 35.56 | 44/60 | 83.15 | 17.66 |
| final | `conditionalIndependent` | 60 | 30.99 | 48/60 | 71.92 | 15.00 |
| final | `conditionalIndependent` | 120 | 27.29 | 49/60 | 68.60 | 13.87 |
| final | `unchanged` | 12 | 31.22 | 2/60 | 0.00 | 21.13 |
| final | `unchanged` | 60 | 26.70 | 3/60 | 0.00 | 18.67 |
| final | `unchanged` | 120 | 27.03 | 1/60 | 0.00 | 19.67 |
| final | `forwardImplied` | 12 | 31.63 | 0/60 | 0.00 | 21.60 |
| final | `forwardImplied` | 60 | 26.77 | 0/60 | 0.00 | 18.78 |
| final | `forwardImplied` | 120 | 27.11 | 0/60 | 0.00 | 19.77 |

The test also pins the exact per-tenor sums behind this table: squared errors as integers, or exact thirds for `forwardImplied`, together with covered-origin counts and summed widths. A changed attempt therefore cannot silently move these rows.

## What the test recomputes

1. **Every row score, from the draws.** For each origin, method and scored tenor, the test recomputes the median, the 0.1/0.9 band, the squared error, coverage, width and CRPS, plus the per-origin energy score and unique-path count. Generated methods use columns 0-2 of `generatedFullCurvesBp`. Baselines are rebuilt from `currentBp`. Each recomputed value must equal the retained row score to within 1e-9, and the summary RMSE, coverage, width, CRPS, mean energy and paired energy metric must recompute from those independent rows. Earlier, [#1144](https://github.com/GenerativeFinance/gefi/pull/1144) (`tests/test_gfm04_tenor_error.py`) recomputed the unchanged RMSE from `changeBp` and checked that every summary RMSE was the root mean of the retained `squaredErrorBp`. This test removes the remaining trust in the retained per-row errors of the generated methods.
2. **The forward-implied baseline, from the current curve.** The test rederives the baseline in exact rationals under the declared conventions:
   - continuous compounding, so `log DF = -r t` and `r t` is linear between knots;
   - the first knot's zero rate held flat before 12 months;
   - no extrapolation past 240 months;
   - a one-month horizon.

   That gives `f(T) = (r(1+T)(1+T) - r(1)) / T`. Worked example for final-0 at 12 months: `(-379 - (-33)) / 12 = -173/6 = -28.83` bp. All 252 retained points (84 origins x 3 tenors) match.
3. **Negative-yield-compatible conversion.** Every held-out current, realised and generated curve value is an integer basis-point rate inside the producer's parse domain (-2000 to 10000 bp). Under continuous compounding its discount factor obeys the sign rule `DF = exp(-r t) > 1` iff `r < 0` and `= 1` iff `r = 0`, and the factor round-trips back to the rate. The test requires at least one negative, one zero and one positive value. #1098 already covered this for the training origins only. The protocol limitation "Negative yields are permitted." must remain.

## Scope and limits

This is synthetic evidence only. The generator and the regime label are known by construction, as the protocol states. Nothing here is empirical yield-curve evidence, ECB calibration, interval-calibration evidence or investment-utility evidence. The attempts remain `not_admitted`. Empirical GF-M04 remains `not_run`, and no proof relation exists.

The web explanation in [#956](https://github.com/GenerativeFinance/gefi/pull/956) (`apps/web/src/components/m8/yield-curve-evidence.tsx`) shows the same point-versus-energy contrast. This document is the model-local readback. `GFM04-JOINT-SCENARIOS.md` belongs to the study owner (S02) and was not edited.

Open #117 items and who decides them:

- Authorized runs with dataset snapshots and provenance: S06 (run/export), S07 (rights-bound ECB snapshot and source terms, #1301) and S05 (qualification).
- Admission, the registry and declaration binding, and route registration: S09 and S04.
- Retrospective access versus prospective design before any historical ECB scoring: repository owner (#1258).
- A scheduled tier with compute bounds: S02.
- Genuine UI availability: S12/S13.

Run from `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest discover -s evaluation/tests -p 'test_gfm04_tenor_readback.py' -v
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest discover -s evaluation/tests -p 'test_gfm04*.py'
```
