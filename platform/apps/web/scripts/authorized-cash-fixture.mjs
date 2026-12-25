// Seeds one authorized cash project on a fresh PostgreSQL database and serves the real API.
// Fixture identities only: bearer tokens below are resolved by a fixture identity verifier,
// never by a real identity provider. Run with tsx from apps/api, for example:
//   GEFI_CASH_DATABASE_URL=postgres://.../empty GEFI_CASH_PYTHON=/usr/bin/python3 \
//   pnpm --dir platform/apps/api exec tsx platform/apps/web/scripts/authorized-cash-fixture.mjs
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const load = (path) => import(pathToFileURL(resolve(platform, path)).href);
// Database drivers resolve from the owning db package, not from the web app.
const fromDb = createRequire(resolve(platform, "packages/db/package.json"));
const dep = (name) => import(pathToFileURL(fromDb.resolve(name)).href);
const { drizzle } = await dep("drizzle-orm/postgres-js");
const { migrate } = await dep("drizzle-orm/postgres-js/migrator");
const { default: postgres } = await dep("postgres");
const { createRuntime } = await load("apps/api/src/runtime.ts");
const { cashOptionsFromEnvironment, createProvisionedDatasetRepository, resolveProjectGrants } =
  await load("apps/api/src/project-admission.ts");
const { createRunManifestRepository } = await load("apps/api/src/run-manifests.ts");
const { createExperimentEvidenceRepository } = await load("apps/api/src/experiment-evidence.ts");
const { createRegistryModelVersions } = await load("apps/api/src/registry-model-versions.ts");
const { postgresRepository } = await load("packages/db/src/repository.ts");
const { admissionBundleOptionsFromEnvironment } = await load("apps/api/src/admission-bundle-runtime.ts");
const { canonical, digest } = await load("packages/schemas/src/domain/common.ts");
const { buildManifest } = await load("packages/schemas/src/domain/manifests.ts");
const { CashFlowArtifactV1 } = await load("packages/schemas/src/financial-cash-v1.ts");
// The owner's own helper for admitting a cash component at a further model version (used by its #429 suite).
const { admitCashComponentVersion } = await load("packages/db/tests/cash-version-fixture.ts");

export const ids = {
  org: "11111111-1111-4111-8111-111111111111",
  owner: "22222222-2222-4222-8222-222222222222",
  model: "33333333-3333-4333-8333-333333333333",
  scenario: "44444444-4444-4444-8444-444444444444",
  artifact: "55555555-5555-4555-8555-555555555555",
  reviewerOne: "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1",
  reviewerTwo: "a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2",
  readOnly: "a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3",
  project: "portfolio",
  versionId: "33333333-3333-4333-8333-333333333333-v1",
  /** A second approved scenario of the primary model (same scenario IDs as the owner's #423 suite). */
  downside: "4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d",
  /** A second model whose recorded assumption is edited after an approved review (same IDs as the owner's #429 suite). */
  burnModel: "b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1",
  burnScenario: "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2",
  burnSnapshot: "b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3",
  burnAssumption: "b4b4b4b4-b4b4-4b4b-8b4b-b4b4b4b4b4b4",
  modelAdmin: "b5b5b5b5-b5b5-4b5b-8b5b-b5b5b5b5b5b5",
  burnV1: "b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1-v1",
  burnV2: "b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1-v2",
};
/** Fixture bearer token → identity subject. */
export const tokens = {
  owner: ["Bearer gho_cashowner", "github|1072"],
  reviewerOne: ["Bearer gho_reviewerone", "github|2001"],
  reviewerTwo: ["Bearer gho_reviewertwo", "github|2002"],
  readOnly: ["Bearer gho_readonly", "github|2003"],
  modelAdmin: ["Bearer gho_modeladmin", "github|2005"],
};
const subjects = Object.fromEntries(Object.values(tokens));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const cashInput = {
  modelId: ids.model, modelVersion: 1, scenarioId: ids.scenario, projectId: ids.project, proofRequired: false,
  input: { currency: "USD", minorDigits: 2, startDate: "2027-01-01", horizonMonths: 3,
    openingCashMinor: "25000000", thresholdMinor: "0",
    monthlyReceiptsMinor: "4000000", monthlyPaymentsMinor: "11250075", growthPpm: 0, collectionDelayDays: 0, events: [] },
};
/** Burn plan: opening 10,000.00 USD, threshold 4,000.00 USD, net burn 1,500.00 USD a month, so cash first crosses in month 5. */
export const burnInput = { currency: "USD", minorDigits: 2, startDate: "2026-01-01", horizonMonths: 6, openingCashMinor: "1000000",
  thresholdMinor: "400000", monthlyReceiptsMinor: "100000", monthlyPaymentsMinor: "250000", growthPpm: 0, collectionDelayDays: 0, events: [] };
