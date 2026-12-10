---
title: "Options Volatility Arbitrage Engine: quantitative specification"
type: Methodology
topic: Derivatives / Volatility arbitrage
date: 2026-12-07
slug: options-volatility-arbitrage-engine-specification
lead: A paper-signal design covering market data, surface fitting, variance forecasts, portfolio controls and executable-side backtesting.
---

## Executive summary

The Options Volatility Arbitrage Engine (OVAE) is a proposed research and decision-support system for identifying **relative-value dislocations in listed options**. It compares observed option prices and implied volatility (IV) with an internally consistent volatility surface and a forecast distribution for future realized variance. It then evaluates whether any apparent edge survives executable bid/ask prices, fees, hedging costs, model uncertainty, and portfolio constraints.

The term *arbitrage* is used in the market-practitioner sense of relative-value trading. A statistical discrepancy between a fitted surface and a quoted option is not a risk-free profit. It can reflect stale quotes, discrete hedging, jumps, supply/demand, volatility risk premia, funding, borrow, early exercise, or model misspecification. The engine must label these sources of risk rather than presenting every residual as mispricing.

**Current status:** research specification only. There is no production model, live data connection, validated backtest, independently reviewed track record, or demonstrated accuracy. All signals described below are intended for research and paper trading until the validation gates in this document are met.

## 1. Research thesis and strategy families

Options encode several dimensions of risk simultaneously: direction (delta), convexity (gamma), volatility level (vega), skew exposure (vanna / skew), curvature (volga), time decay (theta), and rates / carry (rho). A robust system must separate these exposures before deciding that a quote is cheap or rich.

The initial scope should focus on liquid US-listed equity and ETF options, with SPY and other highly liquid underlyings as a controlled pilot universe. Index options such as SPX should be treated as a separate contract family because exercise style, settlement, tax treatment, trading hours, and multiplier differ. Individual equity options require explicit dividend, borrow, corporate-action, and early-assignment handling.

### Strategy family A — Surface-relative value

Fit a smooth, arbitrage-screened implied-volatility surface by underlying and timestamp. Compare each eligible market quote with the fitted surface at the same forward moneyness and maturity. A residual is a candidate signal only if it is larger than the combined quote, calibration, and model uncertainty and is still attractive at executable prices.

Potential expressions include:
- Long options at locally cheap surface points and short options at rich points, with matched or controlled delta and vega.
- Relative-value trades between nearby strikes or expiries when the fitted surface implies a stable relationship.
- Skew / smile dislocations, assessed by delta buckets rather than raw strike distance.

### Strategy family B — Implied versus forecast realized variance

Compare option-implied variance with a forecast of realized variance over the matching horizon. The comparison must be contract- and payoff-aware: a single ATM IV number is not a sufficient estimate of the expected P&L of a delta-hedged option.

Use a transparent HAR-RV baseline (daily, weekly, monthly realized variance components), supplemented by robust realized-volatility estimators and event-conditioned features. Evaluate forecast distributions, not just point forecasts. The variance risk premium is compensation for bearing volatility and crash risk, not automatically an exploitable forecasting error.

### Strategy family C — Term-structure relative value

Measure calendar relationships using total implied variance, not raw annualized IV alone. Identify unusually steep or inverted term structures after accounting for known events (earnings, dividends, macro releases), term-specific liquidity, and the expected variance contribution of scheduled events. Calendar spreads carry term-structure, gamma, vega, and jump risk; they are not riskless convergence trades.

### Strategy family D — Skew and tail-risk relative value

Track put-call skew, risk reversals, butterflies, and downside-tail pricing using consistent forward-delta conventions. Separate the mechanical leverage effect / spot-volatility correlation from compensation for bearing downside and intermediary risk. Avoid interpreting expensive downside puts as simple overpricing.

### Out of initial scope

- Automated live order routing or execution.
- Market making, latency arbitrage, or guaranteed arbitrage claims.
- Unhedged short-volatility strategies.
- Dispersion trading as a first-release strategy; it requires constituent/index covariance, correlation-surface, basket rebalancing, and substantially broader data.
- Illiquid single-name options, 0DTE strategies, OTC options, and non-US markets until their data and contract conventions are separately validated.

