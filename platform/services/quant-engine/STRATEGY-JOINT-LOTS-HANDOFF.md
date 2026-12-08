# Bounded joint strategy proposals

Refs #187 #81. Version `strategy-joint-lots-1.0.0`, registry ID
`strategy-joint-lots-1_0_0`, definition `model-strategy-construction-engine`,
entry `gefi_quant.strategy_joint_lots.construct_joint_lots`. Capability is
`deterministic`. No legacy constructor, receipt or retained final study changes.

The measured separable-search limitation motivated this separate component.
It does not rerun the final books from #709, claim to repair their results or
turn those observations into a fresh holdout. All examples here are new invented
numerical fixtures; experiment status remains `not_run`. There is no investment
performance, complete-workload proof, privacy execution or real order routing.

## Supported optimization problem

For one to three assets, enumerate each eligible asset's current holding and
every signed whole-lot target satisfying its declared weight bounds and maximum
trade shares. Current odd-lot holdings may be retained; a new target otherwise
must be a lot multiple. Missing/stale/incompatible signals or missing volatility
freeze that asset at its current shares. Frozen positions still consume cash,
exposure and full covariance risk. Zero scores are valid; no eligible signal
returns unavailable instead of an unsolicited liquidation.

Maximize exactly, over this **finite** feasible domain:

`alphaScale * sum(eligible_weight * score) - riskAversion * w'Σw - fee/NAV`.

Σ is a supplied, as-of, complete symmetric PSD annualized covariance. Existing
exact principal-minor validation is reused, including singular PSD matrices.
This is a caller-declared composite penalty, not a calibrated horizon return
or risk forecast. Volatility fields remain the existing eligibility input; Σ
supplies actual portfolio risk. No covariance estimate or uncertainty is invented.

Every candidate must satisfy per-asset bounds/liquidity, gross exposure at most
`min(targetGross,maxGross)`, the inclusive net band, one-way turnover at most
the policy value, and cash after fees at least `minPostCostCashMinor`.
`targetGross` is a hard ceiling in this version, not a full-investment target.
Negative permitted cash is a declared borrowing proposal; financing/margin
approval and financing costs are outside this calculation.

Use the existing tier integral plus **quadratic exponent2 only**. Costs are exact
fractions. Baseline `costModel.proportionalRate` and `impactCoefficient` must both
be zero; that object supplies ADV and never adds another fee. No approximate
sqrt or unsupported optimality certificate for irrational overlapping bounds.
Only the final chosen proposal charges costs. Search and constraints charge zero.

`sum(targetExposureMinor) + postCostCashMinor + fee = NAV` exactly. The objective
subtracts fee/NAV as an assessment of the same fee, not a second cash debit.
Settlement minor-unit rounding, fill simulation, financing and order approval
remain separate. Turnover is `sum(abs(tradeShares)*price)/(2*NAV)`.

Ties choose the lowest turnover and then lexicographically smallest share vector
in sorted asset order. Permuting positions/signals or the keyed covariance order
does not change substantive output. Row rejections count the **first** failed
rule exclusively; they are not marginal attribution to every violated rule.

## Work limits, certificates and failures

Count domains before allocation or cost evaluation. The caller may lower the
joint candidate cap from the fixed maximum20000. An empty dimension immediately
returns finite-domain infeasibility, even if another dimension is huge. An
oversized nonempty domain returns unavailable with no enumeration or charges.
Held/target shares are limited to absolute1e9, trades to2e9 for safe JSON integers.
Large exact domain counts and lot endpoints are integer strings. All ratios
reuse the existing reduced numerator/denominator string encoding.

Computed means the largest exact objective among **all feasible declared grid
points**. Infeasible means that finite domain was exhausted; it says nothing
about a continuous or larger-universe problem. Work/share-profile refusal and
no eligible signal are unavailable, with null targets/objectives and no charge.
Unsupported proof is blocked/`UNSUPPORTED_CAPABILITY`. Invalid covariance,
future evidence, unsupported cost exponent and malformed policy raise explicit
`NumericalError` codes. No partial search is presented as optimal or infeasible.

