# Session 01 foundation integration handoff

Current scope: ENG-02 / #59. Base main includes #209 dependency security and #211
`gefi.contracts.v1`. Session 01 owns the canonical API composition and database
migrations; this branch does not change Cloudflare Workers or crypto services.

## Interfaces available to other sessions

- `Repository.transaction(verifiedOrganizationId, async state => ...)` is an atomic
  tenant-scoped unit of work. API mutations commit before returning a response;
  exceptions/error statuses roll back. PostgreSQL locks canonical tenant UUIDs
  across instances with explicit READ COMMITTED isolation. New IDs cannot upsert
  over another tenant's row. Memory storage requires an explicit demo/test adapter.
- Immutable version/manifest/contribution/commitment/proof/audit tables and durable
  reservation/expenditure rows are migrated through Drizzle 0000–0002.
- Existing verifier-client contract stays `gefi.contracts.v1`; hash fields retain
  all 64 hex characters. A negative verifier result prevents completed state.
  The deterministic stub remains simulation, not evidence of genuine verification.

## Coordination with #69 runtime owner

Inspected `codex/69-runtime-configuration` at `3c2f0fbb86f21dd43a344476ac7783222bc367b6`.
Do not keep its `createApp(undefined, readiness.check)` call after integrating #59.
Construct/inject a repository, verify connectivity/schema/tenant before listening,
and close it on shutdown. This branch's temporary `runtime.ts` selects DATABASE_URL
and explicit GEFI_DEMO_MODE; reconcile that with the owner's GEFI_MODE/runtime-config
and readiness API in a focused integration change. Preserve the production gate
while #58 authenticated tenancy and #75 genuine verification remain incomplete.
`GEFI_ORGANIZATION_ID` is an interim single-tenant storage boundary, not authentication.
No simultaneous edits to the owner's branch or runtime files were made.

## Coordination with #210 identity owner / #58

PR #210 remains open at `bc11380b70773157e8f87091b95258992d2c4020`. It owns the private
Cloudflare OAuth verifier, service audience and Worker authentication. Session 01
will consume the verified user envelope (`active`, `credential_type=user`, issuer,
subject, audience, issued/expiry time) through a trusted injectable adapter, then
resolve current canonical PostgreSQL memberships. No OAuth reimplementation or
changes to the Cloudflare work are part of this persistence branch. Node-to-private
service-binding deployment integration needs an explicit trusted adapter; a client
claim/header is never such an adapter.

## Coordination with Session 04

Received Session 04's #74 adapter handoff. Leave `services/zk-*`, SecAgg and FL owned
by Session 04. Required next inputs: verifier interface binding expected statement,
model/version and key policy; exact success/failure/error semantics; accountant
exposure events and composition version; genuine/negative test evidence. Session 01
retains acceptance/idempotency and exposure ledger ownership. Do not interpret a
later failed job as permission to refund already released information. This
branch only reserves before aggregation and spends on simulated acceptance; actual
release semantics remain an explicit #64/#76 integration gate.

## Known independent main failure

The web tsconfig targets ES2017 while #211 exports BigInt literal code from shared
schemas. Full `pnpm typecheck` fails there. The API and all API dependency type
checks pass; frontend ownership belongs to Session 05. The exact full-check output
is retained with ENG-02 evidence. No frontend files were modified here.

## Follow-up authorization branch

`codex/s01/58-canonical-authorization` is explicitly dependent on this persistence
branch. It adds migration 0003 (verified provider subject/account suspension), fresh
membership lookup, protected route policy and a private-binding adapter interface.
The ordinary runtime now refuses to start without that injected trusted verifier.
The #69 owner must reconcile its runtime composition with this requirement; a demo
or public-service fallback is not an integration strategy.

Session 04 subsequently requested immediate API fallback guarding. On the #58
branch, local simulation requires explicit non-production permission and ordinary
remote verified-success remains blocked until the expected statement/key/backend
contract is approved. No crypto-service files were edited. See
`docs/canonical-authorization.md` and `docs/evidence/issue-58.md` on that branch.

