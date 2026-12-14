# Value & Low-Volatility Screener — Research Specification

**Model:** Value & Low-Volatility Screener  
**Slug:** value-low-vol-screener  
**GeFi experiment:** GF-M69  
**Category:** Trading / Factor  
**Research status:** Design and literature review; no empirical study is claimed as run  
**Prepared:** 2026-12-08

## Executive summary

The Value & Low-Volatility Screener is a point-in-time, cross-sectional **research screen** that ranks listed equities independently on (1) accounting value, primarily book-to-price, and (2) realised or implied volatility. Its defining output is not a single blended alpha score: it is the joint view of two rankings, with explicit agreement and disagreement states.

The central research question is whether a security is both inexpensive on a defensible accounting basis and comparatively stable on a clearly specified risk measure. Agreement between the two dimensions is a useful screening condition, not proof of mispricing, safety, or future outperformance. A cheap/high-volatility company may be distressed; a low-volatility company may be expensive, crowded, rate-sensitive, or concentrated in defensive sectors.

The existing model page already specifies book-to-price, realised/implied volatility, an agreement overlay, restatement monitoring, quarterly fundamental refresh, and signals-only usage. This document turns those commitments into an auditable research and implementation contract.

**Recommended core design:** maintain two independent, directionally consistent percentile ranks; expose the two ranks and their raw inputs; classify the cross-product into agreement/disagreement quadrants; make any composite rank optional and transparent; use point-in-time financial statement vintages and point-in-time universe membership; lag the accounting signal until the information was public; and evaluate returns only after each formation date.

No performance claim is made. No Sharpe ratio, hit rate, return premium, or predictive accuracy is implied by this specification.

## 1. Product scope and intended use

### In scope

- Equity universes selected by the subscriber: US large-cap, US small-cap, EU equities, and UK equities, as already shown in the model demo.
- Book-to-price as the primary value signal.
- Realised volatility as the default low-volatility measure, with implied volatility as an explicitly distinct alternative where a reliable options dataset and coverage policy exist.
- Independent factor ranks, agreement/disagreement classification, coverage and data-quality reporting.
- Point-in-time screening and research diagnostics.
- Quarterly fundamental-data refresh, with market-risk fields updated on their own market-data cadence if a production data source supports it.
- Signals for the subscriber's own decision-making and execution.

### Out of scope

- Order placement, routing, execution, custody, or client-asset handling.
- A portfolio optimiser or a minimum-variance index replication engine.
- A claim that low volatility means low drawdown, low downside risk, or low total risk in all regimes.
- A claim that high book-to-price is automatically cheap after accounting quality, sector, and distress are considered.
- Automated investment advice, personalised suitability determinations, or guaranteed returns.
- A predictive model or an empirical finding until a preregistered, point-in-time, out-of-sample study has been completed.

This is consistent with the existing model-page notice: signals only; GeFi does not place orders, route orders, or hold client assets.

## 2. Research foundations

### 2.1 Value: book-to-price and book-to-market

The primary value metric is:

\[
BP_{i,t} = \frac{BE_{i,t}^{\mathrm{available\ at\ }t}}{ME_{i,t}}
\]

where:

- \(BE\) is common shareholders' book equity, using a documented accounting-data definition and the latest eligible point-in-time filing;
- \(ME\) is market equity at the signal timestamp, using a consistent price and shares-outstanding convention;
- all fields are aligned to the same security, share class, currency, and corporate-action treatment.

A higher positive book-to-price ratio indicates more book equity per unit of market equity. It is a valuation proxy, not intrinsic value and not an expected-return forecast.

Fama and French's five-factor asset-pricing paper describes book-to-market as related to average returns, while explicitly calling it a noisy proxy because market prices also reflect expectations about earnings and investment. It further argues profitability and investment contain information beyond book-to-market. Accordingly, GeFi should not describe book-to-price as a complete valuation or quality test. Profitability, leverage, earnings quality, and distress checks are useful context and should be shown as supplementary diagnostics in a future extension, not silently blended into the core value score.

Recommended treatment:
- Exclude negative or non-meaningful book equity from the positive-book-to-price ranking and report the exclusion reason. Do not transform negative book equity into an apparently attractive high value score.
- Keep banks, insurers, REITs, and other accounting-specialist sectors either in separate peer groups or clearly labeled universes. Their balance sheets and book-equity economics are not directly comparable with industrial companies.
- Flag extreme ratios, near-zero denominators, stale statements, major acquisitions, unusual intangible assets, and likely impairment effects.
- Offer sector-relative ranks as a separate view from global ranks; do not make sector neutrality implicit.
- Retain the raw book equity, market equity, ratio, filing date, publication date, fiscal period end, data-vendor identifier, and data vintage.

