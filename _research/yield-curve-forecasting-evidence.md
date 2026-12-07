---
title: Yield-curve forecasting — models, data and what the evidence can prove
type: Research
topic: Financial modelling
date: 2026-12-07
slug: yield-curve-forecasting-evidence
lead: A research blueprint for GeFi GF-M04, from dynamic Nelson–Siegel and macro factors to generative scenarios, reproducible point-in-time data and rigorous forecast tests.
---

**Research note · 7 December 2026**  
**Related model:** [Yield-Curve Forecaster](/explore/models/yield-curve-forecaster) · **Experiment:** GF-M04.

> **Research status.** GF-M04 is a research specification, not a live or evaluated forecasting product. No forecast RMSE, uncertainty coverage, trading benefit or production availability is claimed in this article. Existing Python calculation and synthetic test components do not establish empirical predictive skill.

## Which interest rate are we actually predicting?

A sovereign yield curve contains rates at multiple maturities: a 2-year government zero-coupon yield is not the same quantity as the current yield on a seasoned coupon bond, an overnight-index swap rate or an instantaneous forward rate.

The target for GF-M04 is the **future zero-coupon spot yield at a fixed residual maturity**, with a timestamped geography and curve-construction methodology. A six-month-ahead forecast of the 10-year yield means *the 10-year spot yield observed six months later*, not the yield on today's 10-year bond after six months of roll-down.

For a continuously compounded annual zero yield, the discount factor is defined by:

`D(t, T) = exp[-(T-t) × y(t, T-t)]`.

