# Input checks for triangular cycles and option calendars

Refs #174, #175. `arbitrage_input_checks.py` reads the same input as `fx-triangular-cycle-1.0.0` and
`calendar-spread-1.0.1` and labels it. Neither producer changes, and no result is suppressed.

**Rounding phantoms (GF-M62).** With `minNetBps` at 0, a market with no arbitrage can show an opportunity because its
quotes were rounded. `rounding_check` recomputes each cycle at the least favourable unrounded quotes: half a unit lower
for a bid that is sold, half a unit higher for an ask that is paid.

| Status | Meaning |
|---|---|
| `below_threshold` | The displayed cycle does not beat `minNetBps`. |
| `within_rounding` | It does, but rounding alone could explain the edge. |
| `survives_rounding` | It still does at the least favourable quotes. |

The caller declares each quote's number of decimals, or `None` when the displayed price is the price that trades. The
check does not guess the number from trailing zeros. Over 300 rounded markets with no arbitrage, the producer reported
an opportunity more than 200 times and this check never returned `survives_rounding`.

**Negative forward variance (GF-M63).** For a call or put with the same strike and equal forwards at both expiries,
total variance must not fall as expiry lengthens, and neither may price over discount factor and forward.
`calendar_check` tests both, on the supplied volatilities and on the quoted prices. When the forwards differ the two
options have different moneyness, neither test is an arbitrage condition, and the status is `not_comparable`.

Open decisions, for the model owners: whether a successor of GF-M62 takes quoting precision as an input, and whether a
successor of GF-M63 refuses or flags falling total variance. All inputs here are synthetic. `survives_rounding` says
nothing about fills, latency or size.
