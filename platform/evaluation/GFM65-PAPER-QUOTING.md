# GF-M65 paired paper quoting

Five public synthetic tapes compare touch fills with strict-through fills using the same accepted `avellaneda-stoikov-replay-1.0.0` quote policy. Both variants use the same market tape, initial inventory, quote limits and cancellation delay for each scenario. The instant-cancel control repeats the jump tape with delay set to zero. The runner validates all five inputs and outputs against the exact #730 declaration, now on main. [Registered protocol](protocols/gfm65-paper-quoting-v1.json) · [Declaration PR](https://github.com/GenerativeFinance/gefi/pull/730)

The independent audit recomputes reservation price and spread with 60-digit Decimal arithmetic, then checks outward tick rounding, live-side inventory capacity, cancel expiry, self-cross refusal and eligible fill quantity in price-time order. It accumulates signed cash and inventory, and derives inventory P&L from the position held at each mid change. All ten runs reconciled exactly. Raw unrounded quote diagnostics agree within the registered `1e-10` tolerance. Prices and financial amounts below are in synthetic currency units, with integer instrument units for fills and positions.

| Tape | Fill assumption | Filled | Final position | Spread capture | Inventory P&L | Covered adverse-selection cost | Total P&L |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Delayed price jump | Touch | 1 | −1 | −3.85 | −2.00 | +2.00 | −5.85 |
| Delayed price jump | Strict through | 0 | 0 | 0 | 0 | No fills | 0 |
| Instant-cancel control | Both | 0 | 0 | 0 | 0 | No fills | 0 |
| One-sided saturation | Touch | 2 | +2 | +3.15 | −10.00 | 0 | −6.85 |
| One-sided saturation | Strict through | 2 | +2 | +3.00 | −10.00 | +6.00 | −7.00 |
| Fill at quote horizon | Both | 1 | −1 | −3.25 | +1.00 | Unavailable | −2.25 |
| All quotes refused | Both | 0 | +2 | 0 | 0 | No fills | 0 |

Adverse-selection cost uses the declared two-second markout and is reported separately. Total mark-to-mid P&L is spread capture plus inventory P&L. A positive adverse markout indicates a later price move against the fill. The stale fill at the quote horizon had one unavailable markout per variant because the tape ended before the markout time.

- **Delay and expiry.** When the mid jumps from 100 to 105, both variants refuse the new bid that would cross their live ask. The touch variant fills the old `101.15` ask at equality. Strict through declines at equality, and the second aggressor arrives at the old quote's cancellation boundary after it expires. Instant cancellation produces no fills with either assumption.
- **Saturation and partial trade quantity.** Both variants reach the `+2` inventory cap and each suppresses three quotes. Some sell trades lack a live eligible bid or exhaust the eligible quantity. Maximum mark-to-mid drawdown is `12` under both variants in the saturation tape. The exact fill rate is `2/7` in both.
- **Horizon and refusals.** The quote horizon prevents new quotes, while a pre-existing ask remains eligible until its cancel time. In the low-price tape, both variants refuse two asks for nonpositive prices and suppress two bids at the inventory limit. The fill-rate denominator is absent and the result stays null.

## Replay

Registration `232fbc64ce98761bc9dbce3b092e82ac043b1d7a` was verified on GitHub before the run at `6887fc731b7d3e848a6a2e79bbba0099456e3bcc`, using CPython 3.12.14 on Linux x86-64. Retained report SHA-256 `e9d6294b720f39f2cca10f5d2c9b1c6be374608ce52ebe5440b18b6e3569534b`. [Full quote, fill, refusal and P&L ledgers](results/gfm65-paper-quoting-v1.json)

From `platform`, use the regular unittest discovery and the retained-result verifier:

```bash
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p 'test_market_making_paper_quoting.py'
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_m65_market_making*.py'
python evaluation/market_making_paper_quoting.py --verify evaluation/results/gfm65-paper-quoting-v1.json
```

For a fresh offline reproduction with schema validation, run from `platform` on a checkout containing the merged declaration.

```bash
out=$(mktemp -d)
timeout 20s python evaluation/market_making_paper_quoting.py \
  --declaration services/quant-engine/declarations/avellaneda-stoikov-replay-1.0.0.json \
  --out "$out/replay.json"
cmp "$out/replay.json" evaluation/results/gfm65-paper-quoting-v1.json
```

Empirical GF-M65 remains `not_run`. Completing it requires permitted point-in-time quotes/trades with defensible fills and cancellation timing, a preregistered independent market population, and uncertainty and tail reporting with measured execution assumptions. Authorized workspace activation, per-attempt evidence admission and failure/availability states are also open. Exchange queues, calibrated fills and actual market profitability are unmeasured. [#177](https://github.com/GenerativeFinance/gefi/issues/177)
