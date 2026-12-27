import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { supportsValuationVersion, valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { valuationAvailability } from "../../../apps/api/src/valuation-runs.js";
import { verifyAdmissionBundle } from "../../../ci/gfm-admission-bundle.mts";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { ModelVersion, validateRegistry } from "../../schemas/src/domain/models.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { postgresRepository } from "../src/repository.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path));
const json = (path: string) => JSON.parse(read(path).toString("utf8"));
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const declarationPath = "services/quant-engine/declarations/securitization-waterfall-1.1.0.json";
const supplementalPath = "services/quant-engine/declarations/securitization-stress-1.1.0.json";
const primaryPath = "evaluation/results/gfm50-waterfall/final-attempt-1.json";
const stressPath = "evaluation/results/gfm50-stress-conservation/final-attempt-1.json";
const declaration = json(declarationPath), supplemental = json(supplementalPath);
const primary = json(primaryPath), stress = json(stressPath);
const population = json(declaration.evidence.referenceStudy.fixture);
const selected = population.cases[0];
const versionId = "securitization-waterfall-1_1_0";
const definitions = validateRegistry(catalogue);

it("binds the explicit-schedule selector and retained research inputs without borrowing the supplemental result", async () => {
  expect(hash(read(declarationPath))).toBe("1e2d209e5993d061b204cee30d27906180bae7ff201fc35aeae59713a722020f");
  expect(hash(read(supplementalPath))).toBe("acbc11f3008bcbb3092def32723691c905db3dba82aa53f075f4bf379a6a1e62");
  expect(declaration.producer).toMatchObject({ modelVersionId: versionId, version: "securitization-waterfall-1.1.0",
    implementationVersion: "securitization-1.1.0", entry: "gefi_quant.securitization.model_securitization" });
  expect(supplemental.producer).toMatchObject({ modelVersionId: "securitization-1_1_0",
    entry: "gefi_quant.securitization.stress_securitization" });
  expect(declaration.producer.sha256).toBe(supplemental.producer.sha256);
  for (const item of [declaration.producer, ...declaration.producer.dependencies]) {
    expect(hash(read(item.path))).toBe(item.sha256);
  }
  for (const field of ["protocol", "fixture"]) {
    const evidence = declaration.evidence.referenceStudy;
    expect(hash(read(evidence[field]))).toBe(evidence[`${field}Sha256`]);
  }
  expect(hash(read(primaryPath))).toBe("c816ca2196be26040d928886bccf40c82c7b4c89dc78699edfb0ddbadc6f4b40");
  expect(hash(read(stressPath))).toBe("6910c26d84f28818923c69815ce4ecffaa463b0b6f37dec4bb604ab1378915f4");
  expect([declaration.experimentId, primary.experimentId]).toEqual(["GF-M50-WF", "GF-M50-WF"]);
  expect([supplemental.experimentId, stress.experimentId]).toEqual(["GF-M50-SC", "GF-M50-SC"]);
  expect(primary.observations).toHaveLength(8);
  for (const row of primary.observations) {
    expect(row.input).toEqual(population.cases.find((c: { id: string }) => c.id === row.id).input);
    if (!row.observed.errorCode) {
      expect(row.observed.modelVersion).toBe(declaration.producer.implementationVersion);
      // These reviewed ASCII inputs use the existing shared canonical encoder.
      expect(row.observed.configurationSha256).toBe(hash(canonical(row.input)));
    }
  }
  expect(primary.status).toBe("passed");
  expect(stress.decision.status).toBe("passed");
  for (const research of [primary, stress]) await expect(verifyAdmissionBundle(research)).rejects.toThrow("gfm_bundle_view");
});

it("keeps a selected explicit-schedule request distinct from the stress selector and changed input", async () => {
  const request = { modelId: "e1620000-0000-4000-8000-000000000001", modelVersion: 1, input: selected.input, proofRequired: false };
  const original = await digest("valuation-request-v1", { versionId, request });
  const changed = structuredClone(request);
  changed.input.pool.periods[0].interestMinor = "101";
  expect(await digest("valuation-request-v1", { versionId, request: changed })).not.toBe(original);
  expect(await digest("valuation-request-v1", { versionId: supplemental.producer.modelVersionId, request })).not.toBe(original);
  expect(selected.input.pool.periods[0].interestMinor).toBe("100");
  for (const id of [versionId, supplemental.producer.modelVersionId]) expect(supportsValuationVersion(id)).toBe(false);
});