export const burnRequest = (modelVersion, input = burnInput) =>
  ({ modelId: ids.burnModel, modelVersion, scenarioId: ids.burnScenario, projectId: ids.project, proofRequired: false, input });

export async function startAuthorizedCashApi({ databaseUrl, python }) {
  assert.ok(databaseUrl && python, "database URL and absolute Python path are required");
  const security = {
    mode: "authenticated", identityEnvironment: "dev", audience: "cash-fixture",
    verifyIdentity: async (request) => {
      const subject = subjects[request.headers.get("authorization") ?? ""];
      if (!subject) return { active: false };
      const iat = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user",
        claims: { iss: "https://github.com", sub: subject, aud: "cash-fixture", iat, exp: iat + 60 } };
    },
  };
  const env = { GEFI_MODE: "demo", GEFI_ORGANIZATION_ID: ids.org, DATABASE_URL: databaseUrl, GEFI_CASH_PYTHON: python };
  const options = await cashOptionsFromEnvironment(env);
  assert.ok(options, "cash producer unavailable");
  const { producer } = options;
  const sql = postgres(databaseUrl, { onnotice: () => {} });
  await migrate(drizzle(sql), { migrationsFolder: resolve(platform, "packages/db/drizzle") });
  const repository = postgresRepository(databaseUrl);
  const { org, owner, model, scenario, artifact, project } = ids;
  const content = '{"cash-fixture-policy":"research"}';
  const snapshotDigest = hash(content);
  const createdAt = new Date();
  await sql`insert into organizations(id,name,slug) values (${org},'Cash fixture','cash-fixture')`;
  await sql`insert into users(id,email,display_name,identity_subject) values
    (${owner},'owner@example.test','Cash owner',${tokens.owner[1]}),
    (${ids.reviewerOne},'reviewer-one@example.test','Reviewer one',${tokens.reviewerOne[1]}),
    (${ids.reviewerTwo},'reviewer-two@example.test','Reviewer two',${tokens.reviewerTwo[1]}),
    (${ids.readOnly},'read-only@example.test','Read only',${tokens.readOnly[1]}),
    (${ids.modelAdmin},'model-admin@example.test','Model admin',${tokens.modelAdmin[1]})`;
  await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'),
    (${org},${ids.reviewerOne},'reviewer'), (${org},${ids.reviewerTwo},'analyst'), (${org},${ids.readOnly},'viewer'),
    (${org},${ids.modelAdmin},'admin')`;
  await sql`insert into domain_projects(organization_id,id) values (${org},${project})`;
  await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
    (${org},${project},${owner},ARRAY['runs:read','runs:write','models:read','models:write','evidence:read','evidence:write','evidence:publish','datasets:read','datasets:write']),
    (${org},${project},${ids.reviewerOne},ARRAY['runs:read','evidence:read','models:read','results:review']),
    (${org},${project},${ids.reviewerTwo},ARRAY['runs:read','evidence:read','models:read','results:review']),
    (${org},${project},${ids.modelAdmin},ARRAY['runs:read','evidence:read','models:read','models:write']),
    (${org},${project},${ids.readOnly},ARRAY['runs:read','evidence:read','models:read'])`;
  await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id) values (${org},${project},${owner},'fixture')`;
  await repository.transaction(org, async (state) => {
    state.models.push({ id: model, organizationId: org, name: "Runway", version: 1, status: "draft", contentHash: snapshotDigest, createdAt, updatedAt: createdAt });
    state.scenarios.push({ id: scenario, modelId: model, name: "Base", description: null, createdAt });
    state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
      sha256: snapshotDigest, mediaType: "application/json", createdBy: owner, createdAt });
    state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: snapshotDigest, artifactUri: `/v1/artifacts/${artifact}`, createdAt });
  });
  const scope = { tenantId: org, projectId: project };
  const principal = { organizationId: org, subject: tokens.owner[1] };
  const datasets = createProvisionedDatasetRepository(repository, principal);
  const fields = [{ name: "provenance", type: "string", unit: "commitment" }];
  await datasets.register({ schemaVersion: "gefi.domain.v1", id: "fixture-data", scope, providerId: "fixture",
    name: "Dataset rights fixture", storageBoundary: "participant_local", fields });
  const policyDigest = await datasets.policy({ schemaVersion: "gefi.domain.v1", id: "fixture-policy", datasetId: "fixture-data", scope,
    providerId: "fixture", version: 1, validFrom: "2000-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z", retentionUntil: "2099-01-01T00:00:00Z",
    revoked: false, permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact", "aggregate_metrics"], existingArtifactAction: "quarantine" });
  await datasets.snapshot({ schemaVersion: "gefi.domain.v1", id: "snapshot-1", datasetId: "fixture-data", scope, providerId: "fixture",
    contentDigest: "b".repeat(64), schemaDigest: await digest("data-schema", fields), policyDigest, asOf: "2026-01-05T00:00:00Z",
    interval: { start: "2026-01-01T00:00:00Z", end: "2026-01-04T00:00:00Z" },
    records: [{ id: "commitment-1", eventTime: "2026-01-02T00:00:00Z", availableAt: "2026-01-03T00:00:00Z", vintageId: "v1" }],
    parentSnapshotId: null, correctionReason: null, quality: [{ checkId: "timestamps", status: "passed", limitation: "Fixture metadata only" }] },
  // #1252: the operator fixture's register entry (platform/data-sources/operator-cash-fixture.json).
  { sourceId: "operator-cash-fixture", termsVersion: "repository-fixture-v1", retrieval: { retrievedAt: "2026-01-05T00:00:00Z",
    retrievedBy: "operator-cash-fixture", locator: "platform/apps/web/scripts/authorized-cash-fixture.mjs", sha256: "b".repeat(64) } });
  // Bounded producer conformance bound to the returned registry version (same shape as the owner's cash suite).
  const definitionId = "model-startup-runway-tracker";
  const engine = { id: "cashflow-1-0-0", sha256: producer.engineDigest, bytes: producer.engineBytes, mediaType: "application/x-python" };
  const parameters = { fixture: "cash-component-conformance" };
  const stamp = new Date().toISOString();
  const manifest = await buildManifest({ schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: definitionId, modelVersionId: ids.versionId,
    sourceRevision: producer.sourceRevision, sourceDigest: producer.engineDigest, environmentDigest: producer.environmentDigest,
    engine, datasets: [], transforms: [], numericalSemanticsId: "cashflow-1-0-0", parameters, policies: ["d".repeat(64)],
    ceilings: { cpuSeconds: 10, wallSeconds: 10, memoryBytes: 134_217_728, artifactBytes: 4_194_304, gpuCount: 0, spendingMicros: "0" },
    requestedAssurance: "none" });
  const attempt = { id: "cash-conformance-attempt", runId: "cash-conformance-run", manifestId: manifest.manifestId, parentAttemptId: null, createdAt: stamp };
  const produced = await producer.produce(cashInput.input, { scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
    sourceRevision: producer.sourceRevision, engineDigest: producer.engineDigest, environmentDigest: producer.environmentDigest });
  assert.ok("artifact" in produced, "conformance producer failed");
  const output = canonical(CashFlowArtifactV1.parse(produced.artifact));
  const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => Buffer.from(output) };
  const runs = createRunManifestRepository(repository, principal, services);
  await runs.admit(manifest);
  await runs.attempt(attempt);
  const receipt = await runs.recordOutput({ id: "cash-conformance-receipt", scope, modelVersionId: ids.versionId, runId: attempt.runId,
    attemptId: attempt.id, manifestId: manifest.manifestId, createdAt: stamp,
    artifact: { id: randomUUID(), sha256: hash(output), bytes: Buffer.byteLength(output), mediaType: "application/json" } });
  const evidence = createExperimentEvidenceRepository(repository, principal, services);
  const criteriaDigest = await evidence.registerPlan({ schemaVersion: "gefi.domain.v1", id: "cash-component-conformance", version: "cashflow-v1",
    scope, manifestId: manifest.manifestId, requiredArtifactRoles: ["cash_result"], requiredSuite: false,
    criteria: [{ id: "valid", metricId: "valid", unit: "boolean", operator: "eq", threshold: 1, description: "Typed output matched" }] });
  const observed = await evidence.ingest({ schemaVersion: "gefi.domain.v1", id: "conformance-evidence", experimentId: "cash-component-conformance",
    experimentVersion: "cashflow-v1", scope,
    wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: producer.sourceRevision },
    attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, criteriaDigest,
    environmentDigest: producer.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", parameters),
    metrics: [{ id: "valid", value: 1, unit: "boolean", denominator: null, interval: null }],
    artifacts: [{ role: "cash_result", receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt: stamp, completedAt: stamp,
    states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
    limitations: ["Cash producer conformance on public fixture inputs"] });
  const versions = createRegistryModelVersions(repository, principal, {
    resolveGrants: resolveProjectGrants,
    resolveDefinition: (id) => ({ schemaVersion: "gefi.domain.v1", id, experimentId: "GF-M01", sourceId: id, slug: "cash-fixture",
      name: "Cash fixture", family: "cash", purpose: "Component conformance", permittedUse: ["fixture"], availability: "planned",
      capabilities: [], inputSchema: {}, outputSchema: {}, evaluationRequirements: ["fixture"], initialExperimentStatus: "not_run" }),
    approveSource: (_scope, _version, source) => source.sourceRevision === producer.sourceRevision,
    approveImplementation: () => false,
  });
  await versions.append(scope, { schemaVersion: "gefi.domain.v1", id: ids.versionId, definitionId, version: "1", capabilities: ["deterministic"], engine,
    configuration: { id: artifact, sha256: snapshotDigest, bytes: Buffer.byteLength(content), mediaType: "application/json" },
    environment: { id: "fixture-environment", sha256: producer.environmentDigest, bytes: 0, mediaType: "application/json" },
    acceptedEvidenceIds: [observed.id] });
  await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
    values (${org},${project},${model},${scenario},1,'USD',2,ARRAY['snapshot-1'])`;
  // A Downside scenario of the same model, with its own approved policy.
  await sql`insert into scenarios(id,model_id,name) values (${ids.downside},${model},'Downside')`;
  await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
    values (${org},${project},${model},${ids.downside},1,'USD',2,ARRAY['snapshot-1'])`;
  // Burn plan v1 with one recorded assumption, its own registry version and approved policy.
  const assumptionV1 = { id: ids.burnAssumption, modelId: ids.burnModel, scenarioId: ids.burnScenario, key: "monthly_payments", value: 250000,
    unit: "currency", source: "Board plan v1", confidence: null, effectiveFrom: createdAt };
  const burnSnapshot = canonical({ schemaVersion: "gefi.financial-export.v1",
    model: { id: ids.burnModel, organizationId: org, name: "Burn plan", version: 1, status: "draft" },
    scenarios: [{ id: ids.burnScenario, modelId: ids.burnModel, name: "Plan", description: null, createdAt: createdAt.toISOString() }],
    assumptions: [{ ...assumptionV1, effectiveFrom: createdAt.toISOString() }], calculations: [] });
  await repository.transaction(org, async (state) => {
    state.models.push({ id: ids.burnModel, organizationId: org, name: "Burn plan", version: 1, status: "draft", contentHash: hash(burnSnapshot),
      createdAt, updatedAt: createdAt });
    state.scenarios.push({ id: ids.burnScenario, modelId: ids.burnModel, name: "Plan", description: null, createdAt });
    state.assumptions.push(assumptionV1);
    state.artifacts.push({ id: ids.burnSnapshot, organizationId: org, modelId: ids.burnModel, modelVersion: 1, kind: "version_snapshot",
      content: burnSnapshot, sha256: hash(burnSnapshot), mediaType: "application/json", createdBy: owner, createdAt });
    state.modelVersions.push({ id: randomUUID(), modelId: ids.burnModel, version: 1, contentHash: hash(burnSnapshot),
      artifactUri: `/v1/artifacts/${ids.burnSnapshot}`, createdAt });
  });
  const admitBurn = async (modelVersion) => {
    await admitCashComponentVersion(repository, principal, producer, { projectId: project, modelId: ids.burnModel, modelVersion, sample: burnInput });
    await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
      values (${org},${project},${ids.burnModel},${ids.burnScenario},${modelVersion},'USD',2,ARRAY['snapshot-1'])`;
  };
  await admitBurn(1);

  // GF-M admission bundles adopt against this checkout's verifier and producer modules (#427).
  const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: platform });
  const runtime = createRuntime(env, security, undefined, undefined, undefined, undefined, undefined, options, undefined, bundles);
  const app = runtime.app;
  const server = createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const proxied = await app.request(request.url, { method: request.method, headers: request.headers, body });
      response.writeHead(proxied.status, Object.fromEntries(proxied.headers));
      response.end(Buffer.from(await proxied.arrayBuffer()));
    } catch (error) {
      response.destroy(error);
    }
  });
  server.listen(Number(process.env.GEFI_CASH_API_PORT ?? 0), "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  /** Grant changes the browser check performs between steps (revocation at download time). */
  const revokeGrant = async (userId) =>
    sql`update domain_project_grants set revoked_at = now() where organization_id = ${org} and project_id = ${project} and user_id = ${userId}`;
  const restoreGrant = async (userId) =>
    sql`update domain_project_grants set revoked_at = null where organization_id = ${org} and project_id = ${project} and user_id = ${userId}`;
  const as = (who, extra = {}) => ({ authorization: tokens[who][0], "content-type": "application/json", ...extra });
  /** The ordinary propose → independent review → apply routes; the model moves to version 2. */
  const editBurnPlan = async () => {
    const proposed = await app.request("/v1/ai/tools/add_assumption", { method: "POST",
      headers: as("owner", { "Idempotency-Key": "burn-edit", "X-GeFi-Tool-Source": "Board plan v2" }),
      body: JSON.stringify({ modelId: ids.burnModel, scenarioId: ids.burnScenario, key: "monthly_payments", value: 300000, unit: "currency" }) });
    assert.equal(proposed.status, 201, await proposed.clone().text());
    const change = await proposed.json();
    const reviewed = await app.request(`/v1/ai/changes/${change.id}/review`, { method: "POST", headers: as("modelAdmin"),
      body: JSON.stringify({ decision: "approve", reason: "Board approved higher payroll" }) });
    assert.equal(reviewed.status, 200, await reviewed.clone().text());
    const applied = await app.request(`/v1/ai/changes/${change.id}/apply`, { method: "POST", headers: as("owner"), body: "{}" });
    assert.equal(applied.status, 200, await applied.clone().text());
    return applied.json();
  };
  /** Operator step after the edit: admit the cash component and approve a policy at version 2. */
  const admitBurnV2 = () => admitBurn(2);
  const close = async () => {
    server.close();
    await Promise.allSettled([sql.end(), repository.close(), runtime.repository.close(), runtime.readiness.close()]);
  };
  return { url, app, revokeGrant, restoreGrant, editBurnPlan, admitBurnV2, close };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const api = await startAuthorizedCashApi({ databaseUrl: process.env.GEFI_CASH_DATABASE_URL, python: process.env.GEFI_CASH_PYTHON });
  console.log(JSON.stringify({ api: api.url, fixtureTokens: Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, v[0]])) }));
}
