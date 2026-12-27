# GF-M39, attempt 1: failed

`attempt-1.json` is the first result of the registered plan `gfm_protocols/plans/GF-M39.json` (#151). It is kept as it came out.

| Criterion | Result |
| --- | --- |
| Reference checks | 50 of 50 |
| State, cash table, investors, fees, returns, order of lists, repeated execution | 0 mismatches |
| Refusals with their registered code | 25 of 26, so the experiment **failed** |

The refusal `gap-between-periods` starts the second period on 2 January 2027 instead of 1 January. The plan expected `PERIOD_BOUNDARY`. The change also puts that
period's payment date, 1 January, outside the period, and `fund-cash-model-1.0.0` reports that first: `POSTING_DATE_OUTSIDE_PERIOD`. Both faults are in the input, so the
expectation in the plan was wrong and the refusal itself is not.

The plan was not changed after the result was seen. Nothing here is admitted. The owner decides whether the experiment stays failed or is registered again with this attempt beside it.
