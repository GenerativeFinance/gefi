# GF-M75 preregistered synthetic construction mechanics — Refs #187

This is a finite two-asset experiment of the unchanged
`strategy-nonlinear-costs-1.0.0` producer. It checks exact cost/constraint mechanics
and separately reports simulated portfolio outcomes. It is not historical or
live investment performance, a calibrated forecast, a joint optimizer, or a
completed authorized application run. No real trades occur.

## Registration and isolation

The exact [protocol](protocols/gfm75-cost-mechanics-v1.json) was committed and
pushed in `757de88a`, before implementation commit `241f2888` existed. Runtime
resolves the first-add commit and its actual UTC committer time, verifies the
unchanged protocol blob and implementation ancestry, and refuses shallow history
or an uncommitted checkout. A typed registration timestamp alone grants nothing.

Development seed75001:12 books. Final seed75117:32 books. There is no fitting or
parameter selection. Development result at `134ad16e` was committed/pushed in
`a9f16ad9` before final execution. Final attempt source is `a9f16ad9`; runner and
generator hashes match development. Output files are exclusive/create-only.
Final execution refuses a changed development protocol/source identity. These
research guards are not S06's durable permission, holdout-consumption or retry
ledger. The original protocols, producer and reference-study observations remain
unchanged; the older public references are known development evidence.

All books have separate keyed streams for decision inputs and future outcomes,
distinct asset/source IDs, and nonoverlapping twenty-calendar-day windows.
Signals are selected by **publication date and as-of date** at the decision.
A later-published revision of an earlier observation is excluded until released.
Replacing its score with1000000 must not change actual selected inputs or output.
Only future business-day returns enter scoring. There is no intraday or holiday
calendar claim. Synthetic returns deliberately depend on the supplied signal;
any apparent alpha is part of the declared generator, not discovered economics.

## Independent measurements

The producer's own slacks and success flags are not used to establish invariants.
The runner independently recomputes cash/exposure/NAV, lots, gross/net/bounds,
turnover, objective components, marginal-tier integration and quadratic impact,
baseline repricing, and once-only costs using Fractions. It checks every
eligible search choice against independently enumerated per-asset lot candidates.
It also enumerates the full two-asset joint feasible grid, at most25921 pairs,
and reports objective regret and feasible books rejected by the heuristic.
The latter are descriptive because the producer never promised joint optimality.

Six plants per book: future as-of, all stale, all incompatible horizons,
impossible bounds, decreasing marginal tiers and unsupported proof. Rejected
books and complete plant outputs remain in the result. Performance comparisons
use the explicitly counted common feasible population only. Same-book baseline
trades are repriced under the same convex cost/execution-ADV assumptions; their
original linear charge is never added a second time. No-rebalance is shown
separately. Price paths are compounded, target share counts stay fixed, cash earns
zero, and financing is absent. This is a single-horizon scenario comparison,
not a multi-period rebalancing policy.

The five registered zero-error mechanics criteria use the existing
`gfm_experiments.evaluate` point-metric rule. Return, concentration, risk, regret
and bootstrap intervals have **no performance pass threshold**. Predictive
interval coverage remains null: this constructor supplies no return interval.

## Actual results

| Quantity | Development attempt1 | Final attempt1 |
| --- | ---: | ---: |
| All synthetic books |12|32|
| Producer executions including replay/canary/plants |108|288|
| Refusal plants |72|192|
| Eligible independently checked lot choices |20|48|
| Computed/common-feasible comparison books |10|24|
| Rejected books, all still present |2|8|
| Rejected books with a feasible joint-grid alternative |2|8|
| All five mechanics violation counts |0|0|

Both scoped mechanics attempts pass. **The rejection result is material:** the
separable constructor rejects eight final books although the independent joint
grid is feasible. It must not be described as a global infeasibility certificate.
Mean final joint-objective regret among computed books is0.0000315, maximum0.000756.

On the24 comparable final books: cost-aware mean simulated gross return1.3061%,
net0.7643%; repriced linear baseline gross4.3522%, net-3.3646%; no-rebalance
net-0.0994%. Mean paired simulated net difference is+4.1289 percentage points,
descriptive95% paired-book percentile interval[+1.2280,+7.0980] percentage points
over500 fixed-seed replicates. Development's paired mean is negative and its
interval crosses zero (see the exact retained summary). Do not select or combine
the two outcomes to advertise positive performance.

The high differences depend on invented signal strength, costs and liquidity
shocks. Cost-aware mean simulated cost is54.1804 minor units versus771.6821 for
the baseline at NAV10000; this is not calibrated market impact. Mean turnover
is0.13333 and mean maximum absolute initial weight0.19375. Conditional alpha
MAE/RMSE, predicted diagonal versus simulated horizon variance, each regime's
comparison and exact rational observations are retained. Their synthetic
calibration is not market calibration or a confidence guarantee.

## Execution and evidence

```sh
cd platform
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover \
  -s evaluation/tests -p test_gfm75_cost_mechanics.py -v
python evaluation/gfm75_cost_mechanics.py --stage development --out /tmp/new-development.json
python evaluation/gfm75_cost_mechanics.py --stage final \
  --development-report /tmp/new-development.json --out /tmp/new-final.json
```

The example is for a new authorized attempt identity; it does not make the
already observed final population fresh. Retain prior outcomes. Nine collected
development-only tests use seed999, never generate the registered final seed,
and cover independent exact optima/costs, audit tampering, publication timing,
disjoint dates, deterministic streams, six plants, fixed-share compounding and
descriptive uncertainty. The initial test used a one-tier fixture with a
three-tier plant and failed; that setup failure is retained. Corrected tests pass.
Actual overwrite and altered development-source CLI paths refuse with exit2
before final generation.

Pinned Python3.12.14 on one macOS arm64 host; no network/GPU in either study run.
Observed development1.753s/peak processRSS28377088bytes and final4.726s/33898496bytes.
SIGALRM enforces120s wall time. The1GiB memory budget is **not an enforced memory
limit**; RSS is observed process peak, not virtual-address space, incremental
per-book memory or cost. No unsupported resource claim is made.

Full raw outcomes, actual source/protocol/environment identities, negative paths
and per-file hashes: [results/gfm75-cost-mechanics](results/gfm75-cost-mechanics).
`summary.json` is a human-readable approximation; raw rational observations are
authoritative. No final outcome was replaced or rerun to obtain a passing return.

## Owner integration gates

This is a raw measurement report **pending the existing #73 admission**. It does
not create a competing result schema, ledger, API or product availability state.
S02 must review the separate experiment version and register/promo its scheduled
execution/admission path; this patch does not change shared CI or its registered
experiment set. The existing Python discovery collects the nine new unit methods.
S06 owns authorized dataset/configuration/producer/environment/attempt/artifact
binding and durable result acceptance. The model-local declaration is supplied
independently in #698. Product presentation and real permitted datasets remain
additional acceptance work. Full-workload proof stays unsupported, privacy is
not run, and #187 remains open.

Method context: [Lobo, Fazel and Boyd](https://web.stanford.edu/~boyd/papers/portfolio.html)
distinguish optimization from suboptimal policies under transaction costs;
[Boyd et al.](https://web.stanford.edu/~boyd/papers/cvx_portfolio.html) describe
multi-period risk/cost trade-offs. This study evaluates the existing bounded
separable heuristic; it does not claim to implement either paper's full method.
