# GF-M58 formation-frozen paper evaluation

[Protocol](protocols/gfm58-frozen-pairs-v1.json) was committed before any held-out replay in
`062c87f2e0698c1552431188b0c36688e90c2f45`. The [retained attempt](results/gfm58-frozen-pairs/attempt-1.json)
contains every dated trade, ledger row, per-leg rational reconciliation result, input tape digest
and producer dependency digest. The protocol defines the synthetic tapes in full, including the
independent walk seeds and recall timing. No external data was used.

## Calculation

Each tape has eight formation closes on January 1–8, 2026 and twelve held-out closes on
January 9–20, 2026, all at 21:00 UTC. Formation-only OLS estimates the intercept and hedge ratio.
The spread z-score divides the current price residual by the frozen formation residual standard
deviation, using the residual sum of squares divided by six. An offline adapter supplies the
same immutable fit to the accepted `pairs-trading-1.0.0` dated-position replay on each decision.
The replay uses a 2-sigma entry, a 0.5-sigma exit and a 5-sigma stop. Fills occur one close after
the decision, or three closes in the matched delay case.

The replay's dated positions pass to the schedule function used by the
`pairs-financing-ledger-1.0.0` producer from #710. The research adapter uses that function
directly so it can supply the formation-frozen schedule. Quantities stay locked from entry to
exit. On each leg the ledger charges financing on the opening marked long or short notional
and recognizes it at the next close. Fees and slippage are charged on both filled leg notionals.
A short-leg recall accrues the preceding interval before liquidation at the recall close. The
ledger never generates a replacement order. A separate rational calculation reconciles
quantities, each trade, and each dated ledger row to the preregistered absolute tolerance of
USD 1e-10.

## Observed results

The six primary tapes returned **+0.1390%** on average against idle cash, using USD 500 per
tape. The predeclared 4,096-resample case-bootstrap 95% interval was **−0.7397% to +0.8725%**.
The synthetic attempt is **inconclusive**. The interval describes the sensitivity of the
mean to resampling this fixed six-tape population. It does not estimate market coverage.

| Case | Net P&L (USD) | Turnover (USD) | Held intervals / 11 | All-in cost (USD) | Drawdown (USD) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Reversion A | 5.9218 | 954.50 | 7 | 2.0782 | 0.6596 |
| Reversion B | 5.7245 | 1,140.00 | 6 | 2.2755 | 0.7096 |
| Reversion C | 2.8833 | 669.00 | 4 | 1.1168 | 0.4762 |
| Structural break | −8.8776 | 482.00 | 2 | 0.8776 | 8.8776 |
| Unrelated A | −1.4810 | 362.30 | 4 | 0.6949 | 4.6552 |
| Unrelated B | 0.0000 | 0.00 | 0 | 0.0000 | 0.0000 |
| A with three-close delay | 3.2785 | 961.50 | 4 | 1.7215 | 0.4910 |
| A with short-leg recall | 5.3017 | 953.00 | 5 | 1.6983 | 0.3642 |

The delayed first entry moved from January 11 to January 13 after the same January 10
decision and reduced total P&L by USD 2.6433. The recall closed the first trade on January 13,
before its scheduled January 15 exit, and reduced total P&L by USD 0.6201. The structural
break exercised a stop. One unrelated control traded and the other stayed flat. Two
synthetic controls are insufficient to estimate a false-discovery rate.

The registered empirical GF-M58 experiment remains `not_run`. The open gates include
permitted point-in-time aligned and adjusted prices, borrow availability and fee history,
funding and execution observations, a chronological market evaluation and calibrated
pair-selection diagnostics, authorized workspace runs, and shared experiment-evidence and
UI adoption. The paper fill assumes simultaneous full fills at the supplied closes with
declared slippage. Executable liquidity, market impact and strategy profitability are unmeasured.

## Reproduce

Run from the repository root. The focused discovery commands use the same unittest entry
point and test naming that the platform Python lane collects.

```sh
export PYTHONPATH=platform/evaluation:platform/services/quant-engine
python -m unittest discover -s platform/evaluation/tests -p test_gfm58_frozen_pairs.py
python -m unittest discover -s platform/services/quant-engine/tests -p 'test_pairs_*.py'
python -m unittest discover -s platform/evaluation/tests -p test_pairs_financing_declaration.py
python platform/evaluation/gfm58_frozen_pairs.py --verify
```

Python 3.12.14 on Linux produced 6 new study, 16 position/ledger and 4 declaration tests,
all passing with zero skips. Replay verified 43,015 bytes, SHA-256
`af0be139aa8e997c4c80ba432342dbd3ea12c02aeaf749dab9e7423615e8f3c9`.
Protocol SHA-256 is `0ed08cb29c8df2627c1d8826366fb6c3c5010a16bbfd5323a3a5f9878a03880e`.
