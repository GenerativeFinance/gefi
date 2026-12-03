Persist tenant-scoped review requests bound to exact artifact/model/data/policy/evidence identities. Enforce assigned independent reviewers, immutable findings/remediation/decisions, stale-approval invalidation and separately authorized research/paper/rollback/retirement records.

Refs #83. Base: `codex/s01/76-durable-acceptance`. Session 02 retains #72/#73 contracts; this internal adapter defaults to blocked. Release records explicitly say `not_executed`; no deployment is invoked.

Validation: API/dependency types passed; 204 actual unit/schema tests and 73 actual PostgreSQL tests passed, including scoped artifact bytes/digest, independent repositories, separate proof/evaluation failure, membership removal, stale bindings, SQL authorization checks and four restored-state comparisons. Positive evidence observations are synthetic fixtures. See platform/docs/evidence/issue-83.md.

Required integration: authoritative run/evidence retrieval and approved runtime deployment/reconciliation. No issue closure.