### 2.2 Low volatility: distinguish the risk concepts

The core screener's volatility field is a security-level measure. It must not be described as the same thing as a minimum-variance portfolio.

A basic realised-volatility estimator uses daily total returns:

\[
\sigma_{i,t}^{(N)} =
\sqrt{252}\;\operatorname{sd}(r_{i,t-N+1},\ldots,r_{i,t})
\]

This convention annualises the sample standard deviation of daily returns over a stated trailing window. GeFi must record the window length, return frequency, annualisation factor, price-adjustment policy, and data cutoff. A 252-trading-day window is a reasonable baseline candidate for a one-year realised measure; 63- and 126-day windows may be diagnostic alternatives, but the shipped configuration should not silently switch among them.

The low-volatility anomaly literature often studies realised volatility, beta, idiosyncratic volatility, or related low-risk proxies. These are not interchangeable:
- **Total realised volatility** is dispersion of total returns.
- **Market beta** is systematic sensitivity to a benchmark.
- **Idiosyncratic volatility** is residual volatility after a specified factor model.
- **Implied volatility** is an option-market, risk-neutral forward-looking quantity, affected by option supply/demand, skew, term structure, liquidity, and model assumptions.
- **Minimum variance** is a portfolio optimisation objective using a covariance matrix and constraints, not a per-security sort.

The model's existing select field says “Realised” or “Implied”. The page must identify this exact choice in each output and avoid mixing the two into one undocumented field. Realised is recommended as the default because it has broader equity-universe coverage and a more direct historical-return interpretation. Implied volatility should only be enabled where options data meet defined liquidity, tenor, quote-quality, and coverage requirements.

### 2.3 Why a dual-anomaly view is useful — and what it cannot prove

The low-risk and value effects have extensive but nuanced literatures. Frazzini and Pedersen's “Betting Against Beta” documents evidence across equity and other asset markets consistent with leverage constraints bidding up high-beta assets. Asness, Frazzini, Gormsen, and Pedersen's “Betting Against Correlation” examines competing explanations for the low-risk effect and tests correlation- and lottery-demand channels. These studies motivate investigation; they do not guarantee an exploitable premium in any particular universe, sample, or implementation.

Value and momentum have been studied jointly across markets and asset classes. The documented negative correlation between value and momentum returns in that research is a reminder that factors interact and diversify differently across regimes. This screener deliberately does not silently introduce momentum as a third factor. A future optional context panel can show momentum or quality, but the base product remains a two-anomaly screener.

The combination is best understood as a **diagnostic map**:

| Value rank | Low-vol rank | Interpretation for review |
|---|---|---|
| Strong | Strong | Joint candidate; still inspect fundamentals, liquidity, concentration, and regime |
| Strong | Weak | Cheap but unstable; distress, leverage, cyclicality, or event risk may explain cheapness |
| Weak | Strong | Stable but expensive; defensive-sector or duration/crowding exposure may dominate |
| Weak | Weak | Neither screen supports prioritisation under the configured definitions |

This quadrant map avoids the false precision of treating a blended score as a probability. The overlap set may be small and unstable; its breadth, sector mix, and turnover should be reported.

## 3. Signal construction

### 3.1 Data contract and as-of semantics

Each screen run must accept an explicit `asOfDate` (and ideally a timestamp and timezone in the production API), universe snapshot, and data-vintage identifiers.

For an observation to enter the screen:
1. The security must belong to the point-in-time universe at the as-of date.
2. The observation must have been publicly published and available no later than the as-of date, after applying a conservative publication/ingestion lag.
3. Its period end must not be later than its publication date.
4. The observation must satisfy maximum-age and source-quality requirements.
5. A later restatement, corrected filing, or subsequent data-vendor adjustment must not rewrite the earlier historical screen.

The existing GF-M67 producer already applies an as-of cutoff to caller-declared publication dates, excludes later observations, counts look-ahead and stale observations, performs winsorisation and population z-scoring, and records source identity as caller-declared rather than registry-verified. GF-M69 should compose or adapt that proven ranking discipline, but must not imply that caller-declared dates establish independent source authenticity.

