import { createHash } from "node:crypto";
import { serve } from "@hono/node-server";
import { afterAll, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMemoryStore, memoryRepository } from "@gefi/db";
import { createApp } from "../index.js";
import type { ApiSecurity } from "../authorization.js";
import { sourceBundle, payload, period } from "./test-support.js";
import type { GroundedOptions } from "./service.js";
import { hash, type SourceBundle } from "./grounding.js";

// Route-contract conformance only: fictional actors, permitted synthetic source
// bytes, in-memory serialized repository and citation-only fixture planner.
// No new quality score, provider evaluation or durable deployment claim.
const tenant = "memo-export-fixture", project = "memo-project";
const modelId = "00000000-0000-4000-8000-000000000077";
const subjects = { author: "github|1401", reviewer: "github|1402", recipient: "github|1403", outsider: "github|1404" };
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const observations: { file: string; status: number; sha256: string; headers: Record<string, string> }[] = [];
const evidenceDir = process.env.GEFI_MEMO_EXPORT_EVIDENCE;
afterAll(() => {
  if (evidenceDir) writeFileSync(join(evidenceDir, "downloads.json"), JSON.stringify(observations, null, 2) + "\n", { flag: "wx" });
});

async function fixture({ provider = true, backend = true } = {}) {
  const state = createMemoryStore(), stamp = new Date("2026-12-01T00:00:00Z");
  for (const [actor, subject] of Object.entries(subjects)) {
    state.users.push({ id: actor, email: `${actor}@example.invalid`, displayName: actor, identitySubject: subject, disabledAt: null, createdAt: stamp });
    state.memberships.push({ id: actor, userId: actor, organizationId: tenant, role: actor === "author" ? "analyst" : actor === "reviewer" ? "reviewer" : "viewer", createdAt: stamp });
  }
  state.models.push({ id: modelId, projectId: project, organizationId: tenant, name: "Synthetic memo export fixture", version: 1, status: "draft", contentHash: null, createdAt: stamp, updatedAt: stamp });
  const memory = memoryRepository(state);
  // Same explicit component adapter as #833; this does not enable tenant memory
  // storage in the application runtime or claim PostgreSQL coverage.
  const repository = { ...memory, transaction<T>(id: string | null, work: Parameters<typeof memory.transaction<T>>[1]) {
    if (id !== tenant) throw new Error("fixture_tenant_mismatch");
    return memory.transaction(null, work);
  } };
  const sources = new Map<string, SourceBundle>();
  async function put(role: string, value = "12") {
    const facts = payload(value);
    if (role === "financials") facts.facts.push({ ...facts.facts[0], id: "residual", metric: "reconciliation_residual", value: "0" });
    sources.set(role, await sourceBundle(tenant, project, role, facts, { evidenceRole: role, reviewed: true, templateId: "memo-template", templateVersion: "v1", sourceRevision: value === "12" ? "source-v1" : "source-v2" }));
  }
  for (const role of ["template", "deal_file", "financials", "valuation", "risk"]) await put(role);
  let recipientAllowed = true, sourceAllowed = true, plannerCalls = 0;
  const plan = { citations: [{ sourceId: "financials", factId: "cash", unit: "USD", currency: "USD" }], quotes: [] };
  const options: GroundedOptions = {
    sourceRevision: "a".repeat(40),
    resolveAdmission: (_state, actor, requested) => ({ subjectId: actor.userId, tenantId: tenant,
      projectIds: requested === project && actor.userId !== "outsider" && (actor.userId !== "recipient" || recipientAllowed) ? [project] : [],
      permissions: ["drafts:read", "runs:read", "evidence:read", ...(actor.userId === "author" ? ["drafts:write", "drafts:export"] : []), ...(actor.userId === "reviewer" ? ["drafts:review"] : [])] }),
    loadSource: (_state, admission, id) => sourceAllowed && admission.projectIds.includes(project) ? sources.get(id) : undefined,
    planner: provider ? async () => { plannerCalls++; return plan; } : undefined,
  };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "synthetic-memo-export",
    verifyIdentity: async (request) => {
      const actor = request.headers.get("authorization")?.replace("Bearer gho_", "") as keyof typeof subjects;
      return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subjects[actor], aud: "synthetic-memo-export", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } };
    } };
  const app = createApp(repository, tenant, security, undefined, undefined, undefined, undefined, undefined, undefined, backend ? options : undefined);
  const request = (path: string, body?: unknown, actor = "author") => app.request(`/v1/generative/${path}`, {
    method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer gho_${actor}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  async function generate(parentAttemptId: string | null = null) {
    const response = await request("attempts", { capability: "ic-credit-memo-generator", context: { modelId, projectId: project, period, units: ["USD", "breach"], sourceIds: [...sources.keys()], configuration: { templateId: "memo-template", templateVersion: "v1" } }, question: "Assemble the pinned synthetic facts.", proofRequired: false, parentAttemptId });
    expect(response.status).toBe(200);
    return response.json();
  }
  const download = async (id: string, approvedOnly = false, recipientSubject = subjects.recipient, actor = "author") => {
    const response = await request(`drafts/${id}/exports`, { recipientSubject, approvedOnly }, actor);
    if (evidenceDir) {
      mkdirSync(evidenceDir, { recursive: true });
      const bytes = new Uint8Array(await response.clone().arrayBuffer());
      const file = `export-${String(observations.length + 1).padStart(2, "0")}-${response.status}.json`;
      writeFileSync(join(evidenceDir, file), bytes, { flag: "wx" });
      observations.push({ file, status: response.status, sha256: sha(bytes), headers: Object.fromEntries(response.headers) });
    }
    return response;
  };
  async function approve(id: string) {
    const response = await request(`drafts/${id}/reviews`, { decision: "approve", reason: "Executed independent synthetic fixture review; no professional judgment claim." }, "reviewer");
    expect(response.status).toBe(200);
  }
  return { app, state, sources, request, generate, download, approve, plan, correct: () => put("financials", "14"),
    revokeRecipient: () => { recipientAllowed = false; }, revokeSource: () => { sourceAllowed = false; }, plannerCalls: () => plannerCalls };
}

it("downloads exact selected revision with recipient/model/project scope and an actual byte hash", async () => {
  const f = await fixture(), selected = await f.generate();
  const response = await f.download(selected.draftId);
  expect(response.status).toBe(200);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const artifact = JSON.parse(Buffer.from(bytes).toString("utf8"));
  expect(artifact).toMatchObject({ id: selected.draftId, digest: selected.draftDigest,
    exportScope: { tenantId: tenant, projectId: project, modelId, recipientSubject: subjects.recipient },
    revision: { parentDraftId: null, supersededByDraftIds: [], state: "no_recorded_successor" }, distribution: "not_performed" });
  expect(response.headers.get("content-disposition")).toBe(`attachment; filename="gefi-document-${selected.draftId}-${selected.draftDigest}.json"`);
  expect(response.headers.get("content-type")).toMatch(/^application\/json/);
  expect(response.headers.get("x-content-sha256")).toBe(sha(bytes));
  expect(response.headers.get("etag")).toBe(`"sha256-${sha(bytes)}"`);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(artifact.draft.facts.find((fact: { citation: { sourceId: string }; id: string }) => fact.citation.sourceId === "financials" && fact.id === "cash")).toMatchObject({ value: "12", artifactDigest: f.sources.get("financials")!.receipt.artifact.sha256 });
});

it("a draft export has no final approval and approved-only export is refused", async () => {
  const f = await fixture(), selected = await f.generate();
  expect(await (await f.download(selected.draftId)).json()).toMatchObject({ status: "draft", watermark: "DRAFT", draft: { watermark: "DRAFT", languageGeneration: "not_run" } });
  const response = await f.download(selected.draftId, true);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "approved_revision_required" });
  expect(response.headers.has("content-disposition")).toBe(false);
  expect(f.state.groundedRecords.some(row => row.kind === "review")).toBe(false);
});

