import type { RequestQuota } from "./request-quota.js";
import { z } from "zod";
import type { MemoryStore } from "@gefi/db";
import identityIssuers from "./identity-issuers.json" with { type: "json" };

export type Principal = { userId: string; organizationId: string; subject: string; email: string; role: string };
export type ApiSecurity = { mode: "demo" } | {
  mode: "authenticated";
  audience: string;
  /** Trusted server-side adapter for PR #210's PRIVATE service binding; never client claims. */
  verifyIdentity: (request: Request) => Promise<unknown>;
  checkAvailability?: () => Promise<void>;
  /** Limits changes by each verified person and institution. The runtime always sets it. */
  quota?: RequestQuota;
  /** Serves the Model Context Protocol for agents that act as a signed-in person. Off unless an operator turns it on. */
  agents?: boolean;
  /** Daily tool calls and changes that agents may make for each person. Unset uses DEFAULT_AGENT_BUDGET. */
  agentBudget?: { calls: number; changes: number };
  /** The clock for that budget's UTC day. Tests only. */
  agentClock?: () => number;
  /** Entry of `identity-issuers.json` (dev, staging or prod). Unset accepts only issuers common to every environment. */
  identityEnvironment?: string;
};
export class AccessError extends Error {
  constructor(public status: 401 | 403 | 404 | 429 | 503, message: string, public retryAfterSeconds?: number) { super(message); }
}
const envelope = z.object({
  active: z.literal(true), credential_type: z.literal("user"),
  claims: z.object({ iss: z.string().min(1), sub: z.string().min(1), aud: z.string().min(1), iat: z.number().int(), exp: z.number().int(),
    email: z.string().max(254).nullish().catch(null), email_verified: z.boolean().nullish().catch(null) }),
});
/** Who the private verifier says the caller is. Only an invitation uses the email; every other route goes by `subject`. */
export type VerifiedIdentity = { subject: string; email: string | null; emailVerified: boolean };
type IssuerEntry = { kind: "oidc" | "github-oauth"; issuer: string; subjectPrefix: string; subjectPattern: string };
const issuerConfig = identityIssuers as unknown as { environments: Record<string, { issuers: IssuerEntry[] }> };
/** Accepted issuers for one environment of `identity-issuers.json`, the same file as the gefi-auth verifier's
 * `issuers.json` (#1272). Without an environment, only issuers every environment accepts (the most restrictive set). */
