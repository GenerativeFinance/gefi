# GF-M49-FA cash-gap diagnosis

The retained final attempt failed its registered cash-gap criterion. Mean absolute cash-gap error was 247,058 USD minor units higher than the contractual due-date baseline, with a 95% entity-cluster interval from 124,274 to 378,084 across 2,108 units. Collections and payments each passed their weekly accuracy criterion. The final attempt, development attempt, and v1 protocol retain their original bytes. [Study and archived outcomes](GFM49-FORECAST-ACCURACY.md)

## Development readback

The diagnostic uses `development-attempt-1.json` and selects the unit with the largest model-minus-baseline absolute cash-gap error. It checks the pinned protocol and development file digests before reading the archived rows. To trace individual items for the selected unit, it regenerates the first 60 entities using the original seed and calendar, preserving the original development streams. It reproduces the opening balance, lagged open ledger, trailing delays, weekly flows, and ageing buckets in the retained unit. The historical paid dates attribute errors after the forecast origin.

**Accounting.** Across 495 retained development units, 19,305 weekly cash roll-forwards had a maximum residual of zero minor units. All 990 producer schedules reconciled the opening item value to the ageing statuses and their scheduled amounts to the weekly buckets, also with zero residual. Both forecasts and the actual path use the same opening cash. These are accounting checks.

**Forecast accuracy.** Across 6,435 unit-weeks the model had lower mean absolute collection and payment errors overall, while the absolute error of the 13-week cash gap was higher.

| Development error in USD minor units | Model | Due-date baseline | Model − baseline |
| --- | ---: | ---: | ---: |
| Weekly collections MAE | 1,124,648 | 1,825,097 | −700,449 |
| Weekly payments MAE | 636,688 | 945,396 | −308,708 |
| 13-week cash-gap MAE | 574,813 | 445,498 | +129,315 |

There were 79 actual first shortfalls. The model missed 42, matched the first week in 13, was early in 12 and was late in 12. The baseline missed 58, matched 13, was early in 4 and was late in 4. Of the 416 units without an actual shortfall, the model forecast 30 false alarms and the baseline forecast zero. A shortfall means a negative weekly closing balance, or an already negative opening balance. An exactly zero balance does not create a shortfall.

## Largest development miss

`w014@2024-07-01` opened at **3,950,916** minor units on all paths. The origin policy yields this value by rounding `0.844561431051674 × 60,814,892 ÷ 13`, using supplier bill payments known at the origin from the preceding 91 days. The trace reproduced median delays of 9 calendar days on receivables and 3 on payables.

| Week starting in 2024 | Actual collections | Model collections | Actual payments | Model payments | Actual close | Model close | Baseline close |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 · 1 July | 4,941,312 | 6,703,317 | 22,341,178 | 5,072,476 | −13,448,950 | 5,581,757 | −10,279,753 |
| 2 · 8 July | 9,021,130 | 6,143,299 | 16,952,583 | 5,602,473 | −21,380,403 | 6,122,583 | −6,913,920 |
| 8 · 19 August | 1,282,087 | 3,481,074 | 3,256,407 | 4,879,929 | −24,883,116 | 6,893,064 | −16,915,049 |

Actual cash first fell below zero in week 1 and reached its trough in week 8. The model forecast no shortfall. Its gap error was **24,883,116** minor units, versus **7,968,067** for the baseline, an excess of **16,915,049**. The weekly JSON trace includes all 13 weeks and the baseline flows.

The producer assigned **28,618,812** minor units of bills to `overdue_unresolved`. Those exact bills were paid in weeks 1 and 2, **17,268,702** and **11,350,110**, respectively. At the actual week-8 trough, the model had overforecast cumulative collections by **3,157,368** and underforecast cumulative payments by **28,618,812**. Together those differences explain the **31,776,180** overstatement of cash at the trough. The receipts side also omitted overdue items. Of 4,746,129 minor units marked `overdue_unresolved`, 1,078,980 settled in the horizon, all in week 1. Other collection timing differences more than offset that omission at the trough.

## Remaining forecast gap

The hand-calculated regression shows why reconciled ageing can still miss cash risk. An overdue bill leaves the model's dated cash schedule, while its value remains in ageing. The missing input is a defensible settlement date or distribution for overdue items using information available at the origin, especially during supplier-payment disruptions. The due-date baseline happens to bring the witness's missing bills into week 1. The trace supports the coverage diagnosis and leaves candidate selection open. The archived failed result remains the latest attempt. Any candidate would need a fresh final population and a registered baseline and thresholds before scoring.

## Reproduce

Run from the repository root. The diagnostic writes its report to standard output and the tests exercise the original attempt pins as well as the hand-calculated case.

```sh
export PYTHONPATH=platform/evaluation:platform/services/quant-engine
python3 platform/evaluation/working_capital_cash_gap_diagnosis.py
python3 -m unittest discover -s platform/evaluation/tests -p 'test_working_capital*.py'
python3 -m unittest discover -s platform/evaluation/tests -p 'test_retained_study_results.py'
```
