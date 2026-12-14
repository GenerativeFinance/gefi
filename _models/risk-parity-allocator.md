---
title: Risk Parity Allocator
slug: risk-parity-allocator
category: Trading / Factor
featured: false
risk: medium
maturity: Research specification
federated: false
price: 199
jurisdictions: [US, UK, EU]
lead: Asset-class-level allocation where each class contributes equal risk, not equal dollar weight — with any financing and gross exposure disclosed separately.
metrics:
  - { label: "Level",           value: "Asset class, not security" }
  - { label: "Allocation basis", value: "Equal risk contribution" }
  - { label: "Leverage",        value: "Reported separately" }
  - { label: "Benchmark",       value: "Research comparators" }
---

> **Research specification — not runnable or evaluated.** No sample result,
> backtest, Sharpe ratio, return figure, or accuracy claim is presented on this
> page. The linked research note defines the methodology and evidence required
> before a working model can be released.

## Signals only

The intended product output is an allocation signal for the subscriber's own
execution. This specification does not implement order placement, order
routing, or custody.

## Asset classes, not securities — a different problem from Portfolio Optimiser

The intended scope is allocation across **equities, bonds, commodities, and
currencies** as asset-class sleeves, rather than optimisation across a universe
of individual securities. Each sleeve receives a risk budget; equal risk
contribution (ERC) is the special case in which those budgets are equal.

## Equal risk, not equal dollars

A traditional 60/40 portfolio is not risk-balanced by construction. The actual
risk contribution of equities and bonds depends on their realised volatilities
and covariance, as well as the measurement period and instrument proxies.
Risk parity sizes each sleeve using both its own volatility and its relationship
with every other sleeve; it is not simply equal weighting or inverse-volatility
weighting when assets are correlated.

## Leverage and exposure, disclosed separately

Leverage is **not inherent to the equal-risk-contribution equation**. A fully
invested long-only ERC portfolio can be constructed without borrowing. A
manager may add a separate volatility-targeting or financing overlay to
increase exposure, or use derivatives to alter risk. In that case the model
must report capital weights, gross and net exposure, the leverage factor,
financing assumptions, margin and collateral requirements separately from the
underlying risk-budget allocation.

Risk parity does not eliminate losses when correlations rise, volatility
jumps, liquidity disappears, or financing becomes expensive. Equal ex-ante
risk contributions are not a guarantee of diversification in stressed markets.

## Research basis and current status

The mathematical foundations, covariance-estimation choices, constraint
handling, transaction-cost treatment, leverage policy, backtesting protocol,
and readiness gates are documented in the [Risk Parity Allocator research
specification](/research/risk-parity-allocator/).

This page describes intended behaviour, not a working investment model. No
sample result or accuracy figure is claimed.

## Federated information

Federated peer allocations are not required by risk-parity mathematics and are
not currently represented as an active model input or validated signal. Any
future peer benchmark must disclose participant coverage, observation dates,
aggregation, privacy controls, and comparability limitations, and must be
validated out of sample before being used to support an investment claim.

## Pricing

**Pro** plan and above, at $199/month, subject to model availability.
