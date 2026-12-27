# Paper portfolio risk report (#1545)

`paper_risk_report.py` reports issuer concentration, drawdown, expected shortfall and stress for one paper portfolio and compares each with the limits of a named mandate version. It places no orders.

- **Measured and modelled stay apart.** Concentration, drawdown and shortfall come from supplied values; stress results are marked `modelled` with their model version.
- **Missing data is not a pass.** A missing or stale price withholds concentration and stress. A missing day withholds shortfall and makes drawdown a minimum: it can show a breach, but never "within".
- **Expected shortfall** is the average of the worst share of daily returns set by the confidence level. It is withheld if that share is less than one day.
- **Limits** are compared exactly, before rounding. A figure equal to its limit is within it.

## Limits

The history must already exclude deposits and withdrawals. The dates are the caller's declared calendar; the report cannot know a day left out of it. Long-only, one currency. The mandate is invented here: a real one needs the institution's approval. All cases are synthetic.
