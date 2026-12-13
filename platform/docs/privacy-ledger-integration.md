# Durable conditional accounting integration (#64 / #76)

The server-only `privacyExposureLedger(repository, tenantId, options)` owns one
append-only protected-unit history across models. Session 04 owns Gaussian policy
semantics and the pure accountant. No request can select a subset of history,
reset delta, provision a new scope or supply a mechanism policy. A globally unique
protected-unit commitment prevents provisioning the same unit in another scope.
Only trusted onboarding may provision scopes and versioned model policies.

`readCompleteProtectedScope(principal, scopeId)` returns the immutable scope
(`unitIdentityHash`, fixed `delta`, `maxEpsilon`, `accountantVersion`, revision),
`actual` exposures (possible/disclosed), outstanding `reservations`, and retained
`cancelledReleaseIds`. Each exposure is the exact Session 04 `Exposure` shape:
`exposure_id`, `protected_scope_id`, `model_id`, `artifact_digest`, `policy`.
Policies freeze clip_norm, noise_multiplier, dimensions, roster_size, query,
profile, adjacency and sampling_rate. No caller-provided epsilon is accepted.

Controlled preparation must stage immutable output bytes first. The trusted
`verifyStagedArtifact(state, modelId, digest)` callback must check retrievable
bytes, dimensions and policy; a client hash is insufficient. `reserve(principal,
{roundId, operationKey, artifactDigest})` includes the entire scope history and
outstanding reservations in the accountant quote. The original operation key
returns its original reservation; changed identity conflicts. New independent
releases use distinct operation keys even if their output bytes coincide.

Call `markPossible(principal, releaseId)` BEFORE dispatch to an external consumer.
Only `newlyMarked:true` permits first dispatch. A retry returning false must
reconcile the previous dispatch, not resend as a fresh release. After uncertain
acknowledgement, abort, policy change, restart or failure, the possible exposure
still counts. `markDisclosed` records confirmation. `cancelBeforeDispatch` only
cancels a reservation that has never become possible; its history remains.
The tenant transaction lock and scope revision serialize concurrent API instances.
External accountant execution happens outside SQL and is revalidated before CAS.

`pythonReferenceAccountant` invokes the unchanged Session 04 PR217 implementation
from an explicitly pinned clean checkout. The original qualified revision is
`e780ab03b6529726d7cb94a582537706f6f9591e` with hash-locked Python dependencies.
The interpreter must contain its pinned dependencies. Source mismatch, missing
runtime, invalid history or unbound result fails closed; no local approximation.
The supported result names `dp-accounting/0.6.0:RdpAccountant` and
`conditional_accounting_only`. JSON policy keys are preserved verbatim in storage;
SQL column casing must never rewrite signed/hashed domain payloads.

The ordinary round API classifies its per-model counter as
`legacy_reservation_counter` and differential privacy as `not_established`.
This counter is separate from the conditional accountant over the durable
protected scope. The ledger tests forecast a bound for a declared continuous
Gaussian policy and exercise storage and state transitions with public synthetic
artifacts. They execute neither clipping nor noise. `accountCurrent` returns
`productionRelease: blocked_sampler_unavailable` and labels what its bound is over:
`basis: {unit: protected_scope, period: protected_scope_lifetime}`. The bound covers
one protected scope and accumulates over that scope's whole lifetime; nothing
resets, expires or refunds a possible exposure. A reset window would need its own
approved policy.

A production privacy claim requires approved protected-unit-to-slot enrollment,
an immutable policy for the actual mechanism and parameters, and an authorized
ordinary-round path that composes the full scope history and invokes the sampler
and ledger before dispatch. The discrete mechanism uses a separate reviewed
policy identity. Its component conformance cannot activate an ordinary round.

## Required actual-runtime verification

```
TEST_ACCOUNTANT_PYTHON=/absolute/venv/bin/python \
TEST_ACCOUNTANT_ROOT=/absolute/pinned/platform/services/privacy-accountant \
TEST_ACCOUNTANT_SOURCE_REVISION=e780ab03b6529726d7cb94a582537706f6f9591e \
bash platform/scripts/test-privacy-ledger.sh
```

The command requires Docker/PostgreSQL 17 and the pinned actual Python backend;
missing configuration is an error. It exercises cross-model composition,
concurrent identical retries, concurrent quota admission, uncertain disclosure,
revocation, frozen policy, actual-artifact enforcement, restart and dump/restore.
No private customer data or sampler is used.

The terminal readback case stores one disclosed synthetic release and one
reservation cancelled before dispatch. It advances the disclosed model's policy
to v2 and keeps each release pinned to its original v1 policy, model, round and
artifact. The runner records the terminal state, request context, policy
identity, append-only events, and conditional accounting before restarting
PostgreSQL. It compares them with a new Vitest process and repository after the
restart, before the separate dump and restore. The cancelled reservation
contributes zero exposures. The disclosed release remains chargeable to the
declared scope.


## Transport dispatch grants (#79 / #76)

Migration 0021 adds three append-only tables. They let Session 04's public mTLS
transport component (`services/secure-aggregation/isolated-transport`) send a
release under a durable, fenced grant. The component itself is unchanged.

