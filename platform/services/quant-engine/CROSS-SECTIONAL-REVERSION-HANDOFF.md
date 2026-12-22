# GF-M52 numerical handoff — cross-sectional-reversion-1.0.0

Refs #164. Session 08. `gefi_quant.cross_sectional_reversion.cross_sectional_reversion`
studies short-horizon cross-sectional reversal as a research simulation. It is
cross-sectional ranking, not a single-asset reversal forecast, and places no orders.

**Data.** Dated panels (≤520 dates, ≤500 assets) of supplied simple returns under
`total_return_adjusted_simple_single_currency`. Each asset declares group,
status (`active`/`unavailable`/`delisted`), borrowability and optional factor
loadings. A delisting requires its delisting return; reappearance after
delisting fails. Returns below −100% fail.

**Signal.** At formation date t, the lookback return uses panel dates
t−L+1..t only; assets with any missing/unavailable return in that window are
excluded, never imputed. Deviation = asset return − its group mean (neutralisation
`group_demeaned_dollar_neutral_per_group`, groups below the declared minimum size
excluded). Ranks: 1 = most negative deviation, average ties. Raw weight = −deviation.
Unborrowable shorts are removed (flagged); each group's longs and shorts are
scaled to the smaller side, so every group nets to exactly zero, then gross is
normalised to 1. A group with no neutral pair is dropped and flagged.

**Simulation.** Trades occur `signalToTradeLagDates` (≥1) after formation, are
held constant for `holdingDates`, pay turnover cost at the trade and a borrow fee
on short gross per date. A delisted holding earns its delisting return, then moves
to cash; the resulting non-zero net exposure is reported, not hidden.

**Outputs.** Per rebalance: deviations, ranks, weights, gross/net/group-net
exposure, factor exposure for supplied loadings only (missing loadings listed),
short candidates vs shorts held, flags and Spearman rank IC versus the realised
holding return (float, 12 dp). Per date gross/fee/cost/net and research equity.
Optional nested walk-forward: each candidate is scored on a truncated panel that
contains no test-period date. Optional half-life: pooled AR(1) on group-relative
log levels, returned only if −1 < β < 0, observations ≥ the declared minimum and
t < the caller's declared threshold; otherwise a flag and `null`.

**Evidence.** Two hand cases (two-group neutral reversal with exact weights
±5/11, ±1/22 and net 101/2200; unborrowable short dropping a group with costs)
and 7 collected methods: exact group/dollar neutrality on a seeded 18-asset panel
with borrow limits; lag shifts the trade date by one; post-formation changes do not
alter weights; delisting/unavailable handling; half-life estimated on a
mean-reverting pair, flagged on a random walk and on short samples; walk-forward
selection unaffected by test-period data; policy/assurance boundaries.

No real universe, borrow data or delisting history is connected; no IC, spread or
half-life result is claimed. GF-M52 stays `not_run`; complete-workload proof
unsupported. #81/#73/#67 remain integration gates.

## Slice 2 — cross-sectional-reversion-sensitivity-1.0.0 (Session 08)

`reversion_cost_sensitivity` adds `costGridBps` × `borrowFeeGridBps` (each
strictly increasing, at most 100 cells) to a reversion configuration. It
reports net return, drawdown and turnover per cell. The break-even trading
cost is computed at the declared borrow fee, from per-date (turnover, gross −
fee) factors, by the shared monotone bisection. Walk-forward folds are
aggregated as in GF-M51, using test windows (trainEnd, testEnd]. Dated rows
now also expose per-date `turnover`; this is an additive output field, and the
engine's cash arithmetic is unchanged.

Evidence: a hand case (the merged borrow-constrained panel; (1 − r) × 1.04995 = 1
gives 475.73694 bps; all four grid cells hand-multiplied) and 2 methods
(break-even bracketing by engine reruns; monotonicity in borrow fee; grid
limit). Descriptive only; GF-M52 stays `not_run`.

## Universe, causal periods, turnover and delistings (S09, 15 Dec 2026)

`tests/test_cross_sectional_reversion_universe.py` adds 8 collected methods. They check the unchanged
`cross-sectional-reversion-1.0.0` against independent restatements.

- **Causal periods.**
  - A change on t−L+1 or t moves the formation. A change on t−L or t+1 does not.
  - The schedule is: first formation at L, then every H dates, trade at formation + lag. There is no formation
    whose trade would land on or after the last date. This is checked for L ∈ {1, 4}, H ∈ {1, 3, 5} and lag ∈ {1, 2, 3}.
  - Truncating the panel after a trade date leaves that formation unchanged.
- **Universe construction.**
  - A name listed mid-panel joins only once every lookback date is present. Dates before listing count as absent,
    not as zero.
  - A name that is unavailable or delisted on the formation date is not eligible.
  - A name that delists after the formation date stays in that formation. A survivor-only panel visibly changes the
    weights.
- **Turnover.** Every dated row's turnover equals Σ|target − held book| at the trade date, and the held book loses
  a delisted name on its delisting date. Trade cost is turnover × rate. Borrow is fee × the short gross held. Net
  exposure follows the reduced book.

**Finding (recorded, producer unchanged).** If a name delists between formation and trade, inside the
signal-to-trade lag, the whole run is refused with `HELD_RETURN_MISSING`. The formation target is executed
unchanged at the trade date. A held name with a missing (`unavailable`) return is refused the same way.

This fails closed: no P&L is invented. But a realistic universe with delistings inside the lag cannot be
simulated. A successor version would re-check eligibility at the trade date, as a declared policy. The retained
nested replay pins the producer, so that change is the repository owner's decision and is not made here.

The mutation checks ran on scratch copies of the package, never on the working tree. Four mutants were caught:
- a lookback window shifted one date earlier
- trade at formation + lag − 1
- delisted names left in the book
- absent pre-listing dates accepted

Treating a formation-date delisting as eligible is an equivalent mutant: the lookback window already excludes it.