it("superseded reviewed revision stays attributable and its child never inherits approval", async () => {
  const f = await fixture(), original = await f.generate();
  await f.approve(original.draftId);
  const originalRow = structuredClone(f.state.groundedRecords.find(row => row.id === original.draftId));
  const revisionResponse = await f.request(`drafts/${original.draftId}/revisions`, { ...f.plan, quotes: [{ sourceId: "deal_file", paragraphId: "document" }] });
  expect(revisionResponse.status).toBe(200);
  const revision = await revisionResponse.json();
  const historical = await (await f.download(original.draftId, true)).json();
  expect(historical).toMatchObject({ id: original.draftId, digest: original.draftDigest, status: "approved",
    revision: { parentDraftId: null, supersededByDraftIds: [revision.id], state: "superseded" } });
  const current = await (await f.download(revision.id)).json();
  expect(current).toMatchObject({ id: revision.id, digest: revision.digest, status: "draft", watermark: "DRAFT",
    revision: { parentDraftId: original.draftId, supersededByDraftIds: [], state: "no_recorded_successor" } });
  expect((await f.download(revision.id, true)).status).toBe(409);
  expect(f.state.groundedRecords.find(row => row.id === original.draftId)).toEqual(originalRow);
});

it("corrected source blocks the old approved download and leaves old bytes intact", async () => {
  const f = await fixture(), original = await f.generate();
  await f.approve(original.draftId);
  const originalRow = structuredClone(f.state.groundedRecords.find(row => row.id === original.draftId));
  const oldSource = structuredClone(f.sources.get("financials"));
  await f.correct();
  const blocked = await f.download(original.draftId, true);
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toEqual({ error: "stale_source_citation" });
  expect(blocked.headers.has("content-disposition")).toBe(false);
  const corrected = await f.generate(original.attemptId);
  const artifact = await (await f.download(corrected.draftId)).json();
  expect(artifact).toMatchObject({ id: corrected.draftId, digest: corrected.draftDigest, status: "draft", watermark: "DRAFT" });
  expect(corrected.draftId).not.toBe(original.draftId);
  expect(artifact.draft.facts.find((fact: { citation: { sourceId: string }; id: string }) => fact.citation.sourceId === "financials" && fact.id === "cash")).toMatchObject({ value: "14", artifactDigest: f.sources.get("financials")!.receipt.artifact.sha256 });
  expect(f.sources.get("financials")!.receipt.artifact.sha256).not.toBe(oldSource!.receipt.artifact.sha256);
  expect(f.state.groundedRecords.find(row => row.id === original.draftId)).toEqual(originalRow);
  expect(hash(originalRow!.body)).toBe(originalRow!.sha256);
});

