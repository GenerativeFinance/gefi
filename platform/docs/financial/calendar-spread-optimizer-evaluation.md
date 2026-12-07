# GF-M63 — Calendar Spread Optimizer: preregistered-study blueprint

**Prepared:** 2026-12-07  
**Status:** Proposed research design, **not a registered or executed GF-M63 experiment**. No real market feed was downloaded or scored for this document.  
**Read with:** [Economic and implementation research](calendar-spread-optimizer-research.md); [GeFi research admission contract](research-admission.md); [Experiment coverage](experiment-coverage.md).

## 1. Question, instruments and falsifiable hypotheses

**Question:** Can a strictly time-valid, execution-aware model predict **changes in the far-minus-near price of a specified pair of listed commodity futures**, net of transaction costs, better than simple calendar/seasonality and carry-based baselines while respecting real contractual and margin constraints?

**H0 (primary):** For a preregistered out-of-time holdout, an eligible candidate selection policy does not improve average *net* per-unit P&L over the best frozen eligible baseline once costs and stated execution assumptions are included.

**H1:** Net P&L improvement after cost is positive and a predeclared block-bootstrap lower confidence bound exceeds zero. This alone does **not** imply a deployable strategy; model/risk/source rights must pass all other gates.

**Secondary research:** Out-of-sample MAE for future spread change, pinball loss for forecast quantiles, tail-loss calibration, coverage under volatility/delivery stresses, transaction-cost sensitivity and explanatory attribution. No single metric can replace the primary comparison.

A futures calendar is **not** a vanilla-option calendar and **not** a CSO (an option on a spread). Separate such populations and hypotheses; do not reuse evaluation labels.

## 2. Proposed experimental population and sample plan

The final protocol must freeze all choices **before viewing the final test labels**. These are design defaults to confirm with licensed data and contracts, not a claim that a dataset is already present:

| Dimension | Proposed choice | Why it must be fixed |
| --- | --- | --- |
| First two markets | NYMEX WTI CL monthly futures; NYMEX Henry Hub NG monthly futures | Tests both petroleum inventory shocks and strong natural-gas seasonal structure |
| Initial pair menu | Adjacent listed delivery months and a 1-vs-3 month pair, only if exact simultaneous quotes exist | Prevents cherry-picking profitable tenors |
| Side | Both long-far/short-near and the reverse, plus no-trade | Direction is a decision; past sign is not forced |
| Horizon | 1, 5 and 10 **trading sessions**, clipped by safe front-leg exit | Reveals short-horizon cost and event tradeoffs |
| Events | Weekly EIA inventory release, rolling COT, and price/term-structure observations with actual `availableAt` | Prevents use of final/revised data before disclosure |
| Labels | Exit-side executable spread P&L for fixed original contracts, or explicit leg-by-leg ledger if a roll occurs | No profit from a continuous-series contract splice |
| Splits | Chronological development, validation and one untouched test by **trade-origin time**; explicit embargo/overlap audit | Avoids overlapping outcome leakage |
| Stress | April 2020 WTI negative prices; gas storage/winter stress; low-liquidity first-notice window | Must not filter valid uncomfortable prices |
| Unit of risk | USD per position and USD per 1,000 underlying units; margin consumption reported separately | A futures spread's price difference is not investor cash exposure |

**No frozen backtest date range is asserted here** because quote rights, data availability, effective trading rule records and event vintages are unverified. Register exact calendar boundaries, jurisdictions, contracts, exchanges, time zones, roll dates, holiday calendars and available history after the dataset is licensed, then freeze them before scoring the final sample. Report excluded periods and reasons, including negatives, without concealing their size.

**Roll-exit policy:** Exit earlier of a fixed days-before-last-trade parameter, first-notice constraint, broker liquidation cutoff, contract-specific delivery rule or quote/volume shutdown. The rule is part of the model configuration and must not be optimized using the test period. Forced-unwind costs and inability to exit before delivery are *failure scenarios*, not ignored rows.

## 3. Exact features, labels and timing

For one pair $i=(n,f)$ at decision `t`:

