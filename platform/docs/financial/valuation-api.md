# Project valuation execution

The canonical API executes the reviewed liquidation, real-options, and VC method valuation producers for one project. A project registry activation provides model approval and the execution status also checks the configured engine and declaration.

| Model | Registry version | Configuration declaration |
| --- | --- | --- |
| GF-M19 Liquidation valuation | `liquidation-1_0_0` | `liquidation-1.0.0.json` |
| GF-M20 Real options valuation | `real-options-1_0_0` | `real-options-1.0.0.json` |
| GF-M32 VC method valuation | `vc-valuation-1_0_0` | `vc-valuation-1.0.0.json` |

## Operator setup

Start the authenticated PostgreSQL API with an absolute `GEFI_VALUATION_PYTHON` path to a reviewed Python 3.11 or later runtime and the quant-engine source and declaration files from the checkout. The loader verifies the declared module hashes and pins the interpreter identity. The default Node-only image leaves the feature unconfigured. `GEFI_SOURCE_ROOT` enables admission of the verified synthetic financial-tier bundle under the existing evidence-adoption configuration.

For each version, adopt the tier bundle into the project, admit the registry version, and record its deterministic activation. The registry entry uses the bundle's engine and evidence environment and the declaration's exact SHA-256 and byte length. Its configuration ID is `<registry-version>-declaration` and its media type is `application/json`. A run manifest records the newly measured interpreter environment separately from the environment of the accepted financial-tier result.

## Client interface

Read `GET /v1/projects/:projectId/model-registry/:versionId`. For the versions listed above, the `execution` object reports `available` with its activation ID and configuration, or `blocked` with a reason. The optional deterministic capability query returns the same execution status. Only submit when the current version and workspace model are authorized.

Send the tested request body to `POST /v1/projects/:projectId/model-registry/:versionId/runs` with a verified user bearer, `Content-Type: application/json` and a unique `Idempotency-Key`. Use the existing browser-auth transport. The request takes the project-owned workspace `modelId`, its current integer revision `modelVersion`, the producer's declared `input` and explicit `proofRequired`. Inputs are supplied directly and this adapter loads no external dataset snapshots.

- GF-M19 [request](examples/valuation-api/GF-M19-request.json) and [tested response](examples/valuation-api/GF-M19-response.json)
- GF-M20 [request](examples/valuation-api/GF-M20-request.json) and [tested response](examples/valuation-api/GF-M20-response.json)
- GF-M32 worked dilution [request](examples/valuation-api/GF-M32-request.json) and [tested response](examples/valuation-api/GF-M32-response.json)

A new recorded attempt returns 201. An identical authorized idempotent request returns the original records with 200. Changed input under the same key returns 409. Read `result.wire.status` to distinguish a computed result, a producer failure and a blocked attempt. Proof-required attempts return `blocked` and `UNSUPPORTED_CAPABILITY`, with no artifact. An unresolved liquidation priority returns `blocked_unresolved_priorities` and a diagnostic receipt. Missing activation or changed configuration/revision returns 409. An unavailable runtime returns 503.

For GF-M32, `passed` reports a computed result with a feasible required ownership. The `reference-two-round-dilution` case returns pre-money `500`, investment `100`, and post-money `600` in USD minor units. Dilution retention is `3/5`, implied current ownership is `1/6`, and exit ownership is `1/10`.

| GF-M32 situation | Attempt outcome | Retained artifact |
| --- | --- | --- |
| Zero exit equity or full future dilution | `inconclusive` with `no_exit_equity` or `full_future_dilution` | Diagnostic with `computationStatus: undefined` and null valuation and current ownership |
| Required current ownership above 100% | `blocked` with `infeasible_ownership_above_one` | Diagnostic with `computationStatus: computed`, the infeasible tag, and its exact valuation and ownership |
| Input fails the declared shape | `failed` with `valuation_input_invalid` | No receipt |

Reopen a retained run at `GET /v1/projects/:projectId/runs/:runId`. It returns the catalogue version, manifest identity, and attempt identifiers. Each attempt and its output receipt can be read through the scoped `/attempts/:attemptId` and `/receipts/:receiptId` routes. Fetch `artifact.uri` under current project grants. Verify the bytes against `receipt.artifact.sha256` and `X-Content-SHA256`. Share that receipt URI only through the authenticated API. A revoked activation prevents new execution. Historical output remains available to readers who still hold the current project grants.

## Fixture evidence

The original GF-M19 and GF-M20 examples use synthetic cases, a fixture bearer, and PostgreSQL 17.12 against API revision `93865df2dab7449cbb02caa02bafca338c57e48c`. The execution interpreter was CPython 3.11.14. The two separately verified admission bundles came from a local financial-tier run at `4d1323194543bc6242dc289cf9625fb0d6ef18fa`. The fixture verifies original declaration identity, activation, concurrent idempotency, authorization, proof blocking, producer errors, an unresolved-ranking diagnostic and matching artifact bytes after PostgreSQL restart and restore.

The GF-M32 example uses the original synthetic declaration and study from [#697](https://github.com/GenerativeFinance/gefi/pull/697) and [#407](https://github.com/GenerativeFinance/gefi/pull/407). The live fixture used Node 24.22.3, CPython 3.12.14, and PostgreSQL 17.12. It adopted the GF-M32 bundle from the financial-tier run at `4d1323194543bc6242dc289cf9625fb0d6ef18fa` with bundle SHA-256 `ce2ef989abb72df297150055b5f2bf668486a9cafb63219a2a313a452f9ee502`. Its concurrent retry retained one attempt, a denied writer created no attempt, and a fresh API with execution unconfigured reopened the same version, attempt, receipt, and 1,290 artifact bytes after restart and restore. SHA-256 `503c3f2639b763e9e9374bc3b6c8a306b069eaec83aee8f77cd0f8aaba7b825b`. The restore check reads four VC receipts independently: feasible, undefined from full dilution, undefined from zero exit equity, and computed but infeasible. A zero-exit-equity retry returns the original diagnostic attempt and receipt.

To repeat the API test from `platform/`, provision a disposable database and point the fixture at the tier's verified bundle directory containing GF-M19, GF-M20, and GF-M32.

```bash
TEST_VALUATION_DATABASE_URL=postgres://.../valuation_test \
TEST_VALUATION_PYTHON=/absolute/path/to/python3.11 \
TEST_VALUATION_BUNDLES_DIR=/absolute/path/to/gfm-admissions \
pnpm --filter @gefi/db exec vitest run tests/valuation-runs.test.ts
```

Dump and restore the database into a second disposable database and rerun against that URL with `TEST_VALUATION_RESTORED=1`. Use a writable `TEST_VALUATION_EXAMPLES_DIR` to capture new examples. The passed run status refers to execution and artifact validation. The separate financial-tier experiments carry the numerical conformance evidence.
