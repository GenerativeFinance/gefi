# Statistical Arbitrage Engine — research and implementation blueprint

**Target model:** `statistical-arbitrage-engine`  
**Repository baseline reviewed:** `GenerativeFinance/gefi`, canonical platform on `main`  
**Related implementation:** GF-M57 `gefi_quant.stat_arb`, version `stat-arb-1.0.0`  
**Status:** research and design handoff; no empirical performance claim and no execution authorization

## Executive summary

Statistical arbitrage is a family of systematic relative-value strategies, not a guarantee of riskless arbitrage. The central hypothesis is that a cross-sectionally hedged component of an asset's return or price temporarily departs from a stable relationship and subsequently mean-reverts. A practical engine must jointly solve four problems:

1. Define a point-in-time investable universe and align all observations to what was actually knowable at each decision timestamp.
2. Estimate common risk exposures and residual dynamics without fitting on future data or mistaking unstable relationships for stationary opportunities.
3. Convert forecasts into constrained long/short positions with explicit financing, borrow, liquidity, market impact and corporate-action accounting.
4. Evaluate the *entire research search process*, not just the winning parameterization, using nested walk-forward evaluation, dependence-aware inference and pre-registered acceptance criteria.

The existing GF-M57 slice already implements a bounded residual-reversal design: a single market-factor OLS residual, lag-1 residual autocorrelation screening, nested threshold selection, dollar-neutral/gross-one weights, delisting returns, borrow and turnover costs, plus Bonferroni and Benjamini–Hochberg universe comparisons. It is deliberately provisional and research-only. The handoff below extends that design into a complete institutional research agenda rather than restating it as a production-ready trading system.

## 1. What the model should do

### 1.1 Definition and scope

The engine should detect and rank relative-value opportunities across a declared asset universe. It may support:

- **Residual mean reversion:** regress asset returns on market, sector, style, macro or statistical factors; trade deviations in the idiosyncratic component.
- **Pairs and basket convergence:** estimate a hedge relationship between related instruments and trade the spread only while its relationship remains statistically and economically credible.
- **Cross-sectional relative value:** rank assets by residual dislocation and construct a diversified, factor-constrained long/short portfolio.
- **ETF/futures implementation:** use liquid instruments as hedges where instrument mappings, basis, roll and tracking error are modelled.
- **Optional regime-aware overlays:** reduce exposure or abstain when residual dynamics, factor loadings, correlation structure or liquidity change materially.

Out of scope for the core model: latency-sensitive exchange arbitrage, guaranteed convergence, market making, direct order routing, portfolio-level suitability decisions and claims that historical simulated performance will persist.

### 1.2 Outputs

A model run should produce auditable outputs, not only a scalar score:

- Candidate universe, exclusion reasons and point-in-time eligibility.
- Data cutoff, source identifiers, data revisions and corporate-action treatment.
- Factor specification, fit window, factor exposures, residual series and diagnostics.
- Candidate signals, signal age, expected holding horizon and invalidation conditions.
- Proposed weights, dollar/gross/net exposure, factor exposures, sector concentration, borrow and liquidity usage.
- Gross and net return attribution, transaction-cost assumptions, turnover and capacity diagnostics.
- Out-of-sample fold results, benchmark comparisons, uncertainty intervals and multiple-testing diagnostics.
- Explicit status and limitations; missing or unsupported inputs must result in abstention/blocked computation, never silent fallback.

## 2. Quantitative foundations

### 2.1 Return and factor model

For asset i and decision time t, model an excess return as:

```
r(i,t) - r(f,t) = alpha(i) + beta(i)' * F(t) + epsilon(i,t)
```

where F(t) is a vector of observable common factors and epsilon(i,t) is the asset-specific residual. Factor choices must be declared before evaluation. Candidate factors include broad market, sector/industry, country, size, value, momentum, quality, volatility, rates, credit and currency factors, subject to instrument and universe coverage.

A PCA factor model can estimate latent common components, but factor count, scaling, covariance estimation and rotation are fitted on the training segment only. Sector ETF regression is more interpretable but depends on point-in-time sector classifications and tradable hedge proxies. The model should support a declared factor set rather than automatically selecting whichever factorization maximizes holdout return.

Residuals are not automatically stationary, independent, or tradable. Diagnostics must cover autocorrelation, heteroskedasticity, tails, structural breaks, factor instability, missingness and residual cross-correlation. Report both statistical estimates and data coverage.

### 2.2 Mean-reversion dynamics

