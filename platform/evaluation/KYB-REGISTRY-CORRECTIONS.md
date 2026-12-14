# Registry corrections and historical reviewer traces

Refs #128. Additive extension of existing PR #858, exact prior head
`72d3015ebebbf968d8ac8d69df2bae47c863f568`. Original trace producer and archived
#640/#858 observations are unchanged. Main base66257460. Protocol/inputs committed
at `8a3c5530` before execution; tested implementation
`0b925b8b8f8d0e40ddaa275f36d028af2a80f62e`. Evidence follows in docs-only commits.

## Supported temporal behavior

`kyb_registry_correction.py` (`kyb-registry-correction-1.0.0`) creates bounded
research snapshots with the exact supplied source version, original configuration
and unchanged `build_kyb_review_trace` packet. Snapshot and packet fingerprints
reuse the existing model-local `metadata` configuration serializer with an
explicit payload wrapper. They are checksums, not registry signatures or identity
proofs; no new shared wire serializer or application ledger is introduced.

`replay_investigation_reference` replays the exact old source/configuration and
checks the annotation's source-version, snapshot and packet identities. It never
substitutes the newest registry record. `compare_registry_correction` requires the
new snapshot's exact parent, same declared registry document, distinct revision
and later availability, matching correction dates/version, and a real membership
link or split across two stable, previously investigated record anchors.

Entity IDs are not durable identity authorization. In both fixtures, entityId A
survives as the smallest record ID while its membership changes. An old reference
cannot be carried onto the new version merely because that ID still exists.
The old packet stays reproducible; new packet stays unreviewed and requires
independent review. The illustrative annotations say **synthetic fixture,
follow-up needed, not a human review**. No actual review or approval is fabricated.

## Authored fixtures and actual outcomes

Two independent old→new sequences, four snapshots, no train/holdout split or
matching-quality score. All fields are public synthetic registry/onboarding data.

| Sequence | Earlier state | Correction available2026-02-10 | New unresolved result |
|---|---|---|---|
| Link | A and B separate, P owns60% through A, B40% unattributed | Supplied registry IDs link A/B; prior60%/40% source claims now compete for the same link | Conflicting evidence preserved; arithmetic exposure is null, not0; reviewer coverage incomplete |
| Split | A/B same registry identifier, equal60% reports consolidate; P60%, U40% unresolved | Distinct identifiers and corrected30%/30% links split A/B | P30% known; B30% + U40% =70% unattributed; reviewer coverage incomplete |

Old source available2026-01-31; annotation recorded2026-02-01. Corrected source is
available2026-02-10 while asserting effectiveFrom2026-01-01. That earlier effective
date does not make the correction available at the old information cutoff. The
availability gate rejects it before calling the reviewer projection.

The source scope/effective dates are supplied assertions, not validated legal
registry state. Per-record freshness policy365days is declared for these authored
fixtures, avoiding a hidden stale-record confound; the earlier #858 age30/31 tests
and limitations remain. Edge freshness is still cutoff-only. No legal active/
dissolved status, source authentication, screening or control approval is added.

Original source statements remain inside each version-bound snapshot; the new
source cannot overwrite old registry identifiers, original shares, hop citations,
ambiguity or policy context. New incomplete ownership is never converted into a
clean result. Returned readbacks are independent copies; mutating one cannot change
stored input or a later replay. There is no mutable latest-version store here.

## Executed evidence

`results/kyb-registry-corrections-v1/attempt-1/result.json` contains complete old/new
sources/configurations/packets, exact annotation references, original and reopened
readbacks, membership deltas and unresolved evidence. The protocol's five zero
thresholds passed:

- Old replay mismatches0 across2sequences.
- Changed memberships missed0; no new unresolved case displayed complete.
- Old annotation rebound onto new source0 of2attempts (actual refusals retained).
- Future-available correction accepted at old cutoff0 of2attempts (actual refusals
  retained with stage/source_availability_before_trace).

These are mechanical conformance gates, not matching precision/recall, legal findings or measurements of reviewer quality. The link does not
resolve competing ownership claims, and the split does not remove unknown owners.

Normal canonical Python worker execution on Python3.12.14/macOS:

- `services/quant-engine/tests`, `test_kyb*.py`:61collected/passed,0failures/skips.
- `evaluation/tests`, `test_kyb*.py`:10collected/passed,0failures/skips.
- 71distinct methods total:14new (12temporal module +2replay/retention) and57existing
  graph, reviewer-trace, freshness and trace-study methods.
- Existing #640 registered matching-quality study was not rerun; neither generator,
  training/threshold selection nor held-out scoring was invoked by this slice.
  Its archived development/final reports pass exact hash/contract readback.
