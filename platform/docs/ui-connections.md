<!-- Written by apps/web/scripts/build-ui-connections.mjs. Change src/lib/m8/ui-connections.json and run it again. -->
# Which page calls which service

35 of 217 pages read or change records through a service. Every other page shows recorded results, invented examples or text, or
calculates in the browser tab. A button on such a page saves nothing in a service. The public pages also ask whether someone is
signed in, so that the header can say so.

**Connected** means that the page calls the route named here and the named test drives it. The tests use invented people and
figures. No row says that a deployment offers the action, and nobody has tested a real sign-in.

## Actions that call a service

In "Service route", `WEB` is a route of the web app itself and `FORM` is a form that the web server handles. "Permission" is what the service checks on each request. A role sets the most a person can do. A project grant is needed as well
wherever a permission such as `runs:read` is named.

| Page | Action | Service route | Permission | Records | Test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `/contact` | Send a contact request | `FORM app/(public)/contact/actions.ts` | none | nothing is kept by GeFi; sent to CONTACT_WEBHOOK_URL, and refused as unavailable without it | `trust-path-browser-check.mjs` | connected |
| `/home` | Say which projects the person can open | `WEB GET /api/workspace/access` | own grants | domain_project_grants | `workspace-access-browser-check.mjs` | connected |
| `/join` | Accept an invitation and sign in with Google | `WEB POST /api/auth/google/start` | the invited email address, checked by the service | Google identity, then POST /v1/invitations/acceptances and POST /v1/browser-sessions | `google-join.test.mjs` | connected |
| `/sign-in` | Start a Google sign-in and return to the page that asked for it | `WEB GET /api/auth/google/start` | none | Google identity, then POST /v1/browser-sessions | `site/personal-session.test.mjs` | connected |
| `/sign-in` | Sign out | `WEB POST /api/auth/sign-out` | own session | browser_sessions | `google-session.test.mjs` | connected |
| `/workspace` | Read one local calculation by ID | `GET /v1/calculations/:calculationId` | models:read | calculations | `calculation-reader-check.mjs` | connected |
| `/workspace` | Accept the synthetic-data notice (staging only, on every workspace page) | `POST /v1/browser-sessions/current/acknowledgements` | any open browser session | browser session | `pilot-shell-browser-check.mjs` | connected |
| `/workspace/access` | List the projects the person can open | `GET /v1/projects` | own grants | domain_project_grants | `workspace-access-browser-check.mjs` | connected |
| `/workspace/access` | Show the name of each project, here and in every project picker | `GET /v1/projects/:projectId/name` | any grant on the project | domain_project_names | `workspace-access-browser-check.mjs` | connected |
| `/workspace/access` | List what waits for the person and what they started and did not finish, each with a link to its exact record | `GET /v1/open-work` | own decisions and own records, by current role and grants | cash and evidence reviews, report, funding and file records | `institutional-reports-browser-check.mjs` | connected |
| `/workspace/access` | List the report questions that wait for the person | `GET /v1/report-questions` | own questions | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/workspace/access` | List the report copies and notices that wait for the person | `GET /v1/report-copies` | own copies | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/workspace/access/project` | List who can open a project | `GET /v1/projects/:projectId/grants` | owner or admin | domain_project_grants, memberships | `project-people-browser-check.mjs` | connected |
| `/workspace/access/project` | Give or change a person's access | `PUT /v1/projects/:projectId/grants/:userId` | owner or admin; no more than their own grant | domain_project_grants | `project-people-browser-check.mjs` | connected |
| `/workspace/access/project` | Remove a person's access | `POST /v1/projects/:projectId/grants/:userId/revocations` | owner or admin | domain_project_grants | `project-people-browser-check.mjs` | connected |
| `/workspace/access/people` | List members | `GET /v1/members` | owner or admin | memberships, users | `organisation-people-browser-check.mjs` | connected |
| `/workspace/access/people` | Change a member's role | `PUT /v1/members/:userId` | owner or admin | memberships | `organisation-people-browser-check.mjs` | connected |
| `/workspace/access/people` | Remove a member | `POST /v1/members/:userId/removal` | owner or admin | memberships, browser_sessions | `organisation-people-browser-check.mjs` | connected |
| `/workspace/access/people` | Sign a member out everywhere | `POST /v1/users/:userId/browser-sessions/revocations` | owner or admin | browser_sessions | `organisation-people-browser-check.mjs` | connected |
| `/workspace/access/people` | List invitations | `GET /v1/invitations` | owner or admin | organization_invitations | `organisation-people-browser-check.mjs` | connected |
| `/workspace/access/people` | Invite a person | `POST /v1/invitations` | owner or admin | organization_invitations | `organisation-people-browser-check.mjs` | connected |
| `/workspace/access/people` | Withdraw an invitation | `POST /v1/invitations/:invitationId/revocations` | owner or admin | organization_invitations | `organisation-people-browser-check.mjs` | connected |
| `/workspace/access/settings` | Read a project's name and earlier names | `GET /v1/projects/:projectId/name` | any grant on the project | domain_project_names | `project-settings-browser-check.mjs` | connected |
| `/workspace/access/settings` | Rename a project | `PUT /v1/projects/:projectId/name` | owner or admin | domain_project_names | `project-settings-browser-check.mjs` | connected |
| `/workspace/access/settings` | Archive a project | `POST /v1/projects/:projectId/archive` | owner or admin | domain_projects | `project-settings-browser-check.mjs` | connected |
| `/workspace/models` | List model versions of a project | `GET /v1/projects/:projectId/model-registry/:view?` | models:read | domain_model_versions, domain_model_activations | `project-model-registry-browser-check.mjs` | connected |
| `/workspace/models` | Read the inputs, limits and result of any version the service runs | `GET /v1/projects/:projectId/model-registry/:versionId/contract` | models:read | domain_model_versions, domain_model_activations, the pinned declaration | `model-run-browser-check.mjs` | connected |
| `/workspace/models` | Run any version that the service runs, compare up to four named scenarios, and test the sensitivity to an input | `POST /v1/projects/:projectId/model-registry/:versionId/runs` | models:read + runs:read + runs:write | domain_run_manifests, domain_run_attempts, domain_run_outputs | `model-run-browser-check.mjs` | connected |
| `/workspace/models` | Replay a stored run of any version | `POST /v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays` | models:read + runs:read + runs:write + evidence:read + replay:read + replay:run | domain_run_manifests, domain_run_attempts, domain_run_outputs | `model-run-browser-check.mjs` | connected |
| `/workspace/models` | Run GF-M38 and reopen saved runs | `POST /v1/projects/:projectId/model-registry/:versionId/runs` | models:read + runs:read + runs:write | domain_run_manifests, domain_run_attempts, domain_run_outputs | `runway-workspace-browser-check.mjs` | connected |
| `/workspace/models` | Run GF-M39 on typed assumptions and download the result | `POST /v1/projects/:projectId/model-registry/:versionId/runs` | models:read + runs:read + runs:write | domain_run_manifests, domain_run_attempts, domain_run_outputs | `fund-cash-reconciliation-browser-check.mjs` | connected |
| `/workspace/datasets` | List datasets and snapshots | `GET /v1/projects/:projectId/datasets/:datasetId?` | datasets:read | domain_datasets, domain_dataset_snapshots, domain_dataset_policies | `dataset-run-selection-browser-check.mjs` | connected |
| `/workspace/datasets` | Run a valuation on an exact snapshot | `POST /v1/projects/:projectId/model-registry/:versionId/runs` | models:read + runs:read + runs:write + datasets:read | domain_run_manifests, domain_dataset_snapshots | `dataset-run-selection-browser-check.mjs` | connected |
| `/workspace/runs` | Open a run, its attempts, receipts and evidence | `GET /v1/projects/:projectId/:resource/:resourceId/:view?` | models:read + runs:read + evidence:read | domain_run_manifests, domain_run_outputs, domain_experiment_results | `run-record-browser-check.mjs` | connected |
| `/workspace/runs` | List a model's runs to compare two | `GET /v1/projects/:projectId/model-registry/:versionId/runs` | models:read + runs:read | domain_run_manifests | `run-record-browser-check.mjs` | connected |
| `/workspace/runs` | Ask for a new run | `POST /v1/projects/:projectId/model-registry/:versionId/runs` | models:read + runs:read + runs:write | domain_run_manifests | `run-record-browser-check.mjs` | connected |
| `/workspace/runs` | Ask for an exact replay | `POST /v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays` | models:read + runs:read + evidence:read + replay:read + replay:run + runs:write | domain_valuation_replays | `run-record-browser-check.mjs` | connected |
| `/workspace/runs` | Read the model's own warnings, kept with the run | `GET /v1/projects/:projectId/:resource/:resourceId/:view?` | runs:read + the right to use the stored output | stored output | `run-record-browser-check.mjs` | connected |
| `/workspace/jobs` | List a project's jobs | `GET /v1/projects/:projectId/jobs` | jobs:read | domain_jobs, domain_job_events | `project-jobs-browser-check.mjs` | connected |
| `/workspace/jobs` | Open a job and its history | `GET /v1/projects/:projectId/jobs/:jobId` | jobs:read | domain_jobs, domain_job_events | `project-jobs-browser-check.mjs` | connected |
| `/workspace/jobs` | Ask for a running job to stop | `POST /v1/projects/:projectId/jobs/:jobId/cancellation` | owner, admin, analyst, developer; jobs:read + jobs:write | domain_jobs, domain_job_events | `project-jobs-browser-check.mjs` | connected |
| `/evidence/experiment` | Open a stored result from its link | `GET /v1/projects/:projectId/:resource/:resourceId/:view?` | evidence:read | domain_experiment_results | `experiment-receipt-browser-check.mjs` | connected |
| `/evidence/experiment` | List the stored results of the same experiment, and compare two | `GET /v1/projects/:projectId/:resource/:resourceId/:view?` | evidence:read | domain_experiment_results | `experiment-receipt-browser-check.mjs` | connected |
| `/workspace/jobs` | Read and save the stored result of a finished job | `GET /v1/projects/:projectId/jobs/:jobId/result` | runs:read on the project | domain_run_outputs | `project-jobs-browser-check.mjs` | connected |
| `/workspace/jobs` | Read what was measured while a job ran | `GET /v1/projects/:projectId/jobs/:jobId/observations` | jobs:read | domain_job_observations, domain_job_attempt_bindings | `project-jobs-browser-check.mjs` | connected |
| `/workspace/jobs` | Choose a project | `GET /v1/projects` | a current grant | projects, domain_project_grants | `service-shell-browser-check.mjs` | connected |
| `/venture-round-pack` | Create a project | `POST /v1/projects` | owner or admin | domain_projects, domain_project_grants | `pack-start-browser-check.mjs` | connected |
| `/venture-round-pack` | Propose a saved model | `POST /v1/ai/tools/:tool` | owner, admin, analyst, developer; models:write | tool_changes, models | `pack-journey-browser-check.mjs` | connected |
| `/venture-round-pack` | Approve and apply the saved model | `POST /v1/ai/changes/:changeId/:action` | owner, admin, analyst, developer; models:write; another person approves | tool_changes, models | `pack-journey-browser-check.mjs` | connected |
| `/venture-round-pack` | List the model versions a project can add | `GET /v1/projects/:projectId/approved-model-versions` | owner or admin; models:write | domain_model_versions | `pack-journey-browser-check.mjs` | connected |
| `/venture-round-pack` | Load a test-evidence bundle | `POST /v1/projects/:projectId/model-evidence/admission-bundles` | owner or admin; runs:write + evidence:write | domain_experiment_results | `pack-journey-browser-check.mjs` | connected |
| `/venture-round-pack` | Add a model version | `POST /v1/projects/:projectId/model-registry/:versionId` | owner or admin; models:write | domain_model_versions | `pack-journey-browser-check.mjs` | connected |
| `/venture-round-pack` | Approve a model version for use | `POST /v1/projects/:projectId/model-registry/:versionId/activations` | owner or admin; models:activate + evidence:read | domain_model_activations | `pack-journey-browser-check.mjs` | connected |
| `/venture-round-pack` | Calculate the valuation, runway and customer plan | `POST /v1/projects/:projectId/model-registry/:versionId/runs` | models:read + runs:read + runs:write | domain_run_manifests, domain_run_outputs | `venture-round-pack-browser-check.mjs` | connected |
| `/reviews/bundle` | Read a result's evidence and reviews | `GET /v1/projects/:projectId/evidence-reviews` | models:read + runs:read + evidence:read | domain_evidence_reviews, domain_evidence_review_decisions | `evidence-review-browser-check.mjs` | connected |
| `/reviews/bundle` | Ask for a review | `POST /v1/projects/:projectId/evidence-reviews` | owner, admin, analyst, developer; evidence:write | domain_evidence_reviews | `evidence-review-browser-check.mjs` | connected |
| `/reviews/bundle` | Approve or refuse | `POST /v1/projects/:projectId/evidence-reviews/:reviewId/decisions` | named reviewer, never the requester; results:review | domain_evidence_review_decisions | `evidence-review-browser-check.mjs` | connected |
| `/reviews/bundle` | Download the approved evidence pack | `GET /v1/projects/:projectId/evidence-exports/:kind/:subjectId` | models:read + runs:read + evidence:read; approved review in force | domain_evidence_reviews, artifact store | `evidence-review-browser-check.mjs` | connected |
| `/reviews/cash` | List cash projects | `GET /v1/financial/cash-projects` | models:read + runs:read | domain_cash_runs, domain_project_grants | `authorized-cash-browser-check.mjs` | connected |
| `/reviews/cash` | Open a stored cash run and its file | `GET /v1/financial/cash-runs/:id/artifact` | models:read + runs:read + evidence:read | domain_cash_runs, artifacts | `authorized-cash-browser-check.mjs` | connected |
| `/reviews/cash` | Propose, review, cancel and apply a changed input | `POST /v1/ai/changes/:changeId/:action` | owner, admin, analyst, developer; models:write; another person reviews | tool_changes, assumptions | `authorized-cash-browser-check.mjs` | connected |
| `/reviews/cash` | Ask for a review of the run | `POST /v1/financial/cash-runs/:id/reviews` | owner, admin, analyst, developer; evidence:write | domain_cash_reviews | `authorized-cash-browser-check.mjs` | connected |
| `/reviews/cash` | Approve or refuse the run | `POST /v1/financial/cash-runs/:id/reviews/:reviewId/decisions` | named reviewer, never the requester | domain_cash_review_decisions | `authorized-cash-browser-check.mjs` | connected |
| `/reviews/cash` | Export the reviewed run | `GET /v1/financial/cash-runs/:id/reviews/:reviewId/export` | models:read + runs:read + evidence:read | domain_cash_reviews, artifacts | `authorized-cash-browser-check.mjs` | connected |
| `/reviews/cash` | Replay the run and compare | `POST /v1/financial/cash-runs/:id/replays` | replay:read + replay:run + runs:write | domain_cash_replays | `cash-replay-browser-check.mjs` | connected |
| `/reviews/cash` | Calculate the current input version | `POST /v1/financial/cash-runs` | runs:write + runs:read + evidence:write + evidence:read + models:read | domain_cash_runs, artifacts | `authorized-cash-browser-check.mjs` | connected |
| `/reviews/cash` | List the questions waiting for the person | `GET /v1/questions` | own questions | domain_project_questions | `project-questions-browser-check.mjs` | connected |
| `/reviews/cash` | Read the questions about a result | `GET /v1/projects/:projectId/questions/:kind/:subjectId` | runs:read + evidence:read + models:read | domain_project_questions | `project-questions-browser-check.mjs` | connected |
| `/reviews/cash` | Ask, answer or close a question about a result | `POST /v1/projects/:projectId/questions/:kind/:subjectId` | runs:read + evidence:read + models:read; the service limits who may answer | domain_project_questions | `project-questions-browser-check.mjs` | connected |
| `/reviews/record` | Open a review record | `GET /v1/governance/reviews/:id` | requester, named reviewer or oversight role | governance_reviews, governance_events | `governance-review-browser-check.mjs` | connected |
| `/reviews/record` | Ask for a new review | `POST /v1/governance/reviews` | owner, admin, analyst, developer | governance_reviews | `governance-actions-browser-check.mjs` | connected |
| `/reviews/record` | Record a decision | `POST /v1/governance/reviews/:id/decisions` | named reviewer, never the requester | governance_events | `governance-actions-browser-check.mjs` | connected |
| `/reviews/record` | Record a finding | `POST /v1/governance/reviews/:id/findings` | named reviewer | governance_events | `governance-actions-browser-check.mjs` | connected |
| `/reviews/record` | Answer or resolve a finding | `POST /v1/governance/reviews/:id/remediation` | requester, or the reviewer who opened it | governance_events | `governance-actions-browser-check.mjs` | connected |
| `/reviews/record` | Authorize a release | `POST /v1/governance/releases` | owner or admin | release_authorizations | `governance-actions-browser-check.mjs` | connected |
| `/reviews/record` | Record a release execution | `POST /v1/governance/releases/:id/executions` | owner or admin | release_executions | `governance-actions-browser-check.mjs` | connected |
| `/reports/documents` | List generation attempts | `GET /v1/generative/attempts` | runs:read + evidence:read | grounded_records | `memo-revision-browser-check.mjs` | connected |
| `/reports/documents` | Ask for a grounded draft | `POST /v1/generative/attempts` | owner, admin, analyst, developer; model workflow must be admitted | grounded_records | `memo-revision-browser-check.mjs` | connected |
| `/reports/documents` | Review a draft | `POST /v1/generative/drafts/:id/reviews` | owner, admin, analyst, reviewer; never the author | grounded_records | `memo-revision-browser-check.mjs` | connected |
| `/reports/documents` | Export a reviewed document | `POST /v1/generative/drafts/:id/exports` | owner, admin, analyst, developer | grounded_records | `memo-revision-browser-check.mjs` | connected |
| `/reports/scenario-narratives` | Read a scenario narrative | `GET /v1/generative/drafts/:id` | runs:read + evidence:read | grounded_records | `scenario-narrative-scope-browser-check.mjs` | connected |
| `/admin/activity` | Read organization activity | `GET /v1/audit` | any member; each event filtered by project grant | audit_events | `audit-activity-browser-check.mjs` | connected |
| `/admin` | Check workspace access | `GET /v1/projects` | own grants | domain_project_grants | `workspace-access-browser-check.mjs` | connected |
| `/workspace/personal` | Create the workspace | `POST /v1/personal/workspace` | own identity only | personal_workspaces | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | Save a run or a new version | `POST /v1/personal/runs` | own identity only | personal_runs | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | Reopen saved runs | `GET /v1/personal/runs` | own identity only | personal_runs | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | Erase a run's figures | `POST /v1/personal/runs/:runId/erasure` | own identity only | personal_runs | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | List your report drafts | `GET /v1/personal/reports` | own identity only | personal_reports, personal_report_checks | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | See your own activity | `GET /v1/personal/activity` | own identity only | personal_workspaces, personal_runs, personal_reports, personal_report_checks | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | Open the files, jobs or reports of your projects | `GET /v1/projects` | own grants | domain_project_grants | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | Keep a private report draft | `POST /v1/personal/reports` | own identity only | personal_reports, personal_report_checks | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | Keep your own checks with a stored report draft | `POST /v1/personal/reports/:reportId/versions/:version/self-check` | own identity only | personal_reports, personal_report_checks | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/workspace/personal` | Download a stored report draft | `GET /v1/personal/reports/:reportId/versions/:version/export` | own identity only | personal_reports, personal_report_checks, personal_runs | `personal-workspace-browser-check.mjs` | connected, off by default |
| `/data/uploads` | List the projects the person can open | `GET /v1/projects` | own grants | domain_project_grants | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | List the project's datasets | `GET /v1/projects/:projectId/datasets/:datasetId?` | datasets:read | domain_datasets, domain_dataset_policies | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | List files; without write or review permission, only accepted ones | `GET /v1/projects/:projectId/dataset-uploads` | datasets:read | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Start a file or a corrected file | `POST /v1/projects/:projectId/dataset-uploads` | datasets:write | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Send the parts of a file, and the rest after a break | `POST /v1/projects/:projectId/dataset-uploads/:uploadId/parts/:number` | datasets:write; only the person who sent the file | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Finish sending a file | `POST /v1/projects/:projectId/dataset-uploads/:uploadId/completion` | datasets:write; only the person who sent the file | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Compare a file with totals from the books | `POST /v1/projects/:projectId/dataset-uploads/:uploadId/checks` | datasets:write | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Show the rows as they were read | `GET /v1/projects/:projectId/dataset-uploads/:uploadId/rows` | datasets:read | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Accept or reject a file | `POST /v1/projects/:projectId/dataset-uploads/:uploadId/reviews` | datasets:read + results:review; not the person who sent the file | domain_dataset_upload_records, domain_dataset_snapshots | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Withdraw a file and delete its content | `POST /v1/projects/:projectId/dataset-uploads/:uploadId/withdrawal` | datasets:write | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Delete unfinished files that ran out of time | `POST /v1/projects/:projectId/dataset-uploads/expirations` | datasets:write | domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | List stored views of a past moment | `GET /v1/projects/:projectId/dated-views` | datasets:read | domain_dated_views | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Open a stored view | `GET /v1/projects/:projectId/dated-views/:viewId` | datasets:read | domain_dated_views, domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/uploads` | Store what was known at a past moment | `POST /v1/projects/:projectId/dated-views` | datasets:write | domain_dated_views, domain_dataset_upload_records | `dataset-uploads-browser-check.mjs` | connected |
| `/data/setup` | List projects | `GET /v1/projects` | a current grant | projects | `dataset-setup-browser-check.mjs` | connected |
| `/data/setup` | Read the project's datasets, their terms and who may send files | `GET /v1/projects/:projectId/dataset-setup` | datasets:read | domain_datasets, domain_dataset_policies, domain_dataset_provider_grants | `dataset-setup-browser-check.mjs` | connected |
| `/data/setup` | See what uses a dataset | `GET /v1/projects/:projectId/dataset-setup/datasets/:datasetId/uses` | datasets:read | domain_dataset_snapshots and the records that use them | `dataset-setup-browser-check.mjs` | connected |
| `/data/setup` | Say who may send files, and until when | `POST /v1/projects/:projectId/dataset-setup/senders` | datasets:read; owner or administrator | domain_dataset_provider_grants | `dataset-setup-browser-check.mjs` | connected |
| `/data/setup` | Create a dataset | `POST /v1/projects/:projectId/dataset-setup/datasets` | datasets:read + datasets:write; a named sender | domain_datasets, domain_dataset_policies | `dataset-setup-browser-check.mjs` | connected |
| `/data/setup` | Change or end the terms of a dataset | `POST /v1/projects/:projectId/dataset-setup/datasets/:datasetId/terms` | datasets:read + datasets:write; a named sender. An owner or administrator may end them too | domain_dataset_policies | `dataset-setup-browser-check.mjs` | connected |
| `/data/cash-plan` | List projects | `GET /v1/projects` | a current grant | projects | `cash-data-browser-check.mjs` | connected |
| `/data/cash-plan` | Read the models, accepted files and requests | `GET /v1/projects/:projectId/cash-data` | datasets:read + models:read | domain_cash_data_changes, domain_dataset_snapshots | `cash-data-browser-check.mjs` | connected |
| `/data/cash-plan` | Ask to use accepted files in a model | `POST /v1/projects/:projectId/cash-data/requests` | datasets:read + models:read + models:write | domain_cash_data_changes | `cash-data-browser-check.mjs` | connected |
| `/data/cash-plan` | Decide on a request | `POST /v1/projects/:projectId/cash-data/requests/:changeId/decisions` | datasets:read + models:read + results:review; not the person who asked or sent the file | domain_cash_data_changes | `cash-data-browser-check.mjs` | connected |
| `/data/cash-plan` | End the use of a file | `POST /v1/projects/:projectId/cash-data/policies/:policyId/end` | datasets:read + models:read + models:write or results:review | domain_cash_data_changes | `cash-data-browser-check.mjs` | connected |
| `/data/cash-plan` | Calculate a cash result | `POST /v1/financial/cash-runs` | runs:write + runs:read + evidence:write + evidence:read | domain_cash_runs | `cash-data-browser-check.mjs` | connected |
| `/reports/institutional` | List cash projects | `GET /v1/financial/cash-projects` | models:read + runs:read | domain_cash_runs, domain_project_grants | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | List reports | `GET /v1/projects/:projectId/reports` | runs:read + evidence:read + models:read | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Prepare a report from an approved run | `POST /v1/projects/:projectId/reports` | runs:read + evidence:read + models:read + evidence:write | domain_report_records, domain_cash_runs | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Open a report | `GET /v1/projects/:projectId/reports/:reportId` | runs:read + evidence:read + models:read | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Record a review decision | `POST /v1/projects/:projectId/reports/:reportId/decisions` | runs:read + evidence:read + models:read + results:review; a named reviewer who did not prepare it | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Ask, answer or reassign a question | `POST /v1/projects/:projectId/reports/:reportId/questions` | runs:read + evidence:read + models:read; the service limits who may answer | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | List the questions waiting for the person | `GET /v1/report-questions` | own questions | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Prepare a corrected version | `POST /v1/projects/:projectId/reports/:reportId/revisions` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Withdraw a report | `POST /v1/projects/:projectId/reports/:reportId/withdrawal` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Prepare a copy for a named reader | `POST /v1/projects/:projectId/reports/:reportId/copies` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | See what a reader gets | `GET /v1/projects/:projectId/reports/:reportId/copies/:copyId` | runs:read + evidence:read + models:read | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Approve a copy | `POST /v1/projects/:projectId/reports/:reportId/copies/:copyId/decisions` | runs:read + evidence:read + models:read + results:review; a named reviewer, not its preparer or reader | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Revoke a copy | `POST /v1/projects/:projectId/reports/:reportId/copies/:copyId/revocation` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | List the copies sent to the person | `GET /v1/report-copies` | own copies; no project access needed | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Open a copy, which is recorded | `POST /v1/report-copies/:copyId/openings` | the named reader | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Confirm a notice about an opened copy | `POST /v1/report-copies/:copyId/acknowledgment` | the named reader | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Record an error in the run behind a report | `POST /v1/projects/:projectId/run-impacts/:runId/holds` | runs:read + evidence:read + models:read + results:review | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Clear a recorded error | `POST /v1/projects/:projectId/run-impacts/:runId/releases` | runs:read + evidence:read + models:read + results:review; not the person who recorded it | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | List month-end schedules | `GET /v1/projects/:projectId/report-schedules` | runs:read + evidence:read + models:read | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Save a schedule | `POST /v1/projects/:projectId/report-schedules` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Pause or change a schedule | `POST /v1/projects/:projectId/report-schedules/:scheduleId/versions` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Prepare one month's report | `POST /v1/projects/:projectId/report-schedules/:scheduleId/periods` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Prepare the due months that one approved run covers | `POST /v1/projects/:projectId/report-schedules/:scheduleId/due-periods` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Prepare the copies of a scheduled report | `POST /v1/projects/:projectId/report-schedules/:scheduleId/periods/:period/copies` | runs:read + evidence:read + models:read + evidence:write | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | Read and save the files of a version | `GET /v1/projects/:projectId/reports/:reportId/files` | runs:read + evidence:read + models:read | domain_report_records | `institutional-reports-browser-check.mjs` | connected |
| `/reports/institutional` | See which reports and funding applications use a run | `GET /v1/projects/:projectId/run-impacts/:runId` | runs:read + evidence:read + models:read | report and funding records | `institutional-reports-browser-check.mjs` | connected |
| `/admin/access` | List the organisation's people | `GET /v1/members` | owner or administrator | memberships | `access-control-browser-check.mjs` | connected |
| `/admin/access` | List access changes | `GET /v1/access-changes` | owner or administrator | domain_access_change_receipts | `access-control-browser-check.mjs` | connected |
| `/admin/access` | List requests for temporary access | `GET /v1/access-elevations` | owner or administrator | domain_access_elevations | `access-control-browser-check.mjs` | connected |
| `/admin/access` | List projects | `GET /v1/projects` | a current grant | projects | `access-control-browser-check.mjs` | connected |
| `/admin/access` | Try an access change without making it | `POST /v1/access-changes/trials` | owner or administrator | memberships, domain_project_grants | `access-control-browser-check.mjs` | connected |
| `/admin/access` | Make an access change | `POST /v1/access-changes` | owner or administrator | domain_access_change_receipts | `access-control-browser-check.mjs` | connected |
| `/admin/access` | Ask for temporary access | `POST /v1/access-elevations` | owner or administrator | domain_access_elevations | `access-control-browser-check.mjs` | connected |
| `/admin/access` | Decide on a request for temporary access | `POST /v1/access-elevations/:elevationId/decisions` | owner or administrator, not the person who asked | domain_access_elevations | `access-control-browser-check.mjs` | connected |
| `/admin/access` | End temporary access early | `POST /v1/access-elevations/:elevationId/end` | owner or administrator | domain_access_elevations | `access-control-browser-check.mjs` | connected |
| `/admin/access` | Record an access review | `POST /v1/access-reviews` | owner or administrator | domain_access_change_receipts | `access-control-browser-check.mjs` | connected |
| `/admin/activity/exports` | List protected exports and auditors | `GET /v1/audit-exports` | signed in; the whole list needs owner or administrator | domain_audit_export_records | `audit-exports-browser-check.mjs` | connected |
| `/admin/activity/exports` | List the organisation's people | `GET /v1/members` | owner or administrator | memberships | `audit-exports-browser-check.mjs` | connected |
| `/admin/activity/exports` | Prepare a protected export | `POST /v1/audit-exports` | named auditor | domain_audit_export_records | `audit-exports-browser-check.mjs` | connected |
| `/admin/activity/exports` | Name an auditor | `POST /v1/audit-exports/grants` | owner or administrator, never oneself | domain_audit_export_records | `audit-exports-browser-check.mjs` | connected |
| `/admin/activity/exports` | Withdraw an auditor | `POST /v1/audit-exports/grants/:grantId/revocation` | owner or administrator | domain_audit_export_records | `audit-exports-browser-check.mjs` | connected |
| `/admin/activity/exports` | Protect a field | `POST /v1/audit-exports/protections` | owner or administrator | domain_audit_export_records | `audit-exports-browser-check.mjs` | connected |
| `/admin/activity/exports` | Read the pages of an export | `POST /v1/audit-exports/:exportId/pages` | named auditor | audit_events | `audit-exports-browser-check.mjs` | connected |
| `/admin/ai-tokens` | Read a month's AI token usage | `GET /v1/usage/tokens` | owner or admin | token allowance records; no AI provider is connected and no allowance is set | `token-usage-browser-check.mjs` | connected |
| `/admin/ai-tokens` | Show members by name | `GET /v1/members` | owner or admin | memberships | `token-usage-browser-check.mjs` | connected |
| `/funding/applications` | List projects | `GET /v1/projects` | a current grant | projects | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | List funding gaps | `GET /v1/projects/:projectId/funding/gaps` | runs:read + evidence:read | domain_funding_gaps | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Read a funding gap | `GET /v1/projects/:projectId/funding/gaps/:gapId` | runs:read + evidence:read | domain_funding_gaps | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Calculate a funding gap | `POST /v1/projects/:projectId/funding/gaps` | runs:read + evidence:read + evidence:write | domain_funding_gaps | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Compare the applications | `GET /v1/projects/:projectId/funding/shortlist` | runs:read + evidence:read | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Read an application's state | `GET /v1/projects/:projectId/funding/applications/:applicationId` | runs:read + evidence:read | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Read an application to work on it | `GET /v1/projects/:projectId/funding/applications/:applicationId/working-copy` | runs:read + evidence:read + evidence:write | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Read an application to review it | `GET /v1/projects/:projectId/funding/applications/:applicationId/review-copy` | runs:read + evidence:read + results:review | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Prepare an application | `POST /v1/projects/:projectId/funding/applications` | runs:read + evidence:read + evidence:write | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Record a check of the call | `POST /v1/projects/:projectId/funding/applications/:applicationId/notices` | runs:read + evidence:read + evidence:write | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Decide on an application | `POST /v1/projects/:projectId/funding/applications/:applicationId/reviews` | runs:read + evidence:read + results:review, an independent reviewer | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Export the reviewed application | `POST /v1/projects/:projectId/funding/applications/:applicationId/exports` | runs:read + evidence:read + evidence:write | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Drop an application | `POST /v1/projects/:projectId/funding/applications/:applicationId/withdrawal` | runs:read + evidence:read + evidence:write | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Record what was sent to the funder | `POST /v1/projects/:projectId/funding/applications/:applicationId/submissions` | runs:read + evidence:read + evidence:write | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Set the duties of an award | `POST /v1/projects/:projectId/funding/applications/:applicationId/obligations` | runs:read + evidence:read + evidence:write | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Update or review a duty | `POST /v1/projects/:projectId/funding/applications/:applicationId/obligation-events` | runs:read + evidence:read + evidence:write; a review needs results:review | domain_funding_records | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Read the calls for grants, the project's facts and its decisions | `GET /v1/projects/:projectId/funding/grants` | runs:read + evidence:read | domain_grant_records | `grant-shortlist-browser-check.mjs` | connected |
| `/funding/applications` | Compare the calls with a funding gap | `GET /v1/projects/:projectId/funding/grants/comparisons/:gapId` | runs:read + evidence:read | domain_grant_records, domain_funding_gaps | `grant-shortlist-browser-check.mjs` | connected |
| `/funding/applications` | Save the project's facts | `POST /v1/projects/:projectId/funding/grants/facts` | runs:read + evidence:read + evidence:write | domain_grant_records | `grant-shortlist-browser-check.mjs` | connected |
| `/funding/applications` | Save a call or a new reading of its notice | `POST /v1/projects/:projectId/funding/grants/calls` | runs:read + evidence:read + evidence:write | domain_grant_records | `grant-shortlist-browser-check.mjs` | connected |
| `/funding/applications` | Record what to do about a call | `POST /v1/projects/:projectId/funding/grants/decisions` | runs:read + evidence:read + evidence:write | domain_grant_records | `grant-shortlist-browser-check.mjs` | connected |
| `/funding/applications` | Save or remove a search | `POST /v1/projects/:projectId/funding/grants/searches` | runs:read + evidence:read + evidence:write | domain_grant_records | `grant-shortlist-browser-check.mjs` | connected |
| `/funding/applications` | Read the compared ways to close a gap | `GET /v1/projects/:projectId/funding/gaps/:gapId/comparisons` | runs:read + evidence:read | domain_financing_comparisons | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | Compare ways to close a gap | `POST /v1/projects/:projectId/funding/gaps/:gapId/comparisons` | runs:read + evidence:read + evidence:write | domain_financing_comparisons | `funding-records-browser-check.mjs` | connected |
| `/funding/applications` | List the questions waiting for the person | `GET /v1/questions` | own questions | domain_project_questions | `project-questions-browser-check.mjs` | connected |
| `/funding/applications` | Read the questions about an application | `GET /v1/projects/:projectId/questions/:kind/:subjectId` | runs:read + evidence:read; a person who takes part in the application | domain_project_questions | `project-questions-browser-check.mjs` | connected |
| `/funding/applications` | Ask, answer or close a question | `POST /v1/projects/:projectId/questions/:kind/:subjectId` | runs:read + evidence:read; the service limits who may answer | domain_project_questions | `project-questions-browser-check.mjs` | connected |
| `/funding/awards` | List projects | `GET /v1/projects` | a current grant | projects | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Read the awards, costs and reports | `GET /v1/projects/:projectId/funding/awards` | runs:read + evidence:read | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Record the terms of an award | `POST /v1/projects/:projectId/funding/awards/terms` | runs:read + evidence:read + evidence:write | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Record or void money received | `POST /v1/projects/:projectId/funding/awards/receipts` | runs:read + evidence:read + evidence:write | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Record, change or withdraw a cost | `POST /v1/projects/:projectId/funding/awards/expenses` | runs:read + evidence:read + evidence:write | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Charge a cost to an award | `POST /v1/projects/:projectId/funding/awards/charges` | runs:read + evidence:read + evidence:write | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Prepare a report to the funder | `POST /v1/projects/:projectId/funding/awards/reports` | runs:read + evidence:read + evidence:write | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Decide on a report | `POST /v1/projects/:projectId/funding/awards/reviews` | runs:read + evidence:read + results:review; not one of its authors | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/awards` | Save the files of an approved report | `POST /v1/projects/:projectId/funding/awards/copies` | runs:read + evidence:read + evidence:write | domain_award_records | `award-accounts-browser-check.mjs` | connected |
| `/funding/sponsored` | List projects | `GET /v1/projects` | a current grant | projects | `sponsored-work-browser-check.mjs` | connected |
| `/funding/sponsored` | Read the offers, the work and the amounts | `GET /v1/projects/:projectId/funding/sponsored` | runs:read + evidence:read | domain_sponsored_records | `sponsored-work-browser-check.mjs` | connected |
| `/funding/sponsored` | Save the terms of an offer | `POST /v1/projects/:projectId/funding/sponsored/offers` | runs:read + evidence:read + evidence:write; only the sponsor | domain_sponsored_records | `sponsored-work-browser-check.mjs` | connected |
| `/funding/sponsored` | Record a step of the work | `POST /v1/projects/:projectId/funding/sponsored/work` | runs:read + evidence:read + evidence:write; a decision needs results:review | domain_sponsored_records | `sponsored-work-browser-check.mjs` | connected |
| `/funding/sponsored` | Record or void an amount | `POST /v1/projects/:projectId/funding/sponsored/amounts` | runs:read + evidence:read + evidence:write | domain_sponsored_records | `sponsored-work-browser-check.mjs` | connected |
| `/governance/controls` | Read the register | `GET /v1/projects/:projectId/control-register` | runs:read + evidence:read | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Read the register's history | `GET /v1/projects/:projectId/control-register/audit` | runs:read + evidence:read + evidence:write, or results:review | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Record an obligation | `POST /v1/projects/:projectId/control-register/obligations` | runs:read + evidence:read + evidence:write; a decision needs results:review | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Record a control | `POST /v1/projects/:projectId/control-register/controls` | runs:read + evidence:read + evidence:write | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Add evidence | `POST /v1/projects/:projectId/control-register/controls/:controlId/evidence` | runs:read + evidence:read + evidence:write | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Take evidence back | `POST /v1/projects/:projectId/control-register/controls/:controlId/evidence-withdrawals` | runs:read + evidence:read + evidence:write | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Record a test | `POST /v1/projects/:projectId/control-register/controls/:controlId/tests` | runs:read + evidence:read + results:review, an independent tester | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Approve a time-limited exception | `POST /v1/projects/:projectId/control-register/controls/:controlId/exceptions` | runs:read + evidence:read + results:review | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Record a step of a failed test | `POST /v1/projects/:projectId/control-register/controls/:controlId/case-steps` | runs:read + evidence:read + evidence:write; a retest or closing needs results:review | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Limit what a reader sees | `POST /v1/projects/:projectId/control-register/readers/:userId` | runs:read + evidence:read + results:review | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Ask somebody for evidence | `POST /v1/projects/:projectId/control-register/controls/:controlId/requests` | runs:read + evidence:read + evidence:write or results:review | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Take a request back | `POST /v1/projects/:projectId/control-register/controls/:controlId/request-withdrawals` | runs:read + evidence:read + evidence:write or results:review | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/governance/controls` | Save the register as a file | `POST /v1/projects/:projectId/control-register/files` | runs:read + evidence:read | domain_control_records | `control-register-browser-check.mjs` | connected |
| `/workspace/model-uses` | Read who is signed in | `WEB GET /api/workspace/access` | organization session | memberships, domain_project_grants | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | List the models in use | `GET /v1/projects/:projectId/model-uses` | models:read | domain_model_uses | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | Read one model use | `GET /v1/projects/:projectId/model-uses/:id` | models:read | domain_model_uses, domain_model_use_events | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | Record a validation | `POST /v1/projects/:projectId/model-uses/:id/validations` | models:read + evidence:read + results:review | domain_model_uses, domain_model_use_events | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | Suspend a use | `POST /v1/projects/:projectId/model-uses/:id/suspensions` | models:read + evidence:read + models:write | domain_model_uses, domain_model_use_events | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | Record a correction | `POST /v1/projects/:projectId/model-uses/:id/remediations` | models:read + evidence:read + models:write | domain_model_uses, domain_model_use_events | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | Reinstate a use | `POST /v1/projects/:projectId/model-uses/:id/reinstatements` | models:read + evidence:read + results:review | domain_model_uses, domain_model_use_events | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | Record an objection | `POST /v1/projects/:projectId/model-uses/:id/dissents` | models:read + evidence:read | domain_model_uses, domain_model_use_events | `project-model-uses-browser-check.mjs` | connected |
| `/workspace/model-uses` | Check whether a result may be shown | `POST /v1/projects/:projectId/model-uses/:id/presentations` | models:read | domain_model_uses, domain_model_use_events | `project-model-uses-browser-check.mjs` | connected |

