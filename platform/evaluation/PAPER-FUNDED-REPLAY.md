# Funded paper book reconciliation

This #1545/#185 research reader takes the supplied schedule for each order from
the existing paper-book simulator. All assets share a same-currency cash
account, a supplied relative clock and a positive settlement lag. It refuses
short capacity, restricted assets, unbound or self-approved decisions, and
over-limit proposed or realised gross turnover. The independent reviewer
identity is a synthetic input. The comparison of author and reviewer and
the proposal digest model a review dependency, without providing runtime
authentication or approval authority.

A buy reserves its notional and fees from settled cash at fill time.
A sale credits cash only at settlement. An unfunded candidate produces no
promoted position result. Closing exposure counts filled shares at trade
time, and residual shares keep their cancellation, expiry and unsubmitted
origins. Payables settling after the replay remain reserved. No ledger or
broker routes are invoked.

In the worked fixture a sale of three shares at 98 minor units settles to
291.06 after fees. The account opens with 100. The three-share purchase at
110 plus fees consumes 333.30; its fourth requested share is cancelled.
After settlement, 57.76 minor units remain. The same-bucket buy is refused
when the sale proceeds are still pending. These fractional minor amounts
are exact simulator ratios. A real posting or settlement policy requires
its own rounding and contractual calendar.

From `platform/` with Python 3.12.14:

```sh
PYTHONPATH=evaluation:services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s evaluation/tests -p test_paper_funded_replay.py -v
PYTHONPATH=services/quant-engine PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s services/quant-engine/tests -p test_paper_book_execution.py -v
```

Five new and seven existing tests passed. Real approval, immutable event
receipt admission, external market-data rights, automatic resize policy,
and integration with the authorized paper workspace remain open. Earlier
RL experiments and their outcomes are preserved.
