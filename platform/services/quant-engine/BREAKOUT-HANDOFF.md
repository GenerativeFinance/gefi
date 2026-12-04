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
