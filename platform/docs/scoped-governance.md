# Scoped governance transition slice — #83

Review requests bind an owned, immutable JSON artifact and its model version,
intended use, trusted manifest/dataset/policy identities, required proof and
evaluation evidence, and monitoring policy. The server-side `GovernanceAdapter`
supplies observations. An API caller cannot submit evidence or approval flags.
Without runtime configuration, evidence and release approval remain unavailable.

Routes under `/v1/governance` persist requests, assigned reviewer findings,
submitter remediation, reviewer resolution, independent decisions and release
authorization history. Requests and events are immutable; a reviewer cannot replace
their recorded decision. A new request is needed for changed scope. GET derives
the currently effective state from the exact binding, current memberships,
unresolved findings and independent proof/evaluation outcomes. Earlier decisions
remain visible when a model, dataset, policy or required evidence changes, but
become stale and cannot authorize a release.

Migration `0028_governance_decision_binding` requires each newly recorded
decision to name the submitted scope and an assigned independent reviewer.
Release writes also require the exact scope approvals and the submitted
monitoring policy; promotion and retirement require the reviewed model version
to still be current. Historical rollback is evaluated by the API against the
original review and the current policy, evidence and target. Retained decision
events with an invalid scope binding stay in audit history and carry no approval.
If such an event occupies a reviewer's decision slot, submit a new review.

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

Migration `0024_release_executions` adds append-only dispatch and outcome records.
The configured executor must return the same execution ID, action, environment
and artifact digest it received. An interrupted dispatch retains
`outcome_unknown`. Migration `0025_grounded_records` adds grounded draft and
review history and follows release executions in the journal.

## Durable review evidence

Set `GEFI_GOVERNANCE_POLICIES` on the authenticated PostgreSQL API to a JSON
array of operator-selected policies. Each entry has `scope` (tenant and project),
`modelId`, `artifactId`, `intendedUse`, `manifestId`, `experimentId`,
`experimentVersion`, `monitoringPolicyDigest`, and `environments` drawn from
`research` and `paper`. The API requires current project model/evidence grants
and source rights for evaluation and aggregate metrics. The durable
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
The configured evidence reader has no full-workload verifier or deployment
service credentials. It leaves proof blocked. An approved release
authorization still returns `executionState: "not_executed"` until an authorized
executor records an outcome.

After a model advances, use the original review and its promotion authorization
as `targetId` for rollback in that promotion's environment. The API rechecks the
reviewed version and actual artifact digest, current policy and evidence,
reviewer eligibility, and whether retirement has already been authorized.
The review stays stale for new promotion. Historical rollback execution
requires a completed outcome on the target promotion. The executor uses that
previously confirmed promotion as its recovery target.

The PostgreSQL tests use an explicitly seeded independent proof receipt and
trusted fixture outcome to exercise the approval path. They also exercise
numeric-only evidence, an independent proof failure, missing evaluation,
policy revocation, reviewer separation, stale evidence and immutable
decision history. No deployment is performed.