### 3.2 Book-to-price rank

Recommended baseline:
- Raw ratio: positive point-in-time common book equity divided by market equity.
- Cross-sectional direction: higher is more value-like.
- Normalisation: type-7 winsorisation at a declared lower/upper quantile, followed by a rank/percentile transform.
- Peer group: user-selected universe with optional sector-relative ranking.
- Missing policy: exclude from value rank if the denominator, book equity, or eligible vintage is unavailable; do not impute a favourable ratio.
- Output: raw value, winsorisation thresholds, percentile, ordinal rank, peer group, reporting lag, source/vintage, and exclusion reason.

Do not assume the exact Fama-French portfolio-formation dates are the only viable operational calendar. The Kenneth R. French Data Library's documented book-to-market portfolio procedure uses June formation, NYSE breakpoints, the prior fiscal-year-end book equity, and December market equity. That is a research benchmark convention; GeFi may use a different production cadence, but it must document it and preserve the point-in-time information set.

### 3.3 Realised-volatility rank

Recommended baseline:
- Calculate daily total returns from adjusted prices, with explicit treatment of splits, dividends, delistings, and missing sessions.
- Use a declared trailing window ending no later than the as-of date.
- Require a minimum observation coverage and define treatment of market holidays, suspensions, and stale prices.
- Cross-sectional direction: lower realised volatility ranks more low-volatility-like.
- Report realised volatility in annualised percentage terms and expose the exact observation count and window.
- Use a percentile/rank in which stronger low-volatility standing is directionally consistent with stronger value standing.

A single number is insufficient. For robust review, include optional 63-, 126-, and 252-day measures, volatility trend, downside deviation, and maximum drawdown as separate diagnostics. Do not silently average different windows.

### 3.4 Implied-volatility mode

If selected, define the option instrument and quote source explicitly. The minimum specification should include:
- Option type and underlying mapping.
- Expiry/tenor bucket and delta/moneyness convention.
- Bid/ask midpoint policy and stale/crossed/zero-bid quote filters.
- Minimum open interest, volume, and quote-width/liquidity criteria.
- Surface interpolation and model assumptions.
- Treatment of earnings announcements, dividends, corporate actions, and early exercise (where relevant).
- Exact snapshot time and exchange timezone.

An implied-volatility measure is not directly comparable across securities unless tenor, moneyness, and option-market quality are controlled. It must not be ranked alongside realised volatility as though both were identical observations.

### 3.5 Combined view and weighting

Primary output should remain two-dimensional:
- `valuePercentile`: higher = more value-like.
- `lowVolPercentile`: higher = more low-volatility-like.
- `agreementQuadrant`: one of the four states above.
- `jointAgreement`: whether both scores clear user-visible thresholds.
- `rankDisagreement`: absolute percentile distance, to highlight one-sided cases.

If a single optional combined score is provided, a transparent simple baseline is:

\[
J_i = w_V P_{V,i} + w_L P_{L,i},\quad
w_V+w_L=1,\quad w_V,w_L\ge0
\]

Use equal weights (0.5/0.5) only as a neutral starting display, not as an estimated optimum. The combined score must be labeled dimensionless and must show each weighted contribution and the weights used. It must never be called a probability or an expected return. The core results must be available even when the combined overlay is disabled.

**Recommendation:** do not make the composite score the default sort. Default sorting should privilege joint-agreement bucket first, then a documented tie-breaker, while preserving the two component ranks. Let users choose thresholds transparently.

## 4. Data quality, restatements, and point-in-time integrity

Accounting data are not static. Financial statement vendors may standardise and revise historical records. Lyle, Siano, and Yohn's 2025 research note explains that ongoing adjustments to Compustat data can change historical financial items and introduce look-ahead bias when researchers use current data vintages to reconstruct past decisions. This directly supports the model page's existing restatement monitor.

Required behaviour:
- Persist both original and revised value, period end, filing/publication date, adjustment date, source, and vintage.
- Show a **restated since prior screen** flag and quantify the impact on ratio and rank.
- Preserve prior result snapshots; never overwrite a previously published screen with a later restated value.
- Where point-in-time snapshots are unavailable, mark historical accounting data as non-point-in-time and block any claim of unbiased historical backtesting.
- Record data lineage and all changes to universe membership, identifiers, corporate-action adjustments, and sector classification.
- Keep a source-coverage summary: eligible, missing, stale, restated, rejected, and non-point-in-time counts.

