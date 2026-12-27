# GF-M04 forecast error and pricing-data change

`gefi_quant.yield_curve_error_split.split_curve_errors` (`yield-curve-error-split-1.0.0`) separates a forecast miss from later changes to the published curve. Refs #117.

For each forecast and tenor, in basis points and as forecast minus actual:

> error against the latest curve = error against the first published curve + quote revisions + construction changes

Supply forecasts and every published vintage of one curve series. Vintages are ordered by `asOf`; those after `evaluationCutoff` are withheld and counted. A step between vintages is a quote revision when `constructionVersion` and compounding are unchanged, and a construction change otherwise. Vintages in another compounding are converted through their discount factors, so a change of quoting convention alone gives no error.

- The parts are exact before display. Displayed values are rounded to 12 places. RMSE values do not add.
- A step that changes construction and quotes together counts wholly as construction change.
- A forecast made at or after the first publication of its target is refused. A tenor missing from a vintage is reported, not interpolated.

No forecast is made and no retained GF-M04 study is rescored. ECB vintage access policy remains an owner decision. It is not declared, dispatched or shown in the UI.

```sh
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -p test_yield_curve_error_split.py -v
```
