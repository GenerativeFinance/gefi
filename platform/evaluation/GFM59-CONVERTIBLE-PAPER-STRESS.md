# GF-M59 convertible paper stress

This preregistered synthetic study uses the exact merged #730 declaration, worked input and historical pins. It adds analytical limit checks, a coupon-free Decimal rollback independent of the producer, and a financing and stock-borrow overlay for one bond with a frozen stock hedge. The producer and historical evidence remain unchanged. [Registered design](protocols/gfm59-convertible-paper-stress-v1.json) · [Declaration PR](https://github.com/GenerativeFinance/gefi/pull/730)

## Limits and contractual boundaries

- **Straight debt.** Zero conversion reproduces the independently discounted coupons and redemption at 99.45161008 currency units per bond. The equity component and share delta are both zero.
- **Conversion.** A coupon-free note at 5,000 stock with ratio two makes conversion worth at least 212.0391 even at the lowest terminal node. Value is 10,000 and the hedge is two shares per bond. The producer's normalized hedge diagnostic is one in this case.
- **Smooth hedge sensitivity.** At the registered base mark, tree delta is 1.24593580 shares per bond and the bumped central delta is 1.22449254. Tree gamma is 0.05128140 and the finite difference of bumped deltas is 0.05080684. All four match the independent Decimal reference within the registered tolerance. The central delta differs from the tree hedge by 0.02144325 shares per bond.
- **Hard call.** At an immediately active 100 call with ratio two, the values at stocks 49.99, 50 and 50.01 are 100, 100 and 100.02. Value is continuous, and the one-sided slopes are zero and two. The through-barrier hedge remains null.
- **Coupon boundary.** Immediately before and at year one, the debt-only mark moves from 100.11793643 to 95.12294245, a 4.99499398 drop. Adding the 5 coupon paid at year one gives 100.12294245, only 0.00500602 away from the pre-coupon mark. A sensitivity through the coupon jump remains unavailable.
- **Unsupported terms.** The declaration and runtime refuse a soft-call trigger and a conversion-ratio reset. Both are retained as unresolved with null value, hedge and P&L.

## Paper P&L attribution

Amounts are synthetic currency units per bond. Conversion exposure is the equity-driven move in the convertible at unchanged credit, before the frozen equity hedge. Financing uses opening bond notional at 4% and stock borrow uses opening short notional at 2% over the scenario year fraction. Short proceeds earn zero. Costs are the producer's declared opening charge. No exit cost or empirical borrowing observation is assumed.

| Scenario | Time and coupon | Conversion exposure | Stock hedge | Credit | Bond financing | Stock borrow | Costs | Net paper P&L |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| +300 bp credit shock | 0 | 0 | 0 | −1.36343 | 0 | 0 | −0.14054 | −1.50397 |
| +35% equity jump | 0 | +27.60908 | −21.80388 | 0 | 0 | 0 | −0.14054 | +5.66466 |
| Quarter year, −25% equity, +250 bp credit | −0.95091 | −10.18429 | +15.57420 | −1.57616 | −1.09393 | −0.31148 | −0.14054 | +1.31689 |

All three rows matched the independent direct ledger and its attributed sum. The path is a conditional mark and frozen hedge, with no claim about implied-volatility value, executable financing or default behavior. [Full retained results](results/gfm59-convertible-paper-stress/attempt-1.json)

## Verify and replay

Registration `6b69597cd583a660ff77a09c8a478d107ef66a24` was published before scoring at `1ff37abee47206a446034da4029e6de85232e6c3` on CPython 3.12.14/Linux. Retained result SHA-256 `7ec56051a7d7d72397ea286cc3d2f7cf8074648466eb3c046fab0612d6872638`. The verifier requires exact discrete states and applies the registered absolute numeric tolerance across runtimes. Same-runtime fresh replay reproduces the report bytes. From `platform`:

```bash
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p 'test_convertible_paper_stress.py'
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_convertible_arb.py'
python evaluation/convertible_paper_stress.py --verify evaluation/results/gfm59-convertible-paper-stress/attempt-1.json
out=$(mktemp -d)
timeout 30s python evaluation/convertible_paper_stress.py --out "$out/replay.json"
cmp "$out/replay.json" evaluation/results/gfm59-convertible-paper-stress/attempt-1.json
```

Empirical GF-M59 remains `not_run`. Remaining gates include permitted point-in-time security terms, equity and credit marks and financing/borrow data, contractual support for soft calls and resets, independent empirical hedge and valuation evaluation with execution costs, authorized runtime, durable attempts and genuine workspace availability. [#171](https://github.com/GenerativeFinance/gefi/issues/171)
