# GF-M73 deterministic paper book replay

Refs #185 and #81. The callable is
`gefi_quant.paper_book_execution.replay_paper_execution`, producer
`paper-book-execution-1.0.0`, registry ID `paper-book-execution-1_0_0`,
model definition `model-rl-execution-agent`. The closed schemas and full
worked input/output are under [declarations](declarations).

## Assumptions, measurement and work limits

- Run a fixed parent schedule, TWAP and forecast-volume VWAP against the same
  supplied book for each declared latency. All schedules remain fixed across
  delays. Both baselines reuse the existing share-allocation rules and the
  supplied forecast. The book is visible only to the simulator. The caller
  is responsible for the provenance and decision-time availability of any
  supplied schedule or forecast.
- In bucket `t + latency`, the paper simulator attempts to fill the slice
  decided in bucket `t` at the displayed ask for a buy or bid for a sell.
  Filled shares are the minimum of displayed size, floored participation
  capacity, requested shares, remaining order and remaining signed position
  capacity. The child remainder is cancelled in the simulator immediately.
  An arrival at or after the exclusive horizon expires in transit.
- A missing quote or volume gives no fill and an explicit reason. Zero book
  size and zero volume are known values. No fill yields a null average price.
  The terminal mark is a required input. Latency is quantized to the supplied
  equal-duration clock. No passive priority, multiple price levels,
  endogenous impact, hidden liquidity or actual order execution is modeled.
- Net cash is signed notional less fees. Execution shortfall is side-adjusted
  midpoint movement plus the quoted spread from that midpoint and the
  proportional fee. The terminal opportunity cost uses remaining shares and
  the side-adjusted move from the arrival to terminal mark. The separately
  configured completion penalty and raw shortfall remain visible. Reward is
  the negative sum of those costs in basis points of full parent arrival
  notional. Money uses exact ratios in currency minor units; only share
  capacity and baseline allocation use integer rounding. The penalty is a
  caller policy and does not guarantee completion or make costs from different
  completion levels directly comparable.
- At most 100 buckets, eight delays and three schedules, for at most 2,400
  bucket evaluations. Quantity, displayed size and positions are bounded
  integer shares. These are algorithmic limits.

## Numerical readback

The invented four-bucket buy fixture requests eight shares. At zero delay it
fills six, pays 6.36 minor units in fees and records raw shortfall of 38.36
minor units. At 250 ms it fills four, pays 4.00 minor units in fees and marks
raw shortfall at −4.00 minor units. The completion penalty rises from 10 to
20 minor units. The reported raw cost falls in this fixture while completion
falls too. The baseline artifacts retain the same clock, order and assumptions.
There is one invented market path, so uncertainty and empirical execution
quality remain unavailable. The numerical fixtures and their expected values
are independent of the five failed GF-M73-SYN1 attempts in #720.

## Acceptance on this branch

| Original criterion | Evidence and remaining requirement |
| --- | --- |
| Versioned model boundary | Pinned source and transitive imports, closed schemas, exact worked fixture, disclosed units, rounding and missing behavior. |
| Authorized runs and provenance | The declaration is a candidate. The platform needs an owner-approved dispatch for this entry, active project capability and admitted snapshot rights, plus durable manifest and receipt retrieval. |
| Distinct GF-M73 checks | The existing learner/stress checks cover training isolation, market shocks and simulator mismatch. This slice adds delayed partial fills, top-of-book and position bounds, same-information benchmarks and exact shortfall/reward conformance. |
| Attempt evidence | The worked paper replay is numerical evidence. #720 retains five distinct failed synthetic attempts. Shared admitted attempt/evidence binding and a future empirical population remain required. |
| CI and statistical experiment | Existing test discovery picks up the numerical checks. The prior Q-table was trained on unpenalized shortfall. Training against the new reward needs a separately versioned learner and a fresh preregistered evaluation with permitted snapshots, separated splits and published compute bounds. |
| Product availability | Registry activation and authorized workspace configuration, run, receipt display and failure states remain pending. |

The current model experiment stays `not_run`. There is no order routing
connection or financial-use authorization. S06 can adopt the exact declared
entry, schema and worked fixture through the existing API/worker allowlist.
S02 owns experiment admission and CI policy, and S03 owns the workspace
presentation of genuine availability and separate cost/completion outcomes.
