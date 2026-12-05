# GF-M92 reserve intervals under historical triangle truncation

The interval producer is `gefi_quant.reserving_intervals.reserve_interval`, version `reserving-intervals-1.0.0`. It layers maturity-specific signed net-outstanding bounds on `reserving-1.0.1`. Calibration uses only distinct, earlier accident years with 48-month outcomes closed by the prediction valuation date. Bounds use exact integer minor units. They may be negative when documented recoveries dominate net cash. Fewer than 12 resolved cohorts yields a null interval and an explicit reason.

The [fixed protocol](protocols/gfm92-truncation-intervals-v1.json) was registered at `8117a8a3` before the runner or final outcomes. It uses synthetic annual USD paid triangles with a declared settlement shift in 2013, a 48-month terminal comparison, 22 calibration cohorts, four development cohorts, and 14 final cohorts. The 1985 sparse stress is separately retained. Each valuation masks future triangle cells and supplies recovery rationale only for observed decreases. Both chain-ladder and Bornhuetter–Ferguson use factor 1 for coverage and 1.05 for point sensitivity. The nominal 90% conformal interval is empirically tested without assuming exchangeability under the shift.

## Final attempt 1

The [final report](results/gfm92-truncation-intervals/final-attempt-1.json) is `failed` at implementation `1d9ee473`. All six evaluable groups missed the preregistered 85% coverage criterion. The median-width criterion passed all six. All 84 final targets had an interval. All six sparse stress cases stayed unavailable. The [development attempt](results/gfm92-truncation-intervals/development-attempt-1.json) was also failed and is retained from before the runner commit.

| Method | Maturity | Covered / eligible | Median width (USD minor units) | Covered / recovery targets |
| --- | ---: | ---: | ---: | ---: |
| Chain-ladder | 12 | 11 / 14 | 57,024 | 0 / 2 |
| Chain-ladder | 24 | 7 / 14 | 41,618 | 2 / 2 |
| Chain-ladder | 36 | 10 / 14 | 31,958 | 1 / 2 |
| Bornhuetter–Ferguson | 12 | 11 / 14 | 40,512 | 0 / 2 |
| Bornhuetter–Ferguson | 24 | 8 / 14 | 38,886 | 2 / 2 |
| Bornhuetter–Ferguson | 36 | 10 / 14 | 31,954 | 2 / 2 |

The report contains cohort-level observations, Wilson intervals, zero-width baseline coverage, signed runoff bias, mean absolute error, width, paired method differences and tail sensitivity. The recovery denominators are too small to support a population claim. This is a synthetic research result. Production adequacy requires a permitted dated insurer population with known closed valuations, revisions and recoveries, an appropriate terminal age and tail, and independent actuarial review.

Run from `platform/` with `PYTHONPATH=evaluation:services/quant-engine`.

```sh
python -m unittest discover -s evaluation/tests -p test_reserving_interval_experiment.py
python evaluation/reserving_interval_experiment.py --stage final --out /path/to/new-attempt.json
```

For S01/S02, the method identity, currency, minor digits, accident year, maturity, valuation date, signed point reserve and dated calibration errors are explicit inputs. Carry the point producer, calibration snapshot and its lineage as distinct immutable identities. A failed empirical criterion remains distinct from a successfully produced interval. `proof_required` yields a blocked computation and no bounds.
