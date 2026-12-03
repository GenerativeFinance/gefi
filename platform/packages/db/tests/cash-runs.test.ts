import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import type { CashProducer } from "../../../apps/api/src/cash-producer.js";
import type { CashRunOptions } from "../../../apps/api/src/cash-runs.js";
import { cashOptionsFromEnvironment, createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { createRuntime } from "../../../apps/api/src/runtime.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { postgresRepository } from "../src/repository.js";
import { CashFlowArtifactV1 } from "../../schemas/src/financial-cash-v1.js";

const url = process.env.TEST_CASH_DATABASE_URL;
const restored = process.env.TEST_CASH_RESTORED === "1";
const org = "11111111-1111-4111-8111-111111111111";
const user = "22222222-2222-4222-8222-222222222222";
const model = "33333333-3333-4333-8333-333333333333";
const scenario = "44444444-4444-4444-8444-444444444444";
const artifactId = "55555555-5555-4555-8555-555555555555";
const otherModel = "66666666-6666-4666-8666-666666666666";
const otherScenario = "77777777-7777-4777-8777-777777777777";
const project = "portfolio";
const subject = "github|1072";
const base = "/v1/financial/cash-runs";
const input = {
  modelId: model, modelVersion: 1, scenarioId: scenario, projectId: project, proofRequired: false,
  input: { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 2,
    openingCashMinor: "9007199254740993", thresholdMinor: "0",
    monthlyReceiptsMinor: "100", monthlyPaymentsMinor: "103", growthPpm: 0, collectionDelayDays: 0, events: [] },
};
const headers = { authorization: "Bearer gho_cashfixture", "content-type": "application/json" };
const security: ApiSecurity = {
  mode: "authenticated", audience: "cash-fixture",
  verifyIdentity: async request => {
    const authorization = request.headers.get("authorization");
    const expired = authorization === "Bearer gho_expiredfixture";
    if (authorization !== headers.authorization && !expired) return { active: false };
    const iat = Math.floor(Date.now() / 1000) - (expired ? 90 : 0);
    return { active: true, credential_type: "user",
      claims: { iss: "https://github.com", sub: subject, aud: "cash-fixture", iat, exp: iat + 60 } };
  },
};
const hash = (bytes: string) => createHash("sha256").update(bytes).digest("hex");

describe.runIf(url)("canonical exact cash routes on PostgreSQL", () => {
  const sql = postgres(url!);
  const first = postgresRepository(url!);
  const second = postgresRepository(url!);
  let producer: CashProducer;
  let options: CashRunOptions;
  let runtime: ReturnType<typeof createRuntime>;
  let app: ReturnType<typeof createApp>;
  let another: ReturnType<typeof createApp>;
  const open = (repository: typeof first, cash?: CashRunOptions) =>
    createApp(repository, org, security, undefined, undefined, undefined, undefined, cash);
  const execute = async (key: string, payload = input, target = app, path = base) =>
    target.request(path, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(payload) });

  beforeAll(async () => {
    const env = { GEFI_MODE: "demo", GEFI_ORGANIZATION_ID: org, DATABASE_URL: url, GEFI_CASH_PYTHON: process.env.TEST_CASH_PYTHON };
    const configured = await cashOptionsFromEnvironment(env);
    if (!configured) throw new Error("cash_fixture_python_required");
    options = configured;
    producer = options.producer;
    runtime = createRuntime(env, security, undefined, undefined, undefined, undefined, options);
    app = runtime.app;
    another = open(second, options);
    if (restored) return;
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    const content = '{"cash-fixture-policy":"research"}';
    const snapshotDigest = hash(content);
    const createdAt = new Date();
    await sql`insert into organizations(id,name,slug) values (${org},'Cash fixture','cash-fixture')`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${user},'cash@example.test','Cash fixture',${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project}), (${org},'limited')`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
      values (${org},${project},${user},ARRAY['runs:read','runs:write','models:read','models:write','evidence:read','evidence:write','evidence:publish','datasets:read','datasets:write','replay:read','replay:run']),
        (${org},'limited',${user},ARRAY['runs:read'])`;
    await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
      values (${org},${project},${user},'fixture')`;
    await first.transaction(org, async state => {
      const primary = { id: model, organizationId: org, name: "Runway", version: 1, status: "draft", contentHash: snapshotDigest, createdAt, updatedAt: createdAt };
      state.models.push(primary, { ...primary, id: otherModel });
      state.scenarios.push({ id: scenario, modelId: model, name: "Base", description: null, createdAt },
        { id: otherScenario, modelId: otherModel, name: "Foreign model scenario", description: null, createdAt });
      state.artifacts.push({ id: artifactId, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
        sha256: snapshotDigest, mediaType: "application/json", createdBy: user, createdAt });
      state.modelVersions.push({ id: "88888888-8888-4888-8888-888888888888", modelId: model, version: 1, contentHash: snapshotDigest,
        artifactUri: `/v1/artifacts/${artifactId}`, createdAt });
    });
    const scope = { tenantId: org, projectId: project };
    const datasets = createProvisionedDatasetRepository(first, { organizationId: org, subject });
    const fields = [{ name: "provenance", type: "string", unit: "commitment" }];
    await datasets.register({ schemaVersion: "gefi.domain.v1", id: "fixture-data", scope, providerId: "fixture",
      name: "Dataset rights fixture", storageBoundary: "participant_local", fields });
    const policyDigest = await datasets.policy({ schemaVersion: "gefi.domain.v1", id: "fixture-policy", datasetId: "fixture-data", scope, providerId: "fixture",
      version: 1, validFrom: "2000-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z", retentionUntil: "2099-01-01T00:00:00Z",
      revoked: false, permittedUses: ["derived_artifact", "marketplace_redistribution"], permittedOutputs: ["derived_artifact", "aggregate_metrics"], existingArtifactAction: "quarantine" });
    await datasets.snapshot({ schemaVersion: "gefi.domain.v1", id: "snapshot-1", datasetId: "fixture-data", scope, providerId: "fixture",
      contentDigest: "b".repeat(64), schemaDigest: await digest("data-schema", fields), policyDigest, asOf: "2026-01-05T00:00:00Z",
      interval: { start: "2026-01-01T00:00:00Z", end: "2026-01-04T00:00:00Z" },
      records: [{ id: "commitment-1", eventTime: "2026-01-02T00:00:00Z", availableAt: "2026-01-03T00:00:00Z", vintageId: "v1" }],
      parentSnapshotId: null, correctionReason: null, quality: [{ checkId: "timestamps", status: "passed", limitation: "Fixture metadata only" }],
    });
    // Real bounded producer conformance, scoped separately from the full catalogue experiment.
    const modelVersionId = `${model}-v1`;
    const definitionId = "model-startup-runway-tracker";
    const engine = { id: "cashflow-1-0-0", sha256: producer.engineDigest, bytes: producer.engineBytes, mediaType: "application/x-python" };
    const parameters = { fixture: "cash-component-conformance" };
    const stamp = new Date().toISOString();
    const manifest = await buildManifest({
      schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: definitionId, modelVersionId,
      sourceRevision: producer.sourceRevision, sourceDigest: producer.engineDigest, environmentDigest: producer.environmentDigest,
      engine, datasets: [], transforms: [], numericalSemanticsId: "cashflow-1-0-0", parameters, policies: ["d".repeat(64)],
      ceilings: { cpuSeconds: 10, wallSeconds: 10, memoryBytes: 134_217_728, artifactBytes: 4_194_304, gpuCount: 0, spendingMicros: "0" },
      requestedAssurance: "none",
    });
    const attempt = { id: "cash-conformance-attempt", runId: "cash-conformance-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt: stamp };
    const result = await producer.produce(input.input, {
      scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
      sourceRevision: producer.sourceRevision, engineDigest: producer.engineDigest, environmentDigest: producer.environmentDigest,
    });
    if (!("artifact" in result)) throw new Error("conformance_producer_failed");
    const output = canonical(CashFlowArtifactV1.parse(result.artifact));
    const outputIdentity = { id: randomUUID(), sha256: hash(output), bytes: Buffer.byteLength(output), mediaType: "application/json" };
    const principal = { organizationId: org, subject };
    const services = {
      resolveGrants: resolveProjectGrants, checkBindings: () => true,
      readPermittedArtifact: async () => Buffer.from(output),
    };
    const runs = createRunManifestRepository(first, principal, services);
    await runs.admit(manifest);
    await runs.attempt(attempt);
    const receipt = await runs.recordOutput({
      id: "cash-conformance-receipt", scope, modelVersionId, runId: attempt.runId, attemptId: attempt.id,
      manifestId: manifest.manifestId, artifact: outputIdentity, createdAt: stamp,
    });
    const evidence = createExperimentEvidenceRepository(first, principal, services);
    const experimentId = "cash-component-conformance";
    const criteriaDigest = await evidence.registerPlan({
      schemaVersion: "gefi.domain.v1", id: experimentId, version: "cashflow-v1", scope, manifestId: manifest.manifestId,
      requiredArtifactRoles: ["cash_result"], requiredSuite: false,
      criteria: [{ id: "valid", metricId: "valid", unit: "boolean", operator: "eq", threshold: 1, description: "Typed output matched" }],
    });
    const observed = await evidence.ingest({
      schemaVersion: "gefi.domain.v1", id: "conformance-evidence", experimentId, experimentVersion: "cashflow-v1", scope,
      wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: producer.sourceRevision },
      attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, criteriaDigest,
      environmentDigest: producer.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", parameters),
      metrics: [{ id: "valid", value: 1, unit: "boolean", denominator: null, interval: null }],
      artifacts: [{ role: "cash_result", receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt: stamp, completedAt: stamp,
      states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
      limitations: ["Cash producer conformance on public fixture inputs"],
    });
    const versions = createRegistryModelVersions(first, principal, {
      resolveGrants: resolveProjectGrants,
      resolveDefinition: id => ({
        schemaVersion: "gefi.domain.v1", id, experimentId: "GF-M01", sourceId: id, slug: "cash-fixture",
        name: "Cash fixture", family: "cash", purpose: "Component conformance", permittedUse: ["fixture"], availability: "planned",
        capabilities: [], inputSchema: {}, outputSchema: {}, evaluationRequirements: ["fixture"], initialExperimentStatus: "not_run",
      }),
      approveSource: (_scope, _version, source) => source.sourceRevision === producer.sourceRevision,
      approveImplementation: () => false,
    });
    await versions.append(scope, {
      schemaVersion: "gefi.domain.v1", id: modelVersionId, definitionId, version: "1", capabilities: ["deterministic"], engine,
      configuration: { id: artifactId, sha256: snapshotDigest, bytes: Buffer.byteLength(content), mediaType: "application/json" },
      environment: { id: "fixture-environment", sha256: producer.environmentDigest, bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [observed.id],
    });
    await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
      values (${org},${project},${model},${scenario},1,'USD',2,ARRAY['snapshot-1'])`;
  }, 30_000);
  afterAll(async () => { await Promise.all([sql.end(), first.close(), second.close(), runtime?.repository.close(), runtime?.readiness.close()]); });

  it.runIf(!restored)("discovers only currently admitted identities and rejects untrusted requests", async () => {
    expect((await app.request("/v1/financial/cash-projects")).status).toBe(401);
    expect(await (await app.request("/v1/financial/cash-projects", { headers })).json()).toEqual({ projectIds: [project] });
    expect((await app.request("/v1/financial/cash-projects/limited/contexts", { headers })).status).toBe(403);
    const datasets = createProvisionedDatasetRepository(first, { organizationId: org, subject });
    await expect(datasets.register({ schemaVersion: "gefi.domain.v1", id: "untrusted", scope: {tenantId: org, projectId: project},
      providerId: "different", name: "Unknown provider", storageBoundary: "participant_local",
      fields: [{ name: "value", type: "string", unit: "commitment" }] })).rejects.toThrow("dataset_provider_permission_required");
    await expect(sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
      values (${org},'limited',${model},${otherScenario},1,'USD',2,ARRAY['snapshot-1'])`).rejects.toMatchObject({ code: "23514" });
    const catalogue = await app.request(`/v1/projects/${project}/model-registry`, { headers });
    expect(catalogue.status).toBe(200);
    expect((await catalogue.json()).definitions).toHaveLength(92);
    const versionUrl = `/v1/projects/${project}/model-registry/${model}-v1`;
    expect(await (await app.request(versionUrl, { headers })).json()).toMatchObject({
      evidenceStatus: "bound", exactCash: { status: "available" }, source: { sourceRevision: producer.sourceRevision },
    });
    const full = await app.request(versionUrl + "?definitionId=model-startup-runway-tracker&capability=deterministic", { headers });
    expect(await full.json()).toEqual({ status: "blocked", reason: "model_not_implemented" });
    const contexts = await app.request(`/v1/financial/cash-projects/${project}/contexts`, { headers });
    expect(await contexts.json()).toMatchObject({ contexts: [{ modelId: model, scenarioId: scenario, modelVersion: 1, currency: "USD", minorDigits: 2 }] });
    expect((await execute("bad-project", { ...input, projectId: "unauthorized" })).status).toBe(403);
    expect((await execute("bad-scenario", { ...input, scenarioId: otherScenario })).status).toBe(403);
    expect((await execute("bad-currency", { ...input, input: { ...input.input, minorDigits: 3 } })).status).toBe(400);
    expect((await execute("unavailable", input, open(first))).status).toBe(503);
    expect((await sql`select id from domain_cash_runs`).length).toBe(0);
  });

  it.runIf(!restored)("commits once across instances and exposes exact receipt bytes with layered authorization", async () => {
    const [left, right] = await Promise.all([execute("durable-main"), execute("durable-main", input, another, "/v1/ai/tools/project_cash")]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    const result = await left.json();
    expect(await right.json()).toEqual(result);
    expect(result).toMatchObject({ runId: expect.any(String), attempt: { id: expect.any(String) },
      evidenceId: expect.any(String), receipt: { id: expect.any(String) }, wire: { status: "passed" } });
    expect(result.manifest.body.datasets[0].snapshotId).toBe("snapshot-1");
    expect(result.manifest.body.modelVersionId).toBe(`${model}-v1`);
    expect((await sql`select id from domain_cash_runs where idempotency_key='durable-main'`).length).toBe(1);
    expect((await sql`select id from domain_run_attempts where run_id=${result.runId}`).length).toBe(1);
    expect((await execute("durable-main", { ...input, input: { ...input.input, horizonMonths: 3 } })).status).toBe(409);
    const artifact = await another.request(result.artifact.uri, { headers });
    const json = await artifact.text();
    expect(artifact.headers.get("X-Content-SHA256")).toBe(hash(json));
    expect(artifact.headers.get("ETag")).toBe(`"sha256-${hash(json)}"`);
    expect(artifact.headers.get("Cache-Control")).toBe("private, no-store");
    const parsed = CashFlowArtifactV1.parse(JSON.parse(json));
    expect(parsed.input.openingCashMinor).toBe("9007199254740993");
    expect(parsed.result.staticRunway).toEqual({ status: "finite", numerator: "9007199254740993", denominator: "3", unit: "months" });
    expect(parsed.result.thresholdCrossing).toEqual({ status: "not_reached", date: null, pointIndex: null });
    expect((await another.request(`/v1/artifacts/${result.artifact.id}`, { headers })).status).toBe(404);
    const list = await app.request(`${base}?projectId=${project}`, { headers });
    expect(await list.json()).toMatchObject({ runs: [{ runId: result.runId }] });
    const projectUrl = `/v1/projects/${project}`;
    const evidenceUrl = `${projectUrl}/evidence/${result.evidenceId}`;
    const genericArtifact = `${projectUrl}/receipts/${result.receipt.id}/artifact`;
    expect(await (await app.request("/v1/projects", { headers })).json()).toMatchObject({ organizationId: org, projectIds: ["limited", project] });
    expect((await app.request(evidenceUrl, { headers: { authorization: "Bearer gho_expiredfixture" } })).status).toBe(401);
    expect((await app.request(`/v1/projects/limited/receipts/${result.receipt.id}/artifact`, { headers })).status).toBe(404);
    expect((await app.request(`${projectUrl}/evidence/nonexistent`, { headers })).status).toBe(404);
    const history = await (await app.request(`${projectUrl}/runs/${result.runId}`, { headers })).json();
    expect(history).toMatchObject({ manifestId: result.manifest.manifestId, attempts: [result.attempt] });
    expect(history).not.toHaveProperty("parameters");
    const attemptDetail = await (await app.request(`${projectUrl}/attempts/${result.attempt.id}`, { headers })).json();
    expect(attemptDetail).toMatchObject({ receipts: [result.receipt], evidence: { id: result.evidenceId, status: "passed" } });
    expect(await (await app.request(genericArtifact, { headers })).text()).toBe(json);
    const observation = await (await app.request(evidenceUrl, { headers })).json();
    expect(observation.id).toBe(result.evidenceId);
    const published = await (await app.request(`${evidenceUrl}/publication`, { headers })).json();
    expect(published).toMatchObject({ resultId: result.evidenceId, status: "passed", computation: "passed", proof: "not_run" });
    for (const field of ["artifact", "artifacts", "limitations", "metrics", "wire", "suite", "dataVersions"]) {
      expect(published).not.toHaveProperty(field);
    }
    expect((await app.request(evidenceUrl, { method: "POST", headers, body: JSON.stringify({ status: "passed", proof: "passed" }) })).status).toBe(403);

    const scope = { tenantId: org, projectId: project };
    const principal = { organizationId: org, subject };
    const provider = projectEvidenceServices(second);
    const substitutedStore = createRunManifestRepository(second, principal, {
      ...provider, readPermittedArtifact: async () => Buffer.from(json.replace("9007199254740993", "9007199254740994")),
    });
    await expect(substitutedStore.retrieve(scope, result.receipt.id)).rejects.toThrow("artifact_digest_or_size_mismatch");
    const revokedDuringRead = createRunManifestRepository(second, principal, {
      ...provider, readPermittedArtifact: async (...args) => {
        const bytes = await provider.readPermittedArtifact(...args);
        await sql`update domain_cash_policies set revoked_at=now() where project_id=${project}`;
        return bytes;
      },
    });
    try {
      await expect(revokedDuringRead.retrieve(scope, result.receipt.id)).rejects.toThrow("artifact_use_denied");
    } finally {
      await sql`update domain_cash_policies set revoked_at=null where project_id=${project}`;
    }
    await sql`update domain_cash_policies set revoked_at=now() where project_id=${project}`;
    try {
      expect((await app.request(result.artifact.uri, { headers })).status).toBe(403);
      expect((await another.request(genericArtifact, { headers })).status).toBe(403);
      expect((await another.request(`${evidenceUrl}/publication`, { headers })).status).toBe(403);
      expect((await execute("durable-main")).status).toBe(403);
    } finally { await sql`update domain_cash_policies set revoked_at=null where project_id=${project}`; }
    await sql`update domain_project_grants set expires_at=now() where project_id=${project}`;
    try { expect((await another.request(result.artifact.uri, { headers })).status).toBe(403); }
    finally { await sql`update domain_project_grants set expires_at=null where project_id=${project}`; }
    await sql`update users set disabled_at=now() where id=${user}`;
    try { expect((await another.request(result.artifact.uri, { headers })).status).toBe(403); }
    finally { await sql`update users set disabled_at=null where id=${user}`; }
    await expect(sql`update artifacts set content='{}' where id=${result.artifact.id}`).rejects.toMatchObject({ code: "23514" });
  }, 30_000);

  it.runIf(!restored)("retains actual blocked and failed attempts without a receipt and preserves unavailable values", async () => {
    const blocked = await execute("proof-required", { ...input, proofRequired: true });
    expect(blocked.status).toBe(503);
    const blockedRun = await blocked.json();
    expect(blockedRun).toMatchObject({ receipt: null, artifact: null, wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } });
    const attemptRead = await app.request(`/v1/projects/${project}/attempts/${blockedRun.attempt.id}`, { headers });
    expect(await attemptRead.json()).toMatchObject({ receipts: [], evidence: { status: "blocked" } });
    const failure = await execute("overflow", { ...input, input: { ...input.input, openingCashMinor: "9223372036854775807",
      monthlyPaymentsMinor: "0" } });
    expect(failure.status).toBe(422);
    expect(await failure.json()).toMatchObject({ receipt: null, artifact: null, wire: { status: "failed", reason: "AMOUNT_RANGE" } });
    const hacked = open(first, { ...options, producer: { ...producer, async produce(...args) {
      const actual = await producer.produce(...args);
      return "artifact" in actual ? { ...actual, artifact: { ...CashFlowArtifactV1.parse(actual.artifact), runId: "substituted" } } : actual;
    } } });
    const substituted = await execute("substituted", input, hacked);
    expect(substituted.status).toBe(422);
    expect(await substituted.json()).toMatchObject({ receipt: null, artifact: null, wire: { status: "failed" } });
    const unbounded = await execute("unbounded", { ...input, input: { ...input.input, monthlyPaymentsMinor: "0" } });
    expect(unbounded.status).toBe(200);
    const body = await unbounded.json();
    const bytes = await (await another.request(body.artifact.uri, { headers })).json();
    expect(bytes.result.staticRunway).toEqual({ status: "unbounded", unit: "months", numerator: null, denominator: null });
  }, 30_000);

  it.runIf(!restored)("replays actual exact and approximate cash with fenced durable outcomes", async () => {
    const [source] = await sql`select id from domain_cash_runs where idempotency_key='durable-main'`;
    const original = await (await app.request(`${base}/${source.id}`, { headers })).json();
    const url = `${base}/${source.id}/replays`;
    const rerun = (key: string, mode: string, target = app) => target.request(url, {
      method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify({ mode }),
    });
    const historical = await app.request(`${base}/${source.id}/historical`, { headers });
    expect(historical.status).toBe(200);
    expect(await historical.json()).toMatchObject({ mode: "retrieve_evidence", executed: false,
      artifactDigestVerified: true, output: original.receipt });
    expect((await sql`select id from domain_cash_replays`).length).toBe(0);

    const duplicate = await Promise.all([rerun("exact-cash", "exact_replay"), rerun("exact-cash", "exact_replay", another)]);
    expect(duplicate.map(result => result.status).sort()).toEqual([200, 202]);
    const [left, right] = await Promise.all(duplicate.map(result => result.json()));
    expect(left.replay.requestAttemptId).toBe(right.replay.requestAttemptId);
    const savedUrl = `${url}/${left.replay.requestAttemptId}`;
    const saved = await (await another.request(savedUrl, { headers })).json();
    expect(saved).toMatchObject({ replay: { mode: "exact_replay", status: "passed", inputMatch: true, outputMatch: true,
      outputDigest: original.receipt.artifact.sha256 }, attempt: { parentAttemptId: original.attempt.id },
      output: { artifact: { sha256: original.receipt.artifact.sha256 } } });
    const replayBytes = await another.request(`/v1/projects/${project}/receipts/${saved.output.id}/artifact`, { headers });
    expect(replayBytes.status).toBe(200);
    expect(hash(await replayBytes.text())).toBe(original.receipt.artifact.sha256);
    expect((await rerun("exact-cash", "approximate_rerun")).status).toBe(409);
    expect((await sql`select id from domain_cash_replays where idempotency_key='exact-cash'`).length).toBe(1);

    const approximate = await rerun("approx-cash", "approximate_rerun");
    expect(approximate.status).toBe(200);
    expect(await approximate.json()).toMatchObject({ replay: { status: "inconclusive", outputMatch: null,
      reason: "new_attempt_no_exact_reproduction_claim" }, attempt: { parentAttemptId: original.attempt.id },
      output: { id: expect.any(String) } });
    const unavailable = open(first, { ...options, producer: { ...producer, engineDigest: "d".repeat(64) } });
    const missing = await rerun("missing-engine", "exact_replay", unavailable);
    expect(missing.status).toBe(503);
    expect(await missing.json()).toMatchObject({ replay: { status: "blocked", outputMatch: null,
      reason: "exact_engine_environment_or_determinism_unavailable" }, attempt: { parentAttemptId: original.attempt.id }, output: null });

    const changed = open(first, { ...options, producer: { ...producer, async produce(...args) {
      const actual = await producer.produce(...args);
      if ("reason" in actual) return actual;
      const artifact = CashFlowArtifactV1.parse(actual.artifact);
      return { ...actual, artifact: { ...artifact, result: { ...artifact.result, currentNetBurnMinor: "4" } } };
    } } });
    const mismatch = await rerun("changed-output", "exact_replay", changed);
    expect(mismatch.status).toBe(422);
    expect(await mismatch.json()).toMatchObject({ replay: { status: "failed", reason: "output_digest_mismatch", outputMatch: false },
      output: null });

    const revoker = open(first, { ...options, producer: { ...producer, async produce(...args) {
      const actual = await producer.produce(...args);
      await sql`update domain_cash_policies set revoked_at=now() where project_id=${project}`;
      return actual;
    } } });
    try {
      expect((await rerun("policy-lost", "exact_replay", revoker)).status).toBe(403);
      expect((await another.request(savedUrl, { headers })).status).toBe(403);
      const [blocked] = await sql`select result,output_receipt_id from domain_cash_replays where idempotency_key='policy-lost'`;
      expect(blocked).toMatchObject({ result: { status: "blocked", reason: "rerun_policy_denied" }, output_receipt_id: null });
    } finally {
      await sql`update domain_cash_policies set revoked_at=null where project_id=${project}`;
    }
    await expect(sql`update domain_cash_replays set result='{}' where idempotency_key='exact-cash'`).rejects.toMatchObject({ code: "23514" });
  }, 30_000);

  it.runIf(restored)("returns identical bytes from the restored database with a new API instance", async () => {
    const [row] = await sql`select id from domain_cash_runs where idempotency_key='durable-main'`;
    const result = await another.request(`${base}/${row.id}`, { headers });
    expect(result.status).toBe(200);
    const run = await result.json();
    const artifact = await app.request(run.artifact.uri, { headers });
    const bytes = await artifact.text();
    expect(artifact.status).toBe(200);
    expect(hash(bytes)).toBe(run.artifact.sha256);
    expect(Buffer.byteLength(bytes)).toBe(run.artifact.bytes);
    expect(CashFlowArtifactV1.parse(JSON.parse(bytes)).input.openingCashMinor).toBe("9007199254740993");
    const [replay] = await sql`select id from domain_cash_replays where idempotency_key='exact-cash'`;
    const restoredReplay = await another.request(`${base}/${row.id}/replays/${replay.id}`, { headers });
    expect(restoredReplay.status).toBe(200);
    expect(await restoredReplay.json()).toMatchObject({ replay: { status: "passed", outputMatch: true, outputDigest: hash(bytes) },
      attempt: { parentAttemptId: run.attempt.id } });

  });
});
