# Portfolio optimiser and liquidity stress model declarations

Current GF-M02 result-contract follow-up: [exact portfolio result readback](portfolio-result-readback.md).
The later #679 synthetic min-variance study is retained as passed, separately
from the original kernel/reference `not_run` tags and project activation.

| Issue | Producer version and declared registry ID | Recorded reference |
| --- | --- | --- |
| #115 · GF-M02 | `portfolio-optimiser-1.0.0` and `portfolio-optimiser-1_0_0` | [Inputs](../../services/quant-engine/tests/reference_studies/portfolio-2026-12-03-inputs.json) · [Observations](../../services/quant-engine/tests/reference_studies/portfolio-2026-12-03-observed.json) · [Declaration](../../services/quant-engine/declarations/portfolio-optimiser-1.0.0.json) |
| #120 · GF-M07 | `liquidity-stress-1.0.0` and `liquidity-stress-1_0_0` | [Inputs](../../services/quant-engine/tests/reference_studies/liquidity-2026-12-03-inputs.json) · [Observations](../../services/quant-engine/tests/reference_studies/liquidity-2026-12-03-observed.json) · [Declaration](../../services/quant-engine/declarations/liquidity-stress-1.0.0.json) |

The declarations pin the producer, its numerical dependencies and the original study bytes. Canonical Python evaluation tests validate all 20 frozen inputs and outcomes, repeat proof refusal and check that unavailable quantities cannot be replaced by fabricated outputs. The producer enforces rules that cross input fields, including covariance alignment, budget identity, collateral identity, currency and date relationships.

The portfolio `two_asset` case assigns exact weights `9/13` and `4/13`. At 1,300 USD minor units of capital, the exposures are 900 and 400. Period variance is `9/325`. Keep the period and covariance source in view, and render the infeasible case without weights or an objective value.

The liquidity `leap_ladder` case covers four calendar days and finishes with 10 free and 40 restricted USD minor units. In `clustered`, the first unmet obligation on 2024-02-29 requires 40 and has 20 available in the free account. The result retains the 20-unit gap and pending events. LCR and NSFR remain unavailable until an approved jurisdiction-specific rule pack is present.

Both populations are public synthetic numerical references. The primary GF-M02 and GF-M07 experiments remain `not_run`. The portfolio's held-out performance claim requires approved returns and an independently specified comparison baseline. An empirical liquidity study needs a permitted adverse funding population. Regulatory ratio claims require a separately reviewed rule pack. The declaration digests are available for S01's authorized model-version and run binding and for S03's presentation work.

## Liquidity outflow sensitivity

The bounded GF-M07 worked comparison varies only the scenario ID and outflow multiplier
in the frozen `clustered` case. Each request has a separate configuration digest and
the same source, effective date, currency and horizon. Amounts are USD minor units.

| Supplied outflow multiplier | Fully covered calendar days | Closing free cash | First unmet obligation on 2024-02-29 |
| --- | --- | --- | --- |
| 1 | 1 | 20 | Second obligation. 40 required, 20 available, gap 20. |
| 1.5 | 1 | 100 | First obligation. 120 required, 100 available, gap 20. |
| 2 | 1 | 100 | First obligation. 160 required, 100 available, gap 60. |

Every row keeps 40 restricted and both regulatory ratios unavailable. The larger shock
can leave more cash at truncation because the producer stops before posting an indivisible
payment it cannot fund. Show the stop and pending obligations alongside closing cash.
The producer rejects outflow multipliers below one. The collected arithmetic,
collateral and scenario-lineage checks support this bounded scope.
