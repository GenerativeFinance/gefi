// #1519: the same work on PostgreSQL (restricted role), one SQLite Durable Object per tenant, and one D1 database per tenant.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { appendAuditEvent, auditEventHash, verifyAuditChain, type StoredAuditEvent } from "../../packages/audit-events/src/index.js";
import { createRegistryModelVersions } from "../../apps/api/src/registry-model-versions.js";
import { resolveProjectGrants } from "../../apps/api/src/project-admission.js";
import catalogue from "../../packages/schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../packages/schemas/src/domain/models.js";
import type { MemoryStore } from "../../packages/db/src/index.js";
import type { Repository } from "../../packages/db/src/repository.js";
import { candidateRepository, StoreError } from "./repository.mjs";
import { ENGINES, openApp, openRepository, prepareReference, PROJECT, referenceUrl, root, sha256, startWorkerd, TENANTS, type EngineName, type Tenant } from "./engines.mjs";

const [A, B] = TENANTS;
const VERSION = "runway-1_0_0", base = `/v1/projects/${PROJECT}/model-registry/${VERSION}`;
const model = (tenant: Tenant) => tenant.org.replace(/^c1519000/, "c1519001");
const study = JSON.parse(await readFile(join(root, "services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json"), "utf8"));
const forecast = JSON.parse(await readFile(join(root, "packages/db/tests/fixtures/runway-assumption-versions.json"), "utf8")).forecastInputCase;
const worked = study.cases.find((entry: { id: string }) => entry.id === forecast);

let setup: Awaited<ReturnType<typeof prepareReference>>, workerd: ReturnType<typeof startWorkerd>, persistence: string;
const repositories = {} as Record<EngineName, Repository>;
const send: Parameters<typeof candidateRepository>[1] = (path, body) => workerd.send(path, body);
const candidate = (engine: EngineName, options = {}) => candidateRepository(engine as "d1", send, setup.reference, options);
const read = <T,>(repository: Repository, tenant: Tenant, pick: (state: MemoryStore) => T) => repository.transaction(tenant.org, async state => structuredClone(pick(state)));
const chainOf = async (repository: Repository, tenant: Tenant) => verifyAuditChain(await read(repository, tenant, state => state.auditEvents as StoredAuditEvent[]));
const event = (tenant: Tenant, kind: string) => ({ organizationId: tenant.org, actorId: tenant.user, kind, subjectType: "model", subjectId: model(tenant), payload: { synthetic: true } });

before(async () => {
  setup = await prepareReference(referenceUrl());
  persistence = await mkdtemp(join(tmpdir(), "gefi-parity-"));
  workerd = startWorkerd(persistence);
  repositories.postgresql = openRepository("postgresql", setup.appUrl, send, setup.reference);
  for (const engine of ["durable-object", "d1"] as const) {
    repositories[engine] = openRepository(engine, setup.appUrl, send, setup.reference);
    // Each store starts from the same provisioned rows, read through the canonical repository.
    for (const tenant of TENANTS) await candidate(engine).provision(tenant.org, await read(repositories.postgresql, tenant, state => state));
  }
});
after(async () => {
  await repositories.postgresql?.close();
  await setup?.sql.end();
  await workerd?.stop();
  if (persistence) await rm(persistence, { recursive: true, force: true });
});

