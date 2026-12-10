# GF-M01 macro interval diagnostic

This retrospective diagnostic uses archived synthetic vintage-replay forecasts. It preserves the registered GF-M01 experiment, its original failed final attempt and the failed unemployment target. The final archive was public before this analysis. A separate unseen population and a registered protocol are needed to test any calibration changes.

For each target and forecast origin, the diagnostic generates 128 draws by adding resampled development errors (first-release actual minus archived point forecast) to the archived point forecast. The pooled method samples all matured development errors for that target. The conditional method also matches the forecast horizon. Both require the development actual's publication time to be strictly earlier than the forecast origin. The original final actuals only enter scoring. The two input files are pinned by SHA-256 and the original protocol digests must match. Unemployment scenarios outside 0–100 percent are rejected.

All cells use 32 retained final observations per target. Lower CRPS and 80% interval score are better. CRPS is the mean absolute distance between a draw and the outcome minus half the mean absolute distance between draws. Interval score is the central 80% interval width plus ten times any distance of the outcome outside the interval. Scores are in percentage points.

| Target | Pooled vs conditional CRPS | Pooled / conditional / retained interval score | Pooled / conditional / retained coverage |
| --- | ---: | ---: | ---: |
| GDP growth | 0.26065 / 0.25941 | 1.72724 / 1.68661 / 1.50205 | 53.1% / 59.4% / 90.6% |
| Inflation | 0.37201 / 0.36940 | 2.67781 / 2.60062 / 2.02690 | 65.6% / 65.6% / 84.4% |
| Unemployment | 0.32369 / 0.32913 | 2.70120 / 2.60886 / 1.80360 | 40.6% / 43.8% / 93.8% |

Matching horizons made small, mixed CRPS changes. The retained intervals were wider and scored better for all three targets. The residual ensembles undercovered every target at the nominal 80% level. The retained unemployment point forecast MAE was 0.39653 percentage points, compared with 0.36187 for the last-release baseline. These data do not support adopting the narrower intervals.

From `platform`, run the following commands with Python 3.12.14. The CLI requires a fresh output path. The report retains all 96 rows and seeded samples, with the original outcomes, input digests, and the tested code revision.

```sh
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_gfm01_residual_diagnostic.py -v
PYTHONPATH=evaluation python evaluation/gfm01_residual_diagnostic.py /tmp/gfm01-residual-diagnostic.json
```

Retained output: [residual-diagnostic-1.json](results/gfm01-vintage-replay/posthoc/residual-diagnostic-1.json).
SHA-256 `5f4eb3711c4d54f2927abb973288b29f757e4866d9e5cec93318e12e2415be52`.
