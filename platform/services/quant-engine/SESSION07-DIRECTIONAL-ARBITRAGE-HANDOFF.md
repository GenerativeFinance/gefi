# Session 07 — GF-M54 to GF-M60 bounded numerical producers

Issues #166–#172. Branch `claude/upbeat-wright-euugmn`, based on main `ab9ce08`.
Every producer is model-local under `gefi_quant/`. None introduces a shared
selector, schema or catalogue admission. Each producer emits
`experimentStatus: not_run` and `assurance: unsupported_complete_workload`.
`requestedAssurance: proof_required` returns `blocked` / `UNSUPPORTED_CAPABILITY`.
The checks below are synthetic numerical conformance only. They carry no claim of
predictive, statistical or investment utility.

Shared helpers are in `strategy_common.py`: validated series, ranges, OLS, rank
correlation, drawdown, mean and standard error, and bounded large notionals. It
reuses `reference_common` metadata and validation.

| Issue | Model | Module / version | Methods | Study (cases) |
|---|---|---|---|---|
| #166 | GF-M54 Reversal Detector | `reversal_detector` / reversal-detector-1.0.0 | 7 | reversal-detector-2026-12-04 (4) |
| #167 | GF-M55 Global Macro Signal Engine | `macro_signal` / macro-signal-1.0.0 | 6 | macro-signal-2026-12-04 (3) |
| #168 | GF-M56 Carry Trade Optimizer | `carry_trade` / carry-trade-1.0.0 | 7 | carry-trade-2026-12-04 (4) |
| #169 | GF-M57 Statistical Arbitrage Engine | `stat_arb` / stat-arb-1.0.0 | 7 | stat-arb-deterministic-2026-12-04 (4) |
| #170 | GF-M58 Pairs Trading Engine | `pairs_trading` / pairs-trading-1.0.0 | 7 | pairs-trading-2026-12-04 (3) |
| #171 | GF-M59 Convertible Arbitrage Modeler | `convertible_arb` / convertible-arb-1.0.0 | 7 | convertible-arb-2026-12-04 (4) |
| #172 | GF-M60 Fixed Income Arbitrage Engine | `fixed_income_arb` / fixed-income-arb-1.0.0 | 7 | fixed-income-arb-2026-12-04 (4) |

The full quant suite grew from 243 to 291 collected methods. All pass under
`PYTHONHASHSEED=0` and `7`.

## GF-M54 — reversal labels, separation and supplied-signal evaluation

- **Labels.** A top is a strict new high over `priorBars`. A later close at or
  below `(1-minimumMove)` within `horizonBars` confirms it, provided no higher
  close comes first. Bottoms are the mirror case. Each label records its
  `confirmationBar` (the first bar at which the label is knowable) and its
  `targetWindow` `[t-priorBars, t+horizonBars]`.
- **Features.** Features read `prices[t-lookback..t]` only. A truncation
  leakage trap recomputes every feature with the future removed. A deliberately
  leaking feature is caught, and the run returns `failed_separation`.
- **Partitions.** Partitions are chronological and must not overlap
  (`PARTITION_OVERLAP`). A training bar is purged when its target window meets
  any test bar's window, and a post-test embargo applies. The overlap count must
  be 0. The training base rate counts only labels confirmed inside their own
  partition.
- **Evaluation.** This module does not predict. It evaluates supplied calibrated
  probabilities, which carry a direction: precision and recall at a declared
  threshold and match tolerance, Brier score against the training-base-rate
  baseline, fixed calibration bins, lead/lag distribution, missed reversals, and
  net trade outcome after the declared delay and costs, per regime. Null
  signals, and bars before the lookback, abstain. If nothing scorable remains,
  the result is `abstained_insufficient_data`.
- **Hand references.** On an 18-bar series, the top at 5 is confirmed at 9 and
  the bottom at 10 is confirmed at 13. All 9 training bars are purged. The long
  trade 10→16 returns .06 − 2×.001. Brier score is .04.

### GF-M54 duplicate events and purged-label evidence (S09, 15 Dec 2026)

`tests/test_reversal_detector_duplicates_purge.py` adds 5 methods. It checks the unchanged producer against
independent restatements.

- **Labels.** Labels are unique per (bar, direction). Any higher close before confirmation voids a top, and a lower
  close voids a bottom. A run of rising highs gives one top, at its peak.
- **Partition ids.** Duplicate partition ids are refused (`DUPLICATE_ID`).
- **Purge.** A brute-force purge over 200 seeded layouts matches `purge` exactly: kept bars and the purged and
  embargoed counts. The layouts place tests first, last, in the middle and repeated, and leave gaps. The overlap count
  is 0 after purging but non-zero for most layouts before it, so the 0 is not vacuous.
