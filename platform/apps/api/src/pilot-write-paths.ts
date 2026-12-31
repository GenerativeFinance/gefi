// Every route of the API that can write, what a request may carry, and what the venture pilot should do with it (#2331).
// This is a record and a proposal. Nothing at run time reads it: the API still applies only pilot-notice.ts.
// docs/security/pilot-write-paths.md is generated from it, and pilot-write-paths.test.ts fails for a route without a row.

/** The most sensitive thing that a request may carry. */
export type Carries = "file" | "amounts" | "text" | "people" | "choice" | "machine";
/**
 * What the pilot should do. `open`: always, because it ends, removes or signs in. `notice`: after this session accepted the
 * synthetic-data notice. `fixture`: only bytes whose digest is on a reviewed list of synthetic files. `off`: not in this pilot.
 */
export type Proposal = "open" | "notice" | "fixture" | "off";
type Group = { title: string; checks: string; rows: readonly (readonly [route: string, carries: Carries, proposal: Proposal])[] };

const project = "/v1/projects/:projectId", upload = `${project}/dataset-uploads`, controls = `${project}/control-register`, funding = `${project}/funding`, application = `${funding}/applications/:applicationId`,
  reports = `${project}/reports`, schedules = `${project}/report-schedules`, registry = `${project}/model-registry/:versionId`, uses = `${project}/model-uses`, comparisons = `${project}/scenario-comparisons`, cash = "/v1/financial/cash-runs", drafts = "/v1/generative/drafts/:id", personal = "/v1/personal",
  audit = "/v1/audit-exports", rounds = "/v1/federation/rounds", reviews = "/v1/governance/reviews";

