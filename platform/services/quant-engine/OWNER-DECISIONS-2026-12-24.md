# Owner decisions of 24 December 2026 and the versions that carry them out

The repository owner answered these questions in a working session on 24 December 2026. No GitHub comment records them.
Each change is a new module. Old versions, declarations, results and attempts are unchanged, and nothing is activated.

| Model | Decision | New version | Declared |
| --- | --- | --- | --- |
| GF-M51 (#163) | Charge trades caused by drift and contract rolls | `trend-following-1.1.0` | Yes |
| GF-M52 (#164) | Charge trades caused by drift | `cross-sectional-reversion-1.1.0` | Yes |
| GF-M55 (#167) | Exact arithmetic, so equal positions tie (option T1); refuse a release dated before its own period | `macro-signal-1.1.0` | Yes |
| GF-M56 (#168) | `carry-trade-1.1.0` is the current version | Already merged | Yes |
| GF-M62 (#174) | Take the quoting precision; refuse an edge that rounding could explain | `fx-triangular-cycle-1.1.0` | Yes |
| GF-M63 (#175) | Refuse total variance that falls with expiry | `calendar-spread-1.1.0` | No, like `1.0.1` |
| GF-M68 (#180) | Refuse outcomes that overlap | `momentum-walk-forward-1.1.0` | No, like `1.0.0` |
| GF-M73 (#185) | Compare fixed schedules, route (a). No training is authorized | None yet | |

## How each rule works

- **Every trade pays (GF-M51, GF-M52).** `position_accounting.py` carries the amount held in each name. Cost applies to the gap between
  that amount and the target, so a roll pays for the sale and the purchase. `turnover` counts every trade and `targetChangeTurnover`
  keeps the 1.0.0 measure. In GF-M52 the target applies to what is left after paying for the trade, solved exactly. Net returns with a cost are not comparable with 1.0.0. The cost-sensitivity entries still use the old rule.
- **Unavailable names (GF-M52).** The owner added this later the same day: block the trade. A name that is not `active` on a date is not
  bought or sold on it, whether to undo drift, to rebalance or to close. What is held stays, and the other names still go to their targets,
  so the book may not be neutral until the name is active again. `notTraded` lists the names. A held name with no return is still refused.
- **Total loss (GF-M52).** A return of `-1` made the half-life diagnostic in 1.0.0 stop with an unhandled error. 1.1.0 leaves that asset out of
  the fit from that date and names it in `excludedAfterTotalLoss`. This was a defect found in review, not an owner decision.
- **Exact ranks (GF-M55).** On the frozen replay, 1.0.0 misses one reference and 1.1.0 misses none. The check was written after the failure
  was seen, so it is development evidence. Attempt 1 stays failed, and a new attempt needs its protocol registered first. Periods must
  be written `YYYY-MM` or `YYYY-Qn`.
- **Rounding (GF-M62).** An edge must still beat `minNetBps` when every quote is moved half a unit against the trader. A price finer than its
  declared precision is refused. `null` means the displayed price is the price that trades.
- **Variance order (GF-M63).** It applies to options with equal forwards. With different forwards the comparison is not an arbitrage
  condition, and the result says `not_comparable`. Only the supplied volatilities are tested, not the quoted prices or scenarios.
  Equal total variance is accepted. The model takes two legs with one strike, so unequal strikes, one expiry or two equal
  expiries are already refused by `1.0.1`, and nothing is checked across strikes.
- **Separate periods (GF-M68).** Periods are taken earliest first. One that starts before the last scored outcome ends is listed under
  `refusedPeriods` and not scored, even if its own outcome starts later. The choice uses dates alone, and at least two periods must remain.
  A rebalance on the day the last scored outcome ends is scored. Dates are compared as given, so gaps may be irregular. The last period
  has no next rebalance, so its outcome may end at any later date.

## Still open

Drawdown policy for GF-M56, vintage timing for GF-M55 (question V),
and options O1 to O6 for the GF-M67 and GF-M68 rankings. Independent
review of every version above is also needed. All inputs here are synthetic.
