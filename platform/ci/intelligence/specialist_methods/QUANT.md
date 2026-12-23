# Pricing, calibration and point-in-time methods (#1652)

`quant.py` adds `option-price`, `calibrate-volatility`, `vintage-panel` and `split-leakage`. The contract is the function
signature `(arguments, evidence) -> result`, with `Refusal.reason` as the failure code. Conventions are in the module docstring.

Calibration returns the range of volatilities that a quote's whole tick allows. `outside_bounds`, `not_identified` and
`above_search_limit` return none. `vintage-panel` answers as of one cutoff; `unavailable` and `stale` series carry no
value. `split-leakage` lists every split and training row that uses information from after the decision.

Limits: synthetic inputs, European options, one volatility per quote (no surface), volatility up to 10 and 100 years.
Black-76 is used as arithmetic; no claim is made that it fits a market. Leakage is judged from the declared times, so a
wrong timestamp is not detected.

Rollback: revert the change. Nothing imports or registers these methods.
