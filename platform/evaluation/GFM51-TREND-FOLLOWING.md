# GF-M51 trend-following experiment (#163)

**Question.** The experiment uses declared synthetic roll-adjusted futures whose drift persists in Markov trend
regimes. On those markets, does `trend_following` earn a higher annualised net Sharpe ratio than the producer's
buy-and-hold baseline on held-out markets? One rule and window is chosen on training markets only.

Alongside the primary question:
- a null world with the same volatility and no drift measures how large the same difference is by chance;
- the registered invariants check that signals, lagged exposures and net returns match an independent replay, that
  truncating future bars never changes a past exposure, and that malformed roll and parameter inputs are refused as
  declared.

**Short answer: not shown. Final attempt 1 has status `inconclusive`.** The primary interval contains 0, so this
experiment neither supports nor rules out an advantage over buy-and-hold on these markets. Every invariant passed.

| Final holdout (80 trend markets × 1000 bars, 15 rolls each) | Value |
|---|---|
| Selected on training | `time_series_momentum`, 250 bars |
| Mean per-market Sharpe difference, strategy − buy-and-hold (primary) | **+0.058** |
| 95% market-bootstrap interval | **−0.166 to +0.291** |
| Markets where the strategy's Sharpe was higher | 36 of 80 |
| Mean annualised net Sharpe: strategy / buy-and-hold | 0.005 / −0.052 |
| Median net return over the scored window: strategy / buy-and-hold | −9.7% / −10.5% |

The difference is computed per market and then averaged. Both Sharpes come from the replay's exact per-interval net
returns over the same intervals (see Design).

**Null control (no criterion).** On 80 null-world markets the same setting gave −0.124 (interval −0.298 to +0.069),
better than buy-and-hold in 32 of 80. The trend-world estimate (+0.058) is within the range a world with no trends
produces, which is consistent with the inconclusive primary.

All seven invariant criteria passed:

| Criterion | Value | Checked over |
|---|---|---|
| Replay mismatches (every signal, every exposure, strategy and baseline net return within 1e-12) | 0 | 640 items (160 runs × 4) |
| Truncations whose signals or exposures differ from the full run on shared bars | 0 | 320 truncations |
| Planted refusals not returned as declared | 0 | 80 plants |
| Held-out markets whose producer call raised | 0 | 160 markets |
| Exceptions other than declared `NumericalError` refusals | 0 | every holdout call |
| `proof_required` not blocked / `UNSUPPORTED_CAPABILITY` | 0 | 1 entry point |
| Market ids shared by two partitions | 0 | 3 partitions |

The planted refusals, 20 of each, are: missing roll close (`ROLL_CLOSE_REQUIRED`), roll close without a roll
(`UNEXPECTED_ROLL_CLOSE`), moving average 100/50 (`FAST_NOT_BELOW_SLOW`) and an unknown rule
(`UNSUPPORTED_TREND_RULE`).

**Development (seed 5101) was also inconclusive.** It selected `channel_breakout` 55 and gave +0.077 (interval −0.088
to +0.229), better in 42 of 80 markets. Its null control gave +0.003 (interval −0.168 to +0.170). The two seeds chose
different rules, so the training ranking itself is unstable.

This describes **these synthetic markets only** (see Limitations).

## Descriptive results

**Training grid, final seed** (mean over 40 training markets):

| Setting | Mean net Sharpe | Mean Sharpe difference vs buy-and-hold |
|---|---|---|
| Moving average 20/100 | 0.108 | 0.047 |
| Moving average 50/200 | 0.074 | −0.023 |
| Time-series momentum 60 | 0.164 | 0.104 |
| Time-series momentum 120 | 0.086 | 0.000 |
| **Time-series momentum 250 (chosen)** | **0.214** | 0.058 |
| Channel breakout 55 | 0.098 | 0.045 |
| Channel breakout 100 | 0.069 | 0.008 |

Selection uses the mean net Sharpe, as registered, not the difference. On the development seed the order changed:
breakout 55 (0.115) and moving average 20/100 (0.105) led, and momentum 250 was negative (−0.054).

**Other held-out figures (final, trend world):**
- median maximum drawdown: 43%;
- mean one-way turnover: 39 units over the scored window, which costs about 2% at 5 bps.

**Why the effect is small here.** This is arithmetic on the declared parameters, not a measured claim. A regime
lasts 60 bars on average, and its drift-to-volatility ratio is about 0.3–2.5 a year before the stochastic-volatility
and fat-tail terms. Over 60 bars that gives a drift t-statistic of roughly 0.15–1.2. A rule that only sees past
bars therefore often enters late or misreads a regime. The generator was fixed before any scoring, and was not
tuned after these results.

## Design

- **Markets** (`synthetic_futures_trend_dgp.py`, `synthetic-futures-trend-dgp-1.0.0`):
  - 1000 weekday bars from 2016-01-04.
  - Daily return = drift + vol × exp(log-vol) × Student-t(5) shock (unit variance), floored at −95%.
  - Log-vol is AR(1) with persistence 0.98 and shock sd 0.05. Base annual vol is uniform between 12% and 35%.
  - **Trend world:** drift = ±mu, with mu uniform between 10% and 30% a year; the sign switches with probability
    1/60 per bar.
  - **Null world:** drift 0, with the same volatility process.
  - Contracts roll every 63 bars. The incoming contract is offset by a log basis with sd 0.01, and the roll bar
    carries the outgoing close as `rollFromClose`, so the basis gap is never booked as P&L.
