# GF-M51 numerical handoff — trend-following-1.0.0

Refs #163. Session 08. `gefi_quant.trend_following.trend_following` produces
**research** trend signals and a labelled research equity curve. It places no
orders and is not generative AI. Shared bar/return accounting lives in
`gefi_quant.directional_common` (reused by GF-M53 helpers).

**Data.** Policy `explicit_roll_closes` only: each bar has date, contractId, close
and `rollFromClose`. A contract change requires the outgoing contract's same-day
close, which closes the held interval; the incoming close is the next base, so a
roll gap is never P&L. Missing/unexpected roll closes, unordered dates and
non-positive prices fail. Up to 1000 bars; exact Fraction arithmetic.

**Rules.** `moving_average_crossover` (fast < slow), `time_series_momentum`
(index_t vs index_{t-slow}) and `channel_breakout` (close vs extremes of the
*prior* `slow` bars, optionally held until the opposite break). Signals use only
the roll-aware index through bar t and are `null` during warm-up. Exposure over
(t, t+1] is the signal closed at t − lag + 1, with `executionLagBars` ≥ 1.
`long_short_unit` or `long_only_unit`. Cost = declared bps × |Δexposure|.

**Outputs.** Per bar signal, next-interval exposure and research equity; gross and
net return, max drawdown, turnover, average absolute/net exposure, total cost;
the buy-and-hold unit baseline with the same costs; caller-declared regime
windows; an in-sample parameter grid labelled descriptive only; and optional
walk-forward folds (train strictly before test, selection by train net return
then candidate order, every fold retained including losses).

**Evidence.** One hand case (momentum through a roll, 10 bps costs) and 7
collected methods: future-bar perturbation leaves all earlier signals/exposures
unchanged for three rules; one-bar timestamp shifts shift signals and lag 2 shifts
exposures by exactly one bar; on an alternating series the lagged rule loses
while a deliberately leaked next-return rule wins (look-ahead would make them
equal); roll scale invariance and roll validation; cost = turnover × rate;
walk-forward selection unchanged by test-period price changes; policy/assurance
boundaries. `trend-following-observed.json` records outputs and environment.

No historical market data is connected, so no performance, regime or parameter
result is claimed. GF-M51 stays `not_run`; complete-workload proof unsupported.
Statistical acceptance needs a preregistered point-in-time universe, cutoff,
baseline and thresholds. #81/#73/#67 remain integration gates.

## Slice 2 — trend-cost-sensitivity-1.0.0 (Session 08)

`trend_cost_sensitivity` takes a `trend_following` configuration plus
`costGridBps`, a strictly increasing list of 1–40 integers in 0–10,000. It
reruns the same lagged positions at every grid cost and reports the full
summary for each. Break-even cost per unit turnover is where compounded net
return crosses zero. Net return is non-increasing in cost, so float bisection
(80 halvings, 1e-6 bps reported) is sound. Statuses: `computed`,
`no_positive_return_before_costs` or `above_declared_cap`. Walk-forward folds
are aggregated: fold count, losing folds and share, distinct selections (a
parameter-instability count, with no stability threshold chosen) and
compounded out-of-sample net return. Compounding happens only when test
windows are ordered and disjoint.

Evidence: a hand case (closes 100 → 110 → 121 → 133.1, break-even 21/110 =
1909.090909 bps, folds compounding 1.099 × 1.1) and 3 methods. The methods
cover the grid's monotonicity, break-even bracketing (net > 0 at the floor and
< 0 just above the ceiling, by rerunning the engine), overlapping folds left
uncompounded, and grid/assurance validation. Descriptive only; GF-M51 stays
`not_run`.

## Evidence packet (S15-T06)

GF-M51's position lag (`replay-mismatch-count` 0/640 and `lookahead-violation-count` 0/320 in both retained attempts) and its roll and parameter refusals (0/80) are mapped to their collected tests and recomputed from the registered criteria. The primary `sharpe-difference` stays **inconclusive** in both attempts and `not_admitted`. The final per-market rows stay unavailable because they were never retained. The packet, the blockers and their decision owners are in `platform/evaluation/GFM51-53-54-EVIDENCE-PACKET.md`. **Refs #163**.
