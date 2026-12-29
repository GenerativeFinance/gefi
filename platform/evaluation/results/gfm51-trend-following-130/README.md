# GF-M51 with trend-following-1.3.0, attempt 1: failed

`attempt-1.json` is the first result of the registered plan `gfm_protocols/plans/GF-M51.json` (#163). It is kept as it came out.

| Criterion | Result |
| --- | --- |
| Reference checks | 136 of 136 |
| Status, signals, positions, account, summary, always-long comparison, periods, other rules, age marks | 0 mismatches |
| Seven times every price, leaving out later days, refusal codes, repeated execution | 0 mismatches |
| Choice of a rule | 144 of 32,806 values differ, so the experiment **failed** |
| One more contract change without cost | 156 of 180 runs differ, so the experiment **failed** |

**Choice of a rule.** The plan expected the highest exact training return. The version selects the first rule within 0.000000000001 of the highest, and states this in its
result. Each value is compared again with a later decision date, so the 144 values belong to 12 runs of the grid. In them two training returns differ by less than 0.00000000000001.
No selected rule breaks the stated margin.

**Contract change.** The plan expected that one more contract change at an equal price and without cost changes nothing. The version declares that size of trades counts both
sides of a contract change. Only that number differs. Returns, positions and the account are equal.

In both cases the plan did not follow the rule that the version declares. The plan was not changed after the result was seen. Nothing here is admitted. The owner decides whether
the experiment stays failed or is registered again with this attempt beside it.
