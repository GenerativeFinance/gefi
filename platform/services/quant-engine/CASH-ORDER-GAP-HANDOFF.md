# Cash gap with unknown payment order (#1550)

`gefi_quant/cash_order_gap.py` is a synthetic calculation reference. It makes no payment, records no funding and is not a registered model or run producer.

- **`cash_need`** gives the funding need above a floor as a range over every same-day order consistent with the input. An event with an `order` keeps its place among the ordered events of its day; `order: null` means unknown. `project_funding_gap` (#1568) still refuses an ambiguous order; this module covers the case it leaves out.
- **`closes`, `weekly_ends`, `month_ends`, `reconcile`** compare 13 weekly closes with a 24-month plan at shared dates, in minor units.
- **`receivable_at`** applies the latest promise revision known at a cutoff once, less what was already settled under it, and shows the unresolved balance. A write-off lowers the receivable and creates no cash.
- **`payment_status`** needs a dated approval and a separate settlement observation before it says `settled`.
- **`accuracy_basis`** returns `unassessed` when no forecast predates the observed outcome.

The issue's case: 125,000 book cash, 40,000 restricted, a 10,000 floor, and 120,000 of payroll and receipts on one day. The close is 85,000. The need is 45,000 with payroll first, 0 with the receipt first, and 0 to 45,000 when the order is unknown. A bridge of 44,999.99 leaves 0.01 uncovered.

## Limits

- One entity and one currency. FX, intercompany eliminations and cash in transit are not covered.
- The two routes in `reconcile` come from one event list here. Joining real GF-M31, GF-M38 and GF-M49 output is still open on #1550, as is its held-out study.
- `GFM49-FORECAST-ACCURACY.md` is unchanged.
