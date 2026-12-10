# GF-M07 project execution gate

Refs [#120](https://github.com/GenerativeFinance/gefi/issues/120). The registered declaration identifies
`model-liquidity-stress-engine`, producer `liquidity-stress-1.0.0`, and registry version ID
`liquidity-stress-1_0_0`. The public synthetic `liquidity-2026-12-03` reference pins the producer,
input, and observed-output bytes. Its `leap_ladder` and `adverse` selections close with 10 and 5 USD
minor units of free cash, respectively. Both use scenario ID `s1`; their coefficients differ.
Use the selected input bytes in addition to the scenario ID to identify a future run.

## Authenticated project observations

On disposable PostgreSQL 17.12, the project had current model/run grants and a content-addressed
model revision 1 snapshot containing both synthetic selections. The valuation runtime was
configured with its existing Python producer set. The test first read the current catalogue,
then inserted only the candidate registry identity to reach the dispatch check past the
version lookup. No authorized GF-M07 version or activation was created.

| Request | Observed result |
| --- | --- |
| Project model registry before seeding | `planned`, zero active capabilities, no project version |
| Deterministic capability read for the seeded candidate | `blocked / model_not_implemented`; version detail shows unavailable evidence and no execution offer |
| Submit either retained input with current model revision 1 | HTTP 409 `valuation_version_unsupported` |
| Submit nonexistent model revision 2 | HTTP 409 `valuation_model_revision_changed` |
| Include the separately proposed provider `datasetSnapshotId` selector | HTTP 400 `invalid_valuation_request` |

The endpoint was `POST /v1/projects/:projectId/model-registry/liquidity-stress-1_0_0/runs`.
There were zero new run manifests, attempts, experiment results, or output receipts after these requests.
The model snapshot bytes and digest were unchanged. The common route currently takes a saved model
revision and inline numerical input. A provider dataset snapshot is a separate input and needs a
current rights check and manifest binding. The workspace prototype in [#814](https://github.com/GenerativeFinance/gefi/pull/814)
covers separate valuation models.

## Retained study

The reader from [#771](https://github.com/GenerativeFinance/gefi/pull/771) at
`df7ecf37905816a8ab9f2d44bb5fb03143b234ac` reproduced its compact readback byte-for-byte
(SHA-256 `df43aed3623b303e7c536990cacea7d8f954c8bb8f83f3b4495432782ac32794`).
The development attempt passed with 600 firms and interval [0.015501, 0.091694] for the
balanced-accuracy difference. The final attempt remains inconclusive with 600 firms and
interval [−0.016711, 0.044100]. The final ladder and baseline both used `S4-severe`.
The verification reads the final holdout report without regenerating or scoring the final seed.

Project execution still needs a reviewed liquidity adapter for this exact declaration, project
activation backed by eligible evidence, current rights and provenance for the selected dataset
snapshot, and a manifest/attempt/receipt that binds the scenario input and snapshot. LCR and
NSFR require a separately reviewed jurisdiction-specific rule pack.

## Reproduce the project gate

From `platform/packages/db`, provision an empty PostgreSQL database named
`gefi_liquidity_project_execution_test` on loopback. The suite applies the repository migrations.
Set `TEST_LIQUIDITY_PROJECT_EXECUTION_URL` to that disposable database and
`TEST_LIQUIDITY_PYTHON` to the absolute path of the supported Python executable.

```sh
pnpm exec vitest run tests/liquidity-project-execution.test.ts
```
