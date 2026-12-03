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

## Worker privacy-exposure binding

The worker service can use `manifestJobExposureIds` from
`apps/api/src/job-privacy-exposures.ts` as its `JobServices.exposureReceiptIds`
resolver. The trusted planner freezes `parameters.jobExposure` in the admitted
manifest, with job and run IDs plus the protected scope, model, round, operation
key and artifact digest. Use a dedicated admitted manifest for the bound job.
The resolver enumerates tenant-owned receipts that have a recorded
`disclosure.possible` event and remain possible or disclosed. Workers only
observe the resolved receipt IDs. Privacy charging stays with the ledger.

The hosted integration gate can pin this source and import
`packages/db/tests/fixtures/supervised-ledger.ts`. Call
`seedSupervisedLedger(sql, repository, principal, account, "lease-job", "lease-run")`,
merge its returned `parameters` into the trusted lease-job manifest, and wire
`manifestJobExposureIds` on the server. Use the existing pinned Python accountant
and scoped membership. Call the fixture's `markPossible()` at the selected
simulated dispatch boundary and compare `releaseId` and `history()` across
termination and the retry. The fixture uses public synthetic bytes and real
PostgreSQL/accountant state, with production release blocked.
