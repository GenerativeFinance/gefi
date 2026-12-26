# Locked paper windows and cash-funded lots

This #1562 research reader takes a caller-locked plan of half-open clock
windows. Calibration must precede replay. A planned window is scored once:
transport duplicates with identical receipt content collapse and conflicting
copies fail. Empty windows stay visible. Cash-only starts and starts based
on a confirmed-position receipt have distinct input requirements.

The independent +10% and −10% fixture has three received rows and two
distinct populated windows. It links to −1% even when the positive receipt
is repeated. This is a linkage of the specified study windows. It requires
no assumption that the same account carries wealth across independent
windows. A window that carries confirmed positions is different: since
version 1.1.0 it must open with the equity the previous window closed
with. Otherwise the gap is reported, the status is
`carried_equity_unexplained` and the linked return is withheld. The complete linked return is withheld for missing windows or
nonpositive equity. The first exhaustion remains visible, including a
deficit, and later windows cannot restore the rank.

The separate buy-sizing check takes one observed ask and a displayed size
from its paper snapshot. It charges the stated proportional fee exactly
and rounds down to the allowed whole-share lot. At USD 100,000 opening
cash, USD 100 per share, and 10 bps fees, 1,000 shares cost USD 100,100.
A funded 999 shares cost USD 99,999.90 and leave USD 0.10. A 50-share lot
with only 973 shares displayed limits the purchase to 950.

From `platform/` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_market_replay_funding.py -v
```

Seven tests passed. The locked digest and receipt identities are inputs to
this readback. Actual source authorization, latency, an execution ledger,
and owner review still require the corresponding platform and model
contracts. These fixtures simulate no broker order and make no
performance claim.