- Prior #858 attempt1 result/receipt retain exact hashes
  becd5396…53a14 /141b028b…94ae. Its original68-test historical result remains
  attributable to its old tested head, not relabelled as this71-method run.
- No UI/application route changed; browser checks not run. No resource-enforcement,
  CPU/RSS/cost, production authorization, registry access or review study measured.

The clean-source replay command wrote a fresh external directory; result and
receipt were copied here without overwriting old attempts. `validation.json`
pins16source/old-evidence/collector files; the attempt index hashes every retained
file except itself. Raw collected-test logs are preserved.

## Registered protocol identity

The protocol is registered as `protocols/gfm15-kyb-registry-corrections-v1.json`,
so study discovery (`ci/registered-studies.mts`) derives its catalogue experiment
GF-M15 from the file name. It was committed at `8a3c5530` as
`protocols/kyb-registry-corrections-v1.json`; the rename changed no byte (SHA-256
`caf1b7896fa974b6c7a4356490c0b97ed8efe3e33e67e7be43e74d3703888a70`, 1681 bytes).
The retained `receipt.json` and `validation.json` are unchanged and therefore still
name the original path beside that same digest; the internal `id` is unchanged.
Discovery reports this study with no indexed attempt: its evidence stays in the
nested `results/kyb-registry-corrections-v1/attempt-1/` directory, which is
conformance evidence and not a shared admitted experiment result.

## Replay from repository root

```sh
# A fresh directory is required; source must be committed and clean.
PYTHONPATH=platform/services/quant-engine:platform/evaluation \
 python3 -m kyb_registry_corrections --out /tmp/kyb-correction-replay-new
# Ordinary discovery; the required CI worker below counted the same patterns.
PYTHONPATH=platform/services/quant-engine:platform/evaluation \
 python3 -m unittest discover -s platform/services/quant-engine/tests -p 'test_kyb*.py' -v
PYTHONPATH=platform/services/quant-engine:platform/evaluation \
 python3 -m unittest discover -s platform/evaluation/tests -p 'test_kyb*.py' -v
```

Actual canonical worker command, once per folder/pattern, with counts asserted61
or10 respectively (see raw logs for every method):

```python
import sys
sys.path.insert(0, 'platform/ci')
import run
code, counts = run.run_python_suite(
    run.ROOT / 'services/quant-engine/tests', 'test_kyb*.py',
    extra_paths=(run.ROOT / 'services/quant-engine', run.ROOT / 'evaluation'))
assert counts == {'collected':61, 'passed':61, 'failed':0, 'skipped':0}
assert code == 0
```

For the second call use `run.ROOT / 'evaluation/tests'` and counts10. The original
#858 recorder deliberately still reproduces its original protocol/test population;
this extension does not mutate it or append new cases to its frozen attempt.

## Original #128 acceptance / exact remaining owner requirements

| Criterion | Observed scope / outstanding gate |
|---|---|
| Version/schema/units/missingness | Versioned stateless model-local correction shape, exact fractions and calendar effective/availability/cutoff dates. Shared registry declaration and approved legal assertion semantics remain S01/S02. |
| Authorized versions/snapshots/artifacts | Exact synthetic source/config/packet/parent/annotation replay, archived and pinned. No live registry authenticity, current rights, durable accepted artifact or actual reviewed record. S01 owns those controls. |
| Meaningful collected GF-M15 cases | Original #640 and #858 outcomes preserved;14new temporal tests/71focused methods pass. No new matching-quality estimate or final population rerun. Hosted collection remains pending for the updated head. |
| Shared envelope/retained attempts | Earlier #73-shaped #858/#640 outcomes unchanged. Temporal artifact is explicitly conformance evidence, not a fabricated shared admission or completed human review. S01/S02 must bind actual source revisions/reviews and durable attempt ancestry. |
| CI/statistical tiers | Existing normal counted worker used; no shared CI changes. S02 owns required hosted gate collection/promotion; qualified permitted real-registry/UBO and reviewer evidence remain unexecuted. |
| Shared UI/availability/failure | This extends existing Python reviewer trace only; no UI or API enabled. S03 presentation and S01 supported authorized read/execute/history/recovery remain. |

Production owner must store each immutable source/config/packet and review record
under its exact scoped identity, prohibit overwrites/rebinding of earlier review
IDs, resolve the caller's current source permissions and preserve source available
versus effective dates. A checksum alone does not supply these rights or facts.
The stateless helper deliberately cannot enforce global review-ID uniqueness,
retention, source authentication or concurrent durable corrections. It supports
two stable record anchors, not arbitrary multi-registry migration.

The existing active/dissolved assertion-contract gap and edge-age policy gap from
#858 remain unresolved. Matching-quality reruns, production sourcing and human
adjudication are out of scope. #128 stays open. FZKML/live execution excluded.
