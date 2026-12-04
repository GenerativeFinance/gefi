# GF-M35 exit-value grid, breakpoints and continuity (follow-up)

`gefi_quant.waterfall_grid.waterfall_grid`, version `waterfall-grid-1.0.0`. Session 04 follow-up to
Session 03's `waterfall-1.0.0` (see WATERFALL-HANDOFF.md). The base module, its tests, fixtures and
receipts are unchanged. Every grid point and every bisection probe calls `distribute_waterfall`
unchanged; this layer does not allocate proceeds itself. Refs #148. GF-M35 remains `not_run`.

## Input

`{waterfall, grid, breakpointSearch, conversionRule, requestedAssurance}`. `waterfall` is a complete
slice-1 configuration with `proceedsMinor: null` (`GRID_TEMPLATE_PROCEEDS` otherwise); it is validated
by slice 1 itself at zero proceeds and its error codes pass through unchanged. `grid` is
`{startMinor, endMinor, stepMinor}` (int64 minor-unit strings, start ≥ 0, end > start, step dividing
the range, at most 500 points). `breakpointSearch.maxBisections` is an integer 1–64 per grid interval.
`conversionRule` is `elective` or `automatic_optimal`.

## Decision rules

- Payouts, slopes and jumps use slice 1's exact `payoutExactMinor`; rounded payouts and both
  conservation residuals are reported per grid point as slice 1 returns them.
- Regime of a point, per class: election plus `preference_receiving` (most senior unpaid tier),
  `preference_waiting`, `preference_paid`, `participating`, `cap_reached`, `residual_waiting` or
  `residual_receiving`. A met claim or cap counts as the right-hand regime; slice 1's conversion tie
  keeps the preference, so a conversion bracket ends at the first converted unit.
- Between consecutive grid points, integer bisection splits while the regime differs or the exact
  midpoint payout leaves the chord. Each bracket `[lo, hi]` closes at width 1
  (`located_one_minor_unit`) or at the bisection limit (`bisection_limit_reached`), with both regimes
  and types (`preference_exhausted`, `cap_reached`, `conversion_decision_change`, `regime_change`,
  `slope_change`, `point_failure_boundary`).
- Segments run between brackets. Slope = exact payout change / proceeds change per class. Every cached
  evaluation inside a segment, plus its midpoint, must share the regime and lie on the line, otherwise
  the segment is a `regime_not_constant_finding` / `not_affine_finding`. One-point segments have no slope.
- Continuity: each class receives a nonnegative share of every marginal unit, so a continuous payout
  moves by 0..1 across a 1-unit bracket: `continuous_within_one_minor_unit`. Otherwise, a jump where
  the conversion set changes is `jump_at_elective_conversion` under `elective` (reported, not
  smoothed); every other jump, and any jump under `automatic_optimal`, is `unexpected_discontinuity`
  and a finding. Wider brackets are `not_assessed_bisection_limit`. A sub-unit jump cannot be
  distinguished at integer resolution.
- A slice-1 failure at a point (e.g. `NO_UNIQUE_STABLE_ELECTION_PAYOUT`) is retained with its code;
  status becomes `partial_points_failed`; adjacent brackets and segments are not assessed.

## Evidence

14 test methods in `tests/test_waterfall_grid.py`, all passing; full quant-engine suite 412 tests
(398 before), all passing (Linux, Python 3). Independent hand references: 1x non-participating on
100 of 200 shares exhausts at 100 and converts for P > 200 (slopes 1, then common 1, then 1/2 each);
70 of 170 shares converts for P > 1700/7, bracket [242, 243], jumps 1/17 and 16/17, slope 7/17;
participating 1x capped at 3x reaches the cap at 500 and converts for P > 600; equal-rank claims 100
and 300 split 1/4:3/4 to 400; senior/junior exhaust at 100 and 200. Jump and point-failure paths are
exercised with a mocked stand-in for slice 1, because no jump or failure was observed from slice 1
on the configurations tried. Reference-study inputs (8 cases each, not yet recorded):
`tests/reference_studies/waterfall-s04-2026-12-04-inputs.json` and `waterfall-grid-2026-12-04-inputs.json`.

## Not claimed

Breakpoint detection assumes a regime that returns to an earlier state between two probes with an
on-chord midpoint does not occur; the segment checks are evidence, not proof. No term-sheet
interpretation, collective conversion rule or contractual correctness. No predictive or investment
utility. Complete-workload proof is unsupported; `proof_required` returns
`blocked`/`UNSUPPORTED_CAPABILITY`. Contracts (#81), result envelope/evidence (#73) and CI tiers (#67)
remain integration gates.
