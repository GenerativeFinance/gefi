# Research protocols (#1268)

A study registered after this change must state, before its first attempt, everything a reader needs to judge it. CI refuses it otherwise.

- **Schema:** `research-protocol.ts` (zod, used by CI) and `research-protocol.schema.json` (JSON Schema 2020-12, generated from it). Both are closed: an unknown key fails at every level.
- **Template:** `platform/domain/examples/research-protocol.template.v1.json`. It is fictional.
- **Check:** `platform/ci/study-protocol-check.mts`, run by the `study-protocol-check-tests` suite of the financial lane.

## Registering a study

1. Copy the template to `platform/evaluation/protocols/<study>-v1.json` and fill in every field.
2. Commit it before the first attempt. Until an attempt is committed, the protocol may still change.
3. Record `protocolSha256` (the protocol file's SHA-256) in every attempt, in `platform/evaluation/results/<study>/attempt-<N>.json`.
4. To change anything after that, register a new version. Do not edit the old one.

## What fails

| Failure | Meaning |
|---|---|
| `research_protocol_invalid:<file>:<field>` | The field is missing, unknown or invalid |
| `research_protocol_changed_after_attempt:<file>:<commit>` | The protocol differs from its bytes at the first commit that added an attempt, whatever digest the attempt records now |
| `research_protocol_registered_after_attempt:<file>:<commit>` | The first attempt was committed without the protocol |
| `research_protocol_attempt_unbound:<file>:<attempt>` | The attempt records no protocol digest |
| `research_protocol_results_unread:<file>` | Results exist in a layout study discovery does not read |
| `grandfather_entry_added:<file>` | The grandfather list may only shrink |
| `grandfather_entry_stale:<file>` | The listed file is gone, so its entry must go too |
| `grandfather_repair_*:<file>` | The entry is not the #1226 repair it claims to be |
| `study_protocol_history_unavailable` | The checkout is shallow, so the history rules cannot be decided |
| `benchmark_result_missing:<suite>` | A benchmark suite has no result file. Register one with `pnpm evidence:benchmark <suite> --register` |
| `benchmark_result_unbound:<file>` | The result records other suite bytes |
| `benchmark_result_invalid:<file>`, `benchmark_result_without_suite:<file>` | The result is malformed, or its suite is gone |
| `benchmark_suite_changed_after_run:<suite>:<commit>` | The suite changed after the commit that first ran it |

## Protocols registered earlier

`platform/ci/study-protocol-grandfathered.json` lists them by path and SHA-256. They are not rewritten, because retained attempts record their digests. A listed file whose bytes change must validate like a new one.

Entries with `openPr` belong to pull requests that were open when the list was made. They can merge without changing their bytes.

The #1226 repair (adding `experimentId`, or renaming the file) keeps a protocol grandfathered. The pull request making it replaces the entry with:

```json
{ "path": "<new path>", "sha256": "<new digest>", "repair": { "issue": 1226, "from": { "path": "<old path>", "sha256": "<old digest>" } } }
```

## Registering a new GF-M catalogue experiment

The catalogue runner needs fields that this schema does not have, such as the population and its grid. They go in a plan beside the protocol. GF-M36 is the first example.

1. Write the plan, `platform/evaluation/gfm_protocols/plans/GF-Mxx.json`, with the fields of an earlier v1 file.
2. Write the protocol, `platform/evaluation/gfm_protocols/GF-Mxx.json`, in this schema. `cataloguePlan` names the plan's path and SHA-256.
3. Commit both before any measuring code. Then add the measure, the reference plan, the ID in `REGISTERED_EXPERIMENTS` and the expected counts.

The runner and the admission execute the plan, with the registration and the typed randomness of the protocol. They refuse the protocol (`gfm_protocol_revision_<reason>:GF-Mxx:v1`) when:

- the plan has other bytes, or belongs to another experiment (`plan`);
- `data.sources` is not exactly the plan's studies and their digests (`sources`);
- the criteria or metrics differ (`criteria`, `metrics`), or the randomness is not what the population uses (`randomness`).

A plan that no such protocol pins is refused too (`gfm_protocol_unregistered:plans/GF-Mxx.json`). Evidence records the digest of the protocol, which holds the digest of the plan.

GF-M36's plan was committed and run before its protocol was written, so the protocol says `previously_viewed` and `exploratory`.

## Later versions of a GF-M catalogue protocol

`evaluation/gfm_protocols/GF-M88.json` is v1. A later version sits beside it as `v2.GF-M88.json`, and the runner and the admission use the newest one. It is a protocol of this schema with one more block:

- `catalogueRevision.supersedes` names the previous version's path, version and SHA-256. The population, grid, baseline, descriptive metrics, compute bounds and producer are executed from those bytes. The new version cannot restate or change them.
- `criteria` and `metrics` must equal the previous version's, except for a corrected engine (below), or it is refused (`gfm_protocol_revision_criteria`, `gfm_protocol_revision_metrics`).
- `environment.randomness` is what the run manifest records. For a seeded study it names the `generator` and, where that generator has them, its `streams`. Its seeds, generator and streams must be exactly those in the previous version's population and in every input the runner passes to the model, or it is refused.
- `data.priorAccess` is `previously_viewed`, because the previous version has already run.

The first five (GF-M65, GF-M66, GF-M88, GF-M90 and GF-M92, #1835) only type their randomness. GF-M88 has a v3: its v2 named the seeds and generator but not the streams, and is kept as registered. To change a threshold, register a separate study instead.

### A corrected engine

The owner allowed a plan to name a corrected engine on 1 January 2027. The later version then pins a plan of its own, `plans/v2.GF-M44.json`, in `catalogueRevision.plan`. That plan is executed instead of the earlier one. Commit both files before the run.

The plan keeps the earlier version's terms, its resource bounds, and every criterion and metric with its limit. It may add criteria. Only the limit of `reference-check-agreement` changes, because it is the number of hand-derived checks in the study. The plan is refused when:

- it changes the issue, the model, the status rule, the proof status or the resource bounds (`gfm_protocol_revision_plan_terms`);
- it changes or drops a criterion (`plan_criteria`) or a metric (`plan_metrics`);
- it names the same engine and the same study as before (`plan_producer`);
- its bytes are not the pinned ones (`plan`), or the protocol names other studies (`sources`).

The measure is `gfm_measures/v2_gf_m44.py`, or else the earlier version's. The expected counts go under `revisions` in `gfm-expected-inventory.v1.json`. The earlier version stays registered. Add its recorded result to `ci/earlier-experiment-results.json`: the evidence register and the model page show it beside the new one, and a test runs it again. GF-M44 is the first example.

`python evaluation/gfm_protocol_versions.py OUTPUT_DIR GF-M88@v1` runs an earlier version. `gfm_experiments.py` still measures every version and must stay byte-identical, because retained results record its digest, and `pnpm evidence:reproduce` picks the version a bundle records.

## Policy

The owner settled two rules on 23 December 2026 (#1258 rows 1 and 2):

- **Thresholds (row 1).** Each is fixed per protocol, with a rationale. An exact invariant is an `eq` criterion.
- **Retrospective access (row 2).** A study of data its author had already viewed is `exploratory`, never `confirmatory`.

## Limits

- The check proves what was registered and when it was committed. It cannot prove that an author had not seen the data; `priorAccess` is their statement.
- The history rule follows a study's own results folder. Registering the same study again under a new name is not detected.
- A pull request squashed into one commit shows its protocol and first attempt together, so an edit made between them on the branch is not visible afterwards.
- The 47 v1 files of the GF-M catalogue that came before this schema are grandfathered. A new experiment uses `cataloguePlan`, and a later version of any experiment uses `catalogueRevision`.
