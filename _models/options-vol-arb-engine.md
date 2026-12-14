---
title: Options Volatility Arbitrage Engine
slug: options-vol-arb-engine
category: Trading / Arbitrage
featured: false
risk: high
maturity: Research
federated: false
jurisdictions: [US]
lead: A research and relative-value engine for comparing market-implied option prices with calibrated volatility surfaces and conditional volatility forecasts, while making execution costs and nonlinear Greeks explicit.
---

## Overview

The Options Volatility Arbitrage Engine is designed to identify and analyse relative-value opportunities in listed options. It compares observed option quotes with prices implied by calibrated volatility models and independent forecasts of future realised volatility. It translates candidate discrepancies into trade candidates with explicit estimates for Greeks, transaction costs, hedge requirements and downside scenarios.

This is a **high-risk decision-support and research system**, not a risk-free arbitrage or guaranteed-return strategy. A model-price residual is not, by itself, a tradable edge: it may reflect stale quotes, bid–ask spreads, discrete hedging, jumps, borrow constraints, dividends, early exercise, model misspecification or compensation for bearing volatility and tail risk.

## What it does

1. **Normalises option data:** validates contract identifiers, timestamps, bid/ask quotes, sizes, exercise style, settlement, corporate actions, rates, dividends and underlying prices.
2. **Builds the implied-volatility surface:** converts reliable quotes to implied volatility and fits a surface across log-forward moneyness and expiry.
3. **Fits and compares pricing models:** uses Black–Scholes–Merton as a benchmark, SVI/SSVI for surface representation, SABR for smile dynamics, and Heston or local-volatility models where assumptions and calibration stability are appropriate.
4. **Detects relative-value candidates:** flags cross-strike, calendar, skew, term-structure and model-relative residuals after quote-quality and no-arbitrage checks.
5. **Estimates hedge and carry:** reports delta, gamma, vega, theta and, where available, vanna, volga/vomma and charm, with discrete hedge and financing assumptions.
6. **Applies execution and risk filters:** estimates spread, fees, slippage, market impact, liquidity, concentration and stress loss before ranking a candidate.
7. **Produces an auditable result:** records input snapshots, model versions, calibration diagnostics, assumptions, rejected observations and scenario outputs.

## Strategy families

### Implied versus forecast volatility

Compare option-implied volatility with a physical-measure forecast of future realised volatility. A simplified screening statistic is forecast realised volatility minus implied volatility. This is not expected P&L. A production signal must be contract-specific and account for gamma-weighted path exposure, volatility risk premium, skew, jumps, financing and hedge costs. The sign of the gap alone must never trigger a trade.

### Surface relative value

Compare observed quotes with a smooth, arbitrage-controlled surface. Candidate structures include verticals, calendars, diagonals, butterflies and risk-defined multi-leg packages. Retain a candidate only if the residual survives quote-quality checks, model uncertainty bands and executable bid/ask pricing.

### Skew and term-structure relative value

Measure differences in implied volatility across delta buckets and maturities. Separate changes in level, slope, curvature and term structure. Do not interpret a raw put-call volatility difference as a directional signal without controlling for forwards, dividends, rates, borrow and contract conventions.

### Cross-underlying relative value

Compare related underlyings or index/constituent volatility only when hedge relationships, correlation risk, trading hours, settlement and basis risk are modelled. Correlation breakdown and constituent event risk can dominate an apparently attractive spread.

## Volatility surface and model governance

Use forward log-moneyness k = ln(K/F) and total implied variance w(k,T) = sigma_impl(k,T)^2 × T. Use forwards consistent with option expiry and market conventions.

- **SVI / SSVI:** compact, interpretable smile representation. Enforce calendar monotonicity and butterfly-arbitrage constraints; monitor wing extrapolation.
- **SABR:** useful for smile dynamics, but calibration can be unstable when quotes are sparse or parameters weakly identified.
- **Heston:** stochastic-volatility benchmark with interpretable variance dynamics; assess calibration residuals and parameter stability.
- **Local volatility:** useful for fitting a sufficiently reliable surface, but sensitive to surface noise and derivatives.
- **Black–Scholes–Merton:** benchmark and common quoting convention, not a claim that constant volatility describes observed markets.

