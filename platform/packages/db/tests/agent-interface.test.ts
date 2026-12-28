import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { AGENT_TOOLS } from "../../../apps/api/src/agent-routes";
import { appendAuditEvent } from "@gefi/audit-events";
import { createApp } from "../../../apps/api/src/index";
import { createRequestQuota, type RequestQuota } from "../../../apps/api/src/request-quota";
import { postgresRepository } from "../src/repository";

// The agent interface with the official protocol client, over two fictional institutions. Every person, project and value is invented.
const url = process.env.TEST_AGENT_INTERFACE_DATABASE_URL;
const ORG = randomUUID(), OTHER = randomUUID();
const people = ["owner", "analyst", "viewer", "ungranted", "leaver", "stranger", "budgeted"] as const;
type Person = typeof people[number];
const ids = Object.fromEntries(people.map(person => [person, randomUUID()])) as Record<Person, string>;
const PERMISSIONS = ["models:read", "models:write", "runs:read", "runs:write", "jobs:read", "evidence:read"];
let sql: ReturnType<typeof postgres>, repo: ReturnType<typeof postgresRepository>;

const named = (token: string) => people.indexOf((token.startsWith("gho_") ? token.slice(4) : JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()).person) as Person);
type Extra = { agentBudget?: { calls: number; changes: number }; agentClock?: () => number };
const security = (quota?: RequestQuota, agents?: boolean, extra: Extra = {}) => ({ mode: "authenticated" as const, identityEnvironment: "dev", audience: "agent:test", quota, agents, ...extra,
  verifyIdentity: async (request: Request) => {
    const token = request.headers.get("authorization")!.slice(7), now = Math.floor(Date.now() / 1000), subject = 7000 + named(token);
    const issuer = token.startsWith("gho_") ? { iss: "https://github.com", sub: `github|${subject}` } : { iss: "https://accounts.google.com", sub: `google|${subject}` };
    return { active: true, credential_type: "user", claims: { ...issuer, aud: "agent:test", iat: now - 1, exp: now + 60 } };
  } });