A useful first diagnostic is the discrete AR(1) approximation:

```
epsilon(t) = c + phi * epsilon(t-1) + eta(t)
```

For a stable mean-reverting process, the estimated phi should be less than one in magnitude. When 0 < phi < 1, an approximate half-life in sampling periods is:

```
half_life = -ln(2) / ln(phi)
```

This approximation is not meaningful for phi outside (0,1), irregular sampling, strong jumps, time-varying parameters or a process that is not adequately described by AR(1). In continuous time, an Ornstein–Uhlenbeck model can be expressed as dX = kappa(mu-X)dt + sigma dW, with half-life ln(2)/kappa for kappa > 0. Parameter uncertainty and regime stability matter as much as the point estimate.

Use a consistent definition of the signal. A standardized residual score could be:

```
z(i,t) = (epsilon(i,t) - rolling_mean(i,t)) / rolling_scale(i,t)
```

Entry and exit rules (including hysteresis, stop conditions, max holding period and stale-signal expiry) must be chosen inside training/validation data and then frozen for each test fold. Thresholds must not be optimized on the final holdout.

### 2.3 Pairs and cointegration are related, not interchangeable

Correlation of price levels is not evidence of cointegration. A pairs workflow should:

1. Screen candidate pairs using economic/sector relationships and point-in-time observations.
2. Fit the hedge ratio only on formation/training data.
3. Test the residual/spread for a unit root using a specified procedure and critical values appropriate to its deterministic terms and sample size.
4. Account for the effect of testing many pairs and selecting the best-looking ones.
5. Freeze hedge ratio and entry/exit parameters for the subsequent test period, or explicitly model a causal re-estimation policy.
6. Monitor hedge-ratio instability, spread variance, structural breaks, borrow availability and liquidity.
7. Refit only according to a predeclared schedule; do not change parameters retrospectively.

Engle–Granger is a two-step residual-based test; Johansen provides a system approach where multiple cointegrating relationships may exist. Neither test establishes that a trade is profitable after execution costs or that a relationship will persist.

### 2.4 Portfolio construction

A basic dollar-neutral portfolio satisfies:

```
sum_i w(i,t) = 0
sum_i abs(w(i,t)) = gross_exposure_target
```

These constraints do not imply beta-, sector-, currency- or factor-neutrality. An institutional optimizer should solve a constrained objective such as:

```
maximize: expected_alpha' * w
          - lambda_risk * w' * Sigma * w
          - estimated_transaction_cost(w - w_previous)
          - borrow_and_funding_cost(w)
subject to:
          net, gross, position, factor, sector, country and issuer limits
          liquidity/participation constraints
          borrow availability and locate constraints
          turnover and concentration limits
```

The covariance matrix Sigma must be estimated from training information only, regularized and checked for positive semi-definiteness. Portfolio weights should be stable under reasonable parameter perturbations. If constraints are infeasible, the engine should return a structured infeasible/abstain status rather than silently relaxing limits.

## 3. Data integrity and point-in-time controls

### 3.1 Universe and security identity

Use a security master with stable instrument identifiers and effective-dated mappings. Ticker symbols are not stable identifiers. The backtest must retain securities that later delist, merge, go bankrupt or become untradeable. Every historical membership record needs both valid-time and system/publication-time semantics.

Required fields for an equity universe include listing/delisting dates, exchange, currency, country, sector classification history, corporate-action events, trading calendar, price/volume, shares or market capitalization when used, borrow/locate state and tradability flags. For other asset classes, equivalent lifecycle and contract metadata are required.

### 3.2 Timestamp policy

Every input record should distinguish:
- event/effective timestamp;
- publication or vendor-availability timestamp;
- ingestion timestamp;
- revision/version timestamp;
- timezone and market calendar.

At decision time t, only records whose availability time is no later than the declared cutoff are admissible. A correction published later must not alter a historical signal. Store both the originally observed value and subsequent revisions. Define deterministic policies for late prints, stale quotes, holidays, halts, auction prices and asynchronous cross-market closes.

### 3.3 Corporate actions and delistings

Document split, dividend, distribution, spin-off, merger-consideration, symbol-change and delisting treatments. Distinguish total-return data used for signal modelling from executable price and cash-flow data used for P&L. A delisted instrument must be closed using a defensible, sourced settlement/delisting return or the run must be explicitly incomplete; dropping it is not acceptable. Avoid double counting dividends if total-return prices already include them.