## What each connected page says while it waits, when it is empty and when it fails

These are the words on the page, or the start of them.

| Page | Sign-in | Loading | Empty | Error |
| --- | --- | --- | --- | --- |
| `/workspace` | none (local demo API only) | Checking local configuration… | not shown | Could not reach the local calculation service. |
| `/workspace/access` | organization session | Checking workspace access… | has no authorized projects | unavailable |
| `/workspace/access/project` | organization session | Reading who can open this project… | not shown | You cannot see who has access |
| `/workspace/access/people` | organization session | Reading who belongs to your organisation… | not shown | This list cannot be read now |
| `/workspace/access/settings` | organization session | Checking workspace access… | There are no earlier names. | could not be read |
| `/workspace/models` | organization session | Loading the exact version… | has no model versions yet | unavailable. Try checking again. |
| `/workspace/datasets` | organization session | Reading from the service… | No snapshots are available on this page. | unavailable |
| `/workspace/runs` | organization session | Loading the run record… | No output is stored for this run. | could not be read, so no item is shown. |
| `/evidence/experiment` | organization session; the receipt reader below works without one, on the reader's device | Loading the experiment history… | This is the only stored result of this experiment in this project. | Try again |
| `/workspace/jobs` | organization session | Reading jobs… | This project has no jobs. | The job service did not answer. |
| `/workspace/personal` | personal session (off by default) | Reading the saved run… | No saved run is shown. | Check again |
| `/venture-round-pack` | organization session | Loading… | You have no project yet. | could not be read. Code: |
| `/reviews/bundle` | organization session | Loading the evidence and its reviews… | No review has been requested. | unavailable |
| `/reviews/cash` | organization session | Checking your current access before showing this project again… | No authorized cash project | No file was saved. |
| `/reviews/record` | organization session | Reading the current review state… | No recorded decisions for this request. | could not return this review record. Try again. |
| `/reports/documents` | organization session | Checking current access and sources | No compatible attempts were returned. | unavailable |
| `/reports/scenario-narratives` | organization session | Checking current source access… | not shown | unavailable; no current scenario is inferred. |
| `/admin/activity` | organization session | Reading activity… | No activity you can view. | unavailable |
| `/admin` | organization session | Checking workspace access… | has no authorized projects | unavailable |
| `/join` | none: the person signs in with Google from here | Reading your invitation… | This address has no invitation in it. | The service did not answer, so you may or may not have joined. |
| `/sign-in` | none | not shown | not shown | unavailable |
| `/home` | none; shows more when signed in | Checking project access… | not shown | Project access could not be checked. |
| `/contact` | none | Sending… | not shown | Try again |
| `/data/uploads` | organization session | Loading… | No files here that you may see. | unavailable |
| `/reports/institutional` | organization session | Loading… | No reports yet. | Not opened |
| `/admin/access` | organization session | Reading who has access… | None yet. | Not done |
| `/admin/activity/exports` | organization session | Loading… | None. | Not done |
| `/admin/ai-tokens` | organization session | Reading token usage… | No AI use was reported for this month. | Token usage could not be loaded |
| `/funding/applications` | organization session | Loading… | No application yet. | Not done |
| `/governance/controls` | organization session | Loading… | Nothing is recorded yet. | Not done |
| `/workspace/model-uses` | organization session | Reading the register… | No model use is registered in this project yet. | unavailable |
| `/data/setup` | organization session | Loading… | No datasets yet. | Not done |
| `/data/cash-plan` | organization session | Loading… | No results yet. | Not done |
| `/funding/awards` | organization session | Loading… | No award yet | Not done |
| `/funding/sponsored` | organization session | Loading… | not shown | Not done |