Candidate count bounds algorithmic enumeration, not OS CPU/RSS enforcement,
whole-request parsing cost or deployment resource conformance. Actual timing
and peak process RSS are observations only. Input shape bounds and semantic
runtime limits are both required; shape validation does not establish rights.

## Independent observations

The new hand example has NAV10000, prices100, weights A/B in[0,.5], gross/net
.6, diagonal covariance.04, alphaScale.1, riskAversion1 and a4% tier cost.
The old separable choice violates the net band. Joint enumeration covers2601
points and chooses A50/B10: exposure6000, fee240, post-cost cash3760,
turnover.3, variance.0104 and objective.0176. Budget residual is exactly0.
Requiring cash3900 makes that declared grid infeasible after fees; this is
retained with no proposal charge, not an apparently successful pre-fee budget.

Thirteen numerical methods include30 new small signed-grid cases checked by an
independent broad integer-grid/Fraction oracle; singular correlated hedges,
odd-lot holds, tied objectives, order invariance, frozen positions and exact
cost/cash/liquidity/turnover are exercised. A full20000-point one-asset case
chooses7500 shares: the independent positive-side derivative is
`.1-.04-2*.04*w=0`, so w=.75, objective.0225, cash220000. Empty/oversized/profile
refusals are checked before the cost helper may execute. Initial two oversized
fixture inputs hit the existing decimal parser limit; their errors are retained
and fixtures corrected without changing the parser or weakening assertions.

Six declaration methods validate fourteen complete worked interfaces, five
runtime refusals, all eight producer/import source files, existing ratio/JSON
semantics, safe-number bounds, null failure states and unsupported proof.
The existing strategy suite adds these thirteen cases to its37 unchanged methods.

From `platform/`, Python3.12 with hash-locked `ci/requirements.lock`:

```sh
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_strategy*.py' -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm75_joint_lot_declaration.py -v
```

Both modules use existing required canonical discovery; core numerical tests
also run with bare stdlib Python. No shared workflow edit, skip or archive rewrite.

Actual local qualification at06c730b1/8d2d520b on macOS arm64/Python3.12.14:
50/50 strategy methods,6/6 declaration methods and4/4 existing shared checker
methods pass. Shared probe verifies10source/evidence references and the complete
eight-file import closure; relation remains `no_registered_experiment`.
Full bare-Python quant discovery: baseline1404, candidate1417, with the SAME two
legacy exact-archive failures (fund-pme and stat-arb); no new failure/import error.
Both full logs remain retained; this is not called a full local suite pass.

The separate maximum-domain numerical observation at8d2d520b executes20000points
in0.463792seconds wall,0.449789user CPU and0.010481system CPU, with93,945,856bytes
peak whole-process RSS. These are observed macOS values, not Linux limits,
incremental per-job memory, an enforced memory/CPU cap or a deployment claim.
Reproduce on a new output path with
`python evaluation/observe_strategy_joint_lots.py /tmp/new-joint-observation.json`.

## Owner handoff and original issue gates

S06 must approve the declaration, source closure, exact entry function and worker
runtime; bind current tenant/project/model/activation and permitted snapshot,
scores/risk/ADV/cost policy identities through the existing attempt/output-receipt
contracts. A caller's model ID, covariance, provenance or verified flag does not
authorize use. The existing currency valuation allowlist is not dispatch for
this entry; its function name differs from the module name. Do not add dynamic
caller-controlled imports, competing authorization, exposure or payment ledgers.

S02 owns shared result admission and release/scheduled experiments. These are
collected mathematical cases; a registered financial comparison needs its own
approved data, population and preregistration before scoring. S03 should expose
the actual finite-domain scope, gross/net/turnover/liquidity/cash slacks,
before/after holdings, the single charge and unavailable/infeasible reasons.
No supported application availability is inferred from declaration conformance.
Authorized execution, admitted shared results and genuine UI remain original
#187 criteria; this partial slice uses `Refs #187` and cannot close the issue.
