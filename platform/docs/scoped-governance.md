# Scoped governance transition slice — #83

Review requests bind an owned, immutable JSON artifact and its model version,
intended use, trusted manifest/dataset/policy identities, required proof and
evaluation evidence, and monitoring policy. Observations come only from an
injected server-side `GovernanceAdapter`; HTTP callers cannot set evidence or
approval. This internal interface does not replace Session 02's #72/#73 contracts.
The default adapter reports unavailable evidence and blocks approval/release.

Routes under `/v1/governance` persist requests, assigned reviewer findings,
submitter remediation, reviewer resolution, independent decisions and release
authorization history. Requests and events are immutable; a reviewer cannot replace
their recorded decision. A new request is needed for changed scope. GET derives
the currently effective state from the exact binding, current memberships,
unresolved findings and independent proof/evaluation outcomes. Earlier decisions
remain visible when a model, dataset, policy or required evidence changes, but
become stale and cannot authorize a release.

Known organization roles retain their existing policies. The `reviewer` role can
access only assigned reviews and the exact reviewed artifact through
`GET /v1/governance/reviews/:id/artifacts/:artifactId`; unrelated models, artifacts
and audit routes are denied. Submitters and tenant owner/admin can see their
permitted reviews. `support` has no evidence grant in this slice. Future support
assignments require an explicit grant contract, not a global read privilege.
Assignment and current membership are checked in the feature transaction.

Review assignment excludes the submitter. Findings belong to their reviewer;
submitters can append remediation but cannot resolve someone else's finding.
Owner/admin release authorization additionally requires an actor distinct from
submitter and assigned reviewers. Both proof and evaluation must pass, with
required evidence digests; a passing result of one cannot substitute for the
other. No required evidence may be inferred from a URI or caller success flag.

`POST /v1/governance/releases` records **authorization only**, with an explicit
`executionState: not_executed`. It requires an idempotency key, approved scope and
monitoring policy. Research/paper authorization, retirement and rollback targets
retain the reviewed artifact digest and tenant-owned target lineage. Paper
authorization requires an earlier research authorization. Live is always blocked.
Blocked outcomes also persist; retrying an operation cannot change its input or
turn a blocked outcome into a successful authorization. New requests use new keys.
These are control-plane records, not a deployed environment or running rollback.

Migration 0007 adds append-only requests/events/release authorizations, scoped
foreign keys, one decision per reviewer/request and independent authorization
checks in SQL. Apply migrations in order; do not schema-push over custom
constraints. The route module uses its own short transactions so a rejected
approval or release can retain truthful blocked history without committing an
unrelated mutation.

Remaining gates: integrate authoritative #72/#73 evidence retrieval and restricted
evidence classification; define historical-version rollback against the accepted
run registry; supply an authorized deployment adapter and reconcile confirmed
deployment/retirement/rollback outcomes. No external deployment is invoked here.
The tests inject synthetic trusted observations to exercise the domain transitions;
they do not establish genuine proof, evaluation quality or live release readiness.

## Durable review evidence

Production composition can supply `GovernanceEvidenceServices` to
`createRuntime`. The service resolves the current actor's project and intended
use, dataset snapshot rights, selected manifest and evaluation plan, research
or paper environments, and current policy and monitoring digests. The durable
adapter loads the stored manifest, typed registry version, output receipt,
actual authorized artifact bytes, evaluation plan and latest outcome from the
same tenant transaction. It checks the frozen identity and criteria against
that outcome. The review scope hash binds these observations. Evidence
replacement makes earlier decisions stale while preserving their history.
Revoked access denies both the review and its artifact retrieval.

Independent proof approval requires a trusted verifier outcome for the full
workload and distinct, stored bytes bound to the same admitted attempt. The
genuine v2 numeric-only verifier cannot satisfy this requirement. The operator
must supply the independently authorized proof source to enable approval.
Missing evidence leaves the release gate blocked. An approved release
authorization still returns `executionState: "not_executed"`.

The PostgreSQL tests use an explicitly seeded independent proof receipt and
trusted fixture outcome to exercise the approval path. They also exercise
numeric-only evidence, an independent proof failure, missing evaluation,
policy revocation, reviewer separation, stale evidence and immutable
decision history. No deployment is performed.

### Rollback to an approved historical artifact

Use the original target artifact's `reviewId` and a successful promotion
authorization for that same review and environment as `targetId`. The release
route rechecks the original version, digest, bytes, evidence, current policy
and reviewer memberships. A newer model version can make the original review
stale for promotion while leaving its historical artifact eligible for
rollback. An authorized retirement of the target promotion withdraws that
target. Repeat requests use the original idempotency key and recheck current
eligibility without changing the stored decision.

The response records `executionState: "not_executed"`. Deployment remains a
separate authorized operation requiring an executor and a durable outcome.

### Runtime policy

Set the operator-controlled `GEFI_GOVERNANCE_POLICIES` environment value to
a JSON array of rules. Each rule contains `scope` (tenant and project IDs),
`modelId`, `artifactId`, `intendedUse`, `manifestId`, `experimentId`,
`experimentVersion`, `monitoringPolicyDigest` and allowed `environments`.
The API loads this configuration at startup. Replace it and restart the
runtime to change an operator rule. Project grants and PostgreSQL dataset
rights are rechecked on each request.

The stock runtime resolves evaluation observations from the admitted
manifest, model version, evidence row and verified receipt. Full-workload
proof requires an independent accepted-proof service through the existing
governance service interface. The stock runtime reports blocked proof while
that interface is unconfigured. Release execution requires a separately
authorized executor and a durable outcome.