A restatement monitor is not a substitute for a point-in-time vendor feed. It can flag a known revision only if the system actually receives and retains the prior value.

## 5. Universe, eligibility, and comparability controls

The user-facing universe choices are US large-cap, US small-cap, EU equities, and UK equities. Every run must persist the exact constituent list and membership effective dates.

Minimum eligibility checks:
- Ordinary listed common equity only, unless a separate instrument policy explicitly includes ADRs, preferred shares, or other structures.
- Minimum price, market capitalisation, and trading-liquidity thresholds declared in configuration.
- Minimum valid daily-return coverage for the chosen volatility window.
- Valid book equity and market equity, with accounting-specific exclusions.
- Trading currency and base-currency conversion source/time.
- Exclude securities not yet listed or already delisted at the as-of date, while preserving delisted securities in historical evaluation when they were actually in the universe then.
- Avoid survivorship bias by using point-in-time constituent histories and delisting returns where the return series supports them.

Large-cap and small-cap universes should not share unexamined breakpoints. The Kenneth R. French Data Library uses NYSE breakpoints for its documented US book-to-market portfolios while applying the resulting sorts to NYSE, AMEX, and NASDAQ eligible stocks. That is one established convention; any alternative GeFi breakpoint policy must be stated.

For EU and UK screens, disclose differences in accounting standards, fiscal calendars, reporting languages, corporate structures, currency, market microstructure, and coverage. A ratio computed under IFRS and a ratio computed under US GAAP are not automatically fully comparable without a data definition and mapping policy.

## 6. Portfolio interpretation and risk diagnostics

This model is a **screener**, not a constrained portfolio construction optimiser. A ranked list does not account for covariance between constituents, portfolio weights, turnover costs, borrow, or sector/country concentration.

Show the following diagnostics alongside results or as downloadable research metadata:
- Sector and industry composition of the joint-agreement bucket.
- Country and currency exposure.
- Market-cap and liquidity distribution.
- Top holdings concentration and pairwise/covariance concentration where data allow.
- Beta to the selected benchmark (separate from realised volatility).
- Downside deviation and drawdown as distinct risk measures.
- Exposure to profitability, investment, leverage, momentum, and size factors where a licensed and defensible factor dataset exists.
- Turnover from the prior quarterly screen and sensitivity to threshold changes.
- Number and proportion of securities excluded for data and liquidity reasons.

Minimum-volatility index methodology offers a useful contrast. MSCI's July 2025 methodology forms a portfolio from a parent index by minimising risk using an estimated security covariance matrix, with explicit constituent, country, and sector constraints. That is a portfolio optimisation problem. GeFi's per-security volatility ranking is materially simpler and must not be represented as the same methodology.

### Special risks

- **Value traps:** high book-to-price can accompany deteriorating fundamentals, impairments, high leverage, litigation, or secular decline.
- **Sector composition:** low-volatility screens can overweight defensive sectors and embed sector bets.
- **Rate sensitivity:** defensive/high-duration equities can suffer when discount rates rise.
- **Crowding and valuation:** popular low-volatility stocks can become expensive and crowded.
- **Liquidity:** apparent low volatility can reflect stale prices and infrequent trading, not low economic risk.
- **Volatility regime shifts:** historical volatility is not a guarantee of future volatility.
- **Tail risk:** low standard deviation does not eliminate gap risk, jump risk, or drawdowns.
- **Options-market distortion:** implied volatility can reflect event premia, skew, supply/demand, and poor quote quality.
- **Accounting comparability:** intangible assets, financial-sector balance sheets, pension accounting, and reporting standards can undermine simple book-value comparisons.

## 7. Backtesting and empirical validation plan

### 7.1 Pre-registration before running any empirical study

Before looking at evaluation results, register:
- Hypothesis and null.
- Universe definitions and constituent history source.
- As-of dates and rebalance schedule.
- Book-equity definition and required data vintage.
- Publication lag and reporting availability rule.
- Realised-volatility window and return calculation.
- Winsorisation and breakpoint methodology.
- Sector-neutral versus global ranking mode.
- Agreement thresholds and any combined weights.
- Long-only or long-short research portfolio definition (if any).
- Benchmark(s), holding period, and rebalancing logic.
- Transaction-cost, spread, market-impact, financing, and borrow assumptions.
- Data exclusions, delisting treatment, and corporate-action handling.
- Primary metrics, confidence intervals, multiple-testing adjustment, and acceptance gates.

