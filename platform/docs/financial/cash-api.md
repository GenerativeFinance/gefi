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

## Review and export one exact result

Migration `0018_cash_result_reviews` adds two append-only tables. A review binds one passed cash run to its manifest, attempt, evidence result, receipt and artifact SHA-256. The binding digest is `cash-result-review-binding-v1`. Failed and blocked runs have no output and return `404 {"error":"cash_output_unavailable"}`. Review rows and decisions cannot be updated or deleted. PostgreSQL also rejects a review row whose binding differs from the recorded run, and a decision from anyone not assigned to the review.

A reviewer must hold a current organization membership in a reviewing role, which excludes `support` and `viewer`. They also need a current project grant with `runs:read`, `evidence:read`, `models:read` and `results:review`. The operator provisions `results:review` like the other project permissions. A reviewer cannot be the requester or the user who created the run.

| Method and path | Who | Result |
|---|---|---|
| `POST /v1/financial/cash-runs/:id/reviews` with `Idempotency-Key` | `runs:read`, `evidence:read`, `evidence:write`, `models:read`; role owner, admin, analyst or developer | `201` with the review. The same key and body return the original review. Reusing the key with a different body returns `409 idempotency_conflict`. |
| `GET /v1/financial/cash-runs/:id/reviews` | project read permissions | Each review's ID, binding digest and effective status. |
| `GET /v1/financial/cash-runs/:id/reviews/:reviewId` | project read permissions, including the `reviewer` role | The binding, the full run record (input, manifest, attempt, receipt and evidence), the decisions and the effective status. |
| `POST /v1/financial/cash-runs/:id/reviews/:reviewId/decisions` | assigned, independent reviewer with `results:review` | Records `approve` or `reject` once. Repeating the same decision returns it again. Changing it returns `409 cash_review_decision_recorded`. |
| `GET /v1/financial/cash-runs/:id/reviews/:reviewId/export` | project read permissions | The exact receipt bytes, only while the review is `approved`. Otherwise `403 cash_review_not_approved`. |

Request body: `{"reviewerIds":["<user uuid>"],"reason":"..."}`, with 1–5 distinct reviewers. Decision body: `{"decision":"approve","reason":"..."}`.

The effective status is recomputed on every read:

- `rejected` if any counted decision rejects;
- `approved` if every assigned reviewer has a counted approval;
- `pending` otherwise;
- `stale` if the current run binding no longer matches the recorded digest.

A decision counts only while its reviewer still holds current membership and `results:review`. An expired grant, removed membership or disabled user returns the review to `pending`. A revoked cash policy or dataset right blocks both the review read and the export with `403`, as it blocks the run itself.

The export response carries:

- `X-Content-SHA256` and a matching `ETag`;
- `X-GeFi-Cash-Run`, `X-GeFi-Cash-Review` and `X-GeFi-Review-Binding`;
- `Content-Disposition: attachment`;
- `Cache-Control: private, no-store`.

The bytes are identical to `GET /v1/financial/cash-runs/:id/artifact`. Request, decision and export events go to `audit_events` with subject `cash_run`, so they stay out of the organization-wide `/v1/audit`. An approval covers the recorded result bytes only. It is not a proof, an empirical model evaluation or a deployment promotion, and proof stays `blocked` / `UNSUPPORTED_CAPABILITY`.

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
bytes and proof blocking. It also tests the result review, independent decisions, permission loss and exact export. The second phase restores a database dump after
restarting PostgreSQL and tests a fresh API instance, including reopening the approved review and exporting the same bytes.
