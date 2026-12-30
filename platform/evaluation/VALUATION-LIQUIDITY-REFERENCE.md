# Valuation and redemption reference cases (#1564)

`valuation_liquidity_reference.py` holds exact, synthetic reference cases. It imports no producer, adds no catalogue ID and says nothing about forecast or investment performance.

| Case | Checked | Deliberate failing case |
| --- | --- | --- |
| E01 identity | Discounted distributions equal residual income, exactly, on a hand-derived schedule and 200 random ones | Omitting the terminal book-value bridge breaks the equality by the discounted closing book value |
| E02 | Cash flow stays 66 when research spending is capitalized with cash taxes unchanged | Adjusting profit alone gives 74; recomputing cash taxes at 25% gives 64 |
| E08 | Profit of 10 with a 10% capital cost and a 10% reinvestment return is worth 100 at 0%, 3% and 7% growth, by the formula and by a 40-year explicit forecast | A different return changes the value; growth at or above the discount rate is refused |
| Shared depth | Two funds selling into one market depth never sell more than that depth together; unmet cash is reported by day | Adding two stand-alone results spends the same depth twice |

## Redemption policy in this reference

All redemptions are known on day 0. A fund sells eligible units until cash and unsettled proceeds cover what it still owes. Scarce depth is split pro rata, with whole units by largest remainder and ties by fund ID. `redemption_range` reports both ends of an uncertain price proxy.

## Not covered

- **The E01 figure 136.672483.** Its inputs are not in the repository, so it is neither reproduced nor disputed here.
- The shared accounting schedule and the inflation index lag are in `ACCOUNTING-SCHEDULE-REFERENCE.md`. The MR01–MR18 mapping and family selection remain open on #1564.
- No producer is compared with these cases yet.