No thresholds should be tuned on the final holdout.

### 7.2 Split design

Use a chronological design:
1. Development/training period for policy and diagnostics.
2. Validation period for constrained selection among predeclared alternatives.
3. Untouched final holdout.
4. Rolling or expanding walk-forward evaluation after the design is frozen.

Each signal at time (t) may use only information available at (t). Outcomes start strictly after (t). No overlapping forward-return labels should be treated as independent observations. If holding periods overlap, use non-overlapping test windows or statistical procedures that account for dependence.

The existing GF-M67 walk-forward harness is a useful starting point: it re-runs the point-in-time ranker at strictly increasing as-of dates, computes rank IC, bucket means, turnover, a net top-minus-bottom spread, and flags outcomes overlapping the next rebalance. Its own documentation is explicit that the t-statistic assumes independent periods, that the data vintages and survivorship are not independently verified, and that the evaluation is not a preregistered study. GF-M69 should inherit these limitations and improve them rather than overstate them.

### 7.3 Metrics

Report, at minimum:
- Spearman rank information coefficient (IC) for value and low-volatility ranks separately and for the optional joint rank.
- Rank IC mean, standard deviation, hit rate, and confidence interval with dependence-aware inference.
- Top/bottom bucket forward return and spread, gross and net of cost.
- Value-only, low-vol-only, and joint-screen portfolios as separate comparisons.
- Factor-model alpha and factor exposures, using a declared benchmark model.
- Annualised volatility, beta, maximum drawdown, downside deviation, skewness, and worst rolling period.
- Turnover, implementation shortfall, spread and market-impact assumptions.
- Sector/country/cap/liquidity attribution and coverage.
- Stability of membership and rank through time.
- Subperiod and regime results (e.g., high/low market volatility, recession/expansion only when the classification is defined ex ante).

Do not report only the best-performing subperiod or a single headline Sharpe ratio. Factor returns and spreads may be sample-sensitive, crowded, or absorbed by other factor exposures.

### 7.4 Baselines and ablations

Required comparisons:
- Broad market / parent-universe benchmark.
- Value-only ranking.
- Low-volatility-only ranking.
- Joint agreement bucket.
- Optional equal-weight composite.
- Sector-neutral and non-sector-neutral versions.
- Alternative volatility windows, frozen before the test.
- Baseline accounting timing versus conservative additional lag.
- Liquidity-screened versus unfiltered results.

Ablations reveal whether joint agreement adds information beyond the stronger single component or merely changes sector, market-cap, or liquidity exposures.

### 7.5 Costs and capacity

A theoretical long-short factor spread is not a deployable return. Apply:
- Bid/ask spread and commissions.
- Market impact/slippage as a function of participation rate and liquidity.
- Turnover at quarterly reconstitution and any interim updates.
- Borrow availability and borrow fees for short legs, if a long-short study is run.
- Delisting and forced-liquidation costs.
- Currency conversion and trading-calendar effects for cross-country portfolios.
- Taxes only where jurisdictional implementation assumptions are specified.

The low-volatility literature includes work highlighting that apparent low-risk anomaly returns can be limited by illiquidity, trading costs, and concentration in less-liquid names. Cost-free results should be labeled gross research diagnostics, not investable performance.

### 7.6 Proposed evidence gates

These are proposed governance gates, not current model claims:
- **Data gate:** 100% of used accounting observations have traceable point-in-time publication/vintage evidence, or the result is explicitly downgraded and cannot support historical predictive claims.
- **Causality gate:** future-published financials, prices, universe memberships, classifications, and outcomes cannot change a prior result.
- **Coverage gate:** publish the complete universe, eligible count, and exclusion reasons; no hidden silent filtering.
- **Reproducibility gate:** identical versioned input and data snapshots produce identical ranking and output metadata, subject only to a documented numeric tolerance.
- **Robustness gate:** the conclusion is not solely an artefact of one sector, one size bucket, one volatility window, or one small set of illiquid names.
- **Net-of-cost gate:** any investability statement must be based on declared transaction costs and realistic turnover.
- **Statistical gate:** preregistered primary endpoints, multiplicity controls, and dependence-aware uncertainty estimates.
- **Governance gate:** independent review of data provenance, code, and study protocol before any “validated” or “production” predictive label.

