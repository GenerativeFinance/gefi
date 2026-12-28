# GF-M05 price-impact error beside flow error

`gefi_quant.commodity_price_impact_eval.evaluate_flow_and_price` (`commodity-price-impact-evaluation-1.0.0`) scores price-impact predictions separately from flow estimates, so a good flow result cannot hide a weak price result. Refs #118.

**Inputs**

- `flow`: a complete `commodity-flows-evaluation-1.1.0` input, scored by that evaluator unchanged. Its registration must set `volumeMaeMax` and `coverageShareMin`.
- `price`: its own registration (`maeRatioToNoChangeMax`, `coverageShareMin`), target version, horizon in days, currency, unit and rows. Each row has origin and target prices, their times, and the predicted change or `null`.

**Output**

- Each part has its own status: `met`, `not_met`, `coverage_below_threshold` or `not_measurable`.
- `combinedScore` is always `null`. `allComponentsMet` is true only when both parts are met.
- Price error is in currency per unit and compared with predicting no change on the same rows.

A missing prediction lowers coverage and stays in the count. The call refuses predictions made after the origin, targets off the declared horizon, origins at or before the information cutoff, and outcomes published before registration.

This is an evaluator, not a price-impact model: `commodity-flows` still reports price impact as unavailable. No licensed price or flow data is included, and the shared admission blocker for the missing-quantity study is unchanged. It is not declared, dispatched or shown in the UI.

```sh
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -p test_commodity_price_impact_eval.py -v
```
