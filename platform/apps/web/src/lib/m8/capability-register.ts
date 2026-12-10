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
    operatorAction: "Provision browser sign-in (#58, #59); until then a bearer credential is injected by the check, not by a login.",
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
    id: "governance-record",
    operation: "Read a submitted governance review under current authorization, keeping current evidence separate from decision history",
    route: "/reviews/record",
    endpoint: "GET /api/control/v1/governance/reviews/:id",
    evidence: "scripts/governance-review-browser-check.mjs",
    environment: "local Next.js + owner API test worktree",
    operatorAction: "Use the canonical owner API with current reviewer assignment and evidence adapters. Source integration and local fixture checks do not establish a provisioned hosted runtime/session; this screen cannot record a decision.",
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
    id: "job-history",
    operation: "Read job history in the shared job contract shape",
    route: "/deployments/jobs",
    endpoint: null,
    evidence: "scripts/job-history-browser-check.mjs",
    environment: "browser-local demo",
    operatorAction: "Needs a durable job history service (#71).",
  },
  {
    id: "experiment-receipt",
    operation: "Read the committed example experiment evidence and run manifest",
    route: "/evidence/experiment",
    endpoint: null,
    evidence: "scripts/experiment-receipt-browser-check.mjs",
    environment: "committed example records",
    operatorAction: "Needs result envelope retrieval (#73) before a tenant's own experiment can be read.",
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
    environment: "local Next.js + owner API test worktree",
    operatorAction: "Needs the subject-scoped feed from #1085 on main and a provisioned owner API with browser sign-in; until then the server can return events the caller cannot read.",
  },
];

export const OBSERVATIONS = observations as Observation[];

export function latestObservation(id: string): Observation | null {
  return OBSERVATIONS.filter((o) => o.capability === id).sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}