No fixed alpha, Sharpe, or IC hurdle is prescribed here because choosing it without mandate, sample, and cost context would be arbitrary.

## 8. GeFi implementation fit

### 8.1 Existing catalogue contract

Current `_models/value-low-vol-screener.md` front matter establishes:
- Title and slug as above.
- Category `Trading / Factor`, GA maturity, low risk label, non-federated, $99/month, US/UK/EU jurisdictions.
- Metrics: Value + low-volatility anomalies; restatement-monitored data quality; quarterly refresh; subscriber-owned execution.
- Demo: five-row table with Security, Book-to-price, Realised vol; universe select; Realised/Implied selector; minimum book-to-price; combined-overlay checkbox.
- Page text: simulated/hypothetical performance disclosure; signals-only disclaimer; restatement and quarterly refresh explanations.

Keep these product commitments. In particular, do not remove or weaken the disclaimer or make the model appear to trade automatically.

### 8.2 Existing quant engine to reuse

The repository already provides:
- `gefi_quant.multifactor_ranking` (GF-M67, `multifactor-ranking-1.0.0`): point-in-time universe and latest observations published on/before as-of; type-7 winsorisation; population z-scores; optional sector neutralisation; exact weights summing to one; missing-factor renormalisation or exclusion; contribution accounting; tie-aware competition ranks; coverage and optional single-cross-section evaluation.
- `gefi_quant.ranking_walk_forward.multifactor_walk_forward` (GF-M67, `multifactor-walk-forward-1.0.0`): repeated point-in-time runs and rank IC, bucket returns, turnover, cost-adjusted spread, sector mix, and overlap flags.
- `ranking_eval`: tie-aware ranks, Spearman, and quantile-spread helpers.
- Shared reference metadata: versioned model and configuration hash, `experimentStatus: not_run`, unsupported complete-workload assurance, caller-declared source identity, strict fields and decimal parsing, and explicit permitted-use/limitations.

**Architectural recommendation:** implement GF-M69 as a separate model-local producer that uses a two-signal input schema and shared ranking/evaluation helpers where appropriate. Do not alter the existing GF-M67 behaviour merely to make it serve GF-M69. The dual score should preserve two component rankings and a quadrant output; it should not collapse the two factors prematurely into a multifactor rank.

### 8.3 Proposed producer interface (design proposal)

Suggested entry point: `value_low_vol_screener.value_low_vol_screener`  
Suggested version: `value-low-vol-screener-1.0.0`

Illustrative input fields:
- `asOfDate`
- `universe` with security id, sector, eligibility start/end, and point-in-time metadata
- `policy` with publication lag, max observation age, minimum coverage, winsorisation quantiles, sector-neutral flag, missing-data policy
- `value` definition: book-equity field definition, market-equity source, currency, positive-equity rule, vintage id
- `volatility` definition: realised/implied, lookback, return or option methodology, annualisation, data-quality criteria
- `observations` with separate typed value and volatility values, period end, published date, source id, data vintage, and adjustment/restatement metadata
- `thresholds` for value and low-vol percentiles
- optional `evaluation` containing forward returns whose outcome start date is after as-of; preferably keep walk-forward evaluation in a separate producer
- `requestedAssurance`

Illustrative output:
- Standard metadata: model, modelVersion, configuration hash, experimentStatus, assurance, source identity status.
- `asOfDate`, exact universe and policy descriptors.
- Per-security raw book-to-price, volatility value/unit/window/type, value percentile/rank, low-vol percentile/rank, component contributions if combined view is requested, quadrant, agreement flag, sector, source/vintage evidence, coverage, and exclusions.
- Aggregate overlap size and percentage, sector/country/cap distribution, missing/stale/restated/look-ahead counters.
- `scoreUnit: dimensionless_percentile` for ranks and an explicit no-probability interpretation.
- `permittedUse: research_screen_only` and limitations.

Do not call ranks “confidence”, “probability”, “forecast return”, or “risk score” unless a separate validated model supports that interpretation.

### 8.4 Versioning and reproducibility

Version:
- Signal definitions and formula changes.
- Publication lag and data-vintage policy.
- Volatility window, return adjustment, implied-vol surface policy.
- Universe definitions and constituent snapshots.
- Normalisation/breakpoint and peer-group policy.
- Combined-score weights and thresholds.
- Corporate-action, sector-map, and currency-conversion policies.