## 2. Core quantitative framework

### 2.1 Market data normalization

Every observation must be point-in-time and carry a source timestamp, receive timestamp, exchange / OPRA sequence where available, contract identifier, and data-quality flags. Required fields include:

- Option NBBO bid/ask prices and sizes, quote condition, trade prints and volume, open interest, multiplier, strike, expiry, put/call, exercise style, settlement type, and deliverable.
- Underlying bid/ask, trades, corporate actions, dividend schedule, borrow / hard-to-borrow inputs where relevant, and trading calendar.
- Risk-free discount curve and dividend / forward assumptions with source and as-of timestamp.
- Contract reference data and historical symbol / deliverable changes.

Reject crossed markets, negative prices, impossible strikes, stale or locked quotes where the feed convention makes them unusable, invalid underlying marks, and quotes that violate basic no-arbitrage bounds beyond configured tolerances. Do not silently repair data: retain raw observations, transformed values, rejection reason, and a reproducible quality report.

A midpoint is an analytical mark, not an executable fill. The signal layer must retain bid and ask separately and estimate fills using the relevant side, displayed size, trade-through rules, and a conservative slippage model.

### 2.2 Forward price, discounting, and implied volatility

Use forward moneyness consistently:
- Forward price: derive from spot, discount factors, discrete dividends / carry, and borrow assumptions appropriate to the instrument.
- Log-forward moneyness: \(k = \ln(K/F_T)\).
- Total implied variance: \(w(k,T)=\sigma_{imp}(k,T)^2 T\).

Use Black–Scholes–Merton as a common quoting and diagnostic framework for European-style contracts, not as a universal valuation truth. For American-style single-stock options, account for early exercise and discrete dividends with an appropriate numerical tree / finite-difference or validated approximation. Validate model prices against put-call parity and contract-specific bounds.

Invert prices to IV only when the price is within valid bounds and the inversion is numerically stable. Store the original price, IV, solver status, iteration count, and residual. Avoid reporting IV for zero-bid or otherwise unreliable quotes without a separate flag.

### 2.3 Surface construction and static-arbitrage controls

The primary surface representation should be **SVI / SSVI** (raw SVI per expiry as an initial research baseline, with a surface-level parameterization where appropriate). Fit in total variance against log-forward-moneyness, with liquidity-aware weights and robust loss. Compare against simpler spline / local-polynomial baselines and a parametric stochastic-volatility benchmark.

The calibration pipeline should:
1. Build expiry slices from synchronized, quality-screened quotes.
2. Use vega / quote-quality weights with caps so a few deep ITM or high-vega contracts do not dominate.
3. Fit parameters with bounded, multi-start optimization and explicit convergence diagnostics.
4. Enforce or test calendar-spread and butterfly-arbitrage conditions.
5. Validate price-space residuals as well as IV-space residuals.
6. Quantify parameter and prediction uncertainty, using bootstrap / perturbation or an equivalent documented method.
7. Record fit coverage, residual distribution, outliers, rejected points, and parameter stability.

Do not extrapolate beyond supported strikes / expiries and then present the extrapolation as observed market information. Mark extrapolated regions and suppress trading signals there. A fitted surface can be smooth and still be economically wrong; static-arbitrage checks are necessary but not sufficient.

### 2.4 Volatility forecasting and risk premia

The initial forecast stack should be deliberately interpretable:
- HAR-RV baseline using daily, weekly, and monthly realized variance.
- EWMA / GARCH-family benchmark.
- Implied-variance and term-structure features.
- Event flags and scheduled-event variance estimates.
- Optional jump / downside semivariance features after sufficient data coverage.

Evaluate forecasts using out-of-sample QLIKE and variance forecast errors, calibration of predictive intervals, and performance by volatility regime. Forecasts must be aligned to the option's exact holding horizon and trading calendar.

