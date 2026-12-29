# GF-M07 minimum funding need

`gefi_quant.liquidity_funding_need.minimum_funding_need` (`liquidity-funding-need-1.0.0`) returns the smallest added opening free cash that meets every obligation in a supplied ladder. Refs #120.

`liquidity-stress-1.0.0` stops at the first unmet obligation, so its gap can be smaller than the amount needed to reach the horizon. In the worked test the first gap is 20 minor units on 29 February, and the need is 70, set on 1 March.

The unchanged ladder is run once with enough added cash to finish. The need is read from the lowest free balance, using the supplied same-day order. The result includes the binding date, the first shortfall date and the daily path without added cash. Stress coefficients, delays, collateral and rounding are the ladder's own.

- If a restricted-account obligation cannot be met, the status is `not_fundable_with_free_cash` and no amount is given.
- Added cash is assumed available on the as-of date at no cost. No funding source is implied.
- The need covers one supplied scenario. It is not a probability-weighted buffer, LCR or NSFR.

**Check.** On 150 seeded ladders covering both same-day orders, delays, haircuts and restricted releases, the reported amount funds the ladder and one minor unit less does not.

It is not declared, dispatched or shown in the UI.

```sh
PYTHONPATH=services/quant-engine python3 -m unittest discover -s services/quant-engine/tests -p test_liquidity_funding_need.py -v
```
