# GF-M75 nonlinear construction declaration — Refs #187 #81

This declares the existing `gefi_quant.strategy_nonlinear_costs.construct_with_convex_costs`
entry, version `strategy-nonlinear-costs-1.0.0`, registry version identifier
`strategy-nonlinear-costs-1_0_0`, model definition `model-strategy-construction-engine`.
The producer, its baseline, numerical rules and original reference-study bytes
are unchanged. The new declaration and nineteen complete worked interfaces are
in `declarations/strategy-nonlinear-costs-1.0.0{,-example}.json`.

## Supported calculation

The supplied dated signals drive an existing diagonal-volatility scaling and
constraint-projection heuristic. The nonlinear entry searches each eligible
asset's lot grid between its current holdings and the baseline target, then
checks joint portfolio limits. This is **not a joint portfolio optimiser**.
An unsuccessful heuristic does not prove that the feasible region is empty.
The baseline's provisional lot-rounding breaches remain visible.

All money, weights, costs, residuals and objective components are exact rational
integer strings. Shares are signed integers. Exposures plus residual cash equal
supplied NAV; negative cash is not hidden. Turnover is one-way traded notional
divided by twice NAV. There is one supplied currency and no FX or financing.
The objective subtracts annualised diagonal-variance risk and cost/NAV from
declared horizon signal alpha; it is a supplied composite, not a calibrated
return or risk forecast. This entry does not consume a full covariance matrix.

Nondecreasing marginal participation tiers and nonnegative power-law impact
produce the declared convex cost. Quadratic impact is exact. Irrational
square-root impact uses the existing certified rational enclosure and charges
its upper end. Baseline repricing is evaluation only, never a second charge.

The independent worked case has targets A140/B-40/C0/D0, 140000 minor units
invested plus860000 cash, turnover0.31, nonlinear costs1320+1540+0+1440=4300,
and declared net objective0.01866. The baseline's own linear charge stays799;
repricing those baseline trades under the convex model costs13250. These are
synthetic exact arithmetic observations, not investment performance.

## Interface and refusal rules

JSON schemas close fixed objects and retain asset-keyed maps. They reject
numeric money, booleans masquerading as integers, unknown fields, missing
required fields, unrecognized assurances and incompatible impact exponents.
The declaration intentionally selects baseline impact spelling`"0"`; the old
producer also accepts other exact-zero decimal spellings. No old input is
silently reinterpreted or changed.

Semantic validation remains with the pinned producer: actual calendar dates,
future information, duplicate/unknown assets, complete bound/ADV maps, signed64
input amounts, decimal magnitude, positive volatility, convex-tier ordering,
terminal unbounded tier, and cross-field portfolio/cost identities. A schema
match does not prove financial correctness, provenance, permission or rights.

Nineteen worked interfaces retain computed, proof-blocked, baseline-unavailable,
baseline-infeasible, search-infeasible, joint-limit-infeasible and candidate-limit
paths. They include stale/incompatible/missing signals, missing volatility,
zero exposure, structural versus heuristic infeasibility, rounding breaches
and irrational impact. Unavailable targets remain null; stages that did not run
do not fabricate costs. `proof_required` remains
`blocked` / `UNSUPPORTED_CAPABILITY`; complete-workload proofs remain unsupported.
`experimentStatus:not_run` and `executionStatus:not_executed_separate_authorised_system`
are preserved. This declaration neither registers nor scores an experiment.

## S06 durable integration handoff

Bind this declaration digest, its five-file producer/import closure, the exact
configuration, admitted snapshot/source identities, project/tenant authority and
actual worker environment before execution. The producer's configuration digest
identifies supplied bytes; `sourceIdentityStatus:caller_declared_not_registry_verified`
does not establish dataset rights or source authenticity. An asset key or model
ID supplied in this request cannot grant another tenant access.

Admit canonical worker result bytes under the existing result/artifact contracts;
do not accept a caller-written computed/verified flag as an executed result.
Keep original and retry outcomes attributable to their own attempt. The included
`costChargeLedger` is a calculation trace, **not** a durable expense, privacy or
payment ledger. All holdings are proposals. No broker or real trade is called.
Shared API/database, contract definitions, CI wiring and UI remain unchanged.

The existing shared TypeScript declaration checker validates capability, file
pins and complete local import closure. It reports `no_registered_experiment`
for this entry; this is not durable run admission or product activation.

## Executed checks and remaining work

With repository-pinned Python3.12.14 and hash-locked CI dependencies:

```sh
cd platform
PYTHONPATH=services/quant-engine:evaluation python -m unittest discover \
  -s evaluation/tests -p test_gfm75_strategy_declaration.py -v
cd services/quant-engine
python -m unittest discover -s tests -p 'test_strategy*.py' -v
```

Seven new declaration methods validate all nineteen examples, original frozen
observations, full source closure, independent cash/cost/lot arithmetic, semantic
refusals, unsupported proof and fabricated unavailable outputs. Existing strategy
producer regression is37/37. Shared checker tests and the actual declaration
probe are retained under `evaluation/results/gfm75-declaration`. Initial missing
tsx / native strip-only TypeScript setup failures are not passing gate evidence;
the supported locked API/tsx tool path is used for qualification.

Next independent work is a preregistered GF-M75 study before any new scoring.
Empirical net performance needs permitted dated signals, returns, liquidity and
execution-cost outcomes, a frozen information cutoff and independent baselines.
A synthetic mechanism study can validate declared mechanics only. This version
does not add Black-Litterman, CVaR, covariance estimation, reinforcement learning,
generative returns, production privacy, shared product execution or financial
approval. The original issue remains open.
