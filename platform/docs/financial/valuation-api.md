# Project valuation execution

The canonical API executes the reviewed liquidation, real-options, spin-off, carve-out and lease-versus-buy producers for one project. A project registry activation provides model approval and the execution status also checks the configured engine and declaration.

| Model | Registry version | Configuration declaration |
| --- | --- | --- |
| GF-M19 Liquidation valuation | `liquidation-1_0_0` | `liquidation-1.0.0.json` |
| GF-M20 Real options valuation | `real-options-1_0_0` | `real-options-1.0.0.json` |
| GF-M25 Spin-off | `spin-off-1_0_0` | `spin-off-1.0.0.json` |
| GF-M26 Carve-out | `carve-out-1_0_0` | `carve-out-1.0.0.json` |
| GF-M47 Lease versus buy | `lease-buy-1_0_0` | `lease-buy-1.0.0.json` |

## Operator setup

Start the authenticated PostgreSQL API with an absolute `GEFI_VALUATION_PYTHON` path to a reviewed Python 3.11 or later runtime and the quant-engine source and declaration files from the checkout. The loader verifies the declared module hashes and pins the interpreter identity. The default Node-only image leaves the feature unconfigured. `GEFI_SOURCE_ROOT` enables admission of the verified synthetic financial-tier bundle under the existing evidence-adoption configuration.

For each version, adopt the tier bundle into the project, admit the registry version, and record its deterministic activation. The registry entry uses the bundle's engine and evidence environment and the declaration's exact SHA-256 and byte length. Its configuration ID is `<registry-version>-declaration` and its media type is `application/json`. A run manifest records the newly measured interpreter environment separately from the environment of the accepted financial-tier result.

## Client interface

Read `GET /v1/projects/:projectId/model-registry/:versionId`. For supported versions the `execution` object reports `available` with its activation ID and configuration, or `blocked` with a reason. The optional deterministic capability query returns the same execution status. Only submit when the current version and workspace model are authorized.

Send the tested request body to `POST /v1/projects/:projectId/model-registry/:versionId/runs` with a verified user bearer, `Content-Type: application/json` and a unique `Idempotency-Key`. Use the existing browser-auth transport. The request takes the project-owned workspace `modelId`, its current integer revision `modelVersion`, the producer's declared `input` and explicit `proofRequired`. Inputs are supplied directly and this adapter loads no external dataset snapshots.

- GF-M19 [request](examples/valuation-api/GF-M19-request.json) and [tested response](examples/valuation-api/GF-M19-response.json)
- GF-M20 [request](examples/valuation-api/GF-M20-request.json) and [tested response](examples/valuation-api/GF-M20-response.json)
- GF-M25 [request](examples/valuation-api/GF-M25-request.json), [tested response](examples/valuation-api/GF-M25-response.json) and [hand-reconciled output](examples/spin-off-worked-example.json)
- GF-M26 [resolved-diligence request](examples/valuation-api/GF-M26-request.json), [tested response](examples/valuation-api/GF-M26-response.json) and [hand-reconciled unresolved-diligence example](examples/carve-out-worked-example.json)
- GF-M47 [request](examples/valuation-api/GF-M47-request.json), [tested response](examples/valuation-api/GF-M47-response.json) and [economic cost example](examples/lease-buy-worked-example.json)

A new recorded attempt returns 201. An identical authorized idempotent request returns the original records with 200. Changed input under the same key returns 409. Read `result.wire.status` to distinguish a computed result, a producer failure and a blocked attempt. Proof-required attempts return `blocked` and `UNSUPPORTED_CAPABILITY`, with no artifact. An unresolved liquidation priority returns `blocked_unresolved_priorities` and a diagnostic receipt. A spin-off funding deficit returns `blocked_funding` with a diagnostic receipt that preserves the deficit. Missing activation or changed configuration/revision returns 409. An unavailable runtime returns 503.

GF-M26 currency and exponent come from `input.separation`. Preserve its reported history, allocated history and standalone forecast as three views. Unresolved diligence returns `blocked` / `computed_with_diligence_gaps` and a diagnostic with the computed columns and unresolved dependency IDs. Unmapped ledger lines return `blocked` / `blocked_unmapped_ledger` with the offending IDs and null columns. A complete priced transaction or full accrual statement requires additional inputs and evaluation.

GF-M47's successful result records the producer's exact unlevered, pre-tax economic cash comparison. Display each present cost, the dated cash lines, and the exact lower-cost ranking. Accounting remains unavailable, tax is excluded by policy and flexibility is unpriced. A refund above the specified deposit returns `failed` / `LEASE_DEPOSIT_OR_TERMINATION_TERMS` without an artifact.

Fetch `artifact.uri` under current project grants. Verify the bytes against `receipt.artifact.sha256` and `X-Content-SHA256`. Share that receipt URI only through the authenticated API. A revoked activation prevents new execution. Historical output remains available to readers who still hold the current project grants.

## Fixture evidence

The GF-M19 and GF-M20 examples use synthetic cases, a fixture bearer, and PostgreSQL 17.12 against API revision `93865df2dab7449cbb02caa02bafca338c57e48c`. The execution interpreter was CPython 3.11.14. Their two separately verified admission bundles came from a local financial-tier run at `4d1323194543bc6242dc289cf9625fb0d6ef18fa`. The fixture verifies original declaration identity, activation, concurrent idempotency, authorization, proof blocking, producer errors, an unresolved-ranking diagnostic and matching artifact bytes after restore.

The GF-M26 fixture at `29210a35` used PostgreSQL 17.12 and CPython 3.11.14. The resolved case retains 200 reported contribution, 160 allocated contribution and 115 standalone cash in USD minor units. The test also retained both diagnostic paths and restored all eight artifacts from the four-model test population with exact receipt digests.

The GF-M47 fixture at `b51d43d4` used PostgreSQL 17.12 and CPython 3.11.14. It retained lease and buy present costs of 100 and 80 USD minor units respectively and matched the complete worked output. The five-model fixture restored and verified all nine recorded outputs and diagnostics.

To repeat the API test from `platform/`, provision a disposable database and point the fixture at the tier's verified bundle directory.

```bash
TEST_VALUATION_DATABASE_URL=postgres://.../valuation_test \
TEST_VALUATION_PYTHON=/absolute/path/to/python3.11 \
TEST_VALUATION_BUNDLES_DIR=/absolute/path/to/gfm-admissions \
pnpm --filter @gefi/db exec vitest run tests/valuation-runs.test.ts
```

Dump and restore the database into a second disposable database and rerun against that URL with `TEST_VALUATION_RESTORED=1`. Use a writable `TEST_VALUATION_EXAMPLES_DIR` to capture new examples. The passed run status refers to execution and artifact validation. The separate financial-tier experiments carry the numerical conformance evidence.
