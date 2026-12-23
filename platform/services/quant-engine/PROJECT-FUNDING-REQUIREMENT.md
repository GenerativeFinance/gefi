# Dated project funding requirement, synthetic numerical component

Refs #1560. `gefi_quant.project_funding_requirement.project_funding_requirement` takes settled opening cash, dated
events, one proposed draw, covenant tests and indicative opportunities. It reports the requirement before any funding,
the least draw that clears it, and every condition that stops that draw. `draft_brief` turns the result into a draft.
Neither posts cash, submits a request nor selects a provider.

It reuses `project_draw_availability` for what a facility may lend and `project_funding_gap` for dated balances. Those
modules, GF-M42 and GF-M48 are unchanged.

## What it settles

- **Outstanding deficits are not added up.** Three standing deficits of 60,000 are one deficit, and one injection of
  60,000 clears them. Deficits that deepen by 60,000, 50,000 and 40,000 peak at 150,000 and need 150,000.
- **The least draw is recalculated through its own costs.** With a 250 fee and 1% interest due with the payment, 60,000
  of need takes a draw of 60,858.59. One cent less leaves a one-cent deficit, and the result reports that case.
- **Timing cannot be bought.** A draw that settles after the first deficit has no sufficient size
  (`deficit_before_draw_settles`). The same holds when repayment reopens the gap (`deficit_after_repayment`).
- **Draw limits** apply to the recalculated principal, with the terms, conditions and certificate checks of
  `project_draw_availability`.
- **Covenant tests** add the draw's interest and principal repayment to the debt service of the period in which they are
  paid. A breach on or before settlement blocks the draw. A later breach is reported.
- **A draw left outstanding is not silent.** `draw_outstanding_past_maturity` is listed when the facility matures before
  the repayment, or before the horizon ends with no repayment. `interest_unpaid_at_horizon_end` is listed when interest
  accrues after the last payment. `accruedUnpaidInterestMinor` gives that amount up to `endExclusive`; it is not in the
  balances or in `financingCostsMinor`.
- **Authorized cash, conditional borrowing and indications stay apart.** A saved opportunity, an introduction and a
  conditional indication each contribute zero settled cash and change no other figure.

In the brief, the first deficit's date and amount come before coverage. `coverage.decisionReady` is false while any
deficit is open, even when every ratio passes.

## Conventions

Exact int64 minor units. Interest is simple ACT/360 on the drawn principal; the cumulative amount is rounded up at each
payment date. Settlement delay counts calendar days. The draw settles whole or not at all. Total interest over the
schedule may not exceed the principal, which keeps the least draw well defined.

## Reproduce

From this directory:

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=. python3 -m unittest discover -s tests -p test_project_funding_requirement.py -v
```

Sixteen tests. One compares the least draw with a separately written ledger that tries every principal, over 300 seeded
random schedules.

## Not covered

One facility and one draw. No business-day calendar, acceleration, waiver or cure terms. The selected institutional
workflow, authorized treasury integration, evidence lookup, stored export and the `/scenarios` and `/funding` screens
remain open on #1560. Reviewer roles: project-finance model owner and independent treasury reviewer.
