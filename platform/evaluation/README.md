# Time-aware evaluation infrastructure (#86)

This standard-library Python harness is separate from Session 03's calc/quant
implementations. It provides historical availability and vintage checks,
chronological splits, label-overlap/embargo rejection, training-only normalization,
explicit historical-universe/delisting exclusions, fixed-seed protocol identity,
same-population baseline MSE, unit/horizon/denominator metadata, declared-cost
reconciliation and immutable holdout-use/version rules.

Run from platform/: `PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -v`.
CI's Python lane also executes these tests. Fixtures are synthetic and no GF model
experiment is advanced. Unknown uncertainty is null; MSE does not provide the
task-specific calibration/tail/regime suites required by each model. A proof
badge never overrides a poor/incomplete evaluation. No numerical financial engine
or durable protocol registry is claimed. Session 01 supplies durable atomic
versions/holdout-use records; Session 03 supplies financial units and model-specific
cost/return semantics and independent known-answer tests.

### Holdout use and evaluation population

- A protocol version allows a single attempt unless `ProtocolLedger.register(..., attempts=...)` froze a list before the first read. Those IDs may represent repeated seeds or fixed sensitivity measurements. New tuning requires a child version and a recorded reason. `holdout_previously_used_by` records earlier uses from every ancestor whose half-open test window overlaps the new one. Reusing an observed holdout is a sensitivity or follow-up measurement. A fresh evaluation needs a disjoint authorized holdout.
- `compare_mse(..., split_manifest=manifest, samples=admitted_samples)` recomputes the split and verifies the complete test population and its labels. Callers supply samples from the admitted snapshot. When both inputs are omitted, `population_binding` is `caller_declared_unverified`.

Run `PYTHONPATH=evaluation python3 evaluation/examples/bound_holdout.py` from
`platform/` for a frozen-attempt, population-bound scoring example and retuned
child ancestry. It is a synthetic reference using the in-memory ledger; see the
[S01/S05/S06 handoff](../docs/financial/hosted-readback-2026-12-06.md) for the
atomic durable operation, retained empirical-study outcome and artifact readback.

### Durable admission handoff

In one database transaction, lock the protocol family by tenant, project and protocol ID. Verify the immutable version digest, parent, predeclared attempt IDs, authorized snapshot and split-manifest digest. Check the proposed attempt and collect the overlapping ancestor uses under the same lock. Insert the immutable holdout-use record with a unique `(tenant, project, protocol, version, attempt)` key. A version with no predeclared attempts allows one such insertion. Commit before delivering holdout data or a read grant. A worker failure after commit retains the consumption record. A retry may recover that record without obtaining a new holdout read.

Exercise two workers concurrently against an undeclared single-use version and expect exactly one committed use. Race two claims for one preregistered ID and expect the same result. Two distinct preregistered IDs may both commit. Attempt IDs added after registration and altered snapshot/split bindings must be rejected before the read. A child version must record any overlapping ancestor use committed before its own claim, including when the immediate parent's window was disjoint.

### GF-M04 yield-curve research

The [GF-M04 evidence review and experiment design](GFM04-RESEARCH-AND-EXPERIMENT-PLAN.md) documents source rights and vintages (ECB, US Treasury/Fed and UK gilt), mathematical forecast targets, DNS/AFNS/macro/ML/generative candidates, baseline definitions and proposed held-out evaluation. It is **research guidance, not a registered or completed experiment**. Read alongside [GF-M04 point-in-time rules](GFM04-POINT-IN-TIME.md), [source qualification](GFM04-GFM05-SOURCE-QUALIFICATION.md) and [ECB input adapter](GFM04-ECB-CURVE-INPUTS.md).

## Portable floating-point fixture replay

From a clean checkout in `platform/`, run
`python evaluation/portable_reference_replay.py --output /tmp/portable-reference-replay.json`
to check the two profiles with reported cross-platform library differences.
The command reruns every pinned independent criterion and records all fresh
observations, archive and input digests, runtime, source, and signed float
differences. Exact archive equality is recorded as its own verdict.

Policy v1 bounds three named float fields. The continuous direct alpha uses
four ULPs of its archived `log1p` value. The two normal-CDF probabilities use
four ULPs at 1.0 as an absolute budget for the unit-scale intermediate in
`0.5 * (1 + erf(...))`. Every other field, including the statistical selection
and trade outcomes, must match exactly. The archived inputs, criteria and
observations stay immutable. The financial tier and historical replay command
retain their existing exact-replay requirements.

## Rolling-origin backtesting (`backtest.py`, Session 09)

`backtest.py` extends the harness without changing it:

