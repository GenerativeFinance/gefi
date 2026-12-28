# GF-M74: admission of outside data, first attempt

**Status: failed.** The registered plan is `platform/evaluation/gfm_protocols/plans/GF-M74.json`, pushed before the measuring code was written. `attempt-1.json` holds the complete result.

Three criteria failed:

| Criterion | Failed | Compared |
| --- | --- | --- |
| `status-mismatch-count` | 28 | 49 executions |
| `list-order-mismatch-count` | 28 | 32 executions |
| `later-value-mismatch-count` | 21 | 21 executions |

## Why

The plan is wrong. One of its eight values is 1,000,000.000001. `alt-data-1.0.0` accepts values from -1,000,000 to 1,000,000 and refuses this one with `DECIMAL_RANGE`. It stands in seven of the eight collections, so 28 of the 32 grid executions gave no result.

In the 21 executions that gave a result, no decision, value, share or count differed. The 81 checks of the hand study and the 16 refusals agreed too. That is not enough to pass: the plan asked for 32 grid results.

The plan, its thresholds and its grid stay as they were registered. Only the repository owner can decide on a second registration.

## A limit worth a decision

A limit of 1,000,000 is low for outside data. Card sales or visits of a large company are above it, and version 1.0.0 cannot take them.
