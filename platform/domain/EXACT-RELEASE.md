# Exact candidate assessment and recovery seam (#93)

`@gefi/schemas/domain/releases` admits only a scoped, immutable release plan tied
to source SHA, build ID, actual artifact/configuration bytes and digests, environment,
inventory, current approved policy, and rollback target. It composes #92 exact-file
and separate-rights checks. Every required report must match that same candidate,
configuration, build and environment; missing/stale/ambiguous, failed, skipped,
zero-test, fixture-only or dependency-only evidence blocks review eligibility.
The approved, immutable release policy must specify `maxEvidenceAgeSeconds`.
Reports dated after assessment or older than this limit block the corresponding
gate even when the build and digests match. Reports exactly at the limit are
within the window. Older policies require a newly approved policy record and
a plan pinned to its digest before they can pass review.

Genuine evidence requires fzkml_groth16, actual candidate identity, approved expected
context digest, statement/proof/key/parameter identities and an appropriate scope.
The public numeric v2 contract cannot satisfy application-round proof acceptance.
Source-memory smoke checks, missing actual service artifact identity, and missing
Postgres restore/audit/rollback evidence also block. Recovery and rollback each bind the applied migration manifest digest to the corresponding current or rollback policy pin. No URI or producer success
flag establishes accepted release evidence. ReleasePorts must resolve authenticated
immutable records through Session 01's real repositories; submitted JSON is not
that broker.

`ci/assess-release.mts` is an executable review gate. Run through the API's installed
tsx with a plan file and an approved GEFI_RELEASE_BROKER_MODULE deployment setting.
The broker exports loadReleaseContext(planId), returning the approved plan, verified
Admission and ReleasePorts. The CLI compares the requested plan to that approved
record and the actual checkout revision before reading artifacts/evidence. Missing
broker/plan or any failed check exits 1. It never loads an arbitrary broker path
from request JSON, invents records, deploys or grants financial-use approval.

The broker must implement `ReleasePorts.resolveRollbackTarget(id, admission)`.
It returns a target only when current project rights and storage checks confirm
that the immutable prior build, configuration and snapshot are available for
restore. The result identifies the scoped target, snapshot digest, rollback
migration manifest, and the snapshot's state and audit digests. Recovery and
rollback reports carry `rollbackSnapshotDigest` and the reconciled state and
audit digests. Both reports must agree with the resolved snapshot. Recovery
still identifies the candidate migration manifest, while rollback identifies
the prior manifest. An older broker without this lookup, an unavailable target
or an unrelated historical report each blocks review eligibility.

For local assessor coverage, run the `releases.test.ts` suite from
`platform/packages/schemas`. The controlled cases exercise altered candidate
and configuration bytes, an unapproved configuration digest, an older smoke
build, and unavailable or substituted rollback targets. The retained [recovery
drill](release-assessments/90e4ea4/recovery/drill.json) shows the historical
rollback inputs and observations. A lookup for today's target must come from
the approved broker. For image evidence, use the [exact API smoke
procedure](../docs/financial/exact-api-release-smoke.md).

`exerciseRecovery` calls a supplied intended persistence driver against an explicitly
isolated release-validation target. Backup, restore, state+audit reconciliation,
rollback and post-rollback reconciliation are recorded separately. A failed rollout
stays failed even if compensating rollback restores the fixture. A test-double
driver returns fixture_only and cannot satisfy the release gate. No driver is
blocked; no second database/schema/migration chain was created.

`postgresRecoveryDriver` (`@gefi/db` `src/recovery-driver.ts`) is an actual PostgreSQL driver for that seam:
pg_dump/pg_restore of a `release-validation-*` database, a state digest over every public table, a separate
audit digest, and rollback to the snapshot pinned for the prior release. `scripts/test-release-recovery-drill.sh`
runs it in a disposable cluster: the prior release's own cash suite writes an accepted, reviewed result with its
receipt and audit events; the candidate's migrations commit; a controlled configuration fault fails the rollout's
smoke read; rollback restores the pinned snapshot; `exerciseRecovery` then passes with `actual_persistence`; the
prior and the candidate service each read the original result back. The drill is evidence for one candidate in a
disposable environment. It does not change the review gate, which still needs the approved broker and plan.

Hosted evidence: dispatch **Canonical platform CI** with tier `recovery` (or `release`). The job
**Platform / Release recovery drill** runs the script in a fresh `initdb` cluster and uploads `release-recovery-drill`
(per-phase vitest reports, `drill.json`, `execution.txt`; dumps removed). At roll-forward the candidate's migrations
may add columns but must not change a value in any column the prior release had. Added columns are left out of each
row's digest, must be NULL on every pre-existing row (a backfill or default fails), and are listed in
`drill.json` as `rollforward.addedColumns`.
`Platform / Required` verifies the seven phases and candidate SHA from the same run on
both `recovery` and `release`. A release also requires the separate native package
inspection for that SHA. The drill exercises the candidate's source against a disposable
database. The approved release broker must still bind recovery to the deployable build,
configuration, migration manifest and rollback target.

Local validation is policy/control-flow testing, including malformed candidate
bindings, stale branch/artifact/config reports, missing notices/rights, zero/skipped
tests, stub/dependency-only native reports, memory smoke, fixture-only restore and
failed-rollout recovery. It is **not** an actual Postgres restore, rollback, deployment
or production readiness claim. The disposable PostgreSQL drill above is available;
the approved broker must still bind its evidence to an actual deployable build and
configuration. The merged #212 dependency and #214 runtime workflows provide independent build and outage evidence for their actual runs. The workflow's release readiness remains closed until
accepted prerequisites and actual owner integrations are available.

The CLI's output always keeps publication, deployment and financial-use approval
separate and not_run. Eligibility is only eligibility for review. Production transport,
release signing/approval policy, repository protections and activation still require
the approved owner-controlled configuration and actual post-change readback.


## Readback after a recorded promotion

`assessPromotionReadback` compares an existing scoped promotion record with
an independent read-only observation for that release. Supply the observation
from a trusted reader. It must match the recorded release ID, environment,
deployed artifact digest and applied migration-manifest digest. A passing
smoke must observe that artifact on PostgreSQL. Its timestamp must fall after
the recorded promotion and no later than the readback. Retain the original
promotion even when verification fails or its outcome is blocked.

A failed smoke produces `post_promotion_smoke_failed`. An unavailable readback
produces `post_promotion_readback_unavailable` with no observed identity. If
readback succeeds but smoke is unavailable, retain the observed identity with
`post_promotion_smoke_unavailable`. Readback cannot promote, roll back, or
approve a release. A digest of a source journal in a dry run represents fixture
input. A deployed observation requires the applied migration manifest from the
actual target and an exact-image smoke bound to that target.

Run the controlled readback and preflight tests with
`pnpm --filter @gefi/schemas exec vitest run src/domain/release-promotion-readback.test.ts src/domain/releases.test.ts`
from `platform/`. The readback cases exercise matching identities, an observed
failure, missing observations, identity substitutions and pre-promotion
timestamps. The exact-image probe and PostgreSQL recovery drill remain separate
sources of evidence. The approved deployment transport and deployed readback
are still required for operational acceptance.
