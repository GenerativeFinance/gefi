# GF-M38 authorized execution and receipt readback

The project registry now dispatches `runway-1_0_0` through the existing
manifest, attempt and receipt path. The configured API uses the absolute
`GEFI_VALUATION_PYTHON` interpreter path and the exact declaration, producer
and worker sources reviewed in PR #693. The full input is the worker's declared
object, including nested `cash`, hires, funding and freshness controls.

```text
POST /v1/projects/{projectId}/model-registry/runway-1_0_0/runs
Idempotency-Key: {requestKey}
Content-Type: application/json
{ "modelId": "{projectModelUuid}", "modelVersion": 1, "proofRequired": false, "input": { ... } }
```

Use the complete delayed-collection input from the
[public reference study](../../../../services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json)
(case `collection-delay-15-days`). The project must have the reviewed
`runway-1_0_0` registry version with the pinned declaration configuration
and a current deterministic activation, a current local workspace model
snapshot, and the relevant project grants. A registry record whose immutable
configuration identifies only the older GF-M38 protocol cannot authorize this
worker. It stays blocked by `valuation_version_binding_mismatch`.

The run response links its artifact as
`GET /v1/projects/{projectId}/receipts/{receiptId}/artifact`. The API artifact
is JSON containing run, attempt, manifest and version identity plus the
validated producer output. The artifact bytes include run-specific identity,
so independent new executions can have different receipt digests.

## Observed run and restart

Tested API source `269a23c1d8af7752ca9248b153d181b9deb1cf07` combines main
`96b63e1df53e26a050f95de73aef2bec23ca5eef` and worker
`05364875563f2dff947689bfa979229f56c0136e`. Node 24.22.3, PostgreSQL 17.12
and CPython 3.12.14 ran two distinct authenticated Hono fixture processes.
The fixture uses a local credential verifier and a real PostgreSQL database.

- [Write, manifest, attempt and receipt](write.json). The new POST returned
  201 and the process exited 0. The input included hiring, funding and
  delayed collections. The result retained balances 54000, 46800 and
  −7000 USD minor units, crossing dates and freshness.
- [Exact API artifact](api-artifact.json). The saved receipt binds 2,552 bytes
  and SHA-256 `8a8b16b247ad5406b595490c699d9defc95986482c8e56a3b446d9721fa28c0c`.
- [Fresh-process and database-restart readback](readback.json). Byte equality
  and receipt digest/count passed across both processes. A same-key retry
  returned the original receipt. Wrong-project reads and runs returned 404.
  Revoking the current project grant returned 403 on the receipt route and
  404 on the run route. Denials created no attempts or receipts. Restoring
  the grant restored byte-identical retrieval.
- [Raw worker stdout](worker-stdout.json) is 2,304 bytes with SHA-256
  `7b41a1cb22af577fbbd3e7360482cc12972bffae542840e5738415b6eb85b669`.
  Its JSON equals the API artifact's `output` object. These bytes precede
  the API's receipt envelope and have their own digest.

## Independent reproduction

From `platform/`, provide an empty disposable PostgreSQL database and set
`TEST_RUNWAY_DATABASE_URL` to its local connection string. Set
`TEST_RUNWAY_PYTHON` to the full Python executable path and
`TEST_RUNWAY_EVIDENCE` to a new writable path. This test uses the pinned
public GF-M38 bundle by default. `TEST_GFM38_BUNDLE` can point to a separately
retrieved admission bundle.

```sh
pnpm --filter @gefi/db exec vitest run tests/runway-runs.test.ts
# Stop and restart the disposable PostgreSQL server, keeping the same database and evidence files.
TEST_RUNWAY_PHASE=read pnpm --filter @gefi/db exec vitest run tests/runway-runs.test.ts
```

The write and read commands must start separate processes. The fixture
requires different process IDs and confirms that the receipt's length and
digest match before checking saved-byte equality. Verify the retained files
with `sha256sum -c SHA256SUMS` from this directory.

The worker's alert delivery stays `not_measured`, its ordinary computation
carries `experimentStatus: not_run`, and proof-required requests retain a
blocked attempt with no artifact. A blocked stale input retains
`STALE_INPUT` with no artifact. Production identity provisioning and
project configuration remain deployment concerns.
