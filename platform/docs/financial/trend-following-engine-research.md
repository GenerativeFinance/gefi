# Trend Following Engine (GF-M51) — research dossier and validation protocol

**Research date:** 8 December 2026  
**Product:** [GeFi Trend Following Engine](https://gefi.io/explore/models/trend-following-engine) · Trading / Directional · signals only  
**State:** Research specification with a deterministic numerical reference implementation. The GF-M51 market-data experiment has **not run**; no authorized historical market dataset, out-of-sample performance result, validated Sharpe ratio, or investment utility claim is established.  
**Related implementation:** [trend-following engine](../../services/quant-engine/gefi_quant/trend_following.py), [shared directional accounting](../../services/quant-engine/gefi_quant/directional_common.py), [numerical handoff](../../services/quant-engine/TREND-FOLLOWING-HANDOFF.md), [tests](../../services/quant-engine/tests/test_trend_following.py), [cost-sensitivity tests](../../services/quant-engine/tests/test_directional_sensitivity.py), [research admission protocol](research-admission.md).

> **Evidence boundary.** Academic and industry studies establish that trend-following and time-series momentum are serious, long-studied hypotheses across historical markets. Their samples, rules, instruments, costs and periods are not GeFi's GF-M51 experiment. GeFi's implementation tests deterministic mechanics on caller-supplied bars; it has no connected market-data evaluation. All equity curves and numerical examples in this product context are hypothetical or synthetic. This model generates research signals only: GeFi does not place, route or manage orders.

## 1. Executive assessment

Trend following attempts to capture persistent directional moves rather than forecast the next price tick. The canonical time-series momentum formulation compares an instrument's own trailing return with zero: positive trailing performance implies a long exposure; negative trailing performance implies a short exposure. Moving-average crossovers and prior-channel breakouts are alternative filters of the same broad directional hypothesis. They are not interchangeable in every implementation, and each has distinct warm-up, turnover, lag and whipsaw behaviour.

The research literature provides a credible rationale for studying diversified trend signals. Moskowitz, Ooi and Pedersen (2012) document time-series momentum across 58 liquid futures and forward contracts spanning equity indices, currencies, commodities and sovereign bonds. Their reported persistence is concentrated over roughly one to twelve months and partially reverses at longer horizons. Hurst, Ooi and Pedersen (2017) extend a time-series momentum study back to 1880 and report positive average returns in each decade in their constructed sample. These are important historical findings, not a transferable forecast or validation of a given model, lookback, asset universe or cost assumption.

The strategy's liabilities are equally important: delayed entry, whipsaws in range-bound markets, occasional sharp reversals, extended periods of underperformance, volatility and correlation shifts, futures roll mechanics, financing and implementation cost. Trend following can have a useful portfolio-diversification profile in some historical samples, but crisis protection is conditional and can fail over short or fast shocks. The AIMA/Man Group 2025 analysis documents material dispersion between trend-following managers and shows that parameter and market choices change relative outcomes; its proxy results are explicitly hypothetical/backtested.

**Conclusion:** GF-M51 is a research implementation whose mechanics are testable. It is not currently a statistically evaluated strategy, a validated return forecast, a deployable execution service or proof of a GeFi Sharpe ratio.

## 2. Evidence map: what can and cannot be transferred

| Source | Finding relevant to this research | How GF-M51 should use it | Transfer limitation |
| --- | --- | --- | --- |
| Moskowitz, Ooi & Pedersen (2012), *Time Series Momentum*, Journal of Financial Economics 104, 228–250 | Reports own-past-return predictability over 1–12 months across 58 liquid futures/forwards, followed by partial longer-horizon reversal | Motivates a time-series momentum baseline and a broad lookback sensitivity study | Does not validate GF-M51's precise rule, sample, universe, current period, implementation or net result |
| Hurst, Ooi & Pedersen (2017), *A Century of Evidence on Trend-Following Investing*, Journal of Portfolio Management 44(1), 15–29 | Extends a trend proxy to 1880 and reports positive average returns by decade and varied macro environments in its historical construction | Motivates long historical coverage and explicit regime/era reporting | Historical reconstructed data and study methodology are not an authorized GeFi dataset or a guarantee of future behaviour |
| Levine & Pedersen (2016), *Which Trend Is Your Friend?*, Financial Analysts Journal 72(3) | Explains connections between time-series momentum and moving-average/linear-filter approaches | Supports comparing signal definitions and understanding horizon weights | Conceptual equivalence of broad filters does not mean all finite-window implementations produce identical trades |
| Park & Irwin (2007), *What Do We Know About the Profitability of Technical Analysis?*, Journal of Economic Surveys 21 | Reviews technical-analysis evidence and identifies data-snooping and testing weaknesses among the literature | Requires multiple-testing controls, realistic costs and out-of-sample design | Broad survey; it does not establish or reject GF-M51 |
| Bailey et al. (2017), *The Probability of Backtest Overfitting*, Journal of Computational Finance | Proposes probability-of-backtest-overfitting and combinatorially symmetric cross-validation tools | Log every trial; supplement chronological validation with a selection-bias diagnostic where appropriate | A diagnostic is not a substitute for point-in-time data, correct timing or an untouched forward test |
| Harvey, Liu & Zhu (2016), *…and the Cross-Section of Expected Returns*, Review of Financial Studies 29(1) | Shows that extensive factor mining requires substantially higher evidence thresholds than conventional single-test cutoffs | Treat parameter/factor discovery as a multiple-testing problem and preregister claims | The paper addresses factor discovery; its significance thresholds should not be transplanted mechanically to every GF-M51 test |
| Georgiades et al., Man Group (24 Nov 2025), *A trend following deep dive: The dynamics of dispersion* | Documents meaningful differences among trend-following manager proxies and sensitivity to design choices | Report parameter and universe dispersion rather than one chosen curve | Proxy portfolios are hypothetical/backtested; not GeFi performance |
| AIMA (2023), *Trend-following: What's not to like?* | Explains that sustained trends may take time to identify and enter; shorter shocks can yield mixed results | Explicitly measure signal delay, adverse reversals and crisis-period performance | Historical index comparisons and selected episodes do not imply dependable crash protection |

### Primary references

1. Tobias J. Moskowitz, Yao Hua Ooi & Lasse H. Pedersen (2012), “Time Series Momentum,” *Journal of Financial Economics*, 104(2), 228–250. [DOI: 10.1016/j.jfineco.2011.11.003](https://doi.org/10.1016/J.JFINECO.2011.11.003). See also [AQR research summary](https://www.aqr.com/Insights/Research/Journal-Article/Time-Series-Momentum).
2. Brian K. Hurst, Yao Hua Ooi & Lasse H. Pedersen (2017), “A Century of Evidence on Trend-Following Investing,” *The Journal of Portfolio Management*, 44(1), 15–29. [DOI: 10.3905/jpm.2017.44.1.015](https://doi.org/10.3905/jpm.2017.44.1.015). [AQR research summary](https://www.aqr.com/Insights/Research/Journal-Article/A-Century-of-Evidence-on-Trend-Following-Investing).
3. Ari Levine & Lasse H. Pedersen (2016), “Which Trend Is Your Friend?”, *Financial Analysts Journal*, 72(3). [SSRN record](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2603731).
4. Cheol-Ho Park & Scott H. Irwin (2007), “What Do We Know About the Profitability of Technical Analysis?”, *Journal of Economic Surveys*, 21, 786–826. [DOI: 10.1111/j.1467-6419.2007.00519.x](https://doi.org/10.1111/j.1467-6419.2007.00519.x).
5. David H. Bailey, Jonathan M. Borwein, Marcos López de Prado & Qiji Jim Zhu (2017), “The Probability of Backtest Overfitting,” *The Journal of Computational Finance*. [DOI: 10.21314/JCF.2016.322](https://doi.org/10.21314/jcf.2016.322).
6. Campbell R. Harvey, Yan Liu & Heqing Zhu (2016), “…and the Cross-Section of Expected Returns,” *Review of Financial Studies*, 29(1), 5–68. [DOI: 10.1093/rfs/hhv059](https://doi.org/10.1093/rfs/hhv059).
7. Photis Georgiades, Howard Wong, Yash Panjabi, Tarek Abou Zeid & Otto van Hemert, Man Group (24 November 2025), “A trend following deep dive: The dynamics of dispersion.” [AIMA Journal article](https://www.aima.org/journal/aima-journal---edition-144/article/a-trend-following-deep-dive-the-dynamics-of-dispersion.html).
8. AIMA (2023), “Trend-following: What's not to like?” [AIMA article](https://www.aima.org/article/trend-following-what-s-not-to-like.html).

## 3. Strategy definitions and mathematics

### 3.1 Time-series momentum

For an instrument with a valid point-in-time return index I and slow lookback L, the GF-M51 rule compares the current index with its value L bars earlier:

$$
s_t = \\begin{cases}
+1 & I_t > I_{t-L} \\\\
-1 & I_t < I_{t-L} \\\\
0 & I_t = I_{t-L}
\\end{cases}
$$

The first L observations are warm-up and produce no signal. This is a *directional* sign, not a magnitude forecast. The current implementation supports unit long/short or long-only exposure; it does not estimate a probabilistic future return.

### 3.2 Moving-average crossover

For fast window F and slow window L, with 1 ≤ F < L:

$$
MA_F(t)=\\frac{1}{F}\\sum_{i=0}^{F-1} I_{t-i},\\qquad
MA_L(t)=\\frac{1}{L}\\sum_{i=0}^{L-1} I_{t-i}
$$

The signal is +1 when the fast average exceeds the slow average, −1 when it is below, and 0 when equal. The fast-window condition is validated. Both means are based on completed observations through t only.

### 3.3 Channel breakout

At t, calculate the high and low of the *prior* L observations, excluding the current observation:

$$
U_t=\\max(I_{t-L},\\ldots,I_{t-1}),\\qquad
D_t=\\min(I_{t-L},\\ldots,I_{t-1})
$$

A close above U_t is +1, below D_t is −1, and otherwise 0. Optional state retention holds the last directional breakout signal until an opposite break. This rule avoids using the current bar to define the level it must break.

### 3.4 Exposure timing

The signal is not assumed to be executable at the same close that generated it. For execution lag ℓ ≥ 1, exposure over interval (t, t+1] is the signal closed at index t−ℓ+1. The implementation uses this lagged exposure for return accounting. Warm-up and lag periods carry no exposure. Tests verify future-bar perturbations do not change earlier signals/exposures and timestamp shifts move the signals/exposures according to the declared lag.

### 3.5 Volatility scaling is not in the current numerical engine

The product demo exposes a volatility-target input, but that UI input must not be misrepresented as a production risk-sizing implementation. The current GF-M51 numerical contract supports unit exposures (`long_short_unit` or `long_only_unit`) and does **not** size positions to a target volatility. A future volatility-scaled variant needs a separately versioned formula, estimator, lag, bounds, rebalance frequency and complete hand-calculated tests.

## 4. Existing GF-M51 implementation contract

The current bounded Python engine is a deterministic research calculator, not an LLM, not a trained predictive model and not an order router.

**Inputs / constraints**

- `priceAdjustmentPolicy`: currently must be `explicit_roll_closes`.
- `bars`: 3–1,000 strictly ordered bars, each containing date, contract ID, close and optional outgoing-contract `rollFromClose`; prices must be positive.
- A contract change requires the outgoing contract's same-day close. That close determines the held interval's return; the incoming contract close becomes the next base. The roll gap is never booked as P&L.
- `parameters`: one of `moving_average_crossover`, `time_series_momentum`, or `channel_breakout`, with declared integer fast/slow bars. The fast value must be less than slow for MA crossover.
- `executionLagBars`: integer 1–20.
- `exposurePolicy`: `long_short_unit` or `long_only_unit`.
- `breakoutHoldPolicy`: `hold_until_opposite` or `signal_bar_only`.
- `costBpsPerUnitTurnover`: integer 0–10,000; cost is declared basis points per unit absolute exposure change.
- `regimes`: up to 24 caller-declared date windows; the engine does not infer economic regimes.
- `sensitivityGrid`: up to 40 caller-declared parameter configurations; outputs are explicitly descriptive/in-sample.
- Optional walk-forward configuration: 1–20 candidate configurations and 1–20 folds, with train end strictly before test start.

**Outputs**

- Per-bar closed-bar signal, next-interval exposure and a labelled research equity series.
- Gross and net research return, maximum drawdown, turnover, average absolute and net exposure, interval count and total declared costs.
- A unit buy-and-hold baseline charged with the same declared cost convention.
- Caller-defined regime-period comparisons.
- Full in-sample parameter-grid summaries, labelled descriptive only.
- Optional chronological walk-forward fold results; the selection rule is train net return then candidate order, and all folds—including losing folds—are retained.
- Cost-sensitivity outputs across a caller-supplied monotone cost grid, a break-even cost diagnostic and fold aggregation. Overlapping or unordered test windows are not compounded.

**Not implemented / not established**

- No connected market-data feed, licensed universe, point-in-time constituent history or market-data experiment.
- No portfolio-level risk allocation, volatility scaling, covariance-aware aggregation or exposure caps beyond unit exposure.
- No realistic spread, market impact, variable slippage, funding, borrow, margin, exchange fee, contract multiplier or capacity model. The simple linear turnover cost is a declared sensitivity input, not an execution model.
- No live signal service, order management, broker/exchange connectivity or custody.
- No trained ML/GenAI component, calibrated score or validated predictive confidence.
- No complete-workload proof. A `proof_required` request returns `blocked` / `UNSUPPORTED_CAPABILITY`.
- GF-M51 experiment status remains **`not_run`**. Arithmetic/unit tests do not alter that status or imply model acceptance.

## 5. Costs, risk and failure modes

Trend strategies often exhibit asymmetric experience: many small reversals or low-return intervals can be followed by a small number of sustained directional periods that contribute substantially to cumulative returns. This creates real behavioural and statistical challenges; the strategy can look ineffective for long periods even when its long-run premise is intact. That does not mean every drawdown should be endured or that an edge exists.

| Risk | Why it matters | Required diagnostic |
| --- | --- | --- |
| Whipsaw / sideways regimes | Frequent direction changes increase turnover and repeated small losses | Turnover, cost attribution, signal flip count, regime-stratified net results |
| Delayed entry / reversal | Moving averages and trailing momentum react after price movement; the turn may occur before signal reversal | Signal-to-entry delay, post-signal adverse excursion, reversal gap and stop/exit sensitivity |
| Parameter instability | Small lookback changes can materially alter signals and returns | Full lookback surface; walk-forward selected-parameter distribution; retain losing folds |
| Crowding / correlated positions | Similar systems can hold correlated exposures, worsen liquidity demand and reverse together | Cross-manager/candidate signal correlation, universe concentration, turnover and stressed capacity |
| Futures roll and contract construction | A splice gap is not necessarily a held-position return; bad stitching distorts signals and P&L | Explicit contract schedule and roll closes; separate signal-series and held-contract P&L reconciliation |
| Volatility and leverage | Constant unit exposure has variable risk across instruments and regimes | Realised exposure volatility and margin/stress analysis; no vol-target claim until implemented |
| Tail and gap risk | Overnight/weekend gaps, limit moves and discontinuous markets may overwhelm simple signal timing | Tail loss, gap scenarios, drawdown duration/recovery and market-specific limits |
| Shorting / financing | Short exposure may be unavailable or expensive; futures/FX have different financing conventions | Borrow availability/fees for equities; contract and funding conventions for derivatives |
| Data bias / survivorship | Current constituents, revised macro data or adjusted histories may leak future information | Point-in-time universe and publication availability, delisted assets and immutable source digests |
| Strategy selection | Trying many assets, lookbacks, filters and cost assumptions inflates the selected result | Trial registry, multiple-testing diagnostics, untouched final holdout |

**Costs must be charged on changes in exposure**, not simply on bars or on gross return. For a declared cost rate c and exposure w_t, the engine's simple cost is:

$$
\\mathrm{cost}_t = c\\,|w_t-w_{t-1}|
$$

This makes a reversal from +1 to −1 twice the turnover of an entry from 0 to +1. The formula is a simplified linear cost model. It should not be described as a realistic fill unless spread, market impact, liquidity, commissions and instrument economics are separately modelled.

## 6. Research and validation protocol (proposed; not run)

### 6.1 Data admission

Require authorized, licensed, immutable market data with source identity, content digest, point-in-time availability, instrument identifiers, timestamp/time-zone/session calendar, frequency, price currency and unit, corporate-action policy, futures roll schedule, and exclusions. For equities, retain delisted names and point-in-time membership. For futures, record each contract, multiplier, first-notice/last-trade dates, roll trigger, outgoing close and incoming close. Do not treat back-adjusted price-level continuity as proof of tradable roll returns.

A candidate study should begin with a broad liquid universe and explicitly declared class boundaries (equity-index futures, rates/bonds, commodities, FX forwards/futures, or a separate equities/ETF sample). Do not pool instruments without documenting currency, session overlap, liquidity and contract economics. A source's current constituents must not be used as the historical universe.

### 6.2 Baselines and hypotheses

Pre-register hypotheses before opening the final holdout:

- **H0:** after declared costs and realistic trading constraints, the selected trend rule has no incremental net benefit over its benchmark.
- **H1 (directional persistence):** the signal has positive conditional next-period excess return relative to a matched no-signal baseline.
- **H2 (rule robustness):** performance and risk properties are not isolated to one exact fast/slow lookback pair.
- **H3 (diversification):** a cross-market aggregate has materially different exposures/correlation to a specified traditional portfolio than its individual market legs.
- **H4 (cost robustness):** the net result remains meaningful across a predeclared range of turnover cost assumptions and realistic execution stresses.

Baselines: cash/no-signal; instrument buy-and-hold or a matched unit exposure; simple 12-month time-series momentum; simple moving-average crossover; and a diversified equal-risk or equal-notional aggregation with all sizing assumptions declared. Do not choose a benchmark after examining the holdout.

### 6.3 Walk-forward splits and leakage controls

1. Freeze the source snapshot, license/use rights, universe history, data-availability timestamps, code revision, model version, protocol digest and all candidate trials.
2. Develop with chronological expanding or rolling folds. Train, tune and select only on observations preceding each validation/test block. Retain all candidates and failed folds.
3. Purge any training observations whose forward outcome horizon overlaps the validation/test start; apply an embargo at least as long as the longest label horizon and execution delay.
4. Keep an untouched final time segment for one declared final evaluation. Any reuse of that final segment must be recorded and requires a new protocol/version rather than silently re-labelling the same sample as pristine.
5. Perturb future observations and verify no earlier feature, signal, exposure or parameter choice changes. For rolling futures, include contract boundary and scale-invariance tests. Verify training-selected parameters are unchanged when test-period prices are perturbed.
6. Record all attempted assets, lookbacks, rule variants, regime filters, volatility estimators and cost levels. Use a multiple-testing / backtest-overfitting diagnostic as a supplement; it cannot repair look-ahead, survivorship or incorrect return accounting.

GeFi's [research-admission contract](research-admission.md) is the required route for any future study that fits or selects a model on data. It binds a versioned population snapshot and digest, point-in-time split, model/module bytes, protocol, registration, baseline, exclusions, retained attempts and a final ExperimentResult. A passing deterministic unit test is not research admission or project activation.

### 6.4 Metrics to publish, with definitions and denominators

**Signal behaviour:** observations, eligible instruments, warm-up bars, signal counts by direction, exposure distribution, signal changes, average holding duration, time-to-signal after a defined move, and missing-data/invalid-bar exclusions.

**Economic performance (only after an executable research policy exists):** gross/net return, benchmark excess, realised annualised volatility with the actual sampling calendar, Sharpe ratio with a stated risk-free convention, maximum drawdown, drawdown duration, turnover, cost decomposition, tail loss, average exposure, instrument contribution, capacity and confidence intervals. Separate in-sample, validation, untouched test, paper trading and actual account history.

**Robustness:** full fast/slow grid, rule and universe comparison, transaction cost curve, break-even cost, parameter-selection frequency, loss-fold share, distinct parameter selections, market/regime/asset-class slices, correlation and concentration, subperiod performance, and effect of roll policy.

**Statistical uncertainty:** use time-block or other dependence-aware intervals; observations across instruments and overlapping holding periods are not automatically independent. Report all candidate trials and the uncertainty around the estimate. A single Sharpe ratio without sample length, risk convention and interval is insufficient.

### 6.5 Acceptance gates

- **Mechanical correctness:** hand-calculated fixtures; valid/invalid inputs; warm-up boundaries; strict prior-only breakout channel; exact lag; cost proportional to absolute turnover; contract-roll continuity; future-bar perturbation; timestamp shift; walk-forward selection invariance; all losing folds retained.
- **Data integrity:** authorization, source provenance, stable IDs, point-in-time availability, immutable population digest, survivorship controls, adjustment/roll policy and complete exclusion logs.
- **Statistical evidence:** pre-registered primary target and baseline; untouched final time holdout; all attempts preserved; confidence intervals and selection-bias assessment; sufficient sample to distinguish effect from noise. Otherwise publish *inconclusive*.
- **Economic evidence:** positive incremental after-cost result relative to declared matched baselines, robust over a reasonable cost/stress grid and not dependent on a single lookback, asset or selected era. Passing criteria must be registered before the final test.
- **Operational authorization:** project registry/version, data access, result storage, monitoring, human interpretation and approved capability path. No production activation follows automatically from this document.

**Current disposition:** GF-M51 remains `not_run`. None of the statistical or economic gates above has been evaluated on authorized market data.

## 7. Product disclosure and recommended page treatment

The public model page should lead with a clear status notice: **Research signals · no market-data evaluation · no order execution**. Preserve the existing simulator only with an adjacent label that its equity curve is synthetic/hypothetical and not a GF-M51 measured result.

Do not display the generic “Realistic Sharpe 0.5–1.0” as if it were a result for this product. Even when a historical range appears in a strategy context, it must cite a precise external portfolio/sample and never be represented as GeFi's expected or observed Sharpe. Replace that metric with an explicit “GF-M51 market Sharpe: Not evaluated” or with method/status metrics that do not imply validated performance.

Recommended metric strip:
- **Experiment status:** Not run
- **Signal timing:** Closed bar + declared lag
- **Cost model:** Linear turnover sensitivity
- **Execution:** Subscriber-controlled; GeFi does not route orders

Keep the hypothetical-performance warning above the demo. Explain that trend-following can experience persistent whipsaw and drawdown, and that historical crisis results are conditional rather than protection. Make data, rule and cost assumptions accessible beside any future performance output.

## 8. Further implementation work (separately versioned)

1. Clarify the front-end volatility-target field. The current numerical engine supports unit exposures only; either remove/disable the UI field or implement a separately versioned lagged volatility-sizing contract with a declared estimator and exact tests. Do not imply the input is active.
2. Add explicit instrument/currency and price basis metadata, including bar calendar and return basis. For futures, preserve per-contract schedule and outgoing roll closes end to end.
3. Keep research equity accounting separate from executable simulation. A future execution study must define next executable entry, order size, exit policy, contract multipliers, fees, spread, impact, funding, borrow and limits.
4. Ensure demo labels distinguish synthetic illustration from engine-produced sample and from market-data evaluation; include provenance on every displayed statistic.
5. Keep `experimentStatus: not_run`, unsupported complete-workload assurance and `proof_required` refusal until the registered research workflow and owning integration gates have accepted evidence.

---

*This dossier is research documentation, not an investment recommendation, performance advertisement, personalized advice or authorization to execute trades. Past performance and historical research do not guarantee future results.*