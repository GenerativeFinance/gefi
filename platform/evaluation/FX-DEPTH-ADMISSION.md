# Funded parent and nested FX replay

This #1562/#174 reference composes the existing top-of-book and depth-ladder
models. It reads one funded start notional, requires a qualifying parent
quote, and checks both per-leg age and maximum timestamp skew across the
three books. The nested ladder must fill the whole requested size and
have a positive net edge above the declared basis-point floor. Parent
rejection cannot promote a nested counterfactual. Quotes at the 500 ms
boundary can qualify. One extra millisecond rejects the parent before
depth replay.

The synthetic worked path walks its USD 1,000 into EUR 820, GBP 635.20 and
USD 1,016.32. A size beyond the supplied depth and a size whose worse
prices reduce the net edge are both refused. At the exactly consistent
top-of-book factor of 1, the forward path has no eligible edge. Missing
the last fill leaves GBP 635.20 in the wallet and zero returned USD.
Foreign residuals are reported by currency, and full wallet P&L is
withheld until a mark is available.

From `platform/` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_fx_depth_admission_reference.py -v
```

Six tests passed. Book timestamps, displayed depth and funded amounts
are declared research inputs. Venue synchronization, queue placement,
settlement, and the right to execute at every quoted level require
permitted evidence. No broker order or simultaneous fill is asserted.
