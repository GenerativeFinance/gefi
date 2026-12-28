---
title: Breakout Signal Engine
slug: breakout-signal-engine
category: Trading / Directional
featured: false
risk: medium
maturity: Research
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Proposed prior-only breakout events with volume and delayed structural confirmation. False-breakout rates need instrument-level evaluation; no probability score or live signal is available. Signals only.
metrics:
  - { label: "False-breakout rate", value: "Not evaluated" }
  - { label: "Confirmation",        value: "Rule only; not calibrated" }
  - { label: "Monitored by",        value: "Study proposed" }
  - { label: "Execution",           value: "Yours, not ours" }
analytics: true
demo:
  output: score
  cta: Preview a hypothetical breakout
  lead: Design-only illustration, not a measured result. There is no trained confirmation score or market-data evaluation.
  score_label: Hypothetical illustration
  drivers: [Volume expansion, Follow-through, Level significance, Volatility regime]
  fields:
    - name: instrument
      type: text
      label: Instrument
      value: ES
      placeholder: Ticker or contract
    - name: lookback
      type: number
      label: Level lookback
      value: 60
      min: 5
      max: 400
      unit: days
    - name: vol_mult
      type: number
      label: Volume threshold
      value: 1.8
      min: 1
      max: 10
      step: 0.1
      unit: x average
    - name: regime
      type: select
      label: Volatility regime
      options: [Low, Normal, Elevated]
      value: Normal
---

> **Research specification — not runnable or evaluated.** The current website has
> no connected GF-M53 market dataset, verified hit rate, false-breakout percentage,
> live signal, or calibrated confirmation score. Any legacy demonstration is a
> design illustration, not an estimate of market performance, trading P&L or
> investor accuracy. GeFi does not place or route trades.

## Research and methods

The [GF-M53 research dossier](../platform/docs/financial/breakout-signal-engine-research.md)
documents the literature, formulas, assumptions, hypotheses, point-in-time
dataset contract, walk-forward validation design, after-cost benchmarks,
sensitivity grid, calibration criteria, limitations and implementation plan.
The [numerical handoff](../platform/services/quant-engine/BREAKOUT-HANDOFF.md)
describes a deterministic, tested **reference event replay** but explicitly
records that its market-data experiment has **not** run.

### What a breakout means

For each completed bar t and lookback N, the proposed upper resistance is the
maximum *prior* high and support is the minimum *prior* low. A close beyond one
of those levels triggers a directional event. Levels are frozen when the event
is observed; the trigger bar is excluded from its own lookback. A subsequent
K-close hold test can be **confirmed**, **failed**, or **pending** if the stream
has not advanced enough. Outcome over a later H-bar horizon is separately
observed when that horizon elapses.

Relative volume compares the event's volume to historical **prior-bar** volume,
not to itself. Zero/missing historical volume is marked unavailable. Volatility
regimes require an explicitly selected estimator, historical cutoff and
instrument/timeframe. Their relationship to outcomes is a **hypothesis to test**.

### Do not confuse these three numbers

- **Structural confirmation rate:** confirmed / (confirmed + failed) among
  *resolved* events only, for the declared K-close hold rule.
- **Structural false-breakout rate:** failed / (confirmed + failed) among the
  same resolved events. Publish pending counts, definition, sample, regime and
  uncertainty intervals; do not show a measured rate until market data is studied.
- **Trade hit rate / expected net return:** only definable after a specified
  executable entry **after** the decision, exit policy, spreads, costs and
  fill model. The existing engine's event-close H-bar descriptive return is
  not a tradable backtest or a prediction of future profit.

A high volume ratio is a *feature*, not a calibrated probability. A
positive H-bar outcome can even follow a failed hold test; likewise a confirmed
event can lose money after costs. The engine currently returns
**confirmationScore: unavailable**, appropriately.

### What the research suggests, and does not prove

Historical trading-range studies motivate explicit, reproducible tests
([Brock et al., 1992](https://doi.org/10.1111/j.1540-6261.1992.tb04681.x)).
Volume can contain information about equity momentum at some horizons
([Lee & Swaminathan, 2000](https://doi.org/10.1111/0022-1082.00280)),
but this is not evidence that it improves GF-M53 on any chosen asset.
A 2026 equity breakout study reports market-state-dependent results while its
factor-adjusted mean alpha is statistically indistinguishable from zero
([Magner et al., 2026](https://doi.org/10.1016/j.frl.2026.110774)).
Research on technical-rule performance warns about multiple testing, costs and
survivorship ([Park & Irwin, 2007](https://doi.org/10.1111/j.1467-6419.2007.00519.x)).
None of these sources supplies a GeFi backtest result.

## Evaluation required before a real score

1. Admit licensed, point-in-time OHLCV data with market/session timestamps,
   adjustment/roll rules, volume units and instrument eligibility.
2. Reproduce the strictly prior-only event replay, observe K-close states only
   at their resolution times, and withhold H-bar outcomes until observable.
3. Use pre-registered chronological development and **untouched** final testing.
   Compare no signal, price-only breakout, volume filters and regime variants;
   retain all sensitivity cells and count all trials.
4. Separate predictive calibration (Brier/log loss, reliability, coverage) from
   market evidence (matched, factor-adjusted and cost-sensitive net outcomes);
   report uncertainty and held-out denominators.
5. Show *not evaluated* until a versioned experiment, realistic fill accounting,
   provenance and operational product admission are complete. Live execution
   remains with the subscriber, not GeFi.

## Pricing and status

The legacy catalogue lists a proposed Pro plan at **$199/month**, but GF-M53
is a research specification and **is not presently a purchasable, runnable
signal service**. The web catalogue's *Research specification · Not runnable ·
Not evaluated* status takes precedence over legacy marketing metadata.
