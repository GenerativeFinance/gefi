// #112: the operations the web app actually performs, where each is evidenced, and what an operator must do next.
// An observation is recorded only when its check was run at the stated revision; otherwise the register says so.
import observations from "./capability-observations.json" with { type: "json" };

export type Environment =
  | "browser-local demo"
  | "local Next.js + synthetic owner upstream"
  | "local Next.js + owner API on PostgreSQL"
  | "local Next.js + owner API test worktree"
  | "committed example records"
  | "local Next.js server";

export interface Capability {
  id: string;
  operation: string;
  route: string;
  /** The request the browser makes, or null when the operation never leaves the browser. */
  endpoint: string | null;
  evidence: string;
  environment: Environment;
  /** What is still needed before this can be exercised against a provisioned deployment. */
  operatorAction: string;
}

export interface Observation {
  capability: string;
  revision: string;
  date: string;
  command: string;
  result: "passed" | "failed";
  summary: string;
}

export const CAPABILITIES: Capability[] = [
  {
    id: "workspace-access",
    operation: "Read the effective identity and current project grants; recheck on tab return and clear private selection on loss",
    route: "/workspace/access",
    endpoint: "GET /api/workspace/access → owner /v1/auth/me + /v1/projects",
    evidence: "scripts/workspace-access-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Provision browser sign-in (#61). Owner authentication and PostgreSQL persistence (#58, #59) are closed; until a login exists, the check injects a bearer credential.",
  },
  {
    id: "project-names",
    operation: "Show the stored name of each project that the session can open; print the ID alone when there is no name or it cannot be read",
    route: "/admin",
    endpoint: "GET /api/control/v1/projects/:projectId/name",
    evidence: "scripts/workspace-access-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Provision browser sign-in (#61) and repeat with a real tenant session.",
  },
  {
    id: "cash-artifact",
    operation: "Download the selected cash run's stored artifact and refuse a superseded one",
    route: "/workspace",
    endpoint: "GET /api/control/v1/financial/cash-runs/:id/artifact",
    evidence: "scripts/cash-transport-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Point API_INTERNAL_URL at a provisioned owner API and repeat with a real tenant session.",
  },
  {
    id: "cash-receipt",
    operation: "Check a cash receipt file in the browser: 24 UTC periods, artifact bytes, digest and scope",
    route: "/reports/cash-receipt",
    endpoint: null,
    evidence: "scripts/cash-receipt-browser-check.mjs",
    environment: "browser-local demo",
    operatorAction: "Tenant receipts need authorized server retrieval (#83); today the user supplies the file.",
  },
  {
    id: "authorized-cash-review",
    operation: "Calculate, review and export an authorized cash result with version-bound approval",
    route: "/reviews/cash",
    endpoint: "/api/control/** (owner financial and review routes)",
    evidence: "scripts/authorized-cash-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires an empty PostgreSQL database and the owner API; identity is fixture bearer tokens, not a login.",
  },
  {
    id: "dataset-uploads",
    operation: "Send a file for a dataset, compare it with the sender's own totals, have a second person accept it, withdraw it, and store dated views",
    route: "/data/uploads",
    endpoint: "/api/control/v1/projects/:projectId/dataset-uploads/** and /api/control/v1/projects/:projectId/dated-views/**",
    evidence: "scripts/dataset-uploads-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL and the owner API; identity is fixture bearer tokens, not a login.",
  },
  {
    id: "dataset-setup",
    operation: "Say who may send an institution's own files, create a dataset, and set, change or end its terms",
    route: "/data/setup",
    endpoint: "/api/control/v1/projects/:projectId/dataset-setup/**",
    evidence: "scripts/dataset-setup-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL and the owner API; identity is fixture bearer tokens, not a login.",
  },
  {
    id: "cash-data",
    operation: "Ask to use accepted files in a cash model, have a second person decide, end the use, and calculate an allowed scenario",
    route: "/data/cash-plan",
    endpoint: "/api/control/v1/projects/:projectId/cash-data/** and /api/control/v1/financial/cash-runs",
    evidence: "scripts/cash-data-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL, the owner API and an admitted cash component; identity is fixture bearer tokens, not a login.",
  },
  {
    id: "institutional-reports",
    operation: "Prepare, review, disclose, open, correct and withdraw a stored report built from an approved cash run",
    route: "/reports/institutional",
    endpoint: "/api/control/v1/projects/:projectId/reports/** and /api/control/v1/report-copies/**",
    evidence: "scripts/institutional-reports-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL and the owner API with the cash producer; identity is fixture bearer tokens, not a login.",
  },
  {
    id: "project-model-registry",
    operation: "List the current project's models and versions under current grants; refuse ungranted projects and missing versions",
    route: "/workspace/models",
    endpoint: "GET /api/workspace/access → owner /v1/auth/me + /v1/projects",
    evidence: "scripts/project-model-registry-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Provision browser sign-in (#61); until then a bearer credential is injected by the check, not by a login.",
  },
  {
    id: "project-access",
    operation: "List who in the organisation can open one project; give, change, end and remove a person's access",
    route: "/workspace/access/project",
    endpoint: "GET /api/control/v1/members · GET /api/control/v1/projects/:id/grants · PUT /api/control/v1/projects/:id/grants/:user · POST /api/control/v1/projects/:id/grants/:user/revocations",
    evidence: "scripts/project-people-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires an empty PostgreSQL database, a pinned Python runtime and admission bundles for the shared fixture; identities are fixture bearer tokens, not a login.",
  },
  {
    id: "organisation-people",
    operation: "List the members of the organisation; change a role, remove a person, and make or withdraw an invitation",
    route: "/workspace/access/people",
    endpoint: "GET /api/control/v1/members · GET /api/control/v1/invitations · PUT /api/control/v1/members/:user · POST /api/control/v1/members/:user/removal · POST /api/control/v1/invitations · POST /api/control/v1/invitations/:id/revocations",
    evidence: "scripts/organisation-people-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires an empty PostgreSQL database, a pinned Python runtime and admission bundles for the shared fixture; identities are fixture bearer tokens, not a login.",
  },
  {
    id: "project-model-uses",
    operation: "List a project's model uses, read one, see the result allowed for a purpose, and approve, suspend, remediate, reinstate or object under current project grants",
    route: "/workspace/model-uses",
    endpoint: "GET /api/workspace/access → owner /v1/auth/me + /v1/projects · /api/control/v1/projects/:projectId/model-uses/**",
    evidence: "scripts/project-model-uses-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Run an owner API on PostgreSQL with migration 0050 and provision browser sign-in (#61). Thresholds, uses, observations and releases are registered through the API only.",
  },
  {
    id: "project-backtests",
    operation: "Save, preview, review, run, reopen and compare strategy backtests on synthetic prices under current project grants",
    route: "/workspace/backtests",
    endpoint: "GET /api/workspace/access → owner /v1/auth/me + /v1/projects · /api/control/v1/projects/:projectId/backtests/**",
    evidence: "scripts/project-backtests-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Set GEFI_BACKTEST_PYTHON on an owner API with migration 0088 and provision browser sign-in (#61); until then the API answers that backtests are unavailable.",
  },
  {
    id: "run-record",
    operation: "Open one stored run with its twelve evidence items, verify its stored output, ask for a new run or an exact replay, and compare two runs",
    route: "/workspace/runs",
    endpoint: "GET /api/control/v1/projects/:id/{runs,attempts,receipts,evidence-reviews} · POST /api/control/v1/projects/:id/model-registry/:version/runs[/:run/replays]",
    evidence: "scripts/run-record-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires an empty PostgreSQL database, a pinned Python runtime and the admission bundles of the financial CI lane; identity is fixture bearer tokens, not a login.",
  },
  {
    id: "venture-round-pack",
    operation: "Calculate and reopen a venture valuation (GF-M32), its range, a runway (GF-M38) and a customer plan (GF-M31) as stored runs, then request their review",
    route: "/venture-round-pack",
    endpoint: "POST /api/control/v1/projects/:id/model-registry/:version/runs · GET /api/control/v1/projects/:id/runs/:run",
    evidence: "scripts/venture-round-pack-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires the same prepared project as the evidence review: an empty PostgreSQL database, a pinned Python runtime, admission bundles for the three models, and operator-seeded grants. Identities are fixture bearer tokens, not a login.",
  },
  {
    id: "evidence-review",
    operation: "Read a result's evidence bundle and reviews, request and record an independent decision for one use, and download and check the approved evidence pack",
    route: "/reviews/bundle",
    endpoint: "GET, POST /api/control/v1/projects/:id/evidence-reviews[/:review/decisions] · GET /api/control/v1/projects/:id/evidence-exports/:kind/:run",
    evidence: "scripts/evidence-review-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires an empty PostgreSQL database, a pinned Python runtime and the admission bundles of the financial CI lane; identities are fixture bearer tokens, not a login. Reviewer grants are seeded by the fixture.",
  },
  {
    id: "governance-record",
    operation: "Read a submitted governance review under current authorization, keeping current evidence separate from decision history",
    route: "/reviews/record",
    endpoint: "GET /api/control/v1/governance/reviews/:id",
    evidence: "scripts/governance-review-browser-check.mjs",
    environment: "local Next.js + owner API test worktree",
    operatorAction: "Use the canonical owner API with current reviewer assignment and evidence adapters. Source integration and local fixture checks do not establish a provisioned hosted runtime/session. Decisions are recorded by the separate review actions below.",
  },
  {
    id: "governance-actions",
    operation: "Record findings, remediation, decisions and release authorizations on a loaded review; the owner API authorizes each, and the record is re-read after every response",
    route: "/reviews/record",
    endpoint: "POST /api/control/v1/governance/reviews/:id/{findings,remediation,decisions} · POST /api/control/v1/governance/releases[/:id/executions]",
    evidence: "scripts/governance-actions-browser-check.mjs",
    environment: "local Next.js + owner API test worktree",
    operatorAction: "Run against a provisioned owner API with real reviewer assignments and browser sign-in (#61); scoped audit history remains with #83.",
  },
  {
    id: "grounded-documents",
    operation: "Read grounded document drafts, compare memo revisions against their cited owner records, and save a corrected draft as a new revision",
    route: "/reports/documents",
    endpoint: "/api/control/v1/generative/** (owner generative document routes)",
    evidence: "scripts/memo-revision-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "The check replays synthetic owner captures (#833 fixture), and scripts/draft-correction-browser-check.mjs saves a correction through the real service code over a memory store; run them against a provisioned generative owner API with a signed-in reviewer before treating this as deployed.",
  },
  {
    id: "scenario-narratives",
    operation: "Read scenario narratives scoped to the caller's projects, with their lifecycle state",
    route: "/reports/scenario-narratives",
    endpoint: "/api/control/v1/generative/** (owner scenario narrative routes)",
    evidence: "scripts/scenario-narrative-scope-browser-check.mjs",
    environment: "local Next.js + owner API test worktree",
    operatorAction: "The check runs the API's scenario-lifecycle fixture in-process; a provisioned generative owner API and browser sign-in are still needed.",
  },
  {
    id: "dataset-versions",
    operation: "Choose an exact dataset version and carry it into the next action and Back navigation",
    route: "/data",
    endpoint: null,
    evidence: "scripts/dataset-versions-browser-check.mjs",
    environment: "browser-local demo",
    operatorAction: "Needs the dataset registry contract (#85) before versions are read from a service.",
  },
  {
    id: "dataset-run-selection",
    operation: "Choose an authorized valuation and an exact provider-enrolled dataset snapshot for a new run",
    route: "/workspace/datasets",
    endpoint: "/api/control/v1/projects/:projectId/** (owner dataset snapshot and valuation routes)",
    evidence: "scripts/dataset-run-selection-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Point API_INTERNAL_URL at a provisioned owner API and repeat with a real tenant session.",
  },
  {
    id: "project-jobs",
    operation: "Reopen a project's durable jobs, read their recorded state and result, and ask for a stop",
    route: "/workspace/jobs",
    endpoint: "/api/control/v1/projects/:projectId/jobs (list, record, result and cancellation)",
    evidence: "scripts/project-jobs-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Point API_INTERNAL_URL at a provisioned owner API and repeat with a real tenant session. No job is submitted here: dispatch waits for #1521.",
  },
  {
    id: "job-history",
    operation: "Read job history in the shared job contract shape",
    route: "/deployments/jobs",
    endpoint: null,
    evidence: "scripts/job-history-browser-check.mjs",
    environment: "browser-local demo",
    operatorAction: "No job-history service is read; the page renders typed snapshot examples (#71 is closed and concerns billing). The evidence check now follows the renamed 'Inspect recovered job sample' entry on /deployments.",
  },
  {
    id: "experiment-receipt",
    operation: "Read the committed example experiment evidence and run manifest",
    route: "/evidence/experiment",
    endpoint: null,
    evidence: "scripts/experiment-receipt-browser-check.mjs",
    environment: "committed example records",
    operatorAction: "Experiment-result schemas and ingestion (#73) are closed; without a link to a stored result this page reads committed example records. A run record's experiment history link opens the project's stored results here (#2313).",
  },
  {
    id: "shared-reflow",
    operation: "Inspect the recorded narrow-screen and named-table checks, then verify the current routes and revision",
    route: "/home",
    endpoint: null,
    evidence: "scripts/reflow-browser-check.mjs",
    environment: "local Next.js server",
    operatorAction: "Native browser zoom and screen-reader speech remain manual checks.",
  },
  {
    id: "audit-activity",
    operation: "Read organization activity exactly as GET /v1/audit returns it for the caller, oldest first, up to 100 events",
    route: "/admin/activity",
    endpoint: "/api/control/v1/audit",
    evidence: "scripts/audit-activity-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "The subject-scoped feed (#1085) and the /admin entry link (#1194) are on main. Needs a provisioned owner API with browser sign-in (#61); the check injects a bearer credential for synthetic identities against the real GET /v1/audit handler on an in-memory store.",
  },
  {
    id: "access-control",
    operation: "Show what a change of someone's access ends, make exactly that change with a receipt, decide on temporary project access as a second person, and record an access review",
    route: "/admin/access",
    endpoint: "/api/control/v1/access-changes/**, /api/control/v1/access-elevations/** and /api/control/v1/access-reviews",
    evidence: "scripts/access-control-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL and the owner API; identity is fixture bearer tokens, not a login.",
  },
  {
    id: "funding-records",
    operation: "Calculate a dated funding gap from approved cash results, prepare a funding application for a second person to approve, save the approved file, and record what a funder answered and what an award requires",
    route: "/funding/applications",
    endpoint: "/api/control/v1/projects/:projectId/funding/**",
    evidence: "scripts/funding-records-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL, the owner API and the cash producer; identity is fixture bearer tokens, not a login. Only a fictional funder is accepted, and nothing is submitted.",
  },
  {
    id: "grant-shortlist",
    operation: "Compare calls for grants with a project's own facts and its stored funding gap, and keep a private shortlist with a decision, a person responsible and an open question for each call",
    route: "/funding/applications",
    endpoint: "/api/control/v1/projects/:projectId/funding/grants/**",
    evidence: "scripts/grant-shortlist-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL, the owner API and the cash producer; identity is fixture bearer tokens, not a login. Calls are typed in by a person, only a fictional funder is accepted, and no funder is contacted.",
  },
  {
    id: "award-accounts",
    operation: "Compare what a funder promised with what arrived and what was spent, split a cost between awards, and prepare a report that a second person approves before its file is made for a recipient",
    route: "/funding/awards",
    endpoint: "/api/control/v1/projects/:projectId/funding/awards/**",
    evidence: "scripts/award-accounts-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL, the owner API and the cash producer; identity is fixture bearer tokens, not a login. People type in the entries, only a fictional recipient is accepted, and nothing is paid or sent.",
  },
  {
    id: "sponsored-work",
    operation: "Offer research or a task to invited people, take it on, hand in work for a stored version, have someone independent decide, dispute it, and record documents about money",
    route: "/funding/sponsored",
    endpoint: "/api/control/v1/projects/:projectId/funding/sponsored/**",
    evidence: "scripts/sponsored-work-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL and the owner API; identity is fixture bearer tokens, not a login. Everyone and everything offered is fictional, nothing is paid, and accepted work approves no model.",
  },
  {
    id: "control-register",
    operation: "Record which made-up obligations apply, the controls and evidence that answer them, requests for that evidence, independent tests, time-limited exceptions and cases, let a reader see part of it, and save it as a file",
    route: "/governance/controls",
    endpoint: "/api/control/v1/projects/:projectId/control-register/**",
    evidence: "scripts/control-register-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL and the owner API; identity is fixture bearer tokens, not a login. Only synthetic obligations are accepted until the scope review of #1254.",
  },
  {
    id: "audit-exports",
    operation: "Give a member time-limited access to export the audit history, keep records out of exports, fix an export, read it page by page and check a saved copy in the browser",
    route: "/admin/activity/exports",
    endpoint: "/api/control/v1/audit-exports/**",
    evidence: "scripts/audit-exports-browser-check.mjs",
    environment: "local Next.js + owner API on PostgreSQL",
    operatorAction: "Requires PostgreSQL and the owner API; identity is fixture bearer tokens, not a login. No monitoring destination is connected.",
  },
  {
    id: "ai-token-usage",
    operation: "Read an organization's monthly AI tokens, use by member, project and model, calls with unknown use and bought credits, as an owner or admin",
    route: "/admin/ai-tokens",
    endpoint: "/api/control/v1/usage/tokens",
    evidence: "scripts/token-usage-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "No AI provider is connected (#1257) and no allowance is set, so a real organization sees no use. Point API_INTERNAL_URL at a provisioned owner API and repeat with a real owner session.",
  },
  {
    id: "personal-workspace",
    operation: "Create My workspace (Only you), save a run of the six-input runway example with consent, list saved runs, reopen one and save a new version; say that saving is not offered when the deployment refuses",
    route: "/workspace/personal",
    endpoint: "/api/control/v1/personal/** (personal workspace routes; no deployment switches them on)",
    evidence: "scripts/personal-workspace-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Not offered on any deployment: the owner approved personal workspaces for a staging pilot under #1256 (docs/personal-workspace.md; counsel has not reviewed) and no deployment switches them on, so the page answers that saving is not available. The check runs against a fake owner held to the shared contract, with a simulated identity and synthetic figures only; it does not exercise the owner API or a sign-in.",
  },
  {
    id: "project-settings",
    operation: "Read a permitted project's name and earlier names; as an owner or administrator, rename it on top of the version shown, or archive it after a tick",
    route: "/workspace/access/settings",
    endpoint: "/api/control/v1/projects/{projectId}/name and /archive",
    evidence: "scripts/project-settings-browser-check.mjs",
    environment: "local Next.js + synthetic owner upstream",
    operatorAction: "Needs a provisioned owner API with browser sign-in (#61). The check runs against a fake owner with a simulated identity; a unit test compares its answers with the real name and archive routes (#82, #1276) on an in-memory store.",
  },
];

export const OBSERVATIONS = observations as Observation[];

export function latestObservation(id: string, observations: readonly Observation[] = OBSERVATIONS): Observation | null {
  // Observations are appended in order, so on the same date the later entry is the newer reading.
  return [...observations].reverse().filter((o) => o.capability === id).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}