/** Everything an operator and a user do to run GF-M38, over HTTP where a route exists. */
async function journey(repository: Repository, tenant: Tenant) {
  const { app, producers } = await openApp(repository, tenant);
  const headers = { Authorization: tenant.token, "Content-Type": "application/json" };
  const ask = async (path: string, init: RequestInit = {}) => {
    const response = await app.request(path, { headers, ...init });
    return { status: response.status, body: await response.json() as any };
  };
  const input = { modelId: model(tenant), modelVersion: 1, input: worked.input, proofRequired: false };
  const run = (key: string, body: unknown = input) => ask(`${base}/runs`, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) });
  await repository.transaction(tenant.org, async state => {
    const content = '{"fixture":"storage-parity"}', stamp = new Date(), artifact = randomUUID();
    state.models.push({ id: model(tenant), organizationId: tenant.org, projectId: PROJECT, name: "Parity fixture", version: 1, status: "draft",
      contentHash: sha256(content), createdAt: stamp, updatedAt: stamp });
    state.artifacts.push({ id: artifact, organizationId: tenant.org, modelId: model(tenant), modelVersion: 1, kind: "version_snapshot", content,
      sha256: sha256(content), mediaType: "application/json", createdBy: tenant.user, createdAt: stamp });
    state.modelVersions.push({ id: randomUUID(), modelId: model(tenant), version: 1, contentHash: sha256(content), artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    appendAuditEvent(state, event(tenant, "model.created"));
  });
  const bundle = await readFile(join(root, "ci/fixtures/gfm-admission-GF-M38.json"));
  const adoption = await ask(`/v1/projects/${PROJECT}/model-evidence/admission-bundles`, { method: "POST",
    headers: { ...headers, "X-Content-SHA256": sha256(bundle) }, body: new Uint8Array(bundle) });
  const producer = producers.get(VERSION)!, definitions = validateRegistry(catalogue), scope = { tenantId: tenant.org, projectId: PROJECT };
  await createRegistryModelVersions(repository, { organizationId: tenant.org, subject: tenant.subject }, { resolveGrants: resolveProjectGrants,
    resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
  }).append(scope, { schemaVersion: "gefi.domain.v1", id: VERSION, definitionId: producer.definitionId, version: producer.tag, engine: producer.engine,
    configuration: producer.configuration, acceptedEvidenceIds: [adoption.body.resultId], capabilities: ["deterministic"],
    environment: { id: "runway-reference-environment", sha256: adoption.body.version.environmentDigest, bytes: 0, mediaType: "application/json" } });
  const early = await run("before-activation");
  const activation = await ask(`${base}/activations`, { method: "POST", headers: { ...headers, "Idempotency-Key": "activate" },
    body: JSON.stringify({ capability: "deterministic", experimentResultId: adoption.body.resultId, permittedUse: ["Public reference fixture"],
      limitations: ["No forecast calibration"], reason: "Registered reference comparison" }) });
  const first = await run("gfm38");
  const download = await app.request(first.body.artifact?.uri ?? "/missing", { headers });
  const bytes = Buffer.from(await download.arrayBuffer());
  const output = JSON.parse(bytes.toString("utf8"));
  return { ask, run, app, headers, first, bytes, output, input,
    comparable: { adoption: adoption.status, early, activation: activation.status, run: first.status, download: download.status,
      digestHolds: sha256(bytes) === first.body.receipt?.artifact.sha256, wire: first.body.result?.wire.status, output: output.output,
      changedRequest: await run("gfm38", { ...input, proofRequired: true }), staleInput: (await run("stale", { ...input, input: { ...input.input, sourceObservedOn: "2025-01-01" } })).body.result.wire.reason,
      wrongProject: await ask(base.replace(PROJECT, "unknown-project")) } };
}
const journeys = {} as Record<EngineName, Awaited<ReturnType<typeof journey>>>;

test("GF-M38 gives the frozen reference output, and every engine answers alike", async () => {
  for (const engine of ENGINES) journeys[engine] = await journey(repositories[engine], A);
  const reference = journeys.postgresql.comparable;
  assert.deepEqual([reference.adoption, reference.early.status, reference.activation, reference.run, reference.download, reference.digestHolds, reference.wire],
    [201, 409, 201, 201, 200, true, "passed"]);
  assert.deepEqual(reference.output, worked.observed);
  for (const engine of ENGINES.slice(1)) assert.deepEqual(journeys[engine].comparable, reference, engine);
});

test("the stored state has the same shape on every engine, apart from generated ids, times and digests", async () => {
  const shape = (value: unknown): unknown => value instanceof Date ? "date" : Array.isArray(value) ? value.map(shape)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, shape(v)]))
      : typeof value === "string" ? value.replace(/[0-9a-f]{64}/g, "digest").replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/g, "uuid").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time") : value;
  const rows = async (engine: EngineName) => shape(await read(repositories[engine], A, state => Object.fromEntries(Object.entries(state)
    .map(([key, list]) => [key, (list as unknown[]).map(row => JSON.stringify(shape(row))).sort()]))));
  const reference = await rows("postgresql");
  for (const engine of ENGINES.slice(1)) assert.deepEqual(await rows(engine), reference, engine);
});

