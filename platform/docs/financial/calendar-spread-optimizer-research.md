# GF-M63 — Calendar Spread Optimizer: economic and quantitative research

**Research date:** 2026-12-07  
**Model:** [Calendar Spread Optimizer](https://gefi.io/explore/models/calendar-spread-optimizer) (GF-M63)  
**Scope:** Futures calendar spreads first; equity/index option calendars and commodity calendar-spread options are separate products.  
**Evidence status:** Research specification. No calibrated forecast, production authorization, real-data holdout, out-of-sample profit, or investment recommendation is claimed.  
**Companion:** [Pre-registration, tests and delivery gates](calendar-spread-optimizer-evaluation.md).

## 1. Executive conclusions

A calendar-spread optimizer should answer five different questions, never collapse them into one score:

1. **What is the executable near/far price difference?** Specify exchange, product, exact two contract identifiers, delivery months, timestamp, price units, multipliers, long/short direction, bid/ask and available size.
2. **Why is the curve shaped this way?** Distinguish financing and warehousing costs, convenience yield, inventory scarcity, seasonality, anticipated weather/supply events and risk premia. None is directly observable from two contracts alone.
3. **How might the *difference* change over the intended holding period?** Use a declared information set and forecast horizon; show uncertainty and whether the forecast clears executable costs. A level difference is not a forecast.
4. **What is the complete downside?** Show spread changes under level, slope, curvature, inventory, expiry/delivery, financing/margin and liquidity shocks, not a standalone quoted roll-yield percentage.
5. **Is there independently validated, net-of-cost predictive value?** Keep the answer **unknown** until a registered point-in-time evaluation has succeeded. Arithmetic/unit test success is not an economic strategy result.

**Product decision:** Treat GF-M63 as a **decision-support and research signal**, not a risk-free arbitrage finder or order router. Publish observations and assumptions separately from forecasts and from realized P&L. The live catalogue correctly labels the model not runnable/not evaluated. Do not expose speculative numbers as measured returns.

## 2. Instrument taxonomy: do not mix three contracts

| Instrument | Position or payoff | Principal economics | Implementation boundary |
| --- | --- | --- | --- |
| **Futures calendar spread (primary GF-M63 scope)** | Long deferred future, short nearby future (or opposite), balanced in underlying units | Change in the *difference* between two futures; physical storage, seasonality, basis, margin and delivery | Tradable futures contract quotes; point-in-time roll simulation |
| **Option calendar spread** | Buy longer-dated vanilla call/put and sell shorter-dated option of same strike/type, usually on the same underlying | Term structure of **option** implied volatility, theta, vega and short-leg exercise risk | Separate Black-76/normal/early-exercise logic; not an estimate of futures roll yield |
| **Calendar spread option (CSO)** | Option on a *futures price spread*, e.g. payoff $max(F_n(T)-F_f(T)-K,0)$ for a call by a declared quote convention | Correlation of two futures and their joint volatility; often an exchange-listed commodity product | Bivariate/normal spread pricing, explicitly not two vanilla options |

CME describes energy CSOs as options on a futures price difference, while scholarly work jointly calibrates futures, vanilla options and CSOs to identify cross-expiry dependence. The presence of an `option` mode in the existing GF-M63 producer does **not** implement exchange-traded CSOs. See [S12], [S14], [S15], [S16].

Also distinguish **calendar spread** (two listed maturities) from **calendar swap** (an average of prices or settlements), **inter-commodity spread** (different underlying products), and **continuous front-month index** (a constructed series rather than a tradable contract).

## 3. Pricing and accounting: explicit orientation and units

Let `t` be an observation time, $T_n<T_f$ the **contract-specific** maturities, $F_{t,n}$ and $F_{t,f}$ simultaneous tradable prices with the *same* currency and underlying-unit basis, and $M_n,M_f$ exchange-specified multipliers. Declare the canonical display convention:

- **Far-minus-near:** $D_t = F_{t,f}-F_{t,n}$, in currency per underlying unit.
- $D_t>0$ denotes an upward-sloping two-point curve (contango, for this pair). $D_t<0$ denotes backwardation. A two-point tag cannot determine whether an entire curve is monotonic.
- **Unit-neutral long-far/short-near:** $q_n M_n+q_f M_f=0$ and $q_f M_f>0$, with signed integer `q` positions. If an integer neutral quantity cannot be formed within limits, decline rather than fake a hedge.
- **Actual currency change while the legs remain open:**

  $P\&L_{gross}(t_0,t_1)=q_nM_n(F_{t_1,n}-F_{t_0,n})+q_fM_f(F_{t_1,f}-F_{t_0,f})$.

  With equal unit exposure $Q=q_fM_f=-q_nM_n$, this equals `Q(D_{t_1}-D_{t_0})`. A display of $Q D_t$ is *position spread value*, **not** unrealized P&L or the cash required to initiate futures.

- **Spread between tenors:** $\Delta\tau=(T_f-T_n)/365$ using a disclosed ACT/365F convention; price slope $s_{n,f}=D_t/\Delta\tau$ (currency per underlying unit per year).
- **Implied continuously compounded carry proxy:**

  $c_{n,f} = \log(F_{t,f}/F_{t,n})/\Delta\tau$, **only if both futures prices are strictly positive**. This is a market-implied curve statistic, not expected investment return, cost-free arbitrage or a storage-rate observation. For zero/negative prices, publish a `null` logarithmic carry with reason `NONPOSITIVE_FUTURES_PRICE` and retain the signed absolute spread/slope. Do not substitute an arbitrary positive shift inside the log.

For a storable commodity, a *simplified* reference relation is

$F_t(T)\approx S_t\exp\{(r_t+u_t-y_t)(T-t)\}+\epsilon_{\rm season}(t,T)$,

where `r` is financing, `u` storage/insurance, `y` a latent convenience yield and $\epsilon_{\rm season}$ a separately declared price-unit seasonality adjustment. This is not universally an arbitrage identity: inventory constraints, delivery basis, financing/borrow constraints, transportation and time-varying stochastic convenience yield matter. The seasonal term is an **additive modeling assumption** in the current prototype; its value cannot be inferred from a two-point spread without additional identifying data. Fama–French find interest and seasonal convenience-yield effects in commodity bases; Gibson–Schwartz model stochastic convenience yield [S01, S02].

### 3.1 Roll-down is not the cash received at the roll

For a hypothetical stationary *positive* upward-sloping curve and a long futures exposure whose time-to-expiry falls by `dt`, the deterministic roll-down component is approximately $-\partial F(t,\tau)/\partial\tau\,dt$. Under backwardation its sign reverses. **This is a decomposition under explicit held-fixed assumptions**, not a forecast of total return.

Exchanging one futures maturity for another does not itself create the headline near/far price gap as immediate free cash. Futures require margin; profits/losses accrue through changing marks and variation margin. A rolling backtest must close the old contract and open the new one at the respective *executable* prices, then mark the new holding over time. Chart a curve spread, a roll-down *proxy*, and realized net futures P&L as separate metrics.

The word **yield** must be qualified: a percentage calculated by dividing a futures price differential by a positive denominator (such as front-contract price) is a convention-dependent curve indicator. It is invalid or unstable near zero/negative prices and is not a return on posted margin. CME discusses the distinction between a historical front-month *price series* and returns from an actual roll policy [S03].

### 3.2 Reproducible synthetic example (not market data)

Assume WTI-like futures in USD/bbl, contract multiplier **1,000 bbl**, one long far and one short near. At entry mid-prices: near `70.00` and far `71.00`. At exit: near `70.50` and far `72.30`.

- Entry spread $D_0=1.00$; exit spread $D_1=1.80$ USD/bbl.
- Gross mark-to-mid $P\&L=1000(1.80-1.00)=\$800$.
- **Hypothetical cost** with 0.04 USD/bbl full bid/ask width on **each** leg at **both** entry and exit: four half-spreads × $0.02\times1000=\$80$. Four per-contract executions at $\$2$ each add $\$8$.
- Net under precisely these assumptions: $\$800-\$80-\$8=\$712$. This is not a fill forecast, margin-adjusted return or observed performance. A native spread book may yield a different executable cost and must take precedence when actually traded.
- If both initial prices are positive and expiry gap is **0.25 ACT/365F years**, the implied carry proxy is $\log(71/70)/0.25=0.05673854$, or **5.673854% annualized**. It does **not** mean this strategy earns 5.67%.

A useful invariant: the **gross** P&L and **net** P&L must reconcile to an executable side-specific cash ledger for any valid fixture; spread-level changes do not manufacture profit when no position is held.

## 4. Economic drivers and regime research

| Driver | Mechanism to measure | Where inference can fail |
| --- | --- | --- |
| Storage/convenience yield | Cash-and-carry reference; stock levels and changes; spot/forward basis | Storage inaccessible or full, financing constraints, transport/delivery basis, stochastic convenience yield [S01, S02] |
| Inventory stress | Cushing and total petroleum stocks, surprise vs seasonal norm; lease/delivery pressure | Release timing, revisions and extreme front-month dynamics; 2020 negative WTI episode [S05, S06, S07] |
| Seasonality | Delivery-month pair, weather calendar, historical seasonal curve and robust calendar-month effects | Seasonal averages estimated with future years; structural regime breaks; gas winter/injection cycles [S08] |
| Risk premia/hedging pressure | Term basis, prior returns, volatility, historical CFTC COT categories | COT reporting delays; categorization is not a direct intent label; premia unstable [S09, S10] |
| Cross-expiry covariance | PCA level/slope/curvature; covariance of *changes* of both contracts; conditional spread volatility | A high correlation of price levels is not low spread risk; front expiry volatility can spike [S11, S14] |
| Imbalance and execution | Time-aligned, size-aware spread order book and outright quotes; open interest/ADV | Single-leg crossing assumption and stale or asynchronous books overstate executability [S04, S17] |
| Macro and event risk | EIA release times, weather, outages, OPEC news, shipping/logistics | Publication cutoffs, holidays, surprise timing, lookahead via final revised values |

**Regimes to disclose:** pair-level contango/backwardation, near-delivery dislocation, stable/unstable slope, seasonal-normalized rich/cheap, liquidity impaired, data unavailable, and model uncertainty. For a gas March–April pair, a negative absolute slope may be **seasonally ordinary**, not an unusual scarcity opportunity. The classifier should say *what it observed* and display its calibration window; it must not imply that a directional trade is automatically warranted.

**Historical stress is essential:** On April 20, 2020, the expiring May 2020 WTI contract settled at **−$37.63/bbl** in severe storage and liquidity stress [S06, S07]. Backtests that filter negative prices, use log returns without a defined domain or force a continuous positive-futures model silently erase this event. Include it as a named *stress scenario*, not a casual training observation if the requisite quote data are unavailable.

### 4.1 Term-structure modeling candidates, from simple to sophisticated

**Always compare against a no-trade baseline.** Proposed research tiers, none currently empirically validated:

1. **Descriptive benchmark:** observed difference, signed price slope, conditional carry proxy, seasonally matched historical median/MAD and a point-in-time liquidity/expiry filter. No alpha claim.
2. **Cost-of-carry benchmark:** declared financing/storage assumptions and a latent convenience-yield sensitivity; optional realized inventory covariates. Avoid claiming that residual against this simplistic fair curve is arbitrage.
3. **Seasonal mean-reversion:** compare a fixed delivery-month pair with past same-pair seasons (enforce minimum history), fit robust AR(1)/error correction or ridge regression. Require stability checks; disallow extrapolation when regime shifts.
4. **Curve-factor model:** build a *same-day simultaneous contract panel*, map expiries to tenor/season, separate level/slope/curvature (PCA or parsimonious dynamic factor) and estimate conditional spread change and stress covariance [S11]. Fit transforms only on training history.
5. **Nonlinear conditional forecasting:** gradient-boosted trees or other bounded models on point-in-time carry, inventories, seasonality, spread history and market microstructure; calibration, interpretability, feature ablations and a strict out-of-time holdout are required. Compare against the simpler tiers **after costs**.
6. **Optional generative scenario engine, not a predictive shortcut:** simulate *joint* paths for nearby and deferred prices conditional on inventory/stress factors, preserving cross-tenor covariance, delivery constraints and possible nonpositive levels. Calibrate simulated distribution tails/coverage before showing expected shortfall or probabilities. Distinguish simulated scenarios from historical observations.

Literature that treats **exchange-traded CSOs** uses stochastic volatility, jumps and joint forward dependence; it informs risk scenario design but does not directly validate a profitable futures spread trade [S14–S16]. The 2026 arithmetic stochastic-volatility paper notes the incremental information about cross-expiry correlation contained in actual CSO prices [S16].

## 5. Candidate signals and risk-constrained optimization

Target a declared holding period `h` that **ends before** the nearer contract's last permissible exit, first-notice/delivery or broker-imposed cutoff (whichever is earlier). For each eligible pair $i=(n,f)$ and signed unit-balanced size $Q_i$:

- Response: $Y_{t,i,h}=D_{t+h,i}-D_{t,i}$ in currency/underlying unit; separately compute **net executable outcome** including all fees, crossing/impact assumptions, gap/unwind risk and margin funding. Replacements/roll events are ledger entries, not artificial continuous-price returns.
- Forecast mean $\hat\mu_{t,i,h}$ and an uncertainty range; model $\widehat{\mathrm{Var}}(\Delta D)$ using both leg changes, including covariance $\mathrm{Var}(\Delta F_f)+\mathrm{Var}(\Delta F_n)-2\mathrm{Cov}(\Delta F_f,\Delta F_n)$.
- Decision score for direction $a\in\{-1,0,1\}$: $\widehat{\mathrm{NetEdge}}(a,Q)=aQ\hat\mu-\widehat{\mathrm{Cost}}(a,Q)$. Always show $Q$, currency, horizon, spread convention and whether venue spread quotes or independently crossed legs generated the executable estimate.
- Candidate risk objective, **to be preregistered and tested**: maximize expected net P&L minus $\lambda\,\mathrm{CVaR}_{95}(\mathrm{loss})$ and turnover/impact penalties across the selected positions. Constraints: neutral underlying units, per-commodity/gross exposure limits, broker/exchange margin budget, adverse scenario-loss limit, order-book participation/ADV threshold, contractual maturity/notice cutoffs and no-trade on invalid feeds. Do not present a solver's optimal solution as empirically validated.
- If the lower confidence bound for net edge is nonpositive, or required liquidity/settlement/margin data are missing, **no trade / insufficient evidence** is a legitimate model answer.

The system should expose **sensitivity** to estimated spread covariance, storage, convenience yield, shocks, curve factor rotations, slippage and risk budgeting. Seasonal and carry covariates can improve explanations but are not causally identified merely by a predictive regression.

## 6. Point-in-time data contract

**Mandatory exchange/reference records (a licensed feed may be necessary):**

| Entity | Required fields | Control |
| --- | --- | --- |
| Tradable contract master | exchange, product/contract IDs, delivery month, underlying, currency, unit, multiplier, tick, quote convention, first-notice/last-trade/settlement and delivery window | Effective-dated rules; no hard-coded universal calendar or inferred expiry |
| Market quotes | bid/ask, side size, exchange timestamp and received-at timestamp, venue, sequence/status, quote source, quote rights | Both legs or native spread book aligned inside an explicit freshness tolerance; refuse crossed/stale/holiday/locked ambiguity |
| Historical settlements | actual contract ID and its dated settlement; roll correction policy; revised/restated flag | Retain individual tradeable contract marks, never substitute a back-adjusted continuous level for execution |
| Market liquidity | volume, open interest, spread depth/width, roll concentration, market state | Do not equate reported ADV or displayed touch size to guaranteed fills |
| Economic observations | spot if available, risk-free curve, storage/transport assumptions, Cushing/petroleum stocks, gas storage, COT, weather and economic calendars | **eventAt**, **publishedAt**, **availableAt**, revision/vintage, vendor, units and rights; use only values available at decision time |
| Governance | data snapshot SHA-256, methodology/model version, source identities, rights, research cutoff, time zone and holiday calendar | Ingest and retain only licensed data; replay and audit by immutable IDs |

**Public data can help explain; it does not replace tradable market depth.** EIA supplies weekly petroleum and Cushing stocks [S18, S19], and weekly natural-gas storage [S20]. The CFTC COT reports are a potential hedging-pressure feature, but the data observation date and actual publication timestamp differ [S21]. CFTC announced a planned semiweekly COT publication expansion on 2026-10-27 [S22]; **do not assume it is already live**. Use each actual historical release timestamp instead of a timeless Friday rule.

For intraday decisions, use received-at, not only exchange event time, to prevent access to messages not yet delivered to the researcher. Preserve both public and licensed source rights, including whether derivatives distribution or derived redistribution is permitted.

## 7. Risk, microstructure and contract safety

- **Physical delivery:** WTI CL is physically delivered at Cushing. Guard first notice/last trading/physical settlement, exchange calendars and broker-specific earlier liquidation limits [S23]. A generic `rollDaysBeforeDelivery` value alone does not establish safe exit.
- **Negative and near-zero prices:** No price-sign-based removal of valid WTI records. The current `calendar_spread` prototype **rejects** futures `price<=0` and uses a logarithmic implied-carry formula; classify this as a *known prototype limitation*, not a reason to silently drop such stress cases.
- **Margin and liquidity:** Futures calendar hedges are not riskless. Derive margin and calendar offsets from the current product/clearing schedule and model potential abrupt changes; CME SPAN includes intra-commodity spread and delivery/spot risk parameters [S24]. Margin is a collateral requirement, not a price paid for the future; P&L divided by margin is a leverage metric, not a robust return.
- **Native spread vs two outrights:** Native exchange spread execution may avoid legging risk when both legs transact as one instrument (CME documents this for FX spreads), but this **does not** imply every commodity, venue, synthetic spread or broker route has the same execution rules [S25]. Model a distinct routing/legging hazard when legs trade separately.
- **Bid/ask realism:** Quote alignment, tick rounding, depth consumed, adverse selection, quote cancellation and missing marks; model spread book before standalone legs if instrument supports it [S17].
- **Gap stress:** Forced exit in the front month's illiquid expiry window, limit-up/down, circuit breakers, outages, unusual settlements, financing/margin calls and nonparallel curve shocks. Shock the two futures **jointly**, not by independently exaggerating only their volatility.

## 8. Existing implementation audit (repository main, 2026-12-07)

| Location | Present and demonstrated by code/tests | Not delivered by this component |
| --- | --- | --- |
| `services/quant-engine/gefi_quant/calendar_spread.py` | `calendar-spread-1.0.1`; valid pair/unit ordering, tradable-price-only, supplied carry/seasonality, fair-spread residual, provisional deterministic scenario changes; *separate* European Black-76 vanilla option calendar path | Calibrated carry/forecast, negative futures-price handling, direct executable bid/ask estimate, margin/delivery model, CSO pricer, independently evaluated signal |
| `services/quant-engine/gefi_quant/calendar_roll_attribution.py` | `calendar-spread-attribution-1.0.0`; replay of supplied daily mid/bid/ask marks; explicit entry/roll/exit costs, per-leg/daily attribution and liquidity **flags** | Intraday queue/partial fills/impact, certified tradable dataset, exchange roll safety, live execution, real economic backtest |
| `services/quant-engine/tests/test_m63_calendar_spread.py` and `test_m63_calendar_roll_attribution.py` | Synthetic arithmetic/validation fixtures and accounting identities | Historical out-of-time forecast skill, live feed quality, investment suitability |
| `apps/web` catalogue GF-M63 and `gefi.io/explore/models/calendar-spread-optimizer` | Research listing and not-runnable state | No production result, run receipt or measured accuracy |

The prototype's `spreadPerUnit` is an **observed far-minus-near differential**. Its `carry.impliedCarryRateBetweenExpiries` is a log-curve proxy for positive futures. Its `positionValue` is the signed contractual spread price times units; **do not label it as cash paid/received or P&L**. Existing `calendar_roll_attribution` reports a net P&L after declared half-spread and fee assumptions, not executed broker receipts.

Legacy root `_models/calendar-spread-optimizer.md` contains stronger hypothetical roll-yield/backtest marketing language. Root Jekyll is deprecated (`README.md` and `platform/JEKYLL_DEPRECATED.md`); canonical product work belongs under `platform/`. Do not use the legacy text as evidence of a completed evaluation.

**Suggested eventual public UI:** four distinct panels: (1) contract-identified curve and freshness, (2) observed spread/carry/regime with unavailable-domain reasons, (3) forecast/scenario with uncertainty and provenance, (4) executable net edge/costs/risk and an explicit research-only badge. When there is no admitted result, show *Not evaluated* and no performance claim.

## 9. Prioritized implementation and investigation backlog

**P0 — prevent misinformation and unsafe interpretation**
- [ ] Keep unavailable/research-only until GF-M63 evidence and project activation are admitted; never conflate a reference fixture with trading performance.
- [ ] Specify display sign conventions and distinguish futures calendar, vanilla option calendar and exchange-traded CSO; reject unsupported instrument types.
- [ ] Clearly separate curve **level**, hypothetical **roll-down**, **actual mark-to-market** and transaction **net P&L**.
- [ ] Preserve nonpositive prices in datasets and diagnose unsupported log/cost-of-carry paths instead of suppressing historical observations.
- [ ] Require point-in-time contract specs, actual expiry/notice/delivery boundaries and bid/ask freshness before reporting an executable edge.

**P1 — defensible reference research**
- [ ] Version a contract-master and data-rights schema; build a full same-time futures panel with realistic roll maps.
- [ ] Add seasonality-by-delivery-pair and joint level/slope/curvature risk and mark the source publication lag.
- [ ] Model native spread-book or explicit legging route costs, margin and liquidity stress.
- [ ] Implement registered GF-M63 rolling-origin research study with per-underlying/era holdouts and leakage controls (companion study plan).

**P2 — optional expanded research only after P1**
- [ ] Compare simple seasonal and carry baselines with robust factor and ML models, with feature ablations.
- [ ] Research a separate *normal/Bachelier-capable* options path; CSO joint pricing is a new specification, not a mode alias.
- [ ] Evaluate generative joint-path scenarios against stress-tail distribution coverage, not only mean forecast error.

## 10. Source ledger (accessed 2026-12-07)

The entries below are links to the underlying research and official operational definitions. They justify hypotheses and design decisions, **not** model profitability or permission to redistribute market data.

- **[S01]** Fama, E. F., and French, K. R. (1987), “Commodity Futures Prices: Some Evidence on Forecast Power, Premiums, and the Theory of Storage,” *Journal of Business* 60(1), 55–73. DOI [10.1086/296385](https://doi.org/10.1086/296385); [RePEc summary](https://ideas.repec.org/a/ucp/jnlbus/v60y1987i1p55-73.html).
- **[S02]** Gibson, R., and Schwartz, E. S. (1990), “Stochastic Convenience Yield and the Pricing of Oil Contingent Claims,” *Journal of Finance* 45(3), 959–976. [DOI 10.1111/j.1540-6261.1990.tb05114.x](https://doi.org/10.1111/j.1540-6261.1990.tb05114.x).
- **[S03]** CME Group (2026), “Implications of WTI Oil Futures in Backwardation Amid the Supply Crunch.” [CME analysis](https://www.cmegroup.com/insights/economic-research/2026/implications-of-wti-oil-futures-in-backwardation-amid-the-supply-crunch.html).
- **[S04]** CME Group, [WTI Crude Oil Futures product and contract sizes](https://www.cmegroup.com/markets/energy/wti-crude-oil-futures.contractSpecs.html) (CL 1,000 bbl; MCL 100 bbl; QM 500 bbl; exchange rules govern).
- **[S05]** EIA (2020-04-27), [Low liquidity and limited storage pushed WTI prices below zero](https://www.eia.gov/todayinenergy/detail.php?id=43495&mod=article_inline).
- **[S06]** CFTC (2020-11-23), [Interim WTI April 20 report press release](https://www.cftc.gov/PressRoom/PressReleases/8315-20).
- **[S07]** CME Clearing Advisory 20-171 (2020-04-21), [Switch to Bachelier effective April 22, 2020](https://www.cmegroup.com/notices/clearing/2020/04/Chadv20-171.html) (for listed energy options).
- **[S08]** CME Group, [Understanding Natural Gas Risk Management Spreads & Storage](https://www.cmegroup.com/education/courses/introduction-to-energy/introduction-to-natural-gas/understanding-natural-gas-risk-management-spreads-storage).
- **[S09]** Basu, D., and Miffre, J. (2013), “Capturing the risk premium of commodity futures: The role of hedging pressure,” *Journal of Banking & Finance* 37(7), 2652–2664. [DOI 10.1016/j.jbankfin.2013.02.031](https://doi.org/10.1016/j.jbankfin.2013.02.031).
- **[S10]** Szymanowska, M., de Roon, F., Nijman, T., and van den Goorbergh, R. (2014), “An Anatomy of Commodity Futures Risk Premia,” *Journal of Finance* 69(1), 453–482. [DOI 10.1111/jofi.12096](https://doi.org/10.1111/jofi.12096).
- **[S11]** Borovkova, S. (2006), “Detecting market transitions and energy futures risk management using principal components,” *European Journal of Finance* 12(6–7), 495–512. [DOI 10.1080/13518470500377380](https://doi.org/10.1080/13518470500377380).
- **[S12]** CME Group, [Trading Energy Calendar Spread Options](https://www.cmegroup.com/articles/whitepapers/trading-energy-calendar-spread-options.html).
- **[S13]** Schneider, L., and Tavin, B. (2018), “From the Samuelson volatility effect to a Samuelson correlation effect,” *Journal of Banking & Finance* 95, 185–202. [DOI 10.1016/j.jbankfin.2016.12.001](https://doi.org/10.1016/j.jbankfin.2016.12.001).
- **[S14]** Frau, C., Fusai, G., and Kyriakou, I. (2025), “Energy commodities and calendar spread options,” *Energy Economics* 151. [RePEc record](https://ideas.repec.org/a/eee/eneeco/v151y2025ics014098832500636x.html).
- **[S15]** Hainaut, D. (2018), “Calendar Spread Exchange Options Pricing with Gaussian Random Fields,” *Risks* 6(3), 77. [DOI 10.3390/risks6030077](https://doi.org/10.3390/risks6030077).
- **[S16]** Johansen, M. R., Lange, N., and Skovmand, D. (2026-10-20), “Arithmetic Models for Commodity Futures, Vanilla, and Calendar Spread Options,” [arXiv:2610.28071](https://arxiv.org/abs/2610.28071) (preprint; peer-review status not independently confirmed).
- **[S17]** CME Group (2024), [Understanding the CME Liquidity Tool Methodology](https://www.cmegroup.com/education/articles-and-reports/understanding-the-cme-liquidity-tool-methodology).
- **[S18]** EIA, [Weekly Petroleum Status Report](https://www.eia.gov/petroleum/supply/weekly/) (weekly release, vintage-aware ingestion).
- **[S19]** EIA, [Weekly Commercial Crude Stocks including Cushing](https://www.eia.gov/dnav/pet/PET_STOC_WSTK_A_EPC0_SAX_MBBL_W.htm).
- **[S20]** EIA, [Natural Gas Data — storage](https://www.eia.gov/naturalgas/data.php).
- **[S21]** CFTC, [Commitments of Traders report methodology and publication timing](https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm).
- **[S22]** CFTC (2026-10-27), [Announces planned semiweekly COT publication](https://www.cftc.gov/PressRoom/PressReleases/9316-26); verify actual historical effective dates.
- **[S23]** CME Group, [Delivery of WTI futures](https://www.cmegroup.com/education/courses/introduction-to-crude-oil/crude-oil-fundamentals/delivery-of-wti-futures).
- **[S24]** CME Group, [SPAN Methodology Overview](https://www.cmegroup.com/solutions/risk-management/performance-bonds-margins/span-methodology-overview.html).
- **[S25]** CME Group, [FX Futures Calendar Spreads FAQ](https://www.cmegroup.com/articles/faqs/frequently-asked-questions-cme-fx-futures-calendar-spreads.html) (specific native-spread execution example; do not generalize to all venues).

**Interpretation notice:** All formulas are conditional on their assumptions, no alpha or realized data have been produced in this document, and no order execution, investment advice, price-source licensing, or proof-of-privacy is implied.
