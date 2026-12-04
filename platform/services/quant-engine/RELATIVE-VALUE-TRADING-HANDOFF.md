# Session 06 bounded numerical slices: GF-M61 to GF-M68

Refs #173 #174 #175 #176 #177 #178 #179 #180. These are deterministic,
model-local Python producers under `gefi_quant`. They do not establish a
shared contract (#81), result envelope or evidence ingestion (#73), or CI tier
(#67), and they make no API/UI claim. **Every GF-M experiment below remains
`not_run`.** A passing arithmetic test is not predictive or investment evidence.

Common behaviour (from `reference_common.metadata`): each output carries
`model`, `modelVersion`, `configurationSha256` (canonical JSON of the input),
`experimentStatus: not_run`, `assurance: unsupported_complete_workload` and
`sourceIdentityStatus: caller_declared_not_registry_verified`. A
`requestedAssurance: proof_required` request returns `computationStatus:
blocked` with `code: UNSUPPORTED_CAPABILITY` before any computation. Inputs are
strict: unknown or missing fields fail with `INPUT_FIELDS`; decimals are
strings (at most 12 fractional digits, |x| <= 1e6); identifiers match
`[A-Za-z0-9_.:-]{1,128}`; dates are ISO calendar dates. Inputs are never
mutated. Every output states `permittedUse` and `limitations`. Exact results
are `{numerator, denominator}` strings next to a binary64 `value`.

## Producers

| Issue | Entry point | Version | Method and units | Main limits |
|---|---|---|---|---|
| #173 GF-M61 | `merger_arbitrage.merger_arbitrage` | `merger-arbitrage-spread-1.0.0` | Exact cash, fixed-ratio, mixed and fixed-value-collar consideration per target share; spread in currency and as a decimal fraction; simple ACT/365F annualisation to expected close and outside date; supplied-failure downside; acquirer shares and first-order sensitivity per target share. | The breakeven completion level is `(P/D − F)/(C − F)` under the supplied failure value F and discount D. It is **not a calibrated probability**. Terms versions are visible only once published by the information cutoff. Missing or stale terms, quote or acquirer price, or an outcome known at the cutoff, suspend the signal (`signalStatus: suspended`, no spread). Outcome labels after the cutoff are evaluation-only (`usedInSignal: false`). |
| #174 GF-M62 | `fx_triangular.fx_triangular` | `fx-triangular-cycle-1.0.0` | Scans every 3-cycle from the start currency. Each leg sells the base at the bid or buys it at the ask, with the fee in bps. Returns exact gross factor, net bps, limiting start notional (bid size in base input; ask size in base bought before the fee), final amount, quote ages including declared latency, latency sensitivity and partial-fill residual inventory. | `executionStatus: simulated_only`. An inverse is never synthesised from a missing pair (`UNSUPPORTED_CONVERSION` / `NO_SUPPORTED_CYCLE`). One book per pair (`AMBIGUOUS_PAIR_QUOTE`). Quotes after as-of are rejected. Partial-fill residuals are left unmarked. |
| #175 GF-M63 | `calendar_spread.calendar_spread` | `calendar-spread-1.0.0` | Separate paths. Futures use cost of carry `S·exp((r+u−y)T)` plus supplied seasonal adjustments, the implied carry rate between expiries, and spot/carry deltas. Options are same-strike, same-type European Black76 legs (existing `quote_iv.black_forward_price`) with finite-difference delta, vega and theta. Results include spread per unit, position value, a roll schedule and deterministic scenario P&L. | `quantity·multiplier` must net to zero (`UNIT_MISMATCH`). Expiry ordering, delivery windows and non-overlap are enforced. `priceBasis` must be `tradable_contract_price`; continuous series are rejected. There is no delivery, margin or early-exercise model. |
| #176 GF-M64 | `vol_arb.vol_arb` | `vol-arb-black76-residual-1.0.0` | Delegates quote validation, spread parity and IV inversion to `quote_iv` (its artifact digest is retained). Residuals are computed against a supplied per-expiry Black76 surface: price, vol points (×100) and bid/ask-aware classification after transaction and simple financing cost. Also returns analytic Greeks, delta-hedged scenarios, strike-monotonicity, butterfly and calendar-variance diagnostics, and separate calibration and holdout RMSE. | Supports only the `black76_per_expiry_volatility` surface; SABR and Heston are rejected. The surface calibration is caller-declared. Quotes not listed as calibration quotes are holdout. A residual is not proof of mispricing. |
| #177 GF-M65 | `market_making.market_making` | `avellaneda-stoikov-replay-1.0.0` | Avellaneda-Stoikov reservation price and spread. Bids are floored and asks ceiled to the tick, with at least one tick of spread. Replays supplied mid and trade events with delayed cancellation and a `touch`/`through` fill variant. Cash and inventory are exact, and the result reports P&L split into spread capture and inventory, mark-out adverse selection, fill rate, max \|inventory\| and drawdown. | A quote that would cross an own live quote is rejected (`rejected_self_cross`). Quotes are suppressed if worst-case fills would breach the inventory limit. Cancelled, rejected, suppressed and unfilled records are kept separately. No order is transmitted, and there is no queue model. |
| #178 GF-M66 | `hft_signal.hft_signal` | `l2-replay-imbalance-hawkes-1.0.0` | Deterministic L2 replay: duplicates are dropped; out-of-order messages are dropped and mark the book unreliable; a gap marks the book unreliable until a snapshot; crossed books are suppressed. Features use only messages with `timestamp <= sample − delay`: depth imbalance, mid, microprice and spread. Future-mid labels are computed separately and scored against a pre-declared linear coefficient and a zero forecast. Results are given per observation delay. A supplied exponential Hawkes model gives log-likelihood, intensity and branching ratio, alongside a Poisson MLE baseline. | L2 only, with caller clocks. Hawkes parameters are supplied, not fitted. The work bound is messages (≤20000) × samples (≤1000) × delays (≤16). |
| #179 GF-M67 | `multifactor_ranking.multifactor_ranking` | `multifactor-ranking-1.0.0` | Point-in-time universe and latest observation published on or before as-of; observations published later are counted and excluded. Each factor is winsorised at type-7 quantiles and population z-scored, globally or within sector. User-approved weights must sum exactly to 1, with renormalisation over available factors or exclusion. Contributions sum exactly (`math.fsum`) to the score. Results include competition ranks with id-ordered ties, tie groups, coverage, mean factor contribution and sector mean score. Optional single cross-section rank IC and quantile spread net of cost. | The score is dimensionless; `probabilityInterpretation: none`. Evaluation outcomes must start after as-of. This is not a walk-forward study. |
| #180 GF-M68 | `momentum_screener.momentum_screener` | `momentum-screener-1.0.0` | Exact split-adjusted simple return over [as-of − lookback, as-of − skip], using the last close on or before each boundary within the tolerance. Earnings surprise uses an announcement available by as-of − lag and only consensus snapshots strictly before the announcement; later snapshots are counted as excluded. The surprise is standardised by dispersion or expressed as a percentage of \|consensus\|. Results include price-only, surprise-only and combined percentile rankings, agreement, top-bucket sector concentration, a bear-market lookback flag and optional baseline comparisons. | Delisted-by-as-of securities and short histories are excluded. Only split adjustments are applied. A high rank is not low risk. |

`ranking_eval` (tie-aware average ranks, competition ranks, Spearman and
quantile spreads) is shared by GF-M67 and GF-M68.

## Checks in pull-request CI

`tests/test_m61_*.py` … `tests/test_m68_*.py` run as the counted group
`python-relative-value-model-tests` in `platform/ci/run.py`. That group is
required in `ci/aggregate.py`, so a group that collects zero tests fails. The
local result on this branch is 41 collected, 41 passed. The full quant-engine
suite is 284 tests, all passing.

| Experiment | Distinct checks |
|---|---|
| GF-M61 | 12 hand-computed reference cases: mixed and collar arithmetic (including continuity at the collar bounds), a visible repricing, a repricing after the cutoff, stale-quote and missing-announcement suspension, label-timing visibility, and future events and quotes. Also checks that the breakeven level reprices the market exactly. |
| GF-M62 | Exact round-trip conservation under consistent rates; a mid inconsistency that is not executable at bid/ask; fee erosion; a stale leg; quantity limits; partial-fill residuals; rejection of unsupported inverse conversions; latency sensitivity. |
| GF-M63 | Unit alignment, contract-size balancing, expiry order, delivery overlap, invalid dates, continuous-series rejection, seasonal reversal, carry formulas, option legs against an independent ATM `erf` closed form, Greek signs, and a scenario after the near expiry. |
| GF-M64 | Synthetic quotes at a known volatility (residual ≈ 0, matching the retained mpmath ATM reference), a noisy rich quote, costs, strike-monotonicity and convexity violations, an inconsistent calendar surface, payoff and parity limits over a grid, and analytic Greeks against finite differences. |
| GF-M65 | Hand-computed first quotes, fill, cash, P&L split and adverse selection. A price jump with delayed cancellation (self-cross rejected, stale fill shown); one-sided fills saturating inventory; conservation and no-cross invariants across variants. |
| GF-M66 | Causal features and labels per delay; duplicates; gap then out-of-order; snapshot recovery; crossed-book suppression; future messages cannot alter features; deterministic replay; Hawkes against closed-form likelihoods and Poisson at α=0. |
| GF-M67 | Aligned and offsetting factors (all tied); report look-ahead; missing factors renormalised or excluded; winsorised outlier; sector neutrality; contribution sums; weight changes; evaluation metrics. |
| GF-M68 | Skip-window boundary, split adjustment, delisting, announcement delay, rejection of a leaky consensus snapshot, invisibility of future prices, and baseline comparison on a rebound (momentum crash). |

## Not done here (owners and gates)

- Shared versioned contracts and runtime validation in TypeScript: #81. Shared
  result envelope, artifact digests and retry history: #73. Experiment tiers
  and compute bounds: #67. These producers are ready for adapters. Their field
  names are model-local proposals, not a competing schema.
- No statistical study is registered or executed. Data split, information
  cutoff, baseline, measurement and acceptance thresholds must be
  preregistered with permitted data before any GF-M61 to GF-M68 empirical run.
  No thresholds have been chosen.
- No API route, shared-builder configuration or UI availability state has been
  added. No Rust boundary is required by these slices.
- FZKML: complete-workload proofs are unsupported for all eight models;
  proof-required requests return `blocked`/`UNSUPPORTED_CAPABILITY`.
