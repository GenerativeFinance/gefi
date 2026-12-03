# Authorized project and evidence reads

Use the canonical user bearer and the same-origin control proxy. Project IDs
come from `GET /v1/projects` in the configured organization. A read always
resolves current membership and project grants from PostgreSQL.

| Request under `/v1/projects/:projectId` | Purpose |
| --- | --- |
| `GET /runs/:runId` | Manifest source, model version, requested assurance and linked attempts |
| `GET /attempts/:attemptId` | Attempt, receipts and the observed evidence ID and status when authorized |
| `GET /receipts/:receiptId` | Immutable receipt metadata |
| `GET /receipts/:receiptId/artifact` | Authorized exact bytes with digest and size verification |
| `GET /experiments/:experimentId` | Versioned outcomes across attempts |
| `GET /evidence/:resultId` | Scoped stored evidence |
| `GET /evidence/:resultId/publication` | Approved publication projection |

A blocked attempt is a successful metadata read. For example, an attempt
can have `"receipts":[]` and
`"evidence":{"id":"…","status":"blocked"}`. Execution status comes from the
stored observation. Receipt metadata can outlive permission to retrieve its
bytes. The artifact route checks current policy before and after the
storage read, including the original cash policy when applicable.

An expired credential returns `401 {"error":"unauthorized"}`. Revoked project
access or an unknown project/evidence combination returns
`404 {"error":"not_found"}`. A revoked artifact use returns
`403 {"error":"artifact_use_denied"}`. A receipt with no configured stored
bytes returns `503 {"error":"artifact_bytes_unavailable"}`. An integrity
failure returns `503 {"error":"evidence_integrity_unavailable"}`.

Publication requires the dedicated project permission and current
redistribution rights on the bound data snapshots. The projection returns
execution and assurance statuses, attempt and evidence IDs, and the source
revision. It omits model parameters, metrics, diagnostics, private artifact
references, and raw inputs. The public write surface accepts no submitted
observations; trusted ingestion still validates plans, measured outcomes and
attempt-bound receipts.
