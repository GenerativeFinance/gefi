# P0 rows: closure handoff to #93 and #1250

This is the state on 14 December 2026, at `main` `7ea8ec55`. It comes from the committed packet
`packet-2026-12-14-no-candidate.json`.

- **Decision:** no-go. Any unmet P0 row keeps it that way.
- **Not a review:** no review has been held and no candidate exists.

The table shows what each row needs before it can read `passed` on a candidate. "Who" names the role or issue
that must act. Nothing here closes a row.

| Row | Result now | What closes it (evidence on the candidate commit) | Who |
|---|---|---|---|
| identity | blocked | #1272 OIDC and session design and #1273 MFA merged. #1231 identity regression tests pass on the candidate. The API rejects a token without MFA. The `Origin` refusal from #1205 is still covered. | Engineering, then the external tester (row 11) |
| tenant_isolation | blocked | #1274 tenant isolation for every resource family, including the 72-route matrix, passes on the candidate. | Engineering, then the external tester |
| durable_postgres | not_run | Migrations at head on staging, using the #1284 execution card. A restore check passes on the staged database, via PR #1303's `runRestoreCheck` against a real backup. #1216 suites are green on the candidate. | Operator with deployment authorization (#1284), plus #1216 |
| encryption_secrets | blocked | ADR-0002 (#1256) fixes the host and secret store. #1282 secrets inventory and rotation are recorded. Staging IaC (#1283) shows PostgreSQL TLS and encryption at rest. | Owner (#1256), then #1282 and #1283 |
| data_classification | blocked | #1253 classification, retention and deletion are merged and tested. | #1253 owner |
| provider_agreements | blocked | A contracting entity exists (#1254). Model-provider classes are decided (#1257). Signed agreements are recorded; a summary is enough. There is no plan issue for agreements yet; one should be filed on #1250. | Owner and legal |
| threat_model_incident | blocked | The #1281 register is merged with P0 rows. The #1282 incident-response plan is merged. The threat model replaces the Workers control plane with the ADR-0002 runtime. | Engineering, then owner review |
| scanning_sbom | not_run | Image scans and CycloneDX SBOMs exist for each candidate image digest (#1286). The #966 Python and Rust advisory and secret-scanning lanes are merged and green on the candidate. The scan wiring order is #1159, then #970, then #1286. | S02 (central CI), #966 owner |
| audit_operator_access | blocked | The #1275 audit-chain verifier is merged. The restore check calls it; on PR #1303 it is `blocked` until then. A break-glass holder is named (#1258 decision 8). Operator access is time-limited and audited (#1283). | #1275, owner (#1258), operator |
| backup_restore_dr | not_run | An authorized staging restore check passes. An authorized DR exercise follows `platform/docs/operations/backup-restore.md` (PR #1303) and records measured RPO and RTO. The 15-minute RPO and 4-hour RTO stay hypotheses (#1281) until measured. | Operator with authorization, owner |
| external_test | not_run | The owner picks the tester (#1258 decision 9, by month 4). The tester covers identity and tenant isolation on the candidate. Every finding is fixed (with a link) or accepted (with an owner and an expiry). | Owner; independent external tester |

## For #93

#93 keeps release promotion. Production refusal stays in place. A "go" in a future record enables only a
separate PR that cites it through #1271. It does not promote, deploy or accept customer data by itself.

## For #1250

- **Approvers.** Record #1258 decisions 7, 8 and 9: approvers, break-glass holder and external test. Answers are due by 29 December 2026. If there is no answer, record "default applied, not decided" with the date.
- **Agreements row.** File the missing plan issue for the provider and subprocessor agreements row.
- **On no-go at the review.** Link the issue filed for each unmet row.