### 3.4 Missing and stale observations

Missing data must never be silently forward-filled across a decision boundary. Each field needs a declared policy: reject, abstain, bounded carry-forward with a maximum age, or model-specific treatment. Report coverage by date, instrument, factor and test fold. A missing return during an open position is not a zero return.

## 4. Backtesting design

### 4.1 Nested walk-forward protocol

For every outer fold:

1. Freeze a chronological training range and a strictly later test range.
2. Fit factor loadings, residual scaling, mean-reversion parameters and risk estimates on training only.
3. Use an inner chronological validation range contained entirely inside training to choose model hyperparameters.
4. Purge overlapping label/holding-period windows between train and validation/test where applicable; apply an embargo where temporal dependence makes adjacent samples unsafe.
5. Record candidate count, search space, selection rule and all attempted configurations.
6. Freeze model version and parameters for the outer test. Any scheduled refit must use only information available at that refit timestamp.
7. Aggregate non-overlapping test results without using the test set to revise the strategy.

A single train/test split or random cross-validation is insufficient for a path-dependent time-series strategy.

### 4.2 Execution-aware P&L

The simulator should distinguish signal time, order decision time, order arrival time, fill time and mark time. At minimum model:
- Bid/ask spread and side-specific execution.
- Fees, commissions, exchange levies and rebates where supported.
- Market impact/slippage, participation limits and partial fills.
- Borrow availability, borrow fees, recalls, locate rejections and short-sale restrictions.
- Financing, cash collateral, margin and currency funding.
- Corporate-action cash flows, dividends paid/received and settlement.
- Rebalance timing, turnover, failed/expired orders and residual inventory.
- Position-level limits, portfolio limits and liquidity stress.

A cost model must be calibrated or labelled as a scenario assumption. Do not label displayed touch liquidity as guaranteed executable volume. Capacity should be reported as sensitivity to participation, spread, impact and borrow assumptions, not as a single unsupported number.

### 4.3 Baselines and controls

At a minimum compare net-of-cost results with:
- Zero-return/no-position baseline.
- Market and relevant sector exposure baselines.
- A simple equal-weight residual-reversal portfolio.
- A non-optimized parameter baseline.
- A matched gross/net exposure portfolio without the signal.
- The existing strategy with and without factor/mean-reversion screening.

The comparison must use identical dates, universe, cost assumptions, point-in-time data and execution rules.

## 5. Statistical inference and research-selection controls

### 5.1 Dependence-aware inference

Returns and strategy trials are commonly non-normal and serially dependent. Report:
- Arithmetic and geometric return, volatility, Sharpe and downside metrics with explicit annualization convention.
- Maximum drawdown and duration, tail quantiles, skewness and kurtosis.
- Turnover, exposure, concentration, borrow usage, capacity and cost attribution.
- Fold- and regime-level performance, not only pooled averages.
- Confidence intervals using an appropriate block/bootstrap or dependence-aware method.
- HAC/Newey–West standard errors for suitable regression summaries, with bandwidth policy stated.

Do not treat bars or overlapping trades as independent observations. Where samples are short, state that inference is underpowered.

### 5.2 Multiple hypotheses and data snooping

The research log must count *all* attempted universes, factor sets, lookbacks, thresholds, stop rules, cost settings and strategy variants, including failed runs. Use a correction appropriate to the question:
- Bonferroni for conservative family-wise control;
- Benjamini–Hochberg for a declared false-discovery-rate family;
- Deflated Sharpe Ratio to address selection bias and non-normal returns, with the number/effective dependence of trials documented;
- White Reality Check or Hansen Superior Predictive Ability bootstrap when comparing a searched family of strategies against a benchmark;
- pre-registered hypotheses and an untouched final holdout.

No one correction solves all forms of selection bias. Report raw and adjusted results and specify the family of tests to which each correction applies.

### 5.3 Regime and stress analysis

Predefine regime labels using information observable at the time: volatility, trend, liquidity, correlations, funding conditions and market stress. Evaluate performance in each declared regime and during abrupt correlation increases, crowded unwinds, liquidity squeezes, spread widening, volatility shocks, trading halts and market gaps. Do not infer regime thresholds using the outer test return.

The 2007 quant-fund unwind literature is an important reminder that market-neutral and convergence books can suffer from common deleveraging and liquidity shocks. Market neutrality is not protection against liquidity, basis, crowding or financing risk.

## 6. Recommended architecture for GeFi

