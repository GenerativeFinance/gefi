// #58: every route the canonical API registers is classified, and every tenant-protected route is
// checked against PostgreSQL for anonymous access, another tenant's credential, forged tenant/role
// headers, and a member presenting another tenant's identifiers. A route added without a
// classification fails the inventory check, so it cannot ship without an authorization decision.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { readFileSync } from "node:fs";
import { postgresRepository } from "../src/repository";
import { DATABASE_ROLES } from "../src/row-level-security";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client";
import type { BacktestProducer } from "../../../apps/api/src/backtest-producer";
import { createApp } from "../../../apps/api/src/index";
import { insertAuditEvents } from "./audit-event-fixture";

const url = process.env.TEST_AUTH_DATABASE_URL;
// #1274: with TEST_AUTH_APPLICATION_ROLE=1 the URL must name a superuser; the suite then creates the restricted roles
// (scripts/setup-database-roles.sql) and serves every route through gefi_app, so forced row-level security is on.
const applicationRole = process.env.TEST_AUTH_APPLICATION_ROLE === "1";

/** Unauthenticated by design. Each has its own gate, named here. */
const PUBLIC: Record<string, string> = {
  "GET /live": "process liveness only",
  "GET /health": "process health only",
  "GET /ready": "readiness without tenant data",
  "POST /v1/billing/webhook": "provider-signed payload (billing-signature.ts), no bearer",
};
/** For a verified identity without a membership: anonymous 401, another tenant's invitation 404 (member-administration.test.ts). */
const IDENTITY = ["POST /v1/invitations/acceptances"];
/** My workspace (#1256): for a verified identity, with or without a membership. Guarded by the module's own middleware
 * (apps/api/src/personal/routes.ts): anonymous 401, and 403 for everyone unless the deployment switches it on. Two-identity
 * isolation is proven in personal-workspace.test.ts. */
const PERSONAL = ["GET /v1/personal/workspace", "POST /v1/personal/workspace", "POST /v1/personal/runs", "GET /v1/personal/runs",
  "GET /v1/personal/runs/:runId", "GET /v1/personal/runs/:runId/versions/:version",
  "POST /v1/personal/sessions", "POST /v1/personal/sessions/current/revocations",
  "POST /v1/personal/reports", "GET /v1/personal/reports", "GET /v1/personal/reports/:reportId", "POST /v1/personal/reports/:reportId/versions",
  "POST /v1/personal/reports/:reportId/versions/:version/self-check", "GET /v1/personal/reports/:reportId/versions/:version/export",
  "POST /v1/personal/runs/:runId/erasure", "GET /v1/personal/activity"];