## Private job worker control (#84)

Attach `JobWorkerOptions` to the owner runtime to install
`POST /internal/v1/jobs/:projectId/:jobId`. Place the internal endpoint on an
operator-controlled authenticated network. Worker bearer tokens map to
provisioned service principals with current tenant membership and scoped
`jobs:work` grants. Worker tokens are distinct from the verifier service
and admission-broker tokens. The API rechecks membership and grants on each
command.

Use `{"command":"claim","attemptId":"…"}` to reserve the exact admitted run
attempt. Carry the returned fence on `heartbeat`, `observe`, `advance`,
`read_artifact` and `acknowledge_cancel`. The scoped receipt must belong to
the active attempt. Reads revalidate the entire binding after the permitted
artifact reader returns and verify the bytes against the receipt. Lease
renewal is capped by the original wall budget. Leave the fence unchanged
when sending a normal heartbeat.

The operator injects `JobServices.executionStopped(state, spec, attemptId,
execution)`, with `execution` containing `attemptId`, `workerSubject`
and the fence of the process that actually held the reservation. Match that
tuple and the immutable job scope/ID to independently observed cleanup for
the dispatched invocation. Cancellation acknowledgement, completion and
expired recovery each require confirmation. A client command cannot supply a
stop boolean. For Session04's resident Linux supervisor, a normal native
return releases a native invocation, while cancellation can require worker
group reaping and rekeying. The host must correlate the actual invocation
termination or cleanup event to the exact fenced job before returning true.
Until that host binding exists the scheduler retains capacity.

`createJobExposureResolver` maps an operator-supplied immutable job
operation to the owner ledger by protected scope, round, model,
operation key and artifact digest. It includes only the matching possible
or disclosed release with durable possible-disclosure history. This
records exposure attribution and leaves supplier admission, accounting and
release authority with the existing owner ledger.

## Job lifecycle observations (#84)

Migration 0020 adds two append-only tables. A PostgreSQL trigger and
foreign keys tie each one to the job reservation.

- `domain_job_attempt_bindings`: `reserve` writes one row per reserved
  attempt in the same transaction. The row holds the attempt number, the
  worker subject, the fence and the reservation event revision. Recovery,
  cancellation and completion later clear the subject from `domain_jobs`.
  The binding keeps the exact tuple that held each earlier attempt.
  Attempts reserved before migration 0020 have no binding, so their
  observations are refused with `job_attempt_binding_unavailable`.
- `domain_job_observations`: Session 04's trusted-host supervisor records,
  in the shape `services/zk-verifier/job-conformance/measurements.py`
  normalizes. A composite foreign key binds each record to the binding's
  `(attempt, worker subject, fence)`. A CHECK keeps `perAttemptCpuSeconds`,
  `costMicros` and `gpuUsage` JSON `null`.

| Route | Who | Result |
|---|---|---|
| `POST /v1/projects/:projectId/jobs/:jobId/observations` | owner/admin/developer with project permission `jobs:recover` | Body `{observations: [1..256 records]}`, applied atomically. `201` if any record was new, `200` if all were replays. Returns `{jobId, accepted[], duplicates[], authority}`. |
| `GET /v1/projects/:projectId/jobs/:jobId/observations` | any role except reviewer/support, with `jobs:read` | Every reserved attempt with `attemptId`, `attempt`, `workerSubject`, `fence`, `reservedAt`, its observations (with `recordDigest`, `recordedBy`, `recordedAt`) and a summary. |

Ingestion recomputes `observationId` and must reproduce the
`measurements.py` locator exactly: sha256 over sorted, compact ASCII JSON
of the execution tuple, source revision, binary and driver digests, and
sequence. `apps/api/src/fixtures/native-observations.golden.*` pins that
equality.

Responses:

