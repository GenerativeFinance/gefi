# Portfolio Optimiser — quantitative research and evidence review

**Model:** GF-M02 · `portfolio-optimiser`  
**Review date:** 7 December 2026  
**Scope:** Public model description at `/explore/models/portfolio-optimiser`, canonical Python producer, registered synthetic experiment, and research literature.

## Executive conclusion

GeFi has a useful, mathematically explicit **bounded long-only minimum-/mean-variance solver**, plus a separately registered and completed synthetic evaluation of its minimum-variance use. The evidence supports a narrow claim: on 40 declared synthetic four-asset universes, the tested minimum-variance workflow reduced held-out variance versus equal weight by 16.0% on average (95% universe-bootstrap interval 8.7%–23.8%). It did not win in every universe (26/40).

It does **not** currently support the broad product description historically associated with this slug. The canonical producer accepts at most four assets, does not implement Black–Litterman or risk parity, does not estimate returns/covariance from market data, does not charge transaction costs, does not round to executable lots, and does not demonstrate real-market or institutional-federation benefit. The registered experiment uses synthetic data only. Complete-workload proof is explicitly unsupported.

The canonical public page already treats the model as a research specification and says it is not runnable. This review strengthens that position with a link to the evidence and precise scope, rather than promoting it to GA or copying historical marketing claims into the current platform.

## 1. What the current implementation actually does

The version declaration is `portfolio-optimiser-1.0.0`, entry point `gefi_quant.portfolio_optimiser.portfolio_optimiser`, experiment GF-M02. The producer solves a convex quadratic programme over a compact, fully invested, long-only feasible set.

### Supported problem

- **Universe:** 1–4 uniquely identified assets; one currency.
- **Budget:** fully invested, `sum(weights) = 1`.
- **Objectives:** minimum variance, or `riskAversion / 2 × effectiveVariance − expectedReturn` (the documented risk-aversion policy requires a positive value).
- **Inputs:** caller-supplied expected returns and covariance, exact decimal strings, aligned asset identifiers, currency, as-of dates, simple-return period and explicit units.
- **Covariance validation:** exact symmetry and positive-semidefinite checks; no implicit estimator or PSD repair. An optional, explicit non-negative diagonal ridge is applied to the objective covariance.
- **Constraints:** per-asset lower/upper bounds; up to two overlapping group caps; optional current weights and maximum one-way turnover `sum(abs(w − currentWeights))/2`.
- **Solver:** exhaustive enumeration of independent active faces (up to n−1 inequalities) with exact rational Gaussian elimination. Feasible candidates are compared using exact objective values. Deterministic lexicographic tie-breaking is declared.
- **Outputs:** rational weights, exposures in minor currency units, objective, expected return, original/effective variance, approximate volatility, budget residual, constraint slacks/binding flags and one-way turnover.
- **Failure semantics:** infeasible valid constraints return `infeasible` with null weights; malformed or inconsistent market inputs raise controlled numerical errors. `proof_required` is blocked with `UNSUPPORTED_CAPABILITY`.

The exact-rational solver is an excellent foundation for bounded correctness and reproducibility. Its exhaustive active-face design is deliberately limited to four assets; it is not a 10,000-instrument production optimiser.

### Not implemented by this producer

| Historical or implied claim | Evidence-based status |
|---|---|
| 10,000+ instrument universe | Unsupported by this producer; maximum is four assets |
| Black–Litterman | Not implemented in GF-M02 producer |
| Risk parity | Separate model/problem, not an objective option in this producer |
| Expected-return forecasting | Inputs are supplied by caller; no forecast estimator is evaluated |
| Covariance estimation from live/history market data | Caller supplies covariance; the experiment has a separate synthetic sample-covariance pipeline |
| Sector, country, factor, ESG and counterparty constraints | Only per-asset bounds and up to two generic group caps are implemented |
| Cardinality / top-N selection | Not implemented |
| Transaction-cost penalty | Not implemented; turnover is reported, not monetised |
| Executable trading weights | No lot, minimum trade, liquidity or order-rounding layer |
| Federated institutional prior | Not part of the tested GF-M02 experiment or producer |
| Complete-workload zero-knowledge proof | Explicitly unsupported; proof-required calls are blocked |
| Live API / self-service execution | Canonical inventory currently marks this model as a research specification, not runnable |

The model's version declaration also states that asset identity is caller-declared, not registry-verified, and the permitted use is research comparison under supplied assumptions.

## 2. Experiment GF-M02: what was tested

The registered protocol `gfm02-min-variance-v1` asked whether long-only minimum-variance weights estimated from trailing sample covariance realise lower out-of-sample variance than a 25% equal-weight portfolio on declared synthetic four-asset universes.

### Design

