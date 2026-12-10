# GF-M02 minimum-variance experiment (#115)

**Question.** The experiment uses 40 declared synthetic universes of four assets. Their correlation switches with a
market regime, their volatility drifts, and their returns have fat tails. In those universes, does
`portfolio_optimiser` deliver lower out-of-sample variance than the equal-weight portfolio on held-out months? The
optimiser computes long-only minimum-variance weights from a trailing sample covariance, with the window and ridge
chosen on training months only.

Alongside the primary question, the registered invariants check that:
- the returned weights are exactly feasible and optimal for the covariance supplied;
- malformed, non-PSD, look-ahead and infeasible inputs are refused as declared.

**Short answer: yes on average, on these universes, but not in every universe. Final attempt 1 has status `passed`.**

| Holdout (40 universes × 120 months, 20 six-monthly rebalances each) | Value |
|---|---|
| Selected on training | 60-month window, ridge 0 |
| Mean per-universe variance reduction vs equal weight (primary) | **0.160** |
| 95% universe-bootstrap interval | **0.087 to 0.238** |
| Universes where minimum variance realised lower variance than equal weight | 26 of 40 |
| Mean realised annualised volatility: minimum variance / equal weight | 18.2% / 20.1% |

Variance reduction is 1 − (realised variance of the model ÷ realised variance of equal weight), computed for each
universe and averaged across universes. The interval's lower end is above 0, so the primary criterion passes.

**In 14 of the 40 universes the model realised higher variance than equal weight.** The average gain does not mean
the model wins in every universe.

All seven invariant criteria passed:

| Criterion | Value | Checked over |
|---|---|---|
| Budget, bound, KKT-optimality or variance-identity violations (exact rationals) | 0 | 1,600 solutions (800 model, 800 capped) |
| Planted refusals not returned as declared (asymmetric, non-PSD, look-ahead covariance; infeasible bounds) | 0 | 160 plants |
| Turnover-cap plant not optimal or above the 0.05 cap | 0 | 40 plants |
| Universes with a failed or non-optimal solve | 0 | 40 universes |
| Exceptions other than declared `NumericalError` refusals | 0 | every holdout call |
| `proof_required` not blocked / `UNSUPPORTED_CAPABILITY` | 0 | 1 entry point |
| Shared holding months, or windows outside the data | 0 | both partitions |

The development attempt (seed 2001) also passed. It selected the same window and ridge, with a variance reduction of
0.192 (interval 0.112 to 0.277) and 27 of 40 universes better than equal weight.

This describes **these synthetic universes only** (see Limitations).

## Descriptive results

These figures come from the final attempt. Only the comparison with inverse variance carries an interval, and that
interval has no criterion.

| Comparison (mean per-universe variance reduction) | Value |
|---|---|
| Inverse-variance weights vs equal weight | 0.128 |
| Minimum variance vs inverse-variance weights | 0.055 (interval 0.012 to 0.097; better in 22 of 40 universes) |
| Minimum variance with a 40% cap per asset vs equal weight | 0.103 |
| Minimum variance vs equal weight, stress-regime months only | 0.240 (39 universes with stress months) |

Most of the reduction relative to equal weight is also achieved by inverse-variance weights, which ignore
correlation. The full covariance adds a further 0.055 on average, but beats inverse variance in only 22 of 40
universes.

**The portfolios are concentrated.**
- Mean maximum weight: 0.62.
- Share of weights at exactly zero: 25%.
- Mean one-way turnover per rebalance: 0.068.
- Capping each asset at 40% gave up part of the reduction: 0.103 against 0.160.

**In-sample variance understates risk.** The median ratio of predicted variance (from the estimation window) to
realised held-out variance is 0.84, ranging from 0.48 to 1.09 across universes. Minimum-variance weights chosen on a
sample covariance tend to look less risky in sample than they turn out to be.

**Training grid** (mean reduction on training months):

| Window | Ridge 0 | Ridge 0.5 × mean variance |
|---|---|---|
| 24 months | 0.149 | 0.138 |
| 60 months | 0.175 | 0.154 |

## Design

- **Universes** (`synthetic_asset_returns_dgp.py`, `synthetic-asset-returns-dgp-1.0.0`):
  - Each universe has a market factor and a sector factor that only assets 1 and 2 load on.
  - Idiosyncratic volatility varies over time as a log AR(1).
  - A Markov stress regime multiplies factor volatility by 2.2. Stress months made up 17% of all months.
  - All four assets share a Student-t(5) scale each month.
  - Each universe has 300 months. Realised annualised asset volatility ranged from 10% to 46%.
- **Split by time:**
  - Training rebalances run from months 60 to 174 and holdout rebalances from months 180 to 294, every 6 months.
    Weights are held as a constant mix.
  - The window (24 or 60 months) and the ridge (0 or 0.5 × mean sample variance) were chosen on training. The
    covariance is the trailing sample covariance up to the month before the decision, rounded to 12 decimals and
    dated the day before.
- **Exact checks:**
  - Every held-out solution is verified in rationals.
  - The KKT condition for minimising w′(Q + ridge·I)w under the budget and box constraints is that the largest
    gradient over assets with w > 0 is at most the smallest gradient over assets with w < upper.
- **Bootstrap:** 1,000 replications that resample universes; the nearest-rank percentile; seed 2001.

## Limitations

- **Synthetic universes only.** The factor structure, regimes and tails are declared parameters. Another
  parameterisation could change the size, and even the sign, of the reduction.
- **Only minimum variance is tested.** Mean-variance needs expected-return forecasts, which this experiment does not
  evaluate.
- **The producer handles at most four assets.** Nothing here speaks to larger universes, where covariance estimation
  error grows.
- **No trading frictions.** Holdings are a constant mix with no transaction costs or taxes. Turnover is reported but
  not charged.
- **A risk result, not a return claim.** Variance reduction is not a return, utility or investment-performance
  claim.
- **Proof is unsupported.** `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`, and the contract's proof
  state stays `not_run`.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm02_portfolio_experiment.py --stage development
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm02_portfolio_experiment.py --stage final
```

Each stage takes about 8 minutes. A rerun appends a new attempt file. The final stage refuses to run on a dirty tree,
an unregistered or uncommitted protocol, or versions that differ from the registered ones.

The protocol's `registeredAt` field points to its registration commit, 7f20cf63 at 2026-12-07T14:21:48Z. The
development and final attempts were committed after it, at 14:29:32Z and 14:37:18Z.

**Erratum (pre-registration disclosure).** The protocol's `declaredStructure` says that no portfolio was scored
before registration. That is inaccurate. Before committing the registration, a smoke run of the whole runner on seed
999 (2 universes, two rebalances per partition) checked that it executes, and it computed variance reductions. Only
the plant outcomes, error lists and invariant counts were displayed. The reductions were not looked at, and nothing
was changed afterwards; the only change after the smoke run moved the refusal plants to the first rebalance, as the
protocol already declared. Seed 999 is used by neither stage. The protocol is left unchanged so that its sha256
still matches the stored attempts.

Files:
- protocol: `protocols/gfm02-min-variance-v1.json`;
- attempts: `results/gfm02-min-variance/`;
- tests: `tests/test_gfm02_portfolio_experiment.py`.
