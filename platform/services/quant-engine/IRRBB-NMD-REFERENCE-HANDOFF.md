# GF-M82 supplemental NMD stress references — Session 03

Issue: [#194](https://github.com/GenerativeFinance/gefi/issues/194).
Base: `44e1c90a41e55bf68e12483af470c748ded6931d` (current main at claim).
Profile: `irrbb-nmd-stress-2026-12-05`.
Producer: existing `irrbb-1.0.0`, unchanged.

## Scope and evidence boundaries

This adds a distinct, public synthetic numerical study for the NMD component
of the supplied-policy IRRBB model. It preserves `irrbb-2026-12-04`, the older
fixtures, the registered GF-M82 protocol and its already-passed experiment
results. The old six-case study checks the nonparallel shocked curve but does
not assert that case's NMD EVE/NII. This supplement supplies those references.

The 33 cases comprise 21 numerical configurations, 11 rejected configurations
and one blocked complete-workload proof request. No shared schema, admission
bundle, API, catalogue state or UI changes are included. This supplement's own
registered experiment remains `not_run`; the old GF-M82 experiment has already
executed and passed. The generic reference recorder's `experimentStatus` and
limitations refer to this new study only.

## Independent reference construction

`tests/irrbb_nmd_reference.py` uses Python standard-library exact rational
arithmetic and built-in exact half-even rounding. It imports neither the
producer nor its helpers, fixtures or observed answers. Frozen expected values
are generated before producer evaluation. Opening exposure is a closed survival
function; constant-balance NII is `N * annualRate * H / m`, independently of the
producer's replacement-balance loop. Every dated principal/interest payment is
discounted directly. Literal hand-derived anchors and deliberate wrong-answer
tests provide additional checks on the reference harness.

For notional `N`, supplied fractions `q`, maturity `T`, periods/year `m` and NII
horizon `H`:

- Principal before maturity is `N*q[t]`; terminal principal is
  `N*(1-sum(q before T))`. A supplied final fraction below the remainder does
  not leave an unpaid balance. Opening balances are survival-weighted notional.
- Behavioural annual deposit rate is
  `max(0, ratePpm + 100*rawFirstTenorShockBps*beta) / 1_000_000`.
  The raw first tenor governs pass-through even for a nonparallel shock.
- Shocked zero rates are independently floored for named stress scenarios.
  The unshocked base is not floored. Deposit-rate floors and discount-curve
  floors are separate. These are existing model assumptions, not an assertion
  of a required supervisory policy.
- `DF[t]=(1+zeroPpm[t]/(1_000_000*m))**(-t)`;
  EVE is signed discounted runoff principal plus interest. Runoff NII sums
  interest only through `min(T,H)`. Constant-balance NII maintains notional
  through `H`, including horizons beyond original maturity. EVE always runs off.
- Contractual sensitivity repays all notional in period one at the unshocked
  deposit rate. Assets are positive, liabilities negative.
- Exact rationals and posted amounts have zero tolerance. Each delta is rounded
  from the exact difference, independently of rounded levels. Gap profiles in
  this study have integral minor-unit principal to avoid conflating independent
  bucket posting with an aggregate rounding bridge.

The [BCBS April 2016 IRRBB standard](https://www.bis.org/publications/201604-standards-interest-rate-risk-banking-book.pdf)
(introduction, paragraphs 8–11) motivates distinct economic-value and earnings
measures and distinguishes parallel/nonparallel gap risk and behavioural
optionality. It does not prescribe this study's first-tenor beta convention.
No empirical NMD calibration or current jurisdictional rulepack is evaluated.

## Literal anchors (minor currency units)

Annual `N=10000`, `q=[.25,.25,.50]`, deposit rate 1%, beta .5, zero base curve,
three-period runoff:

| Scenario | EVE (exact) | NII (exact) | Posted delta NII |
| --- | --- | --- | --- |
| Base | -10225 | -225 | 0 |
| Long-only `[0,200,400]` bp | `-(2600+2575/1.02^2+5050/1.04^3)` | -225 | 0 |
| Short-only `[200,0,0]` bp | -176750/17 | -450 | -225 |

Constant-balance NII is -300 base/long-only and -600 short-only, with unchanged
EVE. For monthly runoff with a two-period horizon and `[100,0,-100]` bp, NII is
-175/12 base and -175/8 shocked, giving posted delta -7. The 100-minor-unit
half-even case has posted NII levels 0 and -2, but posted exact delta -1.

## Coverage and reproduction

Cases cover nonparallel shocks; beta 0/1; raw shock versus curve floor; deposit
zero floor; named zero shocks; runoff residual/bullet/immediate schedules;
horizons beyond maturity; semiannual, quarterly and monthly annual-rate units;
offsetting assets/liabilities; half-even posting; zero/negative notional;
negative/excess beta and runoff; missing terms; negative rates; invalid shock
units; unspecified replacement policy; input immutability; unavailable proof.
No calendar/date input exists in this periodic-grid contract.

From the repository root, with Python 3.12 and
`PYTHONPATH=platform/services/quant-engine` (required so the generic recorder's
repository-relative `git ls-tree` path binds the actual quant-engine tree):

```sh
# Generation and recording are one-shot and refuse to overwrite frozen files.
python platform/services/quant-engine/tests/irrbb_nmd_reference.py
python platform/services/quant-engine/tests/record_reference_study.py irrbb-nmd-stress-2026-12-05 --pattern test_irrbb_nmd_stress.py
python platform/services/quant-engine/tests/record_irrbb_nmd_differences.py
# Subsequent verification uses the committed inputs and complete observations.
python -m unittest discover -s platform/services/quant-engine/tests -p 'test_irrbb*.py' -v
python -m unittest discover -s platform/services/quant-engine/tests -v
```

The observed receipt records actual Python/OS, source revision, source-tree,
input, producer and log digests, full inputs/expected/observed outputs and the
executed test command. The differences receipt adds independent formula/oracle,
harness and test digests and every numeric/structural comparison. No Excel,
LibreOffice or other spreadsheet engine executes in this study.

The differences recorder additionally rejects empty or incorrect source-tree
bindings and verifies oracle, input, harness and producer bytes against the
declared source commit. The receipt commit is separate from that source commit.

## Actual local results

Python 3.12.16, macOS, `/private/tmp/s03-311-python/bin/python`, source
`d86e4ea9fca4b8acaf47c7d076b3de86a28b2f8e`:

| Command/check | Observed result |
| --- | --- |
| New-study recorder, pattern `test_irrbb_nmd_stress.py` | 8 methods passed, 33 cases |
| Exact differences recorder | 1164 numeric and 315 structural comparisons; all exact; max difference 0 |
| `unittest discover -s platform/services/quant-engine/tests -p 'test_irrbb*.py' -v` | 14 methods passed, including old six-case complete replay |
| Full quant-engine discovery | 1322 methods, 1320 passed, 2 failed |
| Untouched main archive, `unittest test_session04_followup_receipts test_stat_arb -v` | 8 methods, same 2 failed |

The two full-suite failures are strict complete-output replay differences in
`fund-pme-2026-12-04` (continuous direct alpha differs by about 1e-17) and
`stat-arb-deterministic-2026-12-04` (two p-values differ by about 6e-17 and 1e-16).
They reproduce on an untouched archive of base main on the same runtime. The
full suite is not reported as passing. Preserve the archived evidence and its
existing zero-tolerance replay contract; any portable floating-point replay
policy belongs with Session02. Complete logs, exact differing paths/values,
commands, source identities and log digests are in the `-regression.json`,
`-full-suite-tests.txt` and `-base-replay-tests.txt` artifacts for this profile.
Hosted Linux CI is a separate execution.

## Owner handoff and remaining acceptance gates

Session02 owns any shared profile registration, study dependencies, admission
contract or separately preregistered experiment for this supplemental population.
Do not replace the earlier six-case GF-M82 evidence or expand its population
retroactively. Session01 owns catalogue/API activation; Session05 owns UI.
Complete-workload proof remains unsupported. Behavioural assumptions remain
supplied, not estimated. No regulatory, empirical-calibration or production
availability acceptance is implied by exact synthetic numerical agreement.

The next ready numerical candidate is a separately scoped review of fractional
minor-unit gap-bucket posting and its explicit aggregate rounding bridge, once
the required posting contract is agreed with Session02. Preserve unavailable
states for unspecified policy rather than adding a balancing plug.