export const WRITE_PATHS: readonly Group[] = [
  { title: "Sign-in and the notice", checks: "Verified identity. A session belongs to one person and ends on sign-out, removal or expiry.", rows: [
    ["POST /v1/browser-sessions", "choice", "open"], ["POST /v1/browser-sessions/current/acknowledgements", "choice", "open"], ["POST /v1/browser-sessions/current/revocations", "choice", "open"],
    ["POST /v1/users/:userId/browser-sessions/revocations", "choice", "open"]] },
  { title: "Members and access", checks: "Owner or administrator, except that an invited person accepts their own invitation. Another person decides a temporary permission.", rows: [
    ["POST /v1/invitations", "people", "notice"], ["POST /v1/invitations/acceptances", "choice", "open"], ["POST /v1/invitations/:invitationId/revocations", "choice", "open"],
    ["PUT /v1/members/:userId", "choice", "notice"], ["POST /v1/members/:userId/removal", "choice", "open"], [`PUT ${project}/grants/:userId`, "choice", "notice"], [`POST ${project}/grants/:userId/revocations`, "choice", "open"],
    ["POST /v1/access-reviews", "choice", "notice"], ["POST /v1/access-changes", "choice", "notice"], ["POST /v1/access-changes/trials", "choice", "notice"],
    ["POST /v1/access-elevations", "text", "off"], ["POST /v1/access-elevations/:elevationId/decisions", "text", "off"], ["POST /v1/access-elevations/:elevationId/end", "choice", "open"]] },
  { title: "Projects, models and scenarios", checks: "Project grant with the needed permission. Names and descriptions are free text.", rows: [
    ["POST /v1/organizations", "text", "off"], ["POST /v1/projects", "text", "notice"], [`PUT ${project}/name`, "text", "notice"], [`POST ${project}/archive`, "choice", "open"],
    ["POST /v1/models", "text", "notice"], ["POST /v1/models/:modelId/scenarios", "text", "notice"]] },
  { title: "Calculations and replays", checks: "Project permission and the notice. The first two routes also need an approved model version.", rows: [
    [`POST ${registry}/runs`, "amounts", "notice"], [`POST ${registry}/runs/:runId/replays`, "choice", "notice"], [`POST ${comparisons}`, "amounts", "notice"], [`POST ${comparisons}/:comparisonId/revisions`, "amounts", "notice"], [`POST ${comparisons}/:comparisonId/resumptions`, "choice", "notice"], [`POST ${cash}`, "amounts", "notice"], [`POST ${cash}/:id/replays`, "choice", "notice"],
    ["POST /v1/models/:modelId/calculations", "amounts", "off"], ["POST /v1/models/:modelId/validations", "amounts", "off"]] },
  { title: "Uploaded files", checks: "Permission to write datasets, authority for the provider, a source right for the stated purpose, and the declared size and SHA-256. A second person admits the file. Nothing asks for the notice or checks that the file is synthetic.", rows: [
    [`POST ${upload}`, "text", "fixture"], [`POST ${upload}/:uploadId/parts/:number`, "file", "fixture"], [`POST ${upload}/:uploadId/completion`, "choice", "fixture"], [`POST ${upload}/:uploadId/checks`, "amounts", "fixture"],
    [`POST ${upload}/:uploadId/reviews`, "text", "notice"], [`POST ${upload}/:uploadId/withdrawal`, "text", "open"], [`POST ${upload}/expirations`, "choice", "open"], [`POST ${project}/dated-views`, "text", "off"]] },
  { title: "Data sets and their use in a cash model", checks: "Permission to write datasets or model versions. A second person allows a file for a cash model, and the decision names the digest that they read.", rows: [
    [`POST ${project}/dataset-setup/datasets`, "text", "notice"], [`POST ${project}/dataset-setup/datasets/:datasetId/terms`, "choice", "notice"], [`POST ${project}/dataset-setup/senders`, "choice", "notice"],
    [`POST ${project}/cash-data/requests`, "text", "notice"], [`POST ${project}/cash-data/requests/:changeId/decisions`, "text", "notice"], [`POST ${project}/cash-data/policies/:policyId/end`, "text", "open"]] },
  { title: "Reviews of a result", checks: "The reviewer is another person, and the decision names the digest that they read.", rows: [
    [`POST ${project}/evidence-reviews`, "text", "notice"], [`POST ${project}/evidence-reviews/:reviewId/decisions`, "text", "notice"], [`POST ${cash}/:id/reviews`, "text", "notice"], [`POST ${cash}/:id/reviews/:reviewId/decisions`, "text", "notice"],
    [`POST ${project}/questions/:kind/:subjectId`, "text", "notice"]] },
  { title: "Model versions and their evidence", checks: "Owner or administrator with the needed project permission. A bundle is accepted only if every identity in it can be derived again from its bytes and from the code of this deployment.", rows: [
    [`POST ${registry}`, "choice", "notice"], [`POST ${registry}/activations`, "text", "notice"], [`POST ${registry}/activations/:activationId/revocations`, "text", "open"], [`POST ${project}/model-evidence/admission-bundles`, "file", "notice"]] },
  { title: "Approved uses of a model", checks: "Project permission. The validator is another person than the developer, and an issued result names the use it was approved for. Only a validation asks for the notice, because of its name.", rows: [
    [`POST ${uses}`, "text", "off"], [`POST ${uses}/thresholds`, "amounts", "off"], [`POST ${uses}/:id/observations`, "amounts", "off"], [`POST ${uses}/:id/validations`, "text", "off"], [`POST ${uses}/:id/suspensions`, "text", "open"],
    [`POST ${uses}/:id/remediations`, "text", "off"], [`POST ${uses}/:id/reinstatements`, "text", "off"], [`POST ${uses}/:id/dissents`, "text", "off"], [`POST ${uses}/:id/releases`, "text", "off"], [`POST ${uses}/releases/:id/issue`, "choice", "off"],
    [`POST ${uses}/:id/presentations`, "text", "off"]] },
  { title: "Tool requests", checks: "Project grant. A change to a model waits for another person. Asking a tool needs the notice, and deciding or applying a change does not. An agent's call runs the tool's own route as the signed-in person, so that route asks for the notice.", rows: [
    ["POST /v1/mcp", "amounts", "off"],
    ["POST /v1/ai/tools/:tool", "amounts", "off"], ["POST /v1/ai/tools/project_cash", "amounts", "off"], ["POST /v1/ai/changes/:changeId/:action", "text", "off"]] },
  { title: "Backtests", checks: "Project permission. Another person reviews a study version. A preview stores nothing.", rows: [
    [`POST ${project}/backtests/previews`, "amounts", "off"], [`POST ${project}/backtests/comparisons`, "choice", "off"], [`POST ${project}/backtests/studies/:studyId/versions`, "amounts", "off"],
    [`POST ${project}/backtests/studies/:studyId/versions/:version/reviews`, "text", "off"], [`POST ${project}/backtests/studies/:studyId/versions/:version/runs`, "choice", "off"]] },
  { title: "Generated drafts", checks: "Project permission for each step. Starting a draft needs the notice, and revising, reviewing or exporting it does not.", rows: [
    ["POST /v1/generative/attempts", "text", "off"], [`POST ${drafts}/revisions`, "text", "off"], [`POST ${drafts}/reviews`, "text", "off"], [`POST ${drafts}/exports`, "people", "off"]] },
  { title: "Institutional reports", checks: "Project permission. Another person decides, and a copy names its recipient.", rows: [
    [`POST ${reports}`, "text", "off"], [`POST ${reports}/:reportId/decisions`, "amounts", "off"], [`POST ${reports}/:reportId/questions`, "text", "off"], [`POST ${reports}/:reportId/revisions`, "text", "off"],
    [`POST ${reports}/:reportId/withdrawal`, "text", "open"], [`POST ${reports}/:reportId/copies`, "people", "off"], [`POST ${reports}/:reportId/copies/:copyId/decisions`, "text", "off"], [`POST ${reports}/:reportId/copies/:copyId/revocation`, "text", "open"],
    [`POST ${project}/run-impacts/:runId/holds`, "text", "open"], [`POST ${project}/run-impacts/:runId/releases`, "text", "notice"], [`POST ${schedules}`, "people", "off"], [`POST ${schedules}/:scheduleId/versions`, "people", "off"],
    [`POST ${schedules}/:scheduleId/periods`, "choice", "off"], [`POST ${schedules}/:scheduleId/due-periods`, "choice", "off"], [`POST ${schedules}/:scheduleId/periods/:period/copies`, "choice", "off"],
    ["POST /v1/report-copies/:copyId/openings", "choice", "off"], ["POST /v1/report-copies/:copyId/acknowledgment", "choice", "off"]] },
  { title: "Funding records", checks: "Project permission. Amounts, notices, awards and obligations are typed in, and nothing asks for the notice.", rows: [
    [`POST ${funding}/gaps`, "amounts", "off"], [`POST ${funding}/applications`, "amounts", "off"], [`POST ${application}/notices`, "amounts", "off"], [`POST ${application}/reviews`, "text", "off"], [`POST ${application}/exports`, "choice", "off"],
    [`POST ${application}/withdrawal`, "text", "open"], [`POST ${application}/submissions`, "amounts", "off"], [`POST ${application}/obligations`, "amounts", "off"], [`POST ${application}/obligation-events`, "amounts", "off"],
    [`POST ${funding}/gaps/:gapId/comparisons`, "amounts", "off"], [`POST ${funding}/grants/facts`, "text", "off"], [`POST ${funding}/grants/calls`, "text", "off"], [`POST ${funding}/grants/decisions`, "text", "off"], [`POST ${funding}/grants/searches`, "text", "off"],
    [`POST ${funding}/awards/terms`, "amounts", "off"], [`POST ${funding}/awards/receipts`, "amounts", "off"], [`POST ${funding}/awards/expenses`, "amounts", "off"], [`POST ${funding}/awards/charges`, "amounts", "off"],
    [`POST ${funding}/awards/reports`, "text", "off"], [`POST ${funding}/awards/reviews`, "text", "off"], [`POST ${funding}/awards/copies`, "people", "off"],
    [`POST ${funding}/sponsored/offers`, "amounts", "off"], [`POST ${funding}/sponsored/work`, "text", "off"], [`POST ${funding}/sponsored/amounts`, "amounts", "off"]] },
  { title: "Control register", checks: "Project permission and a named scope of entities. Another person tests a control.", rows: [
    [`POST ${controls}/obligations`, "text", "off"], [`POST ${controls}/controls`, "text", "off"], [`POST ${controls}/controls/:controlId/evidence`, "text", "off"], [`POST ${controls}/controls/:controlId/evidence-withdrawals`, "text", "open"],
    [`POST ${controls}/controls/:controlId/tests`, "text", "off"], [`POST ${controls}/controls/:controlId/exceptions`, "text", "off"], [`POST ${controls}/controls/:controlId/case-steps`, "text", "off"], [`POST ${controls}/readers/:userId`, "choice", "off"],
    [`POST ${controls}/controls/:controlId/requests`, "text", "off"], [`POST ${controls}/controls/:controlId/request-withdrawals`, "text", "open"], [`POST ${controls}/files`, "choice", "off"]] },
  { title: "Audit exports", checks: "An auditor needs a grant from an administrator, with a period and subjects.", rows: [
    [`POST ${audit}`, "choice", "off"], [`POST ${audit}/grants`, "text", "off"], [`POST ${audit}/grants/:grantId/revocation`, "text", "open"], [`POST ${audit}/protections`, "text", "off"], [`POST ${audit}/:exportId/pages`, "choice", "off"]] },
  { title: "Jobs", checks: "Project permission. A cancellation is final.", rows: [[`POST ${project}/jobs/:jobId/cancellation`, "choice", "open"], [`POST ${project}/jobs/:jobId/observations`, "machine", "off"]] },
  { title: "Spending limits and costs", checks: "Owner or administrator for a limit, and a project permission for a job. These routes record amounts and never charge anyone.", rows: [
    ["PUT /v1/spending-budgets/:currency", "amounts", "off"], [`POST ${project}/jobs/:jobId/spending/quotes`, "amounts", "off"], [`POST ${project}/jobs/:jobId/spending/approvals`, "amounts", "off"], [`POST ${project}/jobs/:jobId/spending/costs`, "amounts", "off"],
    [`POST ${project}/jobs/:jobId/spending/settlement`, "choice", "off"], [`POST ${project}/jobs/:jobId/spending/invoice-comparisons`, "amounts", "off"]] },
  { title: "Model approval and release", checks: "Named reviewers and a configured deployment identity. Without that configuration the API refuses.", rows: [
    [`POST ${reviews}`, "text", "off"], [`POST ${reviews}/:id/decisions`, "text", "off"], [`POST ${reviews}/:id/findings`, "text", "off"], [`POST ${reviews}/:id/remediation`, "text", "off"],
    ["POST /v1/governance/releases", "text", "off"], ["POST /v1/governance/releases/:id/executions", "machine", "off"]] },
  { title: "Federated training", checks: "Accepts protocol messages of enrolled participants. Aggregation and rounds need the notice, and updates and proofs do not.", rows: [
    [`POST ${rounds}`, "machine", "off"], [`POST ${rounds}/:roundId/updates`, "machine", "off"], [`POST ${rounds}/:roundId/aggregate`, "machine", "off"], [`POST ${rounds}/:roundId/proofs/verify`, "machine", "off"]] },
  { title: "Billing", checks: "Owner or administrator, or the payment provider's signature. Refused unless a provider is configured. The only routes that can reach an outside company.", rows: [
    ["POST /v1/billing/checkout", "choice", "off"], ["POST /v1/billing/reconcile", "choice", "off"], ["POST /v1/billing/webhook", "machine", "off"]] },
  { title: "My workspace", checks: "Refused for everyone unless the deployment switches it on. Creating the workspace and saving a run then carry the notice in the request.", rows: [
    [`POST ${personal}/workspace`, "choice", "off"], [`POST ${personal}/runs`, "amounts", "off"], [`POST ${personal}/runs/:runId/erasure`, "choice", "open"], [`POST ${personal}/sessions`, "choice", "off"], [`POST ${personal}/sessions/current/revocations`, "choice", "open"],
    [`POST ${personal}/reports`, "choice", "off"], [`POST ${personal}/reports/:reportId/versions`, "choice", "off"], [`POST ${personal}/reports/:reportId/versions/:version/self-check`, "choice", "off"]] },
];
