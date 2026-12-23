# Synthetic tabletop: `GOOGLE_OAUTH_CLIENT_SECRET` leaked in a CI log

> **This is a SYNTHETIC desk rehearsal by an AI session, not a tabletop exercise.** No human took part, nobody was notified, and no system was touched. It does **not** satisfy #1282's tabletop criterion, which requires a run with people assigned to the roles. It exists to test the runbook's wording and to list the gaps a real tabletop should probe.

- **Date:** 14 December 2026
- **Runbook version:** `platform/docs/operations/incident-response.md`, as committed on this branch
- **Participants:** none. One AI session (S04) read every role in turn. No real person, contact or channel was used.

## Scenario

A CI job prints the Pages environment, and the job log shows the value of `GOOGLE_OAUTH_CLIENT_SECRET`. A contributor notices it two hours later.

## Walk-through (simulated times relative to discovery)

| T+ | Role | Runbook step | Observation |
|---|---|---|---|
| 0:00 | Incident lead | Open the incident record | **Gap 1:** no incident channel or private-record location is named. |
| 0:05 | Incident lead | Severity | SEV1 (production sign-in credential). The runbook was clear. |
| 0:10 | Technical responder | Preserve evidence: download the log | **Gap 2:** deleting a log also deletes the evidence, and the runbook does not say which comes first. Proposed: download, record the hash, then delete. |
| 0:15 | Technical responder | Read the inventory row | The rotation effect (all sessions end) was found at once. |
| 0:20 | Technical responder | Rotate at Google and Pages | **Gap 3:** this depends on the Google Cloud console and the Pages project. The runbook does not say who holds that access, and no named operator exists. |
| 0:30 | Technical responder | Review access logs | **Gap 4:** no session or sign-in log can show whether a forged session was used, because sessions are stateless encrypted cookies (#1273). |
| 0:40 | Communications | Tell users their session ended | **Gap 5:** there is no user contact channel, and no approved message template. |
| 0:55 | Owner and legal | Disclosure decision | Simulated only. **Gap 6:** no acknowledgement target or monitored contact is confirmed (#1282). |

## Gaps and proposed follow-ups

These follow-up issues are **proposed, not created**. Creating issues needs the owner's go-ahead under the S04 brief.

| Gap | Proposed follow-up | Related |
|---|---|---|
| 1. No incident channel or record location | Owner names one | #1282 |
| 2. Order of evidence capture and log deletion | Runbook amendment (small) | #1282 |
| 3. No named holder of Google, Pages and database access | Operator access list | #1283 |
| 4. No server-side session record for forensics | Server-side sessions and revocation | #1273 |
| 5. No user notice channel or template | Communications template | owner |
| 6. No monitored contact or acknowledgement target | Owner names them; `security.txt` stays unpublished | #1282 |
