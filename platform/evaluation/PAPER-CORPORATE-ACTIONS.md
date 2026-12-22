# Paper corporate-action valuation readback

This synthetic #1545 check reads one long holding, known corporate actions
and separately supplied raw marks in the same currency. Opening holdings
are the balance before any action on the opening date. A split changes
shares exactly and sets a new share basis. A mark observed under the old
basis is ineligible for the post-split valuation. Dividend entitlement
uses shares at the action's declared sequence and per-share distribution.
It becomes settled cash only after a dated settlement receipt is known.
Duplicate receipts fail to prevent double-booking.

The invented fixture starts with ten shares priced at 100 minor units and
100 minor units of cash. A 2-for-1 split reprices to 20 shares at 50. A
two-unit dividend per share reprices to 48 and adds a 40-unit receivable.
On confirmation, the receivable moves to settled cash. In all four views
NAV remains 1,100 minor units. This checks the conservation identity under
the supplied marks; it makes no market price prediction. Incomplete action
coverage, stale marks and incompatible share bases withhold NAV.

From `platform/` on Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_paper_corporate_actions.py -v
```

Five tests passed. The readback assumes a verified source would establish
the action tape's completeness and the mark's share basis. Rights, FX,
actual trade and corporate-action ledger posting, other asset classes,
and broker connectivity remain outside this research fixture.
