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
`evidenceId`, `wire`, `assurance`, `artifact`, `limitations` and `revision`
(see [revision status](#revision-status-after-an-assumption-edit); the example predates that field). The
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

## Revision status after an assumption edit

Every run record (the POST response, `GET /v1/financial/cash-runs/:id` and the
review read) carries `revision`. It is recomputed on each read from the run's
manifest and the model's current version, so the recorded run, its receipt
bytes, its reviews and any approved export never change.

- `used` is what the run was calculated from: `modelVersion`, the
  `snapshotDigest` bound in the manifest, the `snapshotArtifactId` of that
  version snapshot, and the manifest's `inputDigest`.
- `current` is the model's current `modelVersion`, `snapshotDigest` and
  `snapshotArtifactId`.
- `status` is `current` when both match. It is `stale` once an applied change
  (for example `add_assumption` → review → apply) creates a later version.
- `changedAssumptions` lists, by key, each assumption of the run's scenario
  whose `value`, `unit` or `source` differs between the two snapshots, with
  `before` and `after` (`null` when added or removed). It is `[]` for a current
  run and `null` when either snapshot cannot be read as a model export, so an
  unknown change is never reported as none.
- `recalculation` is `null` for a current run. For a stale run it names the
  revision that needs a new calculation (`modelVersion`, `snapshotDigest`),
  and `runId` is the newest passed run for the same project, model and
  scenario at that revision whose manifest binds every changed assumption key
  (below), or `null` with `required: true` when none exists. A run that did
  not bind the changed keys is never named.

### Inputs bound to the scenario's assumptions (#88)

A run's input fields are not the caller's to choose when the scenario records
an assumption for them. At the requested `modelVersion`, the server reads the
scenario's assumptions from that version's snapshot:

| Assumption key | Input field | Unit | Value |
|---|---|---|---|
| `monthly_receipts` | `monthlyReceiptsMinor` | `currency` | integer minor units at the policy's minor digits |
| `monthly_payments` | `monthlyPaymentsMinor` | `currency` | integer minor units at the policy's minor digits |
| `receipts_growth_ppm` | `growthPpm` | `ppm` | integer |
| `collection_delay_days` | `collectionDelayDays` | `days` | integer |

- If an input field differs from its assumption, the POST returns
  `409 {"error":"cash_input_assumption_conflict","conflicts":[{key,field,assumption,input}]}`
  before any run, manifest or result is recorded
  ([example](examples/cash-journey-recalculation-conflict.json)).
- An assumption with one of these keys but another unit or a non-integer value
  returns `409 cash_assumption_unusable`.
- The manifest records the binding as `parameters.assumptionInputs`:
  `{status: "bound", bound: [{key, field, value, unit, source}], unbound: [keys]}`.
  `unbound` lists the scenario's other assumption keys, which set no input
  field. When the snapshot is not a model export, `status` is `"unavailable"`
  and nothing is claimed about the input.
- Fields with no assumption (dates, horizon, opening cash, threshold, events)
  remain caller input and are covered by the manifest's `inputDigest`.

A stale run cannot be calculated again at its old version (`409`). A run at
the new version needs its own approved cash policy and registry version, as
the first one did; without them the POST returns `403`. Revision status is
separate from review status: a review stays `approved` and its export still
returns the recorded bytes, because the review binds the exact result, not
the current model. See the [stale revision example](examples/cash-journey-stale-run.json).

## Versions stopped by the model-use register (#2308)

Both POST routes ask the [model-use register](../model-use-register.md) about the run's exact registry version, before the
calculation and again in the transaction that stores the result. The second check uses the time of that transaction.

| Answer | When |
|---|---|
| `409 model_version_suspended` | The version has an open case about the version itself, or a manual suspension |
| `409 model_use_not_current` | A use of the version was validated, and none is current any more |

- A refused request stores no run, manifest, attempt, result, output or audit event. If the calculation had already finished, its
  bytes are dropped.
- Missing permissions, a revoked cash policy and lapsed data rights are checked first and answer as before.
- The same idempotency key still returns a recorded run. Recorded runs, their bytes and their reviews stay readable.
- An `approximate_rerun` is a new calculation and is refused in the same way. If the version is stopped while the rerun is
  running, the started replay is kept as `blocked` with the reason and without an output.
- An `exact_replay` stays possible. It only checks that the recorded bytes can be reproduced.
- The version's page (`GET /v1/projects/:projectId/model-registry/:versionId`) shows `exactCash` as `blocked` with the same reason.
- A version without a validated use is not stopped.

## Grounded first-shortfall explanation

`GET /v1/financial/cash-runs/:id/explanations/first-shortfall` needs the same
permissions as the run read. It explains one passed run only; a failed or
blocked run returns `404 {"error":"cash_output_unavailable"}`.

The explanation is a deterministic template over the run's receipt bytes, not
a model output. It finds the first point whose `closingMinor` is strictly
below `input.thresholdMinor`, which is the producer's definition, and requires
the producer's `result.thresholdCrossing` to agree. If they disagree, or the
point falls outside every reported period, the route returns
`503 {"error":"cash_explanation_inconsistent"}` and does not produce a statement.

The response names the exact `runId`, `projectId`, `modelId`, `scenarioId`,
`modelVersion`, `manifestId` and `source` (receipt ID and artifact SHA-256,
size, media type and URI). `explanation` holds:

- `status`: `observed` or `not_reached`.
- `period`: the reporting period containing the shortfall (`index`, 1-based
  `number`, `startDate`, `endExclusive`), or `null`.
- `citations`: each claim with an RFC 6901 `pointer` into the artifact and the
  exact `value` found there. Observed: `threshold`,
  `producer_threshold_crossing`, `first_shortfall_point`,
  `last_point_at_or_above_threshold` (absent when the opening balance is already
  below), `period_containing_shortfall`. Not reached: `threshold`,
  `producer_threshold_crossing`, `lowest_closing_point`.
- `statement`: one sentence built only from the cited values, with amounts as
  exact decimals of the minor units.

To verify: fetch `source.artifact.uri`, check `X-Content-SHA256` equals
`source.artifact.sha256`, then resolve each pointer in those bytes. The
response also carries the run's `revision`; a stale run adds the limitation
"The model's assumptions changed after this run; see revision." Examples:
[observed](examples/cash-journey-explanation-after-edit.json)
and [not reached](examples/cash-journey-explanation-before-edit.json).

## Financial journey: approved run, assumption edit, new scenario (#88, #429)

This is the journey that `packages/db/tests/cash-runs.test.ts` drives on PostgreSQL 17, live and after a `pg_dump`
restore. The browser (#428) repeats the same steps. The seed is `packages/db/tests/cash-journey-fixture.ts`:

- `seedJourneyModel(repository, sql, producer, { organizationId, subject, projectId, createdBy })` creates "Burn plan"
  (`journey.model`) at version 1 with the #423 Base, Downside and Upside scenarios and the assumptions each one's
  input uses. It also creates the version 1 snapshot, the exact cash component and an approved cash policy per scenario.
- `admitJourneyVersion(..., 2, ["downside"])` does the same for version 2 after the edit.
- `scenarioInputs` holds the exact cash inputs (`base`, `downside`, `upside`) and `journey.edit` the edit.

In the steps below, `{run}` is `/v1/financial/cash-runs/{runId}`. Each response named in a step is captured in
`docs/financial/examples/cash-journey-*.json`. The identifiers there are fixture values.

1. **Approved run.**
   - `POST /v1/financial/cash-runs` with Idempotency-Key, `modelVersion: 1`, Downside, `scenarioInputs.downside`
     ([response](examples/cash-journey-approved-run.json)).
   - `POST {run}/reviews`, then each reviewer's `POST {run}/reviews/{reviewId}/decisions` approving it
     ([review](examples/cash-journey-review-approved.json)).
   - `GET {run}/reviews/{reviewId}/export` returns the approved bytes, with `X-Content-SHA256` equal to the receipt.
   - `GET {run}/explanations/first-shortfall` reports `not_reached`: the lowest point is 5071.95 USD on 2026-06-30,
     above the 2500.00 USD threshold ([response](examples/cash-journey-explanation-before-edit.json)).
2. **Change an assumption.** `POST /v1/ai/tools/add_assumption` (Downside, `monthly_payments` = 250000,
   `X-GeFi-Tool-Source: Board plan v2`), then an admin's `POST /v1/ai/changes/{id}/review`, then
   `POST /v1/ai/changes/{id}/apply`. The model is now at version 2.
3. **Reopen the old result.** `GET {run}` ([response](examples/cash-journey-stale-run.json)) returns the same manifest,
   receipt and bytes, with `revision.status: "stale"`:
   - `used`: revision 1, its snapshot digest and artifact, and the input digest;
   - `changedAssumptions`: `monthly_payments`, before 150000 (`Board plan v1`) and after 250000 (`Board plan v2`).
     The value before is the `input.monthlyPaymentsMinor` the approved bytes were computed from.

   A Base run at revision 1 is also `stale`, with `changedAssumptions: []`. The export and the explanation are
   unchanged, and the review is still `approved`.
4. **Calculate the new scenario.** `POST /v1/financial/cash-runs` with `modelVersion: 2`.
   - With the superseded `monthlyPaymentsMinor: "150000"` (or any other value an assumption sets, such as
     `monthlyReceiptsMinor`), it returns `409 cash_input_assumption_conflict`, naming the key, the field, the
     recorded value and the caller's value ([response](examples/cash-journey-recalculation-conflict.json)). No run is
     recorded, and the old run still reports `recalculation.required: true`.
   - With the edited input it passes ([response](examples/cash-journey-recalculated-run.json)). Its manifest's
     `parameters.assumptionInputs` binds `monthly_payments` → `monthlyPaymentsMinor` = `"250000"` from
     `Board plan v2`. The old run's manifest still binds `"150000"` from `Board plan v1`, and its
     `revision.recalculation` now names the new run.
   - Reviewing and approving the new run exports bytes whose `input.monthlyPaymentsMinor` is `"250000"`. The earlier
     approved export still returns the original bytes, with `"150000"`.
5. **Trace the first shortfall.** `GET {newRun}/explanations/first-shortfall`
   ([response](examples/cash-journey-explanation-after-edit.json)): "Cash first falls below the 2500.00 USD threshold
   on 2026-05-31, closing at 838.89 USD, after 3338.89 USD on 2026-05-30. This is in period 5 (2026-05-01 to
   2026-06-01, exclusive), which closes at 838.89 USD." Each citation resolves in the receipt bytes:
   - `/input/thresholdMinor` = `250000`;
   - `/result/thresholdCrossing`;
   - `/result/points/8` and `/result/points/7`;
   - `/result/periods/4`.
6. **Revoked access.** After the board viewer's project grant is deleted, the export, the artifact, the run and the
   explanation all answer `403 {"error":"cash_project_permission_required"}`
   ([response](examples/cash-journey-export-revoked.json)).
7. **After restore.** A new API instance on the restored database answers as follows:
   - the old run is still `stale`, naming the recalculated run;
   - both explanations are unchanged;
   - the export returns the bytes whose SHA-256 the review and receipt record;
   - the revoked viewer still receives `403`.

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

## Which files a cash model may use

`GET /v1/projects/:projectId/cash-data` lists the project's cash models, their scenarios, the accepted files and every request. It needs `datasets:read` and `models:read`.

| Step | Route | Who |
|---|---|---|
| Ask | `POST …/cash-data/requests` | `models:write` |
| Decide | `POST …/cash-data/requests/:changeId/decisions` | `results:review`, not the person who asked or sent one of the files |
| End | `POST …/cash-data/policies/:policyId/end` | `models:write` or `results:review` |

Every step needs an `Idempotency-Key`. A decision names the `subjectDigest` that the page showed, and it is refused if a file, a permission or the current terms changed since. An undecided request lapses after 7 days. An approval writes the cash policy that every calculation, review, report and funding check already reads.

A run names the policy it was made under. If a later approval only replaced the files, the run is checked against its own earlier terms, and its files must still be permitted now. New runs use the current terms only. An ended policy withholds every run made before the end, also after a new approval.