/** Tenant-protected: anonymous 401, another tenant 403, never another tenant's identifiers. */
const TENANT = [
  "POST /v1/browser-sessions", "POST /v1/browser-sessions/current/revocations", "GET /v1/browser-sessions/current", "POST /v1/browser-sessions/current/acknowledgements", "POST /v1/users/:userId/browser-sessions/revocations",
  "GET /v1/auth/me", "POST /v1/organizations", "POST /v1/models", "GET /v1/models",
  "POST /v1/models/:modelId/scenarios", "POST /v1/models/:modelId/calculations", "GET /v1/calculations/:calculationId",
  "POST /v1/models/:modelId/validations", "GET /v1/models/:modelId/privacy-budget", "GET /v1/usage/tokens", "GET /v1/audit",
  "GET /v1/billing/products", "POST /v1/billing/checkout", "GET /v1/entitlements", "GET /v1/billing/summary",
  "POST /v1/billing/reconcile", "GET /v1/billing/operations/:operationId/receipts",
  "POST /v1/governance/reviews", "GET /v1/governance/reviews/:id", "GET /v1/governance/reviews/:id/artifacts/:artifactId",
  "POST /v1/governance/reviews/:id/decisions", "POST /v1/governance/reviews/:id/findings",
  "POST /v1/governance/reviews/:id/remediation", "POST /v1/governance/releases", "POST /v1/governance/releases/:id/executions",
  "POST /v1/generative/attempts", "GET /v1/generative/attempts", "GET /v1/generative/drafts/:id",
  "POST /v1/generative/drafts/:id/revisions", "POST /v1/generative/drafts/:id/reviews", "POST /v1/generative/drafts/:id/exports",
  "POST /v1/financial/cash-runs", "POST /v1/ai/tools/project_cash", "GET /v1/financial/cash-runs",
  "GET /v1/financial/cash-projects", "GET /v1/financial/cash-projects/:id/contexts", "GET /v1/financial/cash-runs/:id",
  "POST /v1/financial/cash-runs/:id/reviews", "GET /v1/financial/cash-runs/:id/reviews",
  "GET /v1/financial/cash-runs/:id/reviews/:reviewId", "POST /v1/financial/cash-runs/:id/reviews/:reviewId/decisions",
  "GET /v1/financial/cash-runs/:id/reviews/:reviewId/export", "GET /v1/financial/cash-runs/:id/explanations/first-shortfall",
  "GET /v1/financial/cash-runs/:id/artifact",
  "GET /v1/projects/:projectId/reports", "POST /v1/projects/:projectId/reports", "GET /v1/projects/:projectId/reports/:reportId",
  "GET /v1/projects/:projectId/reports/:reportId/files", "POST /v1/projects/:projectId/reports/:reportId/decisions",
  "POST /v1/projects/:projectId/reports/:reportId/revisions", "POST /v1/projects/:projectId/reports/:reportId/withdrawal",
  "POST /v1/projects/:projectId/reports/:reportId/copies", "GET /v1/projects/:projectId/reports/:reportId/copies/:copyId",
  "POST /v1/projects/:projectId/reports/:reportId/copies/:copyId/decisions", "POST /v1/projects/:projectId/reports/:reportId/copies/:copyId/revocation",
  "GET /v1/projects/:projectId/run-impacts/:runId", "POST /v1/projects/:projectId/run-impacts/:runId/holds", "POST /v1/projects/:projectId/run-impacts/:runId/releases",
  "POST /v1/projects/:projectId/reports/:reportId/questions", "GET /v1/report-questions", "GET /v1/projects/:projectId/report-schedules", "POST /v1/projects/:projectId/report-schedules", "POST /v1/projects/:projectId/report-schedules/:scheduleId/versions",
  "POST /v1/projects/:projectId/report-schedules/:scheduleId/periods", "POST /v1/projects/:projectId/report-schedules/:scheduleId/due-periods", 
  "GET /v1/projects/:projectId/dataset-setup", "GET /v1/projects/:projectId/dataset-setup/datasets/:datasetId/uses", "POST /v1/projects/:projectId/dataset-setup/senders", "POST /v1/projects/:projectId/dataset-setup/datasets", "POST /v1/projects/:projectId/dataset-setup/datasets/:datasetId/terms",
  "GET /v1/projects/:projectId/cash-data", "POST /v1/projects/:projectId/cash-data/requests", "POST /v1/projects/:projectId/cash-data/requests/:changeId/decisions", "POST /v1/projects/:projectId/cash-data/policies/:policyId/end",
  "GET /v1/projects/:projectId/dated-views", "GET /v1/projects/:projectId/dated-views/:viewId", "GET /v1/projects/:projectId/dated-views/:viewId/input", "POST /v1/projects/:projectId/dated-views",
  "GET /v1/projects/:projectId/funding/gaps", "GET /v1/projects/:projectId/funding/gaps/:gapId", "GET /v1/projects/:projectId/funding/gaps/:gapId/comparisons", "POST /v1/projects/:projectId/funding/gaps/:gapId/comparisons", "POST /v1/projects/:projectId/funding/gaps", "GET /v1/questions", "GET /v1/projects/:projectId/questions/:kind/:subjectId", "POST /v1/projects/:projectId/questions/:kind/:subjectId",
  "GET /v1/audit-exports", "POST /v1/audit-exports", "POST /v1/audit-exports/grants", "POST /v1/audit-exports/grants/:grantId/revocation", "POST /v1/audit-exports/protections", "POST /v1/audit-exports/:exportId/pages",
  "GET /v1/projects/:projectId/dataset-uploads", "GET /v1/projects/:projectId/dataset-uploads/:uploadId/rows", "POST /v1/projects/:projectId/dataset-uploads", "POST /v1/projects/:projectId/dataset-uploads/:uploadId/parts/:number", "POST /v1/projects/:projectId/dataset-uploads/:uploadId/completion", "POST /v1/projects/:projectId/dataset-uploads/:uploadId/checks", "POST /v1/projects/:projectId/dataset-uploads/:uploadId/reviews", "POST /v1/projects/:projectId/dataset-uploads/:uploadId/withdrawal", "POST /v1/projects/:projectId/dataset-uploads/expirations",
  "GET /v1/projects/:projectId/control-register", "GET /v1/projects/:projectId/control-register/audit", "POST /v1/projects/:projectId/control-register/obligations", "POST /v1/projects/:projectId/control-register/controls", "POST /v1/projects/:projectId/control-register/files", "POST /v1/projects/:projectId/control-register/controls/:controlId/requests", "POST /v1/projects/:projectId/control-register/controls/:controlId/request-withdrawals", "POST /v1/projects/:projectId/control-register/controls/:controlId/evidence", "POST /v1/projects/:projectId/control-register/controls/:controlId/evidence-withdrawals", "POST /v1/projects/:projectId/control-register/controls/:controlId/tests", "POST /v1/projects/:projectId/control-register/controls/:controlId/exceptions", "POST /v1/projects/:projectId/control-register/controls/:controlId/case-steps", "POST /v1/projects/:projectId/control-register/readers/:userId",
  "GET /v1/projects/:projectId/funding/sponsored", "POST /v1/projects/:projectId/funding/sponsored/offers", "POST /v1/projects/:projectId/funding/sponsored/work", "POST /v1/projects/:projectId/funding/sponsored/amounts",
  "GET /v1/projects/:projectId/funding/awards", "GET /v1/projects/:projectId/funding/awards/unspent/:day", "POST /v1/projects/:projectId/funding/awards/terms", "POST /v1/projects/:projectId/funding/awards/receipts", "POST /v1/projects/:projectId/funding/awards/expenses", "POST /v1/projects/:projectId/funding/awards/charges", "POST /v1/projects/:projectId/funding/awards/reports", "POST /v1/projects/:projectId/funding/awards/reviews", "POST /v1/projects/:projectId/funding/awards/copies",
  "GET /v1/projects/:projectId/funding/grants", "GET /v1/projects/:projectId/funding/grants/comparisons/:gapId", "POST /v1/projects/:projectId/funding/grants/facts", "POST /v1/projects/:projectId/funding/grants/calls", "POST /v1/projects/:projectId/funding/grants/decisions", "POST /v1/projects/:projectId/funding/grants/searches",
  "GET /v1/projects/:projectId/funding/shortlist", "GET /v1/projects/:projectId/funding/applications/:applicationId", "GET /v1/projects/:projectId/funding/applications/:applicationId/audit", "GET /v1/projects/:projectId/funding/applications/:applicationId/review-copy", "GET /v1/projects/:projectId/funding/applications/:applicationId/working-copy", "POST /v1/projects/:projectId/funding/applications", "POST /v1/projects/:projectId/funding/applications/:applicationId/notices", "POST /v1/projects/:projectId/funding/applications/:applicationId/reviews", "POST /v1/projects/:projectId/funding/applications/:applicationId/exports", "POST /v1/projects/:projectId/funding/applications/:applicationId/withdrawal", "POST /v1/projects/:projectId/funding/applications/:applicationId/submissions", "POST /v1/projects/:projectId/funding/applications/:applicationId/obligations", "POST /v1/projects/:projectId/funding/applications/:applicationId/obligation-events",
  "POST /v1/projects/:projectId/report-schedules/:scheduleId/periods/:period/copies", "GET /v1/report-copies", "POST /v1/report-copies/:copyId/openings", "POST /v1/report-copies/:copyId/acknowledgment",
  "GET /v1/financial/cash-runs/:id/historical", "POST /v1/financial/cash-runs/:id/replays",
  "GET /v1/financial/cash-runs/:id/replays/:replayId",
  "GET /v1/projects", "GET /v1/projects/:projectId/:resource/:resourceId/:view?",
  "GET /v1/projects/:projectId/name", "PUT /v1/projects/:projectId/name",
  "GET /v1/projects/:projectId/model-registry/:view?", "POST /v1/projects/:projectId/model-registry/:versionId/activations",
  "GET /v1/projects/:projectId/datasets/:datasetId?",
  "POST /v1/projects/:projectId/model-registry/:versionId/activations/:activationId/revocations",
  "POST /v1/projects/:projectId/model-evidence/admission-bundles",
  "GET /v1/projects/:projectId/approved-model-versions", "POST /v1/projects/:projectId/model-registry/:versionId",
  "POST /v1/projects/:projectId/model-registry/:versionId/runs",
  "GET /v1/projects/:projectId/scenario-comparisons", "POST /v1/projects/:projectId/scenario-comparisons", "GET /v1/projects/:projectId/scenario-comparisons/:comparisonId",
  "POST /v1/projects/:projectId/scenario-comparisons/:comparisonId/revisions", "POST /v1/projects/:projectId/scenario-comparisons/:comparisonId/resumptions",
  "GET /v1/projects/:projectId/model-registry/:versionId/runs", "GET /v1/projects/:projectId/model-registry/:versionId/contract",
  "POST /v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays",
  "GET /v1/projects/:projectId/model-registry/:versionId/runs/:runId/replays/:replayId",
  "POST /v1/projects/:projectId/evidence-reviews", "GET /v1/projects/:projectId/evidence-reviews",
  "GET /v1/projects/:projectId/evidence-reviews/:reviewId", "POST /v1/projects/:projectId/evidence-reviews/:reviewId/decisions",
  "GET /v1/projects/:projectId/evidence-exports/:kind/:subjectId",
  "GET /v1/projects/:projectId/jobs/:jobId/observations", "POST /v1/projects/:projectId/jobs/:jobId/observations",
  "GET /v1/projects/:projectId/jobs", "GET /v1/projects/:projectId/jobs/:jobId", "POST /v1/projects/:projectId/jobs/:jobId/cancellation",
  "GET /v1/spending-budgets", "PUT /v1/spending-budgets/:currency", "GET /v1/projects/:projectId/jobs/:jobId/spending",
  ...["quotes", "approvals", "costs", "settlement", "invoice-comparisons"].map(part => `POST /v1/projects/:projectId/jobs/:jobId/spending/${part}`),
  "GET /v1/members", "PUT /v1/members/:userId", "POST /v1/members/:userId/removal",
  "GET /v1/invitations", "POST /v1/invitations", "POST /v1/invitations/:invitationId/revocations",
  "POST /v1/projects", "POST /v1/projects/:projectId/archive", "GET /v1/projects/:projectId/grants",
  "PUT /v1/projects/:projectId/grants/:userId", "POST /v1/projects/:projectId/grants/:userId/revocations", "POST /v1/access-reviews",
  "GET /v1/open-work", "GET /v1/access-changes", "POST /v1/access-changes", "POST /v1/access-changes/trials", "GET /v1/access-elevations", "POST /v1/access-elevations", "POST /v1/access-elevations/:elevationId/decisions", "POST /v1/access-elevations/:elevationId/end",
  "POST /v1/mcp", "GET /v1/agent/receipts", "POST /v1/ai/tools/:tool", "GET /v1/ai/changes/:changeId", "POST /v1/ai/changes/:changeId/:action", "GET /v1/artifacts/:artifactId",
  "POST /v1/federation/rounds", "GET /v1/federation/rounds/:roundId", "POST /v1/federation/rounds/:roundId/updates",
  "POST /v1/federation/rounds/:roundId/aggregate", "POST /v1/federation/rounds/:roundId/proofs/verify",
  "GET /v1/projects/:projectId/model-uses", "POST /v1/projects/:projectId/model-uses", "POST /v1/projects/:projectId/model-uses/thresholds",
  "GET /v1/projects/:projectId/model-uses/:id", "POST /v1/projects/:projectId/model-uses/releases/:id/issue",
  ...["observations", "releases", "validations", "reinstatements", "suspensions", "remediations", "dissents", "presentations"]
    .map(action => `POST /v1/projects/:projectId/model-uses/:id/${action}`),
  "GET /v1/projects/:projectId/backtests", "POST /v1/projects/:projectId/backtests/previews", "POST /v1/projects/:projectId/backtests/comparisons",
  "GET /v1/projects/:projectId/backtests/runs/:key", "POST /v1/projects/:projectId/backtests/studies/:studyId/versions",
  "GET /v1/projects/:projectId/backtests/studies/:studyId/versions/:version",
  "POST /v1/projects/:projectId/backtests/studies/:studyId/versions/:version/reviews",
  "POST /v1/projects/:projectId/backtests/studies/:studyId/versions/:version/runs",
];