1. Save contract IDs and a common quote snapshot, `D_{t,i}=F_{t,f}-F_{t,n}` (USD/bbl or USD/MMBtu) and $s_{t,i}=D_{t,i}/\Delta\tau_i$. Negative and zero futures prices are allowed by this observational definition.
2. Calculate $c_{t,i}=\log(F_{t,f}/F_{t,n})/\Delta\tau_i$ **only where both contract prices are positive**; otherwise mark `UNDEFINED_NONPOSITIVE_PRICE`. Do not impute or clip.
3. Seasonality features: delivery month for each leg; historical median, median absolute deviation and quantiles of the *same delivery-month relationship* computed strictly from preceding years. Separate observation time from contract expiry time.
4. Inventory features: source-release vintage; latest previously **published** EIA petroleum/Cushing or natural-gas storage observation; seasonal change vs historical norms, lag. Late observations remain unavailable.
5. Hedging-pressure features (optional): CFTC report **publication time**, not position-as-of Tuesday; the announced 2026 expansion must be treated as a timestamped regime change only when in effect.
6. Market features: lagged curve level/slope/curvature, per-leg and spread bid/ask, book size, ADV/open interest, volatility, realized covariance, roll crowding and event calendar. Avoid timestamping the final settlement as if it were available intraday.
7. Labels: $Y^{gross}_{t,i,h}=Q_i(D_{t+h,i}-D_{t,i})$; $Y^{net}=Y^{gross}-\mathrm{entryCost}-\mathrm{exitCost}-\mathrm{fees}-\mathrm{rollCost}-\mathrm{fundingCost}$; additionally keep a signed per-unit value. Use the *same exact contracts* over a non-roll holding period. For any roll, add a separate executed close/new-open ledger and rebase the P&L attribution.
8. Model input at `t` may use a record `x` only when $eventAt(x)\le t$, $publishedAt(x)\le t$ and $availableAt(x)\le t$, with vendor latency and actual receipt time when applicable. Observation revisions are different vintages.

**Exclusion ledger:** Include missing contract masters, invalid rights, quotes outside tolerance, contract status not tradable, insufficient depth, safety cutoffs, no reliable exit, cross-currency or multiplier mismatch, missing as-of feature vintage, invalid tick or duplicate quote source. Provide count/reason per fold. Do not silently remove losing trades, negative prices or low-liquidity dates.

## 4. Mandatory frozen baselines and candidate approaches

| ID | Baseline / candidate | Required controls |
| --- | --- | --- |
| B0 | **No trade**: zero exposure, zero trade P&L | Primary capital-preservation reference |
| B1 | **Observed slope rule** with fixed sign/threshold chosen on validation only | Must pay executable spread costs |
| B2 | **Seasonal-normalized spread mean reversion**, robust median/MAD and fixed entry/exit thresholds | Same delivery-month history only |
| B3 | **Cost-of-carry fair-spread residual**, with declared fixed financing/storage/convenience-yield assumptions | Residual is not an executable arbitrage |
| M1 | Ridge or robust AR forecast of future $\Delta D$ with inventory/seasonality and shrinkage | Refit on past-only rolling origins |
| M2 | Parsimonious PCA level/slope/curvature + conditional spread covariance | Fit factors on training-only contract panels |
| M3 | Optional constrained gradient-boosted quantile or distributional model | Interpretability, ablation and no use of final holdout for selection |
| M4 | Optional joint generative stress simulator with signed-price support | Must validate tails; not allowed to claim mean alpha without tests |

**Selection protocol:** Fix model families, hyperparameter grids, embargo, costs, execution policy, capital allocation and acceptance criteria before test. Select only using development/validation, record *every attempted configuration*. Freeze candidate once, score on untouched chronological test. If more candidates or markets are inspected, account for multiple testing. A post-hoc new hypothesis needs a new version and a new final holdout.

## 5. Explicit cost and risk model

