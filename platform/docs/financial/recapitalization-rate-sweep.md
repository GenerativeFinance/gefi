# Recapitalization rate and cash-sweep scenarios

`gefi_quant.recapitalization_scenarios.recapitalization_scenarios` provides a deterministic GF-M27 scenario grid under `recapitalization-rate-sweep-1.0.0`. Use the existing revised recapitalization input, the IDs of explicitly floating facilities, and one to twenty named shifts and sweep percentages. [GF-M27 issue](https://github.com/GenerativeFinance/gefi/issues/140)

Each shift adds a signed number of parts per million to each selected facility's reference reset. Other facility curves, spreads, floors, dates, balances, fees and draw terms retain their original inputs. The contractual rate floor still applies. The debt schedule pays required fees, interest and principal before allocating the optional sweep from cash above the reserve. The revised recapitalization policy withholds a proposed closing distribution if it would leave the schedule unfunded. A shock may still leave unpaid mandatory debt after withholding, which remains blocked.

## Synthetic worked scenario

Closing sources are 220, including 200 of new debt. Retiring the prior facility costs 110 and transaction fees are 5. The proposed 100 distribution would leave 5 cash at closing. During the subsequent 365-day period, the business contributes 25. All amounts below are USD minor units.

| Case | Reference before floor | Sweep fraction | Distribution | Interest paid | Principal swept | Closing cash | Closing debt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Downside | 20% | 50% | 0 | 40 | 45 | 45 | 155 |
| Base | 10% | 0% | 100 | 20 | 0 | 10 | 200 |
| Upside | −10% | 50% | 100 | 0 | 15 | 15 | 185 |

The downside retains 105 at closing before collecting 25, servicing 40 and sweeping half of the 90 left. The base and upside retain 5 each. Closing sources and uses, debt cash, and principal residuals are all zero. [Exact inputs, hand expectations and complete results](../../services/quant-engine/tests/reference_studies/recapitalization-rate-sweep-2026-12-07-observed.json)

The grid uses caller-supplied assumptions. It supplies no probability, market quotes, covenant interpretation, ownership conversion model or authorized distribution. The pre-existing GF-M27 experiment and revised producer qualification keep their original evidence and status.
