# GF-M52 exact exposure and consumer check

Refs #164. This model-specific numerical/output slice leaves the rank and return
study in open #897 untouched at `5c33f55710a25234e9fbb78598ea77ec6b963fd7`.
Its protocol, snapshots, attempts and walk-forward runner are not executed or
changed here. #409's accepted `cross-sectional-reversion-1.0.0` and sensitivity
kernel, fixtures and historical evidence are unchanged.

Base main: `b84b2e68be1fce460d8871a0e86988315b632834`. Exact synthetic inputs,
weights, factor references, cap/exclusion order and concentration expectations
were committed before execution at `5d9dd8d3`. This is not a fitted model,
held-out rank/return evaluation, source qualification or execution service.

## Exact reference and constraint semantics

One authored formation on 6 April 2027, trade date 7 April, with four names in
one group. Native lookback 1, holding 1, lag 1; future returns are zero, and
cost/borrow fees zero. This isolates the output boundary rather than measuring
returns or IC. Supplied market loadings are all 1; style loadings A=1, B=−1,
C=1, D=0. Six native configurations generate ten diagnostic stages.

Native reference weights are A=3/8, B=1/8, C=−1/4, D=−1/4. They are exactly
representable by the producer's twelve-place strings. Their group/dollar and
both supplied factor exposures are zero. Name concentration is computed on
**remaining gross**, without filling a removed risk budget:

- `gross = sum(abs(w))`, `net = sum(w)`.
- Factor contribution is `w_i * loading_i`; full factor exposure is unavailable
  if any held name lacks that declared loading. Known partial is separate.
- `maxAbsWeight = max(abs(w))` relative to initial capital.
- `maxGrossShare = max(abs(w))/gross`.
- `HHI = sum(w_i²)/gross²`. Share and HHI are null for zero gross.

The hypothetical constraint policy first clips absolute weights to 1/4, then
removes specified shorts. It does **not** redistribute or optimize surviving
weights and does not rerun returns. The accepted producer has no cap contract;
these stages are diagnostic proposed positions, not a new production allocator.
Formation-time borrow exclusion is separately run through the unchanged native
kernel, which rebalances group sides. Later hypothetical exclusions do not feed
future borrow information back into formation weights.

| Stage | Gross | Net / market residual | Style residual | Max absolute name | Max gross share | Gross HHI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Native balanced | 1 | 0 | 0 | 3/8 | 3/8 | 9/32 |
| Clip only | 7/8 | −1/8 | −1/8 | 1/4 | 2/7 | 13/49 |
| Clip, then exclude C | 5/8 | 1/8 | 1/8 | 1/4 | 2/5 | 9/25 |
| Clip, exclude C and D | 3/8 | 3/8 | 1/8 | 1/4 | 2/3 | 5/9 |
| Native formation borrow exclusion C | 1 | 0 | 1/4 | 1/2 | 1/2 | 13/32 |
| Same native result, clipped | 5/8 | 1/8 | 1/8 | 1/4 | 2/5 | 9/25 |

All exact expected/observed references match. Removing both remaining shorts
leaves only positive weights. Positive-gross dollar neutrality is impossible
with that retained side and no allowed reallocation. This is a side constraint
argument, **not** a general optimization infeasibility certificate. For other
residual cases, only failure of the declared frozen weights is asserted; a
different reviewed allocation is not ruled out.

When both shorts are unavailable at formation, the native kernel drops the
group and flags `no_neutral_pair`. The consumer reports **blocked / no active
portfolio**, not an active neutral strategy. Undefined concentration stays null.

## Missing and rounded exposures

If C's style loading is missing, known partial style contribution is +1/4 but
full style exposure is **unavailable**. If style is omitted for every name, the
native reported factor map contains no style entry and its missing flag list is
empty under the legacy supplied-only convention. The check's explicitly declared
factor set still makes full style exposure unavailable, with all four names
listed as missing. An absent loading is never a measured zero.

The final fixture supplies D style=0.000000000001. Its exact residual is
**−1/4,000,000,000,000 = −2.5e−13**. The native twelve-place factor display rounds
to zero; the independent projection from the exact fixture weights and supplied
loadings retains the residual. The consumer sees its nonzero metric, exact
fraction in the reason, and a failed neutrality diagnostic. It cannot become a
neutral pass merely because a displayed producer number rounded to zero.

