# GF-M60, attempt 1: failed

`first-result.json` is the first result of the registered plan `gfm_protocols/plans/GF-M60.json` (#172). It is kept as it came out. It was made with the measuring code
`gfm_measures/gf_m60.py` of commit `a7ad3022aae3b49a32366be55513c783760af8c8` (SHA-256 `6b29ad66…3b52`).

| Criterion | Result |
| --- | --- |
| Reference checks | 25 of 25 |
| Accrued coupons, prices, hedge, cash flows, path results, margin, labels, scale, refusals, repeated execution | 0 mismatches |
| Extra mark inside each interval | 6 of 42, so the experiment **failed** |
| Paths in reverse order | 3 of 42, so the experiment **failed** |

Both causes are in the measuring code. The model, the plan and the thresholds were not changed.

- **Reverse order.** The two results were equal in every value. The comparison multiplied a number of more than 50 digits by one in 50-digit decimals, which rounded one side only. It now uses exact fractions.
- **Extra mark.** The two results held the same coupon payments in another order, because the model lists them interval by interval. The comparison now sorts both lists by date and bond, as the
  cash-flow criterion did from the start. Date, bond, sign and amount of each payment still have to agree.

The admitted result comes from the corrected measuring code. A reader can repeat attempt 1 with the code of the commit above.
