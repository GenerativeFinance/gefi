# P0 security gate review: <YYYY-MM-DD>

Template for #1287. Copy it to `<YYYY-MM-DD>-p0.md` at the review, and commit the machine-readable record next
to it as `<YYYY-MM-DD>-p0.json` (schema `gefi.p0-gate-review/v1`). The decision below must equal
`assessGateReview(record, <review date>).decision`. If they differ, the record is wrong. The decision never
overrides the check.

## Decision

- **Decision:** no-go | go *(go only if `assessGateReview` returns `go`, with no reasons)*
- **Review date:**
- **Production refusal:** unchanged. A "go" lifts nothing by itself. A later PR must cite this file through the #1271 guard.

## Candidate

The candidate comes from the #1284 staging deployment.

| Field | Value |
|---|---|
| Source commit (40 hex) | |
| Release manifest digest (`gefi.image-release-manifest/v1`) | |
| API image | `…@sha256:` |
| Quant image | `…@sha256:` |
| Verifier image | `…@sha256:` |
| Web | |
| Non-secret configuration SHA-256 | |
| Migration manifest digest | |
| Deployed-readback record (component readback, PR #1314) | |

## Rows

Results use `not_run`, `blocked`, `failed`, `passed` or `inconclusive`.

- A row is `passed` only when its evidence names the candidate commit above.
- Every row that is not `passed` needs a reason.
- An inconclusive result stays inconclusive.

| # | Row id | Research P0 gate | Owner issues | Evidence (links on the candidate) | Result | Reason (if not passed) | Checked at |
|---|---|---|---|---|---|---|---|
| 1 | identity | Verified OIDC, MFA, session and CSRF design | #1272, #1273, #1205, #1231 | | | | |
| 2 | tenant_isolation | Tenant isolation for every resource family | #1274 | | | | |
| 3 | durable_postgres | Durable PostgreSQL with migration and restore evidence | #59, #1216 | | | | |
| 4 | encryption_secrets | Encryption and secrets management | #1282, #1256 | | | | |
| 5 | data_classification | Data classification, retention and deletion | #1253 | | | | |
| 6 | provider_agreements | Provider and subprocessor agreements | #1254, #1257 | | | | |
| 7 | threat_model_incident | Threat model and incident response | #1281, #1282 | | | | |
| 8 | scanning_sbom | Dependency and image scanning, SBOM | #1286, #966 | | | | |
| 9 | audit_operator_access | Audit integrity, restricted operator access | #1275, #1258 | | | | |
| 10 | backup_restore_dr | Backup restore and DR exercise | #1285 | | | | |
| 11 | external_test | External test of identity and tenant isolation | #1258, #1287 | | | | |

## Scan results (#966 lanes, #1286)

| Lane or scan | Run URL on the candidate commit | Attempt | Result |
|---|---|---|---|
| Python advisory audit (#966 comment) | | | |
| Rust advisory audit (#966 comment) | | | |
| Secret scanning (#966 comment) | | | |
| Image scan per digest (#1286) | | | |
| SBOM per digest (#1286) | | | |

If #966's owner declined the lanes, link the reply here. Row 8 then reads as not `passed`.

## External test summary

The full report may stay private.

- **Tester (as #1258 records it):**
- **Dates:**
- **Scope:** sign-in, sessions, issuer and MFA checks, revocation; tenant isolation across web, API and database.
- **Findings by severity:**

| Finding | Severity | Disposition (fixed / accepted) | Fix link, or owner role and expiry |
|---|---|---|---|

## Approvers

List roles only. Both rows are required (#1258 decision 7), and the reviewer's row links their written findings.

| Role | Decision (go / no-go) | Date | Written findings |
|---|---|---|---|
| founder | | | |
| external security reviewer | | | |

## Conditions (go only)

- **Data classes allowed (#1257):**
- **Re-review triggers:** a new P0 finding; a change of identity provider, host, region or secret store; an expired finding acceptance; a failed restore check (#1285).

## After the decision

- **On no-go:** file each row that is not `passed` as an issue, link it from #1250, and record "no-go" on the tracker. Partners stay on synthetic, fictional or public-source data (#1257).
- **On go:** change no code here. Name the follow-up PR that cites this record.
