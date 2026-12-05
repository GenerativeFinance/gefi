# GF-M49 forecast-accuracy study (#161): final holdout attempt 1

**Status: failed.** The registered rule fails a study when any criterion fails. Here the cash-gap criterion failed and every other criterion passed.

These results describe the synthetic population `synthetic-invoice-dgp-1.0.0` (seed 161, holdout entities w060–w179, 18 monthly origins 2025-01..2026-06) only. They say nothing about real ledgers.

This is a separate study. The GF-M49 v1 accounting study (`evaluation/gfm_protocols/GF-M49.json`, 6 frozen cases, 13 executions) is unchanged and keeps its identity.

## Identity

| Item | Value |
|---|---|
| Protocol | `protocols/gfm49-forecast-accuracy-v1.json`, id `gfm49-forecast-accuracy` v1, experiment `GF-M49-FA` |
| Protocol file sha256 | `f649ba823180d0efaa271f41f752d38d92f8db438490b1d7f7171631f39e32b1` |
| Protocol digest (in result) | `9aa864914e61f93a32c23861dda2417fdbd36e9e2590ac8f5cddb825689e84aa` |
| Registered | commit `2601fd42`, before the final holdout was read. The commit changes only `registration` and `registeredAt` relative to the draft used by development attempt 1. |
| Producer | `gefi_quant.working_capital.schedule_collections`, `working-capital-1.0.0` (unchanged) |
| DGP | `synthetic-invoice-dgp-1.0.0`, holdout data digest `f298d9349f335473d0d092ec467bbcd8869eb2ffe06503e1a8870503e2e9d772` |
| `final-attempt-1.json` sha256 | `e55d3fa776fadd2732f1f607239a35027c488baaf3e223c0e3a57ce89c15e33a` (source revision `2601fd42`, clean tree) |
| Producer outputs sha256 | `993267e19aa9a081ae6a879563b162f2c2ff7c582633e0628e594e46d32936bc` |
| Unit rows sha256 | `aa9e7ca50c1622bc3ac2e2d110b8c867939b332078a2f4c46a90000518b78c47` |
| `development-attempt-1.json` sha256 | `fc072009d871a050cd722fc87e5357bed6a6308211dff93e2f6fb676a71b36b0` (status failed; retained) |

Reproduce (about 12 s, 380 MB; this appends a new attempt and never replaces one):

```bash
cd platform/evaluation && PYTHONPATH=../services/quant-engine python3 working_capital_forecast_experiment.py --stage final
```

Calling `run(protocol, "final")` in-process on the same commit reproduces the same artifact digests, DGP digest, protocol digest and every interval.

## Design (as registered)

- **Unit:** one entity at one forecast origin, the first business day of each month. The horizon is 13 weeks from the origin.
- **Knowability:** every issue and payment is known 3 business days after it occurs. The calendar is Monday–Friday without 01-01, 07-04 and 12-25.
  - The open items, lateness history and opening cash are those known at the origin.
  - Information-cutoff check: 0 violations across 324,439 item checks, plus a canary that must be refused.
- **Model:** the producer schedules each open item at its due date plus the entity's trailing 182-day median lateness (`median_low`, floored at 0). Scheduled rows are bucketed by week.
  - The producer leaves items whose scheduled date falls before the origin as `overdue_unresolved`, and they are not forecast.
- **Baseline:** contractual due date. Past-due items fall in week 0.
- **Actual:** the paid date of the same open items within the horizon.
- **Scope:** both forecasts cover only items open at the origin. Neither forecasts items issued later.
- **Metrics:** weekly absolute error of collections and of payments in USD minor units. The 13-week cash-gap absolute error is computed against `max(0, -min(opening + cumulative net))`, with opening cash set by the declared entity policy.
- **Criteria:** the primary criteria need the upper bound of the 95% entity-cluster bootstrap interval (2000 replications) of model − baseline to be below 0.

## Population and denominators

- **Units:** 2,108 scored, from 120 entities. 27,404 unit-weeks.
- **Exclusions:** 52 units, all `ineligible_history`, meaning fewer than 30 receivable or 15 payable settlements in the trailing window. Each one is listed in `excludedUnits`.
- **Model outputs:** none missing; 4,216 producer calls.
- **Actual cash gap:** present in 426 units.

