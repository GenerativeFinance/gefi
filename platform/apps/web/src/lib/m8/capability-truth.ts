/**
 * Capability truth for /programme (#94). Each row states what the application does today and cites
 * the routes and source files that show it, so a reviewer can check the claim against main.
 * `capability-truth.test.mjs` checks that every cited route and file exists, that each route
 * said to read the owner API mounts the named reader, and that OWNER_API_READERS agrees with the
 * owner-endpoint rows of CAPABILITIES in `capability-register.ts` (#112, read here, not edited).
 *
 * No revision or date is written here (#1288): /programme prints the build it was rendered from,
 * read at build time through the same `commitBuildId` that sets the Next.js build ID (#1209), or
 * "unknown build" when no commit is available.
 */
export type CapabilityTone = "" | "inf" | "wa" | "ol";

export type CapabilityRow = Readonly<{
  capability: string;
  status: string;
  tone: CapabilityTone;
  detail: string;
  /** Workspace or service routes a reader can open to see this. */
  routes: readonly string[];
  /** Source files, relative to the repository's `platform/` directory, that establish it. */
  sources: readonly string[];
}>;

/** Routes that read the owner API, each with the component that does it and the call it makes. */
export const OWNER_API_READERS: readonly Readonly<{ route: string; page: string; reader: string; call: string }>[] = [
  { route: "/workspace", page: "apps/web/src/app/(services)/workspace/page.tsx", reader: "CalculationReader", call: "GET /v1/calculations/{id}" },
  { route: "/workspace/access", page: "apps/web/src/app/(services)/workspace/access/page.tsx", reader: "WorkspaceAccessPanel", call: "GET /v1/auth/me, /v1/projects, /v1/projects/{id}/name" },
  { route: "/workspace/models", page: "apps/web/src/app/(services)/workspace/models/page.tsx", reader: "ProjectModelRegistry", call: "GET /v1/auth/me, /v1/projects" },
  { route: "/workspace/access/project", page: "apps/web/src/app/(services)/workspace/access/project/page.tsx", reader: "ProjectPeople", call: "GET /v1/members, /v1/projects/{id}/grants; PUT grants/{user}; POST grants/{user}/revocations" },
  { route: "/workspace/access/people", page: "apps/web/src/app/(services)/workspace/access/people/page.tsx", reader: "OrganisationPeople", call: "GET /v1/members, /v1/invitations; PUT members/{user}; POST members/{user}/removal, invitations, invitations/{id}/revocations" },
  { route: "/workspace/model-uses", page: "apps/web/src/app/(services)/workspace/model-uses/page.tsx", reader: "ProjectModelUses", call: "GET /v1/auth/me, /v1/projects; /v1/projects/{id}/model-uses/**" },
  { route: "/workspace/runs", page: "apps/web/src/app/(services)/workspace/runs/page.tsx", reader: "RunRecordView", call: "GET /v1/projects/{id}/runs/{id}, attempts, receipts, evidence-reviews; POST model-registry runs and replays" },
  { route: "/workspace/backtests", page: "apps/web/src/app/(services)/workspace/backtests/page.tsx", reader: "ProjectBacktests", call: "GET /v1/auth/me, /v1/projects" },
  { route: "/admin", page: "apps/web/src/app/(workspace)/admin/page.tsx", reader: "WorkspaceAccessPanel", call: "GET /v1/auth/me, /v1/projects, /v1/projects/{id}/name" },
  { route: "/venture-round-pack", page: "apps/web/src/app/(workspace)/venture-round-pack/page.tsx", reader: "RoundPackView", call: "POST /v1/projects/{id}/model-registry/{version}/runs; GET /v1/projects/{id}/runs, attempts, evidence, receipts" },
  { route: "/reviews/bundle", page: "apps/web/src/app/(workspace)/reviews/bundle/page.tsx", reader: "BundleReviewView", call: "GET, POST /v1/projects/{id}/evidence-reviews; GET /v1/projects/{id}/evidence-exports/{kind}/{id}" },
  { route: "/reviews/cash", page: "apps/web/src/app/(workspace)/reviews/cash/page.tsx", reader: "AuthorizedCashReview", call: "GET /v1/financial/cash-runs/{id}/artifact" },
  { route: "/reviews/record", page: "apps/web/src/app/(workspace)/reviews/record/page.tsx", reader: "GovernanceReviewReader", call: "GET /v1/governance/reviews/{id}" },
  { route: "/reports/documents", page: "apps/web/src/app/(workspace)/reports/documents/page.tsx", reader: "GroundedDocumentWorkflow", call: "GET /v1/auth/me, /v1/projects; /v1/generative/** (document routes)" },
  { route: "/data/uploads", page: "apps/web/src/app/(workspace)/data/uploads/page.tsx", reader: "DatasetUploads", call: "/v1/projects/{id}/dataset-uploads/**, /v1/projects/{id}/dated-views/**" },
  { route: "/data/setup", page: "apps/web/src/app/(workspace)/data/setup/page.tsx", reader: "DatasetSetup", call: "/v1/projects/{id}/dataset-setup/**" },
  { route: "/data/cash-plan", page: "apps/web/src/app/(workspace)/data/cash-plan/page.tsx", reader: "CashPlan", call: "/v1/projects/{id}/cash-data/**; POST /v1/financial/cash-runs" },
  { route: "/reports/institutional", page: "apps/web/src/app/(workspace)/reports/institutional/page.tsx", reader: "InstitutionalReports", call: "/v1/projects/{id}/reports/**, /v1/report-copies/**" },
  { route: "/reports/scenario-narratives", page: "apps/web/src/app/(workspace)/reports/scenario-narratives/page.tsx", reader: "ScenarioNarrativeReader", call: "GET /v1/auth/me, /v1/projects; /v1/generative/** (scenario narrative routes)" },
  { route: "/admin/access", page: "apps/web/src/app/(workspace)/admin/access/page.tsx", reader: "AccessControl", call: "/v1/access-changes/**, /v1/access-elevations/**, /v1/access-reviews" },
  { route: "/funding/applications", page: "apps/web/src/app/(workspace)/funding/applications/page.tsx", reader: "FundingRecords", call: "/v1/projects/:projectId/funding/**" },
  { route: "/funding/sponsored", page: "apps/web/src/app/(workspace)/funding/sponsored/page.tsx", reader: "SponsoredWork", call: "/v1/projects/:projectId/funding/sponsored/**" },
  { route: "/funding/awards", page: "apps/web/src/app/(workspace)/funding/awards/page.tsx", reader: "AwardAccounts", call: "/v1/projects/:projectId/funding/awards/**" },
  { route: "/governance/controls", page: "apps/web/src/app/(workspace)/governance/controls/page.tsx", reader: "ControlRegister", call: "/v1/projects/:projectId/control-register/**" },
  { route: "/admin/activity/exports", page: "apps/web/src/app/(workspace)/admin/activity/exports/page.tsx", reader: "AuditExports", call: "/v1/audit-exports/**" },
  { route: "/admin/activity", page: "apps/web/src/app/(workspace)/admin/activity/page.tsx", reader: "AuditActivityReader", call: "GET /v1/audit" },
  { route: "/admin/ai-tokens", page: "apps/web/src/app/(workspace)/admin/ai-tokens/page.tsx", reader: "TokenUsageReader", call: "GET /v1/usage/tokens, /v1/members" },
  { route: "/workspace/datasets", page: "apps/web/src/app/(services)/workspace/datasets/page.tsx", reader: "DatasetRunSelector", call: "/v1/projects/{id}/** (dataset snapshot and valuation routes)" },
  { route: "/workspace/personal", page: "apps/web/src/app/(services)/workspace/personal/page.tsx", reader: "PersonalWorkspace", call: "/v1/personal/** (proposed personal workspace routes; no deployment switches them on)" },
  { route: "/workspace/access/settings", page: "apps/web/src/app/(services)/workspace/access/settings/page.tsx", reader: "ProjectSettings", call: "GET /v1/auth/me, /v1/projects; /v1/projects/{id}/name and /archive (project name and archive routes)" },
  { route: "/workspace/jobs", page: "apps/web/src/app/(services)/workspace/jobs/page.tsx", reader: "ProjectJobs", call: "GET /v1/projects/{id}/jobs; GET /v1/projects/{id}/jobs/{jobId}/result; POST /v1/projects/{id}/jobs/{jobId}/cancellation" },
];

