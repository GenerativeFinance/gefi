---
title: Volatility Surface Service
slug: volatility-surface-service
category: Primitives / Volatility
featured: false
risk: medium
maturity: Research
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Research-stage option implied-volatility surfaces with strike and maturity diagnostics. Black-76 and flat-strike variance have synthetic reference evidence; SSVI, SABR, Heston and separate GARCH forecasting are not live.
metrics:
  - { label: "Availability", value: "Research specification" }
  - { label: "Numerical evidence", value: "Synthetic GF-M89" }
  - { label: "Market accuracy", value: "Not evaluated" }
  - { label: "API export", value: "Not available" }
analytics: true
demo:
  output: curve
  cta: Preview a hypothetical surface
  lead: Design-only workflow showing an intended term-structure or skew slice. No live quote feed, supported calibration toggle, measured accuracy, validated tradable edge or functioning API export is implied.
  series_label: Illustrative implied vol
  chart_label: Illustrative volatility term structure
  x_labels: [1w, 2y]
  fields:
    - name: underlying
      type: text
      label: Illustrative underlying
      value: SPX
      placeholder: Ticker
    - name: model
      type: select
      label: Proposed model
      options: [Black-76 baseline, SSVI research, SABR research, Heston research]
      value: Black-76 baseline
    - name: slice
      type: select
      label: Intended view
      options: [Term structure, Skew, Full surface]
      value: Term structure
    - name: moneyness
      type: number
      label: Moneyness
      value: 100
      min: 50
      max: 150
      unit: "%"
---

> **Research specification — not a runnable or market-validated volatility-surface service.**
> The illustrative controls and proposed $199/month catalogue metadata are not
> a live subscription, model selection, API export or calibrated market result.
> The GeFi public model page correctly shows this model as not runnable.

## Research and mathematical methods

The [GF-M89 volatility-surface research dossier](../platform/docs/financial/volatility-surface-service-research.md)
reviews market-data conventions, Black-76 option pricing and implied-volatility
inversion, SVI/SSVI/eSSVI, SABR, Heston, GARCH, static-arbitrage constraints,
forward and discount inputs, quote-quality exclusions, validation, uncertainty
and immutable consumer versioning. Its bibliography includes primary
mathematical publications and provider methodology. It proposes experiments
and release gates, not empirical model performance.

A fitted **option-implied** volatility surface represents European option
prices across strike and maturity, usually through
total implied variance w(k,T) = sigma_imp(k,T)^2 T, with
k = ln(K/F_T) and an explicitly supplied forward F_T.
Model prices must respect their documented contract and carry assumptions.
Smooth implied volatility alone is not proof of arbitrage-free prices.

**GARCH-family forecasts are separate:** conditional historical-return variance
is a physical-measure forecasting problem, not a substitute for risk-neutral
implied-volatility calibration. Future realized volatility and a fitted options
smile must never be reported as interchangeable estimates.

## What is implemented and measured

- The [Black-76 quote/IV numerical handoff](../platform/services/quant-engine/QUOTE-IV-HANDOFF.md)
  documents bounded **European** option inversion, supplied forward/discount,
  put/call bid/ask parity, price bounds, root conditioning and explicit exclusions.
  It does not cover American exercise or a calibrated cross-strike smile.
- The [flat-strike term-variance handoff](../platform/services/quant-engine/BLACK-VARIANCE-CURVE-HANDOFF.md)
  documents a monotone total-variance fit and bounded interpolation, not
  a fitted SABR, Heston, SSVI or eSSVI surface.
- Raw SVI is separately implemented under **GF-M64** as an expiry-by-expiry
  research diagnostic with finite-grid butterfly/calendar flags. Detected
  violations are reported, not automatically repaired. It is not itself an
  activated GF-M89 production surface.
- The [pre-registered GF-M89 experiment](../platform/evaluation/gfm_protocols/GF-M89.json)
  and [experiment report](../platform/evaluation/GFM-EXPERIMENTS.md)
  document **11/11 passed constructed-data criteria over 43 synthetic
  executions**, as reported in [PR #414](https://github.com/GenerativeFinance/gefi/pull/414).
  This verifies selected numerical/reference behaviors **only**.
  Real-market held-out calibration error and realized-volatility forecast error
  remain unavailable. These are not claims of tradable alpha or predictive accuracy.

## Proposed surface workflow and evaluation

A future usable service must reconcile time-stamped option bid/ask and
contract identity with forwards, dividends, discounts, settlement,
day-count and source rights; exclude invalid or stale quotes; commit the
calibration/holdout split; fit a declared representation; and return
annualized implied volatility, total variance, option prices and quote
residuals with units and exclusions.

Any accepted curve must pass *applicable* parity, price bounds, strike
monotonicity/convexity and calendar checks and publish the tested maturity,
strike, interpolation and wing support. A finite diagnostic grid does not
prove arbitrage freedom over the continuous domain. Calibration sensitivity,
holdout fit, parameter uncertainty (or an unavailable reason), optimizer
status, provenance and license restrictions must remain visible. An
out-of-support query must fail explicitly, not silently extrapolate.

The research dossier proposes constrained SSVI/eSSVI for a cross-expiry
implied-volatility representation, with SABR/Heston evaluated against
asset-specific conventions and separate realized-variance forecasting tests.
Neither model comparison nor price residuals prove executable arbitrage.

## Model version and consumer protections

Every future approved surface needs immutable quote/source, configuration,
model, numerical environment and artifact identities. Downstream consumers
must explicitly pin an authorized version rather than silently receive a
refitted curve. Degradation-triggered recalibration is a proposed monitored
workflow, **not an existing operating promise**. A passing synthetic
experiment does not authorize a project run: use the
[existing project activation policy](../platform/docs/financial/model-capabilities.md).

Complete-workload proof remains **unsupported**; proof-required attempts
must block rather than assert a cryptographic assurance that has not been
implemented or reviewed.

## Price and availability

A $199/month Pro-tier figure appears in the historical catalogue as
**proposed pricing**, not an active purchasable or callable surface service.
The current public model is a research specification and cannot be run by
customers. No live source data, performance figure or SLA is claimed.