From today's discount curve, one can compute the zero rate implied for lending over a future interval. That **forward-implied curve** is an important market comparator, but **not** a guaranteed or unbiased forecast of future spot rates: it reflects priced risks and term premia. The [New York Fed's term-premium work](https://www.newyorkfed.org/research/data-indicators/term-premia-tabs) demonstrates why the distinction matters.

Negative yield observations are economically possible, so blindly forcing all rates to be positive would be a modeling mistake. Instead the model must enforce valid discount-factor conversions and label compounding, day-count and units explicitly.

## The baseline is hard to beat

The strongest starting competition is between (a) assuming each spot rate remains unchanged and (b) using today's maturity-consistent forward-implied zero rates. The primary forecast model should first establish measurable improvement against these on the *same outcomes*.

The classic [Diebold–Li (2006) paper](https://doi.org/10.1016/j.jeconom.2005.03.005) represents a yield curve using three economically interpretable dynamic factors:

- **Level:** broad shifts across maturities.
- **Slope:** relative short- versus long-rate movement.
- **Curvature:** hump or bend in medium-maturity rates.

A simple lagged-factor prediction can outperform more elaborate approaches in some datasets, but not universally. Dynamic Nelson–Siegel is therefore a **benchmark and interpretability foundation**, not an accuracy guarantee.

More complex alternatives worth testing include macro-augmented factor VARs, Kalman-filter state-space models with time-varying volatility, arbitrage-free Nelson–Siegel and regularized machine learning. [Christensen, Diebold and Rudebusch (2011)](https://doi.org/10.1016/j.jeconom.2011.02.011) present a principled arbitrage-free NS class. [Fernandes and Vieira (2019)](https://doi.org/10.1016/j.jedc.2019.103720) report improvements with forward-looking macro factors in their US study. These are hypotheses to replicate, not GeFi outcomes.

### What recent comparisons say

[Caldeira and coauthors](https://doi.org/10.1111/jtsa.12769) (first published September 2024, journal issue 2025) find that the better DNS extension depends on the maturity; an additional decay parameter did not help in their sample. [Olszewski (June 2026)](https://doi.org/10.59139/ps.2026.02.2) finds ARIMA performs better than Random Forest for certain Nelson–Siegel factor forecasts on **US swap** data. Conversely, a [Chinese government-bond study (August 2026)](https://doi.org/10.1016/j.jik.2026.101144) reports the strongest performance for Extra Trees among its candidates.

These results do not conflict: they evaluate **different countries, rate instruments, horizons and samples**. An unconstrained universal "AI beats traditional models" claim would not be justified.

## Generative finance: build coherent distributions, not merely plausible pictures

A generator could create *many possible future curves* conditioned on the current term structure, policy information, macro releases and market volatility. This is different from merely fitting one expected curve.

A proposed two-track research programme is:

1. **Predictive track:** compare point forecasts and calibrated intervals for each future tenor, using unchanged, forward, DNS and carefully controlled statistical/ML candidates.
2. **Generative track:** generate **joint future curve paths**, including plausible non-parallel shocks, extreme steepening or flattening and coherent cross-tenor correlations. Benchmark conditional distributions using proper probabilistic scores and held-out events.

A [2026 diffusion-model paper](https://www.sciencedirect.com/science/article/pii/S0957417426018075) demonstrates OIS-derived yield-curve scenario generation conditioned on financial and macro variables. It reports scenario reproduction, but the study's underlying data cannot be shared; reproducing the curve's appearance does not on its own establish forecast accuracy.

Generative outputs should retain realistic time/maturity dependence, economically interpretable factors and valid positive discount prices. Satisfying those properties alone is **not** proof of dynamic absence of arbitrage. Claim stronger pricing consistency only after appropriate model-specific tests.

## Data: the hidden source of forecasting errors

GeFi's first dataset priority should be **auditable zero-coupon curve estimates, not a mixture of published yield tables**.

| Area | Starting point | Caution |
| --- | --- | --- |
| Euro area | [ECB nominal AAA sovereign spot yield curves](https://data.ecb.europa.eu/methodology/yield-curves) | AAA *composite euro-area* series, not a universal "EU government" rate; preserve ECB revisions, release visibility and reuse policy |
| United States | [U.S. Treasury end-of-month nominal coupon issue **spot** data](https://home.treasury.gov/data/treasury-coupon-issues-and-corporate-bond-yield-curves/treasury-coupon-issues), optionally [Fed fitted nominal curve](https://www.federalreserve.gov/data/nominal-yield-curve.htm) | Ordinary daily Treasury CMT quotes are **par yields**, not spot; current fitted histories may not equal initial vintages |
| United Kingdom | [Bank of England nominal gilt liability spot curves](https://www.bankofengland.co.uk/statistics/yield-curves) | Archives can be revised and have no public yield-curve API; SONIA OIS is a separate instrument family |

The existing GeFi ECB analysis reports **132 of 132 complete monthly cutoffs** in its 2015–2025 six-tenor vintage audit. That says the selected source curves can be constructed at those cutoffs; it does **not** establish the accuracy of a forecast trained on them. The next step is an authorized, rights-cleared dataset snapshot and preregistered origin/outcome split.

For macroeconomic inputs such as CPI, real activity and monetary-policy surprises, the release and revision calendar is just as important as the value. Later-revised historical CPI values cannot be silently used to simulate what a trader knew months earlier. [ALFRED's archival-vintage conventions](https://alfred.stlouisfed.org/help/downloaddata) illustrate the required information boundary.

## How to evaluate the future system

A meaningful study would use expanding/rolling **forecast origins**, a frozen instrument/tenor grid, predefined training/validation/final-holdout boundaries, and only data publicly observable at each origin. Horizons might include 1, 3, 6 and 12 months where source availability supports them; exact choices must be registered before final evaluation.

Every maturity/horizon/geography should report *paired* RMSE and MAE in basis points against unchanged and forward curves, sample counts, missingness and bias. Prediction bands should report coverage, width, and proper scoring rules such as CRPS or interval score. A model that produces artificially enormous bands could attain coverage but is not automatically a good forecaster.

Overlapping monthly multi-month forecasts have serially related errors; apply statistically appropriate paired loss-differential inference rather than reading an attractive single RMSE as decisive. Report calm versus stress behavior and refuse an "accurate" label when held-out evidence is inadequate.

The following results remain **unknown** for GeFi: forecast accuracy, forward-relative skill, joint interval calibration, Sharpe ratio, hedging value, and performance after costs. Numerical examples from unrelated papers should never be displayed as model measurements.

## What needs to be built

First, register and run the euro-area point-in-time benchmark study with the existing GF-M04 numerical component and source adapter. Second, qualify the US Treasury and UK gilt historical availability and construction rules. Third, challenge dynamic Nelson–Siegel with vintage-safe macro models, constrained affine versions and only then nonlinear ML. Fourth, test calibrated generative distributions separately. Finally, integrate evidence, availability, source health, model fallbacks and honest uncertainty into the shared GeFi model workspace.

**Engineering research dossier:** [GF-M04 full literature review, equations, source/rights matrix, six-stage experiment design, metrics and acceptance gates](https://github.com/GenerativeFinance/gefi/blob/main/platform/evaluation/GFM04-RESEARCH-AND-EXPERIMENT-PLAN.md). See also [implementation issue #117](https://github.com/GenerativeFinance/gefi/issues/117).

The guiding standard is simple: **a forecast is not credible because its curve looks realistic. It becomes credible only when its information set, benchmarks, uncertainty and results survive reproducible out-of-sample testing.**
