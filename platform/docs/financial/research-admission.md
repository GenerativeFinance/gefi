# Research study admission (#87)

`ci/gfm-research-study.mts` admits one registered research experiment through the
shared records. It is the path for studies that fit or select a model on data. The
deterministic GF-M reference-study path (`ci/gfm-experiment-admission.mts`) is
separate and unchanged.

One admission records the following:

- **The population as a versioned snapshot.** The generated rows (JSONL) must
  match the sha256 declared for them. That digest becomes the snapshot's content
  digest, bound together with the schema and the rights policy. The split must
  name the resulting snapshot digest.
- **The split.** It is a partition into train, validation, test, context and
  excluded records. A time holdout or an entity-and-time holdout is checked by
  `ci/gfm-research-admission.mts`.
- **The manifest.** It binds the snapshot, model module and version (the engine
  is the module's bytes), protocol sha256, registration time, baseline, split
  digest, exclusions (count, digest and reasons), and every retained attempt with
  its registered status verbatim (for example `incomplete`).
- **The plan.** It is frozen from the registered criteria. Each retained attempt
  report is a required artifact (`retained-<attemptId>`), next to the final
  `research-report`.
- **One `ExperimentResult`.** It is for the final attempt, and its status is
  re-evaluated from the measured metrics and intervals.

## Rolling origins

Each forecast origin is declared with:

- `stage` (`development` or `final`);
- `originAt`, its own information cutoff;
- the exact `history` record ids it reads;
- its `targets`.

A record can be the target of one origin and history for a later one. Admission
requires all of the following:

- Every history record was available by the origin. `availableAt` carries the
  reporting lag. Its event also precedes the origin.
- Every target falls after its origin.
- Final origins start at or after the holdout cutoff, read only test and context
  records of their own entity, and score only test records.
- Development origins read and score only train and validation records.
- Every test record is scored, and every context record is read and never scored.
- Held-out (test or context) entities contribute nothing to train or validation.

## Outcomes and refusals

A valid study whose criterion fails is admitted as `failed`, and an uncertain one
as `inconclusive`. Invalid or incomplete evidence is refused, and the refusal
names its reason:

| Reason | Cause |
|---|---|
| `research_history_unavailable:<exp>:<origin>:<record>` | History not yet available at the origin, including reporting lag |
| `research_entity_leak:<exp>:<entity>` | A held-out entity contributes to fitting or selection |
| `research_dataset_digest_mismatch` | The rows are not the ones whose digest was declared |
| `research_snapshot_unbound` | The split or manifest names another snapshot or digest |
| `research_rights_blocked:<exp>:<use>` | The current policy does not permit training or evaluation |
| `research_test_reuse_undeclared` | An earlier protocol version scored overlapping final observations |
| `research_metric_missing:<exp>:<metric>` | A criterion's metric is missing or has another unit |
| `research_attempts_invalid` | The final attempt is not among the retained attempts, or its version or status differs |
| `research_outcome_contradiction` | The registered status is not what the criteria give on the metrics |
| `research_target_before_origin`, `research_origin_partition`, `research_test_unscored`, `research_context_unread` | The origins do not respect the split |

`ci/tests/gfm-research-study.test.mts` exercises each case.

## Command

A study is described by a `study.json`. Its file paths are relative to the
`study.json` file. `ci/fixtures/research-rolling/` is a complete synthetic
example with three retained attempts, one `incomplete`. Run from `platform/`
inside the repository: the command records `git rev-parse HEAD` as the source
revision.

First, print the snapshot digest that the split must declare:

```bash
pnpm --filter @gefi/api exec tsx ../../ci/gfm-research-study.mts --snapshot-digest ../../ci/fixtures/research-rolling/study.json
```

Then admit the study:

```bash
pnpm --filter @gefi/api exec tsx ../../ci/gfm-research-study.mts ../../ci/fixtures/research-rolling/study.json
```

The output contains:

- the status, result id and manifest id;
- the registry `modelVersionId`, source revision and digest, and environment digest;
- the population: dataset, provider and rights;
- the snapshot (id, digest, rows sha256 and record count);
- split counts (including origins), split, test-set and origins digests;
- the criteria digest;
- retained attempts with their report digests;
- the baseline, criteria and metrics with intervals;
- `unavailableMetrics` and limitations.

`research-admission.example.json` is this command's actual output for the example study
at the revision it names.

A refusal prints `{"admitted": false, "reason": ...}` and exits with status 1.

An admitted result is an experiment result, not an authorization:
`meaning: registered_research_experiment_result_not_project_authorization`,
`projectAvailability: not_activated`. A project makes a version available only
through its own registry version and activation ([model capabilities](model-capabilities.md)).

## ENG-28 from a snapshot handoff

`ci/gfm-research-handoff.mts` admits a study from a producer's snapshot handoff,
in the `eng28-snapshot-1.0.0` shape from #426. It works as follows:

- It checks the handoff's `split.json` and `units.json` against their pinned
  digests.
- It expands each unit's declared history range into explicit record ids. It
  recomputes the unit's `recordIdsSha256` from the rows and refuses a mismatch
  with `research_handoff_history_mismatch`.
- It adds the unit's opening-cash record. That record is observed and available
  at the origin.
- It reads the protocol and the producer module at the registered commit from git.
- It binds all retained attempts.

Registration and evaluation times come from git commit timestamps, because the
protocol records only a date. The result's limitations say so.

To run it, generate the record file in a checkout of #426, then admit from this
checkout's `platform/`:

```bash
PYTHONPATH=evaluation:services/quant-engine python3 evaluation/eng28_handoff.py
```

```bash
pnpm --filter @gefi/api exec tsx ../../ci/gfm-research-handoff.mts <that checkout>/platform
```

`eng28-research-admission.json` is the actual output for #426 at `e31fd0d`:

- status `passed`; registry version `cashflow-generator-1_3_0`;
- 22,969 records with rows sha256 `0906214c…` (the handoff's pinned value);
- 976 final and 419 development origins, with 101,252 history reads;
- five retained attempts: development 1 `incomplete`, 2 and 3 `failed`, 4 `passed`,
  and final 1 `passed`;
- primary scaled CRPS difference −0.195, interval [−0.220, −0.172].

`ci/tests/gfm-research-handoff.test.mts` runs only when `ENG28_HANDOFF_ROOT`
names that `platform/` directory, because the record file is regenerated and
not committed. The financial tier regenerates it (check
`eng28-handoff-regenerate`) and runs the suite with `ENG28_HANDOFF_ROOT` set,
so the suite runs on every pull request and push to main and cannot pass by skipping. It checks the admission. It also checks that altered evidence is
refused for its own reason:

- a final origin moved before its latest report;
- context history moved into selection;
- substituted rows;
- revoked rights;
- undeclared reuse;
- a missing primary metric.
