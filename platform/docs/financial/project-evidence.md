# Authorized project and evidence reads

The workspace's same-origin `GET /api/workspace/access` forwards the inbound
user bearer to `GET /v1/auth/me` and `GET /v1/projects`. Both API reads use
`Cache-Control: private, no-store`. Send the credential as an Authorization
header through the trusted browser session relay. The proxy does not issue a
credential or convert cookies into one.

`GET /v1/projects` returns the configured organization and its current grants:

```json
{"organizationId":"00000000-0000-4000-8000-000000000010","projectIds":["project-a"]}
```

Membership, role and grant reads for discovery run in the same tenant
transaction. Project selection and organization or role fields supplied by
callers cannot grant access. Projects with expired, revoked or empty grants,
and archived projects, are omitted. A member with no eligible projects receives
`200` and an empty `projectIds` array. Individual resources still require
their own permission. Discovery uses PostgreSQL and works with the cash producer
disabled.

Missing, invalid, expired or revoked credentials return
`401 {"error":"unauthorized"}`. A missing current membership or a role that
cannot use the workspace returns `403`. The workspace clears private context
when the proxy conveys the denial. Verifier outages fail with `503`.
The Node runtime remains loopback-bound. Deployment requires the trusted
identity socket and a provisioned organization, the browser session relay,
and the matching migration history through 0017. Apply the read-only journal
grants described in [Persistence](../persistence.md) when using a separate
database role.

| Request under `/v1/projects/:projectId` | Purpose |
| --- | --- |
| `GET /runs/:runId` | Manifest source, model version, requested assurance and linked attempts |
| `GET /attempts/:attemptId` | Attempt, receipts and the observed evidence ID, status, reason and `refusedAt` when authorized |
| `GET /receipts/:receiptId` | Immutable receipt metadata |
| `GET /receipts/:receiptId/artifact` | Authorized exact bytes with digest and size verification |
| `GET /experiments/:experimentId` | Versioned outcomes across attempts, oldest first |
| `GET /experiments/:experimentId?limit=&after=` | The same outcomes in pages of 1 to 100, newest first. `after` is the `next` of the page before; a result of another experiment or project is not found |
| `GET /evidence/:resultId` | Scoped stored evidence |
| `GET /evidence/:resultId/publication` | Approved publication projection |

A blocked attempt is a successful metadata read. For example, an attempt
can have `"receipts":[]` and
`"evidence":{"id":"…","status":"blocked"}`. Execution status comes from the
stored observation. Receipt metadata can outlive permission to retrieve its
bytes. The artifact route checks current policy before and after the
storage read, including the original cash policy when applicable.
Cash-run audit events remain in the durable audit log. Use the project-scoped
run and evidence reads for that activity. The organization audit endpoint
omits cash-run events.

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
