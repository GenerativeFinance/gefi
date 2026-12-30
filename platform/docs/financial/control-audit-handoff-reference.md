# Control, audit export and handoff reference

Offline reference for [#1555](https://github.com/GenerativeFinance/gefi/issues/1555), [#1557](https://github.com/GenerativeFinance/gefi/issues/1557) and [#1558](https://github.com/GenerativeFinance/gefi/issues/1558). The control register, the audit export and the questions are also stored and served, as described at the end. Every record in the tests is fictional.

The code is `control-register.ts`, `audit-export.ts` and `project-handoffs.ts` in `platform/packages/schemas/src/domain/`.

## Controls

- An obligation is scoped to an entity, activity, region and version. Its applicability is in scope, excluded or unknown. The first two need a rationale, a reviewer and a next review date.
- Missing, expired or untested evidence leaves a control unresolved. An approved exception is shown as an exception, never as support.
- A failed test opens a case: contain, remediate, retest, close. The owner cannot retest or close it. A policy revision reopens it and keeps the history.
- The matrix reports recorded judgements. It does not decide which law applies, and it is not a certification.

## Audit export

- The rows are fixed when the export is made. Later events, including the record of the export itself, are not in it.
- An export is `full_history` only when nothing was left out. Otherwise it is an `authorized_subset`, and it carries no source sequence numbers. Those would show how many events were withheld.
- Rows carry no payload, person or raw subject identifier.
- `verifyExport` finds removed, reordered, altered and truncated rows with only the manifest digest noted at issue. It does not check the source chain. The tenant audit writer of #1275 does that.
- A gap in the source refuses the export. A failed destination stops with its position and reasons.

## Handoffs

- A question belongs to one exact artifact revision. A comment never resolves it. Only its assignee can, with evidence, and never the person who asked.
- A material question blocks approval. After the artifact changes, it must be carried forward and resolved again.
- An inbox holds no question text or values. Losing a role or project removes the items and their count.

## Not done

- No notification or monitoring connection. `pushExport` runs only against a local test sink, because no destination is approved.
- Caller-supplied times, grants and memberships are trusted in the reference. The stored services supply their own.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/control-register.test.ts src/domain/audit-export.test.ts src/domain/project-handoffs.test.ts
```

## Stored control register (#1555)

`apps/api/src/control-records.ts` keeps one append-only history per project in `domain_control_records` (migration `0068_control_records`), served by `control-routes.ts`. A real register needs the reviewed activity and territory scope of #1254.

- **Applicability:** a writer may list an obligation as unknown. Only a reviewer may call it in scope or excluded, under their own name.
- **Independence:** nobody who ever owned a control tests it, approves its exception, or retests or closes its case. The database repeats this rule.
- **Failed test:** it opens a case with materiality, an owner and a deadline in the same record.
- **Policy or control change:** the test and exception end, and the latest case reopens. The register can still be read as it stood on an earlier day.
- **Restricted auditor:** sees only the entities in a current grant. A person who can read the project but has no grant sees nothing. Ending the grant also ends access to earlier days.
- **Evidence request:** a writer or a reviewer asks someone who can record evidence for one document by a day (migration `0083_evidence_requests`). Evidence put on file later answers it, if it is still valid that day. Taking that evidence back opens the request again. If the person asked loses access, the page says so. Nobody is notified.
- **Evidence index:** every document in the order it was collected, including what was taken back and why.
- **File:** each reader can save what they may see now or could be shown for an earlier day. It says whether it is a part, and making it is on the audit record.
- **Deletion:** the operator role can clear content. Digests, people and times stay.

`scripts/test-control-records.sh` runs the tests as the restricted application role, restarts PostgreSQL and reads the register back.

## Stored audit export (#1557)

`apps/api/src/audit-exports.ts` serves exports at `/v1/audit-exports`. Its table is in migration `0070_audit_exports`.

| Request | Who |
| --- | --- |
| `POST /grants`, `POST /grants/:grantId/revocation` | an owner or admin, never for themselves; at most 90 days |
| `POST /protections` | an owner or admin; keeps every event about one record out, for example under a hold |
| `POST /v1/audit-exports` | the auditor named in a current grant; fixes the filter, the last event and the manifest digest |
| `POST /:exportId/pages` | the same auditor; the grant is checked again at every page |
| `GET /v1/audit-exports` | administrators see everything; an auditor sees their own |

- No exported row is stored. Each page is computed again from the audit chain and must give the frozen manifest digest. A missing, changed or reordered source event returns `audit_export_source_changed` instead of a different page.
- A grant can be limited to one project. An event belongs to it when the event says so, when its subject is the project, or when its subject is stored with it. If these disagree, the event is left out. The matching events are fixed with the export, because a subject can be deleted later. The manifest names the project by the same reference as the rows, not by its identifier.
- Protecting a record closes the exports that already contain it, until it is released.
- Every page and refused attempt is an audit event with its outcome. It holds no content.
- An auditor continues from the last `next` value they confirmed. The same page can be read again.

Limits:

- Stored events have no role or result. The role is the actor's membership when the export was frozen, not when the event happened. The result is the event's own `outcome` or `decision`, otherwise `recorded`.
- An export of one project leaves out members, sign-ins, billing and every other event that belongs to no single project.
- Events from before the audit chain are not exported. The chain's seal counts them, and only `gefi.audit-chain/v1` checks that count.
- Removing events from the end of the chain is found for an existing export, not when a new one is made.
- There is no read-only auditor role. Any member can hold a grant.

`scripts/test-audit-exports.sh` runs the tests as the restricted application role, restarts PostgreSQL and reads an export back.

## Stored questions (#1558)

Questions about a report are kept with the report ([institutional-reports.md](institutional-reports.md)). `apps/api/src/project-questions.ts` keeps the ones about a cash result or a funding application in `domain_project_questions` (migration `0086_project_questions`), served by `question-routes.ts` at `/v1/questions` and `/v1/projects/:projectId/questions/…`. People use them on `/reviews/cash` and `/funding/applications`.

- **Version:** a question names one exact cash result, or one saved version of an application. It can point at one amount or assumption. After a correction the page shows the amount as it was asked and as it is now.
- **Approval:** while an important question is open, nobody can approve that result or application. For an application it also stops the export file, even after an approval. A question asked after a cash result was approved does not undo the approval.
- **Answer:** only the person asked can answer, with a reason and the digest of a document, and never the person who asked. The database repeats this rule. An answer approves nothing.
- **New version:** the question has to be asked again of the new version and answered there.
- **Who sees it:** everyone who may read a cash result also sees its questions. Questions about an application are for people who prepare or review in that project.
- **Lost permission:** when the data behind the amounts may no longer be used, question text, comments and amounts are withheld. Who asked, who answers and the dates stay.
- **List:** each person sees what waits for them, without question text or amounts. It is on the page only. GeFi sends no message.
- **Deletion:** the operator role can clear content. After that the object can no longer be approved, because what was asked cannot be checked.

`scripts/test-institutional-reports.sh` runs the tests with real cash runs. `apps/web/scripts/project-questions-browser-check.mjs` runs the journey in a browser. CI has no fixture for that check yet.