## Results

Values are model − baseline in USD minor units, with 95% entity-cluster intervals.

| Criterion | Estimate | Interval | Denominator | Outcome |
|---|---|---|---|---|
| Collections weekly MAE | −776,304 | [−913,561, −647,547] | 27,404 unit-weeks | passed |
| Payments weekly MAE | −267,255 | [−329,959, −207,107] | 27,404 unit-weeks | passed |
| 13-week cash-gap abs error | **+247,058** | [+124,274, +378,084] | 2,108 units | **failed** (the model is worse) |
| Ageing reconciliation, bucket conservation, re-execution | 0 | | 4,216 calls | passed |
| Information cutoff | 0 | | 324,439 checks + canary | passed |
| Wall time / peak RSS | 11.4 s / 379 MB | | | passed |

Levels:

| Metric | Model | Baseline |
|---|---|---|
| Collections MAE | 960,023 [827,386, 1,107,258] | 1,736,327 [1,480,463, 1,988,203] |
| Payments MAE | 638,443 [535,238, 749,407] | 905,698 [751,337, 1,090,842] |
| Cash-gap abs error | 933,956 [739,430, 1,146,506] | 686,898 [527,911, 871,844] |

### By regime

Descriptive only. A unit can be in more than one regime.

| Regime | Units / entities | Collections MAE (model / baseline) | Payments MAE | Cash-gap abs error |
|---|---|---|---|---|
| normal | 1178 / 120 | 862k / 1,567k | 471k / 725k | 205k / 282k |
| seasonal_peak | 472 / 120 | 1,200k / 2,341k | 496k / 805k | 856k / 960k |
| delayed_collections | 515 / 75 | 1,229k / 2,160k | 465k / 670k | 725k / 707k |
| disrupted_payments | 420 / 70 | 1,033k / 1,895k | 1,332k / 1,693k | **3,296k / 1,723k** |

### Where the baseline wins

| Measure | Baseline is better in |
|---|---|
| Collections | 110 of 2,108 units |
| Payments | 361 of 2,108 units |
| Cash gap | 243 of 2,108 units |

All five largest cash-gap losses fall at the 2026-04-01 origin, in the disrupted-payments regime: w096, w065, w122, w102 and w094.
- In each of them the producer reported 64–91 million minor units of payables as `overdue_unresolved`. These are bills deferred by the disruption whose due date plus delay was already past at the origin.
- The model therefore omits those payments from the forecast. The bills are actually paid inside the horizon at window end + U(0, defer), so the model's forecast gap error is large.
- The baseline puts them in week 0, which is closer.

### Why the cash-gap criterion fails

Across the holdout, the producer left these amounts outside the forecast as `overdue_unresolved`:
- 17.4 billion minor units of receivables (23.7% of open receivable value);
- 4.7 billion minor units of payables (11.0%).

Leaving items unscheduled is the producer's documented contract, not a pipeline fault: the ageing and bucket-conservation checks reconcile every call exactly. The consequence is:
- collection and payment errors improve on average;
- the net position is biased wherever overdue payables dominate, which is the disrupted-payments regime;
- so the error in the minimum cumulative position, the cash gap, is worse than the baseline's.

Development attempt 1 (entities w000–w059, 2024 origins) showed the same pattern: cash-gap +129,315 [56,362, 214,036]. That attempt was not used to change the model, the baseline or the criteria.

## Unavailable metrics

- **Interval coverage:** `working-capital-1.0.0` supplies point dates only. No interval or distribution exists to cover, so coverage is not reported, rather than reported as zero.
- **Totals including items issued after the origin:** the producer has no sales or purchase forecast.
- **Inventory, DIO and cash-conversion-cycle forecast error:** the producer does not forecast inventory, and this population has no inventory events. The period roll-forward and ratio identities remain covered by the GF-M49 v1 study.

## What would be needed to change the outcome

The following belong in a new protocol version (v2) with a fresh holdout. None is applied here:
- a producer rule for overdue items, for example scheduling them at origin + delay;
- or interval output.

The v1 result stands as recorded.