Store a canonical configuration hash and reference all source snapshots. A change to any of the above must be attributable to a new model/configuration version, not silently alter prior output.

## 9. Output and user experience recommendations

The existing model-page table should evolve toward this order:
1. Security and identifier.
2. Book-to-price value and value percentile/rank.
3. Volatility type, exact window/tenor, raw volatility and low-vol percentile/rank.
4. Agreement quadrant / joint eligibility.
5. Sector and market cap.
6. Data vintage and freshness / restatement indicator.

Default sorting: joint-agreement bucket first, then a documented tie-breaker based on the weaker of the two percentiles, descending, while preserving the two component ranks. The minimum book-to-price filter remains an optional hard filter; it must not replace rank/coverage display.

Display:
- “Both signals agree” rather than “buy”.
- “Cheap, higher volatility” rather than “value opportunity”.
- “Lower realised volatility over the selected historical window” rather than “safe”.
- “No valid point-in-time accounting data” rather than a blank or fabricated zero.
- A visible timestamp and source coverage panel.
- Restatement badge with previous/current value and rank impact.
- A prominent distinction between historical screen diagnostics and simulated demo figures.

## 10. Test strategy

### Deterministic numerical tests

- Hand-computed book-to-price for positive, zero, negative, and missing book equity.
- Directional consistency: higher book-to-price ranks more value-like; lower volatility ranks more low-vol-like.
- Constant and degenerate cross-sections.
- Tie handling and deterministic id ordering.
- Type-7 quantile/winsorisation boundaries and extreme outliers.
- Missing-factor policy and minimum coverage.
- Sector-relative and global normalisation produce documented, distinct results.
- Quadrant classification at threshold boundaries.
- Composite-weight validation and contribution sum.
- Restatement: historical point-in-time output remains unchanged; current output reflects the new vintage.
- Currency, split, dividend, and delisting-return conventions are explicit and tested.

### Causality and data integrity tests

- A financial observation published after as-of is excluded and counted.
- A restatement published after as-of cannot affect the earlier ranking.
- A future price, sector classification, index constituent, or delisting event cannot leak into the historical universe.
- No observation with a publication date before its period end.
- Stale fundamentals and stale price series are rejected with explicit reason.
- Implied-vol quotes that are stale, crossed, too wide, or insufficiently liquid are rejected.
- Reordering input records does not change results.
- Identical versioned inputs reproduce the same output and hash.

### Walk-forward/evaluation tests

- Outcomes start strictly after as-of.
- Rebalance dates increase strictly.
- Outcome windows overlapping the next rebalance are flagged or rejected according to policy.
- Value-only, low-vol-only, joint, and composite results are separately recorded.
- Turnover and net-spread calculations are hand-checked.
- Future observations cannot change earlier period rows.
- Tests cover a restatement scenario and a volatility-regime transition.

### Integration and CI

- Add a counted, non-empty GF-M69 test group to the quant-engine CI aggregator.
- Add deterministic synthetic reference cases with explicit units and model-version pins.
- Keep all empirical experiments marked `not_run` until the preregistered data study is actually executed.
- Run the full quant-engine test suite and TypeScript contract tests after integration.
- Do not claim an API route, shared builder, Rust proof, or production UI exists unless it is implemented and tested.

## 11. Limitations and open decisions

The following require explicit product/data-owner decisions:
- Whether book equity means common equity available to common shareholders, parent-only or consolidated equity, and the exact treatment of preferred claims and minority interest.
- Whether the default value rank is global or sector-relative.
- The realised-volatility window(s), total-return source, and minimum price-history coverage.
- Whether implied-vol mode is supportable across all four displayed universes with consistent quality.
- Whether banks, insurers, REITs, ADRs, and dual-listed shares are in scope or separate universes.
- The official constituent and historical-membership source for each universe.
- Point-in-time financial-vintage and restatement data availability.
- Currency base, FX source, and timestamp.
- Liquidity screens, transaction-cost model, and intended subscriber use.
- Empirical hypotheses, test period, holdout, and statistical acceptance criteria.

Until these are resolved, the page can accurately describe the research design and show labeled hypothetical/demo data, but it should not claim validated alpha, predictive accuracy, or real-time coverage.

## 12. Literature and primary references