The repository identifies `platform/` as canonical, `platform/services/quant-engine` as the Python quantitative prototype and shared contracts/results as separate platform gates. New product screens belong in `platform/apps/web`; the legacy Jekyll site is deprecated for new product work.

Recommended logical stages:

1. **Point-in-time data adapter:** vendor-neutral normalized bars, fundamentals/classifications, corporate actions, security master, borrow and market data snapshots.
2. **Universe builder:** effective-dated membership, tradability and exclusion-reason ledger.
3. **Feature/factor engine:** causal return construction, factor returns, rolling loadings and residuals.
4. **Diagnostics service:** stationarity/mean-reversion, structural-break, residual-correlation and model-stability checks.
5. **Signal engine:** residual score, decay/half-life estimate, confidence/uncertainty and explicit abstention.
6. **Portfolio optimizer:** risk, factor and operational constraints; explainable weights and infeasibility.
7. **Execution simulator:** order timing, fills, spread, impact, borrow, funding and corporate actions.
8. **Evaluation harness:** nested walk-forward, baselines, multiple-testing correction, stress/regime reports.
9. **Evidence and lifecycle:** immutable configuration/data/code digests, logs, reproducible study receipts, review and approval state.

Each stage should have a versioned input/output contract. A model result must identify source data and availability cutoffs, code and configuration digests, model version, fold plan, assumptions, execution policy and limitations. A result envelope or catalogue entry should not imply that the full experiment has run or that the model is deployable.

### Suggested module decomposition

| Module | Responsibility |
|---|---|
| `universe.py` | Point-in-time constituents, instrument identity, lifecycle and tradability |
| `factors.py` | Factor data, model fit, PCA/sector exposures and residuals |
| `residual_diagnostics.py` | AR/OU estimates, half-life, break and stability diagnostics |
| `pairs_diagnostics.py` | Pair candidate generation and cointegration diagnostics |
| `signals.py` | Causal signal generation, hysteresis and abstention |
| `portfolio.py` | Constrained weights, exposure and capacity checks |
| `execution.py` | Delayed fills, fees, spread, impact, borrow and funding |
| `evaluation.py` | Nested folds, benchmarks, inference and multiple-testing ledger |
| `reporting.py` | Reproducible result summaries and attribution |

This is a proposed decomposition, not a claim that these modules already exist. Reuse existing common helpers where their contracts and limitations fit; avoid a second competing model schema before the shared contracts are finalized.

## 7. Review of existing GF-M57 slice

The current producer is valuable as a bounded numerical starting point:
- Single market-return factor with OLS loadings fit only on the fold training window.
- Standardized trailing residual-sum signal.
- Threshold selection on an inner validation segment.
- Dollar-neutral, gross-normalized weights.
- Turnover and borrow costs, plus caller-supplied delisting returns.
- None/Bonferroni/BH candidate universes.
- Test ranges strictly after training and deterministic sorted iteration in simulation.

Important gaps to close before broader empirical use:

1. **Universe point-in-time integrity is caller-trusted.** The producer accepts a supplied list and does not itself establish historical membership, publication-time availability, stable instrument identity or delisting-price provenance.
2. **Factor risk is narrow.** One market factor leaves sector, style, currency and other systematic exposures. Dollar-neutral weights can retain substantial beta and factor risk.
3. **Residual inference is approximate.** The current lag-1 autocorrelation p-value uses a normal approximation, not an explicit small-sample or heteroskedasticity/autocorrelation robust test. Multiple testing over the screened names must include dependence and the full discovery process.
4. **Model stability is not fully tested.** Add rolling beta/residual-scale stability, break diagnostics, minimum sample rules and explicit regime/abstention controls.
5. **Execution is simplified.** A single proportional turnover cost and borrow rate do not model bid/ask, nonlinear impact, volume participation, borrow recalls, funding, partial fills or order delay.
6. **Portfolio risk constraints are incomplete.** Gross-one and dollar-neutral identities do not control sector, issuer, liquidity, factor, currency or tail concentration.
7. **Parameter selection and experiment accounting need expansion.** Threshold tuning is nested, but the full set of attempted model variants and data-search trials needs an immutable research ledger; a final holdout must remain untouched.
8. **Results remain provisional.** The module reports `computed_provisional`, `research_replay_only_not_execution`, `experimentStatus: not_run` metadata and unsupported complete-workload proof. Numerical conformance is not evidence of return predictability or investment merit.

The existing handoff documents synthetic reference studies and tests; those tests must not be described as a live-market backtest or registered empirical evaluation.

