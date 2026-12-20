# GF-M73 completion-aware training objective

Refs #185 and #81. `execution-completion-policy-1.0.0` exposes
`gefi_quant.execution_completion_policy.train_completion_policy` as registry
candidate `execution-completion-policy-1_0_0`. The declaration and complete
worked response pin the exact producer, imports and numerical fixtures.

The policy reuses the deterministic impact stepper, action bounds and
seeded tabular Q-learning primitives. The state uses the decision bucket and
the policy's remaining inventory bin. It sees declared forecast capacity and
its own fills. A last-bucket action attempts remaining shares up to the
forecast cap. Each episode ends at completion or the last bucket. The
learner adds residual shares times arrival price times the declared penalty
rate to terminal cost. Validation, test, TWAP, forecast VWAP and front-loaded
replay use the same cost. Raw shortfall, residual, penalty and total reward
remain separate. Reward is negative penalized shortfall in basis points of
full parent arrival notional. Q values are floats; reported cost and reward
are exact ratios. A canonical unsigned 64-bit seed string avoids JSON number
rounding between Python and the application.

Training only sees training scenarios, uses an explicit fixed seed and
round-robin population, and runs at most 245,000 decisions. Validation and
test each receive immutable learned tables. The adapter refuses a shared
market-volume and midpoint path across partitions even if an ID or impact
family changes. Equal numerical paths are a detected overlap; independent
market clusters and time roles still need authorized snapshot provenance and
an approved protocol. The worked hand fixture contains a distinct invented
two-bucket path in each partition.

With zero penalty the known-answer fit gives Q values 2,000 and 0 bps,
favoring deferral. With the declared 5,000 bps residual penalty it gives
−500 and 0 bps, changing the greedy first action from 0 to the full forecast
cap. The test path still fills only 7 of 10 shares. Its −140 minor-unit raw
shortfall and 150 minor-unit completion penalty yield a reward of −100 bps.
These are deterministic reference results for the declared assumptions. A
positive penalty does not guarantee completion, market stability or savings.

#720's original five failed GF-M73-SYN1 attempts still measure the previous
objective and population. This version leaves their data and results intact.
The separate #753 top-of-book paper simulator measures different fill and
latency assumptions; this learner uses the earlier synthetic impact stepper.

## Remaining acceptance

The numerical correction, split controls and schema/interface tests enter
existing collection. The new version needs a fresh preregistered empirical
protocol and permitted order-book/market snapshots with documented clocks,
coverage and temporally separated roles before any final scoring. The
authorized worker, shared attempt receipts and current project UI still need
existing owner integration. The full GF-M73 experiment remains `not_run`.

## Limits check and admission route (S15, Refs #185)

`tests/test_execution_completion_limits.py` replays every validation and test
trajectory of this unchanged 1.0.0 producer with exact integers. It covers the
learned policy and the TWAP, forecast-VWAP and arrival-front-loaded baselines,
over five inline synthetic cases: base, a sell-side shock, missing liquidity,
zero liquidity and thin infeasible capacity. It checks that per-bucket fills
stay within `floor(cap × volume)`, that nothing executes after the horizon,
that filled plus unfilled equals the order, and that every clip is counted as
a violation. Output stays simulation-only and `not_run`. All checks pass, and
no defect was found.

The choice between a no-fit frozen-reference experiment and a preregistered
trained-policy research study is not decided, and no default applies. The
options, their prerequisites and their owners are in
`platform/evaluation/GFM73-ADMISSION-ROUTE.md`. The owner/founder decides,
through #185 and #1258. S08/S09 implement, after S06's #1321.