Estimate the variance risk premium as a clearly defined difference between a risk-neutral implied-variance measure and a physical-measure expected-variance forecast. Specify the measure, horizon, discretization, and treatment of jumps. Do not conflate the model's surface residual with the variance risk premium: they are different objects.

### 2.5 Pricing benchmark and model ensemble

Use a hierarchy rather than one model:
- BSM / Black as the transparent baseline and IV quoting convention.
- SVI / SSVI for surface interpolation and static-arbitrage diagnostics.
- Heston for stochastic-volatility calibration and risk scenario comparison.
- SABR where it is suitable for the relevant asset class and quoting convention.
- American-option numerical pricing for early-exercise-sensitive equity contracts.

Model disagreement is a risk signal. Record calibration errors, parameter stability, and scenario sensitivity. A complex model should not override a simpler model unless it demonstrates stable out-of-sample improvement after costs.

### 2.6 Candidate mispricing and signal score

For each option, calculate:
- Observed market price and bid / ask.
- Surface-implied theoretical price and IV residual.
- Residual normalized by quote spread, fitted-surface uncertainty, and historical residual dispersion.
- Greeks: delta, gamma, vega, theta, rho; where available, vanna, volga, and higher-order risk.
- Liquidity, capacity, event, and model-confidence flags.

A candidate signal must pass all of these gates:
1. Quote and underlying are synchronized and pass quality controls.
2. Contract is in the approved universe and inside supported surface coverage.
3. Residual exceeds a pre-registered threshold after uncertainty adjustment.
4. Expected edge is positive after conservative entry / exit spreads, commissions, exchange fees, hedge costs, borrow / funding, and estimated market impact.
5. Proposed structure meets delta, gamma, vega, skew, concentration, and stress-loss limits.
6. Signal is not blocked by an event, corporate action, stale data, or model-health alarm.

A useful research score is an uncertainty-adjusted net edge, not an opaque probability:
\[
\text{NetEdge} = \text{ExpectedGrossP\&L}
- \text{EntryCost} - \text{ExitCost} - \text{HedgeCost}
- \text{Fees} - \text{Funding} - \text{UncertaintyBuffer}.
\]
Signals should include the dominant reason, supporting observations, counterfactuals, expected holding horizon, invalidation condition, and a human-readable explanation.

## 3. Portfolio construction and hedging

The portfolio layer should optimize structures, not isolated contracts. Candidate legs should be evaluated jointly with realistic multi-leg execution assumptions.

Core controls:
- Delta limits by underlying and in aggregate; define whether delta is hedged immediately or managed within a band.
- Vega limits by expiry bucket and tenor; avoid treating total vega as a sufficient risk summary.
- Gamma and theta limits, including intraday and overnight profiles.
- Skew / smile exposure, vanna, volga, and cross-expiry concentration.
- Underlying, sector, issuer, event, and correlation concentration.
- Gross / net notional, liquidity capacity, margin, financing, and stressed liquidation cost.
- Limits for short gamma, short convexity, jump exposure, and gap risk.

Hedges should be explicit: underlying delta hedge, option overlay, or paired options. Define hedge frequency, thresholds, permitted instruments, execution assumptions, and residual exposure. Report hedge turnover and slippage. Discrete hedging leaves gap and realized-path risk; a delta-neutral position is not risk-neutral.

For American-style equity options, model early assignment and dividend-related exercise risk. At expiry, account for exercise-by-exception procedures, broker cutoffs, pin risk, and after-hours underlying moves. Index and ETF contracts must not share exercise assumptions by default.

## 4. Data, infrastructure, and observability

### Minimum viable data set

A credible pilot requires historical option NBBO snapshots (preferably intraday), underlying quotes / trades, contract reference data, corporate actions, dividends, rates, and exchange calendars. End-of-day-only data can support exploratory research but cannot substantiate intraday execution claims or precise fill assumptions.

Cboe Option Quote Intervals provide 1-minute or custom-interval NBBO summaries and can include IV and Greeks; Cboe EOD products provide NBBO snapshots, volume, VWAP, and open interest. OPRA-derived options data is a relevant market-data foundation. Vendor licensing, redistribution, derived-data, and retention rights must be reviewed before production use.

