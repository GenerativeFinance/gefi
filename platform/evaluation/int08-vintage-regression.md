# Exact point-in-time regression reference

`int08-vintage-regression-1.0.0` fits one factor with an intercept against an explicitly
enumerated training population. Both series contain exact dimensionless decimal ratios
represented by Python `Fraction`. The cutoff is a UTC instant, and the training window
ends before the decision date. This synthetic profile pairs observations by period end.
It makes no claims about feature or return alignment for other horizons.

For each period and series, visibility requires both publication and local availability
at or before the cutoff. Latest publication wins, then latest availability. Conflicting
records at the winning stamp fail; identical duplicate deliveries do not affect the
result. Preserve the selected local revision with its period and series. Missing rows and
withdrawn values exclude the pair and its period is returned. A newer missing value
does not authorize an older value. There is no interpolation or imputation.

With centered population sums, the slope is `Sxy/Sxx`, intercept is
`mean(y) - slope*mean(x)`, and the historical-average comparator is `mean(y)`.
Residuals are `y - intercept - slope*x`. The profile reports their exact squared sum and
`R² = 1 - SSE/SST`. A constant outcome makes R² unavailable. Fewer than two complete
pairs or a constant factor fails before fitting. The prediction helper accepts an exact
rational; the caller must establish that a prediction input was visible at decision time.

The known-answer fixture constructs returns as 1% plus twice the factor plus the
residual pattern +1%, −1%, −1%, +1%. The residuals sum to zero and their dot product
with the factors is zero, which independently pins the intercept and slope. The expected
SSE is 1/2500, R² is 5/6, and the estimate at a 5% factor is 11%. The delayed vintage is
invisible at the original cutoff and changes the slope from 2 to 4/5 only when it
becomes available. These constructed values support checks of revision timing and
calculation. They qualify no empirical forecasting performance, trading returns,
market-data rights, corporate-action coverage, or production admission.

`tests/test_int08_vintage_regression_independent.py` repeats the check on 200 seeded random
vintage populations. Selection is compared with a replay that applies deliveries in order. The fit
is compared exactly with the raw-sum normal equations, and within 1e-9 with
`statistics.linear_regression`. Changing, adding or removing records delivered after the cutoff
leaves the fit unchanged. The same session wrote these checks after reading the reference, so they
are independent calculations and not an independent human review.

Run from the repository root.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/evaluation python3 -m unittest discover -s platform/evaluation/tests -p 'test_int08_vintage_regression_*.py' -v
```
