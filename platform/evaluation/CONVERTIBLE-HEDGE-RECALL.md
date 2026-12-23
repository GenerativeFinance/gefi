# Synthetic convertible stock-hedge recall

This #171 readback isolates the borrow and stock leg of an invented
convertible hedge. It uses one reporting currency's minor units with
exact rational fee calculations. Entry requires a locate known at the
decision, strictly before its expiry, with enough shares. An observed,
available bid and sufficient displayed size are required for the entire
short. The investor funds the opening margin and fees. Short-sale
proceeds remain restricted and a partial buy-to-cover releases only the
proportional proceeds. The stock loan fee accrues on opening short
notional over the elapsed ACT/365F clock until recall.

The independently calculated complete case sells ten shares at the
1,000 bid and covers them at the 1,050 ask one year later. The cash
bridge is −500 price move, −10 entry fee, −10.50 exit fee and −200 borrow
cost, for **−720.50 minor units**. With only four shares displayed at the
recall ask, six remain short and 6,000 minor units remain restricted.
A stale recall ask or unfunded cover cannot manufacture a closed
position. Full hedge P&L is withheld for any unresolved residual.

From `platform/` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_convertible_hedge_recall.py -v
```

Four focused arithmetic and boundary checks passed. This is one static
stock-leg policy with no account settlement service, dynamic rehedging,
actual borrow allocation, returns attribution for the convertible bond,
or empirically calibrated margin. The existing frozen-hedge paper study
and dated convertible valuation remain intact. No live order is routed.
