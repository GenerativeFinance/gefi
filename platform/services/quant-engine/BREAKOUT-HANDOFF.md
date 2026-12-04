# GF-M53 numerical handoff — breakout-1.0.0

Refs #165. Session 08. `gefi_quant.breakout.breakout_signals` replays breakout
events on one instrument (`single_instrument_or_caller_adjusted`) with high, low,
close and volume per bar. Research event replay only; no orders.

**Levels.** At bar t, resistance/support are the max high / min low of the prior
`lookbackBars` bars, excluding t, and are frozen in the event. An up event is a
close above resistance; a down event a close below support. Distance is
(close − level) / level; volume ratio is volume / mean prior volume (`null` if
zero); the volatility regime uses the sample variance of simple returns over the
prior window plus the event close, compared exactly against the squared declared
upper bounds.

**Timing.** Confirmation needs `confirmationBars` consecutive later closes beyond
the frozen level; a close back inside first marks `failed`. `stateObservedAt` is
the bar where that became knowable; otherwise `pending`. Follow-through
(directional return to close at event + `outcomeHorizonBars`, minus round-trip
cost) is an evaluation outcome with `availableAt`, absent until that bar exists.
`asOfIndex` replays exactly what was knowable at that close. Policy
`suppress_same_direction_while_unresolved` counts, rather than emits, repeat
crossings until the active event resolves; opposite-direction events may overlap.

**Metrics (fixed definition).** Precision = confirmed / resolved; false-breakout
rate = failed / resolved; mean confirmation delay in bars; mean cost-adjusted
outcome over observed outcomes; reported for all events, the volume-qualified
subset and each volatility regime. No learned confirmation score exists:
`confirmationScore` is `unavailable` (no calibrated target or trained model).

**Evidence.** Two hand cases (confirmed up event with a suppressed duplicate, a
failed down event, regime split, pending outcome; the same series as-of bar 4 with
confirmation and outcome still pending) and 6 collected methods: frozen fields and
state/outcome visibility checked against as-of replays at four cut points on a
calm-then-volatile seeded series; future-bar perturbation cannot change frozen
fields; duplicate spacing and suppression; regime/volume breakdowns; input and
assurance boundaries. `breakout-observed.json` records outputs and environment.

No market data is connected, so no precision, lead-time or regime result is
claimed. GF-M53 stays `not_run`; complete-workload proof unsupported.
#81/#73/#67 remain integration gates.

## Slice 2 — breakout-sensitivity-1.0.0 (Session 08)

`breakout_sensitivity` takes strictly increasing grids of confirmation bars,
outcome horizons and round-trip costs. It keeps every defined cell. A horizon
shorter than confirmation is undefined and is not emitted, so it can't be
mistaken for a weak cell. Each cell reports the slice-1 fixed-definition
metrics. Each (confirmation, horizon) pair also reports:

- the mean cost-free directional return;
- an exact break-even round-trip cost, since cost is linear per event. A
  non-positive mean returns `no_positive_return_before_costs`, never a negative
  cost;
- a **no-signal baseline:** mean same-horizon long and short returns from
  every comparable bar (index ≥ lookback, horizon available);
- the event mean's excess over that baseline, matched by direction.

`asOfIndex` truncation applies to the whole grid.

Evidence: a hand case on the merged 9-bar series. Event lists are derived by
hand per confirmation length; confirmation 1 yields a failed second up-break
that confirmation 2 suppresses. Outcome and baseline arithmetic come from a
standalone Fraction/Decimal script, not the module. Plus 3 methods: every
cell retained, cost exactly linear, as-of bounds and grid validation.
Descriptive only; GF-M53 stays `not_run`.
