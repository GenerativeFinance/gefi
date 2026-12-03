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
from an explicitly pinned clean checkout. The latest tested revision is
`e780ab03b6529726d7cb94a582537706f6f9591e` with hash-locked Python dependencies.
The interpreter must contain its pinned dependencies. Source mismatch, missing
runtime, invalid history or unbound result fails closed; no local approximation.
The supported result names `dp-accounting/0.6.0:RdpAccountant` and
`conditional_accounting_only`. JSON policy keys are preserved verbatim in storage;
SQL column casing must never rewrite signed/hashed domain payloads.

This does not execute clipping or Gaussian noise. The ordinary round path still
uses a legacy conservative epsilon policy counter, which is not a validated DP
sampler/accountant. `accountCurrent` explicitly returns
`productionRelease:blocked_sampler_unavailable`. A production privacy claim and
actual round integration require Session 04's validated controlled staging/sampler
adapter and acceptance of the protected-unit enrollment policy. Do not reinterpret
these conditional accounting tests as a private-data release or DP guarantee.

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
