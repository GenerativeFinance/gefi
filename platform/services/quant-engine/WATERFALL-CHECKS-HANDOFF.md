# GF-M35 breakpoint errors, class recoveries and invariant checks (slice 3)

`gefi_quant.waterfall_checks.check_waterfall`, version `waterfall-checks-1.0.0`. Session 04 slice 3,
built on `waterfall-grid-1.0.0` (WATERFALL-GRID-HANDOFF.md) and Session 03's `waterfall-1.0.0`
(WATERFALL-HANDOFF.md). Both are called unchanged; no existing file is modified. Refs #148.
GF-M35 remains `not_run`.

## Input

`{waterfall, grid, breakpointSearch, conversionRule, declaredBreakpoints, breakpointToleranceMinor,
requestedAssurance}`. The first four are passed unchanged to `waterfall_grid` (its error codes pass
through). `declaredBreakpoints` is a list of 0–100 `{id, proceedsMinor: {numerator, denominator}, type}`
written by the caller from an independent hand solution: an exact nonnegative rational in minor units
(`INVALID_RATIO` for a zero or negative denominator) and one of slice 2's types `preference_exhausted`,
`cap_reached`, `conversion_decision_change`, `regime_change`, `slope_change` (`BREAKPOINT_TYPE`).
Duplicate ids raise `DUPLICATE_BREAKPOINT`. `breakpointToleranceMinor` is a nonnegative int64 minor-unit
string. The caller must register it before running. This module does not choose a tolerance.

## Decision rules

- **Breakpoint error.** Declared breakpoints are taken in `(value, id)` order. Each is matched to the
  nearest located bracket that carries its type and has not been used for that type. Ties go to the
  smaller error bound, then the lower `lo`. `distanceMinor` is the distance from the declared value to
  `[lo, hi]` (0 if inside). `errorBoundMinor` is `max(x - lo, hi - x)`, the farthest end of the bracket.
  At integer resolution a contained value in a 1-unit bracket has a bound of at most 1. An integer
  kink such as 100 in `[99, 100]` has a bound of exactly 1, so a tolerance of 0 cannot be met.
- **Breakpoint status.** The status is one of the following:
  - `within_tolerance` when the bound is at most the tolerance.
  - `not_resolved_bisection_limit` when the value is contained but the bracket stopped at the
    bisection limit.
  - `outside_tolerance` otherwise.
  - `unavailable_outside_grid`.
  - `not_located` when no bracket has the type, or `unavailable_point_failed` instead if any slice-1
    evaluation failed.
- **Unexpected breakpoints.** A located bracket that no declaration matched is listed in
  `unexpectedBreakpoints`. Point-failure boundaries are excluded. A bracket counts as matched when any
  one of its types matched.
- **Recoveries.** For every grid point and class, the output gives the election and the exact and
  rounded payouts from slice 1. `recoveryMultiple` is exact payout / `investedMinor`. When there is no
  invested capital it is `null` with `not_applicable_no_invested_capital`.
- **Invariants.** These are re-derived at every computed grid point from the returned payouts, without
  trusting the residual fields:
  - exact and rounded conservation;
  - nonnegative payouts;
  - rounded payout within 1 unit of the exact payout;
  - permitted cap or claim: a retained preference is at most its total cap (participating) or its
    claim (non-participating), and equality is permitted;
  - order-independent tie handling: slice 1 is re-run with the class list reversed and must return
    identical elections and payouts.

  Each computed segment's slopes must lie in [0, 1] and sum to 1 (marginal conservation). Violations
  are listed, never repaired.
- **`checkOutcome`.** The outcome is one of:
  - `checks_violated`: any invariant or marginal violation, `outside_tolerance`, `not_located`,
    an unexpected breakpoint, or a slice-2 finding other than a point failure.
  - `checks_incomplete`: no violation, but a failed point, `unavailable_*`, `not_resolved_*` or a
    `not_assessed_*` continuity label.
  - `all_declared_checks_satisfied`: otherwise.

  `jump_at_elective_conversion` is reported in `continuityCounts` and is not a violation. These
  outcomes are numerical check labels, not the #73 `passed`/`failed` experiment status.

## Evidence

The new test file `tests/test_waterfall_checks.py` has 14 test methods, all passing. The full
quant-engine suite under `python -m pytest -q` (Linux, Python 3.13) went from 961 passed before this
slice to 975 passed after, with 340 subtests both times.

Independent hand references:
- **1x non-participating, 100 of 200 shares.** Declared 100 and 200 fall in `[99, 100]` and
  `[200, 201]`, each with bound 1. At 400 the class converts and recovers 2x.
- **70 of 170 shares.** The switch is at 1700/7, in `[242, 243]` with bound 6/7. At 300 the payouts
  are 2100/17 (21/17x) and 3000/17, which round to 124 and 176.
- **Misdeclared switch at 250.** The distance is 7 and the bound is 8.
- **Participating 1x capped at 3x.** The cap is reached at 500. At 600 the class receives exactly 300,
  which is permitted.
- **Equal-rank claims of 100 and 100 at a proceeds value of 101.** Each class receives 101/2. The tie
  goes to id `a` (51 / 50) in either class order.

Some violation and point-failure paths use stand-ins, because slice 1 produced no violation on these
configurations:
- a mocked grid result for the violation paths;
- a mocked slice 1 for the point-failure path.

Reference-study inputs: `tests/reference_studies/waterfall-checks-2026-12-04-inputs.json`, 8 cases,
not yet recorded.

## Not claimed

- The checks cover grid points only. Bisection probes are not re-checked.
- Order independence is tested only by reversing the class list, not by every permutation.
- A breakpoint error compares the engine with the caller's hand solution. It does not decide which
  of the two is right.
- No term-sheet interpretation or contractual correctness is claimed.
- No acceptance threshold has been registered, and no statistical execution has taken place.
- No predictive or investment utility is claimed.
- Complete-workload proof is unsupported: `proof_required` returns `blocked`/`UNSUPPORTED_CAPABILITY`.
- Contracts (#81), the result envelope and evidence (#73) and CI tiers (#67) remain integration gates.

## Version 1.1.0: displayed payout falls (#1242)

`gefi_quant.waterfall_checks_110.check_waterfall`, version `waterfall-checks-1.1.0`, takes the same input
and runs 1.0.0 unchanged. 1.0.0 keeps its bytes, because its recorded study pins them. 1.1.0 adds:

- `pennyAdjustmentMinor` in every class recovery: displayed payout minus exact payout, as an exact ratio.
- `displayedPayoutFalls`: one finding per class whose displayed payout is lower at a grid point than at the
  grid point before it, with both proceeds values, both payouts and the exact change. `cause` is
  `rounding_only` when the exact payout did not fall, and `exact_recovery_fell` when it did.
- `summary.displayedPayoutFalls` and `summary.adjacentPointsNotCompared` (a neighbour failed to compute).

A fall is reported, not repaired, and does not change `checkOutcome`: the declared rounding rule permits it
(see "Rounding decision" in WATERFALL-HANDOFF.md). Only the supplied grid is compared, so a step larger than
one minor unit can miss falls between its points.
