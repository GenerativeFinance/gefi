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
  - Panels: when one entity is scored at several origins, give every row a `cluster` (for example the entity id). The interval then resamples whole clusters, and a cluster-robust t statistic (G/(G−1) factor) replaces Diebold–Mariano. Without `cluster`, rows that share a timestamp add a limitation.
    - Why: on a null panel (expected difference 0, 30 entities × 6 origins, 400 seeds), the moving-block interval is decisive in 49% of runs against a nominal 5%. The cluster interval is decisive in 6.75%: slightly liberal with 30 clusters.
  - Breakdowns: by fold, regime and tail (worst cases, expected shortfall), plus interval coverage, pinball loss and failure cases.
  - Status: missing forecasts make the result `incomplete`. An interval that straddles zero is `inconclusive`. A proof status never changes the outcome.
- **`seed_dispersion`:** reports a metric's spread across at least two distinct seeds.

Tests: `evaluation/tests/test_backtest.py` (18 known-answer and null-rate fixtures). They are synthetic and do not advance any GF model experiment. Durable protocol storage is not included, and real universes or market data are not claimed.