- 40 synthetic universes, 300 monthly observations each.
- Four assets per universe, one market factor and one sector factor, drifting idiosyncratic volatility, two-state calm/stress regime and common Student-t(5) scale.
- Training and holdout are chronological and non-overlapping. Each decision uses only the trailing window available before that decision; holdings are held as a constant mix for six months.
- Window (24 or 60 months) and ridge (0 or 0.5× mean sample variance) are selected on training data only.
- Equal weight is the primary baseline. Inverse-variance and a 40%-capped variant are descriptive comparators.
- 1,000 universe-bootstrap replications, seed 2001, percentile 95% interval.
- The final attempt is retained as `final-attempt-1.json`; it is not overwritten by a later run.

### Final holdout results

| Measure | Result |
|---|---:|
| Mean per-universe variance reduction vs equal weight | **16.02%** |
| 95% universe-bootstrap interval | **8.66%–23.76%** |
| Universes with lower realised variance than equal weight | **26 / 40** |
| Mean realised annualised volatility, optimiser | **18.16%** |
| Mean realised annualised volatility, equal weight | **20.15%** |
| Mean maximum asset weight | 62.47% |
| Share of weights exactly zero | 24.94% |
| Mean one-way turnover per rebalance | 6.79% |
| Mean variance reduction, 40%-capped variant vs equal weight | 10.33% |
| Mean variance reduction, inverse-variance vs equal weight | 12.85% |
| Additional reduction vs inverse-variance | 5.46% (interval 1.22%–9.71%) |
| Median predicted / realised variance ratio | 0.84 |

The selected training configuration was a 60-month trailing window and zero ridge. The model improved the primary risk metric on average, but 14 of 40 universes had worse realised variance than equal weight. Concentration is material: the mean maximum weight was approximately 62.5%, and about one quarter of weights were zero. The median predicted-to-realised variance ratio of 0.84 indicates that in-sample variance understated subsequent realised variance in the typical universe.

### Engineering invariants

The final experiment reports:

- 1,600 exact-rational optimality/budget/bounds/variance checks, zero violations.
- 160 planted malformed, asymmetric, non-PSD, future-dated and infeasible-input refusals, zero failures.
- 40 turnover-cap plants, zero violations.
- 40 universes solved, zero failed solves or unexpected exceptions.
- Zero training/holdout overlap.
- `proof_required` correctly blocked as unsupported.

These results support numerical conformance for the tested scope. They do not establish real-market performance, investment utility, predictive return alpha, or privacy assurance.

### Critical interpretation

The 16.0% figure is **variance reduction in synthetic data**, not CAGR uplift, excess return, Sharpe improvement or client outcome. It must not be presented as a +1.8 percentage-point CAGR improvement. The experiment did not evaluate mean-variance expected-return forecasts, Black–Litterman views, risk parity, trading costs, taxes, real assets, cross-currency portfolios or universes larger than four assets.

The protocol and attempt are reproducible artifacts in the repository. See:
- `platform/evaluation/GFM02-MIN-VARIANCE.md`
- `platform/evaluation/protocols/gfm02-min-variance-v1.json`
- `platform/evaluation/results/gfm02-min-variance/final-attempt-1.json`
- `platform/services/quant-engine/PORTFOLIO-OPTIMISER-HANDOFF.md`
- `platform/services/quant-engine/declarations/portfolio-optimiser-1.0.0.json`

## 3. Quantitative-finance research and design implications

### Mean–variance optimisation

Markowitz's framework minimises portfolio variance for a target expected return, or maximises a risk-adjusted objective subject to constraints. In practice, the result is highly sensitive to estimates of expected returns and covariances. A mathematically exact solver cannot remove estimation error in its inputs.

For a fully invested weight vector (w), expected return vector (mu), covariance matrix (Sigma), and risk-aversion parameter (lambda), a common formulation is:

[
\min_w \quad \frac{\lambda}{2}w^T\Sigma w - \mu^T w
\]

subject to budget, bounds and mandate constraints. GeFi's current mean-variance objective is of this form for supplied (mu) and effective covariance. The current GF-M02 experiment tests only the minimum-variance case, where (mu) is unused.

### Covariance estimation and shrinkage

Sample covariance is noisy, especially when the number of assets is large relative to the number of observations. Ledoit and Wolf show why shrinkage can improve covariance estimation for portfolio construction by reducing estimation error in the sample covariance matrix. GeFi's synthetic experiment compares a small, predeclared diagonal-ridge grid; this is not equivalent to implementing or validating a Ledoit–Wolf estimator.

Recommended next step: implement a separately versioned estimator with explicit sample window, missing-data policy, return convention, shrinkage target/intensity, point-in-time cutoff and diagnostics. Compare sample covariance, diagonal ridge and Ledoit–Wolf on the same training-only and held-out populations.

### Black–Litterman