Model selection should use out-of-sample pricing and hedge diagnostics, not just in-sample RMSE. Report quote-weighted and unweighted residuals, parameter stability, surface smoothness, static-arbitrage violations, wing extrapolation sensitivity and Greek stability. Never silently smooth away a market quote or a no-arbitrage violation.

## Candidate ranking and execution

For each proposed package, estimate:

- Mid-price theoretical residual and executable edge using bid/ask sides for every leg.
- Expected commissions, exchange fees, spread crossing, slippage and market impact.
- Net vega, gamma, delta, theta, skew/term exposures and scenario P&L.
- Open interest, displayed size, recent volume, quote age and participation limits.
- Hedge instrument availability, borrow/financing cost, dividends and early-exercise risk.
- Capital/margin usage, concentration, liquidity under stress and gap risk.

Reject candidates when quotes are stale or crossed, legs cannot be synchronised, displayed liquidity is inadequate, executable edge is not positive after conservative costs, or model uncertainty exceeds the apparent mispricing. Use limit-order and staged execution assumptions in simulation; do not assume midpoint fills.

## Risk controls

- Hard limits by underlying, expiry, strike, strategy, issuer/sector and portfolio.
- Delta and vega bands with gamma, vanna and volga stress limits.
- Joint scenario shocks to spot, parallel volatility, skew, term structure, rates, dividends and correlation.
- Gap/jump and overnight/event scenarios; earnings and macro-event calendars.
- Liquidity haircuts, close-out horizons, margin add-ons and forced-liquidation simulations.
- Kill switches for stale feeds, calibration failure, quote anomalies, Greek discontinuities and breached exposure limits.
- Independent pre-trade and post-trade checks; model-version pinning and immutable audit records.

Short-volatility positions can have convex, discontinuous losses. A high backtest Sharpe or low historical drawdown does not establish that a short-option strategy is safe.

## Inputs and outputs

**Required inputs:** timestamped option NBBO or trades, contract reference data, underlying spot/forward, rates, dividends/carry, trading calendar, corporate actions and historical underlying returns. Intraday research additionally requires synchronised quote/trade data and a documented clock/latency policy.

**Primary outputs:** fitted volatility surface and quality diagnostics; per-contract model prices and residuals; candidate packages; full Greeks; executable-edge estimate; hedge plan; stress/scenario P&L; liquidity and capital metrics; and an audit-ready explanation of accepted and rejected signals.

## Evaluation methodology

Backtests must use point-in-time data and preserve information actually available at each decision time. Avoid look-ahead from revised surfaces, end-of-day data, future corporate-action adjustments or survivorship-biased universes. Use chronological train/validation/test splits, walk-forward recalibration and regime-separated evaluation.

Report gross and net P&L, turnover, capacity, tail loss, expected shortfall, maximum drawdown, margin utilisation, hedge turnover, fill assumptions, spread/fee/slippage decomposition and performance by underlying, tenor, moneyness and volatility regime. Include uncertainty estimates and compare against simple baselines. Paper trading and shadow execution should precede any capital deployment.

**No performance claims are made on this page.** Any future simulated or backtested result must identify the sample period, universe, data vendor, costs, fill model, benchmark, methodology and limitations, and carry a prominent statement that hypothetical results are not indicative of future results.

## Proposed demonstration

A future interactive demonstration would accept a user-supplied option-chain snapshot and surface configuration, then illustrate a fitted curve and candidate diagnostics using clearly labelled sample or supplied data. The proposed demonstration is limited to paper diagnostics with no broker connectivity or order routing. Missing or invalid market inputs should produce a visible validation state rather than fabricated prices.

## Limitations

Options markets are not frictionless or continuously hedgeable. Discrete hedging, jumps, volatility-of-volatility, skew dynamics, liquidity gaps, exercise/assignment, dividends, borrow, funding and market impact create risks that a static model-price comparison cannot eliminate. Results depend on data entitlements and venue-specific contract conventions. Model outputs are not investment, legal, tax or regulatory advice.

See the accompanying [research foundations](/research/options-volatility-arbitrage/) note for academic evidence, modelling choices, implementation checklist and bibliography.


The [quantitative specification](/research/options-volatility-arbitrage-engine-specification/) details the signal design, data contracts, and release gates.