for (const reason of ["recipient-project", "recipient-disabled", "source-rights", "model-project"] as const) {
  it(`fails closed without a download for revoked ${reason}`, async () => {
    const f = await fixture(), selected = await f.generate();
    if (reason === "recipient-project") f.revokeRecipient();
    if (reason === "recipient-disabled") f.state.users.find(user => user.id === "recipient")!.disabledAt = new Date();
    if (reason === "source-rights") f.revokeSource();
    if (reason === "model-project") f.state.models[0].projectId = "foreign-project";
    const response = await f.download(selected.draftId);
    expect(response.status).toBe(403);
    expect(response.headers.has("content-disposition")).toBe(false);
    expect(response.headers.has("x-content-sha256")).toBe(false);
    expect(await response.text()).not.toContain('"value":"12"');
  });
}

it("checks recipient scope independently of the exporting caller and never runs the planner on export", async () => {
  const f = await fixture(), selected = await f.generate(), calls = f.plannerCalls();
  expect((await f.download(selected.draftId, false, subjects.outsider)).status).toBe(403);
  expect((await f.download(selected.draftId, false, subjects.recipient, "recipient")).status).toBe(403);
  expect((await f.download(selected.draftId)).status).toBe(200);
  expect(f.plannerCalls()).toBe(calls);
});