**Executability**: for a native spread book use the correct spread quote *and* quoted depth; if trading legs separately use side-appropriate bids/asks, actual timestamps and a legging/impact policy. If neither is available, output `not_executable`, no fictitious zero cost. Allow observed settlement mid marks for research/analytics only, not fill claims.

Required lines in a backtest ledger:

- Gross mark-to-mid **per leg** and net balanced spread units;
- entry/roll/exit spread crossing, brokerage and exchange fees;
- depth participation, slippage, impact and adverse selection **with declared versions**;
- variation-margin and liquidity shortfall scenarios, financing cost on collateral if modeled;
- forced liquidation, gap and delivery cutoff outcomes with reasons;
- cumulative net P&L and daily attribution, with a reconciliation identity;
- abstentions caused by missing feed or contract/margin/delivery policy.

If margin schedules or delivery dates are unavailable, **do not** show a leverage-adjusted trade recommendation. Exchange offsets vary across contracts and risk scenarios.

## 6. Preregistered metric contract and proposed acceptance criteria

All reported metrics must name unit, direction, period, count, sample/contract membership, method, confidence interval and exclusions.

| Metric | Unit / computation | Proposed test decision |
| --- | --- | --- |
| Mean net incremental P&L vs frozen best baseline | USD/1,000 underlying units per eligible signal, paired by origin and exact pair | Primary: **95% one-sided** block-bootstrap lower bound of mean improvement $>0$, after multiple-comparison adjustment |
| Mean net P&L vs no-trade | USD/1,000 units per eligible signal | Positive lower bound; report **negative** outcomes honestly |
| Forecast MAE vs B1/B2 and unconditional model | USD/underlying unit | Secondary, report CI; not a substitute for P&L |
| Conditional 10/50/90% quantile pinball loss, empirical coverage | Price units and proportions | Must not be materially miscalibrated by regime; freeze tolerances before test |
| 95% expected shortfall and max drawdown | USD/position plus notional scenario, mark definitions | Must be within preregistered risk limits; missing tail evidence means **inconclusive** |
| Fraction eligible and abstained | proportion with explicit denominator and reasons | Report every market and test epoch, no post-hoc survivorship filter |
| Trading costs and slippage stress | USD and ticks; 1×, 2× and 3× declared costs | Show whether results survive 2× costs; do not conceal a failed sensitivity |
| Exposure and liquidity | multiplier units, contract counts, displayed participation, ADV fraction, margin exposure | Each simulated trade respects frozen hard constraints |

**Intervals:** serially dependent returns require a moving/stationary block bootstrap over *trading dates*, with blocks large enough for overlapping horizons and shared market shocks; also show independent monthly/seasonal cluster sensitivity. If effective sample size is too small for the stated interval, classify `inconclusive` rather than `passed`. Holm-style multiplicity adjustment is one possible preregistered choice across markets/horizons/primary candidates. Frozen thresholds and sampling method belong in the actual GF-M63 protocol, not inferred from this narrative.

**Validation gates before any economic conclusion:** 100% point-in-time and source-rights compliance, every eligible action before the hard delivery exit, full margin/fee ledger availability, price/tick/size unit identities, no future-data leakage, reproducible pinned inputs/engine/environment and all negative-price cases accounted for. A statistically promising strategy **cannot** override failed safety/data gate.

## 7. Synthetic invariants for a reviewer to verify

These are mathematical reference cases and *not* observed or estimated returns.

