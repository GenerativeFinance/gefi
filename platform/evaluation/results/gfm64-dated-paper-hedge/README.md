# GF-M64 dated paper hedge reconciliation

[Protocol](../../protocols/gfm64-dated-paper-hedge-v1.json) · [Engineered paths](../../fixtures/gfm64-dated-paper-hedge-v1.csv) · [Retained attempt](final-attempt-1.json)

The sample is three authored five-close paths for one short European call, with a 100-unit multiplier and a USD 100 strike. All closes are in September 2026 and the contract expires on 16 October 2026. The quiet path has small price moves. The gap path jumps from 99.90 to 112.50 from Friday to Monday and its supplied volatility rises from 20% to 30%. The gap-wide path uses the same prices and volatilities with wider option and spot spreads. None of the inputs is a market observation.

At each of the first four closes, the paper spot position is reset using the accepted Black-76 forward PV delta mapped to spot by the forward-to-spot derivative. Positions held through an interval absorb its price changes before any rebalance. The final close buys back the call and closes the spot hedge. The unhedged control enters and exits the same call using the same option costs. Cash left by the previous close earns 2% if positive and pays 5% if negative on actual elapsed days over 365. The valuation discount rate is 3%. Trades pay the side of the declared spread, plus USD 0.50 per option-contract fill or USD 0.004 per spot unit. Fractional share sizes are retained. The cash ledger rounds no posting to cents.

## Measured paper P&L

Values are USD per one-contract book. Spread and fee costs are shown as positive amounts deducted from P&L. Rows are rounded for this table. The attempt stores unrounded ledger values.

| Path | Book | Option mark | Spot hedge mark | Carry | Spreads + fees | Net |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Quiet | Delta hedge | +18.610 | +6.535 | −4.170 | 10.606 | +10.370 |
| Quiet | Unhedged | +18.610 | 0.000 | +0.078 | 9.000 | +9.688 |
| Gap | Delta hedge | −969.453 | +578.749 | −4.790 | 11.726 | −407.219 |
| Gap | Unhedged | −969.453 | 0.000 | +0.078 | 9.000 | −978.375 |
| Gap, wider spreads | Delta hedge | −969.453 | +578.749 | −4.791 | 83.019 | −478.514 |
| Gap, wider spreads | Unhedged | −969.453 | 0.000 | +0.078 | 45.000 | −1,014.375 |

On the three-day gap interval alone, the hedge already held on Friday earned USD 655.716 against an option mark loss of USD 1,066.316 and funding of USD 2.043. After those marks and carry posted, the paper book added 42.087 spot units at Monday's close. On the matched wide path, unchanged gross marks isolate USD 71.293547 in additional spreads and USD 0.001095 in additional funding drag in the hedged book. The unhedged wide-spread book paid USD 36.000 more.

## Independent reconciliation and reproduction

The separate reference prices directly from spot Black–Scholes and calculates its own spot delta. It debits or credits trades at bid or ask and reconstructs the cash account, mark changes, funding, and equity on every date. The eight preregistered checks passed over 30 book-date observations. Maximum independent differences were USD `8.0755e-12` per option unit, `3.7874e-11` spot units, USD `4.4201e-9` for cash or equity, and USD `1.0454e-9` for a dated attribution component. Maximum ledger residual was USD `7.225e-36`. Both legs closed to zero in all books.

The paths and design were published at `ccb03bc6`. At `1bc78fbcbad09f39053afe4f7667d151ce13c95d`, a pre-measurement correction pinned derived Greek inputs to the accepted 12-decimal serialization. Dates, scenarios, costs, and thresholds were fixed before measurement. The attempt was measured from clean source `afd8b77498d1af341d0930fe470b875d3f45d3ae`. Two invocations from that revision produced byte-identical JSON with SHA-256 `d850aad15bb8f242d9e19aff823aa0505c01bcfc6fd9bc3450ad18a3f5fba026`.

Run from `platform/` at the clean measurement source and use a new output path:

```sh
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/gfm64_dated_paper_hedge.py --output /tmp/gfm64-paper-hedge.json
PYTHONPATH=evaluation:services/quant-engine python3 -m unittest discover -s evaluation/tests -p 'test_gfm64_dated_paper_hedge.py'
```

[PR #790](https://github.com/GenerativeFinance/gefi/pull/790) holds the separate passed synthetic SVI calibration and held-out-strike attempt. This exercise uses authored implied volatilities and measures a discrete marked paper book. Permitted timestamped market quotes, unseen-expiry performance, observed costs and funding, shared result admission, authorized execution, and product exposure remain outside the evidence here.