### Proposed service boundaries

- **Market-data adapter:** vendor-specific ingestion, canonical contract schema, timestamp normalization, provenance, and entitlement checks.
- **Quality & reference service:** quote validation, corporate actions, dividends, forward inputs, and contract lifecycle.
- **Surface service:** IV inversion, SVI / SSVI calibration, static-arbitrage checks, uncertainty, and versioned surface snapshots.
- **Forecast service:** realized-volatility features, HAR-RV baselines, event conditioning, and forecast evaluation.
- **Signal service:** residual calculation, net-edge gates, explainability, and suppression rules.
- **Portfolio-risk service:** Greek aggregation, stress testing, liquidity / capacity, margin, and risk limits.
- **Research & audit layer:** immutable input snapshot IDs, model version, parameter set, feature lineage, signal rationale, and reproducible evaluation outputs.

For GeFi, this model should consume the platform's canonical market-data and volatility-surface primitives where available; it should not duplicate vendor adapters or create a parallel source of truth. The model page is a research definition, not evidence that those services are deployed or connected.

### Observability

Track data freshness, quote rejection rates, surface coverage, calibration convergence, arbitrage violations, parameter jumps, forecast drift, signal count, turnover, expected versus realized costs, hedge slippage, limit utilization, and suppressed-signal reasons. A model-health failure should fail closed: no new signal when inputs are stale, calibration fails, or risk calculations are incomplete.

## 5. Backtesting and validation protocol

The backtest must be point-in-time, walk-forward, and reproducible. Use chronological train / validation / test windows and purge overlapping labels / holding periods where needed. Keep model selection and threshold tuning strictly inside training / validation data. Preserve historical contract definitions, delisted underlyings, corporate actions, and point-in-time universe membership.

### Execution realism

- Enter longs at ask and shorts at bid as a conservative baseline; model price improvement only when supported by empirical fills.
- Use quote size and multi-leg execution assumptions; do not assume every leg fills at mid.
- Include commissions, exchange / clearing fees, regulatory fees, borrow, funding, hedge turnover, and slippage.
- Model partial fills, missed trades, stale quotes, market halts, and no-trade conditions.
- Simulate early exercise, assignment, dividends, expiry settlement, and pin risk.
- Do not use closing prices or future quote updates unavailable at the decision timestamp.

### Required benchmark comparisons

1. No-trade / cash benchmark.
2. Simple IV-versus-HAR-RV baseline.
3. Surface-residual strategy without ML.
4. Surface-residual strategy with uncertainty / liquidity filters.
5. Naive midpoint execution versus conservative executable-side execution.
6. Delta-hedged versus unhedged variants, with all hedge costs included.
7. Matched risk / matched exposure benchmarks where applicable.

### Evaluation metrics

Report net P&L and return on capital; annualized return and volatility; Sharpe and Sortino; maximum drawdown and recovery time; tail loss / expected shortfall; hit rate and payoff ratio; turnover and capacity; transaction costs as a share of gross edge; Greeks and stress exposures; performance by underlying, tenor, moneyness, volatility regime, and event window. Include confidence intervals and sensitivity to thresholds, slippage, quote age, and data quality.

Do not publish a single accuracy figure for a trading strategy. Forecast accuracy, calibration quality, signal precision, and net trading performance are distinct measurements and must be reported separately.

### Validation gates before any production claim

- Independent reproduction of the dataset and results from immutable source snapshots.
- No look-ahead, survivorship, stale-quote, or corporate-action leakage identified by review.
- Static-arbitrage tests and calibration diagnostics pass documented tolerances.
- Net performance remains positive under conservative execution and materially worse cost assumptions.
- Stability across walk-forward periods, market regimes, underlyings, and parameter perturbations.
- Risk limits, kill switches, and stress scenarios are tested.
- Independent quantitative review and model-risk approval are recorded.
- Paper trading demonstrates operational stability before any limited live pilot is considered.

