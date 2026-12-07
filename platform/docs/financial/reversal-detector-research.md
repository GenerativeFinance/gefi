# GF-M54 — Reversal Detector: quantitative research and validation specification

**Research date:** 7 December 2026  
**Model:** [Reversal Detector](https://gefi.io/explore/models/reversal-detector) (GF-M54)  
**Code reviewed:** \`gefi_quant.reversal_detector\`, version \`reversal-detector-1.0.0\`  
**Evidence status:** Research specification and synthetic numerical conformance only. The full GF-M54 experiment is **not run**. No predictive accuracy, live-market utility, production readiness or investment performance is established.

## Executive assessment

A reversal detector tries to identify when an established price move is likely to stop and turn. It is an unusually difficult forecasting problem: a local peak or trough is easy to identify retrospectively, but a trader must act before the future bars that confirm the turning point exist. A useful model therefore needs to distinguish:

1. **Retrospective turning-point labelling** — where did a top or bottom eventually occur?
2. **Online detection** — what evidence was available at the decision time?
3. **Prediction** — how likely is a specified reversal event over a defined future horizon?
4. **Trading utility** — would acting on that probability have produced positive, risk-adjusted returns after executable costs?

These are different tasks and must not be collapsed into a single “accuracy” number.

**Current GF-M54 status:** the repository contains a bounded evaluation module. It creates future-confirmed labels, computes four contemporaneous price features, checks for feature leakage, purges overlapping train/test target windows, and evaluates caller-supplied direction/probability signals. It does **not** train or emit a reversal predictor. Regime names are caller-provided, not inferred. The retained reference study passed seven synthetic numerical test methods, but explicitly records \`experimentStatus: not_run\`. It is not an empirical market study.

**Product recommendation:** keep the model marked as a research specification / not runnable. Do not display an accuracy percentage, confidence gauge, live demo score, $199 subscription CTA, or claims that volume exhaustion, momentum divergence, climax patterns or regime fit are currently computed by the quant engine. Those concepts may be proposed as future features, but are not implemented in the reviewed GF-M54 module.

## 1. Define the event before choosing the model

A “reversal” is not a single universal label. It can mean a local extremum, a directional-change event, a statistically significant change in conditional return, a switch in latent regime, or a trade that reaches a take-profit before a stop. Each definition creates a different target and different apparent performance.

### 1.1 The current GF-M54 event label

The current implementation defines a confirmed top at bar \(i\) when:

- \(P_i\) is a strict new high versus the preceding \`priorBars\`;
- within the next \`horizonBars\`, a close reaches \(P_i(1-m)\), where \(m\) is \`minimumMove\`;
- no higher close occurs before that confirmation.

A bottom is defined symmetrically: a strict new low followed by a close at or above \(P_i(1+m)\), without a lower close first. The label stores the turning bar, the first confirmation bar and the target window \([i-\text{priorBars}, i+\text{horizonBars}]\).

This is a **future-confirmed event label**, not an observable signal at bar \(i\). The label only becomes knowable at its confirmation bar. Training and evaluation must preserve that distinction. A chart may mark the historical turning bar for interpretation, but it must never imply that the model knew the turn at that time.

### 1.2 Important target-design choices

A production research protocol must preregister:

- instrument universe, venue, session and bar frequency;
- top/bottom symmetry or separate directional models;
- minimum reversal size in return, volatility units or ticks;
- maximum confirmation horizon;
- whether a reversal must persist for a minimum duration;
- whether a competing higher high/lower low cancels the event;
- how gaps, limit moves, halts, overnight sessions and missing bars are treated;
- whether the target is a price event, a return distribution change, or an executable trade outcome.

A fixed percentage threshold is easy to explain but has different economic meaning across assets and volatility regimes. A volatility-scaled threshold such as \(m_t=k\sigma_t\sqrt{h}\) is a candidate alternative, provided \(\sigma_t\) is estimated only from information available at \(t\), and the rule is fixed before the holdout is examined. Directional-change research offers an event-time alternative in which observations are sampled when price moves cross a threshold rather than at fixed clock intervals.

## 2. What the existing implementation actually does

Source: [GF-M54 quant-engine module](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/gefi_quant/reversal_detector.py).

| Component | Implemented behaviour | Boundary |
|---|---|---|
| Event labels | Strict prior-window high/low, later threshold confirmation, cancellation by a more extreme close | Labels depend on future bars and are unavailable until confirmation |
| Features | Lookback return, distance from rolling high, distance from rolling low, change in half-window momentum | Price-only; no volume, OHLC candlestick, order-book, news or macro features |
| Leakage check | Recomputes features on a series truncated at each decision bar | Checks the implemented feature/decision-time separation; does not prove the entire research pipeline is leakage-free |
| Partitions | Chronological, non-overlapping partitions; purges training labels whose target windows overlap test windows; post-test embargo | Purging can leave very little training data; report the retained denominator |
| Signals | Accepts caller-supplied \`top\`/\`bottom\` direction and probability in [0,1], or null abstention | No model fitting, probability generation or signal selection is performed |
| Evaluation | Precision, recall, missed events, Brier score, base-rate Brier baseline, calibration bins, lead/lag, net-return arithmetic and drawdown, including regime slices | Results depend on caller signals, event definition, caller regime labels and simplified cost assumptions |
| Assurance | A \`proof_required\` request is blocked as unsupported | No complete-workload or production proof |

The four features are:

- \`lookbackReturn\`: \(P_t/P_{t-L}-1\);
- \`distanceFromHigh\`: \(P_t/\max(P_{t-L:t})-1\);
- \`distanceFromLow\`: \(P_t/\min(P_{t-L:t})-1\);
- \`momentumChange\`: recent half-window return less the earlier half-window return.

They are useful baseline descriptors, not a complete reversal representation. In particular, they do not calculate volume exhaustion, RSI/MACD divergence, candlestick climax, order-flow imbalance or an inferred market regime.

### 2.1 Repository evidence and the catalogue mismatch

The retained reference file, [reversal-detector-2026-12-04-observed.json](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/reference_studies/reversal-detector-2026-12-04-observed.json), reports:

- scope: \`public_synthetic_numerical_reference\`;
- status: \`passed\`;
- seven collected numerical test methods;
- four reference cases in the frozen study;
- \`experimentStatus: not_run\`.

The hand-worked case verifies that a top at bar 5 is confirmed at bar 9 and a bottom at bar 10 is confirmed at bar 13. It also checks purging, a supplied signal, a Brier calculation and a simple delayed trade return. Those are implementation conformance checks on a short synthetic price sequence. They are not out-of-sample predictive results.

The catalogue definition for GF-M54 currently says \`availability: planned\`, has empty input and output schemas, no capabilities, and \`initialExperimentStatus: not_run\`. The public page should follow that authoritative status.

There is also legacy material that should not be mistaken for validation: the old Jekyll page describes pattern drivers and a $199/month Pro price; the legacy leaderboard has a 0.39 accuracy value dated 14 August 2026; and a legacy dashboard contains a rising 0.31–0.39 series. None of these is supported by the current GF-M54 reference study as measured predictive accuracy. They should not be surfaced as current model results.

## 3. Research landscape: what the literature supports

The literature supports the proposition that turning points, short-horizon reversals and regime changes can be studied systematically. It does **not** establish one universally reliable reversal predictor. Results depend on asset, horizon, sampling frequency, target definition, transaction costs and validation design.

### 3.1 Directional-change event time

Adegboye and Kampouridis (2021) propose a machine-learning strategy based on directional-change events, combining classification and regression to estimate trend reversals. Their study evaluates 10-minute observations across 20 FX pairs over ten months, using 1,000 datasets and comparing with ten benchmarks. The event-based representation is relevant because a fixed clock can obscure the fact that market activity is uneven. It is a research result on the study's FX universe and period, not evidence that the same result transfers to equities, crypto or a GeFi implementation.

Their subsequent algorithmic-trading treatment explains an important label complication: a directional-change event may be followed by another opposite directional-change event rather than the expected overshoot. A model trained only on successful overshoots can silently learn from selectively observed outcomes. Classification of the event path and explicit handling of non-overshoot cases are therefore important.

Sources: [Adegboye & Kampouridis (2021), Expert Systems with Applications](https://doi.org/10.1016/j.eswa.2021.114645); [Algorithmic trading with directional changes (2022)](https://link.springer.com/article/10.1007/s10462-022-10307-0).

### 3.2 Online peak and trough detection

Bramante, Facchinetti and Zappa (2019) study online financial turning-point detection using hypothesis tests on changes between consecutive rolling-regression slopes. They apply the approach to the S&P 500 and subsector indices and compare an in-sample/out-of-sample procedure with a moving-average crossover benchmark. This supports testing slope-change statistics as an interpretable baseline. It does not remove the need to quantify false alarms, delay and net execution outcomes.

Source: [Online detection of financial time series peaks and troughs: A probability-based approach](https://doi.org/10.1002/sam.11411).

### 3.3 Deep learning and change-point detection

Wood, Roberts and Zohren (2022) combine an online change-point detection module with a deep momentum network using an LSTM. Their “slow momentum, fast reversion” design allows the strategy to react more quickly when market conditions change while avoiding overreaction to isolated price moves. Their historical backtest reports an improvement in Sharpe ratio from adding the change-point component. This is a useful architecture hypothesis: a reversal detector may be more valuable as a regime-aware overlay to a persistent trend model than as a standalone instruction to fade every move. The reported backtest is not a GeFi result and should not be copied into product performance claims.

Source: [Slow momentum with fast reversion: a trading strategy using deep learning and changepoint detection](https://doi.org/10.3905/jfds.2021.1.081) (Journal of Financial Data Science, 2022).

U et al. (2020) propose an LSTM reversal-point method with separate upward and downward feature sets, combining candlestick and technical indicators. It motivates asymmetric feature sets and directional evaluation rather than assuming that tops and bottoms have identical dynamics. It does not establish that adding an LSTM or technical indicators will improve a new model without a proper benchmark and holdout.

Source: [A new LSTM based reversal point prediction method using upward/downward reversal point feature sets](https://doi.org/10.1016/j.chaos.2019.109559).

### 3.4 Reversal is not the same as a regime change

Mustafa, Lin and Kakinaka (2022) use an ANN to detect changes in financial-market patterns over 2000–2021. Lleo, Ziemba and Li (2026) study changepoints in the cross-section of 21,596 US stocks over 1963–2022, across 30 model specifications, finding persistent breaks in the mean, variance and return distribution. These works support regime instability as a real modeling concern. A structural break in volatility or return distribution, however, does not automatically identify a local top or bottom or imply a profitable contrarian trade.

Sources: [Detecting market pattern changes: A machine learning approach (2022)](https://doi.org/10.1016/j.frl.2021.102621); [Changepoint detection in the cross-section of stock returns (2026)](https://doi.org/10.1007/s10479-026-07075-3).

## 4. Recommended model architecture

The recommended research design is a layered system. Each layer should be independently evaluated and can abstain.

### Layer A — data and market-state controls

Build a point-in-time market-data contract before fitting a predictive model. At minimum retain:

- exchange, instrument identifier, currency, tick size, multiplier and trading calendar;
- timestamp, timezone, session, bar-open/bar-close semantics and feed-received time;
- raw OHLCV, bid/ask and size where licensed and available;
- corporate actions, dividends, splits, symbol changes, delistings and futures roll mapping;
- missing, stale, halted, auction, limit-up/limit-down and outlier flags;
- data vendor, entitlement, snapshot identifier and immutable source hash.

Use adjusted prices for appropriate return analysis, but preserve raw executable prices for trade simulation. Avoid survivorship bias by including delisted instruments and historical universe membership. A signal timestamp must never consume a value published or received later.

### Layer B — transparent baseline detectors

Benchmark a small family before deep learning:

1. rolling regression slope-change tests;
2. moving-average trend plus reversal confirmation;
3. RSI or stochastic extreme with price confirmation (not as a standalone trade);
4. volatility-scaled directional-change events;
5. CUSUM / Page-Hinkley / Bayesian online change-point detection as a market-state alarm;
6. a simple logistic classifier using only lagged, point-in-time features.

A change-point detector should be evaluated as a state-change warning, not scored as though it predicts the exact local price extremum. Keep event labels and regime alarms distinct.

### Layer C — richer, explainable features

Only add features that have a documented hypothesis and timestamp provenance:

- multi-horizon returns, rolling slope, acceleration and distance from rolling extrema;
- realized volatility, range-based volatility and volatility-of-volatility;
- volume surprise relative to a same-time-of-day or same-session baseline;
- signed volume / order-flow imbalance only where the underlying feed supports it;
- divergence between price and an oscillator, with the exact pivot and confirmation timing defined;
- candle range/body/wick geometry and gap features;
- cross-asset, sector or index confirmation, using synchronized timestamps;
- macro/news event flags only at their actual public release time.

Do not use future-confirmed pivot points as contemporaneous features. Divergence logic is particularly prone to hidden look-ahead because the second pivot is often only identifiable after subsequent bars.

### Layer D — prediction and calibration

A reasonable progression is:

- logistic regression as the interpretable baseline;
- gradient-boosted trees for nonlinear tabular interactions;
- separate top and bottom heads or a shared model with direction-specific calibration;
- only then test sequence models such as LSTM/temporal convolution/transformer variants against the same frozen protocol.

Predict an explicit target such as “probability of a confirmed reversal of at least \(m\) within \(h\) bars, conditional on no invalidation first.” Report a probability and a calibrated interval or abstention state, not a generic confidence score. Calibrate on a temporally separate validation set (for example isotonic or Platt scaling), never on the final test set.

### Layer E — decision and execution boundary

A prediction is not an order. A separate policy layer may translate a probability into a watchlist or research alert, but any trading simulation must model:

- signal-to-order delay and next executable price;
- bid/ask crossing, fees, slippage, market impact and partial fills;
- short availability, borrow cost and financing where relevant;
- gaps, halts, price limits and overnight risk;
- position sizing, stop/exit policy, exposure and drawdown limits.

If expected edge does not clear conservative costs and uncertainty, the correct output is “no signal” or “insufficient evidence”. GeFi's model boundary should remain signals/research only; it should not imply order routing or custody.

## 5. Evaluation protocol required before any accuracy claim

### 5.1 Preregister the experiment

Freeze the target definition, asset universe, bar frequency, horizons, features, model families, hyperparameter search budget, threshold-selection procedure, costs, baselines, primary metrics and acceptance criteria before opening the final holdout. Record every tested variant. Repeatedly trying thresholds or feature combinations and reporting only the winner creates selection bias.

### 5.2 Use nested chronological validation

Use a rolling or expanding walk-forward design:

1. fit only on the past;
2. tune features and hyperparameters inside the training period;
3. calibrate probabilities on a later validation slice;
4. evaluate once on a strictly later outer test slice;
5. roll the origin forward and repeat;
6. preserve a final untouched period for the final model selection decision.

Because event labels span intervals, purge training examples whose target windows overlap test windows and apply a justified embargo. The current GF-M54 module implements a basic purge/embargo mechanism; the full protocol must also verify entity grouping, feature vintages, preprocessing fit boundaries and any nested selection.

### 5.3 Report event detection and probability quality separately

| Dimension | Required metrics | Why it matters |
|---|---|---|
| Event detection | Precision, recall, F1, PR-AUC, false alarms per instrument/time | Reversals are sparse; accuracy alone can be misleading |
| Probability quality | Brier score, log loss, reliability/calibration curve, calibration slope/intercept | A high score is useful only if probabilities mean what they say |
| Timing | Median and distribution of lead/lag, detection delay, missed events | Early false alarms and late confirmations have different costs |
| Economic utility | Net P&L, Sharpe/Sortino, drawdown, turnover, hit rate, payoff ratio, exposure | A classifier can be statistically useful but untradeable |
| Robustness | By asset, direction, volatility/trend regime, liquidity, year and event type | Aggregate averages can conceal failure pockets |
| Stability | Drift alarms, calibration decay, performance by rolling window | A reversal model can fail when the market regime changes |

Always include naive baselines (no signal, random signal at matched frequency, simple trend/mean-reversion rule) and the training-period base rate. Report confidence intervals and the full denominator behind every metric. For imbalanced labels, precision-recall analysis is generally more informative than headline accuracy.

### 5.4 Control costs and backtest selection bias

A signal that appears at the turning bar cannot generally be filled at that bar's closing price if the label requires future confirmation. The simulation must trade no earlier than the first executable time after the signal became available. Run conservative and stressed cost scenarios. Include spreads, commissions, slippage, market impact, borrow/funding, and missed/partial fills as applicable.

If many model variants, assets, thresholds or horizons are tried, report the search budget and a multiple-testing / backtest-overfitting assessment (for example probability of backtest overfitting / combinatorially symmetric cross-validation where its assumptions fit). Do not select a model by its best historical Sharpe alone. Harvey, Liu and Zhu show why conventional significance thresholds are inadequate after extensive factor mining.

Sources: [Bailey et al., The probability of backtest overfitting](https://doi.org/10.21314/jcf.2016.322); [Harvey, Liu & Zhu, … and the Cross-Section of Expected Returns](https://doi.org/10.1093/rfs/hhv059).

## 6. Main failure modes and mitigations

| Failure mode | Why it matters | Required mitigation |
|---|---|---|
| Look-ahead in pivot labels | Retrospective turning points are not knowable in real time | Separate event bar from confirmation bar; trade only after availability |
| Overlapping labels | Nearby events share future outcomes across folds | Purge target-window overlap; embargo; report effective sample size |
| Regime misclassification | A pullback in a strong trend resembles a top | Regime uncertainty and separate performance by regime; abstain when uncertain |
| Volatility scaling errors | Fixed thresholds mean different things across assets/regimes | Predeclare volatility estimator and threshold; stress parameter stability |
| Multiple testing | Repeated parameter search inflates apparent skill | Preregister; record all trials; adjust significance and estimate PBO |
| Survivorship / corporate actions | Historical universes and price series can be biased | Point-in-time membership, delisted names, action-adjusted research data |
| Microstructure noise | Bid/ask bounce and stale quotes create false extrema | Use executable side prices, sampling robustness and liquidity filters |
| Cost omission | Small apparent edges disappear after execution | Conservative cost model and net-of-cost reporting |
| Non-stationarity | Calibration and feature relationships decay | Walk-forward monitoring, drift detection, retraining gates and rollback |
| Human overreliance | A confidence number can be mistaken for certainty | Name the detected pattern, show uncertainty and counter-evidence, preserve human review |

## 7. Release gates and product-language guidance

GF-M54 should move through explicit gates. Passing a software test is not the same as passing a research test.

| Gate | Evidence required | Current status |
|---|---|---|
| G0 — numerical implementation | Deterministic labels, feature checks, validation and controlled error tests | Synthetic reference passed |
| G1 — data readiness | Licensed point-in-time OHLCV/quotes, corporate actions, survivorship-complete universe, lineage | Not evidenced |
| G2 — predictive experiment | Preregistered model training, chronological holdouts, calibrated probabilities and baseline comparisons | Not run |
| G3 — economic utility | Executable next-bar fills, realistic costs, net-of-cost performance and stress tests | Not run |
| G4 — robustness | By asset/regime/direction/time, uncertainty intervals, multiple-testing control, drift monitoring | Not run |
| G5 — product authorization | Independent review, API/output schema, operational controls, approved permitted use | Not authorized |

Until G2–G5 are evidenced, appropriate public language is:

> Reversal Detector is a research specification for studying confirmed market tops and bottoms. The current numerical prototype evaluates supplied signals against a declared event definition; it does not generate predictive signals. No real-market accuracy or investment performance has been established.

Avoid:
- “detects tops and bottoms accurately”;
- “confidence” or accuracy gauges without a validated model and calibration evidence;
- claiming volume exhaustion, divergence or climax detection is live;
- implying that a historical turning point was known at the time;
- implying a trade recommendation, guaranteed timing or automated execution.

## 8. Sources and further reading

1. Adegboye, A. & Kampouridis, M. (2021). [Machine learning classification and regression models for predicting directional changes trend reversal in FX markets](https://doi.org/10.1016/j.eswa.2021.114645). *Expert Systems with Applications*.
2. [Algorithmic trading with directional changes](https://link.springer.com/article/10.1007/s10462-022-10307-0) (2022). *Artificial Intelligence Review*.
3. Bramante, R., Facchinetti, S. & Zappa, D. (2019). [Online detection of financial time series peaks and troughs: A probability-based approach](https://doi.org/10.1002/sam.11411). *Statistical Analysis and Data Mining*, 12(5), 426–433.
4. Wood, K., Roberts, S. & Zohren, S. (2022). [Slow momentum with fast reversion: a trading strategy using deep learning and changepoint detection](https://doi.org/10.3905/jfds.2021.1.081). *The Journal of Financial Data Science*, 4(1), 111–129.
5. U, J. et al. (2020). [A new LSTM based reversal point prediction method using upward/downward reversal point feature sets](https://doi.org/10.1016/j.chaos.2019.109559). *Chaos, Solitons & Fractals*, 132, 109559.
6. Mustafa, A. A., Lin, C.-Y. & Kakinaka, M. (2022). [Detecting market pattern changes: A machine learning approach](https://doi.org/10.1016/j.frl.2021.102621). *Finance Research Letters*, 47(A), 102621.
7. Lleo, S., Ziemba, W. T. & Li, J. (2026). [Changepoint detection in the cross-section of stock returns](https://doi.org/10.1007/s10479-026-07075-3). *Annals of Operations Research*.
8. Bailey, D. H., Borwein, J. M., López de Prado, M. & Zhu, Q. J. (2017). [The probability of backtest overfitting](https://doi.org/10.21314/jcf.2016.322). *The Journal of Computational Finance*.
9. Harvey, C. R., Liu, Y. & Zhu, H. (2016). [… and the Cross-Section of Expected Returns](https://doi.org/10.1093/rfs/hhv059). *The Review of Financial Studies*, 29(1), 5–68.
10. GeFi source: [GF-M54 implementation](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/gefi_quant/reversal_detector.py), [synthetic reference receipt](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/reference_studies/reversal-detector-2026-12-04-observed.json), [model catalogue definition](https://github.com/GenerativeFinance/gefi/blob/main/platform/packages/schemas/src/domain/catalogue.v1.json), and [Session 07 engineering handoff](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/SESSION07-DIRECTIONAL-ARBITRAGE-HANDOFF.md).

---

**Bottom line:** GF-M54 has a useful foundation for leakage-aware evaluation of reversal signals, but the predictive model and empirical evidence are still missing. The next meaningful milestone is not a more impressive demo; it is a preregistered, point-in-time, multi-asset walk-forward experiment with calibrated probabilities and executable net-of-cost results.
