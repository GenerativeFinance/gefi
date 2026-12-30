/** Local browser fixture: the real document routes and service over a memory repository, with invented sources and people.
 * The first draft's figures come from a fixed list, not from a language provider. No sign-in, no database.
 * Run from platform: pnpm --filter @gefi/api exec tsx ../web/scripts/draft-correction-fixture-server.mts [port]
 */
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createMemoryStore, memoryRepository } from "../../../packages/db/src/index.ts";
import { createApp } from "../../api/src/index.ts";
import type { SourceBundle } from "../../api/src/generative/grounding.ts";
import { payload, period, sourceBundle } from "../../api/src/generative/test-support.ts";

const tenant = randomUUID(), project = "memo-project", modelId = randomUUID(), stamp = new Date("2026-12-01T00:00:00Z");
const people = { author: { id: randomUUID(), subject: "github|1401", role: "analyst" }, reviewer: { id: randomUUID(), subject: "github|1402", role: "reviewer" } } as const;
type Person = keyof typeof people;
const state = createMemoryStore();
for (const [name, person] of Object.entries(people)) {
  state.users.push({ id: person.id, email: `${name}@example.invalid`, displayName: name, identitySubject: person.subject, disabledAt: null, createdAt: stamp });
  state.memberships.push({ id: randomUUID(), userId: person.id, organizationId: tenant, role: person.role, createdAt: stamp });
}
state.models.push({ id: modelId, projectId: project, organizationId: tenant, name: "Synthetic memo", version: 1, status: "draft", contentHash: null, createdAt: stamp, updatedAt: stamp });
const memory = memoryRepository(state), sources = new Map<string, SourceBundle>();
const repository = { ...memory, transaction<T>(id: string | null, work: Parameters<typeof memory.transaction<T>>[1]) { if (id !== tenant) throw new Error("fixture_tenant_mismatch"); return memory.transaction(null, work); } };
async function put(role: string, cash = "12") {
  const facts = payload(cash);
  // Only the risk source holds the critical finding, and only the deal file holds text.
  if (role !== "risk") facts.facts = role === "financials" ? [facts.facts[0], { ...facts.facts[0], id: "debt", metric: "total_debt", value: "300" }, { ...facts.facts[0], id: "residual", metric: "reconciliation_residual", value: "0" }] : [];
  else facts.facts = [facts.facts[1]];
  if (role !== "deal_file") facts.paragraphs = [];
  sources.set(role, await sourceBundle(tenant, project, role, facts, { evidenceRole: role, reviewed: true, templateId: "memo-template", templateVersion: "v1" }));
}
for (const role of ["template", "deal_file", "financials", "valuation", "risk"]) await put(role);
let writes = true;
const app = createApp(repository, tenant, { mode: "authenticated", identityEnvironment: "dev", audience: "draft-correction-fixture", verifyIdentity: async (request) => {
  const person = people[request.headers.get("authorization")?.replace("Bearer gho_", "") as Person], now = Math.floor(Date.now() / 1000);
  return person ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: person.subject, aud: "draft-correction-fixture", iat: now - 1, exp: now + 60 } } : { active: false };
} }, undefined, undefined, undefined, undefined, undefined, undefined, {
  sourceRevision: "a".repeat(40),
  resolveAdmission: (_state, actor, requested) => ({ subjectId: actor.userId, tenantId: tenant, projectIds: requested === project ? [project] : [],
    permissions: ["drafts:read", "runs:read", "evidence:read", "drafts:review", ...(actor.userId === people.author.id && writes ? ["drafts:write", "drafts:export"] : [])] }),
  loadSource: (_state, _admission, id) => sources.get(id),
  planner: async () => ({ citations: [{ sourceId: "financials", factId: "cash", unit: "USD", currency: "USD" }], quotes: [{ sourceId: "deal_file", paragraphId: "document" }] }),
});
const created = await app.request("/v1/generative/attempts", { method: "POST", headers: { authorization: "Bearer gho_author", "content-type": "application/json" }, body: JSON.stringify({
  capability: "ic-credit-memo-generator", question: "Synthetic memo", proofRequired: false, parentAttemptId: null,
  context: { modelId, projectId: project, period, units: ["USD", "breach"], sourceIds: [...sources.keys()], configuration: { templateId: "memo-template", templateVersion: "v1" } } }) });
const { draftId } = await created.json() as { draftId: string };
if (!draftId) throw new Error("the fixture made no draft");

const server = createServer(async (request, response) => {
  const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk as Buffer);
  if (request.method === "POST" && request.url?.startsWith("/__fixture/")) {
    if (request.url === "/__fixture/change-source") await put("financials", "14");
    else if (request.url === "/__fixture/restore-source") await put("financials");
    else if (request.url === "/__fixture/end-write") writes = false;
    else if (request.url === "/__fixture/restore-write") writes = true;
    else { response.writeHead(404).end(); return; }
    response.writeHead(204).end(); return;
  }
  if (request.url === "/__fixture/records") { response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(state.groundedRecords.filter((row) => row.kind !== "attempt").map((row) => ({ id: row.id, kind: row.kind, parent: row.body.parentDraftId ?? null })))); return; }
  const answer = await app.request(request.url!, { method: request.method, headers: { authorization: request.headers.authorization ?? "", "content-type": "application/json" }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
});
server.listen(Number(process.argv[2] ?? 0), "127.0.0.1", () => console.log(JSON.stringify({ port: (server.address() as { port: number }).port, tenant, project, draftId, people: { author: people.author.id, reviewer: people.reviewer.id } })));
