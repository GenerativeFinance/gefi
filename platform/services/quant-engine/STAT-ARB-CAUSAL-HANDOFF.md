# GF-M57 causal formation and execution accounting

Refs #169 and #81. This is a new numerical research baseline, not completion of
the Statistical Arbitrage Engine's empirical or product acceptance. Full GF-M57
experiment status remains `not_run`. Orders are never routed.

## Confirmed defect and version boundary

On main `353347822e65c34f2ae53a3539e332fa2fc37aa0`, the existing
`stat-arb-1.0.0` selects its fitted universe using availability through the
first held-out close. In the public seed7, 240-close, six-name synthetic fixture,
changing only a0's prices from bar120 onward to null, with declared delisting
return -0.3, changes first-fold fitted names **6 to5** and changes all three inner
validation scores. Selected threshold stays **1.5** in both runs. Training prices
before120 are identical. `legacy-before.json`, `inputs.json` and the fresh full
`legacy-reexecution.json` retain this reproduction.

`stat-arb-causal-1.0.0` is a separate producer and declaration. Legacy producer,
reference fixtures, accepted receipts and shared replay policies are unchanged.
Inner membership/loadings use `[trainStart, trainEnd-innerValidationBars)` only;
outer membership/loadings use `[trainStart, trainEnd)` only. Availability after
formation changes actual fills, not fitted membership. Inner validation selects
the threshold; no outer test metric selects it. The same three declared
multiple-comparison sensitivity controls remain inspectable.

## Financial convention

Inputs are explicitly caller-supplied adjusted closes in one declared common
currency. No FX, adjustment, point-in-time identity or rights are inferred.
Per-bar rates, availability and bar ordering are caller declarations, not dated
market observations. Supported missing prices form a terminal null suffix only.

Returns are `p[t]/p[t-1]-1`. Frozen OLS residual sums use the legacy residual-scale
normalization. Mean-centered scores generate net-zero, gross-one targets. Signal
close `t-delay` fills at close `t`, with `delay>=1`, and earns the return ending
at `t+1`. Missing fill prices, unavailable borrow, or name/beta exposure excess
refuse the entire basket. There is no neutrality or cash balancing plug.

All ledger values are fractions of **fixed initial gross capital**:

- Gross PnL: `sum(w[k]*r[k,t+1])`.
- Marked surviving exposure: `w[k]*(1+r[k,t+1])`.
- Rebalance turnover: `sum(abs(target[k]-markedCarry[k]))`.
- Terminal turnover: sum absolute marked surviving exposure at the final close.
- Transaction costs: declared proportional fee times both turnover components.
- Borrow: declared per-bar rate times target short gross.
- Funding: declared per-bar rate times target long gross; short rebate is zero.
- Net PnL: gross minus transaction, borrow and funding costs.