// Explicit opt-in; without the variable the ordinary file collects only the
// two archive/digest checks. It must not be reported as live execution evidence.
const database = process.env.TEST_SECURITIZATION_DATABASE_URL;
if (database) it("retains exact selection/input on the real project refusal path without fabricating a project attempt", async () => {
  if (!process.env.TEST_SECURITIZATION_PYTHON) throw new Error("TEST_SECURITIZATION_PYTHON required");
  const sql = postgres(database), repo = postgresRepository(database), reopened = postgresRepository(database);
  const org = randomUUID(), user = randomUUID(), model = randomUUID();
  const subject = `github|${BigInt("0x" + user.replaceAll("-", ""))}`;
  const project = `waterfall-fixture-${org}`, scope = { tenantId: org, projectId: project };
  const headers = { Authorization: "Bearer gho_waterfallSyntheticFixture", "Content-Type": "application/json" };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "waterfall-fixture", verifyIdentity: async request => {
    if (request.headers.get("authorization") !== headers.Authorization) return { active: false };
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "waterfall-fixture",
      iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } };
  } };
  try {
    const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_SECURITIZATION_PYTHON });
    // The runtime is configured, but not for this version. Its other producers are not listed: that list grows.
    expect(producers!.size).toBeGreaterThan(0);
    for (const id of [versionId, supplemental.producer.modelVersionId]) expect(producers!.has(id)).toBe(false);
    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Synthetic waterfall fixture',${project})`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${user},${user + '@example.test'},'Fixture',${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${user},ARRAY['models:read','models:write','runs:read','runs:write','evidence:read','evidence:write'])`;
    const snapshot = canonical({ scope: "synthetic_draft_not_execution_admission", selectedVersionId: versionId,
      declaredVersion: declaration.producer.version, implementationVersion: declaration.producer.implementationVersion,
      entry: declaration.producer.entry, declarationSha256: hash(read(declarationPath)),
      researchReportSha256: hash(read(primaryPath)), caseId: selected.id, input: selected.input });
    await repo.transaction(org, async state => {
      const stamp = new Date(), artifact = randomUUID();
      state.models.push({ id: model, organizationId: org, projectId: project, name: "Synthetic waterfall", version: 1,
        status: "draft", contentHash: hash(snapshot), createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot",
        content: snapshot, sha256: hash(snapshot), mediaType: "application/json", createdBy: user, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: hash(snapshot),
        artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });
    const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, producers);
    const second = createApp(reopened, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, producers);
    const registry = createRegistryModelVersions(repo, { organizationId: org, subject }, { resolveGrants: resolveProjectGrants,
      resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false });
    // Well-shaped negative candidate. The environment placeholder is unapproved,
    // and the research result identifier is not shared admitted project evidence.
    const descriptor = ModelVersion.parse({ schemaVersion: "gefi.domain.v1", id: versionId,
      definitionId: declaration.modelDefinitionId, version: declaration.producer.version,
      engine: { id: "gefi_quant-securitization", sha256: declaration.producer.sha256,
        bytes: read(declaration.producer.path).length, mediaType: "text/x-python" },
      configuration: { id: "explicit-schedule-declaration-fixture", sha256: hash(read(declarationPath)),
        bytes: read(declarationPath).length, mediaType: "application/json" },
      environment: { id: "unapproved-reference-environment", sha256: "b".repeat(64), bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [primary.experimentId], capabilities: ["deterministic"] });
    await expect(registry.append(scope, descriptor)).rejects.toThrow("model_version_evidence_unavailable");
    await expect(registry.append(scope, { ...descriptor, acceptedEvidenceIds: [stress.experimentId] }))
      .rejects.toThrow("model_version_evidence_unavailable");
    const eligibility = await repo.transaction(org, state => valuationAvailability(state, scope, descriptor,
      definitions.find(row => row.id === descriptor.definitionId), producers));
    expect(eligibility).toEqual({ status: "blocked", reason: "valuation_version_unsupported" });
    const base = `/v1/projects/${project}/model-registry`;
    const discovery = await app.request(`${base}?definitionId=${descriptor.definitionId}`, { headers });
    expect(discovery.status).toBe(200);
    const discovered = await discovery.json();
    expect(discovered.versions).toEqual([]); expect(discovered.activations).toEqual([]);
    expect(discovered.definitions).toMatchObject([{ id: descriptor.definitionId, activeCapabilities: [] }]);
    const counts = () => sql`select
      (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
      (select count(*)::int from domain_experiment_results where organization_id=${org}) as results,
      (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`;
    const before = await counts();
    const request = { modelId: model, modelVersion: 1, input: selected.input, proofRequired: false };
    const changed = structuredClone(request); changed.input.pool.periods[0].interestMinor = "101";
    const post = (body: unknown, selectedVersion = versionId, useHeaders = headers) => second.request(`${base}/${selectedVersion}/runs`, {
      method: "POST", headers: { ...useHeaders, "Idempotency-Key": "same-synthetic-selection" }, body: JSON.stringify(body) });
    const observations = [];
    for (const row of [
      { id: "original", request, versionId }, { id: "identical-retry", request, versionId },
      { id: "changed-input-retry", request: changed, versionId },
      { id: "wrong-supplemental-selector", request, versionId: supplemental.producer.modelVersionId },
    ]) {
      const response = await post(row.request, row.versionId); const body = await response.json();
      expect({ status: response.status, body }).toEqual({ status: 404, body: { error: "not_found" } });
      observations.push({ ...row, requestDigest: await digest("valuation-request-v1", { versionId: row.versionId, request: row.request }),
        status: response.status, body, stage: "model_registry_lookup", executionBegan: false, newAttempt: null, newReceipt: null });
    }
    expect(observations[0].requestDigest).toBe(observations[1].requestDigest);
    expect(observations[2].requestDigest).not.toBe(observations[0].requestDigest);
    expect(observations[3].requestDigest).not.toBe(observations[0].requestDigest);
    const unauthenticated = await post(request, versionId, { Authorization: "", "Content-Type": "application/json" });
    expect(unauthenticated.status).toBe(401);
    await sql`update domain_project_grants set permissions=ARRAY['models:read','runs:read']
      where organization_id=${org} and project_id=${project} and user_id=${user}`;
    const revoked = await post(request);
    expect({ status: revoked.status, body: await revoked.clone().json() }).toEqual({ status: 404, body: { error: "not_found" } });
    await expect(registry.append(scope, descriptor)).rejects.toThrow("not_found");
    const after = await counts(); expect(after).toEqual(before);
    expect(before).toEqual([{ attempts: 0, results: 0, receipts: 0 }]);
    const saved = await reopened.transaction(org, async state => {
      const row = state.artifacts.find(row => row.modelId === model && row.kind === "version_snapshot")!;
      return { content: row.content, sha256: row.sha256 };
    });
    expect(saved).toEqual({ content: snapshot, sha256: hash(snapshot) });
    const record = { scope: "synthetic_identity_real_postgresql_canonical_app_request_no_listener",
      sourceRevision: process.env.TEST_SECURITIZATION_SOURCE_REVISION ?? null, postgres: (await sql`select version()`)[0].version,
      configuredRuntime: [...producers!].map(([id, producer]) => ({ versionId: id, environmentDigest: producer.environmentDigest })),
      selected: { versionId, declarationVersion: descriptor.version, implementationVersion: declaration.producer.implementationVersion,
        entry: declaration.producer.entry, caseId: selected.id, declarationSha256: hash(read(declarationPath)),
        inputSha256: hash(canonical(selected.input)), fixtureSha256: hash(read(declaration.evidence.referenceStudy.fixture)) },
      researchEvidence: { primary: { experimentId: primary.experimentId, sha256: hash(read(primaryPath)), status: primary.status },
        supplemental: { experimentId: stress.experimentId, sha256: hash(read(stressPath)), status: stress.decision.status },
        admittedForProjectExecution: false },
      registryAdmission: { primaryError: "model_version_evidence_unavailable", supplementalError: "model_version_evidence_unavailable" },
      directEligibilityCheck: eligibility, registryDiscovery: discovered, observations,
      authorization: { unauthenticated: { status: unauthenticated.status, body: await unauthenticated.json() },
        revoked: { status: revoked.status, body: await revoked.json(), stage: "current_project_authorization" } },
      before, after, retainedDraftSnapshot: { sha256: saved.sha256, content: JSON.parse(saved.content) },
      limitations: ["No project attempt was admitted; project attempt input-retention acceptance remains untested/blocked.",
        "Snapshot and request digest are fixture metadata, not independently approved source rights or result admission.",
        "Pre-admission retries do not test execution idempotency or conflict rejection.",
        "Research outcomes remain separate from project availability. No deployment, production identity, database restart/restore or UI acceptance."] };
    if (process.env.TEST_SECURITIZATION_OBSERVATION) writeFileSync(process.env.TEST_SECURITIZATION_OBSERVATION, JSON.stringify(record, null, 2) + "\n");
  } finally { await Promise.all([sql.end(), repo.close(), reopened.close()]); }
}, 60_000);
