# GF-M15 reviewer trace and retained-study readback

Refs #128. The independent synthetic input/expectation matrix and criteria were
committed at `8e47ac82` before execution. This is a fixed 13-case conformance
exercise, not a new holdout, calibration or entity-matching performance study.
The new `gefi_quant.kyb_review_trace.build_kyb_review_trace` projection
(`kyb-review-trace-1.0.0`) reuses the unchanged accepted graph and freshness
producers. It is a Python research result for shared-workspace adoption, not a
new product screen, authorized runtime or separate business ledger.

## What the reviewer receives

- Exact selected configuration, cutoff, as-of date, subject, declared policy and
  producer versions, with source-input digests supplied by existing metadata.
- Declared direct shares separate from indirect economic-interest path products.
  Each hop carries the original edge id, declared share, source id, observed
  date and record endpoints; every path identifies the resolved entity members.
- Conflicting ownership reports retain all declared shares and both source
  assertions. Undefined cyclic/conflicted interests remain null, never zero.
- Competing matches and name-only merge evidence remain visible. Declared match
  scores are token rules, not calibrated identity probabilities.
- Record ages, source identifiers, max-age policy, stale/excluded and withheld
  states. Ownership evidence is explicitly marked included/excluded/withheld;
  it is never silently rewritten into observed absence.
- Unresolved nodes, cycle witnesses, beneficial-owner flags and reasons requiring
  review. A corporate intermediate is not labeled as a resolved natural person.
- Numeric coverage kept separate from reviewer coverage. Unresolved matches,
  name-only merges in the subject chain, stale exclusions and incomplete graph
  evidence prevent complete reviewer coverage. Zero arithmetic exposure does
  not erase unknown identity or excluded conflicting evidence.

`complete` reviewer coverage means the **supplied enumerated paths** meet this
local review policy. It never establishes identity authenticity, legal
ownership/control, completed review, sanctions/PEP clearance or approved KYB.
`overallKYBAssessment` and screening/control assessment remain `not_assessed`;
`reviewStatus` remains `unreviewed`. Unresolved identity exposure is unavailable
(null), not a fabricated percentage. Control indicators do not enter ownership.

## Important contract gaps

The accepted record schema has **no registry operating-state field**. The frozen
`unsupported-legal-registry-status` example adds `registryStatus: active` and is
rejected with `INPUT_FIELDS` at `records`. Consequently, conflicting
active/dissolved assertions cannot currently be represented or adjudicated.
The review projection says `not_available_in_record_schema`; it does not derive
legal state from names, identifiers or ownership shares. Conflicting ownership
claims from registry-A and registry-B are separately exercised and inspectable.

Smallest proposed owner change: a versioned optional collection of sourced
registry-status assertions with record/registry identity, asserted state,
effective date/interval, observation/availability time and source-document id.
Keep assertions from different sources, expose contradiction/unresolved states,
and define conflict/effective-date policy before changing the accepted schema.
S01/S02 own shared contract/runtime adoption; this PR makes no shared API change.

Freshness policy is **per record**. A declared old ownership edge whose endpoints
are fresh is checked against the information cutoff but has no separate maximum
age policy. An explicit test preserves its old source date and reports
`edgeFreshnessPolicy: not_defined_cutoff_only`. Actual registry update/retraction
history and an approved edge-age policy remain required for stronger freshness
claims. No approved registry/jurisdiction policy is invented.

## Existing evidence contract and #640

The study emits the existing #73 `criteria`, `metrics`, `criterionOutcomes` and
`states` shape, using the same criterion/status functions as #640. It does not
create a competing shared envelope. Six preregistered zero-error criteria cover
exact readback, false-complete coverage, citations, input refusals, corrupted
results and changes to retained evidence. Each denominator identifies cases,
computed results, rejected inputs, mutations or retained reports as appropriate.

The original development and final report bytes are pinned and checked against
#640's own contract translation, without calling its generator, training,
selection or final scoring. Both original outcomes remain `passed` on their
**declared synthetic population only**. Final retained precision/recall/F1 are
0.6631/0.8438/0.7426 versus exact-name baseline F1 0.5111. This PR does not claim
fresh empirical matching quality, human reviewer disagreement or calibration.
The original same-name-person weakness and selected grid-edge caveat remain.

## Replay and focused checks