export function acceptedIssuers(environment?: string): IssuerEntry[] {
  if (environment !== undefined) {
    if (!Object.hasOwn(issuerConfig.environments, environment)) throw new AccessError(503, "identity_environment_unknown");
    return issuerConfig.environments[environment]!.issuers;
  }
  const all = Object.values(issuerConfig.environments).map(e => e.issuers);
  return (all[0] ?? []).filter(entry => all.every(list => list.some(other => JSON.stringify(other) === JSON.stringify(entry))));
}
/** Whether an identity subject is a person's GitHub or Google account in some environment. A service or missing subject is not. */
export function isPersonSubject(subject: string | null | undefined) {
  return !!subject && Object.values(issuerConfig.environments).some(({ issuers }) => issuers.some(({ subjectPrefix, subjectPattern }) =>
    subject.startsWith(`${subjectPrefix}|`) && new RegExp(subjectPattern).test(subject.slice(subjectPrefix.length + 1))));
}
export async function verifiedIdentity(request: Request, security: Exclude<ApiSecurity,{mode:"demo"}>): Promise<VerifiedIdentity> {
  const credential = request.headers.get("authorization") ?? "";
  if (credential.length > 4103 || !/^Bearer (?:gho_[A-Za-z0-9]+|[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)$/.test(credential)) {
    throw new AccessError(401, "unauthorized");
  }
  let result: unknown;
  try { result = await security.verifyIdentity(request); }
  catch (error) { if (error instanceof AccessError) throw error; throw new AccessError(503,"identity_verifier_unavailable"); }
  const parsed = envelope.safeParse(result);
  const now = Math.floor(Date.now()/1000);
  const kind = credential.startsWith("Bearer gho_") ? "github-oauth" : "oidc";
  const entry = parsed.success ? acceptedIssuers(security.identityEnvironment).find(e => e.kind === kind && e.issuer === parsed.data.claims.iss) : undefined;
  const subject = parsed.success && entry && parsed.data.claims.sub.startsWith(`${entry.subjectPrefix}|`)
    ? parsed.data.claims.sub.slice(entry.subjectPrefix.length + 1) : undefined;
  if (!parsed.success || !entry || subject === undefined || !new RegExp(entry.subjectPattern).test(subject) ||
      parsed.data.claims.aud !== security.audience || parsed.data.claims.iat > now ||
      parsed.data.claims.exp <= now || parsed.data.claims.exp > now+300 || parsed.data.claims.exp <= parsed.data.claims.iat || parsed.data.claims.exp-parsed.data.claims.iat > 300) {
    throw new AccessError(401,"unauthorized");
  }
  const { sub, email, email_verified } = parsed.data.claims;
  return { subject: sub, email: email ?? null, emailVerified: email_verified === true };
}
export async function verifiedSubject(request: Request, security: Exclude<ApiSecurity,{mode:"demo"}>): Promise<string> {
  return (await verifiedIdentity(request, security)).subject;
}
export function currentPrincipal(state: MemoryStore, subject: string, organizationId: string): Principal {
  const user = state.users.find(u => u.identitySubject === subject && !u.disabledAt);
  const membership = user && state.memberships.find(m => m.userId === user.id && m.organizationId === organizationId.toLowerCase() && !m.removedAt);
  if (!user || !membership || !["owner","admin","analyst","developer","regulator","viewer","reviewer","support"].includes(membership.role)) throw new AccessError(403,"membership_required");
  return { userId:user.id,organizationId:membership.organizationId,subject,email:user.email,role:membership.role };
}
export function isCashRoute(method: string, path: string) {
  return method === "POST" && (path === "/v1/financial/cash-runs" || path === "/v1/ai/tools/project_cash" || /^\/v1\/financial\/cash-runs\/[^/]+\/replays$/.test(path)) ||
    method === "GET" && (path === "/v1/financial/cash-runs" || path === "/v1/financial/cash-projects" ||
      /^\/v1\/financial\/(cash-projects\/[^/]+\/contexts|cash-runs\/[^/]+(\/artifact|\/explanations\/first-shortfall|\/historical|\/replays\/[^/]+)?)$/.test(path));
}

/** Project-scoped review of one exact cash result; project grants decide who may review. */
export function isCashReviewRoute(method: string, path: string) {
  const review = /^\/v1\/financial\/cash-runs\/[^/]+\/reviews/;
  return method === "GET" && new RegExp(review.source + "(?:\\/[^/]+(?:\\/export)?)?$").test(path) ||
    method === "POST" && new RegExp(review.source + "(?:\\/[^/]+\\/decisions)?$").test(path);
}

/** Stored institutional reports (#1551-#1553, #1556). Project grants decide what a member may do in a project; a named
 * recipient reaches only their own approved copies. */
export function isReportRoute(method: string, path: string) {
  const report = /^\/v1\/projects\/[^/]+\/reports/.source, copies = /^\/v1\/report-copies/.source;
  return method === "GET" && new RegExp(`${report}(?:/[^/]+(?:/files|/copies/[^/]+)?)?$|${copies}$|^/v1/report-questions$|^/v1/projects/[^/]+/report-schedules$|^/v1/projects/[^/]+/run-impacts/[^/]+$`).test(path) ||
    method === "POST" && new RegExp(`${report}(?:/[^/]+/(?:decisions|revisions|withdrawal|copies|questions)|/[^/]+/copies/[^/]+/(?:decisions|revocation))?$|${copies}/[^/]+/(?:openings|acknowledgment)$|^/v1/projects/[^/]+/run-impacts/[^/]+/(?:holds|releases)$|^/v1/projects/[^/]+/report-schedules(?:/[^/]+/(?:versions|due-periods|periods(?:/[^/]+/copies)?))?$`).test(path);
}

/** Stored funding applications (#1569-#1573). The service checks project grants; the route only keeps support staff out. */
export function isFundingRoute(method: string, path: string) {
  const funding = /^\/v1\/projects\/[^/]+\/funding/.source, application = `${funding}/applications/[^/]+`;
  return method === "GET" && new RegExp(`^(?:${funding}/shortlist|${funding}/awards(?:/unspent/[^/]+)?|${funding}/sponsored|${funding}/grants(?:/comparisons/[^/]+)?|${funding}/gaps(?:/[^/]+(?:/comparisons)?)?|${application}(?:/audit|/review-copy|/working-copy)?)$`).test(path) ||
    method === "POST" && new RegExp(`^(?:${funding}/applications|${funding}/awards/(?:terms|receipts|expenses|charges|reports|reviews|copies)|${funding}/sponsored/(?:offers|work|amounts)|${funding}/gaps(?:/[^/]+/comparisons)?|${funding}/grants/(?:facts|calls|decisions|searches)|${application}/(?:notices|reviews|exports|withdrawal|submissions|obligations|obligation-events))$`).test(path);
}

/** Questions about a cash result or a funding application (#1558). The service checks project grants; the route only keeps support staff out. */
export function isQuestionRoute(method: string, path: string) {
  return method === "GET" && path === "/v1/questions" || ["GET", "POST"].includes(method) && /^\/v1\/projects\/[^/]+\/questions\/[^/]+\/[^/]+$/.test(path);
}

/** Saved scenario comparisons (#2310). The service checks project grants and who made one. */
export function isScenarioComparisonRoute(method: string, path: string) {
  const comparisons = /^\/v1\/projects\/[^/]+\/scenario-comparisons/.source;
  return method === "GET" && new RegExp(`^${comparisons}(?:/[^/]+)?$`).test(path) || method === "POST" && new RegExp(`^${comparisons}(?:/[^/]+/(?:revisions|resumptions))?$`).test(path);
}

/** Audit exports (#1557). The service checks who may decide and who holds a grant; the route only keeps support staff out. */
export function isAuditExportRoute(method: string, path: string) {
  return method === "GET" && path === "/v1/audit-exports" ||
    method === "POST" && /^\/v1\/audit-exports(?:\/grants(?:\/[^/]+\/revocation)?|\/protections|\/[^/]+\/pages)?$/.test(path);
}

/** Uploaded files in quarantine (#1536) and the dated views over them (#1538). The service checks project grants; the route only keeps support staff out. */
export function isDatasetUploadRoute(method: string, path: string) {
  const uploads = /^\/v1\/projects\/[^/]+\/dataset-uploads/.source, views = /^\/v1\/projects\/[^/]+\/dated-views/.source;
  return method === "GET" && new RegExp(`${uploads}(?:/[^/]+/rows)?$|${views}(?:/[^/]+(?:/input)?)?$`).test(path) ||
    method === "POST" && new RegExp(`${uploads}(?:/expirations|/[^/]+/(?:parts/[^/]+|completion|checks|reviews|withdrawal))?$|${views}$`).test(path);
}

/** An institution's own datasets, their terms and who may send files (#1536). The service checks project grants and who manages the project. */
export function isDatasetSetupRoute(method: string, path: string) {
  return method === "GET" && /^\/v1\/projects\/[^/]+\/dataset-setup(?:\/datasets\/[^/]+\/uses)?$/.test(path) ||
    method === "POST" && /^\/v1\/projects\/[^/]+\/dataset-setup\/(?:senders|datasets(?:\/[^/]+\/terms)?)$/.test(path);
}

/** Which accepted files a cash model may use (#1536). The service checks project grants; the route only keeps support staff out. */
export function isCashDataRoute(method: string, path: string) {
  return method === "GET" && /^\/v1\/projects\/[^/]+\/cash-data$/.test(path) ||
    method === "POST" && /^\/v1\/projects\/[^/]+\/cash-data\/(?:requests(?:\/[^/]+\/decisions)?|policies\/[^/]+\/end)$/.test(path);
}

/** The stored control register of one project (#1555). The service checks project grants; the route only keeps support staff out. */
export function isControlRoute(method: string, path: string) {
  const register = /^\/v1\/projects\/[^/]+\/control-register/.source;
  return method === "GET" && new RegExp(`${register}(?:/audit)?$`).test(path) ||
    method === "POST" && new RegExp(`${register}/(?:obligations|controls|files|readers/[^/]+|controls/[^/]+/(?:evidence|evidence-withdrawals|requests|request-withdrawals|tests|exceptions|case-steps))$`).test(path);
}

/** #1264: review of one evidence bundle. Project grants and the reviewer rules decide the rest. */
export function isEvidenceReviewRoute(method: string, path: string) {
  // An export (#1267) hands out what an approved review covers, under the same role rule as reading the review.
  if (method === "GET" && /^\/v1\/projects\/[^/]+\/evidence-exports\/[^/]+\/[^/]+$/.test(path)) return true;
  const reviews = /^\/v1\/projects\/[^/]+\/evidence-reviews/;
  return method === "GET" && new RegExp(reviews.source + "(?:\\/[^/]+)?$").test(path) ||
    method === "POST" && new RegExp(reviews.source + "(?:\\/[^/]+\\/decisions)?$").test(path);
}

/** Project-scoped activation and revocation of one admitted model version capability. */
export function isModelActivationRoute(method: string, path: string) {
  return method === "POST" && /^\/v1\/projects\/[^/]+\/model-registry\/[^/]+\/activations(?:\/[^/]+\/revocations)?$/.test(path);
}

/** Adding a model version that GeFi has approved to one project, and the list of those versions (#1276). */
export function isModelVersionRoute(method: string, path: string) {
  return method === "POST" && /^\/v1\/projects\/[^/]+\/model-registry\/[^/]+$/.test(path) ||
    method === "GET" && /^\/v1\/projects\/[^/]+\/approved-model-versions$/.test(path);
}

/** Operator adoption of a financial-tier admission bundle into one project (owner or admin, plus project grants). */
export function isEvidenceAdoptionRoute(method: string, path: string) {
  return method === "POST" && /^\/v1\/projects\/[^/]+\/model-evidence\/admission-bundles$/.test(path);
}

export function isValuationRunRoute(method: string, path: string) {
  return method === "POST" && /^\/v1\/projects\/[^/]+\/model-registry\/[^/]+\/runs$/.test(path);
}

/** #1265: replay of one stored valuation run, and the read of that replay. Project replay grants decide the rest. */
export function isValuationReplayRoute(method: string, path: string) {
  const replays = /^\/v1\/projects\/[^/]+\/model-registry\/[^/]+\/runs\/[^/]+\/replays/;
  return method === "POST" && new RegExp(replays.source + "$").test(path) ||
    method === "GET" && new RegExp(replays.source + "\\/[^/]+$").test(path);
}

/** Evidence-only job lifecycle observations: supervisors append, project readers retrieve. */
export function isJobObservationRoute(method: string, path: string) {
  return (method === "GET" || method === "POST") && /^\/v1\/projects\/[^/]+\/jobs\/[^/]+\/observations$/.test(path);
}

/** Who may stop a job, besides needing `jobs:write` on its project. */
export const JOB_CANCELLER_ROLES: readonly Principal["role"][] = ["owner", "admin", "analyst", "developer"];

/** The jobs of one project: members read them and their results, and those who may submit work may stop it (#1522). */
export function isJobRoute(method: string, path: string) {
  return method === "GET" && /^\/v1\/projects\/[^/]+\/jobs(?:\/[^/]+(?:\/result)?)?$/.test(path) ||
    method === "POST" && /^\/v1\/projects\/[^/]+\/jobs(?:\/[^/]+\/cancellation)?$/.test(path);
}

/** Quote, cap, cost and settlement of one job, and the organisation's spending budgets (#1523). Null for any other route. */
export function spendRouteRoles(method: string, path: string): readonly Principal["role"][] | null {
  const change = method === "POST" && /^\/v1\/projects\/[^/]+\/jobs\/[^/]+\/spending\/(quotes|approvals|costs|settlement|invoice-comparisons)$/.exec(path)?.[1];
  if (change === "quotes") return JOB_CANCELLER_ROLES;
  if (change && change !== "approvals") return ["owner", "admin", "developer"];
  if (change || method === "GET" && path === "/v1/spending-budgets" || method === "PUT" && /^\/v1\/spending-budgets\/[^/]+$/.test(path)) return ["owner", "admin"];
  if (method === "GET" && /^\/v1\/projects\/[^/]+\/jobs\/[^/]+\/spending$/.test(path)) return ["owner", "admin", "analyst", "developer", "viewer", "regulator"];
  return null;
}

export function isProjectEvidenceRoute(method: string, path: string) {
  return method === "GET" && (/^\/v1\/projects\/[^/]+\/(model-registry|datasets)(?:\/[^/]+)?$/.test(path) ||
    /^\/v1\/projects\/[^/]+\/model-registry\/[^/]+\/(runs|contract)$/.test(path) ||
    /^\/v1\/projects\/[^/]+\/(runs|attempts|receipts|experiments|evidence)\/[^/]+(?:\/(artifact|publication))?$/.test(path) ||
    // #82: a receipt's producer warnings use the same authorized artifact read as /artifact.
    /^\/v1\/projects\/[^/]+\/receipts\/[^/]+\/warnings$/.test(path));
}

/** Opening a browser session (#1273): the one route an identity token may call without a session id. */
export function isBrowserSessionCreateRoute(method: string, path: string) {
  return method === "POST" && path === "/v1/browser-sessions";
}

/** #1543: the model-use register. Project permissions decide the rest inside each transaction. */
export function isModelUseRoute(method: string, path: string) {
  const under = /^\/v1\/projects\/[^/]+\/model-uses(\/.*)?$/.exec(path);
  if (!under) return false;
  const rest = under[1] ?? "";
  return method === "GET" ? /^(?:|\/[^/]+)$/.test(rest)
    : method === "POST" && /^(?:|\/thresholds|\/releases\/[^/]+\/issue|\/[^/]+\/(?:observations|releases|validations|reinstatements|suspensions|remediations|dissents|presentations))$/.test(rest);
}
/** #1548: the project backtest routes. Project permissions decide the rest inside each transaction. */
export function isBacktestRoute(method: string, path: string) {
  const under = /^\/v1\/projects\/[^/]+\/backtests(\/.*)?$/.exec(path);
  if (!under) return false;
  const rest = under[1] ?? "";
  return method === "GET" ? /^(?:|\/runs\/[^/]+|\/studies\/[^/]+\/versions\/[^/]+)$/.test(rest)
    : method === "POST" && /^\/(?:previews|comparisons|studies\/[^/]+\/versions(?:\/[^/]+\/(?:reviews|runs))?)$/.test(rest);
}

/** Project creation, archiving and grants (#1276). These run in the administration transaction, not the ordinary one. */
export function isProjectAdministrationRoute(method: string, path: string) {
  return method === "POST" && (path === "/v1/projects" || /^\/v1\/projects\/[^/]+\/(archive|grants\/[^/]+\/revocations)$/.test(path)) ||
    // Temporary access that a second person approves (#1517).
    method === "GET" && path === "/v1/access-elevations" || method === "POST" && /^\/v1\/access-elevations(\/[^/]+\/(decisions|end))?$/.test(path) ||
    method === "GET" && /^\/v1\/projects\/[^/]+\/grants$/.test(path) ||
    method === "PUT" && /^\/v1\/projects\/[^/]+\/grants\/[^/]+$/.test(path);
}

/** Accepting an invitation (#1276): the one route for a verified identity that is not a member yet. Exact path only. */
export function isInvitationAcceptanceRoute(method: string, path: string) {
  return method === "POST" && path === "/v1/invitations/acceptances";
}

/** Members, roles and invitations (#1276). These run in the member administration transaction. */
export function isMemberAdministrationRoute(method: string, path: string) {
  return method === "GET" && (path === "/v1/members" || path === "/v1/invitations" || path === "/v1/access-changes") ||
    method === "POST" && (path === "/v1/access-changes" || path === "/v1/access-changes/trials") ||
    method === "PUT" && /^\/v1\/members\/[^/]+$/.test(path) ||
    method === "POST" && (path === "/v1/invitations" || /^\/v1\/(members\/[^/]+\/removal|invitations\/[^/]+\/revocations)$/.test(path));
}

/** Complete allowlist for today's canonical routes. New feature modules must declare policy. */
export function authorizeRoute(principal: Principal, method: string, path: string): void {
  // #1273: every member opens and ends their own browser session; owners and admins end another member's.
  if (isBrowserSessionCreateRoute(method, path) || method === "POST" && path === "/v1/browser-sessions/current/revocations") return;
  // #1293: every member reads their own session and accepts the synthetic-data notice on it.
  if (method === "GET" && path === "/v1/browser-sessions/current" || method === "POST" && path === "/v1/browser-sessions/current/acknowledgements") return;
  // #1529: every member reads which decisions wait for them. Only what their role and grants let them decide now is listed.
  if (method === "GET" && path === "/v1/open-work") return;
  if (method === "POST" && /^\/v1\/users\/[^/]+\/browser-sessions\/revocations$/.test(path)) {
    if (["owner", "admin"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  // Every member may connect an agent. Each tool call is authorized again as the route it stands for.
  if (method === "POST" && path === "/v1/mcp") return;
  // Every member reads their own agent receipts; the route returns no one else's.
  if (method === "GET" && path === "/v1/agent/receipts") return;
  if (path === "/v1/access-reviews") {
    if (method === "POST" && ["owner", "admin"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if(path.startsWith('/v1/generative/')) {
    if(method==='GET'&&/^\/v1\/generative\/(drafts\/[^/]+|attempts)$/.test(path)&&['owner','admin','analyst','developer','reviewer','viewer','regulator'].includes(principal.role))return;
    if(method==='POST'&&/^\/v1\/generative\/drafts\/[^/]+\/reviews$/.test(path)&&['owner','admin','analyst','reviewer'].includes(principal.role))return;
    if(method==='POST'&&/^\/v1\/generative\/(attempts|drafts\/[^/]+\/(revisions|exports))$/.test(path)&&['owner','admin','analyst','developer'].includes(principal.role))return;
    throw new AccessError(403,'permission_denied');
  }
  const governanceRead=method==='GET'&&/^\/v1\/governance\/reviews\/[^/]+(?:\/artifacts\/[^/]+)?$/.test(path);
  const governanceReview=method==='POST'&&/^\/v1\/governance\/reviews\/[^/]+\/(decisions|findings|remediation)$/.test(path);
  if (isCashReviewRoute(method, path) || isEvidenceReviewRoute(method, path)) {
    const decision = method === "POST" && path.endsWith("/decisions");
    if (principal.role === "support") throw new AccessError(403, "permission_denied");
    if (method === "GET" || decision || ["owner", "admin", "analyst", "developer"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if (isModelUseRoute(method, path)) {
    const anyReader = method === "GET" || /\/(?:presentations|dissents)$/.test(path), decides = /\/(?:validations|reinstatements)$/.test(path);
    if (principal.role !== "support" && (anyReader || ["owner", "admin", "analyst", "developer"].includes(principal.role) || decides && principal.role === "reviewer")) return;
    throw new AccessError(403, "permission_denied");
  }
  if (isBacktestRoute(method, path)) {
    const reads = method === "GET" || path.endsWith("/comparisons"), reviews = path.endsWith("/reviews");
    if (principal.role !== "support" && (reads || ["owner", "admin", "analyst", "developer"].includes(principal.role) || reviews && principal.role === "reviewer")) return;
    throw new AccessError(403, "permission_denied");
  }
  if (isScenarioComparisonRoute(method, path)) {
    // Saving and resuming lead to runs, so they need the roles of a run.
    if (principal.role !== "support" && method === "GET" || ["owner", "admin", "analyst", "developer"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if (isControlRoute(method, path) || isFundingRoute(method, path) || isQuestionRoute(method, path) || isDatasetUploadRoute(method, path) || isCashDataRoute(method, path) || isDatasetSetupRoute(method, path) || isAuditExportRoute(method, path)) {
    if (principal.role === "support") throw new AccessError(403, "permission_denied");
    return;
  }
  if (isReportRoute(method, path)) {
    if (principal.role === "support") throw new AccessError(403, "permission_denied");
    // Reading, a recipient's own copy, and a reviewer's decision, revocation or error record need no authoring role.
    const reviewing = /\/(?:decisions|questions|holds|releases)$/.test(path), own = path.startsWith("/v1/report-copies");
    if (method === "GET" || reviewing || own || ["owner", "admin", "analyst", "developer"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if (isModelActivationRoute(method, path) || isModelVersionRoute(method, path) || isEvidenceAdoptionRoute(method, path) || isProjectAdministrationRoute(method, path) || isMemberAdministrationRoute(method, path)) {
    if (["owner", "admin"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if (isJobRoute(method, path)) {
    if (["reviewer", "support"].includes(principal.role)) throw new AccessError(403, "permission_denied");
    if (method === "GET" || JOB_CANCELLER_ROLES.includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  const spenders = spendRouteRoles(method, path);
  if (spenders) {
    if (spenders.includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if (isJobObservationRoute(method, path)) {
    if (["reviewer", "support"].includes(principal.role)) throw new AccessError(403, "permission_denied");
    if (method === "GET" || ["owner", "admin", "developer"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if(['reviewer','support'].includes(principal.role)) {
    if(governanceRead||(principal.role==='reviewer'&&governanceReview))return;
    // #1265: a reviewer may replay a stored valuation run before deciding, but starts no run of their own.
    if (principal.role === "reviewer" && (isValuationReplayRoute(method, path) ||
        method === "GET" && (isCashRoute(method, path) || isProjectEvidenceRoute(method, path)))) return;
    throw new AccessError(403,'permission_denied');
  }
  if (isProjectEvidenceRoute(method, path)) return;
  if (isCashRoute(method, path) || isValuationRunRoute(method, path) || isValuationReplayRoute(method, path)) {
    if (method === "GET" || ["owner", "admin", "analyst", "developer"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  // #82: any member may read a granted project's name history; only owners and admins rename.
  if (/^\/v1\/projects\/[^/]+\/name$/.test(path)) {
    if (method === "GET") return;
    if (method === "PUT" && ["owner", "admin"].includes(principal.role)) return;
    throw new AccessError(403, "permission_denied");
  }
  if(method==='GET'&&path==='/v1/entitlements')return;
  if((method==='POST'&&['/v1/billing/checkout','/v1/billing/reconcile'].includes(path)||method==='GET'&&(['/v1/billing/summary','/v1/billing/products'].includes(path)||/^\/v1\/billing\/operations\/[0-9a-f-]{36}\/receipts$/.test(path)))&&['owner','admin'].includes(principal.role))return;
  // Who used how many AI tokens names people, so it is for the administrators.
  if (method === "GET" && path === "/v1/usage/tokens" && ["owner", "admin"].includes(principal.role)) return;
  if(governanceRead||governanceReview)return;
  if(method==='POST'&&path==='/v1/governance/reviews'&&['owner','admin','analyst','developer'].includes(principal.role))return;
  if(method==='POST'&&path==='/v1/governance/releases'&&['owner','admin'].includes(principal.role))return;
  if(method==='POST'&&/^\/v1\/governance\/releases\/[^/]+\/executions$/.test(path)&&['owner','admin'].includes(principal.role))return;
  if (method === "GET" && /^\/v1\/(auth\/me|projects|models|audit|artifacts\/[^/]+|ai\/changes\/[^/]+|calculations\/[^/]+|models\/[^/]+\/privacy-budget|federation\/rounds\/[^/]+)$/.test(path)) return;
  if (method === "POST" && /^\/v1\/federation\/rounds\/[^/]+\/updates$/.test(path)) throw new AccessError(403,"participant_credentials_required");
  const modelMutation = /^\/v1\/(models|models\/[^/]+\/(scenarios|calculations|validations)|ai\/tools\/[^/]+|ai\/changes\/[^/]+\/(review|apply|cancel))$/.test(path);
  const federationMutation = /^\/v1\/federation\/rounds(?:\/[^/]+\/(aggregate|proofs\/verify))?$/.test(path);
  if (method === "POST" && modelMutation && ["owner","admin","analyst","developer"].includes(principal.role)) return;
  if (method === "POST" && federationMutation && ["owner","admin","developer"].includes(principal.role)) return;
  throw new AccessError(403,"permission_denied");
}

/** Consume PR #210's private Cloudflare binding without reimplementing OAuth. */
export function privateBindingVerifier(binding: { fetch(request: Request): Promise<Response> }) {
  return async (request: Request): Promise<unknown> => {
    const response = await binding.fetch(new Request("https://gefi-auth/v1/verify", {
      method:"POST", headers:{Authorization:request.headers.get("authorization") ?? ""},
      signal:AbortSignal.timeout(6000), redirect:"manual",
    }));
    if (response.status === 401) {
      // Preserve the verifier's distinct assurance refusal (#1272); every other 401 stays `unauthorized`.
      let code: unknown;
      try { code = (await response.json() as { error?: unknown })?.error; } catch { code = undefined; }
      throw new AccessError(401, code === "mfa_required" ? "mfa_required" : "unauthorized");
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new AccessError(503, "identity_verifier_unavailable");
    }
    return response.json();
  };
}

/** Routes whose service opens its own transactions and checks the caller again inside them. */
export function opensOwnTransactions(method: string, path: string) {
  return isBacktestRoute(method, path) || isCashRoute(method, path) || isCashReviewRoute(method, path) || isModelActivationRoute(method, path) ||
    isModelUseRoute(method, path) || isModelVersionRoute(method, path) || isEvidenceAdoptionRoute(method, path) ||
    isJobObservationRoute(method, path) || spendRouteRoles(method, path) !== null || isProjectEvidenceRoute(method, path) ||
    isValuationRunRoute(method, path) || isValuationReplayRoute(method, path) || isEvidenceReviewRoute(method, path) || isReportRoute(method, path) ||
    isControlRoute(method, path) || isFundingRoute(method, path) || isQuestionRoute(method, path) || isScenarioComparisonRoute(method, path) ||
    isDatasetUploadRoute(method, path) || isCashDataRoute(method, path) || isDatasetSetupRoute(method, path) || isAuditExportRoute(method, path) ||
    isJobRoute(method, path) || path.startsWith("/v1/generative/") || path.startsWith("/v1/governance/") || path.startsWith("/v1/billing/") ||
    path === "/v1/entitlements";
}