## 8. Implementation roadmap and release gates

### Phase A — data and contract hardening
- Specify instrument, price, return, factor, membership, corporate-action, borrow and timestamp schemas.
- Enforce point-in-time publication cutoffs and data revision immutability.
- Add explicit stale/missing/late-data statuses and source provenance.
- Bind the producer to the platform's shared contracts/result envelope only through the owning contract workstream.

**Exit gate:** deterministic replay; future-revision perturbation cannot change an earlier signal; delisted and removed constituents remain represented.

### Phase B — model robustness
- Add multi-factor and sector-neutral residual specifications.
- Add AR/OU estimation with uncertainty and valid half-life domain checks.
- Add structural-break, beta stability and residual cross-correlation diagnostics.
- Add pairs/cointegration as a separate optional methodology, not an implicit fallback.
- Add portfolio constraints and sensitivity analysis.

**Exit gate:** independent hand-calculated references; causal perturbation tests; explicit abstention for unstable or underpowered candidates.

### Phase C — execution realism
- Add event-time order simulation with bid/ask, latency, partial fills and impact.
- Add instrument-level borrow, financing, corporate actions and settlement.
- Add capacity curves and stress assumptions with provenance.

**Exit gate:** cash/position/P&L reconciliation, no impossible fills, no negative borrow inventory without explicit locate, and invariant-preserving replay.

### Phase D — empirical evaluation
- Pre-register hypotheses, universe, data sources, cutoff, folds, benchmarks, costs, search family and acceptance criteria.
- Run nested walk-forward only on permitted, licensed data.
- Preserve all trials and failures; compute dependence-aware uncertainty and appropriate multiple-testing corrections.
- Hold final test periods out from all model and threshold revisions.

**Exit gate:** independent reproducibility, review of data rights and assumptions, robustness across regimes and realistic net-of-cost performance. Thresholds must be selected and justified before the study, not invented after seeing results.

### Phase E — deployment approval (separate from research)
- Complete model risk, operational risk, legal/data-rights, short-sale and market-access reviews.
- Add monitoring for live data quality, signal drift, exposure, borrow, fill slippage, drawdown and kill-switch triggers.
- Require explicit human authorization and broker/venue controls before any real order flow.
- Do not expose execution controls in a demo catalogue as if they were connected to a real venue.

**Exit gate:** production capability is explicitly implemented, independently tested and approved. No current research artifact itself passes this gate.

## 9. Minimum test matrix

| Area | Required adversarial/reference test |
|---|---|
| Point-in-time data | A post-cutoff revision is invisible; future constituent membership cannot enter the historical universe |
| Survivorship | Delisted/bankrupt securities remain and settle under declared delisting treatment |
| Factor fitting | Perturbing test-period returns leaves training factor parameters unchanged |
| Residual signal | Perturbing future bars cannot alter prior residual z-scores or signals |
| Half-life | Stable AR(1) references; reject invalid phi domains and unstable/short samples |
| Pair tests | No level-correlation shortcut; hedge ratio is training-only; critical-value/lag specification is explicit |
| Multiple testing | Known hand examples for Bonferroni/BH; all tested variants counted; deterministic ties |
| Portfolio | Net/gross, factor, sector, concentration and position limits; infeasible constraints abstain |
| Execution | Side-aware spread, partial fills, delayed orders, participation cap, borrow recall, costs and funding |
| Accounting | Cash, inventory, fees, borrow, dividends and realised/unrealised P&L reconcile |
| Evaluation | Chronological folds, purging/embargo where needed, untouched holdout, regime attribution |
| Reproducibility | Same data/config/code digests reproduce identical outputs within declared numeric tolerance |

## 10. Marketplace and user-facing disclosure

Suggested model positioning:

**Statistical Arbitrage Engine**  
*Research analytics for cross-sectional residual mean reversion, relative-value screening and market-neutral portfolio construction.*

Suggested categories: Trading Strategies; Quantitative Finance; Portfolio Management; Risk Assessment.

The listing should explain:
- Supported universe and asset classes.
- Data frequency and required data vendors.
- Method family selected (factor residuals, pairs/cointegration, or both as separately declared modes).
- Historical period and point-in-time coverage actually evaluated.
- Gross and net metrics, cost assumptions and benchmarks.
- Number of strategies/hyperparameter trials and correction method.
- Liquidity, borrow and capacity limits.
- Current lifecycle status (research, paper simulation, approved deployment).
- Explicit warning that statistical arbitrage is exposed to model, liquidity, crowding, basis, financing, short-sale and regime-change risks.

