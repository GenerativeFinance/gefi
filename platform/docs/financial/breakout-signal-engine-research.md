# Breakout Signal Engine (GF-M53) — research dossier and validation protocol

**Research date:** 7 December 2026  
**Scope:** [GeFi's Breakout Signal Engine](https://gefi.io/explore/models/breakout-signal-engine) · signals only · directional strategies  
**Status:** Research specification. A deterministic numerical reference implementation exists; no connected market-data evaluation, validated probability score, customer-facing run, or live trading claim exists.  
**Related code:** [GF-M53 breakout engine](../../services/quant-engine/gefi_quant/breakout.py), [numerical handoff](../../services/quant-engine/BREAKOUT-HANDOFF.md), [test fixtures](../../services/quant-engine/tests/breakout-fixtures.json), [sensitivity fixture](../../services/quant-engine/tests/breakout-sensitivity-fixtures.json), [research study admission](research-admission.md).

> **Research, not performance advertising.** Evidence in third-party papers concerns different instruments, definitions, samples and periods. No numerical return, accuracy, hit-rate, Sharpe ratio, statistically significant alpha, or live suitability is established for GeFi's GF-M53. No orders are placed or recommended by this specification. Synthetic hand calculations below are illustrations, not a GeFi backtest or observed trading results.

## 1. Decision memo: what the evidence actually supports

1. **Breakouts are a reproducible hypothesis, not a universal edge.** Trading-range-break rules have historically rejected some simple return null models in a long Dow Jones sample, but publication and data-snooping risks are real ([Brock et al., 1992](https://doi.org/10.1111/j.1540-6261.1992.tb04681.x); [Park & Irwin, 2007](https://doi.org/10.1111/j.1467-6419.2007.00519.x)). Those results cannot be carried over as GF-M53 performance.
2. **Separate breakout detection from profitable execution.** A price above a historical high is an event. Holding above that *frozen* high for K future closes is delayed confirmation. Positive after-cost return over H bars is a different, later economic outcome. Confirmation, probability of success and realized trading P&L cannot share one label.
3. **Volume and volatility are testable covariates, not proven universal confirmations.** Equity momentum research finds trading activity contains information about subsequent returns, while the sign, horizon and applicability to this specific breakout definition remain unproven ([Lee & Swaminathan, 2000](https://doi.org/10.1111/0022-1082.00280); [Gervais et al., 2001](https://doi.org/10.1111/0022-1082.00349)). Recent evidence in S&P 500 stocks finds breakout information varies with VIX, while the strategy's average factor-adjusted alpha is statistically indistinguishable from zero in that study ([Magner et al., 2026](https://doi.org/10.1016/j.frl.2026.110774)). These are hypotheses to replicate, not guaranteed relationships.
4. **A high historical hit rate is not the goal.** Expected after-cost value, precision of *declared* classification targets, calibration, downside risk and stability across regimes matter. Historical trend/momentum research spans several asset classes, but it is not a direct test of this breakout specification ([Moskowitz, Ooi & Pedersen, 2012](https://doi.org/10.1016/j.jfineco.2011.11.003)).
5. **Use a documented baseline and untouched time-based holdout.** Trying many lookbacks, thresholds, score formulas and exit rules and publishing only the winner inflates apparent returns ([Bailey et al., 2017](https://doi.org/10.21314/jcf.2016.322); [Bailey & López de Prado, 2014](https://doi.org/10.3905/jpm.2014.40.5.094)). Treat results as hypothetical, never a substitute for actual-account results ([SEC Investor Bulletin](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-47)).

**Research recommendation:** preserve the conservative, deterministic GF-M53 event replay as a reference baseline. Do **not** present a “confirmation score”, claimed false-breakout percentage, client-ready signal or tradable equity curve until definitions, real data, point-in-time backtests and calibration are independently verified.

## 2. Evidence map and transferability

| Evidence | What the paper actually investigates | Implication for GF-M53 | Important limitation |
| --- | --- | --- | --- |
| Brock, Lakonishok & LeBaron (1992) | Moving average and trading-range-break rules on the Dow Jones index, 1897–1986, with bootstrap comparisons | A trading-range break is a legitimate, explicitly testable rule | A historical US index result is not a cost-adjusted forecast for 2026, individual securities, or GF-M53 |
| Lo, Mamaysky & Wang (2000) | Algorithmic pattern detection in US equities, 1962–1996 | Pre-specify pattern recognition and compare conditional to unconditional returns | Their chart patterns are not necessarily Donchian-style breakouts |
| Lee & Swaminathan (2000); Gervais, Kaniel & Mingelgrin (2001) | Volume, momentum persistence/reversal, and high-volume return premia in equities | Pre-register volume conditioning and turnover-aware evaluation | Does not prove that high volume makes *this* breakout more accurate; effects may reverse by horizon |
| Park & Irwin (2007) | Survey of 95 modern technical-analysis studies | Include realistic risk, costs and data-snooping controls | Mixed findings and methodological deficiencies prevent broad profitability claims |
| Moskowitz, Ooi & Pedersen (2012) | Time-series momentum across 58 liquid futures | Use a trend-following/time-series-momentum comparator | Momentum based on past returns differs from GF-M53 event/confirmation rules |
| Baltas & Kosowski (2013) | Signal form, volatility estimation and turnover across 75 futures | Check alternative volatility estimates and after-cost turnover | Their published sample ends in 2013; alternatives needing open/high-frequency data are not in current GF-M53 input |
| Magner, Sanhueza & Lavín (2026) | Conditional equity breakout outcomes for 1,284 historical S&P 500 constituents, 1995–2026 | Pre-register market-regime interactions and factor-adjusted/matched controls | One recent equity universe; do not extrapolate their low-VIX uplift to other assets or GeFi |
| Bailey et al. (2017); Bailey & López de Prado (2014) | Backtest overfitting and selection-adjusted Sharpe measures | Log all trials and stress multiple-testing selection | Corrections do not rescue a look-ahead-contaminated or non-investable dataset |

**Interpretation discipline.** “A price level was breached”, “K closes subsequently held above/below the level”, “the event's H-bar return was positive”, “a simulated trade earned money”, and “an independently validated edge survived costs” are five different assertions. The last three require fully elapsed outcomes; trading results require a specified executable policy. Avoid blanket statements such as “breakouts typically win less than 50%”, “volume confirms the edge”, or “high-volatility markets always cause more failures” without a matched, sample-specific estimate.

## 3. Formal event model (baseline already represented in code)

Define an ordered, valid OHLCV bar at timestamp t as (O_t, H_t, L_t, C_t, V_t), with open optional for the current engine. H_t >= C_t >= L_t > 0 and V_t >= 0. Bars must share a declared session calendar, time zone, instrument definition and adjustment policy. The *price* of an equity breakout is not interchangeable with an adjusted total-return index.

**Prior-only levels.** For a window of N completed bars:

\[
R_t(N)=\max_{i=1,\ldots,N} H_{t-i},
\qquad S_t(N)=\min_{i=1,\ldots,N} L_{t-i}.
\]

Define the upper event E^+_t = 1{C_t > R_t(N)} and lower event E^-_t = 1{C_t < S_t(N)}. Strict inequality means an exact touch is not a breakout. **Never include H_t or L_t in the level used at t**; that contaminates the event (and a close cannot exceed its own high). Freeze the breached level L* at t for subsequent confirmation. The existing GF-M53 replay suppresses another event in the **same direction while the previous one is unresolved**, counts suppressed crossings, and permits opposite-direction overlap. It does *not* require a first-crossing transition from the previous close; adding that would be a separately versioned variant.

**At-event measurements (available at close t):**

\[
d_t^{\mathrm{level}} = \frac{C_t-L^*}{L^*},\quad
\mathrm{RVOL}_t = \frac{V_t}{\frac1N\sum_{i=1}^N V_{t-i}},
\]

with a signed distance (negative on down-breaks). RVOL is missing, not infinite or zero, if the denominator is zero or unavailable. N in RVOL need not equal the level window in a future variant; if it differs, both windows must be stored. Event-close information can support an **end-of-bar** signal, not a fill at a price that became known before that close.

**Regime.** Current GF-M53 computes a sample variance of simple close-to-close returns on the N previous closes plus the event close and compares it against predeclared squared volatility cutoffs. Consequently the regime is an *event-close* state, not a next-day forecast. Store cutoffs, lookback, return convention, annualisation (if any) and the instrument/session frequency. An alternative ATR/true-range or Yang–Zhang estimator requires its own input and version contract; do not silently mix estimators or retrofit thresholds from the holdout.

**Delayed structural confirmation.** For direction q in {+1,-1}, event level L* at t and K >= 1:

- Confirm at t+K only if each of the K closes at t+1,...,t+K remains strictly beyond L* in direction q.
- Fail at the **first** bar among those K whose close ceases to be strictly beyond L*.
- Stay pending if the available stream ends before either condition can be observed.
- Record eventAt=t; stateObservedAt=resolution timestamp (or null); preserve the original event as distinct from the resulting state.

This describes the **structural hold test**, not net-profit success. A later reversal may make an earlier confirmed event lose money. Likewise an event that fails the K-close hold test can end with a positive H-bar close-to-close change.

**Deferred descriptive outcome.** For horizon H >= K and a fixed *research* round-trip cost c measured as a fraction:

\[
g_{t,H}=q\left(\frac{C_{t+H}}{C_t}-1\right),\qquad
g^{\mathrm{research,net}}_{t,H}=g_{t,H}-c.
\]

The latter is *not a tradable backtest*: its denominator is the event close t although confirmation cannot be known until later; a fixed-bps subtraction is not a spread/impact/funding model. Outcome is unavailable until bar t+H is published. Actual executable performance must use fills after the decision, contract multipliers, spreads and slippage. The current GF-M53 sensitivity slice also reports an unconditional, direction-matched same-horizon return baseline and break-even linear cost; these are **descriptive**, not proof of incremental trading alpha.

**Resolved-only structural metrics (as implemented):**

\[
\mathrm{confirmationRate}=\frac{N_{\mathrm{confirmed}}}{N_{\mathrm{confirmed}}+N_{\mathrm{failed}}},
\quad
\mathrm{structuralFalseBreakoutRate}=\frac{N_{\mathrm{failed}}}{N_{\mathrm{confirmed}}+N_{\mathrm{failed}}}.
\]

They sum to one **only among resolved events**; report the pending and censored counts, direction, threshold and observation window. The code's field named precision is this structural confirmation rate, **not** a classification model's profit precision. Do not interpret it as a fraction of profitable trades. Report qualified-volume and volatility-regime slices with denominators; suppress rates or show uncertainty where sample sizes are insufficient.

### Small hand-check (synthetic, not a market study)

Suppose N=3 completed historical highs are 100, 102 and 104. Then R_t=104. An event closes at 105 with volume 240 against a prior 3-bar mean of 100: level-distance = 1/104 = **0.9615%**, RVOL = **2.4x**. With K=2, if subsequent closes are 105.2 then 103.9, this is a **structural failure at t+2**. If t+3 instead closes at 110 and H=3, the descriptive up-event return is 110/105 − 1 = **4.7619%** (or **4.6619%** after a hypothetical 10-bp flat round trip). Thus a failed hold test does **not** imply a negative H-bar outcome. The input is illustrative and deliberately not presented as engine acceptance evidence.

## 4. A calibrated score is a separate, unbuilt research model

The current engine correctly returns confirmationScore = unavailable / NO_CALIBRATED_TARGET_OR_TRAINED_MODEL. Volume ratio and consecutive closes are measured fields, not a learned probability. A future score must be explicit about **which information time** and **which target** it represents:

| Proposed score | Time it can first be emitted | Target | Not permissible |
| --- | --- | --- | --- |
| Event-time persistence probability | At close t | 1 if the next K closes all hold the frozen level; 0 if a close fails within K | Using later closes, high/low after t or realized H-bar P&L as same-time features |
| Post-confirmation positive-excess probability | At close t+K, confirmed events only | 1 if an executable *post-confirmation* policy beats its matched baseline after all relevant costs at its horizon; 0 otherwise | Labeling a t-close entry as actionable at t when its future confirmation determined selection |
| Expected net advantage | At the documented decision origin | Conditional expected after-cost excess return vs a pre-registered benchmark, with calibrated interval | Calling a heuristic percentage a probability; hiding negative intervals |

**Candidate features**, frozen at the decision timestamp: standardized breakout distance; prior-only realized volume or turnover; liquidity/spread; session-relative volume; gap; realized volatility and regime; market breadth; index momentum; asset-specific seasonality; time since last event; distance to prior levels and rolling range width. Log missingness and data-source availability. **Future follow-through is a label, never an event-time input**; a post-confirmation feature may use its already elapsed K bars.

Begin with an interpretable regularized logistic model, plus a simple price-only baseline; compare an optional constrained gradient-boosting model only after a preregistered feature/parameter budget. Calibrate on chronologically separate validation periods (e.g. logistic/Platt or isotonic, chosen in development only). Show Brier score, log loss, reliability diagram, calibration by direction/regime, discrimination with uncertainty, coverage, abstentions and drift; never label an uncalibrated rank score “72% confidence”. GenAI might *explain* immutable model outputs with cited evidence, but cannot generate ungrounded prices, timestamps, probabilities or backtest results.

## 5. Data contract, eligibility, and failure policy

**Required per bar:** stable instrument/venue ID; timestamp of the completed bar in UTC; venue/session and bar duration; high, low, close, volume including unit and provenance; source timestamp/availableAt; currency; data license and content digest; event-effective corporate actions/roll information; quality flags. Open, bid/ask, quote/depth, open interest, true spread, financing and borrow constraints are required for more realistic execution experiments.

- **US equities and ETFs:** use point-in-time membership, delisted names, splits/dividends and delisting returns. Distinguish raw levels for executable historical prices from consistently adjusted histories and returns. Do not apply future-known split factors as features at past origins.
- **Exchange futures:** document active-contract selection, notice/expiry and roll policy, contract multiplier/tick size, and volume/open interest aligned to the selected contract. A spliced adjusted price series is a *research convenience*, not proof that its returns or fills could be traded. Examine roll gaps separately ([CME continuous-series definitions](https://www.cmegroup.com/market-data/cme-group-continuous-price-series.html)).
- **Spot FX:** decentralized volume is generally venue/broker-specific; mark it “proxy/venue volume” or missing rather than pretending it is consolidated global volume. Compare no-volume controls.
- **Crypto:** state exchange(s), outages, wash-trade/venue-quality exclusions, 24/7 calendar, funding and fees. No claim of reliable volume without provenance review.
- **Time:** a timestamp of price observation is not its availability time; embargo delayed revisions and indicators until published. For intraday signals specify market-hours, auction/halts and timezone/DST. Reject stale/duplicate/out-of-order bars, inconsistent H/L/C and unexpected gaps; disclose missing bars rather than forward-filling through halts or reusing stale closes silently.
- **Rights/privacy:** no personal positions or customer data required for a public benchmark. Never ingest unlicensed market data or redistribute raw vendor bars in public fixtures. Tenant data/portfolio positions, if later introduced, require per-tenant authorization and purpose-specific access; no federated or pooled-training claim is part of GF-M53.

**Coverage reporting:** for each instrument, vendor, market, interval and era publish eligible raw bars, dropped bars (with reasons), available volume, data delays, corporate-action changes, universe entry/exits and final event counts. Missing volume results in a documented non-volume score/abstention, never a synthetic “average” that silently qualifies an event.

## 6. Pre-registered experiments (NOT YET RUN)

### 6.1 Falsifiable claims

- **H0-A (basic event):** after realistic friction and risk controls, a breakout policy has no better risk-adjusted net return than a matched no-signal policy.
- **H1-A:** the prior-only range break contains incremental predictive information about the declared H-bar target, after controlling for market direction/momentum and common exposures.
- **H1-B (volume):** conditioning on *observable, eligible* relative volume improves proper scoring rules and/or after-cost net utility versus the same price-only event, not just raw event count.
- **H1-C (regime):** ex-ante volatility/market-state conditioning improves generalization over the unconditioned baseline; test a low/high VIX interaction in liquid US equities but do not impose that sign on futures, FX or crypto.
- **H1-D (execution):** positive gross signal results remain after venue spreads, slippage, commissions and trading constraints at the actual post-decision fill. A strategy that wins only with zero cost fails economic qualification.

All hypotheses need directional definitions, horizon, units, objective and failure criterion committed **before** exposing the final holdout. An inconclusive sample is not evidence of absence or success.

### 6.2 Baselines and sensitivity grid

Compare (1) no signal with matched observation times and direction mix; (2) prior-only price breakout without volume; (3) simple time-series-momentum or trend baseline; (4) volume-qualified version; (5) volume plus regime filter; (6) only if justified, calibrated ML. Use one common investable universe, decision calendar and cost model; report buy-and-hold or cash separately, not as the sole comparator.

A **candidate development grid**, not published “optimal settings”: lookback N in {20, 55, 120} completed daily bars; confirmation K in {1, 2, 3}; outcome horizon H in {5, 10, 20} completed bars; minimum relative volume in {none, 1.2, 1.8}; cost stresses {0, 5, 15, 35} basis points round trip. Fix ranges by asset class, split origin, volume definition and price policy; H must be >= K. Not all combinations are independent trials; log **every** tested cell, not just best cells. The existing breakout_sensitivity API supports K/H/cost grids and a descriptive baseline; it does not yet implement the full economic execution/volume hypothesis experiment.

### 6.3 Splitting and leakage controls

1. Freeze market data snapshot, licensed source IDs, time coverage, instruments, universe membership, adjustment policy, code revision, method version and hypothesis registry. Persist hashes and excluded-row reasons per [research admission protocol](research-admission.md).
2. Development: expanding or rolling **chronological** train/validation folds, with instrument-aware clustering. Purge training examples whose future labeling intervals overlap a validation origin; embargo at least the maximum label/execution horizon across split boundaries. Simultaneous cross-instrument events share market shocks: do not count them as independent sample sizes.
3. Lock feature selection, calibration, thresholds and execution assumptions on development folds only. Final test is a **one-time** forward period or separately held-out market/era with realistic time provenance. Report test reuse; a revision makes a **new protocol version**, not a retroactively improved final result.
4. Record every tried configuration and confidence adjustment. Use paired, time-block bootstrap or appropriate heteroskedastic/autocorrelation robust inference, grouped at the session/month/instrument level; report 95% intervals and false-discovery sensitivity across candidate families. A Deflated Sharpe Ratio or probability-of-backtest-overfitting diagnostic supplements rather than replaces a genuine holdout.
5. Replay every final origin with exact as-of data; assert prefix-invariance of features and emitted events when future bars change. Freeze confirmation state and outcomes only when they become observable. Test variation in sessions, outliers, splits, roll changes, high-volatility shocks, spread widening and volume data loss.

### 6.4 Execution accounting is a different simulation

An event identified at the *close* of t can first trade at a documented next executable price (typically t+1 open) with gap/slippage. If confirmation is required before entering, the earliest decision is t+K close and entry is later. For short signals add borrow availability/fee, margin, funding and short-sale restrictions. Track exchange fees, commissions, spread, market impact, fractional vs whole contract/share quantities, participation limits, roll costs, overnight jumps and financing; compare explicit stop/exit policies without using a later intra-bar price to justify an earlier fill.

A reproducible event replay is **not** an executable strategy until it has signal-to-order conversion rules, risk limits, an exit rule, exposure/accounting and a fill model. The model remains *signals-only* even if a paper execution study is later added.

### 6.5 Published metrics with denominators

**Detection/structural:** events, supported/eligible instruments, unique event days, suppressed duplicates, resolved, confirmed, failed, pending/censored, confirmation lag, conditional structural false-breakout rate and interval, volume filter coverage, per-direction/per-regime/per-instrument denominators.

**Prediction (only after calibration):** Brier/log loss against base rate and a price-only model; calibration curves and ECE with pre-specified bins and minimum counts; discrimination (ROC-AUC/PR-AUC as appropriate) with class prevalence; abstain/missing-rate; predicted vs observed outcomes by time and subgroup. AUC is not a substitute for probability calibration or after-cost utility.

**Economic (only on executable policy):** gross/net return, matched benchmark net excess, cost sensitivity, turnover, exposure, maximum drawdown, drawdown duration, volatility/Sharpe with correct calendar-frequency annualisation and uncertainty, hit rate defined on **actual trades**, gain/loss ratio, expectancy, capacity/liquidity constraints, left-tail risk and sample trade count. Separate in-sample, development out-of-sample, untouched final test and post-deployment *actual* observations.

**Factor/robustness:** market/beta, size, value and momentum exposures where applicable; conditional returns versus matched non-breakout instruments; results by volatility state, asset class, recession/shock/stress periods, calendar era, provider, direction and costs; sensitivity surfaces showing *all* cells. No broad alpha claim when factor-adjusted excess return is indistinguishable from zero.

### 6.6 Acceptance, failure and honest publication

- **Reference numerical acceptance:** independently hand-reproduced prior-only levels, counts, frozen levels, duplicate policy, as-of state/censoring and cost/horizon grid; reproduce the existing fixture outputs without new numerical claims.
- **Statistical gate:** final holdout contains sufficient resolved and completed outcomes to estimate its declared metric with meaningful intervals; if not, report **inconclusive**, not a point estimate presented as stable. Any score must demonstrably improve pre-specified proper scoring rules *and* be calibrated on untouched observations before a probability can be displayed.
- **Economic gate:** compare to pre-registered cost-aware, factor/matched baselines using paired uncertainty; report the full range of stress costs and parameter attempts. A backtest with no robust incremental net benefit is **failed/inconclusive**, not customer-ready.
- **Operational gate:** authorized source and rights, timestamp/availability, replay immutability, reproducible provenance receipts, safe missingness states, access controls and monitoring. No proof claim unless a real approved proof mechanism exists. Do not activate a public Run button based solely on a numerical unit test.
- **Disclosure gate:** distinguish synthetic, hypothetical backtest, paper trading and actual live-account history at point of use. Display no unmeasured false-breakout percentage, probability score or return; explain sample windows and surviving events. See [SEC bulletin](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-47).

**Explicit ship decision today:** research/specification only. GF-M53 has no verified market-data sample or calibrated score, so *no empirical acceptance criterion has been evaluated*.

## 7. Model I/O and UI specification (proposed, not yet deployed)

**Inputs:** instrument and market identifier, timeframe, as-of cutoff, vendor/entitlement, N and K, H, price adjustment policy, volume lookback/eligibility and threshold, volatility definition and thresholds, duplicate policy, costs, outcome/baseline policy and run ID. Reject incompatible field/time configurations and out-of-scope lookbacks.

**One event record should show:** instrument, q/direction, event timestamp and data-available timestamp, source/digest, frozen support/resistance price and currency, signed and absolute breakout distance, relative volume value/availability/unit, regime *definition and index*, structural state, stateObservedAt, pending reason, outcome availableAt and evaluation-only H-bar result if elapsed; numerical version and configuration hash. If no qualified data exists, show *not evaluated*, not zero.

**Research page:** prominently label “Not runnable · No market evaluation”; concise explanation of the algorithm; a timeline showing **event → pending → confirmed/failed → H-bar outcome**, with different dates and no premature score; formula display for R_t/S_t/RVOL; sample-only hand calculation; assumptions and market-data limitations; definition/denominator next to any future rate; source citations; links to this research dossier and numerical handoff. Never show a generic gauge or “90% accuracy” sourced from synthetic dashboard fixtures as GF-M53 evidence. A subscriber's order decisions remain outside GeFi.

**Future APIs, only with proper authorization:** immutable configuration/result, explicit state and provenance; stable statuses not_run / incomplete / computed_reference / evaluated / unsupported. Keep score unavailable or null until admitted calibration. Persist experimental metric groups with split, period, sample size, interval and currency/cost units; never mix hypothetical mark-to-market with realized account profit.

## 8. Delivery plan and integration mapping

| Priority | Deliverable | Existing starting point | Evidence needed to call it complete |
| --- | --- | --- | --- |
| P0 | Honest website and legacy model copy, this literature audit | Model lead, _models/breakout-signal-engine.md | No unqualified profitability/volume/score claims; cite definitions |
| P0 | Point-in-time bar/rights contract and price-adjustment policy | GF-M53 strict OHLCV validation; research-admission rules | Licensed, versioned, as-of input dataset with missingness/roll handling |
| P0 | Lock baseline definitions and reporting denominators | breakout.py and BREAKOUT-HANDOFF.md | Same-day/future-bar perturbation tests, independent hand cases |
| P1 | Chronological holdout and complete-sample event study | breakout_sensitivity, numerical fixtures | Preregistered trial ledger, final-period intervals, cost/no-signal comparators |
| P1 | Executable *paper* policy evaluation | Not present in GF-M53 reference | Next-fill/confirmation timing, bid/ask and cost attribution, no order routing |
| P2 | Volume/regime ablation, matched controls and factor tests | Volume-qualified and regime summaries | Independent incremental-value and calibration diagnostics |
| P2 | Calibrated probability score (conditional) | Currently unavailable by design | Locked target, proper scoring, reliable calibration and drift |
| P3 | Eligibility-gated public sample/Run experience | Generic research-spec page; no customer run | Product admission, auth/rights, provenance, human review |

**No silent scope expansion.** This PR is research and transparent public copy, not a claim to have run the study, built live data feeds, changed numerical GF-M53 behavior, activated an investor-facing execution product or resolved the integration gates called out in [BREAKOUT-HANDOFF.md](../../services/quant-engine/BREAKOUT-HANDOFF.md).

## 9. Primary references and source notes

All links reviewed on 7 December 2026. Published observations below are *authors' findings*, not GeFi validation.

1. Brock, W., Lakonishok, J. & LeBaron, B. (1992). “Simple Technical Trading Rules and the Stochastic Properties of Stock Returns.” *Journal of Finance* 47, 1731–1764. [DOI](https://doi.org/10.1111/j.1540-6261.1992.tb04681.x). Trading-range break and moving average rules; bootstrap comparisons.
2. Lo, A., Mamaysky, H. & Wang, J. (2000). “Foundations of Technical Analysis: Computational Algorithms, Statistical Inference, and Empirical Implementation.” *Journal of Finance* 55, 1705–1765. [NBER](https://www.nber.org/papers/w7613), [DOI](https://doi.org/10.1111/0022-1082.00265). Systematic pattern recognition and conditional return distribution.
3. Lee, C. & Swaminathan, B. (2000). “Price Momentum and Trading Volume.” *Journal of Finance* 55, 2017–2069. [DOI](https://doi.org/10.1111/0022-1082.00280). Volume and momentum persistence/reversal; caution about horizon.
4. Gervais, S., Kaniel, R. & Mingelgrin, D. (2001). “The High-Volume Return Premium.” *Journal of Finance* 56, 877–919. [DOI](https://doi.org/10.1111/0022-1082.00349). Unusual equity volume as a return predictor in its tested sample.
5. Park, C.-H. & Irwin, S. (2007). “What Do We Know About the Profitability of Technical Analysis?” *Journal of Economic Surveys* 21, 786–826. [DOI](https://doi.org/10.1111/j.1467-6419.2007.00519.x). Critical survey of methodology and contradictory/mixed results.
6. Moskowitz, T., Ooi, Y. & Pedersen, L. (2012). “Time Series Momentum.” *Journal of Financial Economics* 104, 228–250. [DOI](https://doi.org/10.1016/j.jfineco.2011.11.003). Cross-asset trend momentum; context, not a GF-M53 evaluation.
7. Baltas, A.-N. & Kosowski, R. (2013). “Improving Time-Series Momentum Strategies: The Role of Volatility Estimators and Trading Signals.” [Research paper](https://www.cmegroup.com/content/dam/cmegroup/education/files/improving-time-series-momentum-strategies.pdf). Trading signal, variance estimation, turnover and costs.
8. Bailey, D. & López de Prado, M. (2014). “The Deflated Sharpe Ratio: Correcting for Selection Bias, Backtest Overfitting, and Non-Normality.” *Journal of Portfolio Management* 40(5), 94–107. [DOI](https://doi.org/10.3905/jpm.2014.40.5.094).
9. Bailey, D., Borwein, J., López de Prado, M. & Zhu, Q. (2017). “The Probability of Backtest Overfitting.” *Journal of Computational Finance*. [DOI](https://doi.org/10.21314/jcf.2016.322).
10. Magner, N., Sanhueza, A. & Lavín, J. (2026). “When Is a Breakout Informative? Market Conditions and Technical Signals.” *Finance Research Letters*, article 110774. [DOI](https://doi.org/10.1016/j.frl.2026.110774). Equity-only, market-state-conditional results; not reproduced here.
11. US Securities and Exchange Commission, Office of Investor Education. [Investor Bulletin: Performance Claims](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-47). Backtests are hypothetical.
12. CME Group. [Continuous Price Series](https://www.cmegroup.com/market-data/cme-group-continuous-price-series.html). Contract-selection and volume/open-interest mapping considerations for futures.

**Provenance:** This is a literature review and engineering protocol, not an empirical study; no licensed bars were obtained, no GeFi backtest was executed, no calibration was fitted, and no independent replication of the cited paper results is claimed. When an experiment is admitted, attach its dataset/content hashes, run ID, engine version, selected protocol, trial ledger and evidence artifacts rather than editing this review into an unverifiable performance claim.