Use supported Python 3.12.14 with `platform/ci/requirements.lock`. From platform/:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m kyb_review_trace_study --out /tmp/kyb-review-new.json
PYTHONPATH=services/quant-engine python -m unittest discover -s services/quant-engine/tests -p 'test_kyb*.py' -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_kyb_review_trace_study.py -v
PYTHONPATH=evaluation:services/quant-engine python -m unittest discover -s evaluation/tests -p test_gfm15_kyb_experiment.py -v
PYTHONPATH=evaluation:services/quant-engine python -m record_kyb_review_trace --out /tmp/kyb-review-record-new
```

The recorder requires clean committed source after preregistration and a fresh
output directory. It appends full results, contract, exact source/file hashes,
runtime and canonical counted-runner commands/output. Empty/skipped/failing
collection cannot qualify. Existing canonical `test_*.py` selection collects the
new tests without shared CI edits. Host wall time is observational; RSS, costs
and enforcement are unmeasured.

## Original issue acceptance and remaining owners

| Criterion | This slice | Remaining gate |
|---|---|---|
| Versioned schemas/units/missing policy | Versioned local projection, exact ratios/dates, explicit null/unavailable meaning | Approved declaration and versioned registry-state contract/policies |
| Authorized config/snapshot/provenance/artifacts | Synthetic fixture, source/config pins and replay artifacts | Authorized source rights, model/run/snapshot and shared artifact admission |
| GF-M15 validation | Independent nested/cycle/name/conflict/unknown/freshness fixtures; original study preserved | Permitted real registry/UBO ground truth, reviewer study and population-appropriate calibration |
| Shared result/attempt evidence | Existing criterion/metric/state contract reused; append-only research attempts | Durable shared attempt/retry/admission integration |
| Counted CI and broader tier | Canonical focused collector, no CI weakening | Hosted PR checks and applicable approved-data evaluation tier |
| Shared UI | Model-local reviewer packet and inspectable source examples | S03 rendering, actual authorized run/readback, permission/failure/recovery acceptance |

Keep #128 open. Synthetic source assertions are not verified registry facts.
There is no FZKML or live execution work in this patch.

## Executed evidence

Qualifying source `17fff7b1413383a2923e183c3a859fa0ec4784bb`, protocol/input
commit `8e47ac82c564b00d842d7b00f229f4b03ca4c881`. Local Python **3.12.14**,
macOS (exact platform/runtime/commands in the receipt). The canonical counted
worker collected and passed **68 tests**, zero failures/skips: 14 new producer
checks + 8 new evaluation checks + original 13 graph/11 control-review/11
freshness/11 registered-study checks. Counts are distinct tests, not totals
across repeated runs.

All **13/13** expected readbacks matched: **11** computed packets and **2** typed
input refusals. All six declared zero-error criteria passed. All **15** mutated
source/configuration/coverage/approval readbacks were rejected. On the two
explicit identity-ambiguity cases, numeric coverage alone was complete while
reviewer coverage remained incomplete. No unresolved case was displayed with
complete reviewer coverage. This is a conformance diagnostic, not an accuracy
estimate or human review result.

The record-age 30-day boundary was fresh; 31-day evidence was excluded. Cycle
interests remained null, missing beneficial owners retained 100% arithmetic
unattributed exposure, and stale conflicting evidence retained incomplete
coverage even where fresh-only arithmetic exposure was zero. A two-hop nested
path preserved 60% indirect P and 40% direct Q with exact hop citations.

Qualifying files under `results/gfm15-review-trace/attempt-1/` (SHA-256 of bytes):

| File | Digest |
|---|---|
| `result.json` | `becd5396a20f4e3c168f7fde61b1f61fc37fec2b3053c5dd0272a13206653a14` |
| `receipt.json` | `141b028b4beeb24e29b272c6a524ab0a34522763114d17375c9646e9811494ae` |

The receipt also supplies a canonical compact-JSON digest for its result;
that hash is intentionally distinct from pretty-printed file-byte hashes.
Twenty-one committed source/input/test/collector/dependency-lock files were
checked both against their file digests and exact recorded Git source. The
full deterministic report was replayed and matched the archived result.

The first uncommitted development output remains under `development-attempt-1/`
as nonqualifying provenance; its earlier packet lacked the later explicit
ownership-evidence availability table. It is not attributed to the committed
source or silently replaced. Original #640 development and final report hashes
remain `cc71d05411f6e0f54033e531d6eee2949d77d81dba2bfb3145d7875a8aa0b517`
and `1ee8f946becbb78a6a10ca4f84f35a1888426fcd731cad77a8b4d66d09387a82`.
No existing attempt, holdout, threshold or accepted result was rewritten.