- **`rolling_origin`:** builds expanding or sliding folds with a declared step and horizon. Each fold purges training labels that overlap it and applies its embargo.
- **Fold leakage checks:** a feature published after the decision, a vintage published after the decision, a label outside the declared horizon, or a decision after delisting is rejected. A fold with too little training data stays visible as `insufficient_training`.
- **Fold manifests:** each manifest's digest is independent of input order. `verify_manifest` replays it and rejects a forged one.
- **`point_in_time_prices`:** back-adjusts for splits and cash dividends that were announced and ex at or before the decision time. It never applies a later announcement.
- **`execute_trades`:** fills each trade `latencyBars` after its signal, at the mid price, and applies the declared fee, half-spread, linear impact, and funding or borrow costs (ACT/360).
- **Cost reconciliation:** the identity gross at signal − fees − spread/slippage − funding/borrow − latency = net is exact. When every component is non-negative it also reconciles through `harness.reconcile_costs`.
- **`compare_forecasts`:** compares model and baseline losses on the same population.
  - Uncertainty: a Diebold–Mariano test with Newey–West variance and a seeded circular moving-block bootstrap.
  - Panels: when one entity is scored at several origins, give every row a `cluster` (for example the entity id). The interval then resamples whole clusters. A cluster-robust t statistic (G/(G−1) factor, Student t with G−1 degrees of freedom) replaces Diebold–Mariano. With fewer than 20 clusters the result is reported but always `inconclusive`. Without `cluster`, rows that share an instant add a limitation.
    - Why: on a null panel (expected difference 0, 30 entities × 6 origins, 400 seeds), the moving-block interval is decisive in 48.75% of runs against a nominal 5%. The cluster interval is decisive in 6.75%.
    - It remains somewhat liberal at the minimum: 8.75% with 15 or 20 clusters, 6.5% with 25. Unguarded, 2, 3 and 5 clusters gave 47.5%, 25.5% and 14.75%.
- **`seed_dispersion`:** reports a metric's spread across at least two distinct seeds.

Tests: `evaluation/tests/test_backtest.py` (20 known-answer and null-rate fixtures). They are synthetic and do not advance any GF model experiment. Durable protocol storage is not included, and real universes or market data are not claimed.

## Conditional cash-flow generator experiment (ENG-28, #87, Session 03)

`cashflow_generator_experiment.py` runs the registered protocol `protocols/eng28-cashflow-generator-v1.json`
on the explicit synthetic process `synthetic_cashflow_dgp.py`, comparing `gefi_quant.cashflow_generator`
against a seasonal-naive bootstrap baseline. It builds on `rolling_origin`, `compare_forecasts` and
`seed_dispersion` above, and adds only what a generator needs:
- CRPS with an entity-cluster bootstrap;
- interval and tail calibration;
- zero-cash crossing scoring;
- exact accounting checks and conditional checks.

Every attempt is retained under `results/eng28/`. Results, limitations and commands are in
`ENG-28-CASHFLOW-GENERATOR.md`. The bounded tests are `tests/test_cashflow_generator_experiment.py`.

