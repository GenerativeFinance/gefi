# Paper market-making bid funding

This reference checks that a synthetic paper replay can fund its working bids
using one opening cash balance. Each bid reserves its remaining quantity times
the sum of bid price and a declared fixed per-unit fee. A fill consumes cash
and its corresponding reserve. A cancellation request leaves the remaining
quantity exposed until a confirmed cancellation. Each amount is an integer in
the minor units of the caller's declared currency. The reference stops at the
first funding refusal and reports the balance, reserve, and shortfall at that
boundary.

The expected replay event order is an input. The caller must supply actual
ordering and an authoritative synthetic cancellation schedule. A cancel
request, elapsed time, or receipt ending with an open order supplies no
confirmation. This check handles bids only. Ask-side inventory and borrow,
margin, sale proceeds, external funding, venue acknowledgements, and passive
fill probability need separate evidence. It does not change the registered
GF-M65 producer, its frozen receipt, or production dispatch.

The synthetic source regression calls the existing market-making producer with
two mid updates one second apart and cancellation latency of two seconds.
At zero inventory its formula gives bids of USD 98.85 and USD 98.90. The
existing replay posts both with no fills. Against USD 150.00 of opening cash,
the reference refuses the second bid with a USD 47.75 shortfall. A separate
four-unit bid with a one-cent per-unit fee fills one unit during cancellation.
After confirmation and a new seven-unit bid, USD 8.99 remains in cash, USD
7.07 is reserved, and USD 1.92 remains free.

Run from `platform`:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_market_making_quote_funding.py -v
```
