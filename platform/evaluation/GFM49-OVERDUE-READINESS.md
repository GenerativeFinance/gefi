# GF-M49 overdue settlement study readiness

Refs #161. The [development candidate](https://github.com/GenerativeFinance/gefi/pull/892)
dates overdue open items when an origin-available receivable promise or approved
supplier payment run covers their full opening balance. [The failure diagnosis](GFM49-CASH-GAP-DIAGNOSIS.md)
traced the largest development miss to 28,618,812 USD minor units of overdue
payments that settled in weeks 1–2. That supports testing the feature. The
candidate's forecast accuracy remains `not_run`.

## Source review

| Source reviewed | What it can supply | Readiness decision |
| --- | --- | --- |
| [Registered synthetic generator](synthetic_invoice_dgp.py) and [GF-M49-FA v1 protocol](protocols/gfm49-forecast-accuracy-v1.json) | Issue and due dates, amounts, generated realized settlement dates, and a declared reporting lag. Historical opening cash follows a synthetic buffer policy. | Reproducible legacy baseline and diagnosis. The generator has no receivable promise or approved-payable revision history. Reusing realized settlements to supply expected dates would reveal the outcome. An altered seed alone leaves those features missing. |
| [BPI Challenge 2019 catalogue](https://research.tue.nl/p/en/datasets/bpi-challenge-2019) | Anonymized purchase-order line and workflow events with transformed monetary values. | Procurement process evidence only for this review. The provider's documentation supplies no basis for matched origin cash, receivable promises, full approved supplier-payment vintages, or adopted rights for a GeFi project. No archive was downloaded or scored. |
| An owner's ERP collections activity and AP journal approval history | The documented workflows distinguish open promises, editable proposals, and approved payments. These could furnish origin-visible expectations if the owner can export each historical revision with its release time. [Collections workspace](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-receivable/collectionsworkspace) · [Vendor payment overview](https://learn.microsoft.com/en-us/dynamics365/finance/cash-bank-management/tasks/vendor-payment-overview) | Feasible source route. The GeFi issue and repository contain no project-scoped approval, immutable export, or completeness evidence for it. Current status exports cannot reconstruct when an older revision first reached the forecasting system. |
| Owner's bank, payment processor and reconciled ledger event histories | Independent settlement labels and opening available cash if stable keys, clock, amounts and reversals can be reconciled. | No permitted matched outcome population or reporting-completeness watermark was identified. Voucher posting and invoice clearing require a documented reconciliation to settlement. |

## Dated records to request before registration

Use one legal entity and currency per unit. Retain pseudonymous stable keys for
entity, stream, item and source revision. Obtain the operating owner's scope
and the exact project's current permission decision for `evaluation` with
`aggregate_metrics` for each immutable snapshot. The existing
[dataset metadata and rights path](../docs/financial/dataset-rights.md) gives
schema, snapshot and policy identities. The owner also supplies lineage, allowed
storage, historical completeness and a disjoint population inventory.

- **Opening AR/AP and cash.** Provide the exact origin timestamp and timezone,
  immutable snapshot ID and publication time, issue and due dates, opening
  residual minor units and currency, and the dated unrestricted cash balance
  and cash perimeter. Retain corrections with their first visible timestamps.
- **Origin-side expectations.** For each promise or payment-run allocation,
  provide the item and opening snapshot linkage, source and revision IDs,
  source order, recorded and available timestamps, promise or approved status,
  expected settlement date, allocated amount and currency. Include canceled,
  amended, superseded and partial revisions. A draft proposal is ineligible.
  When the latest known allocation cannot date the full open balance, preserve
  the unresolved amount and count it in coverage. Map a revision to
  `availableDate` using the first eligible opening cutoff in the registered
  business calendar, with the original timestamp retained. A Monday noon
  update can be too late for Monday's opening even when both share a date.
- **Independent outcomes.** Keep amount-level settlement and allocation dates,
  posting and first observable timestamps, partials, refunds, reversals and
  write-offs. Document which movements are cash, which affect only ageing, and
  which remain unresolved. Freeze a source completeness watermark at or after
  the exclusive horizon end and before or at the evaluation freeze. A missing
  watermark or immature unit cannot be interpreted as no cash movement.
- **Ranges.** For example, if an owner proposes a 2026-03-02 opening and keeps
  the prior 182-calendar-day trailing baseline, supply eligible history back
  to 2025-09-01, origin-visible features at that opening, and independent
  outcomes for [2026-03-02, 2026-06-01) plus the documented reporting lag.
  These dates illustrate record requirements. They are not registered origins.

## Reproducible development checks and next decision

The [preflight](working_capital_overdue_readiness.py) runs on normalized source
metadata and reads no held-out settlement amounts. It checks source identity,
recorded and first-visible time, revision order, latest state, amount and
currency against the exact opening snapshot, and the outcome completion
watermark. Its invented cases include two revisions on the same calendar
day. The 00:00 revision can schedule the 6,000-minor-unit bill on March 4.
The revision published at 00:05 is excluded at a 00:00 cutoff. Missing
coverage and refused features remain distinguishable from a financial result.

A later owner-approved protocol should pin candidate and comparator hashes,
the fixed contractual due-date rule, an eligibility and coverage policy, the
rolling origins and disjoint development and final entities, and the
independent outcome snapshot and freeze. Register weekly collection and payment
errors, cash-gap error and first-breach measures with fixed decision margins,
minimum population/event counts, uncertainty and compute bounds. Report
coverage for all eligible openings, including those without an estimate.
Any synthetic alternative needs an independently generated feature-release
and outcome process and a fresh held-out population. The current mechanics
fixture can support that design review. It provides no final holdout evidence.

From the repository root, using the canonical Python runtime:

```sh
export PYTHONPATH=platform/evaluation:platform/services/quant-engine
python3 -m unittest discover -s platform/evaluation/tests -p test_working_capital_overdue_readiness.py
python3 platform/evaluation/working_capital_cash_gap_diagnosis.py
git diff --exit-code origin/main -- platform/evaluation/protocols/gfm49-forecast-accuracy-v1.json platform/evaluation/results/gfm49-forecast-accuracy
```

The retained GF-M49-FA final attempt stayed failed over 2,108 synthetic
entity-origins. Model minus due-date cash-gap MAE was +247,058.01 USD minor
units (95% interval +124,274.36 to +378,084.23). Its artifact SHA-256 remains
`e55d3fa776fadd2732f1f607239a35027c488baaf3e223c0e3a57ce89c15e33a`.
The bounded development comparison above does not measure performance.
