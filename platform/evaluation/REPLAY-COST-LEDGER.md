# Replay cost ledger

Refs #1562. `replay_cost_ledger.py` replays supplied quotes, trades and rolls through one cash account and separates the
result at mid from spread, fee and borrow cost. It extends `market_replay_funding.py`, which sizes a single buy, and
changes no producer or retained study. It routes no order.

Closing equity at mid minus opening equity must equal the result at mid less the three costs, exactly. The first side
comes from cash and positions, the second from quote moves and the costs charged. A mismatch raises an error.

## Rules

- Buys fill at the ask and sells at the bid, in whole lots, within the displayed size left on that quote and its maximum
  age. A trade that cannot fill in full is refused with a reason. It is never resized.
- A buy needs cash after fees. Short-sale proceeds stay pledged at the price to buy the position back.
- Borrow accrues ACT/360 on each short, at the ask that stood over the interval. A short without a borrow rate is refused.
- A roll closes one instrument and opens the other, both legs or neither. `rollCostIncludedMinor` is the part of spread
  and fee spent on rolls. It is not a fourth cost.
- The replay ends when equity at closing prices is zero or less. Later events are counted as excluded and the net return
  is withheld, so a later price cannot revive the account.

## Worked cases

| Case | Result |
| --- | --- |
| 100,000 cash, price 100, 10 bps, buy 1,000 | refused, `unfunded` |
| Same, buy 999 | 0.10 cash left |
| Buy and sell 100 at 99/101 | spread 200.00, fees 20.00, mid result 0, return −0.22% |
| Short 100 at 100 for 10 days at 360 bps | borrow 10.00 |
| Roll 10 units, 99/101 into 109/111 | roll cost 22.10 |

## Reproduce

From `platform/`:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=evaluation:services/quant-engine \
  python3 -m unittest discover -s evaluation/tests -p test_replay_cost_ledger.py -v
```

Nine tests. One rebuilds cash and equity with a separate ledger over 100 seeded random paths. One changes every later
event and checks that earlier steps stay the same.

## Not covered

Margin accounts and margin calls: an underfunded account may be refused even a covering buy. Futures variation margin,
recalls, dividends, settlement lag (see `paper_funded_replay.py`), queue position and price impact are also out. Quotes,
sizes and borrow rates are supplied fixtures. Real use needs permitted data, an execution receipt and owner review.