`check_native` requires the exact model/version, configuration digest, formation
and trade identity, native weight population and rounded gross/group/factor
outputs to reconcile with the independent references. Reported factor values
allow only the declared half-unit twelve-place rounding tolerance. Exact
constraint classification uses Fraction arithmetic **before** projecting numbers
to the shared Metric type. Concentration float metrics are diagnostic projections;
exact ratios remain inspectable. These frozen dyadic weights avoid reconstructing
unknown exact production weights from rounded output.

## Existing reader and actual presentation

`platform/apps/api/src/model-results/reversion-exposure-reader.test.mjs` uses the
normal API Vitest entry point. It calls the Python checker, builds synthetic
in-memory shared manifests/attempts/byte-verified output receipts, serializes
through the unchanged `checkExperimentReceipt`, and renders the actual existing
`ReceiptSummary` with React DOM server rendering. No presentation function is
mocked. The only production web changes export that existing summary and use
an equivalent relative import; its rendering behavior is unchanged.

The diagnostic is named **GF-M52-EXPOSURE-CHECK**, separately from GF-M52's
rank/return experiment. `failed` means requested neutrality is unmet, not that
the accepted producer's group-balancing arithmetic failed. Missing full factor
evidence is inconclusive. Empty positions are blocked, and an explicit positive
gross criterion prevents promoting them to an active neutral pass. The rendered
heading, reason, metrics, null states and exact limitations remain truthful.

Ten reusable local-file bundles are retained under `results/gfm52-exposure-check/readbacks/`.
They can be inspected with the existing `/evidence/experiment` upload. Their
transport model ID, organization/project, attempt IDs, times and receipts are
explicit synthetic fixtures, **not** durable admission or original study history.
The generic reader verifies metadata bindings and criterion status; it does not
independently recalculate model semantics or fetch/verify artifact bytes. The
model-specific check must precede real shared admission with authorized source
context. No browser interaction, layout acceptance or authorized service run is
claimed by the server-rendered tests.

## Actual checks and reproduction

- Eight new Python output/constraint methods; seven unchanged native core and
  eight shared directional-sensitivity methods: all pass, zero skips through
  `platform/ci/run.py:run_python_suite`. The shared eight include two reversion,
  three trend and three breakout methods, not eight new GF-M52 tests.
- Eight API/Vitest readback and actual rendered-summary methods pass, zero skips.
- Web normal unit script: 330 passed, zero failures/skips. Web/API typecheck,
  targeted web lint and normal production Next build passed.
- Local Python 3.12.16, Node v26.8.1. Exact outputs, native responses, all
  per-name contributions and provenance are retained in `output.json`.

```sh
# Repository root
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover -s platform/evaluation/tests -p 'test_gfm52_exposure_check.py'
PYTHONPATH=platform/services/quant-engine python platform/evaluation/gfm52_exposure_check.py --verify platform/evaluation/results/gfm52-exposure-check/output.json
# platform/apps/api
TEST_EXPOSURE_PYTHON=/path/to/locked/python npm test -- src/model-results/reversion-exposure-reader.test.mjs
```

For fresh transport bundles, set `GEFI_EXPOSURE_EVIDENCE_DIR` to a new local
directory for that Vitest invocation. Without it, tests write no repository
files. The initial fixture transport used the shared sample's 1 KiB artifact
ceiling and correctly refused the larger report; the bounded fixture ceiling
is now explicitly 1 MiB, matching the reader's file limit. The initial failure
log is retained. `output-initial.json` preserves the first projection before
the explicit positive-gross promotion guard; no weights or financial reference
changed. The final output's checker digest and source/dirty-state fields record
its actual computation. Verification excludes only execution metadata.

## Remaining model gates

#897's rank/return study, original #409 cost/borrow sensitivity, original inputs
and archived outcomes remain byte-identical and unexecuted by this patch.
#164 stays open for reviewed factor/risk/cap/borrow-recall and execution policy,
permitted dated universe/loadings/borrow data and empirical validation, versioned
contracts, authorized exact-weight/input provenance, durable snapshots/runs/
artifacts and shared admission, and actual product activation/readback.
S01/S02 must bind current permissions, selected run/attempt, exact weights and
loading snapshots to the output before production adoption; result-only rounded
weights or a factor map cannot establish full exact factor neutrality. These
checks do not qualify a source, optimize a book or measure investment utility.