A held delisting settles exactly once at its explicit return and removes that
exposure. Its settlement has no additional transaction fee. Each fold ends flat.
There is no reinvestment or compounded-equity claim. Drawdown is the additive
peak-to-trough loss fraction of initial capital. Volatility and Sharpe-to-zero
are labeled **IID diagnostics**; sample standard deviation uses n-1, undefined
values are null, and zero volatility does not produce an infinite Sharpe.
Sharpe's time aggregation depends on assumptions including zero serial
correlation ([original author source](https://web.stanford.edu/~wfsharpe/art/sr/SR.htm)).
Approximate residual p-values are not calibrated dependent-market tests; the
[original BH method](https://doi.org/10.1111/j.2517-6161.1995.tb02031.x) does not
establish validated FDR control for this producer.

## Actual reference execution

Source execution after integrating mainffc4aedb: `21edd2acf7badf3a5dbb40338fbe8bd74a38fe91`, CPython3.11.16,
macOS arm64. Package versions, binary/source/import closure digests, commands,
full inputs/outputs, rational expectations, tolerances and differences are in
`tests/reference_studies/stat-arb-causal-2026-12-07/manifest.json` and its pinned
files. The example declaration is an **observed interface example**, not an
independent oracle, registered study or durable admission.

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_stat_arb_causal test_stat_arb_causal_declaration -v
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/record_stat_arb_causal.py
```

Results: **14/14 tests**, **42/42 independent rational ledger comparisons**,
maximum absolute difference **2.7755575615628914e-17**, tolerance1e-14.
The hand ledger independently specifies short -1/2 / long+1/2, gross PnL1/20
per invested bar, entry turnover1, rebalance3/20 and terminal unwind23/20.
Net total without long funding is **3/40=.075**; with per-bar funding1/250 it
is **71/1000=.071**. These are deliberately constructed arithmetic outcomes,
not market returns. Six exact training-identity comparisons pass under the
held-out availability perturbation. Tests also cover inner-survival selection,
future-price perturbations, borrow refusal, delay, exposure limits, delisting,
missing/zero/negative/invalid values, work bounds, immutability, closed schemas,
source closure and proof-required refusal.

Fresh unchanged S07 owner replay passes macro3, carry4, legacy stat-arb4,
convertible4 and fixed-income4 observations. Reversal and pairs exact-archive
replays fail (`changed complete observations`); these are retained failures,
not passes. The legacy stat-arb unit suite has6 passes/1 archive-equality failure
on this runtime before the new module. Its opt-in portable replay also refuses
an observation outside its existing allowed paths. The combined new14 plus
portable3 test invocation therefore has16 passes/1 error. Full before/fresh
outputs and both logs are retained. No tolerance or historic result was changed.

Whole quant discovery actually ran **1410 tests:1405 passed,5 failed**, no
errors/skips. A clean isolated checkout of current mainffc4aedb ran **1400
tests:1395 passed,the same5 failed**. Failures are exact-archive comparisons
for fixed-income, pairs, reversal, fund-PME and legacy stat-arb. Both full logs
and source identities are retained; all10 additional producer methods pass.

Schema tests live in `platform/evaluation/tests` under its existing jsonschema
dependency; producer tests remain stdlib-only under the normal quant collection.
No CI workflow or shared admission contract changes are needed for collection.

## Integration and remaining acceptance

S01 can review the closed model-local declaration and exact import closure for
an explicitly allowlisted execution candidate. It grants no activation, runtime
entitlement, tenant access or dataset rights. S02 can review the versioned
numerical evidence without relabeling it as a registered empirical attempt.
S03 UI must retain `computed_provisional`, `simulated_only`, unavailable crowding,
`experimentStatus:not_run` and proof-required `UNSUPPORTED_CAPABILITY`.

Remaining original #169 criteria include actual cointegration/spread methodology,
permitted point-in-time historical universe including delisted names, registered
time-separated benchmark/cost/robustness protocol, empirically checked false
discoveries and overfitting, calibrated liquidity/partial fills/impact, observed
crowding with permitted sources, durable authorized runs/retained result envelope,
and genuine product availability. No licensed historical dataset, crowding feed,
authorized execution identity or registered final holdout was supplied for these
features. This patch neither executes a final holdout nor claims performance,
complete-workload proof, private computation or live execution.

## S15-T09 borrow/funding reference readback (Refs #169)

`platform/evaluation/GFM57-BORROW-REFERENCE.md` adds an independent readback of
this unchanged producer at its public entry point:

- fill-bar short-borrow refusal of the whole basket;
- no refusal when borrow is unavailable only at the decision bar or on a long name;
- nonzero borrow and funding costs, checked against short and long gross;
- the net identity and the summary totals;
- a short-constrained delisting inside the test window that settles once.

Its cases were frozen before observation. It proves synthetic numerical
conformance only, and the producer bytes are untouched. Financial-tier
registration is handed to S02/S09. The remaining criteria listed above still
belong to their owners.
