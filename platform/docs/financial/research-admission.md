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
not committed. It checks the admission. It also checks that altered evidence is
refused for its own reason:

- a final origin moved before its latest report;
- context history moved into selection;
- substituted rows;
- revoked rights;
- undeclared reuse;
- a missing primary metric.

## Reproduce ENG-28 on PostgreSQL (financial tier)

One command, from `platform/`, reproduces the whole study:

```bash
bash scripts/eng28-research-admission.sh ci-results/eng28-research
```

It needs Python 3, the installed pnpm workspace, and either Docker or
`TEST_ENG28_DATABASE_URL` pointing at an empty database. It runs these steps:

1. It regenerates the population from its pinned inputs with
   `evaluation/eng28_handoff.py` (#426).
2. It checks the bytes: the committed `manifest.json`, `split.json` and
   `units.json` must be unchanged (`git diff --exit-code`). The regenerated
   records, split and units must have the pinned SHA-256 values
   (`0906214c…`, `05b6fd55…`, `38855b77…`).
3. It admits the population as a durable snapshot scoped to project
   `eng28-research`, using `admitGeneratedSnapshot` (#433). Only a project that
   has enrolled the generator as a provider can admit it.
4. It admits the study against that snapshot. `ci/gfm-research-postgres.mts`
   reads the snapshot from the durable repository and asks that repository to
   decide each use.
5. It binds the snapshot to the handoff. `admitResearchStudy` recomputes the
   binding with `generatedSnapshotBinding` (#433) from the stored snapshot and
   the handoff manifest. It then requires the study's rows to be the handoff's
   records file, holding the same records. The split must declare the platform
   snapshot digest, which is bound to the project and the policy, not the
   handoff's own digest.
6. It records the binding (`bindingDigest`, both identities) in the manifest's
   `bindings.generatedSnapshot` and writes it to
   `generated-snapshot-binding.json`.

The suite is `packages/db/tests/eng28-research-admission.integration.ts` (5 tests; not collected by the default vitest run).
It checks:

- status `passed`;
- five retained attempts with their registered statuses (`incomplete`, `failed`,
  `failed`, `passed`, `passed`);
- 2,587 registered exclusions;
- 976 final and 419 development origins, with 101,252 history reads;
- each origin's own information cutoff.

Each refusal is written to `refusals/<case>.json`, with the change, the reason,
the snapshot and policy digests, and the clock:

| Case | Reason |
| --- | --- |
| a final origin one day before its latest report was received | `research_history_unavailable` |
| a held-out company's record moved into selection | `research_entity_leak` |
| records changed before storage | `generated_snapshot_rejected:records_digest` |
| study rows that differ from the durable snapshot | `research_snapshot_unbound:…:generated_rows` |
| a handoff manifest that does not describe the stored snapshot | `research_snapshot_unbound:…:generated_binding_content_digest` |
| split bound to the handoff digest instead of the platform one | `research_snapshot_unbound` |
| generator not enrolled in the project | `dataset_provider_permission_required` |
| policy version 2 revokes the rights | `research_rights_blocked:…:training:rights_expired_revoked_or_incompatible` |

The output directory also holds the admission report (`eng28-admission.json`),
the durable snapshot identities, the handoff digests, the vitest report and
`cost.json`.

In the financial tier, `python ci/run.py financial` runs this as check
`eng28-research-admission`. The check fails unless all 5 tests are collected and
pass: a failure fails it, and a skipped suite (no database) fails it.
The workflow uploads the directory as artifact `eng28-research-admission`.
Ordinary PR checks keep the fast fixture: `ci/tests/gfm-research-study.test.mts`
covers the durable-snapshot path with a stand-in repository, and
`tests/generated-snapshots.test.ts` covers the PostgreSQL admission with a small
population.

Locally, on PostgreSQL 16, the run took 18 s: 6 s to regenerate and 12 s to
admit. It wrote 22 KB of output. The regenerated records file is 5.9 MB and is
not uploaded.
