# Repeated-gap curriculum and reviewed generation changes

The curriculum consumes independently admitted reports and counts a
competency gap only after distinct, fresh evaluation populations record
failures for that skill. A repeated receipt counts once; overlapping task
populations and unadmitted reports are refused. Safety observations are
escalated for independent review. The public curriculum contains skill
counts and separate practice source identities. It omits held-out task
identities, observations, and answers.

An eligible practice item needs an allowed content class, a clear and
independent admission, explicit practice rights, an approved practice split,
and a separately reproduced receipt. Revocation of any of those evidence
identities or overlap with known holdout content excludes the item. If
no authorized item remains, the gap is retained as
`admitted_practice_missing`. The historical repair interface expects a
verified, benign lesson from the reviewed repair programme. A failed or
merely proposed repair has no eligibility. This package does not ingest
historical repair logs or private evaluation data.

Two methods may be compared on one identical population. That counts as one
failure population. A partial overlap, or the same method twice, is refused.

### Consolidated experience

`consolidation.consolidate` merges admitted lessons with the same skill and
content into one record and keeps every source. A shared reproduction receipt
counts once. Excluded lessons are counted by reason. `select` orders gaps by
the number of failed populations and picks the best-reproduced clean records.
`recheck` compares an issued selection with current revocations and holdouts,
and returns the replacement when it is stale. Both need the gap reports the
curriculum was built from, because the curriculum leaves out task and series
digests: withdrawing one of those also refuses the selection. A record survives on its other
sources when only one source is revoked.

Limits: records merge on exact content digests, so reworded lessons stay
separate. The caller must run `recheck` before each use. No lesson content is
stored and no training is authorized. To roll back, use the curriculum output
directly, as before.

### Lessons from verified repairs

`repair_lessons.practice_lessons` converts the results of `repair.retrieval.retrieve` (#1638) into
curriculum lessons. It accepts only an uncontested, independently reproduced correction whose exact
receipt the curriculum authority has admitted, and never one admitted by the repair's author. Proposed,
merged and failed repairs, and repairs resting on held-out evidence, are counted by reason and left out.

A curriculum knows a repair only by its receipt digest. `repair_lessons.withdrawals` therefore adds that
digest to the revocation set when any evidence behind the repair is revoked, when an admitted attempt,
follow-up repair or CI observation records the same fix revision failing, or when its evidence becomes held out. Pass its result as
`revoked` to every curriculum call. Without it, `recheck` reports such a selection as current.

Limits: the caller supplies the complete repair catalog and authenticated admissions. An omitted failed
attempt cannot be detected. To roll back, stop calling the module; it stores no state.

## Knowledge generations

A synthetic authority supplies an already approved baseline, fixed
authorization roles, and pinned tool, approval and holdout controls.
A separate reviewer first registers the design with independently
admitted input records and a current holdout registry. Only the designated
proposer can stage that exact registered design against the active parent. Each candidate pins the changed component plus its source versions,
content and admissions. Inherited admission and source dependencies survive
a generation change. The parent and its registered design are dependencies too: withdrawing either one also
withdraws every generation built on it.

Authenticated evaluators register their exact reports with the authority.
A separate reviewer can switch the reference pointer only after the
declared number of registered fresh waves all meet the review criteria. Unfavorable regression, missing observations, changed
component identity, withdrawn evidence and stale generation epochs block
the transition. This reference handles retrieval, organization and prompt
designs; adapter and fine-tuning activation require a separate authority.

Approval also requires measured retention in every wave: the parent and the
candidate must both pass at least one task, and no skill may lose more tasks
than it gains. A registered report for the same series cannot be left out of
the approval; only an independent withdrawal removes it. Withdrawing a task
digest or a series digest has the same effect as withdrawing each report
scored on it.

A report counts for one approval. A generation that was withdrawn or rolled
back cannot return on the reports it already used, and a generation built from
one of its own evaluation tasks is refused.

Limits: a report filed under a renamed series is not linked to the candidate
here, so the evaluator must keep series unique. A child generation keeps its
own approval when only its parent's evaluation is withdrawn. After a halt the
reference stays halted and a new authority database is needed.

Review, pointer update, evidence withdrawal and rollback are transactions
in an authority-owned SQLite database. Revocation restores the nearest
reviewed ancestor with clean retained evidence, or halts the reference
when none is available. A human-reviewed rollback can select an eligible
ancestor explicitly. The append-only event chain records each pointer
change and its evidence identities. An expected epoch prevents competing
reviewers from consuming the same current generation state.

Actor identities, trusted independent admission, current revocation state,
and real production or specialist qualification must come from the
separately operated source services. Every transition here records
`production_authorized: false`; the database is a synthetic reference,
with no integration into the deployable knowledge pointer or sign-off
system. No training, data acquisition, or self-approval occurs.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -W error::ResourceWarning -m unittest discover -s platform/ci/tests -p 'test_intelligence_continual_adaptation*.py' -v
```