No performance target or historical return is asserted here; thresholds must be set before the final test and disclosed with the test design.

## 6. Principal risks and failure modes

| Risk | Why it matters | Required control |
|---|---|---|
| Model risk | Surface residuals may be calibration error, not mispricing | Ensemble diagnostics, uncertainty buffers, independent benchmarks |
| Volatility risk premium | Selling rich IV can earn carry while bearing crash / jump risk | Tail scenarios, expected-shortfall limits, regime-aware sizing |
| Liquidity / execution | Quoted spreads and fills vary sharply by strike and expiry | Executable-side backtest, size-aware slippage, capacity limits |
| Discrete hedging | Delta neutrality does not eliminate path, gap, or jump risk | Hedge simulation, gamma / jump stress, turnover accounting |
| Early exercise / assignment | American options can be assigned before expiry, especially around dividends | Contract-specific exercise model and operational calendar |
| Data quality | Stale or crossed quotes can create false residuals | Timestamp synchronization, rejection logs, fail-closed rules |
| Overfitting | Large option universes create many noisy candidate signals | Pre-registration, walk-forward testing, multiple-testing controls |
| Regime change | Volatility dynamics and liquidity change in crises | Drift monitoring, conservative exposure reductions, kill switch |
| Operational / model governance | Unreviewed changes can alter signals silently | Versioned models, audit trail, approval and rollback |

## 7. Suggested implementation roadmap

**Phase 0 — Research contract and data audit**
- Fix pilot universe, contract types, trading hours, holding horizons, and intended signal families.
- Verify data licensing, historical depth, quote frequency, and corporate-action coverage.
- Define canonical schemas and data-quality policy.

**Phase 1 — Surface and analytics baseline**
- Implement price / IV normalization and forward construction.
- Fit SVI / SSVI surfaces with static-arbitrage diagnostics.
- Publish surface quality, uncertainty, Greeks, and coverage visualizations.
- No trading signals until surface validation passes.

**Phase 2 — Forecast and signal research**
- Implement HAR-RV and benchmark forecasts.
- Add uncertainty-adjusted surface residuals and term / skew candidates.
- Calculate expected net edge and explain every suppressed or emitted signal.

**Phase 3 — Portfolio risk and historical simulation**
- Add structure-level Greek aggregation, stress tests, hedge simulation, and capacity constraints.
- Run point-in-time walk-forward backtests with conservative fills and full costs.
- Publish reproducible experiment manifests and independent review.

**Phase 4 — Paper trading**
- Shadow live quotes and record timestamped recommendations without routing orders.
- Compare theoretical fills with observable subsequent market outcomes.
- Monitor model health, slippage, drift, and limit breaches.

**Phase 5 — Controlled deployment review**
- Consider live execution only after legal, data, model-risk, operational, and compliance approvals.
- Keep human approval, hard risk limits, kill switches, and full audit records.

## 8. Initial acceptance criteria

The first research release is complete only when it can:
- Reconstruct a timestamped surface for the approved universe and show data coverage.
- Explain and quantify calibration residuals and static-arbitrage checks.
- Produce IV, price, and Greek estimates with explicit model and quality flags.
- Generate an aligned realized-variance forecast with out-of-sample diagnostics.
- Calculate uncertainty-adjusted net edge using executable-side cost assumptions.
- Suppress signals when data, calibration, liquidity, or risk gates fail.
- Export reproducible research snapshots and a complete audit record.

These are functional acceptance criteria, not performance claims.

## 9. Research references and source notes

