# RL Execution Agent — research and implementation review

**Model:** RL Execution Agent  
**Experiment:** GF-M73  
**Catalogue route:** https://gefi.io/explore/models/rl-execution-agent  
**Repository issue:** [#185](https://github.com/GenerativeFinance/gefi/issues/185)  
**Review date:** 7 December 2026  
**Status:** Research review; not an experiment result, release approval, or investment recommendation.

## Executive assessment

Optimal execution is a credible and well-scoped reinforcement-learning use case: given a parent order that has already been decided, choose how to distribute child-order quantity through a finite horizon while balancing execution cost, market impact, completion risk and urgency. It is materially narrower than directional trading or autonomous portfolio management.

The current GeFi implementation has progressed beyond a static catalogue mock. The quant engine contains (1) a deterministic bucketed execution simulator and simple baselines, (2) a bounded tabular Q-learning schedule policy trained on declared synthetic scenarios and evaluated on held-out scenarios, and (3) a stress evaluator that adds explicit completion penalties and empirical tail-cost summaries. These components are simulation and arithmetic research tools. They do not route orders, train from market data, or establish live execution quality.

**Recommendation:** retain the product boundary as *schedule recommendation only* and keep GF-M73 at **not_run** / the model unavailable for financial use until the completion objective is aligned between training and evaluation, the benchmark and dataset protocol is preregistered, the simulator is made materially more realistic, and a genuinely held-out empirical study produces uncertainty-aware evidence. Do not describe the current implementation as a validated RL execution product or publish numeric savings as observed performance.

## 1. Scope and product contract

The public page currently describes a research specification, explicitly says it is not runnable or evaluated, and states that the model schedules order slicing but does not route or execute orders. This is the right boundary and should remain prominent.

The intended task is:

- **Given:** a parent order (side, quantity, arrival reference), a finite execution horizon, a participation limit, a forecast of market volume, and information available at each decision time.
- **Decide:** how much of the remaining parent order to schedule in each interval, subject to capacity and completion constraints.
- **Return:** a versioned proposed schedule, expected / estimated execution-cost measures with units and assumptions, completion trajectory, constraint checks, baseline comparisons, provenance and limitations.
- **Not included:** venue selection, broker connectivity, order submission, cancellation, smart order routing, custody, portfolio-level trade selection, or autonomous investment decisions.

A schedule is a recommendation, not a fill. The product must distinguish proposed quantity, simulated feasible quantity, actual broker-reported fills and remaining inventory. It must never imply that a schedule has been executed.

### Public catalogue consistency check

The historical model source labels the model Beta, sets a $499/month price, and describes a simulated slippage-savings estimate. The live page now labels it “Research specification / Not runnable / Not evaluated” and has no sample result. The newer state is safer and more accurate. Before a release, reconcile the old frontmatter (maturity, price, jurisdictions and demo fields) with the canonical platform registry and current availability contract. In particular, the historical demo asks for urgency and benchmark, but the current Python policy contract does not accept those as explicit policy inputs; no user-visible control should imply an effect that is not implemented and tested.

## 2. Research foundations

### 2.1 Classical optimal execution remains the required reference point

The foundational Almgren–Chriss framework formalizes the trade-off between expected transaction cost / market impact and the risk of exposing inventory to price movement over the execution horizon. It provides an interpretable benchmark family and a useful way to expose risk aversion rather than hiding it in an opaque reward. Bertsimas–Lo provides an earlier dynamic-programming treatment of execution costs. These are not straw-man baselines: the RL method should demonstrate where adaptation adds value over transparent schedule optimization.

A minimum benchmark suite should include:

- **TWAP:** equal quantity per time interval; simple time-only reference.
- **VWAP:** quantity allocated in proportion to a declared volume profile; the profile must be available at decision time and its source disclosed.
- **POV / participation:** target a declared fraction of realized or forecast market volume, with explicit cap and completion handling.
- **Arrival-price / implementation-shortfall schedule:** a risk- and urgency-aware benchmark.
- **Almgren–Chriss-style schedule:** calibrated with the same information set and cost assumptions as the learned policy.
- **Front-loaded schedule:** useful as a diagnostic, not a sufficient benchmark by itself.

Report both raw and risk-adjusted outcomes. A strategy can beat TWAP simply by accepting a different completion rate or risk exposure; that is not an apples-to-apples improvement.

### 2.2 RL evidence is promising but heterogeneous

Nevmyvaka, Feng and Kearns (2006) demonstrated a large-scale empirical RL application using millisecond NASDAQ limit-order-book data. Subsequent work has explored Q-learning, deep Q-networks, actor-critic and PPO approaches, and increasingly detailed order-book environments.

The 2023 IJCAI paper *Towards Generalizable Reinforcement Learning for Trade Execution* is particularly relevant to GeFi: it identifies overfitting to a limited set of historical market-context sequences as a central problem in execution RL. It proposes compact context representations and evaluates on a high-fidelity limit-order-book simulator. This directly supports GeFi's insistence on held-out environments, while showing that a small collection of synthetic scenarios is not enough to establish generalization.

Recent work continues to distinguish schedule optimization from full order placement. Cheridito and Weiss (2026) study market and limit order allocation, cancellations and queue-aware limit-order-book state in a simulated market. Their formulation is broader than GeFi's current schedule-only action space; it should be treated as a future research direction, not as evidence that GeFi currently supports order placement. A 2026 systematic review of intraday RL finds heterogeneous tasks, datasets, cost assumptions and validation protocols, and concludes that current evidence does not establish general profitability, robustness or live-deployment readiness.

### 2.3 The market simulator is part of the model

A historical replay simulator is useful for reproducibility, but if the market path is fixed and does not react to the agent's actions, it cannot faithfully represent the endogenous impact of a large order. An interactive agent-based market can model other participants reacting to the strategy, but its behavioural assumptions must themselves be validated. No simulator is a substitute for careful out-of-sample evidence.

The current GeFi simulator is deliberately simpler and transparent. It should be described as a deterministic *accounting / schedule-comparison simulator*, not as a realistic limit order book.

## 3. Audit of the current GeFi implementation

The following observations are based on the repository's simulator, policy and stress handoffs, the corresponding Python modules and tests.

### 3.1 Slice 1 — deterministic simulator (execution-sim-1.0.0)

Implemented:

- Buy / sell orders with integer share quantities and explicit arrival price / currency units.
- 1–390 market buckets, market volume (including explicit missing-liquidity buckets) and mid prices.
- Participation cap, linear temporary impact and linear permanent impact.
- TWAP, forecast-volume VWAP and arrival-front-loaded baselines.
- Explicit clipping / violation counters, after-horizon reporting and quantity conservation.
- Exact rational representations for financial amounts, bps and ratios.
- Scenario comparisons reporting mean and worst shortfall, completion rate and violations.

Important limitations:

- Temporary and permanent impact are linear and stylized; no calibrated nonlinear or transient impact kernel.
- No bid–ask spread, fees, rebates, latency, queue position, order priority, partial-fill process, adverse selection, hidden liquidity, auction mechanics, venue fragmentation or competing-agent response.
- Forecast volume is an input; forecast error and its uncertainty are not modeled.
- The baseline schedule rules and simulator share simplified assumptions. Arithmetic consistency is not external validity.

The handoff explicitly states that the tests are arithmetic conformance tests on synthetic scenarios, not predictive or investment-utility evidence.

### 3.2 Slice 2 — tabular Q-learning (execution-policy-1.0.0)

Implemented:

- Deterministic tabular Q-learning with bounded compute: 2–50 buckets, 1–20 remaining-inventory bins, 1–11 actions and 1–5,000 episodes.
- State is only (bucket, remaining-inventory bin).
- Action is a scalar from a configured grid, applied to the forecast-volume-based capacity for that bucket.
- Constant epsilon-greedy exploration, constant learning rate, deterministic 64-bit LCG and deterministic tie-breaking.
- Training on declared linear-impact scenarios; held-out evaluation on linear and square-root temporary-impact families.
- Held-out content-overlap checks, scenario-access accounting, and cross-checks of the linear stepper against the slice-1 simulator.
- Side-by-side learned / TWAP / VWAP / front-loaded results, with mean and worst shortfall, completion and violations.

Limitations and implications:

1. **The state is deliberately small but market-blind.** It does not observe current price movement, spread, depth, volatility, imbalance, order flow, time-varying liquidity uncertainty or market regime. It can only adapt to time, remaining inventory and the supplied forecast-capacity profile.
2. **The policy is not a deep or continuous-state RL agent.** It is a bounded tabular Q-learning baseline. This is appropriate for a transparent first slice, but product language should say so.
3. **Training and evaluation environment families differ only narrowly.** Training is linear impact; square-root impact is an evaluation-only family. This is a useful perturbation, not broad domain generalization.
4. **The training schedule uses a deterministic round-robin over a small scenario list.** More episodes over the same few scenarios do not create more independent market contexts.
5. **The current reward inherits the simulator's terminal opportunity-cost mark.** The policy handoff itself notes an exploratory under-execution failure and says completion rate must be read alongside cost.
6. **The policy does not model urgency as an explicit parameter.** It also does not choose among limit and market orders. The historical UI's urgency and benchmark controls need a real contract and tests before they are presented as operative inputs.

### 3.3 Slice 3 — stress and completion accounting (execution-stress-1.0.0)

Implemented:

- Base, market-shock and missing-liquidity cases.
- Feasibility classification (completion_feasible, infeasible_full_completion, unavailable_no_liquidity).
- A caller-declared completion penalty, reported separately from the original shortfall.
- Empirical VaR / CVaR-style tail summaries and breakdown by case kind.
- Re-simulation and consistency checks for learned policies.

**Critical objective mismatch:** slice 2 is trained on the unpenalized shortfall objective; slice 3 applies the caller-declared completion penalty only during evaluation. This is diagnostically useful but does not make the learned policy optimize the penalized objective. The stress handoff explicitly says this remains unchanged. A learned policy may therefore optimize a metric that the product later judges incomplete.

The stress evaluator's tail metrics are empirical order statistics over a small, equally weighted, caller-supplied scenario set. With a small number of cases, high-quantile CVaR may collapse to the single worst case. These outputs must not be described as statistically reliable tail-risk estimates.

### 3.4 Current experiment and integration status

- The handoffs keep GF-M73 at experimentStatus not_run.
- Routing is explicitly not_supported_simulation_only.
- requestedAssurance proof_required is blocked as UNSUPPORTED_CAPABILITY; complete-workload proof is unsupported.
- The handoffs say there is no TypeScript / UI integration yet and retain gates #81 (versioned model / numerical contracts), #73 (result envelope and evidence ingestion), and #67 (canonical CI).
- Passing unit tests validate deterministic arithmetic, input bounds, invariants and repeatability. They do not validate predictive performance or execution savings.

Do not promote the model to Beta or show fabricated accuracy / savings metrics based on the current fixtures.

## 4. Recommended model formulation

### 4.1 Objective: cost, risk and completion must be explicit

Use a side-adjusted implementation-shortfall objective relative to the arrival benchmark, decomposed into:

- realized execution cost: spread paid, fees / rebates, temporary impact and price movement between arrival and fills;
- opportunity cost on residual inventory at the deadline;
- explicit completion penalty or a hard terminal completion constraint;
- risk exposure while inventory remains open (e.g. a declared risk-aversion term on inventory and price volatility);
- optional schedule-deviation penalty where a mandate specifies a benchmark trajectory.

A schematic objective is:

J = E[implementation shortfall] + lambda_risk * Risk(inventory path) + lambda_completion * Unfilled(Q)

with units and scaling defined in the model contract. For mandates where full completion is mandatory and feasible, a constrained formulation is preferable to an arbitrary penalty. For infeasible liquidity conditions, return an explicit infeasible / partial-completion outcome rather than reward hacking.

Do not simply tune lambda_completion after observing the holdout. Define its source (client mandate, benchmark policy or preregistered experiment protocol) before evaluation.

### 4.2 State and information set

A future richer schedule policy should consider only information available at decision time:

- parent-order features: side, quantity, remaining quantity / fraction, time remaining, urgency / deadline, benchmark and risk mandate;
- market state: mid / microprice, spread, depth at multiple levels, order-book imbalance, recent returns, realized volatility, volume and trade intensity;
- liquidity state: forecast volume and forecast uncertainty, realized participation, depth resilience and liquidity regime;
- execution history: actual fills, fill ratio, realized shortfall, rejected / expired slices and prior actions.

Use compact, economically motivated features first. Add a feature only when ablation tests show out-of-sample value. Avoid leakage from future realized volume, closing prices or future order-book states.

### 4.3 Action space and safety layer

For the current schedule-only product, keep the action space limited to a proposed participation fraction / child-slice quantity per interval. Enforce:

- integer-share and quantity-conservation rules;
- per-bucket and rolling participation caps;
- deadline / horizon bounds;
- maximum child-order size and notional;
- minimum liquidity and stale-data handling;
- explicit feasibility and residual inventory;
- a deterministic post-policy action validator that rejects or clips invalid proposals and records each intervention.

Do not expand to limit / market order placement, queue management, cancellation or routing until those behaviours are separately specified, simulated, tested and governed. A safety shield is not proof of market safety; it only enforces the constraints actually encoded.

### 4.4 Candidate algorithm progression

A defensible progression is:

1. **Classical reference:** Almgren–Chriss-style schedule and TWAP / VWAP / POV / arrival-price baselines.
2. **Current transparent RL baseline:** retain tabular Q-learning as a reproducible comparator after correcting its objective.
3. **Context-aware policy:** test PPO / actor-critic for bounded continuous participation actions, with a compact causal state representation. A dual-level daily-volume planner plus local interval policy is a relevant research pattern, but should be justified by the asset / venue's intraday volume structure.
4. **Offline RL:** if training from logged market data, test conservative methods (e.g. conservative Q-learning or implicit Q-learning) and behavioural cloning as baselines. Explicitly handle action-support limitations; offline RL must not assume safe extrapolation to actions absent from the logs.
5. **Robustness layer:** evaluate policy selection or adaptation across regimes, but do not allow online adaptation to bypass risk limits or validation.

Do not jump directly to a large deep-RL architecture. First show that additional complexity beats the transparent baseline on genuinely unseen days, symbols and market regimes.

## 5. Data and simulator roadmap

### Phase A — reproducible research dataset

- Select a permitted, licensed, timestamped source with event-level order-book and trade data for the target venue(s). Record vendor, exchange, symbols, date range, timezone, corporate-action handling, message semantics, missing data and licensing.
- Build point-in-time snapshots and event streams with strict causal cutoffs.
- Split chronologically into train / validation / final test; also hold out symbols and distinct volatility / liquidity regimes where the intended deployment universe requires it.
- Apply an embargo / purge around overlapping execution horizons and ensure no future-volume or future-price leakage.
- Preserve immutable dataset identifiers, checksums, transformation versions and source lineage.

Potential research data paths include LOBSTER-style limit-order-book message / book data, exchange-native ITCH feeds under the applicable licence, and properly licensed institutional market-data vendors. Public availability does not imply permission for commercial model training or redistribution.

### Phase B — simulator fidelity

Prioritize, in order:

1. bid / ask spread and side-aware execution prices;
2. fees, rebates, tick size, lot size and venue trading rules;
3. partial fills, volume uncertainty and realistic capacity;
4. latency, decision delay and stale market data;
5. order-book depth and queue position if limit orders are introduced;
6. transient / nonlinear market impact calibrated on permitted data;
7. adverse selection and post-trade markouts;
8. market halts, auctions, volatility interruptions and missing-feed cases;
9. multiple venues and competing-agent response if cross-venue claims are intended.

Use both historical event replay and an interactive agent-based environment where the agent's actions can affect subsequent market states. Validate simulator outputs against held-out real execution observations where permitted. Document where each simulator is valid and where it is not.

## 6. Preregistered experiment protocol

No statistical experiment should begin until the following are versioned and frozen.

### Hypotheses

- **H1 — cost:** the policy reduces implementation shortfall versus each named benchmark at comparable completion and risk.
- **H2 — robustness:** the improvement persists across held-out dates, symbols, volatility regimes and liquidity regimes.
- **H3 — feasibility:** participation, inventory and deadline constraints are respected; incomplete execution is reported and not hidden in cost averages.
- **H4 — stability:** results are not driven by one random seed, one scenario family or a small number of outlier sessions.

### Baselines and controls

Run identical parent orders, arrival references, horizons, market information and execution constraints for all methods. Include TWAP, VWAP, POV, front-loaded diagnostic, arrival-price / implementation-shortfall and calibrated Almgren–Chriss. Include a no-impact / zero-fee sanity case and a deliberately adverse stress case.

### Split and statistical method

- Freeze a chronological training / validation / final-test split before model selection.
- Keep final-test days, symbols and scenario families inaccessible to training and hyperparameter selection.
- Use multiple independent training seeds and report each seed, not just the best one.
- Compare paired per-order / per-session differences; use day- or session-block bootstrap confidence intervals to respect dependence.
- Report sample sizes, exclusions, confidence intervals and effect sizes. Correct for multiple comparisons when many variants are explored.
- Do not tune on the final test set or report the best-performing configuration as if it were preregistered.

### Required metrics

| Dimension | Required reporting |
|---|---|
| Cost | Implementation shortfall (bps and currency), spread cost, fees / rebates, temporary impact, opportunity cost |
| Completion | Filled / unfilled shares, completion rate, deadline misses, infeasible-order rate |
| Risk | Mean, median, dispersion, worst case, VaR / CVaR with sample count and confidence interval |
| Participation | Mean / max participation, cap breaches, rolling participation and schedule deviation |
| Execution quality | Fill rate, time-to-fill, price improvement / deterioration, post-fill markout |
| Robustness | Results by symbol, day, volatility, liquidity, side, order-size / ADV bucket and regime |
| Operational | Inference latency percentiles, data staleness, timeout / fallback rate, reproducibility |

A claim of “savings” should be the paired difference in a named cost metric, with completion matched or explicitly adjusted, sample size, uncertainty interval and exact baseline. Do not collapse all metrics into an opaque accuracy score.

### Acceptance thresholds

Thresholds must be set by the model owner and risk / execution stakeholders before the final holdout is opened. This review intentionally does not invent numerical pass thresholds. At minimum, acceptance requires: no unreported hard-constraint violations; no hidden reduction in completion; positive and statistically defensible net benefit versus the predeclared baseline; stability across held-out regimes; and a documented operational fallback. If the evidence is underpowered or mixed, status is inconclusive, not passed.

## 7. Risk, governance and release controls

Because the current GeFi product only returns a schedule, the platform itself is not presently a market-access router. If a future deployment is connected to broker / venue order entry, responsibility for market access, pre-trade controls, supervision and surveillance must be allocated explicitly with the regulated broker / investment firm. In the US, SEC Rule 15c3-5 requires broker-dealers with market access to establish, document and maintain financial and regulatory risk controls, including controls over order size, price, credit / capital thresholds and authorized access. In the EU, MiFID II Article 17 requires investment firms engaged in algorithmic trading to maintain resilient systems, thresholds and limits, testing, monitoring and business continuity controls. Applicability depends on the actual entity, activity, jurisdiction and arrangement; this document is not legal advice.

Before any production pilot, require:

- named model owner, execution owner and risk approver;
- approved universe, client mandate, side, maximum notional, participation, price bands and deadline;
- deterministic independent pre-trade validation outside the model;
- human approval / broker control for any transition from schedule to order entry;
- immutable recommendation and override logs, versioned inputs and model / configuration digests;
- monitoring for drift, fill degradation, stale data, abnormal participation and repeated incomplete orders;
- kill switch, fallback schedule and rollback procedure;
- periodic revalidation and incident review;
- explicit prohibited-use and jurisdiction policy.

FZKML / proof support should remain explicitly unsupported for policy training, inference and market-execution guarantees unless a specific relation is implemented, independently reviewed and evidenced. A proof of arithmetic or a valid output envelope does not prove economic optimality, data truthfulness or regulatory compliance.

## 8. Prioritized GeFi action plan

| Priority | Action | Exit evidence |
|---|---|---|
| P0 | Align training reward with completion-aware evaluation, or train under a hard completion constraint | Tests showing the trained objective equals the reported objective; counterexample tests for under-execution |
| P0 | Freeze GF-M73 input / output contract and result envelope through #81 / #73 | Versioned schemas, units, provenance, experiment status and failure semantics |
| P0 | Keep model status not_run and unavailable for financial use | Registry and UI status match; no unsupported savings / accuracy claims |
| P1 | Add spread, fees, latency, partial fills, forecast error and nonlinear / transient impact in stages | Calibrated simulator and independent reference fixtures |
| P1 | Add richer causal state and ablation protocol | Feature definitions, point-in-time tests and out-of-sample ablations |
| P1 | Preregister data splits, benchmarks, metrics, thresholds and statistical method | Immutable experiment plan and dataset manifests |
| P1 | Add schedule validator and explicit infeasibility / stale-data / timeout fallbacks | Negative tests, intervention audit trail and operational runbook |
| P2 | Compare tabular Q-learning with PPO / actor-critic and offline-RL baselines | Multi-seed, held-out evidence demonstrating incremental value |
| P2 | Evaluate on interactive agent-based simulation and permitted real execution observations | Simulator validation and external / paper-trading evidence |
| P2 | Reconcile catalogue metadata and UI controls with the actual model contract | No dead controls; correct lifecycle, price, permitted use and disclosure |

**Release decision:** research-only. The current simulator, policy and stress evaluator are valuable foundations for an auditable experiment, but they are not evidence that the model saves slippage in real markets. Complete P0 gates before statistical evaluation; complete P1 gates before any controlled paper-trading pilot; require independent risk approval before considering live use.

## 9. Sources and further reading

1. Almgren, R. and Chriss, N. (2001), [Optimal Execution of Portfolio Transactions](https://doi.org/10.3905/jod.2001.319183), *Journal of Risk*. Foundational cost / risk execution framework.
2. Bertsimas, D. and Lo, A. W. (1998), [Optimal Control of Execution Costs](https://doi.org/10.1023/A:1007410722866), *Journal of Financial Markets*.
3. Nevmyvaka, Y., Feng, Y. and Kearns, M. (2006), [Reinforcement Learning for Optimized Trade Execution](https://www.cis.upenn.edu/~mkearns/papers/rlexec.pdf). Early large-scale empirical RL work on NASDAQ order-book data.
4. Zhang, C. et al. (2023), [Towards Generalizable Reinforcement Learning for Trade Execution](https://www.ijcai.org/proceedings/2023/553), IJCAI. Overfitting, dynamic context and high-fidelity LOB simulation.
5. Kim, S. et al. (2024), [An Adaptive Dual-Level Reinforcement Learning Approach for Optimal Trade Execution](https://doi.org/10.1016/j.eswa.2024.124263), *Expert Systems with Applications*. Hierarchical daily-volume allocation, Transformer and PPO.
6. Mascioli, C. et al. (2024), [A Financial Market Simulation Environment for Trading Agents Using Deep Reinforcement Learning](https://doi.org/10.1145/3677052.3698639), ACM ICAIF. Agent-based market simulation.
7. Ma, S. and Huang, H. (2025), [Robust Reinforcement Learning in Finance: Modeling Market Impact with Elliptic Uncertainty Sets](https://papers.neurips.cc/paper_files/paper/2025/file/3c129892b4f9c8326aba665425a470c5-Paper-Conference.pdf), NeurIPS 2025. Market-impact uncertainty and robustness.
8. Olby, O. et al. (2025), [Right Place, Right Time: Market Simulation-based RL for Execution Optimisation](https://arxiv.org/abs/2510.22206). Reactive agent-based simulation and decomposition of slippage / execution risk.
9. Borjigin, A. and He, C. (2025), [Safe and Compliant Cross-Market Trade Execution via Constrained RL and Zero-Knowledge Audits](https://arxiv.org/abs/2510.04952). Constrained execution, action shielding and auditability; preprint, not a regulatory standard.
10. Cheridito, P. and Weiss, M. (2026), [Reinforcement Learning for Trade Execution with Market and Limit Orders](https://doi.org/10.1080/14697688.2026.2631116), *Quantitative Finance*. Queue-aware market / limit order allocation and actor-critic learning in simulated LOBs.
11. Amorgianiotis, T., Beligiannis, G. N. and Georgopoulos, E. F. (2026), [Evolution and Challenges of Reinforcement Learning in Intraday Algorithmic Trading: A Systematic Literature Review](https://doi.org/10.3390/app162010060), *Applied Sciences*. Evidence heterogeneity and limits on claims of general readiness.
12. US Securities and Exchange Commission, [17 CFR § 240.15c3-5 — Risk Management Controls for Brokers or Dealers with Market Access](https://www.govinfo.gov/content/pkg/CFR-2025-title17-vol4/xhtml/CFR-2025-title17-vol4-sec240-15c3-5.html).
13. European Securities and Markets Authority, [MiFID II Article 17 — Algorithmic Trading](https://www.esma.europa.eu/publications-and-data/interactive-single-rulebook/mifid-ii/article-17-algorithmic-trading).

### Repository evidence reviewed

- _models/rl-execution-agent.md — historical catalogue specification and demo metadata.
- platform/services/quant-engine/EXECUTION-SIM-HANDOFF.md — simulator contract, assumptions, tests and limitations.
- platform/services/quant-engine/EXECUTION-POLICY-HANDOFF.md — Q-learning policy, bounds, held-out protocol and limitations.
- platform/services/quant-engine/EXECUTION-STRESS-HANDOFF.md — stress cases, completion penalty and tail calculations.
- platform/services/quant-engine/gefi_quant/execution_sim.py, execution_policy.py, execution_stress.py and their corresponding tests.
- GitHub issue [#185 — GF-M73](https://github.com/GenerativeFinance/gefi/issues/185), with integration gates #81, #73 and #67.

This review records repository state and published research as of 7 December 2026. Re-run the code / CI audit and refresh external references before using it as a release sign-off.
