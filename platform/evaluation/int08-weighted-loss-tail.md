# Weighted discrete loss tail reference

`int08-weighted-loss-tail-1.0.0` takes a finite scenario loss distribution.
Supply losses in a single declared unit per portfolio (for example USD per portfolio),
probabilities as exact ratios, and confidence as a ratio strictly between zero and one.
The function preserves the loss unit and accepts negative losses. Total mass must equal
one exactly, including for imported decimal fractions. No automatic normalization applies.

Let VaR be the smallest loss with cumulative probability at least the confidence
`c`. ES is the average of the worst `1-c` probability mass. All mass strictly above
VaR enters at full weight. The remainder enters at exactly VaR, including when
multiple scenarios share that value. The result returns both mass components.
At a cumulative-probability boundary the lower quantile convention applies and
mass at VaR may be zero.

The synthetic known answer gives losses 0, 10, 10, 40 with probabilities .50, .20,
.20, .10. At 80% the tail contains .10 mass at 10 and .10 at 40 for ES 25
and VaR 10. At 90% VaR remains 10 and ES is 40. As a second formulation, tests
minimize `t + E[max(L-t, 0)]/(1-c)` over loss knots. The linear objective between
knots attains its minimum at one of those knots. These tests do not require
portfolio optimizer or risk-engine output. Portfolio construction, probability
calibration, horizon scaling and regulatory capital are outside the profile.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/evaluation python3 -m unittest discover -s platform/evaluation/tests -p test_int08_weighted_tail_oracle.py -v
```