## Not connected yet

| Need | Service route today | State |
| --- | --- | --- |
| Run a saved, approved model definition | none | Built in #1972 and #2051, both open. |
| Backtest a project strategy | none | API in #2051, screen in #2057, joined there. /evaluation shows recorded studies only. |
| Save scenarios and assumptions for any model | `POST /v1/models/:modelId/scenarios` | No page calls it. On /workspace/models the inputs of any version can be changed and up to four named scenarios compared, but only their runs are stored, not the scenarios. /scenarios is a recorded example. |
| Resume work that the person left unfinished themselves | none | Decisions, questions and copies that wait for the person are on /workspace/access, with their own files not completely sent, reports sent back and applications not submitted. An open calculation or the last run is not listed (#1529). |
| Submit a durable job | `POST /v1/projects/:projectId/jobs` | No page calls it. The service offers it only where an operator has configured calculations (#1521), and has no list of the calculations a project may use. /workspace/jobs lists, reopens and stops jobs, and opens their results. |
| Federation rounds, privacy budget and proof checks | `POST /v1/federation/rounds` | No page calls it. /federations and /evidence show recorded examples. |
| Billing | `POST /v1/billing/checkout` | No page, on purpose: billing and prices are not approved. |
| Create an organization | `POST /v1/organizations` | No page, on purpose: the service refuses it outside the local demo. An operator sets one up. |

## Designs that are not complete

One row for each design issue that was open on 27 December 2026. "Waits for" says what has to happen first. The script checks that each page
exists. It does not check the rest of a row, so read the issue before you start.

| Issue | Pages | Still missing | Waits for |
| --- | --- | --- | --- |
| #82 | `/workspace/models`, `/workspace/runs` | Saved scenarios. /models and /scenarios show examples. | a service route: one that stores scenarios of a project version |
| #83 | `/reviews/record`, `/reviews/bundle` | Withdraw the approval of a model version. The deployment pages show examples; a real deployment needs infrastructure. | can be built now: after #2200, which changes the same page |
| #85 | `/data/uploads`, `/workspace/datasets` | Allow an accepted file for a cash model. /data/rights is a preview in the browser. | an open pull request: #2240, #2243, #2220 |
| #90 | `/funding/payouts` | Reward receipts, contribution evaluation and payouts. | an owner decision: payment operation, approver and rail |
| #92 | none | Rights decisions for the source register; no reviewer is named. | a person or reviewer |
| #94 | `/venture-round-pack`, `/workspace/runs`, `/reviews/bundle` | The older journey from the model builder to the report keeps its runs in the browser tab. | an open pull request: #2169 |
| #95 | `/workspace/access`, `/sign-in`, `/join` | Show a missing profile as its own state. The service gives it the same answer as no membership. | a service route: a separate answer from the access service |
| #96 | `/design-system` | No service is needed. Keyboard focus and lost addresses remain. | an open pull request: #2208, #1937 |
| #98 | `/reviews/bundle`, `/reviews/cash`, `/reviews/record` | The packet and the AI findings on /reviews are examples. No review provider is configured. | a service route: for AI findings |
| #99 | `/reports/scenario-narratives` | Set up and sample generated scenarios; quantiles and paths. | a service route: runs are compared on /workspace/models and /workspace/runs |
| #100 | `/data/uploads` | Register a provider, connect it, renew its credentials, share and measure use. | a service route |
| #101 | `/workspace/runs` | /evidence calls no service. Proof receipts and the privacy budget are not shown. | an owner decision: federation and privacy claims are deferred |
| #102 | `/federations` | Setup, readiness, rounds and recovery. | an owner decision: deferred until a consortium exists |
| #103 | `/evaluation`, `/evaluation/evidence` | Backtests of a project; the recorded experiment results of a project. | an open pull request: #2051, #2237; the experiment list can be built now |
| #106 | `/marketplace` | Listings, licences, entitlements and publishing. | an owner decision: the marketplace is closed for now |
| #108 | `/reports/institutional`, `/reports/documents` | Save a corrected draft. The builder on /reports works in the browser tab only. | can be built now |
| #112 | `/admin`, `/admin/access`, `/admin/activity`, `/admin/activity/exports` | Moderation, appeals, support and security cases. | a service route |
| #1259 | `/resources/evidence-labels` | Correct the design board. | an open pull request: #2199 |
| #1260 | `/workspace/runs` | The page exists. Its design board is out of date and the hand check is not recorded. | an open pull request: #2193 |
| #1261 | `/venture-round-pack` | The page exists. Its design board is out of date; the trace of each figure and the hand check are not recorded. | an open pull request: #2193 |
| #1280 | `/resources/evidence-labels` | The claims lint on the model cards. | an open pull request: #2117, #2156 |
| #1281 | none | Owners and evidence for the most urgent security rows. | a person or reviewer: inventory in #2234 |
| #1282 | none | A published security contact and response time, and a practice run. | an owner decision: mailbox and commitment |
| #1283 | none | A plan made with real credentials, and its review. | infrastructure: cloud project, credentials and spending |
| #1284 | none | Deployment, sign-in and a run on staging. | infrastructure: job record in #2154 |
| #1286 | none | Somebody to sign for findings without a fix. | a person or reviewer |
| #1287 | none | An external test and the decision to open. | a person or reviewer |
| #1291 | none | Archive old claims and the old task list. | an open pull request: #2158 |
| #1292 | `/workspace/runs` | A browser check that opens a second model. | an open pull request: #2163 |
| #1294 | `/venture-round-pack` | Nothing was found missing. The whole journey now runs by keyboard only. | an owner decision: whether the issue is accepted |
| #1295 | `/reviews/bundle` | The page exists. Two of its design documents are missing. | can be built now: documents only |
| #1529 | `/home`, `/workspace/access` | What waits for the person, and the files, reports and applications they left unfinished, are listed. An open calculation is not, and the start page keeps its present form. | an owner decision: the #1250 review |
| #1530 | `/models/builder`, `/scenarios` | Metrics, drafts and comparisons that belong to stored runs. | an owner decision: the #1250 review and a rounding rule |
| #1531 | `/reviews/record` | Study sessions with people. | a person or reviewer: research owner and participants |
| #1532 | `/learn`, `/learn/paths`, `/learn/cash-timing` | Saved progress, attempts, scores and the check after seven days. | an owner decision: the #1250 review, then a service route |
| #1533 | `/resources/model-guides`, `/workspace/models` | The guide of the time beside each stored result. | an owner decision: eligible workflow and reviewer; inventory in #2202 |
| #1534 | `/publications` | Corrections and withdrawals that reach every copy; search by kind. | an owner decision: the #1250 review and a reviewer |

## Pages that call no service for their records

**Workspace pages with controls** (151): `/collaboration`, `/collaboration/assignments`, `/collaboration/discussions/RUN-2292`, `/collaboration/invitations`, `/collaboration/return`, `/collaboration/tasks`, `/community/groups`, `/data`, `/data/adoption`, `/data/connections`, `/data/connector-recovery`, `/data/feeds`, `/data/market-data`, `/data/provider`, `/data/provider-proposals`, `/data/rights`, `/data/sharing`, `/data/sharing/aggregate-preview`, `/data/sharing/grant`, `/data/sharing/grants`, `/data/sharing/methods`, `/data/sharing/review`, `/data/sharing/submission`, `/data/statements`, `/data/usage`, `/deployments`, `/deployments/environments`, `/deployments/jobs`, `/deployments/jobs/mine`, `/deployments/jobs/new`, `/deployments/monitoring`, `/deployments/production`, `/deployments/release`, `/design-system`, `/design-system/checks`, `/design-system/error-summary`, `/design-system/exact-values`, `/design-system/held-decision`, `/design-system/motion`, `/design-system/navigation`, `/design-system/outcome-summary`, `/design-system/retry`, `/design-system/row-actions`, `/design-system/scope-and-provenance`, `/design-system/sharing-method`, `/design-system/states`, `/evaluation`, `/evaluation/allowance-bridge`, `/evaluation/benchmark`, `/evaluation/calendar-reference`, `/evaluation/data-coverage`, `/evaluation/debt-maturities`, `/evaluation/evidence`, `/evaluation/factor-reference`, `/evaluation/fx-reference`, `/evaluation/growth-equity-reference`, `/evaluation/infrastructure-reference`, `/evaluation/liquidity-stress`, `/evaluation/model-classes`, `/evaluation/momentum-reference`, `/evaluation/owner-reference`, `/evaluation/project-finance-reference`, `/evaluation/quoting-reference`, `/evaluation/ranking-backtest`, `/evaluation/recapitalization-reference`, `/evaluation/runway-reference`, `/evaluation/startup-funding`, `/evidence`, `/evidence/execution`, `/evidence/operation`, `/evidence/proof-profile`, `/federations`, `/funding`, `/funding/collection`, `/funding/investment`, `/funding/payouts`, `/funding/requests`, `/governance`, `/governance/analytics`, `/governance/audits`, `/governance/audits/AUD-0061`, `/governance/audits/AUD-0062`, `/governance/audits/AUD-0062/evidence`, `/governance/audits/new`, `/governance/communications`, `/governance/external`, `/governance/issues`, `/governance/issues/ISS-0032`, `/governance/roles`, `/governance/standards`, `/governance/vendor-cases`, `/home/developer`, `/integration-review`, `/issue-designs`, `/issue-designs/[issue]`, `/learn`, `/learn/cash-timing`, `/learn/certificates`, `/learn/keyboard-and-touch`, `/learn/paths`, `/marketplace`, `/marketplace/billing`, `/marketplace/compare`, `/marketplace/developers`, `/marketplace/developers/[slug]`, `/marketplace/entitlements`, `/marketplace/entitlements/request`, `/marketplace/licences`, `/marketplace/preferences`, `/models`, `/models/[slug]`, `/models/[slug]/compare`, `/models/[slug]/results`, `/models/[slug]/versions/[versionId]`, `/models/builder`, `/models/builder/draft`, `/models/claim-fraud-vision/screening`, `/models/fraud-graph/alert-history`, `/models/mine`, `/models/mine/versions`, `/models/re-acquisition-underwriter/refinance`, `/onboarding`, `/portfolio`, `/portfolio/allocations`, `/portfolio/bots`, `/portfolio/insights`, `/portfolio/live`, `/portfolio/orders`, `/portfolio/performance`, `/portfolio/performance/attribution`, `/portfolio/risk`, `/portfolio/transactions`, `/portfolio/watchlist`, `/programme`, `/programme/recovery-check`, `/reports`, `/reports/cash-receipt`, `/reports/disclosure-lineage`, `/reports/saved`, `/reports/saved/RPT-0021`, `/reports/saved/RPT-0021/audience`, `/reports/saved/RPT-0021/deliveries`, `/reports/saved/RPT-0021/deliveries/[deliveryId]/revoke`, `/reports/saved/RPT-0021/schedule`, `/reports/templates`, `/reports/trade-document-evidence`, `/reviews`, `/reviews/approval-request`, `/reviews/operation`, `/scenarios`, `/scenarios/observed`

**Workspace pages to read** (4): `/evidence/[...missing]`, `/federation`, `/models/[slug]/[...view]`, `/workspace/access/sign-in`

**Public pages** (27): `/`, `/about`, `/explore/models`, `/explore/models/[slug]`, `/explore/models/cash-flow-runway`, `/explore/models/securitization-modeler`, `/legal`, `/pricing`, `/privacy`, `/publications`, `/publications/[id]`, `/publications/[id]/[revision]`, `/resources`, `/resources/evidence-labels`, `/resources/guides/[slug]`, `/resources/methods/accretion-dilution`, `/resources/methods/credit-oracle`, `/resources/methods/portfolio-optimiser`, `/resources/methods/real-options-valuation`, `/resources/methods/reversal-detector`, `/resources/methods/runway-calculation`, `/resources/methods/strategy-construction-engine`, `/resources/model-guides`, `/resources/model-guides/[version]`, `/use-cases`, `/use-cases/[slug]`, `/use-cases/forecast-cash-runway`