for (const engine of ENGINES) describe(engine, () => {
  test("another organisation's user, rows and ids are refused", async () => {
    const own = journeys[engine], other = await journey(repositories[engine], B);
    const before = await read(repositories[engine], A, state => state);
    // B's own project has the same id, model version and idempotency key as A's.
    assert.notEqual(other.first.body.receipt.runId, own.first.body.receipt.runId);
    const asB = { headers: { ...own.headers, Authorization: B.token } };
    assert.equal((await own.ask(base, asB)).status, 403);
    assert.equal((await own.ask(`${base}/runs`, { method: "POST", ...asB, headers: { ...asB.headers, "Idempotency-Key": "intruder" }, body: JSON.stringify(own.input) })).status, 403);
    assert.equal((await own.ask(other.first.body.artifact.uri)).status, 404);
    assert.equal((await own.run("foreign-model", { ...own.input, modelId: model(B) })).status, 404);
    // Below the API: a row of B's written inside A's unit of work.
    await assert.rejects(repositories[engine].transaction(A.org, async state => { appendAuditEvent({ auditEvents: state.auditEvents }, event(A, "model.changed"));
      state.artifacts.push({ ...state.artifacts[0]!, id: randomUUID(), organizationId: B.org }); }));
    await assert.rejects(repositories[engine].transaction(randomUUID(), async () => {}), engine === "d1" ? /store_binding_missing/ : /tenant_not_provisioned/);
    assert.deepEqual(await read(repositories[engine], A, state => state), before);
  });

  test("a review that fails while it is stored leaves no decision and no audit event", async () => {
    const repository = repositories[engine], review = randomUUID();
    await repository.transaction(A.org, async state => { state.governanceReviews.push({ id: review, organizationId: A.org, modelId: model(A), artifactId: state.artifacts[0]!.id,
      scopeHash: "0".repeat(64), scope: {}, requestedBy: A.user, reviewerIds: ["synthetic-reviewer"], reason: "Synthetic", createdAt: new Date() } as never);
      appendAuditEvent(state, event(A, "governance.review.requested")); });
    const before = await read(repository, A, state => state);
    const decide = (state: MemoryStore) => {
      const row = { id: randomUUID(), organizationId: A.org, reviewId: review, actorId: "synthetic-reviewer", kind: "review.approved", reason: "Synthetic", payload: {}, createdAt: new Date() };
      state.governanceEvents.push(row as never);
      appendAuditEvent(state, { ...event(A, "governance.review.approved"), record: { table: "governance_events", row } });
      state.models.find(entry => entry.id === model(A))!.status = "approved";
    };
    await assert.rejects(repository.transaction(A.org, async state => { decide(state); throw new Error("reviewer_session_lost"); }), /reviewer_session_lost/);
    // The decision and its event are valid; a later event that repeats a sequence makes the store refuse the whole unit.
    await assert.rejects(repository.transaction(A.org, async state => { decide(state);
      const repeated = appendAuditEvent(state, event(A, "model.changed")); repeated.sequence! -= 1; repeated.hash = auditEventHash(repeated); }));
    assert.deepEqual(await read(repository, A, state => state), before);
    await repository.transaction(A.org, async state => decide(state));
    assert.equal((await read(repository, A, state => state.governanceEvents)).length, before.governanceEvents.length + 1);
  });

  test("twenty competing decisions have one winner and an unbroken audit chain", async () => {
    const repository = repositories[engine], before = await chainOf(repository, A);
    const results = await Promise.all(Array.from({ length: 20 }, (_, index) => repository.transaction(A.org, async state => {
      const row = state.models.find(entry => entry.id === model(A))!;
      if (row.name.startsWith("claimed")) return false;
      row.name = `claimed ${index}`;
      appendAuditEvent(state, event(A, "model.claimed"));
      return true;
    })));
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal((await read(repository, A, state => state.models))[0]!.name, `claimed ${results.indexOf(true)}`);
    const after = await chainOf(repository, A);
    assert.deepEqual([after.ok, after.intactThrough], [true, before.intactThrough + 1]);
    // Independent writers all land, one sequence each.
    await Promise.all(Array.from({ length: 20 }, () => repository.transaction(A.org, async state => { appendAuditEvent(state, event(A, "model.viewed")); })));
    assert.deepEqual(await chainOf(repository, A).then(chain => [chain.ok, chain.intactThrough]), [true, after.intactThrough + 20]);
  });

  test("immutable rows, deletions and operator tables cannot be changed", async () => {
    const attempts: ((state: MemoryStore) => void)[] = [
      state => { state.auditEvents[0]!.kind = "rewritten"; }, state => { state.runOutputs[0]!.createdAt = new Date(0); },
      state => { state.auditEvents.pop(); }, state => { state.projectGrants[0]!.permissions = []; }, state => { state.memberships[0]!.role = "viewer"; },
    ];
    const before = await read(repositories[engine], A, state => state);
    for (const attempt of attempts) await assert.rejects(repositories[engine].transaction(A.org, async state => attempt(state)));
    assert.deepEqual(await read(repositories[engine], A, state => state), before);
  });
});

