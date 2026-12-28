# Strategy Construction Engine (GF-M75) — research dossier and validation roadmap

**Research date:** 8 December 2026  
**Model:** [Strategy Construction Engine](https://gefi.io/explore/models/strategy-construction-engine) · GF-M75 · signals and proposed positions only  
**Current product status:** Research specification / planned; not a customer-runnable portfolio construction service  
**Evidence status:** Deterministic synthetic numerical reference suites pass; registered investment experiment is **not run**; complete-workload proof is unsupported  
**Scope:** Research review of the currently declared deterministic strategy-construction producers, their exact numerical scope, portfolio-construction literature, governance requirements, and the validation needed before customer-facing use.

> **Important boundary.** This document is not investment advice, a return forecast, proof of alpha, or an instruction to trade. Synthetic examples and test fixtures establish arithmetic conformance only. The model does not place, route, or execute orders, custody assets, or establish market-data rights or client authorization.

## Executive findings

1. **The signal-to-position pipeline is useful, but it must not be described as an already validated investment strategy.** The legacy model page says it accepts “any” alpha signal, uses live GARCH/EGARCH volatility, provides four generic cost shapes, stores versioned configuration history, and produces “institutional-grade” final sizes. The current registered producer does not substantiate those product claims. It accepts caller-supplied, dated signal scores, a caller-supplied annualised volatility map, current holdings, prices, lot sizes, exposure constraints and cost declarations. Those are deterministic caller inputs, not live feeds or fitted forecasts.
2. **The current base constructor is a bounded deterministic reference, not a general-purpose convex optimiser.** `strategy-construction-1.0.0` computes score/volatility target weights, clips per-asset bounds, applies proportional gross scaling, rounds positions toward zero to whole lots, calculates costs once on final trades, and reports an explicitly diagonal volatility penalty. Its constraint projection is a deterministic heuristic; a feasible output on its declared path is not proof of a globally optimal portfolio.
3. **The nonlinear-cost layer improves cost-aware sizing but remains separable.** `strategy-nonlinear-costs-1.0.0` searches each asset's lot grid between current holdings and baseline target using declared convex piecewise marginal costs and power-law impact (supported exponents 1.5 and 2). It is not a joint multi-asset optimiser. It can report a rejected book without proving global infeasibility, and full-workload proof is unsupported.
4. **A newer joint-lot branch is a distinct, narrower capability.** The current open repository work for issue #187 adds `strategy-joint-lots-1.0.0`, bounded to 1–3 assets and at most 20,000 declared hold-or-lot combinations, with exact joint enumeration, full covariance, post-cost cash constraints, turnover and supplied liquidity constraints. It is an explicitly finite search, not a scalable continuous optimizer or a complete production service. This document records it as an engineering extension under review, not as a basis for retroactively describing the deployed model page or changing the baseline declaration.
5. **The evidence is conformance evidence, not investment validation.** The public synthetic reference suite records 12 passing methods for the base constructor and 13 passing methods for nonlinear-cost selection. The observed artifacts themselves record `experimentStatus: not_run`, `assurance: unsupported_complete_workload`, `sourceIdentityStatus: caller_declared_not_registry_verified`, `executionStatus: not_executed_separate_authorised_system`, and `computationStatus: computed_provisional`. These flags matter more than any attractive output in a fixture.
6. **The central quantitative risk is estimation error and model selection.** Mean-variance portfolios can be highly sensitive to expected-return and covariance estimation; naive diversification can compare favourably out of sample. Trading costs, liquidity, turnover, market impact, financing, borrow, constraints, data revisions and model-selection bias all need separate evidence.
7. **Recommended publication posture:** describe the engine as a deterministic research/reference pipeline with finite supported cases; publish exact inputs, objective, constraints, cost mechanics, evidence states and failure conditions; do not claim returns, accuracy, a general optimisation optimum, live volatility, federation, or automated execution.

## 1. Product definition and current implementation audit

### 1.1 What the engine is for

A strategy-construction engine converts a supplied signal or ranking into an explicit, constrained proposal for portfolio exposures and position sizes. It is the “implementation layer” between a signal hypothesis and a portfolio: portfolio weights, bounds, gross/net exposure, costs, turnover, liquidity and lot sizes can materially alter the book implied by a raw signal.

The separation is important:

- **Signal generation** asks which assets appear attractive or risky, using a separately defined signal model and information timestamp.
- **Risk estimation** supplies volatility or a covariance matrix, including its estimation window and as-of date.
- **Construction** maps those inputs and a declared objective into desired exposures under constraints.
- **Sizing and cost modelling** translate target exposures into lots and estimate transaction costs.
- **Execution** is a separate authorised system that must manage orders, market access, fills, cancellations, partial fills and operational controls.
- **Performance evaluation** requires actual or realistically simulated post-decision fills and later outcomes. It cannot be inferred from a construction result.

A single result must preserve these distinctions; a target position is not a trade, a trade proposal is not an execution, and a declared objective value is not realised P&L.

### 1.2 Existing base producer: strategy-construction-1.0.0

The version declaration identifies `gefi_quant.strategy_construction` and `construct` as the deterministic base entry point. The declared operation is supplied-signal portfolio construction with diagonal risk and a proportional cost baseline.

**Inputs visible in the registered reference interface**

- Decision date; signal horizon in calendar days (1–3,660) and maximum signal age (0–3,660).
- Up to 500 asset signals, each with an asset identifier, decimal score, as-of date and horizon.
- One portfolio currency; NAV in integer minor units; up to 500 holdings with asset identifier, price in minor units, lot size and signed current shares.
- A caller-declared risk-model ID/version and annualised volatility by asset.
- Target gross exposure; per-asset lower and upper bounds; maximum gross and minimum/maximum net exposure.
- Caller-declared proportional cost rate and ADV in shares/day.
- Objective parameters `alphaScale` and `riskAversion`.
- Requested assurance is `none` for the published reference interface.

**Processing stages evidenced in the observed artifact**

1. Signal validation: reject or retain explicit exclusion reasons for stale signals, incompatible horizons and missing values.
2. Risk scaling: compute score/volatility quantities and raw weights for eligible assets.
3. Constraint projection: clip weights to asset bounds and apply a gross scale. It does not solve arbitrary joint constraints.
4. Lot sizing: convert exposures to integer shares and round toward zero to whole lots; keep residual cash and report rounding breaches.
5. Cost calculation: calculate cost on final signed trade quantities, with exact rational money arithmetic.
6. Objective decomposition: report expected-alpha term, diagonal variance penalty and cost/NAV term, plus one-way turnover.

The fixture describes score/vol scaling as `score / annualisedVol`, then uses caller-declared scaling/objective inputs. The output explicitly labels risk scope as diagonal-only and the objective as a dimensionless declared composite, not a forecast.

**What the base producer does not establish**

- No live market data, model registry verification or signal-source licensing.
- No GARCH/EGARCH estimation, volatility calibration, covariance or correlation modelling.
- No proof that clipped and scaled weights solve the general constrained optimisation problem.
- No FX conversion, financing, borrow availability/cost, tax, multi-period path or realised execution.
- No real order routing, direct market access or custody.
- No market-tested expected returns or investment-performance experiment.
- No full-workload proof or complete assurance evidence.

### 1.3 Nonlinear cost producer: strategy-nonlinear-costs-1.0.0

The GF-M75 declaration identifies `gefi_quant.strategy_nonlinear_costs.construct_with_convex_costs`. It takes the base construction inputs plus a separately declared convex cost model.

The cost model has up to 20 ordered participation tiers, each with a marginal rate and an optional participation boundary; impact exponent is restricted to `1.5` or `2`. The implementation checks declared convexity using nondecreasing tier rates and an exponent at least one. Its cost representation includes proportional notional costs and participation-dependent market impact; the declaration defines the impact component as a power law in trade size relative to ADV. The `1.5` case uses exact rational square roots or a certified upper enclosure; money is not calculated in binary floating point.

**Search scope:** separable per-asset lot grid between current holdings and baseline targets. The objective improvement from an additional lot is compared with its incremental cost. A partial rebalance can be preferred when marginal cost rises with participation. The search reports when its declared candidate domain is over budget or unsupported; it must not convert an unavailable search into a fabricated infeasibility result.

**Important limitation:** because selection is per asset rather than joint, the result may be suboptimal for a portfolio with cross-asset net, cash, correlation or group interactions. It should not be labelled a joint convex optimum. The declaration expressly states that it is not full covariance, financing, multi-period realised outcomes, Black–Litterman, CVaR, reinforcement learning or generative strategy.

### 1.4 Joint lot construction: separate engineering extension

The current repository pull request associated with issue #187 describes `strategy-joint-lots-1.0.0` as a separate bounded joint search:

- 1–3 assets, with no more than 20,000 declared hold-or-lot combinations.
- Exact joint enumeration of supported lots.
- Supplied full covariance, checked for positive-semidefinite validity.
- Position bounds, supplied liquidity, gross ceiling, net band, one-way turnover and cash *after* a single fee charge included during candidate selection.
- Frozen or excluded signals retain explicit reasons; a rejected proposal does not prove global infeasibility outside the supported finite domain.
- Deterministic tie-breaking and exact rational serialization.

The linked issue/PR description reports a synthetic hand case in which a separable solution violates a net constraint while a joint feasible alternative is found. It also reports independent small-grid comparisons and a full supported 20,000-point example. Those are engineering test claims in the pull request, not a registered investment study and not evidence of returns.

Do not combine all three contracts into one vague “engine supports full covariance and nonlinear costs for 500 assets” claim. The declarations and accepted runtime contract must remain versioned and distinct.

## 2. Quantitative foundations

### 2.1 Mean-variance portfolio selection

The classical Markowitz framework chooses portfolio weights by trading off expected return and variance. A common form is:

\[
\max_w\quad \mu^\top w - \frac{\lambda}{2} w^\top\Sigma w
\]

subject to portfolio constraints such as:

\[
\mathbf{1}^\top w = 1,\quad l_i\le w_i\le u_i,\quad Aw\le b.
\]

Here, \(\mu\) is an expected-return vector, \(\Sigma\) is the return covariance matrix, and \(\lambda\) controls risk aversion. This is a framework, not a guarantee that expected returns or covariance can be estimated reliably. It also differs from a signal-score/volatility heuristic: a score needs an explicit scale and interpretation before it can be treated as an expected return.

For a fully invested long-only portfolio with a reliable PSD covariance matrix and convex constraints, the mean-variance problem is a convex quadratic programme. Shorting, leverage, market-impact, cardinality, integer lots, fixed costs or non-convex constraints can change the problem class and require different methods or approximations.

### 2.2 Diagonal risk is not portfolio covariance risk

The diagonal approximation is:

\[
\sigma_p^2 \approx \sum_i w_i^2\sigma_i^2.
\]

The full-covariance form is:

\[
\sigma_p^2 = w^\top\Sigma w
=\sum_i w_i^2\sigma_i^2 + 2\sum_{i<j}w_iw_j\sigma_{ij}.
\]

The omitted cross terms can be material: diversification benefits and concentration risks arise precisely because asset returns co-move. The diagonal approximation can be a controlled baseline or a useful fallback when the only declared risk inputs are volatilities, but it cannot be called a full portfolio risk model. A full covariance path also needs aligned asset ordering, common timestamps/frequency, missing-data policy, positive-semidefinite checks, regularisation decisions and versioned provenance.

### 2.3 Signal scaling is not expected-return estimation

The base pipeline uses caller-provided scores and volatility values. Even if a `score / volatility` ratio is dimensionally plausible under a declared convention, the score may be a rank, classifier margin, forecast, discretionary input or arbitrary model output. These are not interchangeable.

Before using scores as expected-return proxies, specify:

- target variable and horizon;
- model definition, training sample and prediction timestamp;
- scale and units (e.g. expected excess return as a fraction over a stated horizon, not a unitless rank);
- calibration and stability by instrument, market regime and time;
- treatment of uncertainty, missing scores and conflicting signals;
- whether the signal is comparable across assets and currencies.

A rank can be transformed into a portfolio heuristic, but the resulting objective is a ranking-based utility functional, not expected return. Keep field names and labels honest.

### 2.4 Risk estimation and covariance conditioning

Sample covariance estimates can be noisy, especially when the number of assets is large relative to the available time series. Inverting an ill-conditioned covariance matrix amplifies estimation error. Shrinkage estimators such as Ledoit–Wolf combine sample covariance with a structured target to improve conditioning under their assumptions. That is a candidate method for a future full-covariance track, not a claim about the present producer.

### 2.5 Transaction costs and market impact

A useful stylised decomposition is:

\[
C_i(q_i) = |q_i|p_i\,r_i + \eta_i p_i |q_i|\left(\frac{|q_i|}{ADV_i}\right)^{\alpha-1},
\]

where \(q_i\) is signed trade quantity, \(p_i\) is price, \(r_i\) is a proportional rate, \(ADV_i\) is average daily volume in shares and \(\eta_i,\alpha\) define an impact model. This is a modelling form, not a universal market-impact law. Execution cost depends on venue, order type, participation, volatility, spread, urgency, intraday profile, order-book liquidity, information leakage and market regime.

The nonlinear-cost version supports explicit declared tiers and exponents. It does not fit these parameters to real execution data or demonstrate that caller-supplied ADV and cost rates are reliable. Cost should be measured as an estimate with provenance and uncertainty, not presented as an exact observed fee.

### 2.6 Turnover and trade sizing

A portfolio with target weights is not enough. A rebalance requires current holdings and a defined NAV/price timestamp. For signed trade notional \(\Delta_i\), one-way turnover may be defined as:

\[
TO=\frac{\sum_i |\Delta_i|}{2\,NAV}.
\]

This convention must be explicit: sources sometimes report one-way turnover without the factor of two, or use buys only. Compare metrics only after normalising definitions. Include cash and residuals after whole-lot rounding; distinguish desired exposure from final exposure.

## 3. Literature review and transferability

| Source | Main contribution | Relevance | Transferability caveat |
| --- | --- | --- | --- |
| Markowitz (1952), *Portfolio Selection* | Formalises portfolio diversification using expected return and covariance risk | Theoretical foundation for portfolio construction and risk-return trade-offs | Does not make supplied signal scores forecasts or solve GeFi's integer/cost-specific implementation |
| Markowitz (1959), *Portfolio Selection: Efficient Diversification of Investments* | Develops portfolio analysis for institutional investors | Connects construction to investor objectives and constraints | Practical estimation, constraints and implementation remain empirical problems |
| DeMiguel, Garlappi & Uppal (2009), “Optimal Versus Naive Diversification” | Across 14 mean-variance variants and seven empirical datasets, no method consistently outperformed 1/N on Sharpe ratio, certainty-equivalent return or turnover | Strong warning to compare complex construction with simple, investable baselines | Their sample and methods are not GeFi GF-M75; result is not a proof that 1/N is always superior |
| Ledoit & Wolf (2004), “A Well-Conditioned Estimator for Large-Dimensional Covariance Matrices” | Proposes a shrinkage covariance estimator with improved conditioning properties | Supports shrinkage as a candidate covariance estimation route | Does not validate any GeFi covariance feed or portfolio performance |
| Almgren & Chriss (2001), “Optimal Execution of Portfolio Transactions” | Frames execution as a trade-off between volatility risk and temporary/permanent market impact | Explains why target construction and execution schedule should be separate but connected | GeFi does not implement or validate Almgren–Chriss execution |
| Lobo, Fazel & Boyd (2007), “Portfolio Optimization with Linear and Fixed Transaction Costs” | Shows convex methods handle linear costs and risk constraints; fixed fees and discount breakpoints require relaxations/heuristics | Clarifies when transaction-cost optimisation is convex and when it is not | GeFi's finite integer lot search is a different algorithm and needs its own guarantees |
| Bailey et al. (2017), “The Probability of Backtest Overfitting” | Proposes combinatorially symmetric cross-validation to assess strategy-selection overfitting | Motivates logging the full candidate search and selection process | PBO is not a substitute for point-in-time data, a genuine out-of-time holdout or an executable simulation |

### Implications

- Keep a simple 1/N or policy benchmark and a current-holdings/no-trade baseline.
- Report whether the portfolio method improves the declared metric *after* estimated costs and relative to matched constraints.
- Do not optimise expected return, risk, turnover, impact and constraints with inputs estimated on the same data without validation.
- Record all candidate models and hyperparameters, not only the selected winner.
- Treat academic evidence as rationale for testing, not evidence that GF-M75 performs.

## 4. Data contract and provenance

A production-grade construction proposal needs more than numbers. Each input should be bound to an owner-authorised, immutable, time-aware source record.

### 4.1 Signals

For every asset signal retain asset ID, value, units/meaning, source model and version, created-at timestamp, `asOf` timestamp, horizon, publication/availability time, upstream dataset/model evidence IDs, missingness and applicable data rights. Avoid point-in-time leakage: a score calculated from a filing or price revision published after the decision date must not enter an earlier run.

### 4.2 Holdings, prices and NAV

Retain account/portfolio identity, base currency, NAV, cash, position quantities, contract multipliers, price source, price timestamp, corporate-action handling, stale price policy and whether holdings include unsettled trades. For derivatives, options and futures the stock-share contract is insufficient: multipliers, expiry, settlement, margin, deliverables, Greeks and currency conversion must be defined.

### 4.3 Risk data

Retain the risk model ID/version, estimation window, data frequency, return convention, annualisation convention, as-of timestamp, instrument alignment, outlier/winsorisation rules, missing-data policy, covariance method/regularisation and matrix diagnostics. A full-covariance run should make the covariance matrix and canonical asset ordering resolvable from the immutable run record.

### 4.4 Trading costs and liquidity

Retain the cost model ID/version, source, calibration population, effective date, venue, ADV window, volume unit, spread/commission/tax assumptions, participation tiers, impact parameter, borrow/funding assumptions, market regime, uncertainty and stale-data threshold. ADV is a scale proxy, not a guarantee that the amount can be traded. For large participation the model should warn or abstain when the estimation domain is exceeded.

### 4.5 Ownership, licensing and privacy

Every portfolio, signal, market-data and model input must have an explicit permitted-use basis, tenant/owner scope, jurisdiction, retention and deletion policy, and export controls. A caller-declared model ID is not proof of registry admission; caller-supplied data is not automatically licensed for inference, storage, aggregation, training or resale. Multi-client or federated workflows require approved data rights and an independently reviewable aggregation/privacy design.

### 4.6 Run identity and replay

A replayable run should record:

- immutable input and output canonical hashes;
- producer version and source/dependency hashes;
- schema and stage versions;
- configuration and objective parameters;
- decision timestamp and data availability timestamps;
- caller/tenant authorisation references;
- all warnings, exclusions, abstentions and failure states;
- assurance/evidence state and independent verifier reference.

Do not accept user-asserted output hashes or status flags as authoritative. The server must bind permitted input snapshots and the canonical result bytes to the run/receipt.

## 5. Objective and constraint design

A generic objective can be written as:

\[
\max_w \quad \underbrace{\alpha^\top w}_{\text{signal value}}
-\underbrace{\frac{\lambda}{2}w^\top\Sigma w}_{\text{risk penalty}}
-\underbrace{\frac{C(w-w_0)}{NAV}}_{\text{cost penalty}}
-\underbrace{\gamma\,TO(w,w_0)}_{\text{turnover penalty}},
\]

subject to bounds and portfolio-level constraints. Here \(w_0\) is the current portfolio, and each term must have a declared unit and scale. Avoid double-counting turnover if the transaction-cost model already prices the same mechanism.

Common constraints:

- individual position bounds and concentration caps;
- long-only or explicit shorting/borrow constraints;
- gross and net exposure;
- sector, country, currency, issuer, duration or factor exposure limits;
- liquidity/participation limits and minimum tradable lot;
- cash, margin, collateral and financing;
- portfolio volatility, drawdown or tail-risk constraints;
- turnover and rebalance budgets;
- mandate, benchmark and client-specific restrictions.

A feasibility result needs a precise domain: which constraints were enforced, on which asset universe, in what units, with what cost treatment, and whether the answer is continuous, integer-lot or heuristic. If rounding breaks a constraint, retain the breach and withhold the claim that the final book is feasible. If the search budget is exceeded, return an unavailable/resource-limit state, not “infeasible”.

## 6. Risk and failure analysis

| Risk | Why it matters | Required treatment |
| --- | --- | --- |
| Signal leakage / stale signal | Uses future or no-longer-valid information | Strict as-of and maximum-age gates; preserve exclusion reason |
| Uncalibrated score | Signal magnitude is not an expected return | Require explicit target, scale, calibration and holdout validation |
| Covariance estimation error | Small estimation changes can cause large weight changes | Shrinkage/robustness checks, condition diagnostics, covariance stress |
| Correlation omission | Diagonal risk ignores diversification and concentration effects | Label diagonal-only; require full covariance or conservative limits for joint-risk claims |
| Cost underestimation | Nominal alpha disappears after spread, impact, borrow, fees or taxes | Estimate with execution evidence; stress costs and uncertainty |
| Lot rounding | Final weights can breach constraints or leave idle cash | Compute post-rounding residuals and verify all applicable constraints again |
| Infeasible mandate | Bounds, net/gross, cash and liquidity may conflict | Return explicit conflict; do not relax silently |
| Search cutoff | Large finite candidate sets may exceed resource limits | Return unavailable; keep limits separate from infeasibility |
| Overfit / multiple testing | Many parameter combinations can create spurious winners | Preregister, preserve all trials, CSCV/PBO as supplementary analysis, untouched chronological holdout |
| Regime shift / model drift | Estimated relationships and liquidity can change | Monitoring, recalibration approval, drift triggers and rollback |
| Operational misuse | A target may be mistaken for an authorised executable order | Signals-only UI and strict separation from OMS/EMS/DMA |
| Privacy / data rights | Positions and portfolio composition are sensitive | Owner-scoped access, least privilege, purpose limitation, retention and audit |

### 6.1 Required output statuses

The public interface should distinguish at least:

- `computed_provisional`: deterministic calculation completed within the supported declared domain; does not mean approved or executable.
- `excluded`: a particular asset was not used, with a reason such as missing, stale or incompatible signal.
- `infeasible`: the exact declared supported mathematical domain was searched/checked and has no feasible candidate.
- `unavailable`: inputs are unsupported, data are missing, resource bound is exceeded, or the requested assurance is not implemented.
- `not_run`: no calculation or experiment has been executed.
- `proposal_only_no_orders`: a proposal was returned; no order was sent or executed.

Do not replace null with zero or map an unsupported assurance request to a successful status.

## 7. Validation programme before investment or product claims

### Gate 0 — Contract integrity

- Freeze the producer, dependency tree, declaration and input/output schema.
- Validate units, decimal ranges, asset-key alignment, dates, integer overflow, money/currency and missing values.
- Add schema-negative tests for duplicate IDs, unknown properties, future signals, stale signals and impossible cost/lot declarations.
- Verify deterministic replay, input immutability, stable asset ordering and canonical serialization.

### Gate 1 — Numerical conformance

Use independently implemented oracles and hand calculations for each supported mathematical branch.

- Base constructor: score/vol scaling, bounds, gross scaling, net-band conflicts, residual cash, lot rounding, one-time cost and objective decomposition.
- Nonlinear costs: one-tier reduction to the proportional baseline; piecewise marginal-cost transitions; exponents 1.5 and 2; exact/certified impact arithmetic; candidate-bound and refusal cases.
- Joint lots: exhaustive small grids vs independent enumeration; positive, negative, zero and singular correlations; covariance PSD validation; post-cost cash; gross/net bands; liquidity; turnover; tie-breaks and asset-order invariance.
- Property tests: no negative money from nonnegative cost inputs, exact budget identity, no silent input mutation, deterministic output and no constraint false-pass after rounding.
- Verify resource ceilings and worst-case work using measured end-to-end profiles; candidate count is not equivalent to a hard CPU/memory safety limit.

### Gate 2 — Data and cost reality

- Secure documented rights for point-in-time prices, corporate actions, fundamentals/signals, ADV, spreads and execution data.
- Reconcile price/volume adjustments and venue/session calendars.
- Validate signal publication timestamps against each decision timestamp.
- Calibrate spread/impact/participation models against independent fills; separate parameter fit and holdout periods.
- Include commission, fees, taxes, FX, borrow, funding, financing, roll, margin and contract-specific charges as applicable.
- Report data coverage and abstention rates; no stale or absent input may silently become zero.

### Gate 3 — Registered investment experiment

Pre-register before looking at holdout results:

**Population and universe:** asset classes, exchanges, instruments, liquidity and survivorship rules, delisted securities, currency, calendar and inclusion/exclusion criteria.

**Decision and rebalancing:** information cut-off, rebalance frequency, execution delay, price/volume availability, market/limit policy, order lifetime, partial fills, failed fills, cash handling and corporate actions.

**Candidate strategies:** no-trade/current holdings, equal-weight (1/N), volatility-weighted baseline, signal-only ranking with simple sizing, base GF-M75, nonlinear-cost GF-M75 and joint-lot variant. Every candidate must use the same investable universe and comparable constraint/fee assumptions.

**Primary outcomes:** out-of-sample net-of-cost return or utility relative to baseline, volatility, drawdown, turnover and capacity. Report gross and net separately, plus transaction-cost attribution.

**Secondary outcomes:** full-covariance ex-ante risk calibration, constraint breach rate, cash residual, exposure drift, forecast/signal calibration, stability and model latency.

**Splits:** chronological training/development/validation/test, purging/embargo for overlapping horizons, point-in-time feature creation, untouched final holdout. Use grouped splits where issuer, asset, client or time clusters could leak across folds.

**Multiple testing:** log every configuration, strategy, universe, lookback, constraint, cost parameter and failed attempt. Predefine the parameter budget. Report deflated Sharpe or PBO/CSCV as supplementary selection diagnostics, not as replacements for out-of-time evidence.

**Uncertainty:** confidence intervals that respect serial dependence and cross-asset clustering; bootstrap at the portfolio/time block or cluster level; show subperiod and regime results with sample counts.

**Robustness:** stress wider spreads and higher impact, lower ADV, gaps, volatility shocks, correlation spikes, stale inputs, delayed execution, borrow unavailable and liquidity dry-up. Test sensitivity to covariance estimator, signal scale, turnover and constraints.

**Acceptance:** thresholds should be approved before study execution. A pass requires a positive, economically meaningful and stable net-of-cost outcome versus predeclared baselines without unacceptable drawdown, capacity or constraint failures. No universal numerical threshold is invented here.

### Gate 4 — Shadow and controlled rollout

Only after research approval: run an owner-authorised shadow process using current licensed data, reconcile every target with holdings and an authorised execution system, measure estimated vs realised costs, and monitor drift and abstentions. A separate investment governance and legal approval is required before any use that constitutes advice or discretionary portfolio management. A shadow result does not itself authorise order execution.

## 8. Proposed system architecture

1. **Input admission:** authenticate principal, tenant and portfolio owner; resolve immutable signal/risk/price/holdings snapshots; check licenses and point-in-time availability.
2. **Contract validation:** enforce versioned JSON schemas, units, asset alignment, bounds and supported-domain limits before numeric work.
3. **Construction dispatcher:** route to a fixed producer version (base, nonlinear separable, or joint-lot) with its own declaration. Do not let client-supplied labels select arbitrary code.
4. **Deterministic kernel:** perform exact/certified decimal/rational arithmetic for money and costs; preserve canonical asset order and deterministic tie breaks.
5. **Post-condition verifier:** independently recompute cash identity, positions, exposure, costs, turnover and all constraints on the *final rounded book*.
6. **Evidence and receipts:** bind source, input hash, configuration, producer hash, output bytes, execution status and assurance request to immutable run receipts.
7. **Presentation:** show a proposal, input provenance, exclusions, limits, objective components and warnings; no simulated numbers without a visible synthetic label.
8. **Separate execution adapter:** any OMS/EMS integration is separately permissioned, idempotent and approval-gated. It must not be implied by the strategy construction model.

### 8.1 Minimal output structure

A result should preserve at least: `modelId`, `modelVersion`, `configurationHash`, `inputHash`, `decisionDate`, `currency`, `nav`, `computationStatus`, `experimentStatus`, `assuranceStatus`, `executionStatus`, `signalValidation`, `riskInputs`, `constraintResults`, `lotSizing`, `costBreakdown`, `objectiveBreakdown`, `turnover`, `residualCash`, `positionChanges`, `warnings`, `excludedAssets`, and reproducible evidence references.

## 9. Public product disclosure recommendations

The current `_models/strategy-construction-engine.md` should not say:

- “any alpha signal” unless a registry-backed compatibility contract is enforced;
- “GARCH/EGARCH, live” unless there is a versioned live risk-estimation producer with observed current data;
- four generic cost models as if all were implemented in one producer;
- “institutional-grade” or “makes money after costs” as a product outcome;
- version-historied production configurations unless the customer product has a verified audit trail;
- “optimizer” or “optimal” without stating algorithm, search domain and guarantee.

Recommended plain-language positioning:

> **Research specification for signal-to-position construction.** Converts caller-supplied, time-stamped signals, risk inputs, holdings and declared constraints into deterministic position proposals and cost breakdowns within explicitly bounded numerical methods. Base and nonlinear-cost reference producers have synthetic arithmetic conformance tests. A separate limited joint-lot research extension is under review. No live data ingestion, investment-performance validation, complete assurance proof, public runner or order execution is established.

For the marketplace entry, set maturity/status to **Research specification**, use a concise summary consistent with the producer declaration, remove GARCH/EGARCH/live claims, and link to this research dossier. If the UI cannot express producer variants and caveats precisely, omit feature claims rather than flattening different algorithms into a misleading single list.

## 10. Governance and regulatory considerations

This dossier is technical research, not a legal opinion. Applicability depends on the entity, services, client, instrument, jurisdiction and whether the model is used in advice, portfolio management, marketing or execution.

- **US investment adviser marketing:** SEC Rule 206(4)-1 imposes conditions on performance advertising, including hypothetical performance policies, assumptions and risks/limitations disclosures, net/gross performance requirements and recordkeeping. A synthetic test result must not be advertised as a realised client return. Interactive analysis tools have specific treatment; obtain advice on the exact presentation.
- **EU investment firms / MiFID II:** ESMA's suitability guidance expects documented system design, scope and purpose, test strategies and results, change control, monitoring, updates and procedures to detect and deal with algorithm errors. Any recommendation/advisory workflow must also assess client objectives, financial situation and ability to bear losses.
- **GIPS:** where a firm claims GIPS compliance, relevant performance calculations must account for transaction costs; hypothetical/theoretical performance must be labelled and kept distinct from actual performance under applicable provisions.
- **Model risk governance:** document independent validation, ownership, change control, limitations, overrides, monitoring, approval and periodic review. Do not imply regulatory approval or certification because a deterministic reference test passes.
- **Data protection and confidentiality:** positions, orders and portfolio composition may be sensitive personal or commercial information; apply purpose limitation, access scoping, retention controls, and suitable processing agreements.

## 11. Prioritised roadmap

| Priority | Workstream | Deliverable | Release gate |
| --- | --- | --- | --- |
| P0 | Truthful disclosure | Correct public copy; distinguish base, nonlinear and joint variants; publish research and caveats | No unsupported live/optimisation/performance claims |
| P0 | Contract and provenance | Authorised immutable signal, risk, holdings, price and cost snapshots | Point-in-time and ownership checks pass |
| P1 | Numerical assurance | Independent oracles, exhaustive small grids, post-rounding invariant checks | Supported-domain correctness and deterministic replay |
| P1 | Joint-risk support | Explicit covariance estimator/input schema and PSD/conditioning policy | Independent covariance and joint-lot tests |
| P1 | Cost validation | Execution-calibrated costs, spreads, ADV and capacity bounds | Out-of-time cost-error analysis |
| P2 | Registered empirical study | Preregistered design, baselines, final untouched holdout and uncertainty | Meaningful after-cost improvement without risk regressions |
| P2 | Monitoring | Drift, stale-data, liquidity and constraint-breach monitoring | Owner-approved thresholds and rollback |
| P3 | Product integration | Public runner only after access control, evidence receipts and UI boundaries | Security, legal, model-risk and product approval |
| P3 | Execution linkage | Separate OMS/EMS connector with approvals and controls | Explicit authorisation and operational certification |

## 12. Source register

### Repository evidence

- [Strategy Construction Engine public catalogue page](https://gefi.io/explore/models/strategy-construction-engine)
- [Base model page](https://github.com/GenerativeFinance/gefi/blob/main/archive/2026-jekyll-claims/_models/strategy-construction-engine.md)
- [GF-M75 nonlinear-cost version declaration](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/declarations/strategy-nonlinear-costs-1.0.0.json)
- [Base constructor tests](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/reference_studies/strategy-construction-2026-12-04-tests.txt)
- [Base constructor observed synthetic reference](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/reference_studies/strategy-construction-2026-12-04-observed.json)
- [Nonlinear-cost tests](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/reference_studies/strategy-nonlinear-costs-2026-12-04-tests.txt)
- [Nonlinear-cost observed synthetic reference](https://github.com/GenerativeFinance/gefi/blob/main/platform/services/quant-engine/tests/reference_studies/strategy-nonlinear-costs-2026-12-04-observed.json)
- [Issue #187 — bounded joint strategy construction](https://github.com/GenerativeFinance/gefi/issues/187)
- [PR #732 — joint strategy portfolios with covariance and post-cost cash limits](https://github.com/GenerativeFinance/gefi/pull/732)

### Academic and technical literature

1. Harry Markowitz (1952), [“Portfolio Selection”](https://doi.org/10.1111/j.1540-6261.1952.tb01525.x), *The Journal of Finance*, 7(1), 77–91.
2. Harry Markowitz (1959), [*Portfolio Selection: Efficient Diversification of Investments*](https://www.jstor.org/stable/j.ctt1bh4c8h), Yale University Press.
3. Victor DeMiguel, Lorenzo Garlappi & Raman Uppal (2009), [“Optimal Versus Naive Diversification: How Inefficient is the 1/N Portfolio Strategy?”](https://doi.org/10.1093/rfs/hhm075), *Review of Financial Studies*, 22(5), 1915–1953.
4. Olivier Ledoit & Michael Wolf (2004), [“A Well-Conditioned Estimator for Large-Dimensional Covariance Matrices”](https://doi.org/10.1016/S0047-259X(03)00096-4), *Journal of Multivariate Analysis*, 88(2), 365–411.
5. Robert Almgren & Neil Chriss (2001), [“Optimal Execution of Portfolio Transactions”](https://doi.org/10.21314/JOR.2001.041), *Journal of Risk*.
6. Miguel Sousa Lobo, Maryam Fazel & Stephen Boyd (2007), [“Portfolio Optimization with Linear and Fixed Transaction Costs”](https://doi.org/10.1007/s10479-006-0145-1), *Annals of Operations Research*, 152, 341–365.
7. David H. Bailey, Jonathan M. Borwein, Marcos López de Prado & Qiji Jim Zhu (2017), [“The Probability of Backtest Overfitting”](https://doi.org/10.21314/jcf.2016.322), *Journal of Computational Finance*.

### Governance and implementation references

8. US SEC, [Investment Adviser Marketing Compliance Guide](https://www.sec.gov/resources-small-businesses/small-business-compliance-guides/investment-adviser-marketing).
9. US SEC Division of Investment Management, [Marketing Compliance FAQs (updated 15 January 2026)](https://www.sec.gov/rules-regulations/staff-guidance/division-investment-management-frequently-asked-questions/marketing-compliance-frequently-asked-questions).
10. European Securities and Markets Authority, [Guidelines on Certain Aspects of the MiFID II Suitability Requirements](https://www.esma.europa.eu/sites/default/files/2023-04/ESMA35-43-3172_Guidelines_on_certain_aspects_of_the_MiFID_II_suitability_requirements.pdf).
11. CFA Institute / GIPS Standards, [GIPS Standards Handbook for Firms](https://www.gipsstandards.org/standards/gips-standards-for-firms/gips-standards-handbook-for-firms/).

---

**Conclusion:** GF-M75 has a meaningful deterministic numerical foundation and a promising bounded research path, but the evidence presently supports arithmetic/reference conformance—not a validated alpha strategy, customer-ready optimiser, guaranteed optimum, live market data, or trading execution. Preserve that boundary in the model page, API contract, UI and future validation programme.
