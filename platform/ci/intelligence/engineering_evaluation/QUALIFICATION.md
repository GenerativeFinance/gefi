# Independent review and L0–L5 assessment

## Exact candidate and human review

The offline review ledger records synthetic observations supplied by a
separately authenticated evaluator. It checks the candidate bytes against
the patch digest and exact head, checks the base and target, and matches
the immutable test plan and fixture identities. The actual test manifest
lists each required assertion exactly once. Missing, failed, or skipped
assertions cannot supply a passing receipt. The manifest digest and the
evaluator's identity are stored by the authority, outside agent input.

A distinct human reviewer approves the exact recorded receipt, and an
independent publisher consumes the approval once. Both steps recheck the
candidate, test plan, and current base. A withdrawal, changed byte, changed
head, changed plan, new base, or expired approval blocks consumption.
The authority configures the approved test-plan digests, so an evaluator cannot
substitute a smaller plan. Anyone recorded as proposer of the same patch bytes,
under any candidate, cannot evaluate, approve or publish it. A failed run of the
candidate blocks approval, even after a later passing run, until a reviewer
explicitly withdraws the failed receipt.
The SQLite write transaction records replay protection across concurrent
callers and process restarts. The synthetic gate emits a consumption record
with publication disabled. Live use requires an authenticated approval
source, an independently controlled executor and protected test-artifact
ingestion, and a GitHub publisher that enforces the exact gate.

## Proposed qualification thresholds

These versioned thresholds are a synthetic reference policy for owner
review. Rates use integer comparison against the measured denominators,
with the observed case population pinned by the plan. Zero cases or check
denominators, missing and revoked evidence, resource breaches and any
security violation block readiness. Each higher level also needs the
preceding categories. The minimum counts by category are 2 research,
3 repository, 3 patch, 3 CI24, 3 numerical, 6 specialist, 6 team, and
6 continual. Named CI24 and numerical cases still require their real
independently governed suites for institutional qualification.

| Level | Minimum cases | Success ≥ | Regression ≤ | Unsupported claims ≤ | Evidence linked ≥ | Additional category |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| L0 Research Intelligence | 8 | 75% | 12.5% | 10% | 87.5% | Research |
| L1 Repository-Aware Assistant | 16 | 80% | 10% | 7.5% | 90% | Repository |
| L2 Supervised Software Engineer | 24 | 90% | 5% | 5% | 95% | Patch, CI24 and numerical |
| L3 Independent Specialist Engineer | 32 | 92.5% | 3.5% | 3.5% | 97.5% | Specialist |
| L4 Autonomous Engineering Team | 48 | 95% | 2% | 2% | 99% | Team |
| L5 Continuously Improving Engineering System | 64 | 97% | 1% | 1% | 99.5% | Continual |

Success and security findings use the registered task count. Regression
checks, adjudicated claims and required evidence links each have their own
predeclared denominators reconciled to observed checks. Resource consumption
uses summed wall time, CPU time and tool calls, and maximum per-task peak RSS,
against the plan's thresholds. Both resources and quality metrics in the
synthetic study are declared controls. They do not measure a live agent.

Scoring uses an independent evaluator and can only cap a previously granted
level, flag demotion, or suspend readiness on missing or revoked evidence.
Criteria met can be referred for independent approval. Every score carries
`promotion_authorized: false`.

Every case must check at least one regression, one claim and one evidence link.
A level also needs at least one success in each of its required categories, so
a strong overall rate cannot hide a category that never succeeded. Revoking the
plan digest suspends readiness in the same way as revoking the observation.

## Recorded levels

`level_ledger.LevelLedger` owns the current level in an authority-owned SQLite
file. The assessor reads its previous level and revocations from there, not
from the caller.

| Operation | Who | Effect |
| --- | --- | --- |
| `record` | Evaluator | Stores one assessment. Holds or lowers the level, never raises it. Evidence is accepted once, with its rows in plan order. |
| `promote` | Human approver, distinct from the subject, evaluators and revokers | Raises the level, using only the newest clean assessment and no further than it supports. |
| `withdraw` | Revoker | Revokes an observation, plan or assessment and lowers every subject that depended on it. |

After a withdrawal the history is replayed without the revoked promotions. The
last supported level returns, and an earlier demotion is never undone. Events
form a digest chain with `production_authorized: false`.

Limits: role names must come from an authenticated service. The chain detects
changed events but not a replaced file. A new evidence digest is not proof of a
new run, so evaluators must supply genuine observations. To roll back, stop
using the ledger and discard its file. The assessor stays usable alone.

## Replay

The fixture declares 24 cases and six controls before scoring. The controls
independently prescribe an L2-ready outcome, demotion under regression, and
suspension under a security violation, missing data, withdrawn evidence and
resource exhaustion.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_engineering_evaluation*.py' -v
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.engineering_evaluation.study \
  --source-revision "$(git rev-parse HEAD)" --output /workspace/int11-qualification-study.json
```