| Case | Input and expected result |
| --- | --- |
| WTI one-unit price differential | near `70`; far `71` USD/bbl → $D=+1$ (contango for this pair); reverse swap $D=-1$ is not the same signed convention |
| Time-annualized carry domain | for $\Delta\tau=0.25$, $\log(71/70)/0.25=0.056738539967825526$, only when both prices strictly positive |
| Admissible negative contract | near `-37.63`; far `20` → signed $D=57.63$ USD/bbl, logarithmic carry **null** with nonpositive-domain reason; preserve for risk reporting even if pricing branch cannot process |
| Zero price | near `0`; far `2` → $D=2$, log carry **null**; no division by zero annualized roll percentage |
| Price path | entry near `70` far `71`; exit near `70.50` far `72.30`; balanced $Q=1000$ → gross `800 USD` |
| Execution toy | full width `0.04 USD/bbl` per leg at entry and exit, four half-spread crossings and four `$2` fees → cost `88 USD`; net `712 USD` under toy assumptions |
| Contract-size mismatch | short 1 × 500 vs long 1 × 1,000 bbl → reject; short 2 × 500 vs long 1 × 1,000 bbl → valid neutral units |
| Delivery overlap | far delivery begins before near delivery ends → reject under current prototype's nonoverlap rule; exchange-specific model may apply stricter cutoffs |
| Adjusted continuous history | back-adjusted series accepted as *descriptive feature* if documented; never as trade fill or actual contract price |
| Stale quotes | far quote received after decision cutoff, even if exchange timestamp is earlier → reject or unavailable |
| Inventory publication lag | Tuesday observation published Friday cannot be used in a Wednesday origin; link exact released vintage |
| Option taxonomy | option on $(F_n-F_f)$ is **not** a long far / short near pair of vanilla calls; do not claim CSO price from the current Black-76 pair |
| Incomplete feed | no valid quote on either leg/roll date → missing data, not assumed unchanged marks or zero P&L |
| Forced exit stress | if order cannot exit by broker delivery cutoff → explicit blocked/forced-liquidation stress, not a fabricated normal exit |

For deterministic reference comparisons, distinguish existing exact rational-unit tests from the proposed real-data uncertainty experiment.

## 8. How this fits existing GeFi infrastructure

The existing, separately versioned producers are:

- `gefi_quant.calendar_spread.calendar_spread` → `calendar-spread-1.0.1` (provisional price/carry/scenario and a distinct European vanilla option calendar).
- `gefi_quant.calendar_roll_attribution.calendar_roll_attribution` → `calendar-spread-attribution-1.0.0` (costed mark replay from supplied synthetic/observed quotes).
- `tests/test_m63_calendar_spread.py` and `tests/test_m63_calendar_roll_attribution.py` contain deterministic fixtures, not predictive holdout results.

**Suggested local test command from `platform/` when checked out and Python dependencies are present** (not executed in this research PR):

```bash
PYTHONPATH=services/quant-engine:services/quant-engine/tests python -m unittest \
  test_m63_calendar_spread test_m63_calendar_roll_attribution
```

Admit any future empirical study using the existing `platform/docs/financial/research-admission.md` workflow: immutable population snapshot and rights, historical split, explicit origins, pinned model and environment, registered plan/baselines, every retained attempt, final result and reproducible receipts. The current catalogue remains `planned`/unavailable until an authorized project-specific activation; passing arithmetic or creating this research document does not change that.

**No runtime, catalogue status, public metric, CI workflow, protocol, or test was changed by this documentation-only work.** An empirical experiment must be a separate PR with its own data access/rights evidence and actual executed results.

## 9. Acceptance checklist for subsequent implementation PRs

- [ ] Distinct futures / vanilla option calendar / CSO identities and quote conventions
- [ ] Contract master and source rights versioned, validated and retained
- [ ] Calendar, expiry, notice, delivery and broker cutoff tested by exchange/product
- [ ] Signed prices retained; log-carry explicitly nullable for nonpositive contracts
- [ ] Same-time book and availability-time filters prevent lookahead
- [ ] Full native-spread or paired-leg execution assumption disclosed, costs nonzero
- [ ] Exact gross/net accounting against per-leg executable cash ledger and fees
- [ ] Latent carry/seasonality estimates labeled as assumptions, no-arbitrage claim refused
- [ ] Rolling-origin preregistration, real holdout, frozen baselines, discarded and missing population accounted for
- [ ] All attempts, metrics and uncertainty including negative findings retained
- [ ] Independent risk/liquidity/margin/delivery policy and model-version activation
- [ ] Public UI never substitutes a scenario or synthetic fixture for verified live evidence

*Research orientation only. No strategy is running, no historical predictive advantage was established, and this specification does not provide investment advice.*
