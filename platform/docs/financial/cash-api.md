# Exact cash API

The authenticated Node API runs Session03's pinned Python cash producer and
validates the result with Session02's `CashFlowArtifactV1` contract. The original
Session01 adapter is at `d38097c56b7d37085873184c10d950dd56d177f4`. Migration
`0015_durable_cash_runs` follows job state in 0014. It binds the request to the
existing manifest, attempt, registry version, experiment result and optional
output receipt. PostgreSQL stores the exact JSON artifact bytes.

## Browser transport and discovery

Send the canonical user bearer from the authenticated web flow as
`Authorization: Bearer <user-token>`. The configured API tenant comes from
server runtime setup. Membership, the project grant, and data/use rights are
checked during execution and retrieval. The same-origin Next proxy forwards
the bearer, content type, idempotency key and digest headers. It forwards no
browser cookies as API credentials. The private identity verifier is an
operator-side service. Use the same origin with `/api/control` prepended to
the following paths when the web proxy is configured.

1. `GET /v1/financial/cash-projects` returns `{"projectIds":["portfolio"]}`
   for a caller with the illustrated grant.
2. `GET /v1/financial/cash-projects/portfolio/contexts` returns only admitted
   combinations with project, model, scenario, version, currency and minor
   digits. Each entry contains `projectId`, `modelId`, `modelVersion`,
   `scenarioId`, `modelName`, `scenarioName`, `registryVersionId`,
   `currency` and `minorDigits`. Use those identities in creation requests.
3. `GET /v1/financial/cash-runs?projectId=portfolio` returns recent authorized
   runs with their IDs, model/scenario IDs, statuses and evidence IDs.
4. Fetch a run with `GET /v1/financial/cash-runs/:id`. Fetch actual bytes at
   `GET /v1/financial/cash-runs/:id/artifact` using the same bearer. Compare
   the byte count and SHA-256 with the receipt. The API returns
   `X-Content-SHA256`, the matching digest `ETag` and `private, no-store`.
   Keep money, numerators and denominators as strings throughout browser handling.

## Create a run

Both `POST /v1/financial/cash-runs` and `POST /v1/ai/tools/project_cash` accept
the same body and require `Content-Type: application/json` and an
`Idempotency-Key`. Keys have 1–128 letters, digits, underscores, hyphens or
colons. The same authenticated actor can retry the same key and input across
both routes. The commit is atomic. A changed request under the same key returns
`409 idempotency_conflict`. After a proxy timeout, retry with the original key.

```json
{
  "projectId": "portfolio",
  "modelId": "33333333-3333-4333-8333-333333333333",
  "modelVersion": 1,
  "scenarioId": "44444444-4444-4444-8444-444444444444",
  "proofRequired": false,
  "input": {
    "currency": "USD",
    "minorDigits": 2,
    "startDate": "2026-01-01",
    "horizonMonths": 2,
    "openingCashMinor": "9007199254740993",
    "thresholdMinor": "0",
    "monthlyReceiptsMinor": "100",
    "monthlyPaymentsMinor": "103",
    "growthPpm": 0,
    "collectionDelayDays": 0,
    "events": []
  }
}
```

A successful POST returns 200 and the same envelope as the authorized GET.
The [complete response example](cash-run-response.example.json) and
[exact artifact bytes](cash-run-artifact.example.json) come from the live
PostgreSQL fixture. Its fields are `runId`, `input`, `manifest`, `attempt`, `receipt`,
`evidenceId`, `wire`, `assurance`, `artifact` and `limitations`. The
record binds the server-issued IDs and the current model version. The exact
artifact includes the opening amount `"9007199254740993"`, static runway
`{"status":"finite","numerator":"9007199254740993","denominator":"3","unit":"months"}`
and threshold crossing `{"status":"not_reached","date":null,"pointIndex":null}`.
Net cash generation yields the unbounded runway state with null numerator and
denominator. These amounts and statuses remain in the typed artifact. The
evidence envelope records only the validation measurement and execution state.

With `proofRequired: true`, the same POST responds 503 and persists the manifest,
attempt and an outcome with `wire.status: "blocked"`,
`wire.reason: "UNSUPPORTED_CAPABILITY"`, `assurance.proof: "blocked"` and
`receipt: null`, `artifact: null`. A producer failure returns 422 with the
recorded failure and no output. GET on either existing run returns 200.
Missing output returns `404 {"error":"cash_output_unavailable"}`. Revoked
membership or use returns 403. A request for an unavailable registry version
returns `503 {"error":"cash_registry_version_unavailable"}`. A substituted
stored artifact fails retrieval with `503 {"error":"cash_artifact_integrity_failed"}`.
Authenticated calls to the old prototype cash tools and calculation endpoints
receive `409 {"error":"exact_cash_context_required"}`. Existing historical
prototype results remain readable through their authorized paths.

## Operator composition and verification

Set `GEFI_CASH_PYTHON` to the approved absolute Python executable in the
authenticated Node server. The runtime reads current project permissions,
approved model/scenario policies, authoritative currency and minor digits,
and current durable dataset rights. See [operator provisioning](dataset-rights.md).
Programmatic test hosts can supply `CashRunOptions` as the seventh
`createRuntime` argument. The route returns
`cash_context_adapter_unavailable` without a configured producer. The
registry version `<modelId>-v<modelVersion>` must contain the accepted engine,
environment and current model snapshot identities. Source digests pin the
packaged Python modules at `a687d66323f07ba9e59d6438e4484e125f516ac2` independently
of checkout metadata. No deployed session issuer or live tenant policy was
used by the local fixture.

```sh
pnpm --dir platform --filter @gefi/api exec tsc --noEmit
pnpm --dir platform --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json
TEST_CASH_PYTHON=/absolute/path/to/python3.11 bash platform/scripts/test-cash-runs.sh
```

The live PostgreSQL 17.12 fixture tests concurrency across two real repository
instances, the exact Python subprocess, unauthorized scope/currency requests,
request replay and conflict, revocation, failed/substituted outputs, immutable
bytes and proof blocking. The second phase restores a database dump after
restarting PostgreSQL and tests a fresh API instance.