const orgA = randomUUID(), orgB = randomUUID(), userA = randomUUID(), userB = randomUUID();
const modelA = randomUUID(), modelB = randomUUID(), roundA = randomUUID(), roundB = randomUUID();
const ids = { A: [orgA, modelA, roundA, "project-alpha"], B: [orgB, modelB, roundB, "project-beta"] };
let admin: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>, tenants: TenantClient;
// The backtest routes answer 503 without a producer, which would hide their project checks. No request here may reach a calculation.
const calculations: string[] = [];
const refused = (name: string) => async () => { calculations.push(name); throw new Error("no calculation belongs in this matrix"); };
const producer = { approved: { produce: refused("run") }, preview: refused("preview"), compare: refused("compare") } as unknown as BacktestProducer;
const security = {
  mode: "authenticated" as const, identityEnvironment: "dev", audience: "canonical:test",
  // The verifier's tenant and role claims are deliberately forged (tenant B, owner): only durable membership counts.
  verifyIdentity: async (req: Request) => ({
    active: true, credential_type: "user",
    claims: { iss: "https://github.com", sub: req.headers.get("authorization") === "Bearer gho_B" ? "github|2" : "github|1",
      aud: "canonical:test", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60, roles: ["owner"], tenant_id: orgB },
  }),
};
const concrete = (path: string, side: "A" | "B") => path
  .replace(":modelId", side === "A" ? modelA : modelB).replace(":roundId", side === "A" ? roundA : roundB)
  .replace(":projectId", side === "A" ? "project-alpha" : "project-beta").replace(":resource", "runs")
  .replace(":tool", "export_model").replace(":action", "apply").replace(/\/:view\?$/, "").replace(/:[A-Za-z]+/g, () => randomUUID());

