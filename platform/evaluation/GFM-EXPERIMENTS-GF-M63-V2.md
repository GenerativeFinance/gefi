# GF-M63, version 2 of the experiment: failed

Plan: `gfm_protocols/plans/v2.GF-M63.json`. Engine: `calendar-spread-1.2.0`. Date: 1 January 2027.

| Criterion | Limit | Found |
| --- | --- | --- |
| `option-sensitivity-mismatch-count` | 0 | 3 of 290 values |
| All fifteen others | as registered | passed |

**Cause.** The engine takes the sensitivity to volatility from two prices, one step of 0.0001 above and one below. At a volatility of 0.1 and 73 days to expiry, the result differs from the exact formula by a little more than one millionth of its size, which is the limit. All three cases are of this kind. Values, gains and losses, price ages and refusals are right.

**How it was found.** The first run of this plan passed. Its measuring code had checked the sensitivities only at the grid points of version 1 of the experiment, and not at the 134 option results that version 2 added. The plan asks for every option result. The code was completed, and then this criterion failed. No limit, text or grid point was changed after that.

**What follows.** `calendar-spread-1.3.0` takes both sensitivities from the formula. Version 3 of the experiment measures it. Version 1.2.0 is not offered to projects.