Follow-ups built only from the retained attempts (no generator run, no re-scoring, no registered criterion changed):
- `eng28_posthoc.py` writes post-hoc analysis `eng28-posthoc-1`. It reproduces the stored secondary comparison exactly, then repeats it with `cluster = entity` (#86 cluster resampling). The output is `results/eng28/posthoc/eng28-posthoc-1-clustered-secondary.json`.
- `eng28_failure_report.py` writes descriptive report `eng28-failure-report-1`. It covers where the generator lost to the baseline, where its intervals were too narrow, and the evidence on zero-cash outcomes, with entity-cluster intervals. The outputs are `results/eng28/posthoc/eng28-failure-report-1.json` and `ENG-28-FAILURE-CASES.md`.
- `eng28_handoff.py` writes the Session 02 handoff `eng28-snapshot-1.0.0` under `results/eng28/handoff/`. It contains:
  - snapshot records with stable ids, `eventTime`, `availableAt` and `vintageId`;
  - the research split with train / validation / test / context / excluded parts;
  - per-unit conditioning history at each origin, plus every excluded unit with its registered reason;
  - a manifest of 14 checks, including that every history record was available by its unit's origin.
- Tests for all three: `tests/test_eng28_handoff.py`.

## GF-M06 credit calibration study (#119, Session 09)

`credit_calibration_experiment.py` runs the registered protocol `protocols/gfm06-credit-calibration-v1.json` on the
explicit synthetic loan process `synthetic_loan_dgp.py`. It fits `gefi_quant.credit_oracle.fit_scorecard` on training
lenders and dates only, scores with `score_borrower`, and compares against the training default rate.

It answers how often loans scored at 10% actually default within 12 months, for:
- a later origination period;
- held-out lenders.

It reports PR-AUC, Brier score, calibration tables and a loan-level worked example. Immature and censored loans are
counted out of every denominator.

Attempts are retained under `results/gfm06-credit-calibration/`. Results and limitations are in
`GFM06-CREDIT-CALIBRATION.md`. The PR-CI tests are `tests/test_credit_calibration_experiment.py`.

## GF-M09 vendor incident-replay experiment (#122, Session 03)

`gfm09_vendor_replay_experiment.py` runs the registered protocol `protocols/gfm09-vendor-incident-replay-v1.json` on
the explicit synthetic vendor process `synthetic_vendor_risk_dgp.py`. It does the following, with the producer modules
unchanged:
- chooses rule weights from a declared grid on training vendors and dates only;
- has the composite from `gefi_quant.vendor_risk.assess_vendors` review exactly as many holdout vendors per checkpoint
  as the producer's `incident_history_baseline`;
- compares the material incidents each policy flags in advance.

The primary criterion is the detection-rate difference, with a vendor-cluster bootstrap. Invariant criteria check
that expired evidence is never current, that the score decomposes exactly, that assessments are point-in-time, that
the runner reproduces `replay_incidents`, and that `proof_required` is isolated.

Attempts are retained under `results/gfm09-vendor-incident-replay/`. Results and limitations are in
`GFM09-VENDOR-INCIDENT-REPLAY.md`. The PR-CI tests are `tests/test_gfm09_vendor_replay_experiment.py`.

## GF-M10 fraud-graph ranking experiment (#123, Session 03)

`gfm10_fraud_graph_experiment.py` runs the registered protocol `protocols/gfm10-fraud-graph-v1.json` on the explicit
synthetic payment-graph process `synthetic_fraud_graph_dgp.py`. It does the following, with the producer modules
unchanged:
- chooses a rule configuration from a declared grid on the training population only;
- scores an entity-disjoint holdout point-in-time with `gefi_quant.fraud_graph_eval.evaluate_alert_curves`;
- compares the result with ranking by payment amount.

The primary criterion is the average-precision difference, using conservative tie bounds and an identity-cluster
bootstrap. Invariant criteria check future-edge leakage, holdout disconnection, ranking reproduction, and
proof_required and cross-tenant isolation.

Attempts are retained under `results/gfm10-fraud-graph/`. Results and limitations are in `GFM10-FRAUD-GRAPH.md`.
The PR-CI tests are `tests/test_gfm10_fraud_graph_experiment.py`.

## GF-M08 mortgage competing-risk study (#121, Session 09)

`mortgage_competing_risk_experiment.py` runs the registered protocol `protocols/gfm08-mortgage-competing-risk-v1.json`
on the explicit synthetic mortgage process `synthetic_mortgage_dgp.py`. It fits `gefi_quant.mortgage_hazard.fit_hazards`
on training servicers, vintages and months only, projects each test loan with `project_mortgage` under a scenario
matched to its realised rates and house prices, and compares against constant training hazards.

Default and prepayment are scored as competing outcomes, by vintage and servicer, for:
- later vintages;
- held-out servicers;
- a later calendar period.

Scores use Aalen-Johansen incidence, IPCW integrated Brier scores and expected-versus-realised investor cash. Right
censoring (servicing transfer, the data as-of date, the training cutoff) and the observation window are declared in the
protocol.

Attempts are retained under `results/gfm08-mortgage-competing-risk/`. Results and limitations are in
`GFM08-MORTGAGE-COMPETING-RISK.md`. The PR-CI tests are `tests/test_mortgage_competing_risk_experiment.py`.

## GF-M15 KYB entity-resolution experiment (#128, Session 03)

`gfm15_kyb_experiment.py` runs the registered protocol `protocols/gfm15-kyb-entity-resolution-v1.json` on the synthetic
KYB cases of `synthetic_kyb_graph_dgp.py`. Each case is one subject company with nested holdings, cycles, partial and
missing owners, conflicting and stale reports, name variants, decoys and late filings.

The runner works in three steps:
1. It chooses `kyb_graph`'s merge threshold on training cases.
2. It scores held-out cases once with `evaluate_entity_matching` and `analyse_kyb_graph` (unchanged), and compares
   pair F1 with the exact-name baseline under a case bootstrap.
3. It checks false `complete` coverage, exact ownership on correctly resolved cases, termination, point-in-time
   withholding, entry-point agreement, `proof_required` and partition overlap.

Attempts are retained under `results/gfm15-kyb-entity-resolution/`. Results and limitations are in
`GFM15-KYB-ENTITY-RESOLUTION.md`. The PR-CI tests are `tests/test_gfm15_kyb_experiment.py`.

## GF-M12 claim-photo reuse experiment (#125, Session 03)

`gfm12_claim_image_experiment.py` runs the registered protocol `protocols/gfm12-claim-image-reuse-v1.json` on the
synthetic claims of `synthetic_claim_image_dgp.py`, whose photos are rendered and transformed with Pillow. It computes
the registered caller perceptual hash, chooses the near-duplicate threshold on training claimants, and screens the
held-out claimants once with `gefi_quant.claim_anomaly` (unchanged). It compares pair F1 against the exact-hash
baseline under an image-cluster bootstrap and runs the leakage, size-limit, metadata, point-in-time, reproduction and
`proof_required` checks.

Attempts are retained under `results/gfm12-claim-image-reuse/`. Results, limitations and a reproducibility note on
photo noise are in `GFM12-CLAIM-IMAGE-REUSE.md`. The PR-CI tests are `tests/test_gfm12_claim_image_experiment.py`.

## GF-M14 payment-routing experiment (#127, Session 03)

`gfm14_payment_routing_experiment.py` runs the registered protocol `protocols/gfm14-payment-routing-v1.json` on the
synthetic corridor world of `synthetic_payment_corridor_dgp.py`. The world declares wires, hubs and fintechs, and plays
routes out with frictions the router does not see: cut-off waits, failures, settlement noise, undisclosed deductions
and requotes.

The runner works in three steps:
1. It chooses `maxHops` on training days.
2. It asks `payment_router.recommend_route` (`min_cost`, unchanged) for every held-out payment, executes the
   recommendation and the `cheapest_direct` baseline in the world, and compares realised landed amounts under a
   payment-day bootstrap.
3. It checks leg arithmetic, feasibility, planted expired and after-request quotes, `evaluate_routes` agreement,
   `proof_required` and partition overlap.

Attempts are retained under `results/gfm14-payment-routing/`. Results and limitations are in
`GFM14-PAYMENT-ROUTING.md`. The PR-CI tests are `tests/test_gfm14_payment_routing_experiment.py`.

## GF-M02 minimum-variance experiment (#115, Session 03)

`gfm02_portfolio_experiment.py` runs the registered protocol `protocols/gfm02-min-variance-v1.json` on the synthetic
four-asset universes of `synthetic_asset_returns_dgp.py`, which have regime-switching correlation, drifting volatility
and fat tails.

The runner works in three steps:
1. It chooses the covariance window and ridge on training months.
2. On held-out months it rebalances every six months with `portfolio_optimiser`'s long-only minimum-variance weights
   (unchanged), and compares realised variance with equal weight under a universe bootstrap.
3. It verifies every solution exactly (budget, bounds, KKT, variance identity) and checks the declared refusals, a
   turnover-cap plant, `proof_required` and partition overlap.

Attempts are retained under `results/gfm02-min-variance/`. Results and limitations are in `GFM02-MIN-VARIANCE.md`. The
PR-CI tests are `tests/test_gfm02_portfolio_experiment.py`.

## GF-M07 liquidity early-warning experiment (#120, Session 03)

`gfm07_liquidity_experiment.py` runs the registered protocol `protocols/gfm07-liquidity-early-warning-v1.json` on the
synthetic treasuries of `synthetic_liquidity_firms_dgp.py`. Each firm is hit by a stress event of hidden severity:
receipt defaults and delays, unscheduled draws, collateral fire sales and release slips.

The runner works in three steps:
1. Each method chooses its scenario on training firms.
2. On held-out firms it compares `liquidity_stress`'s dated ladder (unchanged) with a cash-over-net-outflow survival
   ratio as 30-day early warnings, by balanced accuracy under a firm bootstrap.
3. It reconciles and independently replays every ladder, and checks collateral non-duplication, scenario lineage,
   severity monotonicity, declared refusals, `proof_required` and partition overlap.

Attempts are retained under `results/gfm07-liquidity-early-warning/`. Results and limitations are in
`GFM07-LIQUIDITY-EARLY-WARNING.md`. The PR-CI tests are `tests/test_gfm07_liquidity_experiment.py`.

## GF-M51 trend-following experiment (#163, Session 03)

`gfm51_trend_experiment.py` runs the registered protocol `protocols/gfm51-trend-following-v1.json` on the synthetic
roll-adjusted futures of `synthetic_futures_trend_dgp.py`: a trend world whose drift persists in Markov regimes, and a
null world with the same volatility and no drift.

The runner works in three steps:
1. It chooses one rule and window from seven `trend_following` settings on training markets of the trend world.
2. It scores that setting once on held-out trend markets (annualised net Sharpe minus the producer's buy-and-hold
   baseline, market bootstrap) and reports the same difference on held-out null markets as a false-positive control.
3. It replays every held-out run independently (roll-aware returns, signals, lagged exposures, costs), truncates
   future bars to check that past exposures never change, and checks roll and parameter refusals, `proof_required`
   and partition overlap.

Attempts are retained under `results/gfm51-trend-following/`. Results and limitations are in
`GFM51-TREND-FOLLOWING.md`. The PR-CI tests are `tests/test_gfm51_trend_experiment.py`.