/**
 * Routes in OWNER_API_READERS with no owner-endpoint row in CAPABILITIES, each with its reason.
 * The capability-truth test fails on any other listed route that the register does not hold.
 */
export const OWNER_API_READER_EXCEPTIONS: Readonly<Record<string, string>> = {};

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty", "Twenty-one", "Twenty-two", "Twenty-three", "Twenty-four", "Twenty-five", "Twenty-six", "Twenty-seven", "Twenty-eight", "Twenty-nine", "Thirty", "Thirty-one", "Thirty-two", "Thirty-three", "Thirty-four", "Thirty-five", "Thirty-six", "Thirty-seven", "Thirty-eight", "Thirty-nine", "Forty"];
const routeCount = (n: number) => `${COUNT_WORDS[n] ?? String(n)} routes`;
const viaProxy = OWNER_API_READERS.filter((r) => r.route !== "/workspace").length;

export const CAPABILITY_TRUTH: readonly CapabilityRow[] = [
  {
    capability: "Sign-in and sessions",
    status: "Google sign-in in code",
    tone: "wa",
    detail:
      "/sign-in offers Google sign-in only at https://gefi.io with a configured Google client and owner API; elsewhere it says sign-in is unavailable. The owner API records each session for at most one hour and can end it early. The browser holds an encrypted cookie; outside demo mode the proxy forwards the session to the owner API, which checks it, the identity and project membership. No live sign-in check is recorded here; without a session, access routes show the signed-out state.",
    routes: ["/sign-in", "/workspace/access"],
    sources: [
      "apps/web/src/app/(public)/sign-in/page.tsx",
      "apps/web/src/lib/google-session.ts",
      "apps/web/src/app/api/workspace/access/route.ts",
      "apps/web/src/lib/control-proxy.ts",
    ],
  },
  {
    capability: "Owner API reads",
    status: routeCount(OWNER_API_READERS.length),
    tone: "inf",
    detail:
      `These routes read the owner API: ${COUNT_WORDS[viaProxy]?.toLowerCase() ?? viaProxy} through the server-side proxy, and /workspace from the configured API address. When the API is not configured or does not answer, each shows an unavailable state rather than demo data. Every other workspace screen is a labelled browser-local prototype.`,
    routes: OWNER_API_READERS.map((r) => r.route),
    sources: ["apps/web/src/lib/control-proxy.ts", "apps/web/src/app/api/control/[...path]/route.ts", "apps/web/src/lib/calculation-reader.ts"],
  },
  {
    capability: "Durable persistence",
    status: "Owner API only",
    tone: "inf",
    detail:
      "The owner API stores calculations, cash runs and governance reviews in Postgres. Runs made in Model Builder, Scenario Studio and the report builder live in browser memory and are cleared on reload.",
    routes: ["/models/builder", "/scenarios", "/reports"],
    sources: ["packages/db/src/schema.ts", "apps/web/src/lib/m8/model-workspace.ts"],
  },
  {
    capability: "Integrated ZK proofs",
    status: "Not integrated",
    tone: "",
    detail: "No financial model run carries a proof. Verification shows Not integrated or Simulated pass.",
    routes: ["/design-system"],
    sources: ["apps/web/src/app/(workspace)/design-system/page.tsx"],
  },
  {
    capability: "Standalone FZKML example",
    status: "Exists separately",
    tone: "inf",
    detail: "FZKML-EX-01 is shown on Evidence as a standalone example. It covers no cash-flow, DCF or other financial model.",
    routes: ["/evidence"],
    sources: ["apps/web/src/app/(workspace)/evidence/page.tsx"],
  },
  {
    capability: "Payments, escrow, payouts",
    status: "Not taken",
    tone: "",
    detail:
      "No page takes a payment. Marketplace prices and licences are demo records. The owner API has code to order billing evidence read from a provider; it is not connected to any page.",
    routes: ["/marketplace"],
    sources: ["apps/api/src/billing-evidence.ts"],
  },
  {
    capability: "Live trading or execution",
    status: "Unavailable",
    tone: "ol",
    detail: "Research and paper environments only.",
    routes: [],
    sources: [],
  },
  {
    capability: "External messages",
    status: "Contact form only",
    tone: "wa",
    detail:
      "The public contact form posts to a webhook only when the deployment configures one, and otherwise says it is unavailable. Workspace invites, review requests and report recipients are previews; nothing is sent.",
    routes: ["/contact", "/reports"],
    sources: ["apps/web/src/app/(public)/contact/actions.ts"],
  },
];