| Condition | Response |
|---|---|
| Same id, same record | Duplicate; nothing is written. |
| Same id, changed record | `409 conflicting_duplicate_observation` |
| Different source, binary or driver for the same attempt | `409 attempt_source_binding_conflict` |
| Subject or fence differs from the binding | `409 job_observation_binding_mismatch` |
| Record scoped to another tenant, project or job | `422 job_observation_scope_mismatch` |
| Recomputed `observationId` differs | `422 job_observation_identity_mismatch` |

Observations need no live lease or current fence, so supervisor evidence
can arrive after SIGKILL, recovery or completion.

Summaries take per-process maxima of resident-lifetime user/system CPU and
the peak of observed and wait4 RSS. They never take sums, so replay order
and duplicates do not change them. Per-attempt CPU, GPU and cost stay `null`.

**Authority.** Observations are evidence only. Nothing in job admission,
reservation, heartbeat, measurement, cancellation, recovery, completion,
exposure, capacity or the privacy ledger reads these tables.

- A `supervisor_shutdown` record with `reaped: true` does not confirm stop.
  Only `JobServices.executionStopped` does.
- The response field `authority` is `evidence_only_no_acceptance_or_executionStopped_authority`.
- The worker `observe` command and its cumulative `measurements` are unchanged.

**Limits.**

- `jobs:recover` holders can append records. The content hash is not
  remote attestation.
- A distinct trusted-host credential and a production supervisor binding
  remain Session 04 and operator work.
- The supervisor's 64-entry observation ring means `observationSequence` is
  a snapshot index. Records evicted before delivery are absent, not zero.

## Connected cash acceptance: scenarios (#88)

`packages/db/tests/cash-runs.test.ts` runs the real Hono API against migrated
PostgreSQL 17 and the pinned Python producer (`TEST_CASH_PYTHON`), then repeats
its restored cases against a `pg_dump` restore with a new API instance
(`scripts/test-cash-runs.sh`). The scenario case covers:

- **Approved scenarios.** One model has Base, Downside and Upside scenarios,
  each with its own `domain_cash_policies` row. A fourth scenario has no
  policy: it is not discoverable and is refused with `403`.
- **Runs.** Each scenario runs with its own input. Each run, manifest and
  policy identity binds its `scenarioId`. The artifact bytes match the receipt
  digest, and closing cash is ordered downside < base < upside.
- **Idempotency.** The same key and body replays across API instances. The
  same key with another scenario returns `409`.
- **Denial.** Another project and another tenant are both denied.
- **Status.** Blocked (`proofRequired`) and failed (`AMOUNT_RANGE`) attempts
  stay blocked or failed, with no receipt.
- **Review and export.** A two-reviewer approval exports exactly the upside
  bytes.
- **Revocation.** Revoking the downside policy hides that context and refuses
  its reads, artifact and new runs. Base and upside are unchanged.
- **After restore.** Every outcome above is the same, including the
  revocation.

**Fixture identity is not browser login.** The suite injects an
`ApiSecurity.verifyIdentity` that maps fixed bearer strings
(`gho_cashfixture`, `gho_reviewerone`, `gho_reviewertwo`, `gho_readonly`,
`gho_foreign`) to fixed GitHub-style subjects. The database rows provision
these identities: users, memberships, project grants and the provider
enrollment. The API sees only the verified subject. No OAuth flow, cookie,
session or browser runs, and these tokens are not accepted anywhere else.

A Session 04 connected browser run must authenticate through the deployed
identity verifier (#210) as real users. The operator then provisions the same
authority rows for those subjects: project grants, provider enrollment and
one cash policy per approved scenario. The web client consumes these routes
unchanged:

- `GET /v1/financial/cash-projects/:projectId/contexts` lists one context per
  approved scenario;
- `POST /v1/financial/cash-runs` with an `Idempotency-Key`;
- `GET /v1/financial/cash-runs/:runId` and `…/artifact`;
- the review and export routes in [cash-api.md](financial/cash-api.md).
