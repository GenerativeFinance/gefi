# Pilot invoice and entitlement requirements

Status: **draft for approval** (Refs #1576). No billing is active, no price is set and no invoice has been sent. #1576 starts only after an approved commercial pilot and an authorization to use test-mode billing. Neither is recorded.

`evaluation/pilot_invoice_reference.py` works the rules below through on invented events. It is a reference to test a later implementation against, not the implementation.

## What the owner has to decide

| Decision | Choices the reference accepts | Status |
|---|---|---|
| Which outcomes are charged | `charge` or `no_charge` for a succeeded, failed and cancelled job | open |
| The billable unit | Assumed here: one job, however many attempts it took. The other option is one attempt ([packet, 3.2](../decision-packets/1233-compute-metering.md)) | open, #1233 |
| Records after a downgrade | `keep` or `refuse` | open |
| Allowance, seats, limits, caps, add-ons, unit price, currency | Whole numbers and a currency code, on a package with a named approver | open, #1516 |

## Rules

1. Without a named approver and date, a package shows no price and no invoice.
2. A job is charged at most once. A repeated delivery changes nothing, and delivery order does not matter.
3. The same event with different content is refused.
4. A failed job runs again only after an approved retry, and the retry is part of the same job.
5. A job with a missing event, an unconfirmed effect or a date outside the period is not charged. A person reconciles it, and the invoice is held until then.
6. The allowance is used first, in order of completion. An open reservation is listed and free.
7. A cap breach holds the invoice. It is never trimmed to fit.
8. Only an upheld dispute gives a credit, with the name of the person who decided it. Credits cannot exceed what the job was charged.
9. The usage export carries the events beside the figures, so a reader can work the invoice out again offline.
10. Cost per reviewed workflow counts every attempt, data minimums, support, validation and onboarding. If one is missing, or nothing was reviewed, it is unavailable. Estimates stay marked.

## Where the server must check

| Stage | Refusals |
|---|---|
| Enrolment | `outside_package_period`, `seat_limit` |
| Reservation | `outside_package_period`, `api_limit`, `project_not_in_package`, `project_cap`, `tenant_cap`. Open reservations count as spent. |
| Execution | `outside_package_period`, `not_reserved` |
| Download | `record_not_kept_after_downgrade` |

**The API makes none of these checks today.** `allowed()` holds the expected answers.

## Not covered

Tax, invoice numbering, currency conversion, payment, refunds to a card and provider payouts. Interest from a buyer is not usage and never appears here.
