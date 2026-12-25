# Cash gap with unknown payment order (#1550)

`gefi_quant/cash_order_gap.py` is a synthetic calculation reference. It makes no payment, records no funding and is not a registered model or run producer.

- **`cash_need`** gives the funding need above a floor as a range over every same-day order consistent with the input. An event with an `order` keeps its place among the ordered events of its day; `order: null` means unknown. `project_funding_gap` (#1568) still refuses an ambiguous order; this module covers the case it leaves out.
- **`closes`, `weekly_ends`, `month_ends`, `reconcile`** compare 13 weekly closes with a 24-month plan at shared dates, in minor units.
- **`receivable_at`** applies the latest promise revision known at a cutoff once, less what was already settled under it, and shows the unresolved balance. A write-off lowers the receivable and creates no cash.
- **`payment_status`** needs a dated approval and a separate settlement observation before it says `settled`.
- **`accuracy_basis`** returns `unassessed` when no forecast predates the observed outcome.

The issue's case: 125,000 book cash, 40,000 restricted, a 10,000 floor, and 120,000 of payroll and receipts on one day. The close is 85,000. The need is 45,000 with payroll first, 0 with the receipt first, and 0 to 45,000 when the order is unknown. A bridge of 44,999.99 leaves 0.01 uncovered.

## Limits

- One entity and one currency. `group_cash.py`, below, covers several.
- The two routes in `reconcile` come from one event list here. Joining real GF-M31, GF-M38 and GF-M49 output is still open on #1550, as is its held-out study.
- `GFM49-FORECAST-ACCURACY.md` is unchanged.

## Several entities and currencies

`gefi_quant/group_cash.py` runs `cash_need` for each legal entity and adds the entities up in a reporting currency at each cutoff.

- A transfer is one in-transit line from the day it is sent until the day it settles, valued at what the payee is owed. Same-day order is unknown, as for any event without an `order`.
- Payments between entities cancel. What remains is a named conversion result, and displayed lines foot to the group total through a named rounding residual.
- An entity below its floor is reported whatever the group total. Group cash is not treated as available to a subsidiary.
- Each rate names its currency, date and source. A missing rate is refused, never carried forward.

In the test case USD 108,000 leaves the parent on Friday 5 February 2027 and reaches the EUR subsidiary as EUR 100,000 on Tuesday. The group stays at USD 633,000 on both sides of the transfer. On Monday the subsidiary pays EUR 150,000, needs EUR 60,000, and the group is still at USD 471,000.

It knows weekends but no holiday calendar, treats restricted cash per entity only, and has no loan, tax or withholding rules. Rates are synthetic.
