---
title: Yield-Curve Forecaster
slug: yield-curve-forecaster
category: Investing
featured: false
risk: low
maturity: Research specification
federated: false
price: 99
jurisdictions: [US, UK, EU]
lead: Proposed probabilistic sovereign zero-coupon yield-curve forecasts with explicit benchmarks, uncertainty and point-in-time evidence. Not runnable or evaluated yet.
metrics:
  - { label: "Evaluation status", value: "Not run" }
  - { label: "Reported forecast RMSE", value: "Unavailable" }
  - { label: "Proposed horizons", value: "1–12 months" }
  - { label: "Target markets", value: "US, UK, euro area" }
analytics: false
---

## Research specification — not a working model

**This model cannot currently be run.** No historical forecast accuracy,
coverage, trading result, or sample numerical result has been established
through an authorized GeFi GF-M04 empirical evaluation. Any earlier
2-year or 10-year RMSE figures on this legacy catalogue page were unsupported
and have been removed. The numerical reference calculations and source
qualification work in the repository are not a production forecast.

The proposed target is the future *government zero-coupon spot curve*, by
geography, maturity and forecast horizon. The intended geographies are
the **US Treasury**, **UK gilt** and **euro-area AAA government composite**
curves. Source rights, vintage availability and methodology must be
qualified independently in each market.

## Why compare both the unchanged and forward-implied curves?

The present spot curve is the strongest simple benchmark. The
**forward-implied curve** is a second, market-price-derived comparison,
not an assertion of an unbiased expectation about realized future yields.
It may embed time-varying term premia. Differences between a proposed model
forecast and today's forwards cannot by themselves prove predictive skill,
and a 6-month-ahead 10-year spot yield is not the same as a 9.5-year
rolled-down bond yield.

GF-M04 proposes per-tenor RMSE and MAE, honest interval calibration,
bias, eligible observation counts, uncertainty bands and calm/stress
performance. These values should be displayed **only after a preregistered,
out-of-sample experiment has actually produced the evidence**.

## Candidate methods

Begin with unchanged-spot, forward-implied and simple autoregressive
comparators. Challenge them using dynamic Nelson–Siegel
level/slope/curvature factors; add vintage-eligible macroeconomic inputs,
state-space or arbitrage-free models, and nonlinear methods if they show
held-out improvements. Potential generative extensions would produce joint
curve scenarios with independently tested price consistency and proper
probabilistic scores — not just plausible shapes.

Data intake must preserve zero-versus-par yield types, percent/bp units,
compounding and day-count conventions, source vintages, construction
versions and market-publication timestamps. Negative yields must be
handled rather than silently clamped.

## Research and implementation evidence

- [Read the extensive GF-M04 research review](/research/yield-curve-forecasting-evidence/)
  for its financial interpretation, recent literature, data sources and
  evidence limits.
- [Read the technical experimental research plan](https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/GFM04-RESEARCH-AND-EXPERIMENT-PLAN.md)
  for formulas, dataset provenance, experiment stages and acceptance gates.
- [Track GF-M04 implementation and validation](https://github.com/GenerativeFinance/gefi/issues/117).

The model remains **research only / not evaluated / not runnable** until
the required dataset, registration, evaluation, safety and integration
gates are satisfied. An indicative catalogue price, if shown elsewhere,
is not evidence that a usable forecast product is available.
