# Session 01 scoped governance returned evidence

Tested implementation: `851acc3969b288323cc66ee806e22eddc7e3a97d`.
Base: `dfac03488f7b25324248b166ea1cb9e4cf81b334` (#76).

API/dependency typechecks passed; **204 actual unit/schema tests passed**;
**73 actual PostgreSQL tests passed**, including 15 new governance cases and a
fourth restored-state comparison. All 8 migration hashes are retained in the log.

Governance cases cover independent review and research/paper/rollback/retirement
authorization records, self-review and forged input rejection, cross-tenant
artifact rejection, scoped reviewer artifact retrieval with an actual matching
byte digest, unrelated-resource/support denial, separate proof/evaluation failure,
unavailable evidence adapter, findings/remediation ownership, immutable decisions,
model/dataset/policy/evidence staleness, removed reviewer membership, concurrent
idempotent authorization through two repositories, live/missing-target/operator
denial, SQL rejection of an unreviewed release, immutable history and restore.

The database, identity adapter fixtures, artifact bytes and HTTP checks run
locally. Trusted evidence observations are **synthetic fixtures**, not genuine
proof/evaluation results. Release records explicitly say `not_executed`; no runtime
deployment, rollback, external reviewer provisioning or production promotion ran.
The default server adapter blocks approval because #72/#73 integration is absent.
No crypto service, finance engine, frontend or shared result schema was changed.

[Types](issue-83-types.txt) · [Full suite](issue-83-unit.txt) ·
[PostgreSQL/recovery/restore](issue-83-postgres.txt) ·
[Scope and remaining gates](../scoped-governance.md).

Refs #83. This is the review/authorization transition slice; actual evidence and
deployment execution gates remain open, and the issue is not closed.