const appFor = (person: Person, options: { quota?: RequestQuota; agents?: boolean | undefined; extra?: Extra } = {}) => createApp(repo, person === "stranger" ? OTHER : ORG, security(options.quota, "agents" in options ? options.agents : true, options.extra));
type Options = { app?: ReturnType<typeof createApp>; headers?: Record<string, string>; legacy?: boolean };
async function agent(person: Person, { app = appFor(person), headers = {}, legacy = false }: Options = {}) {
  const client = new Client({ name: "fixture", version: "1" }, legacy ? { versionNegotiation: { mode: "legacy" } } : { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://gefi.test/v1/mcp"), {
    requestInit: { headers: { authorization: `Bearer gho_${person}`, ...headers } }, fetch: (input, init) => Promise.resolve(app.request(new Request(input, init))) }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]!.text;
    let body: any; try { body = JSON.parse(text); } catch { body = text; }
    return { failed: result.isError === true, body, text };
  };
  return { client, call };
}
const http = async (person: Person, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await appFor(person).request(path, { method, headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
};
const post = (person: Person, body: unknown, headers: Record<string, string> = {}, options: Parameters<typeof appFor>[1] = {}) => appFor(person, options).request("/v1/mcp", { method: "POST",
  headers: { authorization: `Bearer gho_${person}`, "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };

describe.skipIf(!url)("agent interface against PostgreSQL", () => {
  let modelId: string, scenarioId: string;
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith("_test")) throw new Error("dedicated *_test database required");
    sql = postgres(url!, { onnotice: () => {} }); repo = postgresRepository(url!);
    await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE");
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id, name, slug) values (${ORG}, 'Fixture', 'fixture'), (${OTHER}, 'Other', 'other')`;
    await sql`insert into domain_projects(organization_id, id) values (${ORG}, 'alpha'), (${ORG}, 'beta'), (${OTHER}, 'alpha')`;
    for (const [index, person] of people.entries()) {
      const organization = person === "stranger" ? OTHER : ORG;
      await sql`insert into users(id, email, display_name, identity_subject) values (${ids[person]}, ${person + "@example.test"}, 'Synthetic', ${`github|${7000 + index}`})`;
      await sql`insert into memberships(organization_id, user_id, role) values (${organization}, ${ids[person]}, ${{ owner: "owner", stranger: "owner", viewer: "viewer" }[person as string] ?? "analyst"})`;
      if (person !== "ungranted") await sql`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${organization}, 'alpha', ${ids[person]}, ${PERMISSIONS})`;
    }
  }, 60_000);
  afterAll(async () => { await repo?.close(); await sql?.end(); });

  it("is off until an operator turns it on, and refuses a caller without an identity or from another site", async () => {
    for (const agents of [undefined, false]) expect((await post("owner", listTools, {}, { agents })).status).toBe(404);
    expect((await post("owner", listTools, { authorization: "" })).status).toBe(401);
    const refused = await post("owner", listTools, { origin: "https://attacker.example" });
    expect([refused.status, refused.headers.get("cache-control")]).toEqual([403, "private, no-store"]);
    const answer = await post("owner", listTools, { origin: "https://app.gefi.io" });
    expect([answer.status, answer.headers.get("cache-control")]).toEqual([200, "private, no-store"]);
    expect((await post("stranger", listTools, {}, {})).status).toBe(200);
    expect((await appFor("owner").request("/v1/mcp", { headers: { authorization: "Bearer gho_owner" } })).status).toBe(403); // No stream to hold open.
  });

  it("offers the same tools to current and older clients, and none that approves, applies, spends or changes access", async () => {
    for (const legacy of [false, true]) {
      const { tools } = await (await agent("analyst", { legacy })).client.listTools();
      expect(tools.map(tool => tool.name).sort()).toEqual(Object.keys(AGENT_TOOLS).sort());
      expect(tools.filter(tool => !tool.annotations?.readOnlyHint).map(tool => tool.name).sort()).toEqual(["project_cash", "propose_assumption", "propose_model", "run_model"]);
      expect(tools.every(tool => (tool.inputSchema as any).additionalProperties === false)).toBe(true);
    }
    const paths = Object.values(AGENT_TOOLS).filter(tool => tool.changes).map(tool => tool.call({ projectId: "p", versionId: "v", idempotencyKey: "k", request: {} }).path);
    expect(paths.sort()).toEqual(["/v1/ai/tools/add_assumption", "/v1/ai/tools/create_model", "/v1/financial/cash-runs", "/v1/projects/p/model-registry/v/runs"]);
  });

  it("only proposes a change: another person approves it, and a retry adds nothing", async () => {
    const { call } = await agent("analyst");
    const proposal = { projectId: "alpha", idempotencyKey: "agent-1", name: "Bridge" };
    const proposed = await call("propose_model", proposal);
    expect(proposed).toMatchObject({ failed: false, body: { state: "proposed", source: "mcp", proposedBy: ids.analyst } });
    expect((await call("propose_model", proposal)).body.id).toBe(proposed.body.id);
    expect(await call("propose_model", { ...proposal, name: "Different" })).toMatchObject({ failed: true, body: { error: "idempotency_conflict" } });
    expect((await call("list_models")).body).toEqual({ items: [] });
    const change = `/v1/ai/changes/${proposed.body.id}`;
    expect((await http("analyst", "POST", `${change}/review`, { decision: "approve", reason: "Mine" })).status).toBe(403);
    expect((await http("analyst", "POST", `${change}/apply`)).body).toEqual({ error: "review_required" });
    expect((await http("owner", "POST", `${change}/review`, { decision: "approve", reason: "Checked" })).status).toBe(200);
    modelId = (await http("analyst", "POST", `${change}/apply`)).body.modelId;
    expect((await call("get_proposed_change", { changeId: proposed.body.id })).body).toMatchObject({ state: "applied", reviewedBy: ids.owner });
    scenarioId = (await http("analyst", "POST", `/v1/models/${modelId}/scenarios`, { name: "Base" })).body.id;
    expect(await call("propose_assumption", { modelId, scenarioId, idempotencyKey: "agent-2", key: "cash_on_hand", value: 5, unit: "currency" })).toMatchObject({ failed: false, body: { state: "proposed" } });
    expect((await sql`select kind, actor_id, payload->>'source' as source from audit_events where kind = 'ai.change.proposed' order by sequence`).map(row => ({ ...row })))
      .toEqual([1, 2].map(() => ({ kind: "ai.change.proposed", actor_id: ids.analyst, source: "mcp" })));
  }, 30_000);

  it("answers a read exactly as the API answers that person", async () => {
    for (const person of ["owner", "viewer", "ungranted"] as const) {
      const { call } = await agent(person);
      for (const [tool, args, path] of [["list_projects", {}, "/v1/projects"], ["list_models", {}, "/v1/models"], ["list_jobs", { projectId: "alpha" }, "/v1/projects/alpha/jobs"],
        ["list_project_models", { projectId: "alpha" }, "/v1/projects/alpha/model-registry"]] as const) {
        const direct = await http(person, "GET", path), through = await call(tool, args);
        expect([person, tool, through.failed, through.body]).toEqual([person, tool, direct.status >= 400, direct.body]);
      }
    }
  }, 30_000);

  it("gives another institution, or a person without a grant, nothing about a project", async () => {
    const digest = "a".repeat(64), changeId = (await sql`select id from tool_changes limit 1`)[0]!.id;
    const inputs: Record<string, Record<string, unknown>> = {
      list_project_models: { projectId: "alpha" }, get_model_contract: { projectId: "alpha", versionId: "v" }, get_run: { projectId: "alpha", runId: digest }, list_jobs: { projectId: "alpha" },
      list_cash_contexts: { projectId: "alpha" }, list_cash_runs: { projectId: "alpha" }, get_cash_run: { runId: randomUUID() }, explain_first_shortfall: { runId: randomUUID() }, get_proposed_change: { changeId },
      run_model: { projectId: "alpha", versionId: "v", idempotencyKey: "x", request: { modelId, modelVersion: 1, input: {}, proofRequired: false } }, project_cash: { idempotencyKey: "x", request: { projectId: "alpha", modelId, scenarioId } },
      propose_model: { projectId: "alpha", idempotencyKey: "x", name: "Hidden" }, propose_assumption: { modelId, scenarioId, idempotencyKey: "x", key: "k", value: 1, unit: "count" } };
    expect(Object.keys(inputs).concat("list_projects", "list_models").sort()).toEqual(Object.keys(AGENT_TOOLS).sort());
    const before = (await sql`select count(*)::int as n from tool_changes`)[0]!.n;
    const { call } = await agent("ungranted");
    for (const [tool, args] of Object.entries(inputs)) {
      const answer = await call(tool, args);
      expect([tool, answer.failed]).toEqual([tool, true]);
      expect(answer.text).not.toMatch(/Bridge|proposedBy/);
    }
    // The other institution has its own project `alpha`, so only the records are foreign.
    const foreign = await agent("stranger");
    for (const [tool, args] of [["get_proposed_change", { changeId }], ["propose_assumption", inputs.propose_assumption!]] as const) expect((await foreign.call(tool, args)).body).toEqual({ error: "not_found" });
    expect((await foreign.call("list_models")).body).toEqual({ items: [] });
    expect((await sql`select count(*)::int as n from tool_changes`)[0]!.n).toBe(before);
  }, 30_000);

  it("keeps the role's limits, and loses access as soon as a grant or a membership ends", async () => {
    const viewer = await agent("viewer"), leaver = await agent("leaver");
    expect(await viewer.call("propose_model", { projectId: "alpha", idempotencyKey: "v", name: "No" })).toMatchObject({ failed: true, body: { error: "permission_denied" } });
    expect((await leaver.call("list_projects")).body.projectIds).toEqual(["alpha"]);
    await sql`update domain_project_grants set revoked_at = now() where user_id = ${ids.leaver}`;
    expect((await leaver.call("list_projects")).body.projectIds).toEqual([]);
    expect((await leaver.call("list_models")).body).toEqual({ items: [] });
    await sql`update memberships set removed_at = now(), role = 'removed' where user_id = ${ids.leaver}`;
    await expect(leaver.call("list_projects")).rejects.toThrow();
    expect((await post("leaver", listTools)).status).toBe(403);
  }, 30_000);

  it("ends with the browser session it was given", async () => {
    await sql`update users set identity_subject = ${`google|${7000 + people.indexOf("viewer")}`} where id = ${ids.viewer}`;
    const open = async (nonce: string, seconds: number) => {
      const token = ["e30", Buffer.from(JSON.stringify({ person: "viewer", nonce, exp: Math.floor(Date.now() / 1000) + seconds })).toString("base64url"), "x"].join(".");
      const opened = await http("viewer", "POST", "/v1/browser-sessions", undefined, { authorization: `Bearer ${token}` });
      expect(opened.status).toBe(201);
      const headers = { authorization: `Bearer ${token}`, "x-gefi-session": opened.body.id as string };
      return { headers, ...await agent("viewer", { headers }) };
    };
    const signedOut = await open("n1", 600);
    expect((await signedOut.call("list_projects")).body.projectIds).toEqual(["alpha"]);
    expect((await post("viewer", listTools, { authorization: signedOut.headers.authorization })).status).toBe(401); // The token alone is not enough.
    expect((await http("viewer", "POST", "/v1/browser-sessions/current/revocations", {}, signedOut.headers)).status).toBeLessThan(300);
    await expect(signedOut.call("list_projects")).rejects.toThrow();
    const expired = await open("n2", 3);
    expect((await expired.call("list_projects")).failed).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 3_100));
    await expect(expired.call("list_projects")).rejects.toThrow();
  }, 30_000);

  it("bounds one request, and refuses batches, streams and values that would change the address", async () => {
    expect((await post("owner", [listTools, listTools])).status).toBe(400);
    for (const method of ["subscriptions/listen", "resources/list", "logging/setLevel", 7]) expect((await post("owner", { ...listTools, method })).status).toBe(400);
    expect((await post("owner", "{")).status).toBe(400);
    const large = await post("owner", { ...listTools, params: { padding: "x".repeat(520 * 1024) } });
    expect([large.status, await large.json()]).toEqual([413, { error: "agent_request_too_large" }]); // Before the body is read.
    const { call } = await agent("owner");
    for (const args of [{ projectId: ".." }, { projectId: "../../members" }, { projectId: "alpha/jobs" }, { projectId: "alpha?x=1" }, { projectId: "alpha", extra: 1 }, {}]) {
      const refused = await call("list_jobs", args).catch(error => ({ failed: true, text: String(error) }));
      expect(refused.failed).toBe(true);
      expect(refused.text).toMatch(/validation|invalid/i);
    }
    await expect(call("review_change", {})).rejects.toThrow();
  }, 30_000);

  it("counts every message against the person's allowance", async () => {
    const quota = createRequestQuota({ principal: { burst: 3, perMinute: 1 }, institution: { burst: 100, perMinute: 100 } });
    const statuses = [];
    for (let n = 0; n < 4; n++) statuses.push((await post("owner", listTools, {}, { quota })).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
    const spent = createRequestQuota({ principal: { burst: 1, perMinute: 1 }, institution: { burst: 100, perMinute: 100 } });
    const answer = await post("owner", { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "propose_model", arguments: { projectId: "alpha", idempotencyKey: "q", name: "Late" } } }, { "mcp-protocol-version": "2025-11-25" }, { quota: spent });
    expect(await answer.text()).toContain("retryAfterSeconds"); // The change itself counts too.
  });
  it("leaves one receipt for each tool call, visible only to its caller, with digests and no content", async () => {
    const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
    const receiptOf = async (person: Person, name: string, args: Record<string, unknown>) => {
      const result = await (await agent(person)).client.callTool({ name, arguments: args });
      return { result, text: (result.content as { text: string }[])[0]!.text, receipt: (result._meta as any)?.["gefi/receipt"] };
    };
    const read = await receiptOf("analyst", "list_jobs", { projectId: "alpha" });
    expect(read.receipt).toEqual({ schema: "gefi.agent.tool-receipt.v1", tool: "list_jobs", effect: "read", method: "GET", path: "/v1/projects/alpha/jobs", httpStatus: 200,
      inputSha256: sha256(JSON.stringify({ projectId: "alpha" })), resultSha256: sha256(read.text), auditId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    const change = await receiptOf("analyst", "propose_model", { projectId: "alpha", idempotencyKey: "receipt-1", name: "Receipted" });
    expect(change.receipt).toMatchObject({ tool: "propose_model", effect: "change", method: "POST", path: "/v1/ai/tools/create_model" });
    const refused = await receiptOf("ungranted", "list_jobs", { projectId: "alpha" });
    expect([refused.result.isError, refused.receipt.httpStatus >= 400]).toEqual([true, true]);

    const { auditId, ...stored } = read.receipt;
    const [row] = await sql`select kind, actor_id, subject_type, subject_id, payload from audit_events where id = ${auditId}`;
    expect({ ...row, payload: Object.fromEntries(Object.entries(row!.payload).filter(([key]) => key in stored)) })
      .toEqual({ kind: "agent.tool.called", actor_id: ids.analyst, subject_type: "tool_call", subject_id: auditId, payload: stored });
    expect(JSON.stringify(row!.payload)).not.toContain("Receipted"); // Digests only: no input or result is kept.
    const [proposal] = await sql`select payload from audit_events where id = ${change.receipt.auditId}`;
    expect(JSON.stringify(proposal!.payload)).not.toContain("Receipted");

    const feed = async (person: Person) => { const answer = await http(person, "GET", "/v1/audit"); expect([person, answer.status]).toEqual([person, 200]); return (answer.body.items as { id: string }[]).map(item => item.id); };
    expect(await feed("analyst")).toEqual(expect.arrayContaining([read.receipt.auditId, change.receipt.auditId]));
    // The owner reads the whole feed, and still does not see another person's tool calls.
    for (const person of ["owner", "ungranted"] as const) expect(await feed(person)).not.toContain(read.receipt.auditId);

    // GET /v1/agent/receipts: the caller's own, newest first, the receipt fields and nothing else.
    const mine = await http("analyst", "GET", "/v1/agent/receipts");
    expect([mine.status, mine.body.limit, mine.body.truncated]).toEqual([200, 100, false]);
    const listed = mine.body.items as { auditId: string }[];
    expect(listed.slice(0, 2).map(item => item.auditId)).toEqual([change.receipt.auditId, read.receipt.auditId]);
    expect(listed[1]).toEqual({ ...read.receipt, createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) });
    expect(JSON.stringify(mine.body)).not.toContain("Receipted");
    for (const person of ["owner", "ungranted", "stranger"] as const) {
      const theirs = await http(person, "GET", "/v1/agent/receipts");
      const shown = theirs.body.items.map((item: { auditId: string }) => item.auditId);
      expect([person, theirs.status, listed.filter(item => shown.includes(item.auditId))]).toEqual([person, 200, []]);
    }
    // A person without a project grant still sees their own receipt, newest first.
    const own = await receiptOf("ungranted", "list_projects", {});
    expect((await http("ungranted", "GET", "/v1/agent/receipts")).body.items[0].auditId).toBe(own.receipt.auditId);
    // An event of the same kind that is not a whole receipt is left out, never shown in part.
    await repo.transaction(ORG, async state => { appendAuditEvent(state, { organizationId: ORG, actorId: ids.analyst, kind: "agent.tool.called", subjectType: "tool_call",
      subjectId: randomUUID(), payload: { schema: "gefi.agent.tool-receipt.v1", tool: "list_jobs", note: "partial" } }); });
    const after = await http("analyst", "GET", "/v1/agent/receipts");
    expect([after.body.items.length, JSON.stringify(after.body).includes("partial")]).toEqual([listed.length, false]);
    expect((await appFor("analyst").request("/v1/agent/receipts")).status).toBe(401);
  }, 30_000);

  it("withholds the result when its receipt cannot be kept, and a change is then safe to retry", async () => {
    // The same database, with every transaction that writes an agent receipt refused.
    const refusing = { ...repo, transaction: (tenant: string | null, work: (state: any) => Promise<unknown>) => repo.transaction(tenant, async state => {
      const before = state.auditEvents.length, value = await work(state);
      if (state.auditEvents.slice(before).some((event: { kind: string }) => event.kind === "agent.tool.called")) throw new Error("audit_unavailable");
      return value;
    }) } as typeof repo;
    const app = createApp(refusing, ORG, security(undefined, true));
    const receipts = async () => (await sql`select count(*)::int as n from audit_events where kind = 'agent.tool.called'`)[0]!.n;
    const before = await receipts(), { call } = await agent("analyst", { app });
    expect(await call("list_jobs", { projectId: "alpha" })).toMatchObject({ failed: true, body: { error: "agent_receipt_unavailable" } });
    const proposal = { projectId: "alpha", idempotencyKey: "receipt-2", name: "Unreceipted" };
    expect(await call("propose_model", proposal)).toMatchObject({ failed: true, body: { error: "agent_receipt_unavailable" } });
    expect(await receipts()).toBe(before);
    // The proposal itself ran on its own route. The same key returns it, now with a receipt, and adds nothing.
    const stored = (await sql`select id from tool_changes where args->>'name' = 'Unreceipted'`).map(row => row.id);
    expect(stored).toHaveLength(1);
    expect((await (await agent("analyst")).call("propose_model", proposal)).body.id).toBe(stored[0]);
    expect(await receipts()).toBe(before + 1);
  }, 30_000);
  it("keeps a daily budget for agents apart from the request limit, and runs nothing once it is spent", async () => {
    const extra = { agentBudget: { calls: 3, changes: 1 } }, app = appFor("budgeted", { extra }), { call } = await agent("budgeted", { app });
    const tomorrow = new Date(); tomorrow.setUTCHours(24, 0, 0, 0);
    const proposals = async () => (await sql`select count(*)::int as n from tool_changes where proposed_by = ${ids.budgeted}`)[0]!.n;
    expect(await call("propose_model", { projectId: "alpha", idempotencyKey: "budget-1", name: "First" })).toMatchObject({ failed: false });
    const spent = await call("propose_model", { projectId: "alpha", idempotencyKey: "budget-2", name: "Second" });
    expect(spent).toMatchObject({ failed: true, body: { error: "agent_budget_exhausted", budget: { resetsAt: tomorrow.toISOString(), calls: { limit: 3, used: 1 }, changes: { limit: 1, used: 1 } } } });
    expect(await proposals()).toBe(1); // The refused change never reached its route.
    for (const tool of ["list_jobs", "list_projects"]) expect((await call(tool, tool === "list_jobs" ? { projectId: "alpha" } : {})).failed).toBe(false); // Reads still fit.
    expect(await call("list_projects")).toMatchObject({ failed: true, body: { error: "agent_budget_exhausted", budget: { calls: { used: 3 } } } });
    const mine = await http("budgeted", "GET", "/v1/agent/receipts");
    expect([mine.body.items.length, mine.body.budget.resetsAt]).toEqual([3, tomorrow.toISOString()]); // A refusal leaves no receipt.
    const direct = await appFor("budgeted", { extra }).request("/v1/agent/receipts", { headers: { authorization: "Bearer gho_budgeted" } });
    expect((await direct.json() as { budget: unknown }).budget)
      .toMatchObject({ calls: { limit: 3, used: 3 }, changes: { limit: 1, used: 1 } });
    // Another person's budget is their own, and the API answers the person directly as before.
    const analystUsed = (await sql`select count(*)::int as n from audit_events where kind = 'agent.tool.called' and actor_id = ${ids.analyst} and created_at >= ${new Date(tomorrow.getTime() - 86_400_000).toISOString()}::timestamptz`)[0]!.n;
    expect(analystUsed).toBeGreaterThan(3);
    expect((await (await agent("analyst", { app: appFor("analyst", { extra }) })).call("list_projects")).body.budget.calls).toEqual({ limit: 3, used: analystUsed });
    expect((await http("budgeted", "GET", "/v1/projects")).status).toBe(200);
    // The next UTC day starts a new budget.
    const nextDay = await agent("budgeted", { app: appFor("budgeted", { extra: { ...extra, agentClock: () => tomorrow.getTime() + 1_000 } }) });
    expect((await nextDay.call("list_projects")).failed).toBe(false);
    // A budget of zero changes still allows reads.
    const readOnly = await agent("budgeted", { app: appFor("budgeted", { extra: { agentBudget: { calls: 100, changes: 0 }, agentClock: () => tomorrow.getTime() + 2_000 } }) });
    expect(await readOnly.call("propose_model", { projectId: "alpha", idempotencyKey: "budget-3", name: "Third" })).toMatchObject({ failed: true, body: { error: "agent_budget_exhausted" } });
    expect(await proposals()).toBe(1);
  }, 30_000);

  it("runs nothing when the budget cannot be read", async () => {
    // The same database, with the budget's own read refused.
    const blind = { ...repo, transaction: (tenant: string | null, work: (state: any) => Promise<unknown>) => repo.transaction(tenant, async state => {
      const value = await work(state);
      if (value && typeof value === "object" && Object.keys(value).sort().join() === "calls,changes") throw new Error("usage_unavailable");
      return value;
    }) } as typeof repo;
    const { call } = await agent("budgeted", { app: createApp(blind, ORG, security(undefined, true)) });
    const before = (await sql`select count(*)::int as n from tool_changes`)[0]!.n;
    expect(await call("propose_model", { projectId: "alpha", idempotencyKey: "blind-1", name: "Blind" })).toMatchObject({ failed: true, body: { error: "agent_budget_unavailable" } });
    expect((await sql`select count(*)::int as n from tool_changes`)[0]!.n).toBe(before);
    expect(() => createApp(repo, ORG, security(undefined, true, { agentBudget: { calls: -1, changes: 0 } }))).toThrow("invalid_agent_budget");
  }, 30_000);
});