it("records provider unavailability with no downloadable memo or fabricated approval", async () => {
  const f = await fixture({ provider: false }), attempt = await f.generate();
  expect(attempt).toMatchObject({ draftId: null, draftDigest: null, wire: { status: "blocked", reason: "model_provider_unavailable" } });
  expect(f.state.groundedRecords.map(row => row.kind)).toEqual(["attempt"]);
  expect((await f.download("00000000-0000-4000-8000-000000000099")).status).toBe(403);
});

it("reports an unconfigured backend as unavailable without an attachment", async () => {
  const f = await fixture({ backend: false });
  const response = await f.download("00000000-0000-4000-8000-000000000099");
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "grounding_backend_unavailable" });
  expect(response.headers.has("content-disposition")).toBe(false);
  expect(f.state.groundedRecords).toEqual([]);
});


it("the same revision exported for two permitted recipients has distinct scoped bytes", async () => {
  const f = await fixture(), selected = await f.generate();
  const first = await f.download(selected.draftId);
  const second = await f.download(selected.draftId, false, subjects.reviewer);
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  expect(first.headers.get("x-content-sha256")).not.toBe(second.headers.get("x-content-sha256"));
  const a = await first.json(), b = await second.json();
  expect(a.exportScope.recipientSubject).toBe(subjects.recipient);
  expect(b.exportScope.recipientSubject).toBe(subjects.reviewer);
  expect([a.id, a.digest, a.draft]).toEqual([b.id, b.digest, b.draft]);
});

it("rejects client-supplied export scope and approval claims instead of embedding them", async () => {
  const f = await fixture(), selected = await f.generate();
  const response = await f.request(`drafts/${selected.draftId}/exports`, {
    recipientSubject: subjects.recipient, approvedOnly: false, status: "approved",
    exportScope: { projectId: "foreign" },
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "invalid_grounded_input" });
  expect(response.headers.has("content-disposition")).toBe(false);
});


it("downloads the selected draft through the real HTTP API and existing web proxy", async () => {
  const f = await fixture(), selected = await f.generate();
  const { forwardControlRequest } = await import(new URL("../../../web/src/lib/control-proxy.ts", import.meta.url).href);
  const server = serve({ fetch: f.app.fetch, hostname: "127.0.0.1", port: 0 });
  try {
    await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test_http_address_unavailable");
    const path = ["v1", "generative", "drafts", selected.draftId, "exports"];
    const response = await forwardControlRequest(new Request(`http://web.test/api/control/${path.join("/")}`, {
      method: "POST", headers: { authorization: "Bearer gho_author", "content-type": "application/json" },
      body: JSON.stringify({ recipientSubject: subjects.recipient, approvedOnly: false }),
    }), path, { GEFI_MODE: "demo", API_INTERNAL_URL: `http://127.0.0.1:${address.port}` });
    expect(response.status).toBe(200);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(response.headers.get("x-content-sha256")).toBe(sha(bytes));
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="gefi-document-${selected.draftId}-${selected.draftDigest}.json"`);
    expect(JSON.parse(Buffer.from(bytes).toString("utf8"))).toMatchObject({ id: selected.draftId, digest: selected.draftDigest,
      exportScope: { tenantId: tenant, projectId: project, modelId, recipientSubject: subjects.recipient }, status: "draft", watermark: "DRAFT" });
    if (evidenceDir) {
      const file = "http-proxy-download-200.json";
      writeFileSync(join(evidenceDir, file), bytes, { flag: "wx" });
      observations.push({ file, status: response.status, sha256: sha(bytes), headers: Object.fromEntries(response.headers) });
    }
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}, 20_000);
