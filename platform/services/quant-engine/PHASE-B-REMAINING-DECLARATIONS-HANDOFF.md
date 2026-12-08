# Remaining Phase B producer declarations — partial #171/#172/#173/#177

Base `e91de3cb449865398da1de40402b58c7c2a09e60`.
Branch `codex/s03/phase-b-remaining-declarations`. No production calculation,
shared contract, API/registry grant, UI or CI file changes. All old producer
versions, source bytes and reference outcomes are preserved.

| Issue / model | Exact entry | Producer version | Fresh original owner admission |
|---|---|---|---|
| #171 / GF-M59 | `gefi_quant.convertible_arb.convertible_arb` | `convertible-arb-1.0.0` | 4 cases /7 checks passed |
| #172 / GF-M60 | `gefi_quant.fixed_income_arb.fixed_income_arb` | `fixed-income-arb-1.0.0` | 4 cases /13 checks passed |
| #173 / GF-M61 | `gefi_quant.merger_arbitrage.merger_arbitrage` | `merger-arbitrage-spread-1.0.0` | 12 cases /36 checks passed |
| #177 / GF-M65 | `gefi_quant.market_making.market_making` | `avellaneda-stoikov-replay-1.0.0` | 2 cases /10 checks passed |

Declarations and marked observed integration examples live in `declarations/`
under the exact version above. Model definition IDs match the existing canonical
catalogue. Each declaration pins the producer's complete local import closure
and the original input/observation evidence. The source-written schemas are
closed; they are not inferred from model-produced answers. Runtime cross-field
validation remains mandatory. These files are reviewable adoption inputs, not a
competing shared application schema or automatic result admission.

## Important financial semantics

GF-M59: the TF/CRR odd-even tree separates equity and credit-discounted debt.
`checks.treeDelta` is the actual shares/bond used in scenario hedges. The legacy
field named `hedgeRatioShares` divides that delta by conversionRatio: it is a
normalised diagnostic, **not actual shares/bond**. At ratio2/deep ITM the actual
delta is2 and the normalised field1. Ratio0 returns null for that diagnostic;
null observed market price returns null pricing residual. Straight-bond PV is a
comparator, not an unconditional floor under issuer calls. Gamma finite
difference uses tree delta, not a second difference of price. Scenarios telescope
into time/coupons, equity hedge error, credit and explicit transaction costs;
financing, stock borrow and dynamic rehedging are not modelled. No implied-vol
gap/inversion or rate sensitivity is returned by this version.

GF-M60: exact accrued interest follows the actual `days360` implementation or
ACT/ACT ICMA; the declaration does not silently upgrade February/EOM conventions.
Street prices, DV01, margin, PnL and hedge lots use binary64. Hedge lots are
half-even rounded on the floating hedge-face/lot ratio. Interval financing uses
rates known at the interval start and initial cash principals: long initial dirty
cash times(1-initial long haircut), short initial dirty cash. Updated haircuts
change margin demand, not the financing principal. `marginCall` is demand minus
initial margin, not a cash payment. Initial fixed faces are not rehedged.
Price changes include accrued-interest changes; paid coupons are separate cash.
No repo commitment, capital constraint, refinancing or forced unwind is implied.

GF-M61: mixed/cash/fixed-value collar arithmetic is exact. Simple annualised
spread is a descriptive ACT/365F rate, not a compound strategy return. Inside a
floating-ratio collar the share ratio is nonzero but local consideration price
sensitivity is0. Conditional breakeven may be outside[0,1] and is not a calibrated
completion probability. Unknown sources, stale terms/marks or a resolved deal
suspend the signal with null spread/exposure; future terms/events are excluded.
Later labels are evaluation-only and cannot change the earlier spread. IDs do
not authenticate public filings or prove data-use rights.

GF-M65: AS quoting uses supplied parameters, outward tick rounding and exact
cash/inventory accounting. Simulated partial fills use caller trade quantity;
only cancellation latency is represented. Terminal inventory is marked, not
liquidated. `total=spreadCapture+inventory`; adverse-selection markout cost is a
separate covered diagnostic and must not be subtracted again. Horizon stops new
quotes, not outstanding fills. Legacy signed relative event times and negative
initial cash remain accepted; no physical-clock/solvency assertion is inferred.
There are no exchange fees, funding/borrow, calibrated queues/fills or real orders.
The seq integer range and quote-work complexity need explicit application bounds.

No declaration promises finite numerical accuracy or bounded elapsed time for
every extreme legacy input. Long-dated/extreme-yield tree/bond calculations,
very large derived amounts/lot counts and high live-quote populations still need
versioned numerical/resource hardening before broad API availability. This patch
preserves their accepted domains; it does not certify a production worker SLA.

## Executed commands and independent evidence

CPython3.11.16/macOS, disposable local environment:

```sh
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/build_phase_b_remaining_declarations.py
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests:platform/evaluation:platform/evaluation/tests \
  /private/tmp/s03-phaseb-python/bin/python -m unittest \
  test_phase_b_remaining_declarations -v
/private/tmp/s03-phaseb-python/bin/python \
  platform/services/quant-engine/tests/record_phase_b_remaining_declarations.py
```