1. **Gatheral, J. & Jacquier, A. (2014), “Arbitrage-free SVI volatility surfaces,” Quantitative Finance 14(1), 59–71.** Core reference for SVI calibration and static-arbitrage-free surface construction. [arXiv](https://arxiv.org/abs/1204.0646) · [SSRN](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2033323).
2. **Corsi, F. (2009), “A Simple Approximate Long-Memory Model of Realized Volatility,” Journal of Financial Econometrics 7(2), 174–196.** HAR-RV benchmark and multi-horizon realized-volatility components. [Oxford Academic](https://doi.org/10.1093/jjfinec/nbp001).
3. **Carr, P. & Wu, L. (2016), “Analyzing volatility risk and risk premium in option contracts: A new theory,” Journal of Financial Economics 120(1), 1–20.** Contract-specific volatility and volatility-risk-premium framework. [ScienceDirect](https://doi.org/10.1016/j.jfineco.2016.01.004).
4. **“Cross-section of option returns and volatility” (Journal of Financial Economics, 2009).** Evidence on cross-sectional option returns sorted by historical realized versus implied volatility; useful research motivation, not a guarantee of deployable alpha. [ScienceDirect](https://doi.org/10.1016/j.jfineco.2009.01.001).
5. **Muravyev, D. & Pearson, N. D. (2020), “Options Trading Costs Are Lower than You Think,” Review of Financial Studies 33(11), 4973–5014.** Documents execution timing and effective spreads; reinforces the need to model execution empirically rather than assume mid fills. [Oxford Academic](https://doi.org/10.1093/rfs/hhaa010).
6. **Kaeck, A., van Kervel, V. & Seeger, N. J. (2022), “Price impact versus bid–ask spreads in the index option market,” Journal of Financial Markets 59.** Evidence on option-market liquidity, spreads, and price impact. [ScienceDirect](https://doi.org/10.1016/j.finmar.2021.100675).
7. **Cboe DataShop — Option Quote Intervals.** Product specification for 1-minute / custom-interval NBBO summaries, quote sizes, volume, and optional IV / Greeks. [Cboe](https://datashop.cboe.com/option-quote-intervals).
8. **Cboe DataShop — Option EOD Summary.** Product specification for NBBO, OHLC, VWAP, volume, and open interest snapshots. [Cboe](https://datashop.cboe.com/option-eod-summary).
9. **Options Industry Council — Options Assignment FAQ.** Operational explanation of American-style assignment, early exercise, dividend-related call assignment, and expiration exercise procedures. [OIC](https://www.optionseducation.org/referencelibrary/faq/options-assignment).
10. **Options Industry Council — Exercising Options.** Exercise mechanics and early exercise considerations. [OIC](https://prd-web.optionseducation.org/optionsoverview/exercising-options).
11. **Cohen, S. N., Reisinger, C. & Wang, S. (2021), “Detecting and Repairing Arbitrage in Traded Option Prices,” Applied Mathematical Finance 27(5), 345–373.** Motivation for screening and repairing arbitrage violations in observed option prices before calibration. [Taylor & Francis](https://doi.org/10.1080/1350486X.2020.1846573).
12. **Cui, Y., del Baño Rollin, S. & Germano, G. (2017), “Full and fast calibration of the Heston stochastic volatility model,” European Journal of Operational Research 263(2), 625–638.** Calibration methodology and numerical-stability considerations. [ScienceDirect](https://www.sciencedirect.com/science/article/pii/S0377221717304460).

Source scope: references support the proposed methodology, market-data requirements, and operational controls. They do not validate this GeFi implementation or establish its profitability.

## 10. Product positioning

The marketplace should present OVAE as a **research and paper-signal engine** until all validation gates are independently satisfied. The existing concept of a full implied-volatility surface, model-fit overlay, strike / tenor mispricing heatmap, and Greeks beside each flagged observation is appropriate, provided the interface also displays:

- Timestamp, underlying, expiry, strike, put/call, forward moneyness, and quote age.
- Bid / ask / size alongside any midpoint or theoretical value.
- Surface fit, model version, residual, uncertainty interval, and static-arbitrage status.
- Delta, gamma, vega, theta, and relevant higher-order exposures.
- Estimated net edge after costs, confidence / quality flags, and explicit suppression reason.
- Clear **Research / Paper / Live** state, with Live unavailable by default.

**Disclosure:** This specification is educational and research-oriented. It is not investment advice, a recommendation to trade, or a representation of a risk-free arbitrage opportunity. Options involve substantial risk and may not be suitable for all investors.
