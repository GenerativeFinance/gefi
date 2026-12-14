# GF-M admission bundles

The financial tier (`ci/financial-conformance.mts`) admits every registered GF-M
catalogue experiment. For each one it writes a self-verifying admission bundle,
`gfm-admissions/<experimentId>.json`. A bundle is an **experiment result in the
financial tier's own scope** (`meaning: registered_catalogue_experiment_result_not_project_authorization`).
It does not make a model available anywhere. A project uses it as follows:

1. An owner or admin adopts it into the project through the API (below).
2. The project admits a registry version bound to it.
3. An owner or admin records an activation ([model capabilities](model-capabilities.md)).

## Contents

| Field | What it is |
|---|---|
| `producer` | Model definition, registry `modelVersionId` (for example `runway-1_0_0`), producer version (`runway-1.0.0`), module, path, entry, and the engine identity (the producer module's bytes). |
| `source`, `environment` | Source revision and source digest of the tier's inputs; environment digest and the measured runtime. |
| `manifest` | `{manifestId, body}` exactly as admitted. `manifestId` is recomputed from the body. |
| `plan`, `criteriaDigest` | The plan frozen from the registered protocol before execution. |
| `attempt`, `receipt`, `result` | Attempt lineage, the output receipt for role `gfm-experiment-report`, and the full `ExperimentResult`. |
| `publication` | The tier's publication of that result (`EvidenceRepository.export`), the same object `summary.json` lists. It must agree with `result`, `plan` and the report digest. |
| `report` | The exact report bytes (`content`) with their sha256 and length, which equal the receipt's artifact. |
| `coverage` | The experiment's row in `experiment-coverage.json`: evidence state and catalogue availability. It is never a project activation. |

## Retrieve and verify

The hosted financial tier runs on every pull request and push to main, and on
manual dispatch (`tier: financial`). Its
`financial-conformance-summary` artifact holds `summary.json` (index
`gfmAdmissions[]` with each bundle's sha256), `experiment-coverage.json`, the
`gfm-experiment-*.json` reports and `gfm-admissions/*.json`. Artifacts are
kept for 7 days.

For an executed example with a run ID, archive checksum, same-run verification
log and the supported adoption endpoint, see the
[6 December 2026 hosted readback](hosted-readback-2026-12-06.md).

Download the artifact (find the run id in the run's URL):

```bash
gh run download <run-id> --repo GenerativeFinance/gefi -n financial-conformance-summary -D financial-summary
```

Verify the bundle (run from `platform/`):

```bash
pnpm --filter @gefi/api exec tsx ../../ci/gfm-admission-bundle.mts ../../financial-summary/gfm-admissions/GF-M38.json
```

The verifier recomputes:

- the manifest id;
- the report digest against the receipt;
- the criteria and configuration digests;
- the attempt, receipt and result lineage;
- the producer, source and environment identities;
- the outcome, by re-evaluating the frozen plan;
- the publication, against the result, plan and report digest.

Each failure throws `gfm_bundle_<reason>`.

To produce the same files locally, run the tier from `platform/` on a clean
checkout. Output goes to `ci-results/financial-conformance/`.

```bash
pnpm --filter @gefi/api exec tsx ../../ci/financial-conformance.mts
```

## Adopt into a project

One exporter and one verifier: the financial tier writes the bundle, and
`verifyAdmissionBundle` checks it. The only path into a project is the
authorized API operation (#425), `POST /v1/projects/{projectId}/model-evidence/admission-bundles`
with the retrieved bytes as the body
([model capabilities](model-capabilities.md#adopting-a-hosted-admission-bundle-into-a-project-81-113-427)).
`adoptAdmissionBundle` (`apps/api/src/admission-bundle-adoption.ts`) calls
`verifyAdmissionBundle`, re-records the verified records in the project's scope,
checks the producer module bytes in the served checkout against the manifest's
engine, and writes through the PostgreSQL repositories under the caller's
project grants.

A project can use the model only after an owner or admin activates a registry
version whose id, tag, engine and environment match the bundle's producer and
environment ([model capabilities](model-capabilities.md)). The bundle alone
grants nothing.

Inspect a bundle without running anything (from `platform/`):

```bash
pnpm --filter @gefi/api exec tsx ../../ci/gfm-admission-bundle.mts "$PWD"/../financial-summary/gfm-admissions/GF-M38.json
```

The command prints the verified identities: experiment, status, registry
version, producer version and engine, source, environment, manifest, attempt,
receipt, result and report digest. Any inconsistency exits non-zero with
`gfm_bundle_<reason>`.

The hosted job runs the same verifier on the files it uploads. It writes
`uploaded-sha256.txt` and `verified-bundles.jsonl` into the artifact, and
GF-M38's line into the job summary, so a download can be compared with the
run that produced it.