- **Partitions** (split by market id): 40 training markets in the trend world, 80 held-out trend markets and 80
  held-out null markets.
- **Strategy:** `long_short_unit`, execution lag 1 bar, 5 bps per unit turnover, `hold_until_opposite` for breakouts.
  The seven candidates are listed above. The baseline is the producer's `buy_and_hold_unit` at the same cost.
- **Scored window:** from the first bar whose lagged exposure the chosen rule can set, to the last bar. Earlier
  intervals are flat by declaration and excluded. Buy-and-hold is scored over the same intervals and pays its entry
  cost on the first. The longest window (250 bars) leaves 749 scored intervals.
- **Sharpe:** mean ÷ sample sd of the per-interval net returns, × √252.
- **Replay:** an independent restatement of the declared rules (roll-aware returns, signal, hold-until-opposite,
  lag, cost accounting) in exact rationals.
- **Truncation:** two cut points per held-out market, drawn uniformly from [333, 999) with seed 5163.
- **Bootstrap:** 1,000 replications that resample markets; the nearest-rank percentile; seed 5101.

## Limitations

- **Synthetic markets only.** Trend persistence is built in by construction and is stationary. Real futures trends
  are weaker, vary over time and are not Markov. Another parameterisation could change the size, and the sign, of the
  difference.
- **An inconclusive result is not a negative result.** With 80 markets the interval is about ±0.23 Sharpe wide. A
  smaller true advantage would not be detected.
- **Costs are flat.** There is a 5 bps cost per unit turnover; slippage, margin, financing and roll yield beyond the
  declared basis are not modelled.
- **Narrow configuration.** Only `long_short_unit`, lag 1 and seven settings are tested. Long-only, other lags, regime
  breakdowns, the sensitivity grid and the walk-forward output are not evaluated.
- **Not a portfolio.** The Sharpe figures are per-market averages over about 750–900 daily intervals.
- **Proof is unsupported.** `proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`, and the contract's proof
  state stays `not_run`.

## Disclosures

- **Smoke run.** Before registration the runner was smoke-run once on seed 999 with three markets per partition, to
  catch crashes only; its metric values were not printed. This is declared in the protocol's `declaredStructure`.
- **Runner fix after registration (67d84c7d).** The first development invocation crashed while generating markets,
  before any scoring and before an attempt file was written. The runner was treating the protocol's `holdoutRule` text
  as a partition. The smoke script had dropped that key itself, so it did not catch the bug. The fix only skips
  non-partition keys. The protocol, generator and producer are unchanged, and both stored attempts ran on the fixed
  runner.

## Reproduce

From `platform/`:

```
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_trend_experiment.py --stage development
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm51_trend_experiment.py --stage final
```

Each stage takes about 2–3 minutes. A rerun appends a new attempt file. The final stage refuses to run on a dirty
tree, an unregistered or uncommitted protocol, or versions that differ from the registered ones.

The protocol's `registeredAt` field points to its registration commit, de0b5172 at 2026-12-07T22:16:45Z. The runner
fix was committed at 22:17:01Z. The development and final attempts were committed after that, at 22:19:56Z and
22:22:29Z.

Files:
- protocol: `protocols/gfm51-trend-following-v1.json`;
- attempts: `results/gfm51-trend-following/`;
- tests: `tests/test_gfm51_trend_experiment.py`.

## Held-out reproduction (read-only, 15 Dec 2026)

`gfm51_heldout_reproduction.py --stage final|development` regenerates the held-out partitions from the registered
generator and seed. It scores them with the retained chosen rule through the runner's own `score_market` and
compares each recorded held-out figure with the retained attempt. It never writes or edits an attempt.

The figures compared are:
- dataset digests;
- Sharpe means, markets better, median net returns, median drawdown and mean turnover for both worlds;
- the primary value, its bootstrap interval and the `inconclusive` outcome;
- the null interval.

It also recomputes each market's maximum drawdown from the exact-rational replay, independently of the producer.
Training selection and the truncation look-ahead counts are not rerun; they stay as recorded.

| Stage | Comparisons | Mismatches | Independent drawdown mismatches |
|---|---|---|---|
| final attempt 1 | 39 | 0 | 0 / 160 markets |
| development attempt 1 | 39 | 0 | 0 / 160 markets |

**Finding (descriptive turnover only, not a criterion).** The runner's `meanTurnover` sums exposure changes up to
and including the final bar. The final bar's exposure is never held, and the producer never charges it.
- In the final null world, 3 of 80 markets flip on the last bar. The recorded mean is 43.475 units; the producer's
  charged mean is 43.4.
- In the development trend world, 2 markets flip on the last bar: 21.7 recorded against 21.65 charged.
- The final trend world is unaffected (39.275 both ways).

The retained figures stay as recorded. A corrected runner definition would need a new registered attempt, which is
the repository owner's decision.

`tests/test_gfm51_heldout_reproduction.py` is the pull-request tier. It covers:
- refusal on a changed protocol, generator or producer digest, with no file written;
- the development dataset bytes;
- outcomes that stay `inconclusive`;
- the documented 43% drawdown and 39-unit turnover.

The full reproduction regenerates the final seed, so it belongs to the scheduled or release tier.
`services/quant-engine/tests/test_trend_following_lag_cost_drawdown.py` checks the producer's lag, cost and
drawdown against an independent restatement. It covers lags 1–6 and 20, every rule, both exposure policies and both
hold policies.