test("a candidate writer that outlives its lease cannot publish", async () => {
  for (const engine of ["durable-object", "d1"] as const) {
    const slow = candidate(engine, { leaseMs: 20 }).repository, before = await chainOf(repositories[engine], A);
    let taken: () => void, finish: () => void;
    const started = new Promise<void>(resolve => { taken = resolve; }), released = new Promise<void>(resolve => { finish = resolve; });
    const stale = slow.transaction(A.org, async state => { appendAuditEvent(state, event(A, "model.stale")); taken(); await released; });
    const refused = assert.rejects(stale, (error: StoreError) => error.code === "lease_lost");
    await started;
    await repositories[engine].transaction(A.org, async state => { appendAuditEvent(state, event(A, "model.current")); });
    finish!();
    await refused;
    const after = await read(repositories[engine], A, state => state.auditEvents);
    assert.equal(after.filter(row => row.kind === "model.stale").length, 0, engine);
    assert.equal((await chainOf(repositories[engine], A)).intactThrough, before.intactThrough + 1, engine);
  }
});

test("after a restart, a retry returns the original run and the chain continues", async () => {
  const before = {} as Record<EngineName, MemoryStore>;
  for (const engine of ENGINES) before[engine] = await read(repositories[engine], A, state => state);
  await repositories.postgresql.close();
  await workerd.stop();
  workerd = startWorkerd(persistence);
  repositories.postgresql = openRepository("postgresql", setup.appUrl, send, setup.reference);
  for (const engine of ENGINES) {
    assert.deepEqual(await read(repositories[engine], A, state => state), before[engine], engine);
    const { app } = await openApp(repositories[engine], A), { headers, first, input, bytes } = journeys[engine];
    const retry = await app.request(`${base}/runs`, { method: "POST", headers: { ...headers, "Idempotency-Key": "gfm38" }, body: JSON.stringify(input) });
    const body = await retry.json() as any;
    assert.deepEqual([retry.status, body.replayed, body.receipt], [200, true, first.body.receipt], engine);
    assert.deepEqual(Buffer.from(await (await app.request(first.body.artifact.uri, { headers })).arrayBuffer()), bytes, engine);
    assert.deepEqual(await read(repositories[engine], A, state => state), before[engine], engine);
    await repositories[engine].transaction(A.org, async state => { appendAuditEvent(state, event(A, "model.reopened")); });
    assert.equal((await chainOf(repositories[engine], A)).ok, true, engine);
  }
});

test("an audit event that skips a sequence is refused by the candidates, and stored but reported on PostgreSQL", async () => {
  const skip = async (state: MemoryStore) => { const row = appendAuditEvent(state, event(B, "model.skipped")); row.sequence! += 1; row.hash = auditEventHash(row); };
  for (const engine of ["durable-object", "d1"] as const) {
    await assert.rejects(repositories[engine].transaction(B.org, skip), (error: StoreError) => error.code === "store_audit_chain_broken");
    assert.equal((await chainOf(repositories[engine], B)).ok, true, engine);
  }
  await repositories.postgresql.transaction(B.org, skip);
  assert.equal((await chainOf(repositories.postgresql, B)).broken?.reason, "event_missing");
});

test("known gap: only PostgreSQL refuses an artifact whose digest does not match its bytes", async () => {
  const forge = async (state: MemoryStore) => { state.artifacts.push({ ...state.artifacts[0]!, id: randomUUID(), modelVersion: 2, sha256: "0".repeat(64) }); };
  await assert.rejects(repositories.postgresql.transaction(B.org, forge), (error: { constraint_name?: string }) => error.constraint_name === "artifact_bytes_digest");
  for (const engine of ["durable-object", "d1"] as const) {
    await repositories[engine].transaction(B.org, forge);
    assert.equal(await read(repositories[engine], B, state => state.artifacts.filter(row => row.sha256 === "0".repeat(64)).length), 1, engine);
  }
});

test("an unbound tenant and an unknown engine are refused, not served from elsewhere", async () => {
  assert.deepEqual(await workerd.send(`/d1/${randomUUID()}/begin`, {}), { status: 503, body: { error: "store_binding_missing" } });
  assert.equal((await workerd.send(`/memory/${A.org}/begin`, {})).status, 503);
});
