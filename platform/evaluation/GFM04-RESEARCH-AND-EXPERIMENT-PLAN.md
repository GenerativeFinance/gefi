# GF-M04 | Yield-Curve Forecaster: evidence review and experimental research plan

**Research cut-off:** 2026-12-07  
**Model:** [Yield-Curve Forecaster](https://gefi.io/explore/models/yield-curve-forecaster)  
**Tracking:** [#117](https://github.com/GenerativeFinance/gefi/issues/117) · [programme #57](https://github.com/GenerativeFinance/gefi/issues/57)  
**Document status:** Literature review and proposed *prospective* experiment design. **Not an experiment registration, dataset admission, production capability, benchmark result, investment recommendation or backtest.**

## Executive conclusions

1. Forecast the **future observed zero-coupon sovereign spot curve** at a stated future observation time and fixed time-to-maturity grid. The *current* forward-implied curve is a separate financial comparator, not an observed expectation or the realized future curve. Do not confuse instantaneous forwards with an h-ahead tenor-specific forward zero curve.
2. Start with difficult-to-beat baselines (unchanged spot curve, correctly derived forward-implied curve) and a transparent three-factor dynamic Nelson–Siegel (DNS) candidate. Add macro-factor VAR, time-varying/heteroscedastic DNS, affine arbitrage-free NS (AFNS), regularized multivariate regression, and ML only if they add *out-of-sample* value.
3. A state-of-the-art **generative** track should produce coherent, conditional *joint curve distributions and stress scenarios* rather than merely synthetic historical-looking curves. Its scenario realism and conditional forecast skill are distinct claims and need separate evaluations.
4. Prefer **point-in-time observed zero-coupon series**, with traceable revisions, publication/capture times and construction versions. Treasury **par** yields are *not* zero-coupon spot yields. Mismatched quote conventions or hindsight-revised histories can invalidate the exercise before modeling begins.
5. The current code provides synthetic numerical-conformance and limited rolling-evaluation primitives; the ECB source has a documented vintage audit and adapter. **No GF-M04 approved empirical forecast-accuracy experiment has run.** Neither the ECB's 132/132 complete cutoffs nor arithmetic unit tests are model-performance results.
6. A production decision must rely on registered, untouched holdouts, uncertainty calibration, regime robustness, failure behavior and rights-cleared reproducible data. Do not pre-assign an RMSE, superiority claim, model weight, release status or acceptance threshold.

### What existing GeFi code actually supports

| Asset | Current boundary | Research consequence |
| --- | --- | --- |
| `platform/services/quant-engine/gefi_quant/yield_curve.py` | `yield-curve-1.0.0`: parse supplied zero rates, check conversions, log-discount interpolation, forward comparator, fixed-lambda NS factor fit, direct h-step per-factor AR(1), insufficient-sample random-walk fallback | A **candidate baseline/reference engine**, not a trained production ensemble |
| Same module | `yield-curve-evaluation-1.1.0`: consecutive monthly curves, registered evaluation, error-by-tenor, unchanged/forward comparisons, matured-error-based intervals and regime reporting | Add actual rights-cleared population, prespecified tests and final-run policy; preserve current versioned outputs |
| `platform/evaluation/GFM04-POINT-IN-TIME.md` | Future outcome availability determines whether historical calibration errors are usable; unavailable out-of-knot forward comparisons are explicit | Do not import a future holdout error into a current interval |
| `platform/evaluation/GFM04-GFM05-SOURCE-QUALIFICATION.md` | Official ECB AAA nominal Svensson curve provenance, 2015–2025 vintage analysis, 132 complete monthly cutoffs | Data qualification ≠ preregistered forecast/backtest |
| `platform/evaluation/GFM04-ECB-CURVE-INPUTS.md` | Versioned adapter retains exact tokens, revisions and `completeCurveVisibleAt` separate from decision cutoff | Use only if S01 grants authorized raw snapshot, source rights and registration; no silent gap fill |
| `_models/yield-curve-forecaster.md` | Earlier catalogue copy claims illustrative 2y/10y RMSE and GA despite no supporting experiment | Remove unsupported accuracy claims and distinguish research state from availability |

The public GeFi explorer correctly says **research specification, not runnable, not evaluated** on 2026-12-07. This document adds *research* and does not itself change that state.

## 1. Target definition and financial meaning

Define a forecast origin `t`, forecast horizon `h` (calendar months or exact days, always specified), and residual maturity `τ` in **years**. The target is the future estimated **nominal sovereign zero-coupon spot yield** `y_{t+h}(τ)` for a fixed tenor `τ` in a named geography and curve-construction family. It is *not* the yield today of a bond that will roll down to maturity `τ−h`, and it is not necessarily a realized trading return.

Three distinct objects must be labeled explicitly:

- **Spot at origin:** the present curve `y_t(τ)`. The naive driftless benchmark is `\hat y^{RW}_{t+h|t}(τ)=y_t(τ)`.
- **Forward-implied at origin:** the h-start forward zero rate over residual tenor `τ` obtained from discount factors at `h` and `h+τ`. This is a *risk-neutral, term-premium-influenced price-implied comparator*, not an unbiased forecast of realized spot rates.
- **Observed target:** the future source curve `y_{t+h}(τ)` **as first available under the registered vintage policy**. This may differ from a later-revised historical series.

For continuously compounded zero yields (rates in decimal fractions, tenors in years):

`D_t(τ)=\exp[-τ\,y_t(τ)]`; `D_t(0)=1`, `D_t(τ)>0`.

The **h-start zero** over a residual length `τ` is

`f^{(0)}_t(h,τ)=-\frac{1}{τ}\log\frac{D_t(h+τ)}{D_t(h)}`.

The **instantaneous forward** is a *different object*:

`f^{inst}_t(τ)=-\frac{\partial \log D_t(τ)}{\partial τ}`.

These become different curves except in limiting/flat cases. In non-continuous compounding, convert discount ratios back with the *source's declared convention*, never apply the continuous formula to coupon-equivalent percent quotes. The current code's `forward_implied` produces tenor-specific forward zero rates and returns null if `h+τ` exceeds the last supported knot. It permits negative rates and positive discount factors above one. **Never** impose `D≤1` or monotone discount factors as unconditional requirements when negative yields are possible; positivity of discount prices is the basic invariant.

**Units:** 1 bp = 0.0001 in decimal rate = 0.01 percentage point; distinguish source `percent` from `bp`. Each instrument records currency, nominal/real, sovereign vs OIS vs swap, observation date, accessible-at UTC timestamp, rate representation, day count, compounding, knot set, method version and source license.

Use one declared primary comparison grid such as 1y, 2y, 5y, 10y, 20y and 30y **only where source coverage actually supports it**, plus separately registered short tenors. Do not silently fill an unavailable 30y data point or treat 3m as universal. The initial ECB adapter emits 12/24/60/120/240/360 months; UK and US need independent source qualifiers.

### Economic decomposition

Long yields reflect expected short rates, time-varying term premia, supply/demand/liquidity and other effects. The New York Fed ACM term-premium estimates illustrate that expectations and premium are **modeled** and not separately observable. The forward-implied curve is therefore **not** an assertion that market participants literally expect the displayed realized future spot curve. Cross-sectional fitting quality and time-series predictive accuracy must be scored separately.

Use downstream cases only with properly tested assumptions: interest-rate scenario dashboards, balance-sheet duration/DV01, yield shock attribution, curve steepener/flatteners, cross-market monitoring, and stress testing. Trading alpha, hedging gains, recession timing, portfolio outperformance and suitability are separate and **unproven**.

## 2. Candidate statistical and generative model families

All candidates use identical registered information sets, tenors and origins. The default null hypothesis is that additional complexity **does not** improve on the unchanged curve.

| ID / model | Mathematics / contribution | Main trade-offs | Stage |
| --- | --- | --- | --- |
| B0 unchanged curve | `\hat y_{t+h|t}(τ)=y_t(τ)` | Essential strong random-walk baseline | **mandatory** |
| B1 forward-implied | `-\log[D_t(h+τ)/D_t(h)]/τ` | Transparent market-implied comparator, may include premia; out-of-range null | **mandatory when supported** |
| B2 direct tenor AR / seasonal naive | AR(1) or ARIMA by tenor, fitted only on past train data | Simple univariate control, weak cross-tenor coherence | **mandatory challenger** |
| M1 DNS / Diebold–Li | Three latent factors and tenor loadings, time dynamics for factors | Interpretable; no built-in no-arbitrage dynamics | **first candidate** |
| M2 macro-augmented DNS / VAR | Future factors from lags plus vintage-available policy, inflation and growth inputs | Macro lookahead, publication lags and revision risk | **second candidate** |
| M3 state-space DNS | Kalman filter, latent factors, stochastic-volatility or time-varying decay | More flexible, greater estimation risk | **ablation** |
| M4 AFNS / affine term structure | Risk-neutral pricing-consistent factor dynamics and term premium decomposition | No-arbitrage helps coherence; forecast benefit is empirical, not guaranteed | **ablation** |
| M5 penalized multi-output / tree ML | Ridge/elastic net, gradient boosting or Random Forest on lags and vintage features; predict factors or joint changes | Nonlinearity vs small effective sample and instability | **challenger only** |
| M6 neural temporal models | Regularized TCN/Transformer or probabilistic sequence model for joint factors/yields | High capacity; rigorous compute/data ablations needed | **research** |
| G1 conditional generative model | Conditional diffusion/flow or low-dimensional probabilistic factor process generating joint paths | Scenario coverage and coherence may improve; generated realism ≠ predictive skill | **separate scenarios track** |
| E1 ensemble | `\hat y^{ens}=\sum_k w_{k,t,h,τ}\hat y^{(k)}` with `w_k≥0,\sum w_k=1` | Weights must come only from prior rolling validation; avoid regime/horizon overfit | **after individual qualification** |

### Dynamic Nelson–Siegel

For maturity `τ` in years and decay parameter `λ_y>0` per year,

`y_t(τ)=\beta_{L,t}+\beta_{S,t}\frac{1-e^{-\lambda_y τ}}{\lambda_y τ}+\beta_{C,t}\left[\frac{1-e^{-\lambda_y τ}}{\lambda_y τ}-e^{-\lambda_y τ}\right]+\varepsilon_{t,τ}.`

Level tends to the long-maturity yield, slope influences the short end, curvature captures the hump. Existing code takes `lambdaPerMonth` with tenor measured in **months**: convert consistently via `λ_y=12λ_{month}` if using years. Lock decay selection strictly on training folds; never tune it using final holdout. Treat NS fitting error and future factor forecast error as separate diagnostics.

Candidate h-direct factor model:

`\widehat{\boldsymbol\beta}_{t+h|t}=\boldsymbol a_h+A_h\boldsymbol\beta_t+\Gamma_h\boldsymbol x^{available}_t,`

where `x` includes only vintage-eligible predictors. Compare independent AR(1), multivariate VAR, and macro-augmented variants; freeze per-horizon parameters at each origin. Maturity- or geography-specific model winners require prespecified multiple-testing control and sufficient holdout counts.

### Regimes and distributions

Define calm/stress **using features observable at the origin** for conditional model routing; if stress classification comes from a future outcome, use it **only for ex-post evaluation stratification**. Suggested candidates to predefine: rate-volatility index/realized volatility from historical rates, large policy surprises, recession/major shock calendar and liquidity disruptions. Do not retrospectively select the regime threshold or benchmark winners from the final holdout.

For probabilistic models, produce joint paths or joint curve distributions with explicit horizon, covariance, and marginal bands. Use a positive-discount-price representation (e.g. log-discounts) while allowing negative zero rates; check price consistency and optional forward smoothness. Coherence of independently predicted yields does **not** imply a dynamically arbitrage-free term-structure model. Separate checks for generated curve fitting, risk-neutral pricing consistency and real-world outcome forecasting. Generative models must not be used as substitute for observed final-holdout data.

## 3. Source feasibility and rights / provenance

| Geography and status | Candidate source | Instrument, coverage and important trap | Intake policy |
| --- | --- | --- | --- |
| **EU: most qualified** | [ECB yield curves](https://data.ecb.europa.eu/methodology/yield-curves), [official YC metadata](https://data.ecb.europa.eu/data/datasets/YC/YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_1Y), [ECB history API](https://data.ecb.europa.eu/help/api/data) | AAA euro-area nominal sovereign **Svensson zero-coupon** series; not a single EU government's debt; official published estimates may be revised. Underlying price data have separate rights | Reuse existing [qualifier](GFM04-GFM05-SOURCE-QUALIFICATION.md) and [adapter](GFM04-ECB-CURVE-INPUTS.md); retain unmodified statistics/metadata and attribution per [ESCB reuse policy](https://www.ecb.europa.eu/stats/ecb_statistics/governance_and_quality_framework/html/usage_policy.en.html). Existing 132/132 audit covers *availability* only |
| **US: source qualification pending** | [Treasury nominal coupon issue spot rates](https://home.treasury.gov/data/treasury-coupon-issues-and-corporate-bond-yield-curves/treasury-coupon-issues) | Month-end *spot* and forward datasets exist; downloads can be retrospective editions without historical release vintages | Pin raw monthly source and construction rule; qualify release/archival timing; do not treat a current download as point-in-time truth |
| **US: alternative cross-check** | [Federal Reserve Board Gürkaynak–Sack–Wright nominal estimates](https://www.federalreserve.gov/data/nominal-yield-curve.htm) | Smoothed off-the-run Treasury coupon-based nominal estimates, not the Treasury's par CMT series; Board warns series are revisable, posted about weekly and not an official statistical release | Use as explicitly versioned secondary robustness source; trace methodology/vintage and maturity range |
| **US: NOT direct zero input** | [Treasury par yield methodology](https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics/treasury-yield-curve-methodology) | Daily CMT **par/bond-equivalent** yields; Treasury says daily zero-coupon rates are not published in this table; methodology changed in Dec 2021 | Only use after a registered, independently tested instrument-to-zero bootstrap with cashflows and conventions; keep par and spot distinct |
| **UK: source qualification pending** | [Bank of England government liability curves](https://www.bankofengland.co.uk/statistics/yield-curves), [terminology](https://www.bankofengland.co.uk/statistics/yield-curves/terminology-and-concepts) | Published nominal sovereign estimated **spot** and instantaneous forwards; continuously compounded annual quotations. Archives may be revised; no yield-curve API. OIS is a *different* curve | Record archived files, attribution/third-party rights, availability cutoffs, fitted-curve revisions and missing maturities. Do not mix gilt and SONIA OIS |
| **Ancillary factors** | [NY Fed ACM term premia](https://www.newyorkfed.org/research/data-indicators/term-premia-tabs), [FRED/ALFRED vintage guidance](https://alfred.stlouisfed.org/help/downloaddata) | Term premia are model estimates, not traded spot yields; standard FRED typically exposes latest vintage, ALFRED exposes real-time histories | Can enter a versioned robustness study after historical *availability* and data rights are proven |

**Geography label:** Use **euro area (ECB AAA composite)** rather than "EU government curve" when describing the specified ECB series. The UK is a separate sovereign curve; use **US Treasury**, **UK gilt**, **euro-area AAA composite**. Never compare a US par CMT forecast with a euro-area spot curve as though both are identical targets.

**Dataset record fields (proposed, not new shared contract):** `sourceId`, `sourceUrl`, `rightsPolicyVersion`, `rawSha256`, `observationDate`, `publishedAtUtc`, `capturedAtUtc`, `validFromUtc`/`validToUtc`, `decisionCutoffUtc`, `curveId`, `geography`, `currency`, `issuerBasket`, `nominalOrReal`, `instrumentType`, `constructionVersion`, `tenorMonths`, `rateValueText`, `unit`, `compounding`, `dayCount`, `sourceQualityFlags`, `missingTenors`. A hash proves identity, *not* source authenticity, rights or non-lookahead.

## 4. Point-in-time experiment design (proposed; NOT registered)

**Stage A — Freeze the observation universe first.** Primary candidate: euro-area six-tenor nominal zero curves at monthly cutoffs, using the previously qualified Jan 2015–Dec 2025 source protocol *only when* a fresh raw archive is permitted, captured and bound to S01's authorized source snapshot. The audited 132 monthly cutoffs are eligible *source-construction candidates*, not guaranteed forecast samples (history warm-up and horizon censor them). Define exact split dates, minimum warm-up, horizon grid and tenor availability *before* touching final holdout. No backdated registration; retrospective-access policy must be authorized explicitly.

**Stage B — Lock forecast targets and baselines.** For each origin, compute future fixed-tenor spot yields at `h=1, 3, 6, 12` calendar months *only when those months/outcomes are available*. Use `h=1,6,12` as a smaller initial confirmatory set if preregistered. Benchmark B0 unchanged and B1 h-start forward-implied where `h+τ` is in source range. Record B1 coverage and missingness; do **not** treat missing forwards as zero errors or drop the same model points asymmetrically.

**Stage C — Lock training / evaluation.** Expanding or rolling window chosen *in advance*, strictly past-only initial training and inner validation. An origin at month `t` may train on a label observed and **published** by the origin only. Forecast horizons can create overlapping outcomes; keep origin and target timestamps, maturity ordering and embargo/maturation explicit. Final holdout is sealed until hyperparameters, candidate set, baselines, ensemble rule, primary metrics and comparison policy are frozen.

**Stage D — Execute staged experiments.**

| Study | Inputs & method | Confirmatory question | Gate before execution |
| --- | --- | --- | --- |
| E0 invariants | Existing producer and adapter synthetic fixtures | Are units/discount conversions/forward boundaries/vintage selection correct? | Already *conformance-tested*; not predictive |
| E1 primary ECB | B0, B1, B2, current DNS on point-in-time six-tenor panel | Does DNS improve RMSE and MAE by horizon/tenor over B0/B1? | Authorized raw source, policy, registered holdout |
| E2 robustness | Changed decay, constrained macro DNS, state-space/AFNS variants | Are gains robust to model choice, volatility regime and origin vintage? | E1 frozen; no final-holdout tuning |
| E3 US/UK replication | Sovereign zero curve with independent US/UK source qualification | Does a preselected challenger generalize? | Source rights, spot conversion and actual archive timestamps |
| E4 probabilistic | Factor residual bootstrap / probabilistic state-space / conformal then conditional generative | Are intervals calibrated and joint tail scenarios credible? | Matured-error-only calibration, sufficient history, proper scores |
| E5 financial relevance | On frozen rates, price canonical zero-coupon instruments and fixed portfolios; shock risk | Are PV/DV01/scenario-risk errors useful beyond a baseline? | Independently specified pricing instruments, costs, separate risk metric |

A research novelty such as 2026 conditional diffusion should be a **G-track experiment after E1**, tested against Gaussian/resampled factor paths. It must show conditional distributional skill on observed unseen outcomes, not merely low curve-reconstruction error. Different 2026 studies reached different conclusions about ML versus simpler time-series models on different markets; do not transfer those findings directly to the current target.

**Example information-filter pseudocode:**

`for origin in registered_origins:`  
`    visible = records with publishedAtUtc <= origin.cutoff and active_vintage(origin.cutoff)`  
`    train = past curves and target labels whose outcomes were published by origin.cutoff`  
`    params = fit(model, train, inner_validation_only)`  
`    emit immutable forecast(origin, params, visible_snapshot_digest)`  
`    defer scoring until target publication and final-holdout policy permit it`

Use missing outcomes / source downtime as **explicit abstentions**. Historical retrospective scoring can only proceed under an approved protocol that separates reconstruction assumptions from proven release vintages.

## 5. Exact evaluation and uncertainty

Let `e_{t,h,τ}=\hat y_{t+h|t}(τ)-y_{t+h}(τ)` in decimal rates. Multiply by 10,000 for bp.

- **MAE (bp):** `\mathrm{MAE}_{h,τ}=10^4N^{-1}\sum_t|e_{t,h,τ}|`.
- **RMSE (bp):** `\mathrm{RMSE}_{h,τ}=10^4\sqrt{N^{-1}\sum_t e_{t,h,τ}^2}`.
- **Bias (bp):** `10^4N^{-1}\sum_t e_{t,h,τ}`; retain N and missingness for every horizon, country, tenor and regime.
- **Relative skill:** `1-\mathrm{RMSE}_{model}/\mathrm{RMSE}_{baseline}` (defined only when baseline RMSE>0 on the *same paired observations*).
- **Factor errors:** separately evaluate NS level/slope/curvature forecasts; do not confuse factor RMSE with spot RMSE.
- **Predictive distributions:** interval coverage at preregistered nominal levels, mean band width, interval/Winkler score and CRPS; jointly, energy score or equivalent proper multivariate rule, covariance/shape diagnostics and tail-event coverage.
- **Statistical comparisons:** paired loss differentials vs B0 and B1, horizon-aware HAC/Newey–West standard errors or suitable moving-block bootstrap for overlapping forecasts; Diebold–Mariano-style tests with explicit assumptions, confidence intervals, sample sizes and correction for multiple maturities/models. A p-value alone does not establish economic significance.
- **Financial errors:** downstream spot-discount pricing differences, PV and key-rate duration error, realized shock/hedge shortfall under a held-out, fixed valuation policy. Include spread and financing assumptions before any backtested trading comparison.

**Interval filtration:** At origin `t`, calculate calibration residuals only for earlier origin forecasts whose *actual target curves have already been published at t*. With horizon `h>1`, do not use any as-yet-unmatured target. For empirical coverage, distinguish marginal intervals by tenor from simultaneous curve bands; marginal 90% coverage does **not** imply 90% joint curve coverage. Report sample counts and return `unavailable` if insufficient history.

**Fairness of comparisons:** Report each model and baseline on the same scored origin–target–tenor pairs *and* show candidate-specific missing rate. If B1 lacks support beyond 30 years, do not assert a win against B1 at 30y+h without comparable observations. Distinguish forecast origin price-time from delayed market-source publication-time.

**Pre-registration thresholds:** Acceptance levels for paired RMSE skill, coverage deviations, sample sizes, permissible missingness, subperiod stability, confidence intervals, operational latency and data lag are **deliberately not chosen here**. Register them on allowed data and risk requirements *before* final-holdout inspection; do not harvest them from outcomes. The existing `registration` guard and shared evaluation governance take precedence.

## 6. Risks, failure modes, rejection / abstention policy

1. **Lookahead / revision leakage:** modern downloads replace historic estimates, later macro revisions leak, training includes unpublished future labels. Require source raw bytes, valid-time windows, actual publication timestamps and lineage.
2. **Par/spot/forward category error:** US CMT par, UK instantaneous forward and ECB zero yields are not interchangeable. Record category and conversion equations; refuse invalid mixes.
3. **Incomplete curve:** missing knots, changed issuer population, curve method or month; refuse implicit carry-forwards. Cross-country "common-tenor" comparisons must be explicitly bounded.
4. **Negative/low rates:** do not clamp negatives; positive discount price requirement holds, but negative yields imply price above par for zero-coupon bonds under stated conventions.
5. **False no-arbitrage claims:** smooth NS curve or positive discount prices alone are not a full dynamically arbitrage-free term-structure model. Label AFNS separately and test it.
6. **Regime instability:** crisis spikes, zero/negative rate episodes, QE, 2022–2023 hikes and later reversals. Define disjoint prespecified stress windows and report both calm and stress; do not route via future stress labels.
7. **Hyperparameter/data snooping:** lambda, factor dimension, model class and ensemble weights all require nested pre-holdout tuning and recorded trials.
8. **Forecast-vs-scenario conflation:** plausible generated shapes are not evidence of improved realized spot prediction.
9. **Thin-tail uncertainty:** one-tenor interval coverage can hide correlated whole-curve tail failures; evaluate joint tail diagnostics.
10. **Temporal mismatch:** business day/holiday timing, ECB next-month cutoff, BoE following-business-day publication and US weekly staff updates demand source-specific cutoffs.
11. **Licence ambiguity:** ECB statistical releases do not grant underlying MTS quotes; BoE content may incorporate third-party rights. Preserve original metadata and obtain a rights review before redistribution/model training.
12. **Misleading UX:** the existing legacy catalogue's numerical RMSE values have no published experiment backing. Suppress them until measured, provenance-linked, and dated. Do not call a reference-only computation "live forecast".

## 7. Proposed GeFi output and UX specification (not currently implemented)

A defensible future UI should show:

- Geography as **US Treasury / UK gilt / euro-area AAA composite**; curve type (nominal spot), valuation timestamp, *data available at* timestamp, construction/compounding/source version and latest source health.
- Horizon selector: registered 1/3/6/12-month options, disabled when unqualified. Fixed tenor axis with spot-at-origin, **model forecast**, **forward-implied comparator**, and observed outcome *only after it is known*.
- Per-tenor estimate, 50%/80%/95% intervals once validated, forecast-minus-unchanged and forecast-minus-forward bp spread, effective eligible origin counts; no unsupported numbers.
- Evidence pane: model version, dataset/vintage digests, baseline sample counts, RMSE/MAE and calibration by tenor/horizon and calm/stress with interval uncertainty; hide all numeric accuracy claims if `not_run`.
- Interpretation pane: descriptive factor attribution (level/slope/curvature) with explicit distinction between factor-loading decomposition and causal macroeconomic attribution. A causal "policy drove 10y by X bp" claim needs separate identification evidence.
- Transparency: ensemble weights and their date/policy, drift/fallback status, missing tenors, interval/unavailable explanations, disclaimer that this is research and not investment advice. A model with no authorized input or registered evaluation remains not runnable.

Avoid building a disconnected model page: integrate with shared builder, schemas, result-envelope ingestion and evidence UX (#81, #73, #67).

## 8. Prioritized engineering handoff / definition of done

**P0 source/governance:** S01 authorized immutable ECB snapshot and raw digest; S02 final-attempt / holdout population policy (#496); S06 registered cutoffs/origins/tenors/horizons, baseline definitions, metric policy, interval calibration and scenario populations. Address retrospective historical-access rules without fabricating original registration dates. Then qualify BoE and Treasury zero-rate releases separately.  
**P1 confirmatory implementation:** run E1 unchanged/forward/DNS with existing inputs, persist per-origin forecast artifacts, observed outcomes and result envelope; report sample N and missing forwards; check no leakage. Accept no "passed" result unless the preregistered threshold policy is met.  
**P2 model research:** nested DNS ablations, macro vintage VAR, AFNS, conventional ML and interpretable nonnegative ensemble; compare by geography, maturity and horizon with appropriately paired statistics.  
**P3 probabilistic/generative:** calibrated marginal/joint distributions, scenario generator and price-consistency checks; require out-of-sample proper scores before exposing probabilistic forecast claims.  
**P4 production/product:** integrate versioned API/schema, source health, abstention/errors, evidence trace, dashboard and restricted/approved releases; policy and security review, then empirical revalidation.

**A meaningful exit condition** is a rights-authorized, preregistered, reproducible holdout study with all required source/experiment identities, truthful metrics and uncertainty, evidence artifacts, and a reviewer-approved promotion. Passing unit tests or filling the page with plausible plots does not meet this condition. Until then, keep GF-M04 `not_run`, public availability `research specification / not runnable` and proof status `unsupported_complete_workload`.

## 9. Evidence ledger (primary sources and comparative papers)

Accessed/verified during the 2026-12-07 review. Dates below refer to papers' stated publication dates, not a GeFi experiment.

**Foundational term structure and prediction**

1. [Diebold & Li, *Forecasting the term structure of government bond yields*](https://doi.org/10.1016/j.jeconom.2005.03.005), *Journal of Econometrics* 130 (2006). Dynamic Nelson–Siegel level/slope/curvature benchmark; results from the authors' sample are not GeFi forecasts.
2. [Diebold, Rudebusch & Aruoba, *The macroeconomy and the yield curve: a dynamic latent factor approach*](https://doi.org/10.1016/j.jeconom.2005.01.011), *Journal of Econometrics* (2006). Macro/curve interactions motivate vintage-controlled macro extensions.
3. [Christensen, Diebold & Rudebusch, *The affine arbitrage-free class of Nelson–Siegel term structure models*](https://doi.org/10.1016/j.jeconom.2011.02.011), *Journal of Econometrics* (2011). AFNS imposes arbitrage-free dynamics; mixed maturity-specific forecasting improvements, not universal superiority.
4. [Campbell & Shiller, *Yield spreads and interest rate movements*](https://doi.org/10.2307/2298008), *Review of Economic Studies* (1991). Evidence cautions against a literal pure-expectations reading of the forward curve.
5. [New York Fed ACM Treasury term premia](https://www.newyorkfed.org/research/data-indicators/term-premia-tabs), official research data/methods. Market yield = modeled expected short-rate component plus **estimated** premium; not a directly observed decomposition.

**Empirical benchmark and recent candidate research**

6. [Fernandes & Vieira, *A dynamic Nelson–Siegel model with forward-looking macroeconomic factors for the yield curve in the US*](https://doi.org/10.1016/j.jedc.2019.103720), *Journal of Economic Dynamics and Control* (2019). Selected forward-looking macro components improved tested US forecasts in their sample; require as-of vintage integrity before replication.
7. [Caldeira et al., *Forecasting the yield curve: the role of additional and time-varying decay parameters, conditional heteroscedasticity, and macro-economic factors*](https://doi.org/10.1111/jtsa.12769), first published **2024-09-09**, *Journal of Time Series Analysis* 46(2) (2025 issue). Preferred extensions vary by maturity; second decay was not beneficial in that study.
8. [Olszewski, *Yield curve forecasting using the Nelson-Siegel model: ARIMA, VAR and Random Forest*](https://doi.org/10.59139/ps.2026.02.2), published **2026-06-30**, US **swap** yield data, short horizons. ARIMA outperformed Random Forest on factor predictions in the tested setting; not a sovereign-spot replication.
9. [Lin, Li & Hong, *Forecasting Chinese yield curve with machine learning and SHAP*](https://doi.org/10.1016/j.jik.2026.101144), published online **2026-08-20**. Extra Trees performed best among their China candidates; not evidence of a universal ML win.
10. [Fukunishi et al., *Generating the term structure of interest rates with diffusion models*](https://www.sciencedirect.com/science/article/pii/S0957417426018075), *Expert Systems with Applications* (2026). Conditional diffusion of OIS-derived curves and scenario reproduction, including a ~six-month study; underlying study says data are not permitted for sharing. **Generative realism ≠ registered forecasting skill.**
11. [Du & Hong, *A dynamic Nelson–Siegel model for treasury bond yields with irregular mixed-frequency macroeconomic information*](https://doi.org/10.1016/j.econmod.2026.107811), *Economic Modelling* (November 2026). Mixed-frequency macro information with unscented Kalman/GARCH methodology; evaluate on comparable data before adoption.

**Data and evaluation authorities**

12. [U.S. Treasury par yield methodology](https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics/treasury-yield-curve-methodology), updated **2025-02-18**; [Treasury par-vs-zero FAQ](https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics/interest-rates-frequently-asked-questions). Par yield data ≠ direct daily zero-coupon curves.
13. [U.S. Treasury nominal coupon issue zero/forward curve listings](https://home.treasury.gov/data/treasury-coupon-issues-and-corporate-bond-yield-curves/treasury-coupon-issues). End-of-month zero-coupon series candidates; published data availability still requires historical-vintage proof.
14. [Federal Reserve Board nominal fitted curve](https://www.federalreserve.gov/data/nominal-yield-curve.htm). Off-the-run sample, weekly update warning, methodological revision risk.
15. [ECB euro-area YC methodology](https://data.ecb.europa.eu/methodology/yield-curves), [ECB statistics reuse](https://www.ecb.europa.eu/stats/ecb_statistics/governance_and_quality_framework/html/usage_policy.en.html), [ECB real-time data access](https://data.ecb.europa.eu/help/api/data). Euro-area AAA nominal spot, forward and par outputs; versioned publication/rights are crucial.
16. [Bank of England official yield-curve archives/FAQ](https://www.bankofengland.co.uk/statistics/yield-curves), [terminology](https://www.bankofengland.co.uk/statistics/yield-curves/terminology-and-concepts). Sovereign nominal versus SONIA OIS; continuous compounding, revisions, archives and no API.
17. [ALFRED real-time download documentation](https://alfred.stlouisfed.org/help/downloaddata). Vintage validity intervals and first-release values for macro factor controls.
18. [Diebold & Mariano, *Comparing predictive accuracy*](https://doi.org/10.1080/07350015.1995.10524599), *Journal of Business & Economic Statistics* (1995). Paired forecast loss-differential testing.
19. [Gneiting & Raftery, *Strictly proper scoring rules, prediction, and estimation*](https://doi.org/10.1198/016214506000001437), *Journal of the American Statistical Association* (2007). Probabilistic interval scores and CRPS.

**Scope note:** This is a synthesis of published results and official source documentation, not a systematic meta-analysis. Literature sample periods, instruments, forecast horizons, maturities and public data rights differ; no paper's reported improvement is imported as a GeFi result.