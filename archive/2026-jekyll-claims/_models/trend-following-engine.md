---
title: Trend Following Engine
slug: trend-following-engine
category: Trading / Directional
featured: false
risk: medium
maturity: Beta
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Moving-average crossover and prior-channel breakout trend signals with lagged exposure and per-instrument signal strength. Research signals only — GeFi does not place or route orders.
metrics:
  - { label: "GF-M51 experiment", value: "Not run" }
  - { label: "Signal timing", value: "Closed bar + lag" }
  - { label: "Cost model", value: "Turnover sensitivity" }
  - { label: "Execution", value: "Subscriber-controlled" }
analytics: true
demo:
  output: curve
  cta: Generate signals
  lead: Synthetic illustration only. Changing the lookback demonstrates parameter sensitivity; it is not a market-data backtest or a measured GeFi result.
  series_label: Research equity illustration
  chart_label: Hypothetical equity curve — synthetic
  x_labels: [Start, Latest]
  fields:
    - name: universe
      type: select
      label: Universe
      options: [Global futures, US equities, FX majors, Commodities]
      value: Global futures
    - name: lookback
      type: number
      label: Lookback window
      value: 120
      min: 10
      max: 400
      unit: days
    - name: signal
      type: select
      label: Signal type
      options: [MA crossover, Breakout, Both]
      value: MA crossover
    - name: vol_target
      type: number
      label: Volatility target
      value: 12
      min: 1
      max: 40
      unit: "%"
---

> **Research status — not market-validated.** The GF-M51 deterministic numerical reference implementation has unit-tested timing, roll accounting and cost mechanics, but no authorized historical market-data experiment has run. No GeFi Sharpe ratio, return, signal accuracy or predictive edge has been established. The chart below is synthetic/hypothetical, not an observed strategy result.

> **Hypothetical performance.** Simulated results do not reflect actual trading, carry no guarantee, and are not indicative of future returns. Hypothetical results benefit from hindsight and may not account for all execution costs, slippage, liquidity constraints or the discipline required to follow a system through drawdown.

## Signals only

This model produces research signals for the subscriber's own execution. GeFi does not place orders, route orders, hold client assets or exercise discretion over any account. Any action taken in response to a signal is the subscriber's responsibility.

## What it does

GF-M51 evaluates three directional rule families on completed price bars: moving-average crossover, time-series momentum and prior-channel breakout. It calculates signals using information available through the closed bar, then applies a declared execution lag before accounting for next-interval exposure. The numerical engine supports unit long/short or long-only exposure, a declared linear turnover-cost assumption, a same-cost buy-and-hold baseline, descriptive parameter sensitivity and optional walk-forward folds.

The current implementation is deterministic research code, not a trained AI/ML forecasting model. It does not connect to a live market feed, produce a calibrated probability, size positions to a volatility target or execute trades.

## Why it works — and when it does not

Trend-following research studies report time-series momentum across historical futures and forward markets. Moskowitz, Ooi and Pedersen (2012) document persistence in returns over approximately one to twelve months in their sample, with partial reversal at longer horizons. Hurst, Ooi and Pedersen (2017) extend a reconstructed trend study to 1880 and report positive average returns by decade in their constructed historical sample. These results motivate research; they do not validate GeFi's implementation, current markets or future returns.

Trend systems can suffer repeated whipsaws in range-bound markets, react slowly to turning points, and endure long periods of relative underperformance. Futures rolls, spreads, market impact, financing, borrow and capacity can materially change net outcomes. Historical crisis-period diversification is conditional, not guaranteed crash protection.

## Parameter sensitivity is a warning, not an optimisation promise

There is no universally correct lookback. Moving the lookback changes the signal and the synthetic curve. Selecting the window that looks best on the same history is a standard route to backtest overfitting. Use sensitivity to inspect behaviour across a range, not to cherry-pick an attractive result. The numerical engine labels in-sample sensitivity as descriptive and retains losing walk-forward folds.

## Research and methods

The [GF-M51 research dossier](../platform/docs/financial/trend-following-engine-research.md) reviews the academic evidence, rule definitions, mathematics, timing, implementation contract, roll handling, costs, risks, data requirements, validation design and acceptance gates. The [numerical handoff](../platform/services/quant-engine/TREND-FOLLOWING-HANDOFF.md) documents the tested reference implementation and explicitly records that the market-data experiment has not run.

### Data and statistical status

No connected authorized market dataset is available for GF-M51. There is therefore no defensible GeFi performance estimate, regime result, selected parameter, market Sharpe, signal decay statistic or crowding measurement. The numerical tests establish mechanical properties only. A future study must use point-in-time universe membership, licensed data, explicit futures roll treatment, chronological train/validation/test splits, realistic execution costs, all-trial logging and a preregistered baseline. An untouched final test and the repository's research-admission process are required before empirical acceptance.

## Pricing and availability

The catalogue lists this model at $199/month. That catalogue price is not a statement that a validated live market-data signal service is available. GF-M51 remains a research implementation with its experiment status set to `not_run`.

---

*Research documentation only. Not investment advice, an offer, a performance advertisement or a recommendation to buy or sell any financial instrument. Past performance does not guarantee future results.*