1. **Fama, Eugene F. and Kenneth R. French (2015), “A five-factor asset pricing model,” Journal of Financial Economics 116(1), 1–22.** DOI: [10.1016/j.jfineco.2014.10.010](https://doi.org/10.1016/j.jfineco.2014.10.010). The paper links book-to-market to average returns while describing it as a noisy proxy and examining profitability and investment factors. [Accessible PDF](https://www.aea.ru/data/pdf/fama2015.pdf).
2. **Kenneth R. French Data Library, “Detail for Portfolios Formed on Book-to-Market.”** [Methodology page](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/det_form_btm.html). Documents June portfolio formation, NYSE breakpoints, prior fiscal-year-end book equity, and December market equity.
3. **Frazzini, Andrea and Lasse Heje Pedersen (2014), “Betting against beta,” Journal of Financial Economics 111(1), 1–25.** DOI: [10.1016/j.jfineco.2013.10.005](https://doi.org/10.1016/j.jfineco.2013.10.005). Examines leverage and margin constraints and evidence across equity and other asset markets. [NBER working-paper page](https://www.nber.org/papers/w16601).
4. **Asness, Cliff, Andrea Frazzini, Niels Joachim Gormsen, and Lasse Heje Pedersen (2020), “Betting against correlation: Testing theories of the low-risk effect,” Journal of Financial Economics.** DOI: [10.1016/j.jfineco.2019.07.003](https://doi.org/10.1016/j.jfineco.2019.07.003). Tests leverage-constraint and behavioural explanations for low-risk effects.
5. **Asness, Cliff, Tobias J. Moskowitz, and Lasse H. Pedersen (2013), “Value and Momentum Everywhere,” Journal of Finance.** DOI: [10.1111/jofi.12021](https://doi.org/10.1111/jofi.12021). Finds value and momentum premia across markets and asset classes and discusses their factor relationship.
6. **MSCI (July 2025), “MSCI Minimum Volatility Indexes Methodology.”** [Methodology PDF](https://www.msci.com/indexes/documents/methodology/2_MSCI_Minimum_Volatility_Indexes_Methodology_20250725.pdf). Provides a useful reference for covariance-based minimum-variance portfolio construction and explicit investability, sector, country, and constituent constraints. This is not the method used by a simple per-security volatility rank.
7. **Lyle, Matthew R., Federico Siano, and Teri Lombardi Yohn (2025), “Re-Adjusted Financial Statement Data: Challenges in Replicating Research.”** [SSRN paper](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=5107985). Discusses historical financial-statement adjustments and look-ahead bias from using restated data vintages.
8. **Li, Xi, Rodney N. Sullivan, and Luis García-Feijóo (2014), “The Limits to Arbitrage and the Low-Volatility Anomaly,” Financial Analysts Journal 70(1), 52–64.** [SSRN record](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1738316). Highlights implementation limits including liquidity and transaction costs.

## 13. Source-to-design traceability

| GeFi source / research evidence | Design consequence |
|---|---|
| Existing `_models/value-low-vol-screener.md` | Preserve book-to-price + realised/implied volatility, agreement overlay, restatement monitor, quarterly refresh, and signals-only positioning |
| Existing `model-leads.json` description | Keep two anomalies side by side; explain agreement and conflict explicitly |
| GF-M67 `multifactor_ranking` | Reuse point-in-time cutoffs, winsorisation, normalisation, coverage, ties, and exact contribution discipline without collapsing the dual signal |
| GF-M67 `ranking_walk_forward` | Reuse chronological evaluation principles, turnover, net cost spread, and outcome-overlap warnings |
| Fama-French five-factor paper | Treat book-to-market as a noisy value proxy; expose profitability/investment as context rather than claiming book value alone is complete |
| French Data Library formation methodology | Document breakpoints, fiscal-year alignment, and formation cadence |
| MSCI minimum-volatility methodology | Keep per-security low-volatility sorting conceptually separate from covariance-based portfolio optimisation |
| Lyle, Siano & Yohn (2025) | Retain point-in-time vintages and restatement history; do not rewrite historical screens |
| Low-risk/limits-to-arbitrage literature | Show liquidity, crowding, tail-risk, and cost caveats; do not overstate anomaly robustness |

---

**Research conclusion:** GF-M69 should be an interpretable, point-in-time dual-anomaly equity screener with auditable accounting vintages and risk measurement. The feature's value is the transparent joint view and its disagreement diagnostics—not an opaque blended alpha score. Any claim of predictive performance must wait for an independently reviewable, preregistered, net-of-cost walk-forward study.
