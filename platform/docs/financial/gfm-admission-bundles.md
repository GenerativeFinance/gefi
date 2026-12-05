# GF-M admission bundles

The financial tier (`ci/financial-conformance.mts`) admits every registered GF-M
catalogue experiment. For each one it writes a self-verifying admission bundle,
`gfm-admissions/<experimentId>.json`. A bundle is an **experiment result in the
financial tier's own scope** (`meaning: registered_catalogue_experiment_result_not_project_authorization`).
It does not make a model available anywhere. A project uses it as follows:

1. Import the bundle into its own scope.
2. Admit a registry version bound to it.
3. An owner or admin records an activation ([model capabilities](model-capabilities.md)).

## Contents

| Field | What it is |
|---|---|
| `producer` | Model definition, registry `modelVersionId` (for example `runway-1_0_0`), producer version (`runway-1.0.0`), module, path, entry, and the engine identity (the producer module's bytes). |
| `source`, `environment` | Source revision and source digest of the tier's inputs; environment digest and the measured runtime. |
| `manifest` | `{manifestId, body}` exactly as admitted. `manifestId` is recomputed from the body. |
| `plan`, `criteriaDigest` | The plan frozen from the registered protocol before execution. |
| `attempt`, `receipt`, `result` | Attempt lineage, the output receipt for role `gfm-experiment-report`, and the full `ExperimentResult`. |
| `report` | The exact report bytes (`content`) with their sha256 and length, which equal the receipt's artifact. |
| `coverage` | The experiment's row in `experiment-coverage.json`: evidence state and catalogue availability. It is never a project activation. |

## Retrieve and verify

The hosted financial tier runs on manual dispatch (`tier: financial`). Its
`financial-conformance-summary` artifact holds `summary.json` (index
`gfmAdmissions[]` with each bundle's sha256), `experiment-coverage.json`, the
`gfm-experiment-*.json` reports and `gfm-admissions/*.json`. Artifacts are
kept for 7 days.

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
- the outcome, by re-evaluating the frozen plan.

Each failure throws `gfm_bundle_<reason>`.

To produce the same files locally, run the tier from `platform/` on a clean
checkout. Output goes to `ci-results/financial-conformance/`.

```bash
pnpm --filter @gefi/api exec tsx ../../ci/financial-conformance.mts
```

## Import into a project

`projectAdmission(bundle, scope)` verifies the bundle and then re-records it
in the project's scope. Only the scope, and therefore the manifest id, changes.
The engine, model version, source, environment, parameters (and so the
configuration digest), criteria, metrics, lineage and report bytes are kept.
Admit the parts in order through the project's repositories:

1. `runs.admit(manifest)`
2. `runs.attempt(attempt)`
3. `runs.recordOutput(receipt)`, with the bundle's report bytes as the permitted artifact
4. `evidence.registerPlan(plan)`
5. `evidence.ingest(result)`

Then append the registry version. Its `id` and `engine` must equal the
bundle's `producer.modelVersionId` and `producer.engine`, and its
`environment.sha256` must equal the environment digest.
`packages/db/tests/gfm-admission-activation.test.ts` is the worked example.
Run it on PostgreSQL with `scripts/test-gfm-activation.sh`. It shows:

- A version that differs from the evidence is refused with
  `model_version_evidence_unavailable`: another id (`runway-1_0_1`), another
  engine digest, or another environment.
- Before activation the capability is `blocked` / `model_not_implemented`, and
  the catalogue stays `planned`.
- Activation is refused with `evidence_not_admitted_with_version` in both
  directions: the GF-M38 result offered for `runway-1_0_1`, and
  `runway-1_0_1`'s evidence offered for `runway-1_0_0`.
- Activating `runway-1_0_0` with the GF-M38 result returns `201`. The record
  carries:
  - the bundle's engine, source and environment;
  - the configuration digest as `inputDigest`;
  - the criteria digest, the report digest and the metrics;
  - `proof: {capability: "unsupported"}`.
- The project then reports `projectAvailability: implemented`. The shared
  catalogue entry and another project are unchanged.