Black–Litterman combines a market-equilibrium prior with investor views and view-confidence assumptions, then feeds the posterior expected returns into portfolio construction. It is not simply a third solver toggle. A credible implementation needs a declared equilibrium portfolio and risk-aversion convention, market-cap or other prior weights, view matrix (P), view vector (Q), view uncertainty (Omega), prior uncertainty scaling (	au), units/horizon consistency, and treatment of correlated views.

GeFi should implement it as a distinct, versioned expected-return construction method, with independent known-answer fixtures and view-confidence sensitivity analysis. It must not be claimed as supported until the implementation and experiment exist.

### Risk parity

Equal-risk-contribution portfolios seek weights whose Euler risk contributions are equal (or proportional to declared risk budgets). With volatility risk, contribution depends on (w_i(\Sigma w)_i/\sigma_p), not simply on equal capital weights. Risk parity is a distinct nonlinear/convex-reformulated optimisation problem, with different assumptions and edge cases from minimum variance.

The repository contains a distinct risk-parity model. Its existence does not mean GF-M02 has risk-parity mode. Keep product identity, version and evidence separate; cross-model comparison should use the same data, constraints, rebalance schedule and cost model.

### Constraints and implementation reality

Institutional portfolio construction requires more than a solver's mathematical feasibility:

- **Mandate constraints:** long-only/short limits, leverage, issuer/sector/country/factor/ESG limits and restricted lists.
- **Trading constraints:** turnover, minimum trade sizes, lot sizes, cash balances, market liquidity, participation rates, borrow availability and settlement.
- **Portfolio state:** existing positions, pending orders, corporate actions, stale prices, currency conversion and accrued cash.
- **Operational controls:** pre-trade checks, approval workflow, deterministic run identity, stale-input refusal and immutable audit evidence.

Constraints should be incorporated into the optimisation or explicitly handled in a documented post-optimisation execution layer. A post-hoc clipping/normalisation step can violate budget, turnover or other constraints and must not be described as a constrained optimum.

## 4. Evaluation plan before real investment claims

The synthetic GF-M02 experiment is a valuable first stage. The next empirical stage should be separately registered before any holdout is inspected.

1. **Data rights and provenance:** use permitted, licensed point-in-time price/total-return data; preserve corporate actions, delisted securities and historical universe membership. Record source, vintage, retrieval time, currency, calendar and asset identifiers.
2. **Point-in-time correctness:** ensure every feature, price, classification and benchmark constituent was available at the decision timestamp. Reject future-dated inputs and revised vintages unavailable then.
3. **Chronological validation:** use rolling-origin train/validation/test partitions, purging/embargo where labels overlap, and a fresh untouched final holdout. Record every holdout access and protocol version.
4. **Baselines:** equal weight, inverse volatility, market-cap weight, constrained minimum variance, and a simple policy portfolio appropriate to the mandate. Use the same universe, data, dates and constraints.
5. **Costs and capacity:** include commissions, bid/ask spread, market impact, borrow/funding, FX, taxes where applicable, slippage, latency and turnover. Stress cost assumptions and liquidity capacity.
6. **Metrics:** realised volatility and variance, maximum drawdown, downside deviation, Sharpe/Sortino, tail loss/expected shortfall, turnover, concentration, constraint violations, net return and tracking error. Report uncertainty and per-regime/per-universe distributions, not only averages.
7. **Robustness:** vary estimation window, shrinkage, risk aversion, bounds, universe, rebalance frequency, stress regimes and missing-data treatment. Measure weight instability and sensitivity to small input perturbations.
8. **Operational acceptance:** benchmark p50/p95/p99 solve time on declared hardware and universe sizes; concurrency, timeout and memory; deterministic replay; stale-data and malformed-input behavior; run/audit integration.
9. **Independent review:** review model assumptions, data rights, validation design, implementation and use limitations before any advisory or execution use.

CFA Institute's model-validation guidance highlights look-ahead and survivorship bias as material threats to backtest validity. The GeFi evaluation framework already has chronological split and point-in-time infrastructure that should be reused rather than creating a second validation framework.

## 5. Federated-learning claims: separate research track

Institutional positioning data may be commercially useful, but it cannot be treated as an automatic upgrade to the current optimiser. A federated deployment needs a precisely defined shared learning objective and contribution signal; local data rights and participant consent; authenticated independent participant identity; secure aggregation; differential-privacy accounting where required; poisoning/Byzantine robustness; non-IID evaluation; participant dropout/quorum policy; and measurable lift on a common held-out benchmark.

Krum and median/trimmed aggregation methods have assumptions and failure modes, particularly when participants are non-IID. Robust aggregation is not a blanket proof against poisoning or collusion. A claim that gradients never leave an institution is not sufficient to establish privacy: gradients and updates can themselves leak information, and the threat model must cover metadata, updates, aggregation, logs, backups and operator access.

