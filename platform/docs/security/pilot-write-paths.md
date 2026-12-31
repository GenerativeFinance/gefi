# Write paths and the venture pilot

This page lists every route of the API that can write. It shows what a request may carry, who may send it, whether staging asks for the synthetic-data notice first, and a proposal for the pilot (#2331).

**The proposal is not in force.** The owner has to review it first. Nothing at run time reads it.

The page is generated from `apps/api/src/pilot-write-paths.ts`. To update it, run `pnpm --filter @gefi/api exec vitest run src/pilot-write-paths.test.ts -u`. A new write route without a row fails that test.

## What staging does today

- **The notice covers 16 of 165 write routes.** These are the routes whose names say that they start a run. Two routes of My workspace carry the notice in the request instead, and that workspace is off.
- **A file can be uploaded without the notice.** The API checks permission, source right, size and SHA-256. It does not check that the file is synthetic.
- **Of the routes without the notice, 26 accept amounts, 2 accept a file and 67 accept free text.**
- **Pages outside the pilot only leave the menu.** They still open by address, with the label "Prototype". The browser relay forwards any `/v1` route, so the API alone decides.
- **A person can accept the notice and still type real figures.** No check here can tell whether a number is real. Someone has to supervise free entry.

## The proposal

| Rule | Meaning | Routes |
|---|---|---|
| always | Signs in, ends, withdraws, removes or puts on hold. A notice must never stop these | 25 |
| after the notice | The same check as for a run today | 32 |
| listed synthetic files only | The declared SHA-256 must be on a reviewed list. The API checks it before it takes the first byte, for each part and at completion | 4 |
| not in this pilot | Refused in staging, before anything is written | 104 |

The proposal follows the pilot's path: sign in, open a project, run GF-M32 and GF-M38, have another person review the result, export the evidence, and leave.

## Questions for the owner

1. Is this the right path, and should anything marked "not in this pilot" stay available?
2. Who reviews the list of synthetic files, and may a partner bring a fictional file of their own?
3. Should names and free text also wait for the notice, as proposed?

## Every write route

### Sign-in and the notice

Verified identity. A session belongs to one person and ends on sign-out, removal or expiry.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/browser-sessions` | choices only | every member | no | always |
| `POST /v1/browser-sessions/current/acknowledgements` | choices only | every member | no | always |
| `POST /v1/browser-sessions/current/revocations` | choices only | every member | no | always |
| `POST /v1/users/:userId/browser-sessions/revocations` | choices only | owner, admin | no | always |

### Members and access

Owner or administrator, except that an invited person accepts their own invitation. Another person decides a temporary permission.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/invitations` | a named person | owner, admin | no | after the notice |
| `POST /v1/invitations/acceptances` | choices only | the invited person | no | always |
| `POST /v1/invitations/:invitationId/revocations` | choices only | owner, admin | no | always |
| `PUT /v1/members/:userId` | choices only | owner, admin | no | after the notice |
| `POST /v1/members/:userId/removal` | choices only | owner, admin | no | always |
| `PUT /v1/projects/:projectId/grants/:userId` | choices only | owner, admin | no | after the notice |
| `POST /v1/projects/:projectId/grants/:userId/revocations` | choices only | owner, admin | no | always |
| `POST /v1/access-reviews` | choices only | owner, admin | no | after the notice |
| `POST /v1/access-changes` | choices only | owner, admin | no | after the notice |
| `POST /v1/access-changes/trials` | choices only | owner, admin | no | after the notice |
| `POST /v1/access-elevations` | free text | owner, admin | no | not in this pilot |
| `POST /v1/access-elevations/:elevationId/decisions` | free text | owner, admin | no | not in this pilot |
| `POST /v1/access-elevations/:elevationId/end` | choices only | owner, admin | no | always |

### Projects, models and scenarios

Project grant with the needed permission. Names and descriptions are free text.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/organizations` | free text | nobody | no | not in this pilot |
| `POST /v1/projects` | free text | owner, admin | no | after the notice |
| `PUT /v1/projects/:projectId/name` | free text | owner, admin | no | after the notice |
| `POST /v1/projects/:projectId/archive` | choices only | owner, admin | no | always |
| `POST /v1/models` | free text | owner, admin, analyst, developer | no | after the notice |
| `POST /v1/models/:modelId/scenarios` | free text | owner, admin, analyst, developer | no | after the notice |

### Calculations and replays

Project permission and the notice. The first two routes also need an approved model version.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/model-registry/:versionId/runs` | amounts | owner, admin, analyst, developer | yes | after the notice |
| `POST /v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays` | choices only | every member except regulator, viewer, support | yes | after the notice |
| `POST /v1/projects/:projectId/scenario-comparisons` | amounts | owner, admin, analyst, developer | no | after the notice |
| `POST /v1/projects/:projectId/scenario-comparisons/:comparisonId/revisions` | amounts | owner, admin, analyst, developer | no | after the notice |
| `POST /v1/projects/:projectId/scenario-comparisons/:comparisonId/resumptions` | choices only | owner, admin, analyst, developer | yes | after the notice |
| `POST /v1/financial/cash-runs` | amounts | owner, admin, analyst, developer | yes | after the notice |
| `POST /v1/financial/cash-runs/:id/replays` | choices only | owner, admin, analyst, developer | yes | after the notice |
| `POST /v1/models/:modelId/calculations` | amounts | owner, admin, analyst, developer | yes | not in this pilot |
| `POST /v1/models/:modelId/validations` | amounts | owner, admin, analyst, developer | yes | not in this pilot |

### Uploaded files

Permission to write datasets, authority for the provider, a source right for the stated purpose, and the declared size and SHA-256. A second person admits the file. Nothing asks for the notice or checks that the file is synthetic.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/dataset-uploads` | free text | every member except support | no | listed synthetic files only |
| `POST /v1/projects/:projectId/dataset-uploads/:uploadId/parts/:number` | file | every member except support | no | listed synthetic files only |
| `POST /v1/projects/:projectId/dataset-uploads/:uploadId/completion` | choices only | every member except support | no | listed synthetic files only |
| `POST /v1/projects/:projectId/dataset-uploads/:uploadId/checks` | amounts | every member except support | no | listed synthetic files only |
| `POST /v1/projects/:projectId/dataset-uploads/:uploadId/reviews` | free text | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/dataset-uploads/:uploadId/withdrawal` | free text | every member except support | no | always |
| `POST /v1/projects/:projectId/dataset-uploads/expirations` | choices only | every member except support | no | always |
| `POST /v1/projects/:projectId/dated-views` | free text | every member except support | no | not in this pilot |

### Data sets and their use in a cash model

Permission to write datasets or model versions. A second person allows a file for a cash model, and the decision names the digest that they read.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/dataset-setup/datasets` | free text | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/dataset-setup/datasets/:datasetId/terms` | choices only | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/dataset-setup/senders` | choices only | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/cash-data/requests` | free text | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/cash-data/requests/:changeId/decisions` | free text | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/cash-data/policies/:policyId/end` | free text | every member except support | no | always |

### Reviews of a result

The reviewer is another person, and the decision names the digest that they read.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/evidence-reviews` | free text | owner, admin, analyst, developer | no | after the notice |
| `POST /v1/projects/:projectId/evidence-reviews/:reviewId/decisions` | free text | every member except support | no | after the notice |
| `POST /v1/financial/cash-runs/:id/reviews` | free text | owner, admin, analyst, developer | no | after the notice |
| `POST /v1/financial/cash-runs/:id/reviews/:reviewId/decisions` | free text | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/questions/:kind/:subjectId` | free text | every member except support | no | after the notice |

### Model versions and their evidence

Owner or administrator with the needed project permission. A bundle is accepted only if every identity in it can be derived again from its bytes and from the code of this deployment.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/model-registry/:versionId` | choices only | owner, admin | no | after the notice |
| `POST /v1/projects/:projectId/model-registry/:versionId/activations` | free text | owner, admin | no | after the notice |
| `POST /v1/projects/:projectId/model-registry/:versionId/activations/:activationId/revocations` | free text | owner, admin | no | always |
| `POST /v1/projects/:projectId/model-evidence/admission-bundles` | file | owner, admin | no | after the notice |

### Approved uses of a model

Project permission. The validator is another person than the developer, and an issued result names the use it was approved for. Only a validation asks for the notice, because of its name.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/model-uses` | free text | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/thresholds` | amounts | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/:id/observations` | amounts | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/:id/validations` | free text | every member except regulator, viewer, support | yes | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/:id/suspensions` | free text | owner, admin, analyst, developer | no | always |
| `POST /v1/projects/:projectId/model-uses/:id/remediations` | free text | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/:id/reinstatements` | free text | every member except regulator, viewer, support | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/:id/dissents` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/:id/releases` | free text | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/releases/:id/issue` | choices only | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/model-uses/:id/presentations` | free text | every member except support | no | not in this pilot |

### Tool requests

Project grant. A change to a model waits for another person. Asking a tool needs the notice, and deciding or applying a change does not. An agent's call runs the tool's own route as the signed-in person, so that route asks for the notice.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/mcp` | amounts | every member | no | not in this pilot |
| `POST /v1/ai/tools/:tool` | amounts | owner, admin, analyst, developer | yes | not in this pilot |
| `POST /v1/ai/tools/project_cash` | amounts | owner, admin, analyst, developer | yes | not in this pilot |
| `POST /v1/ai/changes/:changeId/:action` | free text | owner, admin, analyst, developer | no | not in this pilot |

### Backtests

Project permission. Another person reviews a study version. A preview stores nothing.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/backtests/previews` | amounts | owner, admin, analyst, developer | yes | not in this pilot |
| `POST /v1/projects/:projectId/backtests/comparisons` | choices only | every member except support | yes | not in this pilot |
| `POST /v1/projects/:projectId/backtests/studies/:studyId/versions` | amounts | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/backtests/studies/:studyId/versions/:version/reviews` | free text | every member except regulator, viewer, support | no | not in this pilot |
| `POST /v1/projects/:projectId/backtests/studies/:studyId/versions/:version/runs` | choices only | owner, admin, analyst, developer | yes | not in this pilot |

### Generated drafts

Project permission for each step. Starting a draft needs the notice, and revising, reviewing or exporting it does not.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/generative/attempts` | free text | owner, admin, analyst, developer | yes | not in this pilot |
| `POST /v1/generative/drafts/:id/revisions` | free text | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/generative/drafts/:id/reviews` | free text | owner, admin, analyst, reviewer | no | not in this pilot |
| `POST /v1/generative/drafts/:id/exports` | a named person | owner, admin, analyst, developer | no | not in this pilot |

### Institutional reports

Project permission. Another person decides, and a copy names its recipient.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/reports` | free text | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/reports/:reportId/decisions` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/reports/:reportId/questions` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/reports/:reportId/revisions` | free text | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/reports/:reportId/withdrawal` | free text | owner, admin, analyst, developer | no | always |
| `POST /v1/projects/:projectId/reports/:reportId/copies` | a named person | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/reports/:reportId/copies/:copyId/decisions` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/reports/:reportId/copies/:copyId/revocation` | free text | owner, admin, analyst, developer | no | always |
| `POST /v1/projects/:projectId/run-impacts/:runId/holds` | free text | every member except support | no | always |
| `POST /v1/projects/:projectId/run-impacts/:runId/releases` | free text | every member except support | no | after the notice |
| `POST /v1/projects/:projectId/report-schedules` | a named person | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/report-schedules/:scheduleId/versions` | a named person | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/report-schedules/:scheduleId/periods` | choices only | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/report-schedules/:scheduleId/due-periods` | choices only | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/report-schedules/:scheduleId/periods/:period/copies` | choices only | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/report-copies/:copyId/openings` | choices only | every member except support | no | not in this pilot |
| `POST /v1/report-copies/:copyId/acknowledgment` | choices only | every member except support | no | not in this pilot |

### Funding records

Project permission. Amounts, notices, awards and obligations are typed in, and nothing asks for the notice.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/funding/gaps` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/applications` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/applications/:applicationId/notices` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/applications/:applicationId/reviews` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/applications/:applicationId/exports` | choices only | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/applications/:applicationId/withdrawal` | free text | every member except support | no | always |
| `POST /v1/projects/:projectId/funding/applications/:applicationId/submissions` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/applications/:applicationId/obligations` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/applications/:applicationId/obligation-events` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/gaps/:gapId/comparisons` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/grants/facts` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/grants/calls` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/grants/decisions` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/grants/searches` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/awards/terms` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/awards/receipts` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/awards/expenses` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/awards/charges` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/awards/reports` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/awards/reviews` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/awards/copies` | a named person | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/sponsored/offers` | amounts | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/sponsored/work` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/funding/sponsored/amounts` | amounts | every member except support | no | not in this pilot |

### Control register

Project permission and a named scope of entities. Another person tests a control.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/control-register/obligations` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/controls` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/controls/:controlId/evidence` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/controls/:controlId/evidence-withdrawals` | free text | every member except support | no | always |
| `POST /v1/projects/:projectId/control-register/controls/:controlId/tests` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/controls/:controlId/exceptions` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/controls/:controlId/case-steps` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/readers/:userId` | choices only | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/controls/:controlId/requests` | free text | every member except support | no | not in this pilot |
| `POST /v1/projects/:projectId/control-register/controls/:controlId/request-withdrawals` | free text | every member except support | no | always |
| `POST /v1/projects/:projectId/control-register/files` | choices only | every member except support | no | not in this pilot |

### Audit exports

An auditor needs a grant from an administrator, with a period and subjects.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/audit-exports` | choices only | every member except support | no | not in this pilot |
| `POST /v1/audit-exports/grants` | free text | every member except support | no | not in this pilot |
| `POST /v1/audit-exports/grants/:grantId/revocation` | free text | every member except support | no | always |
| `POST /v1/audit-exports/protections` | free text | every member except support | no | not in this pilot |
| `POST /v1/audit-exports/:exportId/pages` | choices only | every member except support | no | not in this pilot |

### Jobs

Project permission. A cancellation is final.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/projects/:projectId/jobs/:jobId/cancellation` | choices only | owner, admin, analyst, developer | no | always |
| `POST /v1/projects/:projectId/jobs/:jobId/observations` | a program's message | owner, admin, developer | no | not in this pilot |

### Spending limits and costs

Owner or administrator for a limit, and a project permission for a job. These routes record amounts and never charge anyone.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `PUT /v1/spending-budgets/:currency` | amounts | owner, admin | no | not in this pilot |
| `POST /v1/projects/:projectId/jobs/:jobId/spending/quotes` | amounts | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/jobs/:jobId/spending/approvals` | amounts | owner, admin | no | not in this pilot |
| `POST /v1/projects/:projectId/jobs/:jobId/spending/costs` | amounts | owner, admin, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/jobs/:jobId/spending/settlement` | choices only | owner, admin, developer | no | not in this pilot |
| `POST /v1/projects/:projectId/jobs/:jobId/spending/invoice-comparisons` | amounts | owner, admin, developer | no | not in this pilot |

### Model approval and release

Named reviewers and a configured deployment identity. Without that configuration the API refuses.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/governance/reviews` | free text | owner, admin, analyst, developer | no | not in this pilot |
| `POST /v1/governance/reviews/:id/decisions` | free text | every member except support | no | not in this pilot |
| `POST /v1/governance/reviews/:id/findings` | free text | every member except support | no | not in this pilot |
| `POST /v1/governance/reviews/:id/remediation` | free text | every member except support | no | not in this pilot |
| `POST /v1/governance/releases` | free text | owner, admin | no | not in this pilot |
| `POST /v1/governance/releases/:id/executions` | a program's message | owner, admin | no | not in this pilot |

### Federated training

Accepts protocol messages of enrolled participants. Aggregation and rounds need the notice, and updates and proofs do not.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/federation/rounds` | a program's message | owner, admin, developer | yes | not in this pilot |
| `POST /v1/federation/rounds/:roundId/updates` | a program's message | an enrolled participant | no | not in this pilot |
| `POST /v1/federation/rounds/:roundId/aggregate` | a program's message | owner, admin, developer | yes | not in this pilot |
| `POST /v1/federation/rounds/:roundId/proofs/verify` | a program's message | owner, admin, developer | no | not in this pilot |

### Billing

Owner or administrator, or the payment provider's signature. Refused unless a provider is configured. The only routes that can reach an outside company.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/billing/checkout` | choices only | owner, admin | no | not in this pilot |
| `POST /v1/billing/reconcile` | choices only | owner, admin | no | not in this pilot |
| `POST /v1/billing/webhook` | a program's message | the payment provider | no | not in this pilot |

### My workspace

Refused for everyone unless the deployment switches it on. Creating the workspace and saving a run then carry the notice in the request.

| Route | May carry | Who may send it | Notice today | Proposal |
|---|---|---|---|---|
| `POST /v1/personal/workspace` | choices only | the signed-in person | in the request | not in this pilot |
| `POST /v1/personal/runs` | amounts | the signed-in person | in the request | not in this pilot |
| `POST /v1/personal/runs/:runId/erasure` | choices only | the signed-in person | no | always |
| `POST /v1/personal/sessions` | choices only | the signed-in person | no | not in this pilot |
| `POST /v1/personal/sessions/current/revocations` | choices only | the signed-in person | no | always |
| `POST /v1/personal/reports` | choices only | the signed-in person | no | not in this pilot |
| `POST /v1/personal/reports/:reportId/versions` | choices only | the signed-in person | no | not in this pilot |
| `POST /v1/personal/reports/:reportId/versions/:version/self-check` | choices only | the signed-in person | no | not in this pilot |
