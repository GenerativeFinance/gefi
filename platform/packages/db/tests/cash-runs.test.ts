import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appendAuditEvent } from "@gefi/audit-events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import type { CashProducer } from "../../../apps/api/src/cash-producer.js";
import type { CashRunOptions } from "../../../apps/api/src/cash-runs.js";
import { cashOptionsFromEnvironment, createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { createRequestQuota } from "../../../apps/api/src/request-quota.js";
import { createRuntime } from "../../../apps/api/src/runtime.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { buildEvidenceBundle, verifyEvidenceBundle, type EvidenceRecords } from "../../schemas/src/domain/evidence-bundle.js";
import type { ReplayReceipt } from "../../schemas/src/domain/replay.js";
import { buildManifest, buildManifestV2, MANIFEST_V2, verifyManifest } from "../../schemas/src/domain/manifests.js";
import { admitNewRunManifest } from "../../../apps/api/src/run-input-origin.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { verifyAuditChains } from "../src/audit-chain";
import { postgresRepository } from "../src/repository.js";
import { exportTenant } from "../src/tenant-exit";
import { CashFlowArtifactV1 } from "../../schemas/src/financial-cash-v1.js";
import { cashRunDenials, datasetRightsEnded } from "./cash-run-denials.js";
import { admitRunwayVersion, runwayEngine } from "./runway-activation-fixture.js";
import { admitJourneyVersion, journey, scenarioInput, scenarioInputs, seedJourneyModel } from "./cash-journey-fixture.js";
import { adoptAdmissionBundle } from "../../../apps/api/src/admission-bundle-adoption.js";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import { evaluateActivation } from "../../../apps/api/src/model-activations.js";
import { scopedDomainId } from "../../../apps/api/src/domain-access.js";
import { ModelDefinition, ModelVersion, validateRegistry } from "../../schemas/src/domain/models.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { changedPackage, readPackage, sha } from "./exit-package-fixture";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";
import { readReviews, writeReviews } from "./evidence-review-journey.js";

const url = process.env.TEST_CASH_DATABASE_URL;
const restored = process.env.TEST_CASH_RESTORED === "1";
const org = "11111111-1111-4111-8111-111111111111";
const user = "22222222-2222-4222-8222-222222222222";
const model = "33333333-3333-4333-8333-333333333333";
const scenario = "44444444-4444-4444-8444-444444444444";
const artifactId = "55555555-5555-4555-8555-555555555555";
const otherModel = "66666666-6666-4666-8666-666666666666";
const otherScenario = "77777777-7777-4777-8777-777777777777";
// Downside and upside scenarios of the same model; the third has no approved cash policy.
const downside = "4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d";
const upside = "4e4e4e4e-4e4e-4e4e-8e4e-4e4e4e4e4e4e";
const unapproved = "4f4f4f4f-4f4f-4f4f-8f4f-4f4f4f4f4f4f";
// #85: scenarios bound to their own datasets, whose policies later lapse with different existing-artifact actions.
const lapsing = {
  quarantine: { scenario: "4a4a4a4a-4a4a-4a4a-8a4a-4a4a4a4a4a4a", dataset: "lapse-quarantine", snapshot: "lapse-quarantine-1", key: "lapse-quarantine-run" },
  review: { scenario: "4b4b4b4b-4b4b-4b4b-8b4b-4b4b4b4b4b4b", dataset: "lapse-review", snapshot: "lapse-review-1", key: "lapse-review-run" },
} as const;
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
// Result reviewers, a read-only project member and a member of another organization.
const reviewerOne = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const reviewerTwo = "a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2";
const readOnly = "a3a3a3a3-a3a3-4a3a-8a3a-a3a3a3a3a3a3";
const foreignUser = "a4a4a4a4-a4a4-4a4a-8a4a-a4a4a4a4a4a4";
const foreignOrg = "a5a5a5a5-a5a5-4a5a-8a5a-a5a5a5a5a5a5";
const tokens: Record<string, string> = {
  "Bearer gho_cashfixture": subject, "Bearer gho_reviewerone": "github|2001", "Bearer gho_reviewertwo": "github|2002",
  "Bearer gho_readonly": "github|2003", "Bearer gho_foreign": "github|2004", "Bearer gho_modeladmin": "github|2005", "Bearer gho_boardviewer": "github|2006",
};
const as = (token: string) => ({ ...headers, authorization: `Bearer gho_${token}` });
const security: ApiSecurity = {
  mode: "authenticated", identityEnvironment: "dev", audience: "cash-fixture",
  // These tests send far more changes in a few seconds than one person does (#1524).
  quota: createRequestQuota({ principal: { burst: 10_000, perMinute: 10_000 }, institution: { burst: 10_000, perMinute: 10_000 } }),
  verifyIdentity: async request => {
    const authorization = request.headers.get("authorization") ?? "";
    const expired = authorization === "Bearer gho_expiredfixture";
    if (!tokens[authorization] && !expired) return { active: false };
    const iat = Math.floor(Date.now() / 1000) - (expired ? 90 : 0);
    return { active: true, credential_type: "user",
      claims: { iss: "https://github.com", sub: tokens[authorization] ?? subject, aud: "cash-fixture", iat, exp: iat + 60 } };
  },
};
const hash = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
// Disposable projects for the financial tier's admitted GF-M38 result (#81, #113).
const gfm38 = { authorized: "gfm38-authorized", ungranted: "gfm38-ungranted", superseded: "gfm38-superseded", mapping: "gfm38-mapping",
  revoked: "gfm38-revoked", legacy: "gfm38-legacy" };
const platformRoot = fileURLToPath(new URL("../../../", import.meta.url));
const gfm38Adoption = (projectId: string) => `/v1/projects/${projectId}/model-evidence/admission-bundles`;
/**
 * The financial tier's exported GF-M38 admission bundle, as retrieved: `TEST_GFM38_BUNDLE` names a hosted
 * `gfm-admissions/GF-M38.json` (docs/financial/gfm-admission-bundles.md); otherwise the pinned export is used.
 */
const gfm38Bundle = () => {
  const path = process.env.TEST_GFM38_BUNDLE ?? join(platformRoot, "ci/fixtures/gfm-admission-GF-M38.json");
  return { bytes: readFileSync(path), origin: process.env.TEST_GFM38_BUNDLE ? "hosted-financial-tier-artifact" : "pinned-financial-tier-export" };
};
const gfm38Version = "runway-1_0_0";
const gfm38Url = (projectId: string, versionId = gfm38Version) => `/v1/projects/${projectId}/model-registry/${versionId}`;
const gfm38Capability = (projectId: string) => `${gfm38Url(projectId)}?definitionId=model-startup-runway-tracker&capability=deterministic`;
const gfm38Ask = { capability: "deterministic", permittedUse: ["Deterministic startup runway projection for this project's planning"],
  limitations: ["GF-M38 is reference agreement on the public runway-2026-12-04 study, not a forecast-accuracy claim"],
  reason: "Financial tier GF-M38 v1 passed for producer runway-1.0.0" };

// Users for the financial journey (#88, #429): a model admin who reviews the assumption edit and a board viewer.
const adminUser = "b5b5b5b5-b5b5-4b5b-8b5b-b5b5b5b5b5b5";
const boardViewer = "b8b8b8b8-b8b8-4b8b-8b8b-b8b8b8b8b8b8";
/** RFC 6901 pointer resolution over parsed artifact bytes, independent of the API's explanation code. */
const resolvePointer = (document: unknown, pointer: string) => pointer.split("/").slice(1)
  .map(token => token.replace(/~1/g, "/").replace(/~0/g, "~"))
  .reduce<unknown>((node, token) => (node as Record<string, unknown>)[token], document);

describe.runIf(url)("canonical exact cash routes on PostgreSQL", () => {
  const sql = postgres(url!);
  const first = postgresRepository(url!);
  const second = postgresRepository(url!);
  let producer: CashProducer;
  let options: CashRunOptions;
  let runtime: ReturnType<typeof createRuntime>;
  let app: ReturnType<typeof createApp>;
  let another: ReturnType<typeof createApp>;
  let runway: Awaited<ReturnType<typeof admitRunwayVersion>>;
  let rerun: Awaited<ReturnType<typeof admitRunwayVersion>>;
  let bundles: Awaited<ReturnType<typeof admissionBundleOptionsFromEnvironment>>;
  const open = (repository: typeof first, cash?: CashRunOptions) =>
    createApp(repository, org, security, undefined, undefined, undefined, undefined, cash, bundles);
  const execute = async (key: string, payload = input, target = app, path = base) =>
    target.request(path, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(payload) });

  beforeAll(async () => {
    const env = { GEFI_MODE: "demo", GEFI_ORGANIZATION_ID: org, DATABASE_URL: url, GEFI_CASH_PYTHON: process.env.TEST_CASH_PYTHON,
      GEFI_SOURCE_ROOT: platformRoot };
    const configured = await cashOptionsFromEnvironment(env);
    if (!configured) throw new Error("cash_fixture_python_required");
    options = configured;
    producer = options.producer;
    bundles = await admissionBundleOptionsFromEnvironment(env);
    runtime = createRuntime(env, security, undefined, undefined, undefined, undefined, undefined, options, undefined, bundles);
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
    await sql`insert into users(id,email,display_name,identity_subject) values
      (${reviewerOne},'reviewer-one@example.test','Reviewer one','github|2001'),
      (${reviewerTwo},'reviewer-two@example.test','Reviewer two','github|2002'),
      (${readOnly},'read-only@example.test','Read only','github|2003'),
      (${foreignUser},'foreign@example.test','Foreign','github|2004')`;
    await sql`insert into organizations(id,name,slug) values (${foreignOrg},'Foreign fixture','foreign-fixture')`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${reviewerOne},'reviewer'),
      (${org},${reviewerTwo},'analyst'), (${org},${readOnly},'viewer'), (${foreignOrg},${foreignUser},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project}), (${org},'limited')`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${reviewerOne},ARRAY['runs:read','evidence:read','models:read','results:review']),
      (${org},${project},${reviewerTwo},ARRAY['runs:read','evidence:read','models:read','results:review']),
      (${org},${project},${readOnly},ARRAY['runs:read','evidence:read','models:read'])`;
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
    const datasets = createProvisionedDatasetRepository(first, { organizationId: org, subject }, undefined, TEST_SOURCES);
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
    }, testSource());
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
    runway = await admitRunwayVersion(first, principal, project, producer, { versionId: "runway-v1", tag: "runway-1.0.0", planVersion: "v1" });
    rerun = await admitRunwayVersion(first, principal, project, producer, { versionId: "runway-v2", tag: "runway-1.0.1", planVersion: "v1-rerun" });
  }, 30_000);
  afterAll(async () => { await Promise.all([sql.end(), first.close(), second.close(), runtime?.repository.close(), runtime?.readiness.close()]); });

  it.runIf(!restored)("discovers only currently admitted identities and rejects untrusted requests", async () => {
    expect((await app.request("/v1/financial/cash-projects")).status).toBe(401);
    expect(await (await app.request("/v1/financial/cash-projects", { headers })).json()).toEqual({ projectIds: [project] });
    expect((await app.request("/v1/financial/cash-projects/limited/contexts", { headers })).status).toBe(403);
    const datasets = createProvisionedDatasetRepository(first, { organizationId: org, subject }, undefined, TEST_SOURCES);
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
    expect(await full.json()).toEqual({ status: "blocked", reason: "model_not_implemented", catalogueAvailability: "planned" });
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
    expect((await sql`select id from audit_events where subject_type='cash_run' and subject_id=${result.runId}`).length).toBe(1);
    const audit = await app.request("/v1/audit", { headers });
    expect(audit.status).toBe(200);
    expect((await audit.json()).items.some((event: { subjectId: string }) => event.subjectId === result.runId)).toBe(false);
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

  it.runIf(!restored)("opens the cash workspace for a scoped reviewer and preserves support and write boundaries", async () => {
    const [row] = await sql`select id from domain_cash_runs where idempotency_key='durable-main'`;
    const reviewer = as("reviewerone");
    const projects = "/v1/financial/cash-projects";
    const runUrl = `${base}/${row.id}`;
    const list = await app.request(projects, { headers: reviewer });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ projectIds: [project] });
    const paths = [`${projects}/${project}/contexts`, `${base}?projectId=${project}`, runUrl,
      `${runUrl}/artifact`, `/v1/projects/${project}/model-registry`];
    for (const path of paths) expect((await app.request(path, { headers: reviewer })).status, path).toBe(200);
    expect((await app.request(`${projects}/limited/contexts`, { headers: reviewer })).status).toBe(403);
    expect((await app.request(base, { method: "POST", headers: reviewer, body: JSON.stringify(input) })).status).toBe(403);

    await sql`update domain_project_grants set expires_at=now() where user_id=${reviewerOne}`;
    try {
      expect(await (await app.request(projects, { headers: reviewer })).json()).toEqual({ projectIds: [] });
      expect((await app.request(runUrl, { headers: reviewer })).status).toBe(403);
    } finally { await sql`update domain_project_grants set expires_at=null where user_id=${reviewerOne}`; }

    await sql`update memberships set role='support' where organization_id=${org} and user_id=${reviewerOne}`;
    try {
      for (const path of [projects, ...paths]) expect((await app.request(path, { headers: reviewer })).status, path).toBe(403);
    } finally { await sql`update memberships set role='reviewer' where organization_id=${org} and user_id=${reviewerOne}`; }
  });

  it.runIf(!restored)("reviews one exact cash result and exports only the approved bytes", async () => {
    const [row] = await sql`select id, receipt_id, attempt_id, result_id from domain_cash_runs where idempotency_key='durable-main'`;
    const runUrl = `${base}/${row.id}`;
    const run = await (await app.request(runUrl, { headers })).json();
    const request = (key: string, body: unknown, token = "cashfixture") =>
      app.request(`${runUrl}/reviews`, { method: "POST", headers: { ...as(token), "Idempotency-Key": key }, body: JSON.stringify(body) });
    const ask = { reviewerIds: [reviewerOne, reviewerTwo], reason: "Base scenario cash result for board pack" };

    expect((await app.request(`${runUrl}/reviews`, { method: "POST", body: JSON.stringify(ask) })).status).toBe(401);
    expect((await app.request(`${runUrl}/reviews`, { method: "POST", headers, body: JSON.stringify(ask) })).status).toBe(400);
    expect((await request("self", { ...ask, reviewerIds: [user] })).status).toBe(403);
    expect((await request("no-permission", { ...ask, reviewerIds: [readOnly] })).status).toBe(403);
    expect((await request("unknown", { ...ask, reviewerIds: ["b0b0b0b0-b0b0-4b0b-8b0b-b0b0b0b0b0b0"] })).status).toBe(403);
    expect((await request("duplicate", { ...ask, reviewerIds: [reviewerOne, reviewerOne] })).status).toBe(403);
    expect((await request("by-reviewer", { ...ask, reviewerIds: [reviewerTwo] }, "reviewerone")).status).toBe(403);
    const blocked = await (await execute("proof-required", { ...input, proofRequired: true })).json();
    const unreviewable = await app.request(`${base}/${blocked.runId}/reviews`, { method: "POST",
      headers: { ...headers, "Idempotency-Key": "blocked" }, body: JSON.stringify(ask) });
    expect(unreviewable.status).toBe(404);
    expect(await unreviewable.json()).toEqual({ error: "cash_output_unavailable" });

    const created = await request("board-pack", ask);
    expect(created.status).toBe(201);
    const review = await created.json();
    expect(review).toMatchObject({ runId: row.id, projectId: project, effectiveStatus: "pending", export: null, decisions: [],
      binding: { runId: row.id, receiptId: row.receipt_id, manifestId: run.manifest.manifestId, attemptId: row.attempt_id, resultId: row.result_id,
        evidenceId: run.evidenceId, artifact: run.receipt.artifact } });
    expect(review.run.receipt).toEqual(run.receipt);
    expect(await (await request("board-pack", ask)).json()).toMatchObject({ reviewId: review.reviewId });
    expect((await request("board-pack", { ...ask, reason: "changed" })).status).toBe(409);
    const reviewUrl = `${runUrl}/reviews/${review.reviewId}`;
    const decide = (token: string, decision: string, reason = "Totals reconcile to inputs") =>
      another.request(`${reviewUrl}/decisions`, { method: "POST", headers: as(token), body: JSON.stringify({ decision, reason }) });

    expect((await app.request(`${reviewUrl}/export`, { headers })).status).toBe(403);
    expect((await decide("cashfixture", "approve")).status).toBe(403);
    expect((await decide("readonly", "approve")).status).toBe(403);
    expect((await app.request(reviewUrl, { headers: as("readonly") })).status).toBe(200);
    expect((await app.request(reviewUrl, { headers: as("foreign") })).status).toBe(403);
    expect((await app.request(`${base}/${randomUUID()}/reviews/${review.reviewId}`, { headers })).status).toBe(404);

    const first = await decide("reviewerone", "approve");
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ effectiveStatus: "pending", decisions: [{ reviewerId: reviewerOne, decision: "approve", counted: true }] });
    expect((await decide("reviewerone", "approve")).status).toBe(200);
    expect((await decide("reviewerone", "reject")).status).toBe(409);
    const approved = await (await decide("reviewertwo", "approve")).json();
    expect(approved).toMatchObject({ effectiveStatus: "approved",
      export: { uri: `${reviewUrl}/export`, sha256: run.receipt.artifact.sha256 } });

    const exported = await another.request(`${reviewUrl}/export`, { headers: as("readonly") });
    expect(exported.status).toBe(200);
    const bytes = await exported.text();
    expect(hash(bytes)).toBe(run.receipt.artifact.sha256);
    expect(bytes).toBe(await (await app.request(run.artifact.uri, { headers })).text());
    expect(exported.headers.get("X-Content-SHA256")).toBe(run.receipt.artifact.sha256);
    expect(exported.headers.get("X-GeFi-Cash-Review")).toBe(review.reviewId);
    expect(exported.headers.get("X-GeFi-Review-Binding")).toBe(review.bindingDigest);
    expect(exported.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await (await app.request(`${runUrl}/reviews`, { headers })).json()).toMatchObject({
      runId: row.id, reviews: [{ reviewId: review.reviewId, effectiveStatus: "approved" }] });

    await sql`update domain_project_grants set expires_at=now() where user_id=${reviewerTwo}`;
    try {
      expect(await (await app.request(reviewUrl, { headers })).json()).toMatchObject({ effectiveStatus: "pending",
        decisions: [{ counted: true }, { reviewerId: reviewerTwo, counted: false }] });
      expect((await app.request(`${reviewUrl}/export`, { headers })).status).toBe(403);
    } finally { await sql`update domain_project_grants set expires_at=null where user_id=${reviewerTwo}`; }
    await sql`update domain_cash_policies set revoked_at=now() where project_id=${project}`;
    try {
      expect((await app.request(reviewUrl, { headers })).status).toBe(403);
      expect((await app.request(`${reviewUrl}/export`, { headers })).status).toBe(403);
    } finally { await sql`update domain_cash_policies set revoked_at=null where project_id=${project}`; }

    const second = await (await request("second-opinion", { ...ask, reviewerIds: [reviewerOne] })).json();
    const rejected = await another.request(`${runUrl}/reviews/${second.reviewId}/decisions`, { method: "POST",
      headers: as("reviewerone"), body: JSON.stringify({ decision: "reject", reason: "Collection delay assumption is unsupported" }) });
    expect(await rejected.json()).toMatchObject({ effectiveStatus: "rejected", export: null });
    expect((await app.request(`${runUrl}/reviews/${second.reviewId}/export`, { headers })).status).toBe(403);

    await expect(sql`update domain_cash_reviews set reason='edited' where id=${review.reviewId}`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`update domain_cash_review_decisions set decision='reject' where review_id=${review.reviewId}`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`insert into domain_cash_review_decisions(id,organization_id,project_id,review_id,actor_id,decision,reason,created_at)
      values (${randomUUID()},${org},${project},${review.reviewId},${readOnly},'approve','not assigned',now())`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`insert into domain_cash_reviews(id,organization_id,project_id,run_id,manifest_id,attempt_id,result_id,receipt_id,
      artifact_sha256,binding_digest,requested_by,reviewer_ids,reason,idempotency_key,input_hash,created_at)
      select ${randomUUID()},organization_id,project_id,id,manifest_id,attempt_id,result_id,receipt_id,${"f".repeat(64)},${"e".repeat(64)},
        ${reviewerOne},ARRAY[${user}]::uuid[],'creator reviews own run','sql-direct',${"d".repeat(64)},now()
      from domain_cash_runs where id=${row.id}`).rejects.toMatchObject({ code: "23514" });
    const audit = await (await app.request("/v1/audit", { headers })).json();
    expect(audit.items.some((event: { kind: string }) => event.kind.startsWith("financial.cash.review"))).toBe(false);
    expect((await sql`select kind from audit_events where subject_id=${row.id} and kind like 'financial.cash.review.%'`).length).toBe(6);
  }, 30_000);

  // Each phase needs its own name: CI counts a name that passes in both as a failure.
  for (const phase of ["live", "after restore"]) it.runIf(restored === (phase === "after restore"))(`keeps an audit chain that verifies and names an edited or missing review decision, ${phase} (#1275)`, async () => {
    const url = process.env.TEST_CASH_DATABASE_URL!;
    const chain = async () => (await verifyAuditChains(url)).organizations.find(row => row.organizationId === org)!;
    const clean = await chain();
    expect(clean, JSON.stringify(clean)).toMatchObject({ ok: true, unchained: 0 });
    const [decision] = await sql`select a.sequence, d.id, d.reason from audit_events a join domain_cash_review_decisions d
      on d.id::text = a.payload->'record'->>'id' where a.payload->'record'->>'table' = 'domain_cash_review_decisions' order by a.sequence limit 1`;
    const asSuperuser = (edit: (tx: postgres.TransactionSql) => Promise<unknown>) => sql.begin(async tx => {
      await tx`set local session_replication_role = replica`;
      await edit(tx);
    });
    try {
      await asSuperuser(tx => tx`update domain_cash_review_decisions set reason = 'edited' where id = ${decision.id}`);
      expect((await chain()).broken).toMatchObject({ sequence: decision.sequence, reason: "record_changed" });
      await asSuperuser(tx => tx`update domain_cash_review_decisions set id = ${randomUUID()}, reason = ${decision.reason} where id = ${decision.id}`)
        .then(async () => expect((await chain()).broken).toMatchObject({ sequence: decision.sequence, reason: "record_missing" }));
    } finally {
      await asSuperuser(tx => tx`update domain_cash_review_decisions set id = ${decision.id}, reason = ${decision.reason}
        where id = ${decision.id} or id::text not in (select payload->'record'->>'id' from audit_events where payload ? 'record')`);
    }
    expect((await chain()).ok).toBe(true);
  });

  it.runIf(!restored)("activates one admitted runway capability per project and blocks it on revocation or supersession", async () => {
    const registry = `/v1/projects/${project}/model-registry`;
    const versionUrl = `${registry}/runway-v1`;
    const capabilityUrl = `${versionUrl}?definitionId=model-startup-runway-tracker&capability=deterministic`;
    const activate = (key: string, body: Record<string, unknown>, url = versionUrl, token = "cashfixture") =>
      app.request(`${url}/activations`, { method: "POST", headers: { ...as(token), "Idempotency-Key": key }, body: JSON.stringify(body) });
    const ask = { capability: "deterministic", experimentResultId: runway.resultId,
      permittedUse: ["Deterministic runway projection for this project's planning"],
      limitations: ["Reference agreement on the public GF-M38 study only"], reason: "GF-M38 passed against runway-1.0.0" };

    expect(await (await app.request(capabilityUrl, { headers })).json()).toEqual({ status: "blocked", reason: "model_not_implemented",
      catalogueAvailability: "planned" });
    expect((await app.request(`${versionUrl}/activations`, { method: "POST", body: JSON.stringify(ask) })).status).toBe(401);
    expect((await activate("analyst", ask, versionUrl, "reviewertwo")).status).toBe(403);
    const denied = await activate("no-grant", ask);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "model_activation_permission_required" });
    await sql`update domain_project_grants set permissions = permissions || ARRAY['models:activate'] where user_id=${user} and project_id=${project}`;
    expect((await activate("foreign", ask, versionUrl, "foreign")).status).toBe(403);
    expect((await app.request(`${versionUrl}/activations`, { method: "POST", headers, body: JSON.stringify(ask) })).status).toBe(400);
    const reject = async (key: string, body: Record<string, unknown>, url = versionUrl) => {
      const response = await activate(key, body, url);
      return { status: response.status, body: await response.json() };
    };
    expect(await reject("proof", { ...ask, capability: "genuine_proof" })).toMatchObject({ status: 409, body: { reason: "capability_not_activatable" } });
    expect(await reject("federation", { ...ask, capability: "federation" })).toMatchObject({ status: 409, body: { reason: "capability_not_activatable" } });
    expect(await reject("prediction", { ...ask, capability: "prediction" })).toMatchObject({ status: 409, body: { reason: "unsupported_capability" } });
    // GF-M38 evidence was admitted with runway-1.0.0, not with the cash component's version or another runway version.
    expect(await reject("cash-version", ask, `${registry}/${model}-v1`)).toMatchObject({ status: 409, body: { reason: "evidence_not_admitted_with_version" } });
    expect(await reject("other-version", ask, `${registry}/runway-v2`)).toMatchObject({ status: 409, body: { reason: "evidence_not_admitted_with_version" } });
    // The cash component's own conformance evidence is not the catalogue experiment.
    const [conformance] = await sql`select result->>'id' as id from domain_experiment_results where result->>'experimentId'='cash-component-conformance'`;
    expect(await reject("conformance", { ...ask, experimentResultId: conformance.id }, `${registry}/${model}-v1`))
      .toMatchObject({ status: 409, body: { reason: "catalogue_experiment_mismatch" } });
    expect((await activate("missing", ask, `${registry}/runway-missing`)).status).toBe(404);

    const created = await activate("runway-activation", ask);
    expect(created.status).toBe(201);
    const activation = await created.json();
    expect(activation).toMatchObject({ capability: "deterministic", status: "active", reason: null, approvedBy: user, revocation: null,
      record: { definitionId: "model-startup-runway-tracker", experimentId: "GF-M38", experimentVersion: "v1", capability: "deterministic",
        modelVersion: { id: "runway-v1", version: "runway-1.0.0", engine: runwayEngine },
        source: { sourceRevision: producer.sourceRevision, sourceDigest: runwayEngine.sha256, environmentDigest: producer.environmentDigest },
        manifestId: runway.manifestId, resultId: runway.resultId, outputs: [{ role: "gfm-experiment-report", mediaType: "application/json" }],
        outcome: { status: "passed", computation: "passed", evaluated: "passed" }, permittedUse: ask.permittedUse,
        proof: { capability: "unsupported", status: "not_run" } } });
    expect(activation.record.outcome.metrics).toHaveLength(6);
    expect(activation.record.limitations).toEqual(expect.arrayContaining(ask.limitations));
    expect(await (await activate("runway-activation", ask)).json()).toMatchObject({ activationId: activation.activationId });
    expect((await activate("runway-activation", { ...ask, reason: "changed" })).status).toBe(409);
    expect(await (await activate("second", ask)).json()).toEqual({ error: "activation_exists" });

    const available = await (await another.request(capabilityUrl, { headers: as("readonly") })).json();
    expect(available).toMatchObject({ status: "available", definitionId: "model-startup-runway-tracker", versionId: "runway-v1",
      activationId: activation.activationId, catalogueAvailability: "planned", record: { manifestId: runway.manifestId } });
    // Without evidence:read, a caller sees availability and the record digest, never the evidence, approvers or reasons.
    await sql`update domain_project_grants set permissions = array_remove(permissions, 'evidence:read') where user_id=${readOnly} and project_id=${project}`;
    try {
      const redacted = await (await app.request(capabilityUrl, { headers: as("readonly") })).json();
      expect(redacted).toMatchObject({ status: "available", activationId: activation.activationId });
      expect(redacted).not.toHaveProperty("record");
      const detail = await (await app.request(versionUrl, { headers: as("readonly") })).json();
      expect(detail.activations).toEqual([{ activationId: activation.activationId, capability: "deterministic", status: "active",
        reason: null, recordDigest: activation.recordDigest, createdAt: activation.createdAt, revocation: null }]);
      expect((await app.request(`/v1/projects/${project}/experiments/${runway.resultId}`, { headers: as("readonly") })).status).toBe(404);
    } finally {
      await sql`update domain_project_grants set permissions = permissions || ARRAY['evidence:read'] where user_id=${readOnly} and project_id=${project}`;
    }
    expect(await (await app.request(`${versionUrl}?definitionId=model-startup-runway-tracker&capability=genuine_proof`, { headers })).json())
      .toMatchObject({ status: "blocked" });
    expect(await (await app.request(`${registry}/${model}-v1?definitionId=model-startup-runway-tracker&capability=deterministic`, { headers })).json())
      .toMatchObject({ status: "blocked", reason: "accepted_implementation_evidence_unavailable" });
    const listed = await (await app.request(registry, { headers })).json();
    expect(listed.definitions.find((item: { id: string }) => item.id === "model-startup-runway-tracker")).toMatchObject({
      availability: "planned", projectAvailability: "implemented", activeCapabilities: ["deterministic"] });
    expect(listed.definitions.filter((item: { projectAvailability: string }) => item.projectAvailability === "implemented")).toHaveLength(1);
    expect(await (await app.request(versionUrl, { headers })).json()).toMatchObject({ activations: [{ activationId: activation.activationId, status: "active" }],
      exactCash: { status: "blocked" } });
    expect((await app.request(capabilityUrl, { headers: as("foreign") })).status).toBe(403);
    expect((await app.request(`/v1/projects/limited/model-registry/runway-v1`, { headers })).status).toBe(404);

    // A later retry of the same plan supersedes the admitted result, even when the retry fails.
    const rerunAsk = { ...ask, experimentResultId: rerun.resultId, reason: "Rerun version" };
    const rerunActivation = await (await activate("rerun", rerunAsk, `${registry}/runway-v2`)).json();
    expect(rerunActivation).toMatchObject({ status: "active", record: { modelVersion: { id: "runway-v2" } } });
    await rerun.retry({ "reference-check-agreement": 23 });
    expect(await (await app.request(`${registry}/runway-v2`, { headers })).json()).toMatchObject({
      activations: [{ activationId: rerunActivation.activationId, status: "blocked", reason: "superseded_by_later_attempt" }] });
    expect(await (await app.request(`${registry}/runway-v2?definitionId=model-startup-runway-tracker&capability=deterministic`, { headers })).json())
      .toMatchObject({ status: "blocked" });
    expect(await reject("rerun-again", { ...rerunAsk, reason: "again" }, `${registry}/runway-v2`))
      .toMatchObject({ status: 409, body: { reason: "superseded_by_later_attempt" } });

    // Revocation is immediate and permanent for that activation; a fresh decision creates a new one.
    const revocationUrl = `${registry}/runway-v2/activations/${rerunActivation.activationId}/revocations`;
    expect((await app.request(revocationUrl, { method: "POST", headers: as("reviewertwo"), body: JSON.stringify({ reason: "x" }) })).status).toBe(403);
    const revoked = await (await app.request(revocationUrl, { method: "POST", headers, body: JSON.stringify({ reason: "Superseded by a failed rerun" }) })).json();
    expect(revoked).toMatchObject({ status: "revoked", reason: "activation_revoked", revocation: { revokedBy: user } });
    const temporary = await (await activate("temporary", { ...ask, reason: "temporary" })).json();
    expect(temporary).toEqual({ error: "activation_exists" });
    const v1Revocation = `${versionUrl}/activations/${activation.activationId}/revocations`;
    expect(await (await app.request(v1Revocation, { method: "POST", headers, body: JSON.stringify({ reason: "Board asked for re-approval" }) })).json())
      .toMatchObject({ status: "revoked" });
    expect(await (await app.request(capabilityUrl, { headers })).json()).toMatchObject({ status: "blocked" });
    const renewed = await activate("runway-renewed", { ...ask, reason: "Re-approved after board review" });
    expect(renewed.status).toBe(201);
    const current = await renewed.json();
    expect(current.record).toEqual(activation.record);
    expect(await (await app.request(capabilityUrl, { headers })).json()).toMatchObject({ status: "available", activationId: current.activationId });

    // Grant removal blocks activation without rewriting history; the database refuses edits and mismatched bindings.
    await sql`update domain_project_grants set permissions = array_remove(permissions, 'models:activate') where user_id=${user} and project_id=${project}`;
    expect(await (await activate("after-grant-removal", { ...ask, reason: "later" })).json()).toEqual({ error: "model_activation_permission_required" });
    await expect(sql`update domain_model_activations set reason='edited' where id=${current.activationId}`).rejects.toMatchObject({ code: "23514" });
    await expect(sql`delete from domain_model_activation_revocations where activation_id=${activation.activationId}`).rejects.toMatchObject({ code: "23514" });
    const forged = (overrides: { versionId?: string; resultId?: string; capability?: string; record?: unknown }) =>
      sql`insert into domain_model_activations(id,organization_id,project_id,definition_id,version_id,capability,experiment_id,result_id,
        record,record_digest,approved_by,reason,idempotency_key,input_hash,created_at)
        select ${randomUUID()},organization_id,project_id,definition_id,coalesce(${overrides.versionId ?? null}::text,version_id),
          coalesce(${overrides.capability ?? null}::text,capability),experiment_id,coalesce(${overrides.resultId ?? null}::text,result_id),
          coalesce(${overrides.record ? JSON.stringify(overrides.record) : null}::jsonb,record),record_digest,approved_by,reason,
          ${"forged-" + randomUUID().slice(0, 8)},input_hash,now()
        from domain_model_activations where id=${current.activationId}`;
    await expect(forged({ versionId: `${project}:${model}-v1` })).rejects.toMatchObject({ code: "23514" });
    await expect(forged({ resultId: `${project}:runway-v2-attempt-2-result` })).rejects.toMatchObject({ code: "23514" });
    await expect(forged({ capability: "genuine_proof", record: { ...current.record, capability: "genuine_proof" } })).rejects.toMatchObject({ code: "23514" });
    await expect(forged({ record: { ...current.record, proof: { capability: "verified" } } })).rejects.toMatchObject({ code: "23514" });
    await expect(forged({ record: { ...current.record, proof: undefined } })).rejects.toMatchObject({ code: "23514" });
    await expect(forged({ record: { ...current.record, definitionId: undefined } })).rejects.toMatchObject({ code: "23514" });
    // Positive control: the same insert-select with no override is accepted, then rolled back.
    await expect(sql.begin(async tx => {
      await tx`insert into domain_model_activations select ${randomUUID()}::uuid,organization_id,project_id,definition_id,version_id,capability,
        experiment_id,result_id,record,record_digest,approved_by,reason,'control',input_hash,created_at
        from domain_model_activations where id=${current.activationId}`;
      throw new Error("rollback_control");
    })).rejects.toThrow("rollback_control");
    expect((await sql`select kind from audit_events where subject_type='model_activation'`).map(row => row.kind).sort()).toEqual([
      "models.activation.approved", "models.activation.approved", "models.activation.approved",
      "models.activation.revoked", "models.activation.revoked"]);
  }, 30_000);

  it.runIf(!restored)("binds base, downside and upside scenarios to separately approved policies with distinct exact results", async () => {
    await sql`insert into scenarios(id,model_id,name) values (${downside},${model},'Downside'), (${upside},${model},'Upside'),
      (${unapproved},${model},'Unapproved')`;
    await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
      values (${org},${project},${model},${downside},1,'USD',2,ARRAY['snapshot-1']), (${org},${project},${model},${upside},1,'USD',2,ARRAY['snapshot-1'])`;
    const contextsOf = async () => (await (await app.request(`/v1/financial/cash-projects/${project}/contexts`, { headers })).json())
      .contexts.map((row: { scenarioName: string }) => row.scenarioName).sort();
    expect(await contextsOf()).toEqual(["Base", "Downside", "Upside"]);

    const ids = { base: scenario, downside, upside };
    const scenarioRuns = await Promise.all(Object.entries(scenarioInputs).map(async ([name, cash]) => {
      const response = await execute(`scenario-${name}`, { ...input, scenarioId: ids[name as keyof typeof ids], input: cash });
      expect(response.status).toBe(200);
      return [name, await response.json()] as const;
    }));
    const runs = Object.fromEntries(scenarioRuns);
    const bytes: Record<string, string> = {};
    for (const [name, run] of scenarioRuns) {
      expect(run).toMatchObject({ wire: { status: "passed" }, input: { scenarioId: ids[name as keyof typeof ids], input: scenarioInputs[name] },
        manifest: { body: { parameters: { scenarioId: ids[name as keyof typeof ids], input: scenarioInputs[name] } } } });
      const artifact = await another.request(run.artifact.uri, { headers });
      bytes[name] = await artifact.text();
      expect(hash(bytes[name])).toBe(run.receipt.artifact.sha256);
      expect(CashFlowArtifactV1.parse(JSON.parse(bytes[name])).input).toEqual(scenarioInputs[name]);
      const [row] = await sql`select scenario_id, receipt_id from domain_cash_runs where id=${run.runId}`;
      expect(row.scenario_id).toBe(ids[name as keyof typeof ids]);
    }
    const closing = (name: string) => BigInt(CashFlowArtifactV1.parse(JSON.parse(bytes[name])).result.periods.at(-1)!.closingMinor);
    expect(closing("downside") < closing("base") && closing("base") < closing("upside")).toBe(true);
    expect(new Set(scenarioRuns.map(([, run]) => run.manifest.manifestId)).size).toBe(3);
    expect(new Set(scenarioRuns.map(([, run]) => run.manifest.body.parameters.policyIdentity)).size).toBe(3);

    // Idempotency is per key and exact request: the same key replays, another scenario under it conflicts.
    const replay = await execute("scenario-upside", { ...input, scenarioId: upside, input: scenarioInputs.upside }, another);
    expect((await replay.json()).runId).toBe(runs.upside.runId);
    expect((await execute("scenario-upside", { ...input, scenarioId: downside, input: scenarioInputs.upside })).status).toBe(409);
    expect((await sql`select id from domain_cash_runs where idempotency_key='scenario-upside'`).length).toBe(1);

    // A scenario of this model without an approved policy, another project and another tenant are all denied.
    expect((await execute("scenario-unapproved", { ...input, scenarioId: unapproved })).status).toBe(403);
    expect((await execute("scenario-limited", { ...input, projectId: "limited", scenarioId: upside, input: scenarioInputs.upside })).status).toBe(403);
    expect((await app.request(`${base}/${runs.upside.runId}`, { headers: as("foreign") })).status).toBe(403);
    expect((await app.request(runs.upside.artifact.uri, { headers: as("foreign") })).status).toBe(403);
    expect((await app.request(`/v1/projects/limited/receipts/${runs.upside.receipt.id}/artifact`, { headers })).status).toBe(404);
    expect((await sql`select id from domain_cash_runs where idempotency_key in ('scenario-unapproved','scenario-limited')`).length).toBe(0);

    // Blocked and failed scenario attempts keep their status and never gain a receipt.
    const blocked = await execute("scenario-upside-proof", { ...input, scenarioId: upside, input: scenarioInputs.upside, proofRequired: true });
    expect(blocked.status).toBe(503);
    expect(await blocked.json()).toMatchObject({ receipt: null, artifact: null, wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } });
    const failed = await execute("scenario-downside-overflow", { ...input, scenarioId: downside,
      input: { ...scenarioInputs.downside, openingCashMinor: "9223372036854775807", monthlyPaymentsMinor: "0" } });
    expect(failed.status).toBe(422);
    expect(await failed.json()).toMatchObject({ receipt: null, artifact: null, wire: { status: "failed", reason: "AMOUNT_RANGE" } });

    // Reviewers approve the exact upside bytes; the export is those bytes and no other scenario's.
    const reviewUrl = `${base}/${runs.upside.runId}/reviews`;
    const ask = { reviewerIds: [reviewerOne, reviewerTwo], reason: "Upside scenario for the board pack" };
    const created = await app.request(reviewUrl, { method: "POST", headers: { ...headers, "Idempotency-Key": "scenario-upside-pack" },
      body: JSON.stringify(ask) });
    expect(created.status).toBe(201);
    const review = await created.json();
    expect(review.binding).toMatchObject({ runId: runs.upside.runId, artifact: runs.upside.receipt.artifact });
    for (const token of ["reviewerone", "reviewertwo"]) {
      expect((await another.request(`${reviewUrl}/${review.reviewId}/decisions`, { method: "POST", headers: as(token),
        body: JSON.stringify({ decision: "approve", reason: "Growth assumption is disclosed" }) })).status).toBe(200);
    }
    const exported = await app.request(`${reviewUrl}/${review.reviewId}/export`, { headers: as("readonly") });
    expect(exported.status).toBe(200);
    expect(await exported.text()).toBe(bytes.upside);

    // Revoking only the downside policy blocks that scenario's reads and new runs; the others are unchanged.
    await sql`update domain_cash_policies set revoked_at=now() where project_id=${project} and scenario_id=${downside}`;
    expect(await contextsOf()).toEqual(["Base", "Upside"]);
    expect((await app.request(`${base}/${runs.downside.runId}`, { headers })).status).toBe(403);
    expect((await another.request(runs.downside.artifact.uri, { headers })).status).toBe(403);
    expect((await execute("scenario-downside-after-revocation", { ...input, scenarioId: downside, input: scenarioInputs.downside })).status).toBe(403);
    for (const name of ["base", "upside"]) {
      expect(await (await another.request(runs[name].artifact.uri, { headers })).text()).toBe(bytes[name]);
    }
    const listed = (await (await app.request(`${base}?projectId=${project}`, { headers })).json()).runs.map((run: { runId: string }) => run.runId);
    expect(listed).toEqual(expect.arrayContaining([runs.base.runId, runs.upside.runId]));
    expect(listed).not.toContain(runs.downside.runId);
  }, 60_000);

  it.runIf(!restored)("records a lapsed dataset policy's existing-artifact action once per authorized cash read (#85)", async () => {
    const scope = { tenantId: org, projectId: project };
    const datasets = createProvisionedDatasetRepository(first, { organizationId: org, subject }, undefined, TEST_SOURCES);
    const fields = [{ name: "provenance", type: "string", unit: "commitment" }];
    const terms = { schemaVersion: "gefi.domain.v1", scope, providerId: "fixture", validFrom: "2000-01-01T00:00:00Z",
      expiresAt: "2099-01-01T00:00:00Z", retentionUntil: "2099-01-01T00:00:00Z", revoked: false,
      permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"] } as const;
    const runs: Record<string, { runId: string; receipt: { id: string }; artifact: { uri: string } }> = {};
    for (const [name, lapse] of Object.entries(lapsing)) {
      const action = name === "quarantine" ? "quarantine" : "require_review";
      await datasets.register({ schemaVersion: "gefi.domain.v1", id: lapse.dataset, scope, providerId: "fixture",
        name: `Lapsing ${name} fixture`, storageBoundary: "tenant", fields });
      const policyDigest = await datasets.policy({ ...terms, id: `${lapse.dataset}-policy`, datasetId: lapse.dataset, version: 1,
        existingArtifactAction: action });
      await datasets.snapshot({ schemaVersion: "gefi.domain.v1", id: lapse.snapshot, datasetId: lapse.dataset, scope, providerId: "fixture",
        contentDigest: "c".repeat(64), schemaDigest: await digest("data-schema", fields), policyDigest, asOf: "2026-01-05T00:00:00Z",
        interval: { start: "2026-01-01T00:00:00Z", end: "2026-01-04T00:00:00Z" },
        records: [{ id: "commitment-1", eventTime: "2026-01-02T00:00:00Z", availableAt: "2026-01-03T00:00:00Z", vintageId: "v1" }],
        parentSnapshotId: null, correctionReason: null, quality: [{ checkId: "timestamps", status: "passed", limitation: "Fixture metadata only" }] }, testSource());
      await sql`insert into scenarios(id,model_id,name) values (${lapse.scenario},${model},${`Lapsing ${name}`})`;
      await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
        values (${org},${project},${model},${lapse.scenario},1,'USD',2,ARRAY[${lapse.snapshot}])`;
      const response = await execute(lapse.key, { ...input, scenarioId: lapse.scenario });
      expect(response.status).toBe(200);
      runs[name] = await response.json();
      expect(runs[name]).toMatchObject({ artifactHandling: [], manifest: { body: { datasets: [{ snapshotId: lapse.snapshot }] } } });
    }
    // SR-09 below reads this comparison and this approved review again, after the data rights have ended.
    const reviewable = `${base}/${runs.quarantine.runId}`;
    expect((await app.request(`${reviewable}/replays`, { method: "POST", headers: { ...headers, "Idempotency-Key": "lapse-replay" },
      body: JSON.stringify({ mode: "exact_replay" }) })).status).toBe(200);
    const asked = await app.request(`${reviewable}/reviews`, { method: "POST", headers: { ...headers, "Idempotency-Key": "lapse-review" },
      body: JSON.stringify({ reviewerIds: [reviewerOne, reviewerTwo], reason: "Lapsing data review" }) });
    expect(asked.status).toBe(201);
    const { reviewId } = await asked.json();
    for (const token of ["reviewerone", "reviewertwo"]) expect((await app.request(`${reviewable}/reviews/${reviewId}/decisions`, {
      method: "POST", headers: as(token), body: JSON.stringify({ decision: "approve", reason: "Approved while the data rights held" }) })).status).toBe(200);
    expect((await app.request(`${reviewable}/reviews/${reviewId}/export`, { headers })).status).toBe(200);
    const handlingRows = async () => sql`select * from domain_dataset_artifact_handling order by created_at, id`;
    expect(await handlingRows()).toHaveLength(0);

    // Lapse both: one policy is revoked (quarantine), the other is superseded by an expired version (require_review).
    const revoked = await datasets.policy({ ...terms, id: "lapse-quarantine-policy", datasetId: lapsing.quarantine.dataset, version: 2,
      revoked: true, existingArtifactAction: "quarantine" });
    const expired = await datasets.policy({ ...terms, id: "lapse-review-policy", datasetId: lapsing.review.dataset, version: 2,
      expiresAt: "2001-01-01T00:00:00Z", retentionUntil: "2001-01-01T00:00:00Z", existingArtifactAction: "require_review" });
    const expected = {
      quarantine: { receiptId: runs.quarantine.receipt.id, datasetId: lapsing.quarantine.dataset, snapshotId: lapsing.quarantine.snapshot,
        policyVersion: 2, policyDigest: revoked, existingArtifactAction: "quarantine", reason: "revoked" },
      review: { receiptId: runs.review.receipt.id, datasetId: lapsing.review.dataset, snapshotId: lapsing.review.snapshot,
        policyVersion: 2, policyDigest: expired, existingArtifactAction: "require_review", reason: "expired" },
    };

    // The list skips the refused runs without recording anything; only a read of the run itself records.
    const listed = (await (await app.request(`${base}?projectId=${project}`, { headers })).json()).runs.map((run: { runId: string }) => run.runId);
    expect(listed).not.toContain(runs.quarantine.runId);
    expect(await handlingRows()).toHaveLength(0);

    // Concurrent reads on two instances, then repeated reads of the run, its artifact and a scoped reviewer: one record per run.
    const refusals = await Promise.all([
      app.request(`${base}/${runs.quarantine.runId}`, { headers }), another.request(`${base}/${runs.quarantine.runId}`, { headers }),
      app.request(runs.review.artifact.uri, { headers }), another.request(`${base}/${runs.review.runId}`, { headers: as("readonly") }),
    ]);
    const bodies = await Promise.all(refusals.map(response => response.json()));
    expect(refusals.map(response => response.status)).toEqual([403, 403, 403, 403]);
    for (const [index, name] of [[0, "quarantine"], [1, "quarantine"], [2, "review"], [3, "review"]] as const) {
      expect(bodies[index]).toEqual({ error: "cash_use_not_authorized", artifactHandling: [{ ...expected[name],
        recordId: expect.any(String), runId: runs[name].runId, recordedAt: expect.any(String) }] });
    }
    for (const name of ["quarantine", "review"] as const) {
      for (const path of [`${base}/${runs[name].runId}`, runs[name].artifact.uri, `${base}/${runs[name].runId}/historical`]) {
        const again = await app.request(path, { headers });
        expect(again.status).toBe(403);
        expect((await again.json()).artifactHandling).toEqual(bodies[name === "quarantine" ? 0 : 2].artifactHandling);
      }
    }
    const rows = await handlingRows();
    expect(rows.map(row => [row.cash_run_id, row.existing_artifact_action, row.reason, row.policy_version])).toEqual(expect.arrayContaining([
      [runs.quarantine.runId, "quarantine", "revoked", 2], [runs.review.runId, "require_review", "expired", 2]]));
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.cash_run_id === runs.quarantine.runId)).toMatchObject({ project_id: project,
      receipt_id: `${project}:${runs.quarantine.receipt.id}`, recorded_by: user, policy_digest: revoked });
    // A run whose dataset rights still hold has nothing recorded, even when its cash policy is revoked.
    expect((await sql`select r.id from domain_cash_runs r join domain_dataset_artifact_handling h on h.cash_run_id=r.id
      where r.scenario_id in (${scenario}, ${downside}, ${upside})`)).toHaveLength(0);

    // The database keeps the records append-only, once, and bound to the run's receipt and the policy's own action.
    const [quarantined] = rows.filter(row => row.cash_run_id === runs.quarantine.runId);
    await expect(sql`update domain_dataset_artifact_handling set reason='expired' where id=${quarantined.id}`).rejects.toThrow("append-only");
    await expect(sql`delete from domain_dataset_artifact_handling where id=${quarantined.id}`).rejects.toThrow("append-only");
    const copy = (overrides: Record<string, unknown>) => ({ ...quarantined, id: randomUUID(), ...overrides });
    await expect(sql`insert into domain_dataset_artifact_handling ${sql(copy({}))}`).rejects.toThrow("domain_dataset_artifact_handling_once");
    await expect(sql`insert into domain_dataset_artifact_handling ${sql(copy({ cash_run_id: runs.review.runId }))}`).rejects.toThrow("run or receipt mismatch");
    await expect(sql`insert into domain_dataset_artifact_handling ${sql(copy({ existing_artifact_action: "delete" }))}`).rejects.toThrow("policy mismatch");
  }, 60_000);

  // The two outcomes are the ones on main today: figures are refused, and the run's provenance record stays readable.
  it.runIf(!restored)("SR-09: ending a dataset's rights refuses every read of the figures of a run that used it, and leaks none of them (#1231)", async () => {
    const [stored] = await sql`select r.id, r.attempt_id, r.receipt_id, r.result_id, p.id as replay, w.id as review, a.content from domain_cash_runs r
      join domain_cash_replays p on p.original_run_id=r.id and p.idempotency_key='lapse-replay'
      join domain_cash_reviews w on w.run_id=r.id and w.idempotency_key='lapse-review'
      join domain_run_outputs o on o.id=r.receipt_id and o.organization_id=r.organization_id
      join artifacts a on a.id=(o.receipt->'artifact'->>'id')::uuid where r.idempotency_key=${lapsing.quarantine.key}`;
    await datasetRightsEnded({ app, headers, project, runId: stored!.id, replayId: stored!.replay, reviewId: stored!.review,
      attemptId: stored!.attempt_id, receiptId: stored!.receipt_id, evidenceId: stored!.result_id, artifact: stored!.content });
  }, 30_000);

  it.runIf(restored)("reopens the current runway activation with the same provenance after restore", async () => {
    const [row] = await sql`select id, record_digest from domain_model_activations where idempotency_key='runway-renewed'`;
    const response = await another.request(`/v1/projects/${project}/model-registry/runway-v1?definitionId=model-startup-runway-tracker&capability=deterministic`,
      { headers: as("readonly") });
    expect(await response.json()).toMatchObject({ status: "available", activationId: row.id, record: { modelVersion: { engine: runwayEngine } } });
    const version = await (await app.request(`/v1/projects/${project}/model-registry/runway-v1`, { headers })).json();
    expect(version.activations.map((view: { status: string }) => view.status).sort()).toEqual(["active", "revoked"]);
    expect(version.activations.find((view: { activationId: string }) => view.activationId === row.id).recordDigest).toBe(row.record_digest);
    const rerun = await (await app.request(`/v1/projects/${project}/model-registry/runway-v2`, { headers })).json();
    expect(rerun.activations).toMatchObject([{ status: "revoked" }]);
  });

  it.runIf(restored)("returns the recorded lapsed-rights handling after restore without recording it again (#85)", async () => {
    const before = await sql`select h.*, r.idempotency_key from domain_dataset_artifact_handling h join domain_cash_runs r on r.id=h.cash_run_id
      order by h.id`;
    expect(before.map(row => [row.idempotency_key, row.existing_artifact_action, row.reason]).sort()).toEqual([
      [lapsing.quarantine.key, "quarantine", "revoked"], [lapsing.review.key, "require_review", "expired"]]);
    for (const row of before) {
      for (const target of [app, another, app]) {
        const response = await target.request(`${base}/${row.cash_run_id}`, { headers });
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: "cash_use_not_authorized", artifactHandling: [{
          recordId: row.id, runId: row.cash_run_id, receiptId: row.receipt_id.slice(project.length + 1),
          datasetId: row.dataset_id.slice(project.length + 1), snapshotId: row.snapshot_id.slice(project.length + 1),
          policyVersion: row.policy_version, policyDigest: row.policy_digest, existingArtifactAction: row.existing_artifact_action,
          reason: row.reason, recordedAt: new Date(row.created_at).toISOString() }] });
      }
    }
    const after = await sql`select h.*, r.idempotency_key from domain_dataset_artifact_handling h join domain_cash_runs r on r.id=h.cash_run_id
      order by h.id`;
    expect(after).toEqual(before);
  });

  it.runIf(restored)("reopens an approved review and exports the same bytes after restore", async () => {
    const [review] = await sql`select id, run_id, artifact_sha256 from domain_cash_reviews where idempotency_key='board-pack'`;
    const url = `${base}/${review.run_id}/reviews/${review.id}`;
    const reopened = await another.request(url, { headers: as("reviewertwo") });
    expect(reopened.status).toBe(200);
    expect(await reopened.json()).toMatchObject({ effectiveStatus: "approved", export: { sha256: review.artifact_sha256 } });
    const exported = await app.request(`${url}/export`, { headers });
    expect(exported.status).toBe(200);
    expect(hash(await exported.text())).toBe(review.artifact_sha256);
  });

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
    expect((await sql`select id from domain_cash_replays where original_run_id=${source.id}`).length).toBe(0);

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
    expect((await another.request(`/v1/projects/${project}/receipts/${saved.output.id}/artifact`, { headers: as("readonly") })).status).toBe(403);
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

    let resume!: () => void;
    let started!: () => void;
    const held = new Promise<void>(resolve => { resume = resolve; });
    const dispatched = new Promise<void>(resolve => { started = resolve; });
    const interrupted = open(first, { ...options, producer: { ...producer, async produce(...args) {
      started();
      await held;
      return producer.produce(...args);
    } } });
    const unfinished = rerun("lost-cash", "exact_replay", interrupted);
    const reopened = postgresRepository(process.env.TEST_CASH_DATABASE_URL!);
    try {
      await dispatched;
      const [pending] = await sql`select id, created_at from domain_cash_replays where idempotency_key='lost-cash'`;
      const clock = vi.spyOn(Date, "now").mockReturnValue(new Date(pending.created_at).getTime() + 31_000);
      try {
        const recovery = await open(reopened, options).request(`${url}/${pending.id}`, { headers });
        expect(await recovery.json()).toMatchObject({ replay: { status: "failed", reason: "execution_outcome_unavailable" }, output: null });
      } finally {
        clock.mockRestore();
      }
    } finally {
      resume();
      await reopened.close();
    }
    expect((await unfinished).status).toBe(422);
    expect((await sql`select output_receipt_id from domain_cash_replays where idempotency_key='lost-cash'`)[0].output_receipt_id).toBeNull();

    const [originalPolicy] = await sql`select id from domain_cash_policies where project_id=${project} and
      model_id=${original.input.modelId} and scenario_id=${original.input.scenarioId} and model_version=${original.input.modelVersion}`;
    const revoker = open(first, { ...options, producer: { ...producer, async produce(...args) {
      const actual = await producer.produce(...args);
      await sql`update domain_cash_policies set revoked_at=now() where id=${originalPolicy.id}`;
      return actual;
    } } });
    try {
      expect((await rerun("policy-lost", "exact_replay", revoker)).status).toBe(403);
      expect((await another.request(savedUrl, { headers })).status).toBe(403);
      const [blocked] = await sql`select result,output_receipt_id from domain_cash_replays where idempotency_key='policy-lost'`;
      expect(blocked).toMatchObject({ result: { status: "blocked", reason: "rerun_policy_denied" }, output_receipt_id: null });
      const counts = () => sql`select (select count(*) from domain_cash_replays) as replays,
        (select count(*) from domain_run_attempts) as attempts, (select count(*) from domain_run_outputs) as receipts`;
      const beforeDenial = await counts();
      const produce = vi.fn(producer.produce);
      const guarded = open(first, { ...options, producer: { ...producer, produce } });
      expect((await guarded.request(`${base}/${source.id}/historical`, { headers })).status).toBe(403);
      expect((await rerun("already-revoked", "exact_replay", guarded)).status).toBe(403);
      expect((await rerun("already-revoked-approximate", "approximate_rerun", guarded)).status).toBe(403);
      expect(produce).not.toHaveBeenCalled();
      expect(await counts()).toEqual(beforeDenial);
    } finally {
      await sql`update domain_cash_policies set revoked_at=null where id=${originalPolicy.id}`;
    }
    await expect(sql`update domain_cash_replays set result='{}' where idempotency_key='exact-cash'`).rejects.toMatchObject({ code: "23514" });
  }, 30_000);

  // Each case stands alone and restores what it changes. The ids are stable, so a gate can name them (#1231).
  it.runIf(!restored).each([["SR-05", "membershipRemoved"], ["SR-06", "grantRevoked"], ["SR-07", "tenantSwitched"], ["SR-08", "noMembership"]] as const)(
    "%s: every surface of a stored cash run denies the next read and leaks nothing: %s (#1231)", async (_id, name) => {
      const [stored] = await sql`select r.id, p.id as replay, w.id as review, w.reason from domain_cash_runs r
        join domain_cash_replays p on p.original_run_id=r.id and p.idempotency_key='exact-cash'
        join domain_cash_reviews w on w.run_id=r.id and w.idempotency_key='board-pack' where r.idempotency_key='durable-main'`;
      const cases = await cashRunDenials({ sql, app, foreignApp: createApp(second, foreignOrg, security, undefined, undefined, undefined, undefined, options, bundles),
        foreignOrg, headers, strangerHeaders: as("foreign"), org, user, project, runId: stored!.id, replayId: stored!.replay, reviewId: stored!.review,
        privateValues: [stored!.reason, "9007199254740993"] });
      await cases[name]();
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
  });

  it.runIf(restored)("reopens the exact cash replay and its linked attempt after restore", async () => {
    const [row] = await sql`select id from domain_cash_runs where idempotency_key='durable-main'`;
    const original = await another.request(`${base}/${row.id}`, { headers });
    expect(original.status).toBe(200);
    const run = await original.json();
    const [replay] = await sql`select id from domain_cash_replays where idempotency_key='exact-cash'`;
    expect(replay).toBeDefined();
    const restoredReplay = await another.request(`${base}/${row.id}/replays/${replay.id}`, { headers });
    expect(restoredReplay.status).toBe(200);
    expect(await restoredReplay.json()).toMatchObject({ replay: { status: "passed", outputMatch: true, outputDigest: run.artifact.sha256 },
      attempt: { parentAttemptId: run.attempt.id } });
  });
  /** The grounded first-shortfall explanation of one run, checked only against that run's artifact bytes. */
  // #1266: per-input origin on the cash run path, the shared store step and the unbound-run refusal.
  const unbound = "4c4c4c4c-4c4c-4c4c-8c4c-4c4c4c4c4c4c";
  const runRowCounts = async () => {
    const [row] = await sql`select (select count(*) from domain_run_manifests)::int as manifests,
      (select count(*) from domain_run_attempts)::int as attempts, (select count(*) from domain_cash_runs)::int as runs,
      (select count(*) from domain_run_outputs)::int as receipts, (select count(*) from domain_experiment_results)::int as results,
      (select count(*) from domain_experiment_plans)::int as plans, (select count(*) from artifacts)::int as artifacts,
      (select count(*) from audit_events)::int as audit`;
    return row;
  };

  it.runIf(!restored)("writes manifest v2 with each input's origin and the bound snapshot's as-of (#1266)", async () => {
    const response = await execute("origin-v2");
    expect(response.status).toBe(200);
    const run = await response.json();
    const { body } = run.manifest;
    expect(body.manifestVersion).toBe(MANIFEST_V2);
    expect(body.inputs).toEqual([
      { name: "cash_input", origin: "caller_supplied", sha256: await digest("cash-input-v1", input.input), asOf: null, dataset: null },
      { name: "scenario_assumptions", origin: "caller_supplied", sha256: expect.stringMatching(/^[0-9a-f]{64}$/), asOf: null, dataset: null },
      { name: "dataset-1", origin: "source_snapshot", sha256: body.datasets[0].snapshotDigest, asOf: "2026-01-05T00:00:00Z", dataset: body.datasets[0] },
    ]);
    expect(body.datasets[0].snapshotId).toBe("snapshot-1");
    expect(body).toMatchObject({ protocol: null, cutoff: null, split: null, randomness: { kind: "deterministic" },
      runtimeProfile: producer.runtimeProfile, dependencies: producer.dependencies });
    expect(producer.dependencies.modules.map(module => module.name)).toEqual(["gefi_quant", "gefi_quant.cash", "gefi_quant.cash_artifact", "gefi_quant.debt"]);
    // The stored row is the same digest-verified v2 manifest.
    const [stored] = await sql`select manifest from domain_run_manifests where id=${run.manifest.manifestId}`;
    expect(await verifyManifest(stored.manifest)).toEqual(run.manifest);
  });

  it.runIf(!restored)("refuses a run for a version that needs a snapshot when none is bound, writing no row (#1266)", async () => {
    await sql`insert into scenarios(id,model_id,name) values (${unbound},${model},'Unbound')`;
    await sql`insert into domain_cash_policies(organization_id,project_id,model_id,scenario_id,model_version,currency,minor_digits,snapshot_ids)
      values (${org},${project},${model},${unbound},1,'USD',2,ARRAY[]::text[])`;
    // Test-only record: no catalogue declaration carries `dataRequirement` yet (#1278 lists all 104 as pending).
    const needsData = open(first, { ...options, dataRequirement: version => version.id === `${model}-v1` ? "snapshot" : undefined });
    const before = await runRowCounts();
    const refused = await execute("unbound-needs-data", { ...input, scenarioId: unbound }, needsData);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "dataset_binding_required" });
    expect(await runRowCounts()).toEqual(before);
    // Control: a version declared `none` runs unbound, and records only caller-supplied inputs.
    const declaredNone = open(first, { ...options, dataRequirement: () => "none" });
    const allowed = await execute("unbound-declared-none", { ...input, scenarioId: unbound }, declaredNone);
    expect(allowed.status).toBe(200);
    const run = await allowed.json();
    expect(run.manifest.body.datasets).toEqual([]);
    expect(run.manifest.body.inputs.map((i: { name: string; origin: string }) => [i.name, i.origin]))
      .toEqual([["cash_input", "caller_supplied"], ["scenario_assumptions", "caller_supplied"]]);
    // Leave the scenario listing as the later tests and the restored phase expect it.
    await sql`update domain_cash_policies set revoked_at=now() where project_id=${project} and scenario_id=${unbound}`;
  });

  it.runIf(!restored)("stores no row through the shared store step without a v2 manifest whose inputs declare origin (#1266)", async () => {
    const [stored] = await sql`select manifest from domain_run_manifests m join domain_cash_runs r on r.manifest_id=m.id
      where r.idempotency_key='origin-v2'`;
    const v2 = await verifyManifest(stored.manifest);
    const { manifestVersion: _v, protocol: _p, cutoff: _c, split: _s, randomness: _r, dependencies: _d, runtimeProfile: _rp, inputs: _i,
      ...v1Body } = v2.body as Record<string, unknown>;
    const v1 = await buildManifest({ ...v1Body, parameters: { ...(v1Body.parameters as object), probe: "v1-refused" } });
    const empty = await buildManifestV2({ ...v2.body, inputs: [], datasets: [], parameters: { probe: "no-inputs" } }, { datedInputs: [] });
    for (const manifest of [v1, empty]) {
      const before = await runRowCounts();
      await expect(first.transaction(org, async state => {
        await admitNewRunManifest(state, manifest, { organizationId: org, projectId: project, createdAt: new Date() });
        appendAuditEvent(state, { organizationId: org, actorId: user, kind: "financial.cash.passed",
          subjectType: "cash_run", subjectId: "never-written", payload: {}, createdAt: new Date() });
      })).rejects.toThrow("run_manifest_v2_required");
      expect(await runRowCounts()).toEqual(before);
      expect(await sql`select id from domain_run_manifests where id=${manifest.manifestId}`).toHaveLength(0);
    }
  });

  it.runIf(!restored)("reads a pre-change v1 cash run as v1 and replays it exactly (#1266)", async () => {
    // Written exactly as the run path stored it before v2: the same v1 body and bindings, its own run and attempt.
    const [source] = await sql`select * from domain_cash_runs where idempotency_key='origin-v2'`;
    const scope = { tenantId: org, projectId: project };
    const runId = randomUUID();
    const attemptId = randomUUID();
    const legacy = await first.transaction(org, async state => {
      const v2 = await verifyManifest(state.runManifests.find(row => row.id === source.manifest_id)!.manifest);
      const { manifestVersion: _v, protocol: _p, cutoff: _c, split: _s, randomness: _r, dependencies: _d, runtimeProfile: _rp, inputs: _i,
        ...v1Body } = v2.body as Record<string, unknown>;
      const manifest = await buildManifest(v1Body);
      const createdAt = new Date();
      const attempt = { id: attemptId, runId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: createdAt.toISOString() };
      const produced = await producer.produce(input.input, { scope, runId, attemptId, manifestId: manifest.manifestId,
        sourceRevision: producer.sourceRevision, engineDigest: producer.engineDigest, environmentDigest: producer.environmentDigest });
      if (!("artifact" in produced)) throw new Error("legacy_fixture_producer_failed");
      const content = canonical(CashFlowArtifactV1.parse(produced.artifact));
      const receipt = { id: randomUUID(), scope, runId, attemptId, manifestId: manifest.manifestId, modelVersionId: `${model}-v1`,
        artifact: { id: randomUUID(), sha256: hash(content), bytes: Buffer.byteLength(content), mediaType: "application/json" },
        createdAt: createdAt.toISOString() };
      const planRow = state.experimentPlans.find(row => row.id === scopedDomainId(project, `${source.id}:cashflow-v1`))!;
      const resultRow = state.experimentResults.find(row => row.id === source.result_id)!;
      const plan = { ...(planRow.plan as object), id: runId, manifestId: manifest.manifestId };
      const original = resultRow.result as Record<string, unknown>;
      const result = { ...original, id: randomUUID(), experimentId: runId, attemptId, manifestId: manifest.manifestId,
        wire: { ...(original.wire as object), runId }, artifacts: [{ role: "cash_result", receiptId: receipt.id }],
        startedAt: attempt.createdAt, completedAt: attempt.createdAt };
      const common = { organizationId: org, projectId: project, manifestId: manifest.manifestId };
      const ids = { attempt: scopedDomainId(project, attemptId), plan: scopedDomainId(project, `${runId}:cashflow-v1`),
        result: scopedDomainId(project, result.id), receipt: scopedDomainId(project, receipt.id) };
      state.runManifests.push({ id: manifest.manifestId, organizationId: org, projectId: project, manifest, createdAt });
      state.runAttempts.push({ ...common, id: ids.attempt, runId, parentAttemptId: null, attempt, createdAt });
      state.experimentPlans.push({ ...common, id: ids.plan, plan, createdAt });
      state.experimentResults.push({ ...common, id: ids.result, planId: ids.plan, attemptId: ids.attempt, runId, result, createdAt });
      state.artifacts.push({ id: receipt.artifact.id, organizationId: org, modelId: model, modelVersion: 1, kind: "cash_flow_v1", content,
        sha256: receipt.artifact.sha256, mediaType: "application/json", createdBy: user, createdAt });
      state.runOutputs.push({ ...common, id: ids.receipt, attemptId: ids.attempt, runId, receipt, createdAt });
      state.cashRuns.push({ ...common, id: runId, modelId: model, scenarioId: scenario, registryVersionId: source.registry_version_id,
        receiptId: ids.receipt, resultId: ids.result, attemptId: ids.attempt, idempotencyKey: "pre-change-v1",
        inputHash: await digest("cash-run-request-v1", { ...input, probe: "pre-change" }), createdBy: user, createdAt });
      return { manifest, sha256: receipt.artifact.sha256 };
    });
    const read = await (await app.request(`${base}/${runId}`, { headers })).json();
    expect(read.manifest).toEqual(legacy.manifest);
    expect(read.manifest.body).not.toHaveProperty("manifestVersion");
    expect(read.manifest.body).not.toHaveProperty("inputs");
    const replay = await app.request(`${base}/${runId}/replays`, { method: "POST",
      headers: { ...headers, "Idempotency-Key": "pre-change-v1-replay" }, body: JSON.stringify({ mode: "exact_replay" }) });
    expect([200, 202]).toContain(replay.status);
    const started = await replay.json();
    const saved = await (await app.request(`${base}/${runId}/replays/${started.replay.requestAttemptId}`, { headers })).json();
    expect(saved).toMatchObject({ replay: { mode: "exact_replay", status: "passed", inputMatch: true, outputMatch: true, outputDigest: legacy.sha256 },
      attempt: { manifestId: legacy.manifest.manifestId } });
    // The stored v1 manifest is unchanged and no v2 manifest was written for the replay.
    const [after] = await sql`select manifest from domain_run_manifests where id=${legacy.manifest.manifestId}`;
    expect(after.manifest).toEqual(legacy.manifest);
  });

  it.runIf(restored)("reads the v2 run and the pre-change v1 run with their manifests unchanged after restore (#1266)", async () => {
    for (const [key, version] of [["origin-v2", "v2"], ["pre-change-v1", "v1"]] as const) {
      const [row] = await sql`select r.id, m.manifest from domain_cash_runs r join domain_run_manifests m on m.id=r.manifest_id
        where r.idempotency_key=${key}`;
      const read = await (await app.request(`${base}/${row.id}`, { headers })).json();
      expect(read.manifest).toEqual(await verifyManifest(row.manifest));
      expect("manifestVersion" in read.manifest.body ? "v2" : "v1").toBe(version);
    }
    const [v2] = await sql`select m.manifest from domain_cash_runs r join domain_run_manifests m on m.id=r.manifest_id
      where r.idempotency_key='origin-v2'`;
    expect(v2.manifest.body.inputs.find((i: { name: string }) => i.name === "dataset-1"))
      .toMatchObject({ origin: "source_snapshot", asOf: "2026-01-05T00:00:00Z" });
  });

  async function checkExplanation(runId: string, target = app) {
    const response = await target.request(`${base}/${runId}/explanations/first-shortfall`, { headers });
    expect(response.status).toBe(200);
    const explained = await response.json();
    const artifactResponse = await target.request(explained.source.artifact.uri, { headers });
    const bytes = await artifactResponse.text();
    expect(artifactResponse.headers.get("x-content-sha256")).toBe(explained.source.artifact.sha256);
    expect(hash(bytes)).toBe(explained.source.artifact.sha256);
    const artifact = JSON.parse(bytes);
    expect(artifact).toMatchObject({ runId, manifestId: explained.manifestId });
    // Every cited value is exactly what the bytes hold at its pointer.
    for (const citation of explained.explanation.citations) {
      const found = resolvePointer(artifact, citation.pointer) as Record<string, unknown> | string;
      const expected = typeof citation.value === "object" && citation.value !== null
        ? Object.fromEntries(Object.keys(citation.value).map(key => [key, (found as Record<string, unknown>)[key]])) : found;
      expect(citation.value).toEqual(expected);
    }
    return { explained, artifact };
  }

  it.runIf(!restored)("keeps an approved run and its export through an assumption edit, then traces the new scenario's first shortfall", async () => {
    // The journey model: Base, Downside and Upside of "Burn plan" v1 (#423 inputs), each with an approved cash policy.
    await sql`insert into users(id,email,display_name,identity_subject) values (${adminUser},'model-admin@example.test','Model admin','github|2005'),
      (${boardViewer},'board@example.test','Board viewer','github|2006')`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${adminUser},'admin'), (${org},${boardViewer},'viewer')`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${boardViewer},ARRAY['runs:read','evidence:read','models:read'])`;
    const principal = { organizationId: org, subject };
    const target = { ...principal, projectId: project, createdBy: user };
    const snapshotV1 = await seedJourneyModel(first, sql, producer, target);
    const downside = journey.scenarios.downside.id;
    const request = (name: keyof typeof journey.scenarios, modelVersion: number, cash = scenarioInputs[name]) =>
      ({ modelId: journey.model, modelVersion, scenarioId: journey.scenarios[name].id, projectId: project, proofRequired: false, input: cash });

    // 1. An approved Downside run at revision 1, and a Base run at the same revision.
    const original = await (await execute("journey-downside-v1", request("downside", 1))).json();
    expect(original).toMatchObject({ wire: { status: "passed" }, revision: { status: "current", used: { modelVersion: 1, snapshotDigest: snapshotV1,
      snapshotArtifactId: journey.snapshot }, changedAssumptions: [], recalculation: null } });
    const baseRun = await (await execute("journey-base-v1", request("base", 1))).json();
    const originalBytes = await (await app.request(original.artifact.uri, { headers })).text();
    const reviewUrl = `${base}/${original.runId}/reviews`;
    const review = await (await app.request(reviewUrl, { method: "POST", headers: { ...headers, "Idempotency-Key": "journey-review" },
      body: JSON.stringify({ reviewerIds: [reviewerOne, reviewerTwo], reason: "Downside burn plan for the board" }) })).json();
    for (const token of ["reviewerone", "reviewertwo"]) {
      expect((await app.request(`${reviewUrl}/${review.reviewId}/decisions`, { method: "POST", headers: as(token),
        body: JSON.stringify({ decision: "approve", reason: "Matches the plan" }) })).status).toBe(200);
    }
    const exportUrl = `${reviewUrl}/${review.reviewId}/export`;
    const approvedExport = await app.request(exportUrl, { headers: as("boardviewer") });
    expect(approvedExport.status).toBe(200);
    expect(approvedExport.headers.get("x-content-sha256")).toBe(original.receipt.artifact.sha256);
    expect(await approvedExport.text()).toBe(originalBytes);
    // Over six months the approved Downside stays above the threshold; the explanation cites its lowest point.
    const before = (await checkExplanation(original.runId)).explained;
    expect(before).toMatchObject({ runId: original.runId, scenarioId: downside, modelVersion: 1,
      source: { receiptId: original.receipt.id, artifact: { sha256: original.receipt.artifact.sha256 } },
      explanation: { kind: "first_threshold_shortfall", status: "not_reached", period: null }, revision: { status: "current" } });
    expect(before.explanation.statement).toContain("stays at or above the 2500.00 USD threshold");

    // 2. An applied assumption edit on Downside, through the ordinary propose, independent review and apply routes.
    const proposed = await app.request("/v1/ai/tools/add_assumption", { method: "POST",
      headers: { ...headers, "Idempotency-Key": "journey-edit", "X-GeFi-Tool-Source": journey.edit.source },
      body: JSON.stringify({ modelId: journey.model, scenarioId: downside, key: journey.edit.key, value: journey.edit.after, unit: "currency" }) });
    expect(proposed.status).toBe(201);
    const change = await proposed.json();
    expect((await app.request(`/v1/ai/changes/${change.id}/review`, { method: "POST", headers: as("modeladmin"),
      body: JSON.stringify({ decision: "approve", reason: "Board approved higher payroll" }) })).status).toBe(200);
    const applied = await app.request(`/v1/ai/changes/${change.id}/apply`, { method: "POST", headers, body: "{}" });
    expect(applied.status).toBe(200);
    expect(await applied.json()).toMatchObject({ modelId: journey.model, version: 2, applied: true });

    // 3. Reopen the old result: its bytes, receipt and approved export are unchanged, and it names the revision and value it used.
    const stale = await (await app.request(`${base}/${original.runId}`, { headers })).json();
    expect(stale.manifest).toEqual(original.manifest);
    expect(stale.receipt).toEqual(original.receipt);
    const [current] = await sql`select content_hash from models where id=${journey.model}`;
    expect(stale.revision).toEqual({ status: "stale",
      used: { modelVersion: 1, snapshotDigest: snapshotV1, snapshotArtifactId: journey.snapshot, inputDigest: original.manifest.body.parameters.inputDigest },
      current: { modelVersion: 2, snapshotDigest: current.content_hash, snapshotArtifactId: expect.any(String) },
      changedAssumptions: [{ key: journey.edit.key, before: { value: journey.edit.before, unit: "currency", source: "Board plan v1" },
        after: { value: journey.edit.after, unit: "currency", source: journey.edit.source } }],
      recalculation: { required: true, modelVersion: 2, snapshotDigest: current.content_hash, runId: null } });
    // The value used is the one the approved bytes were computed from.
    expect(JSON.parse(originalBytes).input.monthlyPaymentsMinor).toBe(String(stale.revision.changedAssumptions[0].before.value));
    // Base used the same revision; none of its assumptions changed.
    expect((await (await app.request(`${base}/${baseRun.runId}`, { headers })).json()).revision)
      .toMatchObject({ status: "stale", used: { modelVersion: 1 }, changedAssumptions: [], recalculation: { required: true } });
    expect(await (await app.request(original.artifact.uri, { headers })).text()).toBe(originalBytes);
    const afterEdit = await app.request(exportUrl, { headers: as("boardviewer") });
    expect(afterEdit.headers.get("x-content-sha256")).toBe(original.receipt.artifact.sha256);
    expect(hash(await afterEdit.text())).toBe(original.receipt.artifact.sha256);
    expect(await (await app.request(`${reviewUrl}/${review.reviewId}`, { headers })).json()).toMatchObject({ effectiveStatus: "approved" });
    const staleExplanation = (await checkExplanation(original.runId)).explained;
    expect(staleExplanation.explanation).toEqual(before.explanation);
    expect(staleExplanation.revision).toEqual(stale.revision);
    expect(staleExplanation.limitations).toContain("The model's assumptions changed after this run; see revision.");
    // The superseded revision cannot be calculated again, and the current one needs its own approved policy and version.
    expect((await execute("journey-v1-again", request("downside", 1, { ...scenarioInputs.downside, thresholdMinor: "1" }))).status).toBe(409);
    expect((await execute("journey-v2-unapproved", request("downside", 2))).status).toBe(403);

    // 4. Calculate the new scenario at revision 2 and trace its first shortfall.
    await admitJourneyVersion(first, sql, producer, target, 2, ["downside"]);
    const edited = { ...scenarioInputs.downside, monthlyPaymentsMinor: String(journey.edit.after) };
    // A caller cannot name revision 2 while supplying the superseded payment value (or any other value for a field an
    // assumption sets): the request is refused before any run, manifest or result is recorded.
    const conflicting = await execute("journey-downside-v2-conflict", request("downside", 2));
    expect(conflicting.status).toBe(409);
    const conflict = await conflicting.json();
    expect(conflict).toEqual({ error: "cash_input_assumption_conflict", conflicts: [{ key: journey.edit.key, field: "monthlyPaymentsMinor",
      assumption: String(journey.edit.after), input: String(journey.edit.before) }] });
    const unrelated = await execute("journey-downside-v2-receipts", request("downside", 2, { ...edited, monthlyReceiptsMinor: "1" }));
    expect(await unrelated.json()).toMatchObject({ error: "cash_input_assumption_conflict",
      conflicts: [{ key: "monthly_receipts", field: "monthlyReceiptsMinor", assumption: scenarioInputs.downside.monthlyReceiptsMinor, input: "1" }] });
    expect(await sql`select id from domain_cash_runs where idempotency_key like 'journey-downside-v2-%'`).toEqual([]);
    expect((await (await app.request(`${base}/${original.runId}`, { headers })).json()).revision.recalculation)
      .toEqual({ required: true, modelVersion: 2, snapshotDigest: current.content_hash, runId: null });
    const recalculated = await (await execute("journey-downside-v2", request("downside", 2, edited))).json();
    expect(recalculated).toMatchObject({ wire: { status: "passed" }, revision: { status: "current", used: { modelVersion: 2,
      snapshotDigest: current.content_hash } } });
    // The persisted manifest records which assumption fixed each bound input field, at which value and from which source.
    const boundPayment = (record: { manifest: { body: { parameters: { assumptionInputs: { status: string; bound: { key: string; value: string }[] } } } } }) =>
      record.manifest.body.parameters.assumptionInputs.bound.find(row => row.key === journey.edit.key);
    expect(recalculated.manifest.body.parameters.assumptionInputs.status).toBe("bound");
    expect(boundPayment(recalculated)).toEqual({ key: journey.edit.key, field: "monthlyPaymentsMinor", value: String(journey.edit.after),
      unit: "currency", source: journey.edit.source });
    expect(boundPayment(original)).toEqual({ key: journey.edit.key, field: "monthlyPaymentsMinor", value: String(journey.edit.before),
      unit: "currency", source: "Board plan v1" });
    expect((await (await app.request(`${base}/${original.runId}`, { headers })).json()).revision)
      .toMatchObject({ status: "stale", used: { modelVersion: 1 }, recalculation: { required: false, modelVersion: 2, runId: recalculated.runId } });
    const { explained, artifact } = await checkExplanation(recalculated.runId);
    expect(explained).toMatchObject({ runId: recalculated.runId, scenarioId: downside, modelVersion: 2,
      source: { receiptId: recalculated.receipt.id, artifact: { sha256: recalculated.receipt.artifact.sha256 } },
      explanation: { kind: "first_threshold_shortfall", status: "observed" }, revision: { status: "current" } });
    // The cited point is the first closing balance below the cited threshold, inside the cited period, from the cited inputs.
    const cited = (claim: string) => explained.explanation.citations.find((c: { claim: string }) => c.claim === claim);
    const at = cited("first_shortfall_point");
    const index = Number(at.pointer.split("/").at(-1));
    const series = artifact.result.points as { date: string; closingMinor: string }[];
    expect(BigInt(series[index].closingMinor)).toBeLessThan(250000n);
    expect(series.slice(0, index).every(point => BigInt(point.closingMinor) >= 250000n)).toBe(true);
    expect(artifact.result.thresholdCrossing).toEqual({ status: "observed", date: series[index].date, pointIndex: index });
    expect(artifact.input).toEqual(edited);
    const period = artifact.result.periods[explained.explanation.period.index];
    expect(period.startDate <= series[index].date && series[index].date < period.endExclusive).toBe(true);
    expect(explained.explanation.statement).toContain(`below the 2500.00 USD threshold on ${series[index].date}`);
    expect(explained.explanation.statement).toContain(`period ${explained.explanation.period.number} (${period.startDate} to ${period.endExclusive}`);

    // The edited payment reaches the reviewed export: approve the recalculated run and read the exported bytes.
    const recalcReviewUrl = `${base}/${recalculated.runId}/reviews`;
    const recalcReview = await (await app.request(recalcReviewUrl, { method: "POST",
      headers: { ...headers, "Idempotency-Key": "journey-review-v2" },
      body: JSON.stringify({ reviewerIds: [reviewerOne, reviewerTwo], reason: "Downside at Board plan v2" }) })).json();
    for (const token of ["reviewerone", "reviewertwo"]) {
      expect((await app.request(`${recalcReviewUrl}/${recalcReview.reviewId}/decisions`, { method: "POST", headers: as(token),
        body: JSON.stringify({ decision: "approve", reason: "Payroll matches v2" }) })).status).toBe(200);
    }
    const recalcExport = await app.request(`${recalcReviewUrl}/${recalcReview.reviewId}/export`, { headers: as("boardviewer") });
    expect(recalcExport.status).toBe(200);
    const recalcBytes = await recalcExport.text();
    expect(hash(recalcBytes)).toBe(recalculated.receipt.artifact.sha256);
    expect(JSON.parse(recalcBytes).input.monthlyPaymentsMinor).toBe(boundPayment(recalculated)!.value);
    // The earlier approved result is still readable under its original identity, with the value it was computed from.
    const reopened = await (await app.request(`${base}/${original.runId}`, { headers })).json();
    expect(reopened.manifest).toEqual(original.manifest);
    expect(reopened.receipt).toEqual(original.receipt);
    const originalExport = await app.request(exportUrl, { headers: as("boardviewer") });
    expect(originalExport.headers.get("x-content-sha256")).toBe(original.receipt.artifact.sha256);
    expect(JSON.parse(await originalExport.text()).input.monthlyPaymentsMinor).toBe(String(journey.edit.before));

    // 5. Revoked access: once the board viewer's project grant is removed, neither the approved export nor the run is retrievable.
    await sql`delete from domain_project_grants where project_id=${project} and user_id=${boardViewer}`;
    for (const path of [exportUrl, original.artifact.uri, `${base}/${original.runId}`, `${base}/${original.runId}/explanations/first-shortfall`]) {
      const denied = await app.request(path, { headers: as("boardviewer") });
      expect(denied.status).toBe(403);
      expect(await denied.text()).not.toContain(original.receipt.artifact.sha256);
    }
    expect((await app.request(`${base}/${original.runId}/explanations/first-shortfall`, { headers: as("foreign") })).status).toBe(403);

    const examples = process.env.TEST_CASH_EXAMPLES_DIR;
    if (examples) {
      mkdirSync(examples, { recursive: true });
      const write = (name: string, value: unknown) => writeFileSync(join(examples, name), JSON.stringify(value, null, 2) + "\n");
      write("cash-journey-approved-run.json", original);
      write("cash-journey-review-approved.json", await (await app.request(`${reviewUrl}/${review.reviewId}`, { headers })).json());
      write("cash-journey-explanation-before-edit.json", before);
      write("cash-journey-stale-run.json", await (await app.request(`${base}/${original.runId}`, { headers })).json());
      write("cash-journey-recalculated-run.json", recalculated);
      write("cash-journey-recalculation-conflict.json", { status: 409, body: conflict });
      write("cash-journey-explanation-after-edit.json", explained);
      write("cash-journey-export-revoked.json", { status: 403, body: await (await app.request(exportUrl, { headers: as("boardviewer") })).json() });
    }
  }, 60_000);

  it.runIf(restored)("reopens the stale approved run, its unchanged export and the traced shortfall after restore", async () => {
    const [original] = await sql`select id from domain_cash_runs where idempotency_key='journey-downside-v1'`;
    const [recalculated] = await sql`select id from domain_cash_runs where idempotency_key='journey-downside-v2'`;
    const stale = await (await another.request(`${base}/${original.id}`, { headers })).json();
    expect(stale.revision).toMatchObject({ status: "stale", used: { modelVersion: 1 }, current: { modelVersion: 2 },
      changedAssumptions: [{ key: journey.edit.key, before: { value: journey.edit.before }, after: { value: journey.edit.after } }],
      recalculation: { required: false, modelVersion: 2, runId: recalculated.id } });
    expect((await checkExplanation(original.id, another)).explained.explanation).toMatchObject({ status: "not_reached" });
    const reread = await (await another.request(`${base}/${recalculated.id}`, { headers })).json();
    expect(reread.manifest.body.parameters.assumptionInputs.bound).toContainEqual({ key: journey.edit.key, field: "monthlyPaymentsMinor",
      value: String(journey.edit.after), unit: "currency", source: journey.edit.source });
    expect(await sql`select id from domain_cash_runs where idempotency_key like 'journey-downside-v2-%'`).toHaveLength(0);
    expect((await checkExplanation(recalculated.id, another)).explained).toMatchObject({ revision: { status: "current" },
      explanation: { status: "observed" } });
    const [review] = await sql`select id, artifact_sha256 from domain_cash_reviews where idempotency_key='journey-review'`;
    expect(review.artifact_sha256).toBe(stale.receipt.artifact.sha256);
    const exportUrl = `${base}/${original.id}/reviews/${review.id}/export`;
    const exported = await another.request(exportUrl, { headers });
    expect(exported.status).toBe(200);
    expect(exported.headers.get("x-content-sha256")).toBe(review.artifact_sha256);
    expect(hash(await exported.text())).toBe(review.artifact_sha256);
    // The revoked grant stays revoked.
    expect((await another.request(exportUrl, { headers: as("boardviewer") })).status).toBe(403);
  });

  it.runIf(!restored)("adopts the financial tier's hosted GF-M38 bundle through the API and activates runway-1.0.0 in one authorized project", async () => {
    const { bytes, origin } = gfm38Bundle();
    const bundle = JSON.parse(bytes.toString("utf8"));
    const bundleSha256 = createHash("sha256").update(bytes).digest("hex");
    expect(bundle).toMatchObject({ view: "gfm-admission-bundle-v1", experimentId: "GF-M38", status: "passed",
      producer: { modelVersionId: gfm38Version, version: "runway-1.0.0", path: "services/quant-engine/gefi_quant/runway.py" } });

    const full = ["runs:read", "runs:write", "evidence:read", "evidence:write", "models:read", "models:write", "models:activate"];
    const withoutActivate = full.filter(permission => permission !== "models:activate");
    await sql`insert into domain_projects(organization_id,id) values (${org},${gfm38.authorized}), (${org},${gfm38.ungranted}),
      (${org},${gfm38.superseded}), (${org},${gfm38.mapping}), (${org},${gfm38.revoked}), (${org},${gfm38.legacy})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${gfm38.authorized},${user},${full}), (${org},${gfm38.ungranted},${user},${withoutActivate}),
      (${org},${gfm38.superseded},${user},${full}), (${org},${gfm38.mapping},${user},${withoutActivate}),
      (${org},${gfm38.revoked},${user},${full}), (${org},${gfm38.legacy},${user},${full}),
      (${org},${gfm38.authorized},${readOnly},ARRAY['models:read']),
      (${org},${gfm38.authorized},${reviewerOne},ARRAY['runs:read','runs:write','evidence:read','evidence:write'])`;
    const principal = { organizationId: org, subject };
    const definitions = validateRegistry(catalogue);
    const registry = createRegistryModelVersions(first, principal, { resolveGrants: resolveProjectGrants,
      resolveDefinition: id => definitions.find(item => item.id === id), approveImplementation: () => false });
    const adopt = (projectId: string, body: Buffer | string = bytes, extra: Record<string, string> = { "X-Content-SHA256": bundleSha256 }, token = "cashfixture") =>
      app.request(gfm38Adoption(projectId), { method: "POST", headers: { ...as(token), ...extra }, body: typeof body === "string" ? body : new Uint8Array(body) });
    const versionBody = (adopted: { version: { id: string; tag: string; engine: unknown; environmentDigest: string }; resultId: string },
      id = adopted.version.id, tag = adopted.version.tag) => ({
      schemaVersion: "gefi.domain.v1", id, definitionId: "model-startup-runway-tracker", version: tag, capabilities: ["deterministic"],
      engine: adopted.version.engine,
      configuration: { id: "GF-M38-v1-protocol", sha256: bundle.manifest.body.parameters.protocolSha256, bytes: 0, mediaType: "application/json" },
      environment: { id: "financial-tier-environment", sha256: adopted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [adopted.resultId] });
    const register = async (projectId: string) => {
      const response = await adopt(projectId);
      expect(response.status).toBe(201);
      const adopted = await response.json();
      await registry.append({ tenantId: org, projectId }, versionBody(adopted));
      return adopted;
    };
    const activate = (projectId: string, key: string, body: Record<string, unknown>, token = "cashfixture") =>
      app.request(`${gfm38Url(projectId)}/activations`, { method: "POST", headers: { ...as(token), "Idempotency-Key": key }, body: JSON.stringify(body) });

    // Adoption checks identity before any write: the retrieved digest, the tier's verifier, the recorded runtime,
    // this checkout's producer module and the caller's role.
    const refused = async (response: Response, status: number, reason?: string) => {
      expect(response.status).toBe(status);
      if (reason) expect(await response.json()).toEqual({ error: "admission_bundle_rejected", reason });
    };
    await refused(await adopt(gfm38.mapping, bytes, { "X-Content-SHA256": "0".repeat(64) }), 422, "bundle_sha256_mismatch");
    await refused(await adopt(gfm38.mapping, JSON.stringify({ ...bundle, report: { ...bundle.report, content: bundle.report.content + " " } }), {}),
      422, "report_digest");
    await refused(await adopt(gfm38.mapping, JSON.stringify({ ...bundle, result: { ...bundle.result,
      metrics: bundle.result.metrics.map((metric: { id: string }) => metric.id === "reference-check-agreement" ? { ...metric, value: 23 } : metric) } }), {}),
      422, "outcome");
    await refused(await adopt(gfm38.mapping, JSON.stringify({ ...bundle, environment: { ...bundle.environment,
      runtime: { ...bundle.environment.runtime, python: "Python 3.99.0" } } }), {}), 422, "environment_digest");
    const services = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: platformRoot });
    const otherProducer = { ...services!, readProducer: async () => new TextEncoder().encode("def plan_runway():\n    return None\n") };
    await expect(adoptAdmissionBundle(first, principal, otherProducer, { tenantId: org, projectId: gfm38.mapping }, bytes))
      .rejects.toMatchObject({ reason: "producer_digest" });
    await refused(await adopt(gfm38.authorized, bytes, {}, "reviewerone"), 403);
    await refused(await adopt("gfm38-unknown"), 404);
    expect((await sql`select id from domain_run_manifests where project_id in (${gfm38.mapping}, ${gfm38.authorized})`).length).toBe(0);

    // ID mapping: the evidence names producer version runway-1.0.0, so only id runway-1_0_0 with tag runway-1.0.0 accepts it.
    const mappedResponse = await adopt(gfm38.mapping);
    expect(mappedResponse.status).toBe(201);
    const mapped = await mappedResponse.json();
    const scope = { tenantId: org, projectId: gfm38.mapping };
    await expect(registry.append(scope, versionBody(mapped, "runway-local"))).rejects.toThrow("model_version_evidence_unavailable");
    await expect(registry.append(scope, versionBody(mapped, gfm38Version, "runway-1.0.0-local"))).rejects.toThrow("model_version_evidence_unavailable");
    expect((await sql`select id from domain_model_versions where project_id=${gfm38.mapping}`).length).toBe(0);

    // The authorized project: adopt through the API, register runway-1_0_0 and activate through the API.
    const adoptedResponse = await adopt(gfm38.authorized);
    expect(adoptedResponse.status).toBe(201);
    const adopted = await adoptedResponse.json();
    expect(adopted).toEqual({ status: "adopted", meaning: "experiment_result_in_project_not_activation",
      bundle: { view: "gfm-admission-bundle-v1", sha256: bundleSha256, bytes: bytes.length, tierManifestId: bundle.manifest.manifestId },
      experiment: { id: "GF-M38", version: "v1", status: "passed", criteriaDigest: bundle.criteriaDigest },
      producer: { modelDefinitionId: "model-startup-runway-tracker", path: bundle.producer.path, engine: bundle.producer.engine },
      source: bundle.source, environment: bundle.environment, scope: { tenantId: org, projectId: gfm38.authorized },
      manifestId: expect.stringMatching(/^[a-f0-9]{64}$/), attemptId: bundle.attempt.id,
      receipt: { id: bundle.receipt.id, artifact: bundle.receipt.artifact }, resultId: bundle.result.id,
      version: { id: gfm38Version, tag: "runway-1.0.0", engine: bundle.producer.engine, environmentDigest: bundle.environment.digest } });
    expect(adopted.manifestId).not.toBe(bundle.manifest.manifestId);
    expect(adopted.producer.engine.sha256).toBe(createHash("sha256").update(readFileSync(join(platformRoot, bundle.producer.path))).digest("hex"));
    // Adopting the same bytes again is a no-op that names the same records.
    const again = await adopt(gfm38.authorized);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ...adopted, status: "already_adopted" });
    const download = `/v1/projects/${gfm38.authorized}/receipts/${bundle.receipt.id}/artifact`;
    const reader = createApp(second, org, security);
    const reportResponse = await reader.request(download, { headers });
    expect(reportResponse.status).toBe(200);
    expect(reportResponse.headers.get("x-content-sha256")).toBe(bundle.report.sha256);
    expect(Buffer.from(await reportResponse.arrayBuffer())).toEqual(Buffer.from(bundle.report.content, "utf8"));
    expect((await reader.request(download, { headers: as("readonly") })).status).toBe(404);
    const [stored] = await sql`select id, content from domain_run_output_artifacts where project_id=${gfm38.authorized}`;
    expect(stored).toEqual({ id: `${gfm38.authorized}:${bundle.receipt.id}`, content: bundle.report.content });
    await expect(sql`update domain_run_output_artifacts set content='substituted' where id=${stored.id}`)
      .rejects.toMatchObject({ code: "23514" });
    await expect(sql`insert into domain_run_output_artifacts (id, organization_id, project_id, artifact_id, content, created_at)
      values (${stored.id}, ${org}, ${gfm38.authorized}, ${bundle.receipt.artifact.id}, 'forged bytes', now())`)
      .rejects.toMatchObject({ code: "23514" });
    await registry.append({ tenantId: org, projectId: gfm38.authorized }, versionBody(adopted));
    // An adopted result authorizes nothing: the capability stays blocked until an owner or admin activates it.
    const unconfiguredExecution = { status: "blocked", reason: "valuation_runtime_unavailable" };
    const inactive = { status: "blocked", reason: "model_not_implemented", catalogueAvailability: "planned",
      execution: unconfiguredExecution };
    expect(await (await app.request(gfm38Capability(gfm38.authorized), { headers })).json())
      .toEqual(inactive);
    const created = await activate(gfm38.authorized, "gfm38-activation", { ...gfm38Ask, experimentResultId: adopted.resultId });
    expect(created.status).toBe(201);
    const activation = await created.json();
    expect((await activate(gfm38.authorized, "gfm38-second", { ...gfm38Ask, experimentResultId: adopted.resultId })).status).toBe(409);

    const authorized = await (await another.request(gfm38Capability(gfm38.authorized), { headers })).json();
    expect(authorized).toMatchObject({ status: "available", versionId: gfm38Version, activationId: activation.activationId,
      catalogueAvailability: "planned", execution: unconfiguredExecution, record: {
        definitionId: "model-startup-runway-tracker", experimentId: "GF-M38", experimentVersion: "v1", capability: "deterministic",
        modelVersion: { id: gfm38Version, version: "runway-1.0.0", engine: bundle.producer.engine, environment: { sha256: bundle.environment.digest } },
        source: { sourceRevision: bundle.source.revision, sourceDigest: bundle.source.digest, environmentDigest: bundle.environment.digest },
        manifestId: adopted.manifestId, attemptId: bundle.attempt.id, resultId: bundle.result.id,
        inputDigest: bundle.result.configurationDigest, criteriaDigest: bundle.criteriaDigest,
        outputs: [{ role: "gfm-experiment-report", receiptId: bundle.receipt.id, sha256: bundle.report.sha256, bytes: bundle.report.bytes }],
        outcome: { status: "passed", computation: "passed", evaluated: "passed" },
        permittedUse: gfm38Ask.permittedUse, proof: { capability: "unsupported", status: "not_run" } } });
    expect(authorized.record.outcome.metrics).toEqual(bundle.result.metrics);
    expect(authorized.record.limitations).toEqual(expect.arrayContaining([...bundle.result.limitations, ...gfm38Ask.limitations]));
    expect(await (await app.request(`/v1/projects/${gfm38.authorized}/evidence/${adopted.resultId}`, { headers })).json())
      .toMatchObject({ id: bundle.result.id, manifestId: adopted.manifestId, metrics: bundle.result.metrics,
        configurationDigest: bundle.result.configurationDigest, environmentDigest: bundle.environment.digest });
    expect(await (await app.request(`/v1/projects/${gfm38.authorized}/receipts/${bundle.receipt.id}`, { headers })).json())
      .toEqual({ ...bundle.receipt, scope: { tenantId: org, projectId: gfm38.authorized }, manifestId: adopted.manifestId });
    const redacted = await (await app.request(gfm38Capability(gfm38.authorized), { headers: as("readonly") })).json();
    expect(redacted).toMatchObject({ status: "available", activationId: activation.activationId });
    expect(redacted).not.toHaveProperty("record");

    // A second project holds the same adopted evidence and version, but its member lacks models:activate.
    const ungranted = await register(gfm38.ungranted);
    const denied = await activate(gfm38.ungranted, "gfm38-ungranted", { ...gfm38Ask, experimentResultId: ungranted.resultId });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "model_activation_permission_required" });
    expect(await (await app.request(gfm38Capability(gfm38.ungranted), { headers })).json()).toMatchObject({ status: "blocked" });
    // The authorized project's evidence does not exist in an unrelated project, and the read-only member sees no other project.
    expect((await activate(gfm38.superseded, "gfm38-cross", { ...gfm38Ask, experimentResultId: adopted.resultId })).status).toBe(404);
    expect((await app.request(gfm38Capability(gfm38.ungranted), { headers: as("readonly") })).status).toBe(404);
    expect((await app.request(`/v1/projects/${gfm38.superseded}/evidence/${adopted.resultId}`, { headers })).status).toBe(404);

    // Revoked access: once a member's project grant is removed, the adoption, its evidence and the capability are gone for them.
    const revokedProject = await register(gfm38.revoked);
    expect((await activate(gfm38.revoked, "gfm38-revoked-project", { ...gfm38Ask, experimentResultId: revokedProject.resultId })).status).toBe(201);
    await sql`delete from domain_project_grants where project_id=${gfm38.revoked} and user_id=${user}`;
    await sql`delete from domain_project_grants where project_id=${gfm38.authorized} and user_id=${readOnly}`;
    expect((await app.request(gfm38Capability(gfm38.revoked), { headers })).status).toBe(404);
    expect((await app.request(`/v1/projects/${gfm38.revoked}/evidence/${revokedProject.resultId}`, { headers })).status).toBe(404);
    expect((await adopt(gfm38.revoked)).status).toBe(404);
    expect((await activate(gfm38.revoked, "gfm38-revoked-again", { ...gfm38Ask, experimentResultId: revokedProject.resultId })).status).toBe(404);
    expect((await app.request(gfm38Capability(gfm38.authorized), { headers: as("readonly") })).status).toBe(404);

    // Revocation of the activation is permanent for that activation; a new decision creates a new one.
    const revoked = await app.request(`${gfm38Url(gfm38.authorized)}/activations/${activation.activationId}/revocations`,
      { method: "POST", headers: { ...headers, "Idempotency-Key": "gfm38-revocation" }, body: JSON.stringify({ reason: "Board asked for a re-review" }) });
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toMatchObject({ activationId: activation.activationId, status: "revoked", reason: "activation_revoked" });
    const afterRevocation = await (await app.request(gfm38Capability(gfm38.authorized), { headers })).json();
    expect(afterRevocation).toEqual(inactive);
    const renewed = await activate(gfm38.authorized, "gfm38-renewed", { ...gfm38Ask, experimentResultId: adopted.resultId, reason: "Re-reviewed" });
    expect(renewed.status).toBe(201);
    const current = await renewed.json();
    expect(current.activationId).not.toBe(activation.activationId);

    // A later failed retry of the same plan supersedes the adopted result: the activation is blocked, history is kept.
    const superseded = await register(gfm38.superseded);
    expect((await activate(gfm38.superseded, "gfm38-superseded", { ...gfm38Ask, experimentResultId: superseded.resultId })).status).toBe(201);
    const retryScope = { tenantId: org, projectId: gfm38.superseded };
    const failedMetrics = bundle.result.metrics.map((metric: { id: string }) => metric.id === "reference-check-agreement" ? { ...metric, value: 23 } : metric);
    const retryReport = JSON.stringify({ experimentId: "GF-M38", attemptId: "GF-M38-attempt-2", metrics: failedMetrics });
    const retryServices = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => Buffer.from(retryReport) };
    const retryRuns = createRunManifestRepository(first, principal, retryServices);
    const stamp = new Date().toISOString();
    await retryRuns.attempt({ id: "GF-M38-attempt-2", runId: "GF-M38", manifestId: superseded.manifestId,
      parentAttemptId: superseded.attemptId, createdAt: stamp });
    const retryReceipt = await retryRuns.recordOutput({ id: "GF-M38-attempt-2-report", scope: retryScope, manifestId: superseded.manifestId,
      runId: "GF-M38", attemptId: "GF-M38-attempt-2", modelVersionId: gfm38Version, createdAt: stamp,
      artifact: { id: "gfm-experiment-GF-M38-retry", sha256: hash(retryReport), bytes: Buffer.byteLength(retryReport), mediaType: "application/json" } });
    await createExperimentEvidenceRepository(first, principal, retryServices).ingest({ ...bundle.result, scope: retryScope,
      manifestId: superseded.manifestId, id: "GF-M38-attempt-2-result", attemptId: "GF-M38-attempt-2", parentAttemptId: superseded.attemptId,
      metrics: failedMetrics, wire: { ...bundle.result.wire, status: "failed" }, states: { ...bundle.result.states, computation: "failed" },
      artifacts: [{ role: "gfm-experiment-report", receiptId: retryReceipt.id }], startedAt: stamp, completedAt: stamp });
    expect(await (await app.request(gfm38Capability(gfm38.superseded), { headers })).json()).toMatchObject({ status: "blocked" });
    const history = await (await app.request(gfm38Url(gfm38.superseded), { headers })).json();
    expect(history.activations).toMatchObject([{ status: "blocked", reason: "superseded_by_later_attempt" }]);
    const blockedAgain = await activate(gfm38.superseded, "gfm38-again", { ...gfm38Ask, experimentResultId: superseded.resultId });
    expect(blockedAgain.status).toBe(409);
    expect(await blockedAgain.json()).toMatchObject({ reason: "superseded_by_later_attempt" });
    // Adopting the passing bundle again cannot displace the later failed attempt.
    expect((await adopt(gfm38.superseded)).status).toBe(200);
    expect(await (await app.request(gfm38Capability(gfm38.superseded), { headers })).json()).toMatchObject({ status: "blocked" });

    // Compatibility: a registry row and activation recorded before the producer-tag rule keep resolving unchanged;
    // only new writes are held to the rule.
    const legacyAdopted = await (await adopt(gfm38.legacy)).json();
    const legacyScope = { tenantId: org, projectId: gfm38.legacy };
    const legacyVersion = ModelVersion.parse(versionBody(legacyAdopted, gfm38Version, "runway-1.0.0-legacy"));
    await expect(registry.append(legacyScope, legacyVersion)).rejects.toThrow("model_version_evidence_unavailable");
    await first.transaction(org, async state => {
      state.registryModelVersions.push({ id: scopedDomainId(gfm38.legacy, gfm38Version), organizationId: org, projectId: gfm38.legacy,
        definitionId: legacyVersion.definitionId, versionTag: legacyVersion.version, body: legacyVersion, createdAt: new Date() });
      const definition = ModelDefinition.parse(definitions.find(item => item.id === legacyVersion.definitionId));
      const outcome = await evaluateActivation(state, legacyScope, definition, legacyVersion, "deterministic", legacyAdopted.resultId, gfm38Ask);
      if (!outcome.ok) throw new Error(outcome.reason);
      state.modelActivations.push({ id: randomUUID(), organizationId: org, projectId: gfm38.legacy, definitionId: definition.id,
        versionId: scopedDomainId(gfm38.legacy, gfm38Version), capability: "deterministic", experimentId: "GF-M38",
        resultId: scopedDomainId(gfm38.legacy, legacyAdopted.resultId), record: outcome.record,
        recordDigest: await digest("model-activation-record", outcome.record), approvedBy: user, reason: "Recorded before the producer-tag rule",
        idempotencyKey: "gfm38-legacy", inputHash: "0".repeat(64), createdAt: new Date() });
    });
    const legacy = await (await app.request(gfm38Url(gfm38.legacy), { headers })).json();
    expect(legacy).toMatchObject({ version: { version: "runway-1.0.0-legacy" }, evidenceStatus: "bound", activations: [{ status: "active" }] });
    expect(await (await app.request(gfm38Capability(gfm38.legacy), { headers })).json())
      .toMatchObject({ status: "available", versionId: gfm38Version, record: { modelVersion: { version: "runway-1.0.0-legacy" } } });
    const legacyActivation = legacy.activations[0].activationId;
    expect((await app.request(`${gfm38Url(gfm38.legacy)}/activations/${legacyActivation}/revocations`, { method: "POST",
      headers: { ...headers, "Idempotency-Key": "gfm38-legacy-revocation" }, body: JSON.stringify({ reason: "Re-activate under the rule" }) })).status).toBe(200);
    const legacyRenewal = await activate(gfm38.legacy, "gfm38-legacy-renewal", { ...gfm38Ask, experimentResultId: legacyAdopted.resultId });
    expect({ status: legacyRenewal.status, body: await legacyRenewal.json() })
      .toEqual({ status: 409, body: { error: "activation_evidence_rejected", reason: "experiment_version_binding_mismatch" } });

    const examples = process.env.TEST_GFM38_EXAMPLES_DIR;
    if (examples) {
      mkdirSync(examples, { recursive: true });
      const write = (name: string, value: unknown) => writeFileSync(join(examples, name), JSON.stringify(value, null, 2) + "\n");
      write("gfm38-origin.json", { origin, bundleSha256, bundleBytes: bytes.length, sourceRevision: bundle.source.revision,
        sourceDigest: bundle.source.digest, environment: bundle.environment, engine: bundle.producer.engine, tierManifestId: bundle.manifest.manifestId,
        reportSha256: bundle.report.sha256, receiptId: bundle.receipt.id, resultId: bundle.result.id });
      write("gfm38-adoption.json", adopted);
      write("gfm38-authorized.json", authorized);
      write("gfm38-authorized-readonly.json", redacted);
      write("gfm38-revoked-activation.json", await (await app.request(gfm38Url(gfm38.authorized), { headers })).json());
      write("gfm38-after-revocation.json", afterRevocation);
      write("gfm38-superseded.json", history);
    }
  }, 60_000);

  it.runIf(restored)("reopens the GF-M38 adoption, activations, revoked access and supersession after restore", async () => {
    const { bytes } = gfm38Bundle();
    const bundle = JSON.parse(bytes.toString("utf8"));
    const reader = createApp(second, org, security);
    const retained = await reader.request(`/v1/projects/${gfm38.authorized}/receipts/${bundle.receipt.id}/artifact`, { headers });
    expect(retained.status).toBe(200);
    expect(retained.headers.get("x-content-sha256")).toBe(bundle.report.sha256);
    expect(Buffer.from(await retained.arrayBuffer())).toEqual(Buffer.from(bundle.report.content, "utf8"));
    expect((await reader.request(`/v1/projects/${gfm38.revoked}/receipts/${bundle.receipt.id}/artifact`, { headers })).status).toBe(404);
    const [renewed] = await sql`select id, record_digest from domain_model_activations where idempotency_key='gfm38-renewed'`;
    const reopened = await another.request(gfm38Capability(gfm38.authorized), { headers });
    expect(await reopened.json()).toMatchObject({ status: "available", activationId: renewed.id, versionId: gfm38Version,
      record: { modelVersion: { id: gfm38Version, version: "runway-1.0.0", engine: bundle.producer.engine },
        source: { sourceRevision: bundle.source.revision, environmentDigest: bundle.environment.digest },
        outputs: [{ receiptId: bundle.receipt.id, sha256: bundle.report.sha256 }], outcome: { status: "passed" } } });
    const detail = await (await app.request(gfm38Url(gfm38.authorized), { headers })).json();
    expect(detail.activations.map((view: { status: string }) => view.status).sort()).toEqual(["active", "revoked"]);
    expect(detail.activations.find((view: { activationId: string }) => view.activationId === renewed.id).recordDigest).toBe(renewed.record_digest);
    // The same retrieved bytes name the same restored records.
    const again = await another.request(gfm38Adoption(gfm38.authorized), { method: "POST",
      headers: { ...headers, "X-Content-SHA256": createHash("sha256").update(bytes).digest("hex") }, body: new Uint8Array(bytes) });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ status: "already_adopted", resultId: bundle.result.id, receipt: { id: bundle.receipt.id } });
    expect(await (await app.request(gfm38Capability(gfm38.ungranted), { headers })).json()).toMatchObject({ status: "blocked" });
    expect((await app.request(gfm38Capability(gfm38.revoked), { headers })).status).toBe(404);
    expect((await app.request(gfm38Capability(gfm38.authorized), { headers: as("readonly") })).status).toBe(404);
    expect((await (await app.request(gfm38Url(gfm38.superseded), { headers })).json()).activations)
      .toMatchObject([{ status: "blocked", reason: "superseded_by_later_attempt" }]);
    const legacy = await (await app.request(gfm38Url(gfm38.legacy), { headers })).json();
    expect(legacy).toMatchObject({ version: { version: "runway-1.0.0-legacy" }, evidenceStatus: "bound", activations: [{ status: "revoked" }] });
  });

  it.runIf(restored)("reopens each scenario's exact result, its blocked attempt, review export and revocation after restore", async () => {
    const rows = await sql`select id, scenario_id, idempotency_key from domain_cash_runs where idempotency_key like 'scenario-%'`;
    const run = (key: string) => rows.find(row => row.idempotency_key === key)!;
    expect(rows.map(row => row.idempotency_key).sort()).toEqual(["scenario-base", "scenario-downside", "scenario-downside-overflow",
      "scenario-upside", "scenario-upside-proof"]);
    expect([run("scenario-base").scenario_id, run("scenario-downside").scenario_id, run("scenario-upside").scenario_id])
      .toEqual([scenario, downside, upside]);
    for (const key of ["scenario-base", "scenario-upside"]) {
      const reopened = await (await another.request(`${base}/${run(key).id}`, { headers })).json();
      expect(reopened.input.scenarioId).toBe(run(key).scenario_id);
      const artifact = await app.request(reopened.artifact.uri, { headers });
      expect(artifact.status).toBe(200);
      const content = await artifact.text();
      expect(hash(content)).toBe(reopened.receipt.artifact.sha256);
      expect(CashFlowArtifactV1.parse(JSON.parse(content)).input).toEqual(scenarioInputs[key.slice("scenario-".length)]);
    }
    expect(await (await app.request(`${base}/${run("scenario-upside-proof").id}`, { headers })).json()).toMatchObject({
      receipt: null, artifact: null, wire: { status: "blocked" } });
    expect((await app.request(`${base}/${run("scenario-downside").id}`, { headers })).status).toBe(403);
    expect((await app.request(`${base}/${run("scenario-downside-overflow").id}`, { headers })).status).toBe(403);
    const [review] = await sql`select id, run_id, artifact_sha256 from domain_cash_reviews where idempotency_key='scenario-upside-pack'`;
    expect(review.run_id).toBe(run("scenario-upside").id);
    const exported = await another.request(`${base}/${review.run_id}/reviews/${review.id}/export`, { headers: as("readonly") });
    expect(exported.status).toBe(200);
    expect(hash(await exported.text())).toBe(review.artifact_sha256);
    const contexts = await (await app.request(`/v1/financial/cash-projects/${project}/contexts`, { headers })).json();
    type Context = { modelId: string; modelVersion: number; scenarioName: string };
    expect(contexts.contexts.filter((row: Context) => row.modelId === model).map((row: Context) => row.scenarioName).sort())
      .toEqual(["Base", "Upside"]);
    // The journey model is discoverable only at its current version, where only Downside has an approved policy.
    expect(contexts.contexts.filter((row: Context) => row.modelId === journey.model)
      .map((row: Context) => [row.scenarioName, row.modelVersion])).toEqual([["Downside", 2]]);
  });

  it.runIf(!restored)("hands every stored cash result to a reader outside GeFi, except those whose data terms lapsed (#1518)", async () => {
    const scratch = mkdtempSync(join(tmpdir(), "gefi-cash-exit-")), folder = join(scratch, "package");
    try {
      const { sha256 } = await exportTenant({ url: process.env.TEST_CASH_DATABASE_URL!, organizationId: org, folder });
      const { report } = readPackage(folder, "--sha256", sha256);
      expect(report).toMatchObject({ ok: true, comparedWithSeparateDigest: true });
      const runs = await sql`select r.id, exists (select 1 from domain_dataset_artifact_handling h where h.cash_run_id = r.id) as lapsed
        from domain_cash_runs r where r.organization_id = ${org} and r.receipt_id is not null order by r.id`;
      expect(runs.filter(run => run.lapsed).length).toBeGreaterThan(0);
      expect(report.runs.cashResultsRecalculated).toEqual(runs.filter(run => !run.lapsed).map(run => run.id));
      expect(report.runs.cashResultsNotRecalculated.filter((row: { reason: string }) => row.reason === "result withheld").map((row: { run: string }) => row.run)).toEqual(runs.filter(run => run.lapsed).map(run => run.id));

      // The reader names a change in a decision, a manifest, a result or a withheld value, although every digest in the package fits.
      let copies = 0;
      const error = (table: string, edit: Parameters<typeof changedPackage>[3], from = folder) => {
        const copy = changedPackage(from, join(scratch, `copy-${++copies}`), table, edit);
        return { copy, error: readPackage(copy).report.error as string };
      };
      expect(error("domain_cash_review_decisions", row => ({ ...row, reason: "edited" })).error).toMatch(/^audit_record_changed:/);
      expect(error("domain_cash_review_decisions", () => null).error).toMatch(/^audit_record_missing:/);
      expect(error("domain_run_manifests", row => ({ ...row, manifest: { ...row.manifest as object, body: { ...(row.manifest as { body: object }).body, sourceRevision: "0".repeat(40) } } })).error).toMatch(/^run_manifest_changed:/);
      const artifact = (await sql`select o.receipt->'artifact'->>'id' as id from domain_cash_runs r join domain_run_outputs o on o.id = r.receipt_id and o.organization_id = r.organization_id
        where r.id = ${report.runs.cashResultsRecalculated[0]}`)[0].id as string;
      const forged = (content: unknown) => { const result = JSON.parse(String(content)); result.result.periods[0].closingMinor = "1"; return JSON.stringify(result); };
      expect(error("artifacts", row => row.id === artifact ? { ...row, content: forged(row.content) } : row).error).toBe(`artifact_changed:${artifact}`);
      const step = error("artifacts", row => row.id === artifact ? { ...row, content: forged(row.content), sha256: sha(forged(row.content)) } : row);
      expect(step.error).toMatch(/^cash_receipt_differs:/);
      const forgedSha = sha(forged(JSON.parse(readFileSync(join(folder, "tables/artifacts.jsonl"), "utf8").split("\n").find(line => line.includes(artifact))!).content));
      expect(error("domain_run_outputs", row => { const receipt = row.receipt as { artifact: { id: string } };
        return receipt.artifact.id === artifact ? { ...row, receipt: { ...receipt, artifact: { ...receipt.artifact, sha256: forgedSha } } } : row; }, step.copy).error).toMatch(/^cash_result_differs:/);
      expect(error("domain_dataset_snapshots", row => ({ ...row, body: {} })).error).toBe("withheld_value_present:domain_dataset_snapshots");
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  }, 30_000);

  // ci/run.py requires each named case to pass in exactly one phase, so the live and restored readings are two cases.
  for (const phase of ["live", "after restore"]) it.runIf(restored === (phase === "after restore"))(`builds an evidence bundle from every stored cash run ${phase} (#1262)`, async () => {
    const stored = await first.transaction(org, async state => state.cashRuns.map(row => {
      const find = <T extends { id: string }>(rows: T[], id: string | null) => rows.find(candidate => candidate.id === id);
      const receipt = find(state.runOutputs, row.receiptId)?.receipt as { artifact: { id: string } } | undefined;
      const result = find(state.experimentResults, row.resultId)!;
      const records: EvidenceRecords = {
        kind: "cash_run", createdBy: row.createdBy, manifest: find(state.runManifests, row.manifestId)!.manifest,
        plan: find(state.experimentPlans, result.planId)!.plan, attempt: find(state.runAttempts, row.attemptId)!.attempt, result: result.result,
        receipt: receipt ?? null, ...(receipt && { artifact: Buffer.from(find(state.artifacts, receipt.artifact.id)!.content) }), protocol: null,
        reproduction: receipt ? { replayClass: "exact_replay", command: `POST ${base}/${row.id}/replays` } : null,
        reviews: [], hasUnscopedReview: state.cashReviews.some(review => review.runId === row.id),
        replays: state.cashReplays.filter(replay => replay.originalRunId === row.id && replay.completedAt).map(replay => replay.result as ReplayReceipt),
      };
      return structuredClone(records);
    }));
    const bundles = await Promise.all(stored.map(buildEvidenceBundle));
    for (const bundle of bundles) expect(await verifyEvidenceBundle(JSON.parse(JSON.stringify(bundle)))).toEqual(bundle);
    // The suite leaves runs of each outcome, both manifest versions, a replayed run and one with a pre-scope review.
    expect(new Set(bundles.map(bundle => bundle.subject.status))).toEqual(new Set(["passed", "blocked", "failed"]));
    expect(new Set(bundles.map(bundle => "bound" in bundle.items.randomness))).toEqual(new Set([true, false]));
    expect(bundles.some(bundle => JSON.stringify(bundle.items.review) === '{"absent":{"reason":"review_scope_not_recorded"}}')).toBe(true);
    expect(bundles.every(bundle => !bundle.complete)).toBe(true);
    const replayed = bundles.findIndex(bundle => bundle.replays.length > 0);
    const before = await buildEvidenceBundle({ ...stored[replayed]!, replays: [] });
    expect(bundles[replayed]!.subjectDigest).toBe(before.subjectDigest);
    expect(bundles[replayed]!.bundleDigest).not.toBe(before.bundleDigest);
  });

  // #1264: a scoped review of a cash run. Its older, unscoped cash reviews are listed beside it and approve no scope.
  for (const phase of ["live", "after restore"]) it.runIf(restored === (phase === "after restore"))(`reviews the evidence of one stored cash run ${phase} (#1264)`, async () => {
    const [run] = await sql`select id, created_by from domain_cash_runs where idempotency_key='scenario-upside'`;
    const fixture = { url: url!, repo: first, org, project, subject: { kind: "cash_run" as const, id: run!.id as string }, creator: run!.created_by as string, datasets: true };
    await (restored ? readReviews : writeReviews)(fixture);
    const view = await (await app.request(`/v1/projects/${project}/evidence-reviews?kind=cash_run&id=${run!.id}`, { headers })).json();
    const older = await sql`select id, requested_by from domain_cash_reviews where run_id=${run!.id}`;
    expect(older.length).toBeGreaterThan(0);
    expect(view.unscopedReviews.map((review: { reviewId: string }) => review.reviewId).sort()).toEqual(older.map(row => row.id).sort());
    expect(view.unscopedReviews[0]).toMatchObject({ scope: null, subject: fixture.subject, requestedBy: older[0]!.requested_by, decisions: expect.any(Array) });
  }, 60_000);
});
