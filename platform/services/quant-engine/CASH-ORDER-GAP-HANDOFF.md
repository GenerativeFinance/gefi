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
- The two routes in `reconcile` come from one event list here. `cash_bridge.py`, below, joins the three models. The held-out study is still open on #1550.
- `GFM49-FORECAST-ACCURACY.md` is unchanged.

## Joining the three models

`gefi_quant/cash_bridge.py` runs three routes from their own inputs and compares them at 13 week ends and 24 month ends:

- **ledger**: dated events plus collections scheduled by GF-M49 from open invoices and expected bills;
- **runway**: GF-M38 `runway-1.0.0`;
- **plan**: GF-M31 `startup-1.0.0`.

No amount is copied from one route to another, and the three models are unchanged. The result is one of:

- `not_comparable`: a route has a different currency, scale, start, opening cash, scenario, observation date or horizon. The differences are listed and no balances are shown.
- `breaks`: a close, or the money in or out so far, differs by at least one minor unit. The first difference for each pair of routes is given with its date.
- `reconciled`: all three agree at every date.

Money in and out are compared as well as closes, because a receipt and a payment missing together leave the close unchanged.

Open invoices use only records known by the start date. Each current promise is scheduled once. A balance with no promise is shown as `missing_due_date` and brings no cash, and a written-off amount brings none either.

Limits: synthetic inputs, one entity and one currency, monthly billing. The entity name is the caller's label, since GF-M31 and GF-M38 inputs do not carry one. The plan route is `startup-1.0.0`, which has no debt. Forecast accuracy is reported as `unassessed`.