describe.skipIf(!url)("route inventory and two-tenant authorization against PostgreSQL", () => {
  let app: ReturnType<typeof createApp>;
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    admin = postgres(url!, { max: 1, onnotice: () => {} });
    await admin.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await admin`insert into organizations(id,name,slug) values(${orgA},'A','a'),(${orgB},'B','b')`;
    await admin`insert into users(id,email,display_name,identity_subject) values(${userA},'a@example.test','A','github|1'),(${userB},'b@example.test','B','github|2')`;
    await admin`insert into memberships(organization_id,user_id,role) values(${orgA},${userA},'analyst'),(${orgB},${userB},'owner')`;
    await admin`insert into domain_projects(organization_id,id,archived_at) values(${orgA},'project-alpha',null),(${orgB},'project-beta',null)`;
    await admin`insert into domain_project_grants(organization_id,project_id,user_id,permissions,expires_at) values
      (${orgA},'project-alpha',${userA},ARRAY['runs:read','models:read'],null),(${orgB},'project-beta',${userB},ARRAY['runs:read','models:read'],null)`;
    await admin`insert into models(id,organization_id,name) values(${modelA},${orgA},'A'),(${modelB},${orgB},'B')`;
    await admin`insert into model_versions(model_id,version,content_hash) values(${modelA},1,${"a".repeat(64)}),(${modelB},1,${"b".repeat(64)})`;
    await admin`insert into training_rounds(id,model_id,model_version_hash,protocol_version,privacy) values
      (${roundA},${modelA},${"a".repeat(64)},'fixture','{}'),(${roundB},${modelB},${"b".repeat(64)},'fixture','{}')`;
    await insertAuditEvents(admin, [{ organizationId: orgA, kind: "fixture.a", subjectType: "model", subjectId: modelA },
      { organizationId: orgB, kind: "fixture.b", subjectType: "model", subjectId: modelB, payload: { roundB } }]);
    let repoUrl = url!;
    if (applicationRole) {
      await admin.unsafe(readFileSync(fileURLToPath(new URL("../scripts/setup-database-roles.sql", import.meta.url)), "utf8"));
      const restricted = new URL(url!); restricted.username = DATABASE_ROLES.application; restricted.password = "";
      repoUrl = restricted.toString();
    }
    repo = postgresRepository(repoUrl);
    tenants = postgresTenantClient(repoUrl);
    app = createApp(repo, orgA, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { client: tenants, producer });
  });
  afterAll(async () => { await repo?.close(); await tenants?.close(); await admin?.end(); });

  const call = async (method: string, path: string, headers: Record<string, string>, body?: string) => {
    const response = await app.request(path, { method, headers: { "content-type": "application/json", "idempotency-key": randomUUID(), ...headers },
      ...(method === "POST" || method === "PUT" ? { body: body ?? JSON.stringify({ modelId: modelA, organizationId: orgA, projectId: "project-alpha" }) } : {}) });
    return { status: response.status, text: await response.text() };
  };

  it("classifies every registered route exactly once", () => {
    const registered = [...new Set((app as unknown as { routes: { method: string; path: string }[] }).routes
      .filter((route) => route.method !== "ALL").map((route) => `${route.method} ${route.path}`))].sort();
    const classified = [...Object.keys(PUBLIC), ...IDENTITY, ...PERSONAL, ...TENANT].sort();
    expect(new Set(classified).size).toBe(classified.length);
    expect(registered.filter((route) => !classified.includes(route)), "registered but unclassified").toEqual([]);
    expect(classified.filter((route) => !registered.includes(route)), "classified but not registered").toEqual([]);
  });

  for (const route of IDENTITY) {
    it(`${route}: anonymous is refused, and a verified caller without an invitation gets no access and no disclosure`, async () => {
      const [method, path] = route.split(" ") as [string, string], body = { token: "A".repeat(43) };
      expect((await call(method, path, {})).status).toBe(401);
      for (const authorization of ["Bearer gho_A", "Bearer gho_B"]) {
        const response = await app.request(path, { method, headers: { authorization, "content-type": "application/json", "x-organization-id": orgB }, body: JSON.stringify(body) });
        expect([response.status, await response.json()]).toEqual([404, { error: "not_found" }]);
      }
    });
  }

  for (const route of PERSONAL) {
    it(`${route}: off unless the deployment switches it on, and anonymous is refused when it is on`, async () => {
      const [method, path] = route.split(" ") as [string, string], switched = process.env.GEFI_PERSONAL_WORKSPACES;
      try {
        delete process.env.GEFI_PERSONAL_WORKSPACES;
        for (const authorization of [undefined, "Bearer gho_A", "Bearer gho_B"]) {
          const off = await call(method, concrete(path, "A"), authorization ? { authorization } : {});
          expect([off.status, off.text]).toEqual([403, JSON.stringify({ error: "personal_workspace_not_offered" })]);
        }
        process.env.GEFI_PERSONAL_WORKSPACES = "synthetic";
        for (const headers of [{}, { "x-organization-id": orgA, "x-role": "owner" }, { authorization: "Bearer not-a-token" }] as Record<string, string>[]) {
          const anonymous = await call(method, concrete(path, "A"), headers);
          expect([anonymous.status, anonymous.text]).toEqual([401, JSON.stringify({ error: "unauthorized" })]);
        }
      } finally {
        if (switched === undefined) delete process.env.GEFI_PERSONAL_WORKSPACES; else process.env.GEFI_PERSONAL_WORKSPACES = switched;
      }
    });
  }

  for (const route of TENANT) {
    const [method, path] = route.split(" ");
    it(`${route}: anonymous, other tenant, forged headers and foreign identifiers are denied without disclosure`, async () => {
      const anonymous = await call(method, concrete(path, "A"), {});
      expect(anonymous.status).toBe(401);
      const otherTenant = await call(method, concrete(path, "A"), { authorization: "Bearer gho_B" });
      expect(otherTenant.status).toBe(403);
      const forged = await call(method, concrete(path, "A"), { authorization: "Bearer gho_B", "x-organization-id": orgA, "x-role": "owner" });
      expect(forged.status).toBe(403);
      for (const denied of [anonymous, otherTenant, forged]) for (const id of ids.A) expect(denied.text).not.toContain(id);
      const foreignIds = await call(method, concrete(path, "B"), { authorization: "Bearer gho_A" });
      for (const id of ids.B) expect(foreignIds.text, `tenant B identifier in ${route}`).not.toContain(id);
      if (/:(modelId|roundId|projectId)/.test(path)) expect(foreignIds.status).toBeGreaterThanOrEqual(400);
      if (path.includes("/backtests")) {
        expect(foreignIds.status, `${route} reaches its project check`).toBeLessThan(500);
        expect(calculations).toEqual([]);
      }
      const own = await call(method, concrete(path, "A"), { authorization: "Bearer gho_A" });
      for (const response of [anonymous, otherTenant, forged, foreignIds, own])
        expect(response.status === 503 || response.status < 500, `${route} returned ${response.status}`).toBe(true);
    });
  }

  it("rejects malformed and incomplete registry bodies with 400 instead of a server error", async () => {
    const member = { authorization: "Bearer gho_A" };
    await admin`update memberships set role='developer' where user_id=${userA}`;
    try {
      for (const [path, body] of [
        ["/v1/models", "{not json"], ["/v1/models", "[]"], ["/v1/models", JSON.stringify({ organizationId: orgA })],
        ["/v1/models", JSON.stringify({ organizationId: orgA, name: "   " })],
        [`/v1/models/${modelA}/scenarios`, "{not json"], [`/v1/models/${modelA}/scenarios`, JSON.stringify({})],
      ] as const) expect((await call("POST", path, member, body)).status, `${path} ${body}`).toBe(400);
      // A foreign organization stays indistinguishable from a missing one, before field validation.
      expect((await call("POST", "/v1/models", member, JSON.stringify({ organizationId: orgB }))).status).toBe(404);
      const created = await call("POST", "/v1/models", member, JSON.stringify({ organizationId: orgA, name: " Kept as entered " }));
      expect(created.status).toBe(201);
      expect(JSON.parse(created.text).name).toBe(" Kept as entered ");
    } finally {
      await admin`update memberships set role='analyst' where user_id=${userA}`;
    }
  });

  it("keeps serving the institution while one member's request body is still arriving", async () => {
    let finish!: () => void;
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(new TextEncoder().encode('{"organizationId":'));
      finish = () => { controller.enqueue(new TextEncoder().encode(`"${orgB}"}`)); controller.close(); };
    } });
    const headers = { authorization: "Bearer gho_A", "content-type": "application/json" };
    const slow = Promise.resolve(app.request("/v1/models", { method: "POST", headers: { ...headers, "idempotency-key": randomUUID() }, body, duplex: "half" } as RequestInit));
    await new Promise(resolve => setTimeout(resolve, 200));
    const read = Promise.resolve(app.request("/v1/auth/me", { headers })).then(response => response.status);
    const answer = await Promise.race([read, new Promise(resolve => setTimeout(resolve, 3_000, "waited for the body"))]);
    finish();
    // The slow request is then answered as usual.
    expect((await slow).status).toBe(404);
    await read;
    expect(answer).toBe(200);
  }, 15_000);

  it("keeps serving the institution while the proof verifier is slow, and still checks who may ask", async () => {
    let asked!: () => void, answer!: () => void;
    const reached = new Promise<void>(resolve => { asked = resolve; }), held = new Promise<void>(resolve => { answer = resolve; });
    const verifier = createServer((_request, response) => { asked(); void held.then(() => response.end("{}")); }).listen(0, "127.0.0.1");
    await once(verifier, "listening");
    const configured = process.env.ZK_VERIFIER_URL, headers = { authorization: "Bearer gho_A", "content-type": "application/json" };
    const verify = (roundId: string, authorization = headers.authorization) => app.request(`/v1/federation/rounds/${roundId}/proofs/verify`, { method: "POST", headers: { ...headers, authorization },
      body: JSON.stringify({ kind: "client_update", publicInputsHash: "a".repeat(64), proofUri: "r2://gefi-proofs/synthetic/proof" }) });
    process.env.ZK_VERIFIER_URL = `http://127.0.0.1:${(verifier.address() as AddressInfo).port}`;
    try {
      const refused = [await verify(roundA), await verify(roundA, "Bearer gho_B"), await verify(roundA, "")].map(response => response.status);
      await admin`update memberships set role='owner' where user_id=${userA}`;
      expect([...refused, (await verify(roundB)).status]).toEqual([403, 403, 401, 404]);
      const waiting = Promise.resolve(verify(roundA));
      await reached;
      const read = Promise.resolve(app.request("/v1/auth/me", { headers })).then(response => response.status);
      const served = await Promise.race([read, new Promise(resolve => setTimeout(resolve, 3_000, "waited for the verifier"))]);
      answer();
      expect((await waiting).status).toBe(503);
      await read;
      expect(served).toBe(200);
    } finally {
      answer();
      if (configured === undefined) delete process.env.ZK_VERIFIER_URL; else process.env.ZK_VERIFIER_URL = configured;
      await admin`update memberships set role='analyst' where user_id=${userA}`;
      await new Promise(resolve => { verifier.close(resolve); verifier.closeAllConnections(); });
    }
  }, 15_000);

  it("refuses a body over one megabyte on every kind of route, before it reaches the database", async () => {
    const before = await admin`select count(*)::int as n from audit_events`, authorization = "Bearer gho_A", large = JSON.stringify({ filler: "x".repeat(1024 * 1024) });
    const chunked = () => new ReadableStream<Uint8Array>({ start(controller) { for (let n = 0; n < 32; n++) controller.enqueue(new Uint8Array(64 * 1024)); controller.close(); } });
    for (const path of ["/v1/models", `/v1/models/${modelA}/scenarios`, "/v1/projects/project-alpha/jobs/job/observations", "/v1/browser-sessions"]) {
      for (const body of [large, chunked()]) {
        const response = await app.request(path, { method: "POST", headers: { authorization, "content-type": "application/json", "idempotency-key": randomUUID() }, body, duplex: "half" } as RequestInit);
        expect([path, response.status, await response.json()]).toEqual([path, 413, { error: "request_too_large" }]);
      }
      // Who is asking comes first.
      expect((await app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: large })).status).toBe(401);
    }
    expect(await admin`select count(*)::int as n from audit_events`).toEqual(before);
  });

  async function assertRepositoryRole(role: string, bypass: boolean) {
    const sessions = await admin`select distinct a.usename::text as role, r.rolbypassrls or r.rolsuper as bypass from pg_stat_activity a
      join pg_roles r on r.rolname = a.usename where a.datname = current_database() and a.pid <> pg_backend_pid() and a.backend_type = 'client backend'`;
    expect(sessions).toEqual([{ role, bypass }]);
  }

  if (applicationRole) {
    it("runs the route matrix as the restricted application role without BYPASSRLS (#1274)", async () => {
      await assertRepositoryRole(DATABASE_ROLES.application, false);
    });
  } else {
    it("runs the default route matrix as the fixture superuser", async () => {
      await assertRepositoryRole(new URL(url!).username, true);
    });
  }
});