- **Training base rate.** It counts only labels confirmed before their own training partition ends. A bottom at
  bar 24 that is confirmed at bar 27, after a partition ending at 26, is excluded.
- **Mutation checks.** Five mutants were run on scratch copies of the package and all were caught:
  - a touching window that is not purged
  - an exclusive embargo start
  - unconfirmed labels counted in the base rate
  - a top not voided by a higher close
  - an equal high treated as a new top

**Finding (declared v1.0.0 behaviour, pinned and not changed).** Each signal at or above the threshold is its own
event. Recall counts each turning point once, but precision counts every matching signal as a hit, and every signal
opens a trade.
- Doubling each signal on the next bar gives 12 signals for 6 turning points, precision 1.0 and 12 trades.
- Matched one-to-one, precision would be 0.5.

The declaration and the retained purged replay pin the producer. A one-to-one or de-duplicated policy therefore needs
a successor version, and that is the repository owner's decision.

## GF-M55 — vintage-correct macro surprises

- **Vintage rule.** Vintages published after the signal date are invisible. The
  surprise is the first release against a consensus snapshot. A snapshot taken
  on or after the release date is rejected (`CONSENSUS_NOT_BEFORE_RELEASE`). A
  `tradeOn` that differs from `signalOn` by anything other than the fixed lag is
  rejected. Stale series are excluded, and coverage is reported.
- **Positions.** Theme scores apply declared signs. Positions are linear in the
  declared exposures and gross-capped by proportional scaling, so per-theme
  attribution reconciles exactly with gross P&L.
- **Outputs.** Rank IC (three or more assets), turnover, cost-adjusted returns,
  and the unchanged-exposure and simple-surprise baselines.
- **Revision test.** Changing the value of a revision published after the signal
  leaves the signal byte-identical.
- **Hand reference.** In January, z = 2 and 1. Positions are .25, −.25 and .1.
  P&L is .0105 and net .0099. Attribution is .006 / .0045. IC is .5.
- **Not included.** No generated narrative and no positioning federation.

## GF-M56 — FX forward carry (one asset family)

- **Accrual and forwards.** Accrual uses exact rational ACT/360 or ACT/365F
  day counts. A covered-interest-parity forward is compared with the quoted
  outright against a declared basis tolerance.
- **Quotes.** A stale quote returns `unavailable_stale_quote`. Exceeding the
  leverage limit returns `infeasible_leverage`.
- **Daily marks.** Daily marks separate accrued carry (converted at each day's
  spot), quote funding cost and spot mark-to-market. An exact identity checks
  the result: holdings valued at the final spot, minus the quote principal and
  funding, equal the sum of daily P&L (rational residual 0).
- **Hedged variant.** The hedged variant locks the quoted forward and pays the
  hedge cost. What remains is the CIP basis less costs; FX risk is not removed
  for free.
- **Scenarios.** Preregistered scenarios (spot move, rate shifts, volatility
  multiplier) report carry, MTM, net return and a declared-z normal tail loss.
- **Hand reference.** For AUD/JPY, expected carry is 982,876.712 JPY and the
  path P&L is −29,452.055 JPY.

## GF-M57 — residual reversal with nested walk-forward

- **Fitting and selection.** Market loadings are fitted on each fold's training
  range only. The entry threshold is selected on inner validation inside the
  training range. Changing test-range prices leaves fits and the selected
  threshold unchanged. Overlapping train/test or test/test ranges are rejected.
- **Weights.** Weights are dollar-neutral and gross 1. The identities are
  asserted to 1e-12. Hand reference: scores (−2, −2, +2) give weights
  (−.25, −.25, .5).
- **Costs and delistings.** Borrow is charged on short gross and costs on
  turnover. A delisted name exits at its declared delisting return, and a
  missing delisting return is rejected.
- **Multiple testing.** Per-name lag-1 residual autocorrelation uses a normal
  approximation. Bonferroni and Benjamini-Hochberg universes are each replayed.
  Candidate counts and net results are reported per control.
- **Failed first receipt.** The first receipt, `stat-arb-2026-12-04`, failed
  replay. Set iteration order changed float summation order between processes.
  It is retained, and the fix is recorded under `stat-arb-deterministic-2026-12-04`.

## GF-M58 — pairs replay

- **Hedge fit.** The hedge ratio, intercept and residual scale are fitted on
  bars `[t-L, t-1]`. The test proves that changing bar t and later leaves the
  fit unchanged. Fills are delayed by at least one bar. The hedge ratio is
  locked at entry. Entry, exit and stop thresholds are ordered.
