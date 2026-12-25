import { expect, it } from "vitest";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import { createApp } from "../index.js";
import type { ApiSecurity } from "../authorization.js";
import { sourceBundle, payload, period } from "./test-support.js";
import type { GroundedOptions } from "./service.js";
import { hash, type SourceBundle } from "./grounding.js";

// GF-M77 (#189): every claim in an exported memo cites an admitted source, and export is refused when the
// caller is not authorised or a stored revision carries a claim its citations and sources do not produce.
// Fictional actors and synthetic source bytes; in-memory repository; citation-only fixture planner. The
// output is a grounded citation draft, never evaluated language, and stays an unapproved DRAFT until an
// independent reviewer approves it. No professional review, provider evaluation or deployment is claimed.
const tenant = "memo-trace-fixture", project = "memo-trace-project";
const modelId = "00000000-0000-4000-8000-000000000177";
const subjects = { author: "github|2401", reviewer: "github|2402", recipient: "github|2403", outsider: "github|2404" };
type Fact = { id: string; value: string | null; severity: string; citation: { sourceId: string; factId: string }; artifactDigest: string };

async function fixture() {
  const state = createMemoryStore(), stamp = new Date("2026-12-01T00:00:00Z");
  for (const [actor, subject] of Object.entries(subjects)) {
    state.users.push({ id: actor, email: `${actor}@example.invalid`, displayName: actor, identitySubject: subject, disabledAt: null, createdAt: stamp });
    state.memberships.push({ id: actor, userId: actor, organizationId: tenant, role: actor === "author" ? "analyst" : actor === "reviewer" ? "reviewer" : "viewer", createdAt: stamp });
  }
  state.models.push({ id: modelId, projectId: project, organizationId: tenant, name: "Synthetic memo trace fixture", version: 1, status: "draft", contentHash: null, createdAt: stamp, updatedAt: stamp });
  const memory = memoryRepository(state);
  const repository = { ...memory, transaction<T>(id: string | null, work: Parameters<typeof memory.transaction<T>>[1]) {
    if (id !== tenant) throw new Error("fixture_tenant_mismatch");
    return memory.transaction(null, work);
  } };
  const sources = new Map<string, SourceBundle>();
  for (const role of ["template", "deal_file", "financials", "valuation", "risk"]) {
    const facts = payload("12");
    if (role === "financials") facts.facts.push({ ...facts.facts[0], id: "residual", metric: "reconciliation_residual", value: "0" });
    sources.set(role, await sourceBundle(tenant, project, role, facts, { evidenceRole: role, reviewed: true, templateId: "memo-template", templateVersion: "v1", sourceRevision: "source-v1" }));
  }
  // The planner proposes one citation and one quote; it omits every critical (adverse covenant) fact.
  const plan = { citations: [{ sourceId: "financials", factId: "cash", unit: "USD", currency: "USD" }], quotes: [{ sourceId: "deal_file", paragraphId: "document" }] };
  const options: GroundedOptions = {
    sourceRevision: "a".repeat(40),
    resolveAdmission: (_state, actor, requested) => ({ subjectId: actor.userId, tenantId: tenant,
      projectIds: requested === project && actor.userId !== "outsider" ? [project] : [],
      permissions: ["drafts:read", "runs:read", "evidence:read", ...(actor.userId === "author" ? ["drafts:write", "drafts:export"] : []), ...(actor.userId === "reviewer" ? ["drafts:review"] : [])] }),
    loadSource: (_state, admission, id) => admission.projectIds.includes(project) ? sources.get(id) : undefined,
    planner: async () => plan,
  };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "synthetic-memo-trace",
    verifyIdentity: async (request) => {
      const actor = request.headers.get("authorization")?.replace("Bearer gho_", "") as keyof typeof subjects;
      return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subjects[actor], aud: "synthetic-memo-trace", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } };
    } };
  const app = createApp(repository, tenant, security, undefined, undefined, undefined, undefined, undefined, undefined, options);
  const request = (path: string, body?: unknown, actor = "author") => app.request(`/v1/generative/${path}`, {
    method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer gho_${actor}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const generate = async () => {
    const response = await request("attempts", { capability: "ic-credit-memo-generator", context: { modelId, projectId: project, period, units: ["USD", "breach"], sourceIds: [...sources.keys()], configuration: { templateId: "memo-template", templateVersion: "v1" } }, question: "Assemble the pinned synthetic facts.", proofRequired: false, parentAttemptId: null });
    expect(response.status).toBe(200);
    return response.json() as Promise<{ draftId: string; draftDigest: string }>;
  };
  const exportDraft = (id: string, actor = "author", approvedOnly = false) => request(`drafts/${id}/exports`, { recipientSubject: subjects.recipient, approvedOnly }, actor);
  // A stored revision rewritten underneath the service, with its record digest recomputed so it still reads as
  // intact: the shape a persistence fault, a migration or a direct write would leave behind.
  const rewrite = (id: string, change: (draft: { facts: Fact[] }) => void) => {
    const row = state.groundedRecords.find(r => r.id === id)!;
    change((row.body as { draft: { facts: Fact[] } }).draft);
    row.sha256 = hash(row.body);
  };
  return { state, sources, request, generate, exportDraft, rewrite };
}

it("every exported memo claim cites an admitted source fact, including critical risks the planner omitted", async () => {
  const f = await fixture(), selected = await f.generate();
  const response = await f.exportDraft(selected.draftId);
  expect(response.status).toBe(200);
  const artifact = await response.json();
  expect(artifact).toMatchObject({ status: "draft", watermark: "DRAFT", distribution: "not_performed",
    draft: { kind: "grounded_citation_draft", watermark: "DRAFT", languageGeneration: "not_run", completeWorkloadProof: "unsupported_complete_workload" } });
  const facts = artifact.draft.facts as Fact[];
  expect(facts.length).toBeGreaterThan(1);
  for (const fact of facts) {
    const source = f.sources.get(fact.citation.sourceId);
    expect(source, `claim ${fact.id} cites an exported source`).toBeDefined();
    expect(fact.citation.factId).toBe(fact.id);
    expect(fact.artifactDigest).toBe(source!.receipt.artifact.sha256);
    const sourced = JSON.parse(Buffer.from(source!.bytes).toString("utf8")).facts.find((s: { id: string }) => s.id === fact.id);
    expect(fact.value).toBe(sourced.value);
  }
  // Every critical fact of every source is present although the planner cited none of them.
  const critical = [...f.sources.keys()].map(sourceId => `${sourceId}/risk`).sort();
  expect(facts.filter(x => x.severity === "critical").map(x => `${x.citation.sourceId}/${x.id}`).sort()).toEqual(critical);
  for (const quote of artifact.draft.quotes) {
    expect(quote).toMatchObject({ sourceId: "deal_file", paragraphId: "document", trust: "untrusted_source_data", artifactDigest: f.sources.get("deal_file")!.receipt.artifact.sha256 });
  }
});

const rewrites: [string, (draft: { facts: Fact[] }) => void][] = [
  ["an uncited claim added", d => { d.facts.push({ ...d.facts[0], id: "uncited", value: "1000000", citation: { sourceId: "board_minutes", factId: "uncited" } } as Fact); }],
  ["a cited figure altered", d => { d.facts.find(x => x.id === "cash")!.value = "99"; }],
  ["a critical risk claim dropped", d => { d.facts.splice(d.facts.findIndex(x => x.severity === "critical"), 1); }],
  ["a claim re-pointed to another source", d => { d.facts.find(x => x.id === "cash")!.citation.sourceId = "valuation"; }],
];
for (const [name, change] of rewrites) {
  it(`refuses export, review and read of a stored revision with ${name}`, async () => {
    const f = await fixture(), selected = await f.generate();
    f.rewrite(selected.draftId, change);
    const response = await f.exportDraft(selected.draftId);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "uncited_draft_claim" });
    expect(response.headers.has("content-disposition")).toBe(false);
    expect(response.headers.has("x-content-sha256")).toBe(false);
    const review = await f.request(`drafts/${selected.draftId}/reviews`, { decision: "approve", reason: "Synthetic fixture review." }, "reviewer");
    expect(review.status).toBe(409);
    expect(f.state.groundedRecords.some(r => r.kind === "review")).toBe(false);
    expect((await f.request(`drafts/${selected.draftId}`)).status).toBe(409);
  });
}

it("refuses export to a caller without export authority and keeps AI output an unapproved draft", async () => {
  const f = await fixture(), selected = await f.generate();
  for (const actor of ["reviewer", "recipient", "outsider"]) {
    const response = await f.exportDraft(selected.draftId, actor);
    expect(response.status, actor).toBe(403);
    expect(response.headers.has("content-disposition")).toBe(false);
  }
  // The author cannot approve its own output; approved-only export stays refused until an independent review.
  expect((await f.request(`drafts/${selected.draftId}/reviews`, { decision: "approve", reason: "Self approval." })).status).toBe(403);
  const refused = await f.exportDraft(selected.draftId, "author", true);
  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ error: "approved_revision_required" });
  expect(f.state.groundedRecords.filter(r => r.kind === "review")).toEqual([]);
});