Do not publish a number of institutions, federated performance lift, Shapley-based revenue share, or confidentiality guarantee as a verified feature until the current platform's participant identity, privacy accounting, secure aggregation and empirical evaluation evidence are linked to the model version.

## 6. Recommended product-page positioning

Recommended one-line description:

> A research-stage, bounded portfolio allocation solver that computes fully invested long-only minimum-variance or mean-variance weights for up to four aligned assets, with explicit covariance validation, per-asset and group limits, and optional turnover constraints.

Recommended status:
- Availability: **Research specification** (not runnable on customer portfolios).
- Evidence: **Synthetic minimum-variance evaluation passed**, with limitations clearly shown.
- Experiment: **GF-M02**.
- Supported universe: **1–4 assets**, one currency.
- Supported objectives: **minimum variance and supplied-return mean variance**; only minimum variance has a completed synthetic held-out experiment.
- Not supported by this model version: Black–Litterman, risk parity, 10,000+ assets, market-data estimation, executable trades, charged transaction costs, federated prior and complete-workload proof.

The model page should link to the methodology/evidence page and show the 16.0% synthetic variance-reduction result with its interval, sample scope and caveat. Do not use the historic +1.8 pp CAGR, 240 ms solve time, 27 federated participants or $199/mo as proof of the current canonical implementation; those figures are not substantiated by the GF-M02 experiment or producer declaration.

## 7. Primary literature and authoritative references

1. Markowitz, H. (1952), “Portfolio Selection,” *The Journal of Finance*, 7(1), 77–91. [JSTOR DOI 10.2307/2975974](https://doi.org/10.2307/2975974). Foundational mean–variance framework.
2. Black, F. & Litterman, R. (1992), “Global Portfolio Optimization,” *Financial Analysts Journal*, 48(5), 28–43. [DOI 10.2469/faj.v48.n5.28](https://doi.org/10.2469/faj.v48.n5.28). Equilibrium prior and investor-view blending.
3. Maillard, S., Roncalli, T. & Teiletche, J. (2010), “On the Properties of Equally-Weighted Risk Contributions Portfolios,” *The Journal of Portfolio Management*, 36(4), 60–70. [DOI 10.3905/jpm.2010.36.4.060](https://doi.org/10.3905/jpm.2010.36.4.060). Equal risk contribution.
4. Ledoit, O. & Wolf, M. (2004), “Honey, I Shrunk the Sample Covariance Matrix,” *The Journal of Portfolio Management*, 30(4), 110–119. [Author paper and abstract](https://ledoit.net/honey_abstract.htm). Covariance shrinkage.
5. Kolm, P. N., Tütüncü, R. & Fabozzi, F. J. (2014), “60 Years of Portfolio Optimization: Practical Challenges and Current Trends,” *European Journal of Operational Research*, 234(2), 356–371. [DOI 10.1016/j.ejor.2013.10.060](https://doi.org/10.1016/j.ejor.2013.10.060). Practical constraints, costs and estimation sensitivity.
6. CFA Institute Research Foundation, *Investment Model Validation: A Guide for Practitioners*. [PDF](https://rpc.cfainstitute.org/-/media/documents/article/rf-brief/investment-model-validation.pdf). Backtest bias, model validation and practitioner controls.
7. Daniel, G., Sornette, D. & Wohrmann, P. (2008), “Look-Ahead Benchmark Bias in Portfolio Performance Evaluation.” [ETH Zürich record](https://www.research-collection.ethz.ch/entities/publication/0ce9a498-006b-4375-8b63-1c4966780ecd). Historical benchmark-constituent bias.
8. “A Survey of Trustworthy Federated Learning: Issues, Solutions, and Challenges” (ACM, 2024). [DOI 10.1145/3678181](https://doi.org/10.1145/3678181). Robust aggregation and FL threat models.

## 8. Repository sources and reproducibility

All implementation and experiment claims in this review are grounded in the current repository:

- [GF-M02 experiment report](../../evaluation/GFM02-MIN-VARIANCE.md)
- [Registered protocol](../../evaluation/protocols/gfm02-min-variance-v1.json)
- [Final attempt artifact](../../evaluation/results/gfm02-min-variance/final-attempt-1.json)
- [Producer handoff](../../services/quant-engine/PORTFOLIO-OPTIMISER-HANDOFF.md)
- [Model-version declaration](../../services/quant-engine/declarations/portfolio-optimiser-1.0.0.json)
- [Producer implementation](../../services/quant-engine/gefi_quant/portfolio_optimiser.py)
- [Reference tests](../../services/quant-engine/tests/test_portfolio_optimiser.py)

This document is research and product-disclosure guidance. It does not change the model implementation, promote its availability, certify compliance, establish investment performance or authorise live trading.
