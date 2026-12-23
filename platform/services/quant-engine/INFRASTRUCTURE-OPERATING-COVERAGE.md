# GF-M43 coverage without the termination payment

Refs #155. `infrastructure-1.0.0` books termination compensation as revenue of the last period. It is cash, and it does
repay debt, but it is not what the concession earns. Counting it raises that period's DSCR, and the LLCR of every
earlier period when the loan matures at the termination date.

Worked case: 100 of construction, 80 borrowed, 40 repaid each year, a 1.20 minimum on both ratios. The last year earns
20 and the concession ends with 40 of compensation.

| Period end | Ratio | Reported | Without the payment |
|---|---|---:|---:|
| 2028-01-01 | LLCR | 120/80 = 1.50 | 80/80 = 1.00, breach |
| 2028-12-31 | DSCR | 60/40 = 1.50 | 20/40 = 0.50, breach |

`gefi_quant.infrastructure_operating_coverage` (`infrastructure-operating-coverage-1.0.0`) runs the unchanged producer
and returns both versions of each ratio. Funding deficits come first in the result. `coverage.decisionReady` is false,
with reasons, when any of these hold:

- mandatory debt service or the reserve is short in any period;
- debt is outstanding at the end, or the schedule stopped early;
- a covenant breach is hidden by the compensation;
- a covenant ratio is unavailable.

A reported breach is a result, so on its own it does not make coverage unready.

If the concession ends before it operates, its last period is construction. LLCR counts no construction cash, so the
compensation was never in it and nothing is taken out.

Limits: distributions and cash traps still follow the reported covenant, so a payout allowed by the compensation is not
reversed. Handback cost stays deducted. Whether a loan agreement counts such a payment is a contract term that the
GF-M43 owner must decide for any successor. The component is not declared, dispatched or shown on a screen, and all
amounts here are synthetic.