**Issuance.** An owner, admin or developer calls
`createTransportGrantIssuer(repository, tenantId, ledger).issue(principal,
releaseId, {grantKey, binding, workerSubject, maxAttempts, ttlSeconds})`.
- Issuance runs `markPossible` first, so the exposure is charged before a grant
  exists. A release that is already possible or disclosed is not charged again.
- The grant freezes:
  - the transport binding: profile, round, context, roster, policy, coordinator
    and recipient fingerprints, recipient role, relation and release identity;
  - the release's artifact digest and the ledger release id;
  - one worker subject, `maxAttempts` (1–5) and an expiry of at most 24 h.
- The same `grantKey` with the same input returns the original grant; changed
  input returns `transport_grant_idempotency_conflict`. A caller that loses the
  response must retry with the same `grantKey`.
- Refusals that don't depend on the charge are checked before `markPossible`,
  so they charge nothing: wrong role, unknown release, non-member worker, or a
  changed `grantKey`.
- PostgreSQL refuses a grant unless:
  - its release is possible or disclosed with the same artifact;
  - the issuer is a current owner, admin or developer;
  - the worker is a current member.

**Worker interface.** `POST /internal/v1/transport-grants/:grantId`.
- It is registered only with authenticated PostgreSQL and the runtime's
  `transport` argument.
- Each credential maps a 64-hex bearer token to a member subject. Tokens must
  differ from job-worker and verifier tokens.
- A grant is reachable only by its worker subject. Removing or disabling that
  member removes access at once (`403 transport_worker_revoked`).

| Command | Result |
|---|---|
| `{command:"read"}` | `200` with the grant, `releaseState`, every attempt with its outcome, and `nextAttemptNumber`. `nextAttemptNumber` is set when an expired, unsettled attempt would be settled by the next `open_attempt`. |
| `{command:"open_attempt", bindingHash, contextDigest, recipientFingerprint, transportEpoch, attemptNonce}` | `201` with `{attemptNumber, leaseUntil, artifactDigest, recipientFingerprint, bindingHash}`. The same nonce, while that attempt is open and its lease live, returns `200` with `replay: true`. |
| `{command:"record_outcome", attemptNumber, attemptNonce, outcome, detailCode}` | `outcome` is `not_sent`, `handed_off` or `send_error`. `201` on first record; the same outcome again returns `200` with `replay: true`. |

`409` errors:
- `grant_binding_mismatch`
- `attempt_in_flight`, with `Retry-After`
- `attempt_superseded`
- `grant_expired`
- `grant_attempts_exhausted`
- `attempt_nonce_mismatch`
- `attempt_outcome_conflict`

Other errors: `401 transport_unauthorized`, `404 grant_unavailable`,
`422 invalid_transport_command`, `503 transport_dispatch_unavailable`.

**Pre-send, crash and retry policy.**
1. The coordinator sends only after a `2xx` reply whose binding, recipient and
   artifact match, with time left on the lease. On any other reply it fails
   closed.
   - The lease is 1–30 s (default 15 s).
   - PostgreSQL also bounds it by its own clock: a lease must end in the
     future and within 30 s of the insert.
   - A grant must expire within 24 h of the insert.
2. An attempt with no outcome when its lease expires counts as possibly sent.
   The next `open_attempt` first records `lease_expired_unknown` for it as
   `system:lease_expiry`, then opens the next fenced attempt. A later report for
   that attempt conflicts.
3. Attempt numbers are dense. PostgreSQL refuses to open attempt n+1 until
   attempt n has an outcome, and refuses any attempt past `maxAttempts` or the
   expiry.
4. Delivery guarantees are per grant.
   - With `maxAttempts: 1`, that grant delivers at most once: an unknown
     outcome is never retried.
   - With more than 1, the identical frozen bytes may be re-sent to the same
     pinned recipient (at-least-once).
   - Re-sending after an exhausted or expired grant takes a new grant with a
     new `grantKey`, from an owner, admin or developer. Each grant is
     recorded as `transport.grant_issued` in the release history.
   - Nothing limits the number of grants per release or recipient.
5. Every grant view and every attempt and outcome response carries
   `accountingEffect: "none_exposure_already_charged"`. No outcome confirms, cancels or refunds
   the release, and none grants acceptance, completion or release authority.
   `markDisclosed` remains a separate owner decision.

Only `transport.grant_issued` is added to the release's event history.

**Tests.** `tests/privacy-ledger.test.ts` adds four live cases, run with the
actual pinned accountant:
- one case covers:
  - issuance, including a refused issuance that leaves the release reserved;
  - the fence, the lease, replay, expiry and worker revocation;
  - each PostgreSQL refusal, asserted by its message;
- three cases run a separate transport process over real HTTP, with SIGKILL
  after open, after send, and after send with one attempt allowed.

The restored case also compares the transport rows across `pg_restore`.

**Not covered.**
- The test transport is a TypeScript stand-in using local HTTP. Wiring
  `role.py` to this route, and running it over mTLS between isolated hosts, is
  Session 04's next change.
- Only `open_attempt` settles expired leases. If the worker is revoked, or
  never calls again, its last attempt keeps `outcome: null` and must be read as
  possibly sent. No operator sweeper exists yet.