Do not publish illustrative returns, hit rates, accuracy or Sharpe values as product facts unless they are traceable to an independently reproducible, permitted-data study with a defined evaluation period and methodology.

## 11. Research references

1. **Avellaneda, M. & Lee, J.-H. (2010).** “Statistical Arbitrage in the U.S. Equities Market.” *Quantitative Finance*, 10(7), 761–782. DOI: [10.1080/14697680903124632](https://doi.org/10.1080/14697680903124632). Studies PCA- and sector-ETF-based residual mean-reversion strategies and discusses performance degradation and liquidity-cycle sensitivity. [NYU Courant abstract](https://courant.nyu.edu/ams/abstracts/avellaneda.html).
2. **Krauss, C. (2016).** “Statistical Arbitrage Pairs Trading Strategies: Review and Outlook.” *Journal of Economic Surveys*, 31(2), 513–545. DOI: [10.1111/joes.12153](https://doi.org/10.1111/joes.12153). Reviews distance, cointegration, time-series, stochastic-control and other approaches, including market frictions.
3. **Engle, R. F. & Granger, C. W. J. (1987).** “Co-integration and Error Correction: Representation, Estimation, and Testing.” *Econometrica*, 55(2), 251–276. DOI: [10.2307/1913236](https://doi.org/10.2307/1913236). Foundational residual-based cointegration framework.
4. **Johansen, S. (1988).** “Statistical Analysis of Cointegration Vectors.” *Journal of Economic Dynamics and Control*, 12(2–3), 231–254. DOI: [10.1016/0165-1889(88)90041-3](https://doi.org/10.1016/0165-1889(88)90041-3). System estimation and testing of cointegrating rank.
5. **Newey, W. K. & West, K. D. (1987).** “A Simple, Positive Semi-Definite, Heteroskedasticity and Autocorrelation Consistent Covariance Matrix.” *Econometrica*, 55(3), 703–708. DOI: [10.2307/1913610](https://doi.org/10.2307/1913610). HAC covariance estimation; bandwidth and sample assumptions still need to be specified.
6. **Sullivan, R., Timmermann, A. & White, H. (1999).** “Data-Snooping, Technical Trading Rule Performance, and the Bootstrap.” *Journal of Finance*, 54(5), 1647–1691. DOI: [10.1111/0022-1082.00163](https://doi.org/10.1111/0022-1082.00163). Evaluates performance while accounting for the broader searched rule universe.
7. **Bailey, D. H. & López de Prado, M. (2014).** “The Deflated Sharpe Ratio: Correcting for Selection Bias, Backtest Overfitting and Non-Normality.” *Journal of Portfolio Management*, 40(5), 94–107. DOI: [10.3905/jpm.2014.40.5.094](https://doi.org/10.3905/jpm.2014.40.5.094). Adjusts Sharpe inference for selection and non-normal return distributions.
8. **Harvey, C. R., Liu, Y. & Zhu, H. (2016).** “...and the Cross-Section of Expected Returns.” *Review of Financial Studies*, 29(1), 5–68. DOI: [10.1093/rfs/hhv059](https://doi.org/10.1093/rfs/hhv059). Explains why the extensive search across return predictors requires higher significance hurdles and multiple-testing awareness.
9. **Khandani, A. E. & Lo, A. W. (2007).** “What Happened to the Quants in August 2007?” Working paper. Discusses crowded quantitative equity strategies and liquidity-driven deleveraging. [MIT working paper page](https://web.mit.edu/Alo/www/Papers/august07.html).

## 12. Repository-specific references and non-claims

- Canonical platform and service ownership: [platform/README.md](../../README.md).
- Existing model implementation: [gefi_quant/stat_arb.py](gefi_quant/stat_arb.py).
- Existing relative-value implementation and lifecycle notes: [RELATIVE-VALUE-TRADING-HANDOFF.md](RELATIVE-VALUE-TRADING-HANDOFF.md).
- Existing model catalogue page supplied for this research: [Statistical Arbitrage Engine](https://gefi.io/explore/models/statistical-arbitrage-engine).

This handoff is a research specification. It does not modify GF-M57, register a new shared model contract, add an API/UI integration, run an empirical market-data experiment, prove any workload, or authorize execution. All empirical claims and deployment capabilities remain unestablished until the relevant repository owners complete the gates above.