- **P&L.** Trade P&L and bar P&L reconcile.
- **Diagnostic.** An Engle-Granger residual Dickey-Fuller t-statistic (no
  constant, lag 0) is compared with a caller-declared critical value; none is
  invented. Unrelated random-walk control pairs give a false-discovery
  indicator.
- **Hand reference.** For a 3-bar residual spike, the rolling fit
  b = 1332/665 is the exact OLS value. The short spread enters at 71. Because
  the spike stays in the rolling window, the exit decision comes at 81 and fills
  at 82. Gross P&L is 3.116541. With a 3-bar delay the reversion is missed.

## GF-M59 — Tsiveriotis-Fernandes convertible

- **Lattice.** The CRR lattice is averaged over N and N+1 steps. Equity is
  discounted at r and debt at r + spread. Exercise is
  `max(conversion, min(continuation, call), put)`. Coupons are discounted to the
  preceding step from their exact dates.
- **Limits.**
  - Conversion ratio 0 gives exactly the straight bond.
  - With no coupons and no spread, the lattice agrees with bond + Black-Scholes
    call to within .01 in value and .002 in delta.
  - Deep in the money, value tends to parity.
- **Continuity.** The value is piecewise linear between node crossings; there
  are no jumps.
- **Sensitivities.** Finite-difference delta uses a node-scale bump (5%). Gamma
  is the finite difference of the tree delta. Both are consistent within the
  declared relative tolerances. A 1% bump gives lattice noise, which is
  documented in the code.
- **Scenarios.** Scenario P&L telescopes into time-and-coupon, equity hedge
  error, credit and transaction costs. Long convexity produces positive hedge
  error for jumps in both directions.

## GF-M60 — DV01-hedged bond relative value

- **Accrual.** Accrued interest is exact for 30/360 (US bond basis) and
  ACT/ACT ICMA. Hand references: 19/15 and 117/92 per 100. The entry legs
  accrue 17/80 and 1819/1448. A bond priced at its coupon yield on a coupon
  date is worth exactly 100.
- **Hedge.** The DV01-neutral hedge face is rounded to the lot, and the residual
  DV01 is reported. Long-leg coupons are positive cash flows and short-leg
  coupons are negative.
- **Financing and margin.** The long leg is repo-financed and the short leg uses
  reverse repo. Margin is set by haircuts.
- **Paths.** Five declared paths are replayed: convergence, liquidity widening,
  funding disruption, parallel rally and twist. Each returns its decomposition,
  drawdown, peak margin, residual DV01 and a convergence status
  (`converged`, `non_convergence_partial` or `non_convergence_widened`).
- **Coupon dates.** P&L stays continuous across a coupon date once the coupon
  cash is included.
- **Residual risk.** In the 50bp parallel rally, residual risk is under 1% of
  the unhedged move. The 30bp twist is not covered by the hedge.

## Reproduction

```
PYTHONPATH=platform/services/quant-engine python3 -m unittest discover -s platform/services/quant-engine/tests -p 'test_*.py'
PYTHONPATH=platform/services/quant-engine python3 platform/services/quant-engine/tests/record_reference_study.py <profile> --pattern <test file>
```

Receipts and test transcripts are under `tests/reference_studies/<profile>-observed.json`
and `-tests.txt`. They record the source revision, tree, input, module and log
digests. Six receipts were recorded at `3e7dd3c`; the stat-arb receipt was
recorded at `1d33f51`. A future change needs a new versioned receipt.

## Handoff and remaining gates

- **#81.** Map the model-local fields: units, horizon, missing-value policy and
  permitted use are already emitted per producer.
- **#73.** Ingest these outputs into the shared result envelope with digests.
- **#67.** Admitted. `platform/evaluation/s07_model_references.py` replays the seven
  studies under the shared time-aware protocol, and seven plans in
  `platform/ci/financial-owner-reference-plans.json` pin their fixture, receipt and
  protocol digests. Cutoffs are the carry quote as-of date, the fixed-income
  settlement date and the first macro signal date. The four bar-indexed studies
  use the study date. Each plan binds model identity only (`inputPath: null`), and
  its rejected cases are pinned as controlled outcomes. Stat-arb, convertible and
  fixed-income re-execute every check rather than requiring byte-identical floats.
  The failed `stat-arb-2026-12-04` receipt is not admitted.
- **UI.** Adoption in `platform/apps/web` is not started.
- **Empirical work.** Permitted market, release and positioning data,
  preregistered splits and thresholds, and held-out evaluation are all needed.
  Every full GF-M54–M60 experiment remains `not_run`.