11 new consumer/declaration methods passed. These cover all four source/import/
evidence/catalogue identities, closed fields, false/null/missing/zero/negative
inputs, unsupported proof, immutable inputs, conditional hedge units, exact
funding timing, suspension/label recovery, partial fills and long generated IDs.

Four additional independently specified worked cases pass24 checks, with complete
input/formula/expected/observed/output records. Examples: straight-bond coupon PV;
identical par-bond faces produce initial margin300000, first-interval financing
-500 and total-19000/3 after the declared rate change; mixed consideration gives
50, spread2 and conditional breakeven173/198; MM cash101.15/inventory-1 at final
mid100.5 gives total.65=spread1.15+inventory(-.5). Exact comparisons use tolerance0;
binary64 PV/cash references use1e-8. This is numerical research conformance,
not empirical profitability.

`tests/reference_studies/phase-b-declarations-2026-12-07/` retains these results,
all22 original owner-case replay outputs /66 checks, test logs, commands,
engine/environment and source/file hashes. All full experiments remain
`not_run`, even when a numerical owner receipt says `passed`.

The broader candidate run collected47 methods:46 passed and1 failed in
`test_fixed_income_arb.test_independent_versioned_reference_outputs`, the existing
macOS complete-observation archive equality failure. Full output is retained in
`all-focused-suites.log`. The clean-mainb00ce69e baseline collected1404 quant
methods with5 archive-equality failures including this exact case; producer,
fixture and test bytes remain identical through this candidate base. No tolerance,
archive or existing test was changed. Hosted Linux PR CI must be judged separately.

## Adoption and remaining model acceptance

S01: use exact declaration/version identities; bind current project activation,
dataset snapshot and rights, run/configuration/source digests, worker environment,
artifact bytes and read-time tenant authorization. S02: use shared admission and
per-attempt envelopes; retain original outcomes. Existing owner admissions prove
only their declared numerical populations. S03 UI: lead with the actual result,
assumptions and version; preserve suspended/null/unsupported states. There is no
new activated result or authorized request in this candidate.

| Model | Independent next numerical/product work | External criteria still required |
|---|---|---|
| GF-M59 | Versioned actual hedge-share output; rate/credit sensitivities and explicitly specified implied-vol comparison, contractual feature acceptance | Permitted contemporaneous security terms, option/credit/borrow/funding inputs; frozen/preregistered out-of-sample hedge study; durable admission and real UI |
| GF-M60 | Explicit financing renewal/capital policy before changes to debt balances; extreme-domain/resource bounds; broader supported curve/swap families | Permitted point-in-time bonds/repo/liquidity/coupon data; realistic convergence/non-convergence protocol; book leverage controls and authorized product adoption |
| GF-M61 | Source-authentication adapter and a preregisterable calibrated completion baseline; preserve failed-deal and label-cutoff population | Permitted contemporaneous filing/deal snapshots and resolved labels, declared failure values/costs, time-separated holdout and reviewer; durable source-linked results/UI |
| GF-M65 | Separate versioned fees/borrow/funding/cash-solvency and terminal-unwind contracts; bounded simulator workload | Permitted tick/trade/queue data, fitted baseline and frozen replay/measurement protocol, fill uncertainty/throughput evidence, durable research-result/UI availability |

## Linux portability correction

Initial hosted run47875032411 failed the new whole-example GF-M60 float equality
assertion, comparing a macOS observation to Linux libm output. No original
producer, old test, original reference receipt or observed example was changed.
The corrected consumer test validates both schemas, requires exact same-engine
reexecution and every nonfloating identity/rational/discrete field, and checks
**every** GF-M60 floating financial output against an independent60-digit Decimal
oracle derived from inputs. No tolerance is applied to an archived floating
answer. The oracle independently checks165 floating outputs and165 deliberate numeric
mutations. It covers all prices, DV01, hedge units, coupons, interval
funding, margins, cost decomposition, net outcomes and path drawdown. Its source
imports no quant producer. Each checked output also has a+1-unit mutation that
must fail, preventing an unchecked numeric field from hiding behind portability.

Reference bounds are explicit by unit:1e-10 per100-price/DV01,1e-7 currency or
other diagnostic units, and.001 face units for cancellation-sensitive unrounded
hedge sizing. Discrete lots still compare exactly. These are worked-case
numerical bounds, not investment-performance thresholds. Full differences and
60-digit expected values are in `fixed-income-decimal-reference.json`.
The known old macOS archive equality failure remains unchanged and visible.

All four issues remain open. Proof-required returns
`blocked/UNSUPPORTED_CAPABILITY`; ordinary output is
`unsupported_complete_workload` with caller-declared source identity. No
claim of calibrated probabilities, verified sources, investment utility,
regulatory approval or live trading is made. Refs #171, #172, #173, #177, #81.
