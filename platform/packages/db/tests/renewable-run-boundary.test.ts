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
import { postgresRepository } from "../src/repository.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry, ModelVersion } from "../../schemas/src/domain/models.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path));
const json = (path: string) => JSON.parse(read(path).toString("utf8"));
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const manifestPath = "apps/web/src/lib/m8/renewable-result-manifest.json";
const selectedPath = "apps/web/public/evidence/renewable/negative-price-250000.json";
const declarationPath = "services/quant-engine/declarations/renewable-1.1.0.json";
const ppaPath = "services/quant-engine/tests/reference_studies/renewable-ppa-project-2026-12-07-observed.json";
const selected = json(selectedPath);
const declaration = json(declarationPath);
const versionId = declaration.producer.modelVersionId;
const definitions = validateRegistry(catalogue);

it("keeps the selected 1.1.0 curtailment evidence distinct from historical GF-M44 and supplied-block PPA evidence", () => {
  expect(hash(read(manifestPath))).toBe("1cb58955a6b8b72128930f1bdd18cb0b87463de7006de0030231bdd971b0af3b");
  expect(hash(read(declarationPath))).toBe("a5b20d5671fc95d0d67fd13ab2b4b9630aa44bb8f3668b5993e10a52e32fb405");
  const manifest = json(manifestPath);
  expect(manifest.authorizedExecution).toBe("unavailable");
  for (const row of manifest.cases) {
    const bytes = read(`apps/web/public${row.asset}`);
    const record = JSON.parse(bytes.toString("utf8"));
    expect(hash(bytes)).toBe(row.sha256);
    expect(record.id).toBe(row.id);
    expect(record.version).toBe(row.version);
    expect(record.output.modelVersion).toBe(row.version);
    expect(hash(read(row.source.path.replace(/^platform\//, "")))).toBe(row.source.sha256);
  }
  for (const pin of [declaration.producer, ...declaration.producer.dependencies,
    ...Object.values(declaration.evidence.historical).filter((v): v is { path: string; sha256: string } =>
      typeof v === "object" && v !== null && "path" in v)]) {
    expect(hash(read(pin.path))).toBe(pin.sha256);
  }
  expect(declaration.evidence.historical.version).toBe("renewable-1.0.0");
  expect(declaration.evidence.revised.experimentStatus).toBe("not_run");
  expect(selected).toMatchObject({ id: "negative-price-250000", version: "renewable-1.1.0",
    scope: "public_synthetic_recorded_evidence", output: { modelVersion: "renewable-1.1.0" } });
  expect(selected.input.intervals[0].curtailmentPpm).toBe(250000);
  expect(selected.output.generation[0]).toMatchObject({ generationMwh: { numerator: "18", denominator: "1" },
    electricitySettlementMinor: "-90" });
  expect(hash(read(ppaPath))).toBe("f3bd35367d460440bed688dcefa65e6f429d904d3ffab5a941ecf67dd9d2f1f2");
});

it("does not equate a renewable declaration, public worked result or PPA receipt with configured execution", () => {
  // 1.1.0 is configured since its own registered experiment passed (#1232), and not because of the worked result here.
  const experiment = json("evaluation/gfm_protocols/v2.GF-M44.json");
  expect(json(experiment.catalogueRevision.plan.path).engine).toBe(declaration.producer.entry.slice(0, declaration.producer.entry.lastIndexOf(".")));
  expect(supportsValuationVersion(versionId)).toBe(true);
  for (const id of ["renewable-1_0_0", "renewable-ppa-project-1_0_0"]) expect(supportsValuationVersion(id)).toBe(false);
  expect(declaration.producer.entry).toBe("gefi_quant.renewable.renewable_v1_1");
  expect(declaration.inputSchema.$defs.facilityInput.required).toContain("dayCount");
});

// Opt in only with a fresh disposable database. The configured-runtime case is
// not collected without the variable; ordinary tests cannot stand in for it.
const database = process.env.TEST_RENEWABLE_DATABASE_URL;
if (database) it("records exact authorized project-route refusals without minting a renewable attempt or receipt", async () => {
  if (!process.env.TEST_RENEWABLE_PYTHON) throw new Error("TEST_RENEWABLE_PYTHON required for the live diagnostic");
  const sql = postgres(database);
  const repo = postgresRepository(database);
  const reopened = postgresRepository(database);
  const org = randomUUID(), user = randomUUID(), model = randomUUID();
  const subject = `github|${BigInt("0x" + user.replaceAll("-", ""))}`;
  const project = `renewable-fixture-${org}`;
  const scope = { tenantId: org, projectId: project };
  const headers = { Authorization: "Bearer gho_renewableSyntheticFixture", "Content-Type": "application/json" };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "renewable-fixture", verifyIdentity: async request => {
    if (request.headers.get("authorization") !== headers.Authorization) return { active: false };
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject,
      aud: "renewable-fixture", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } };
  } };
  try {
    const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_RENEWABLE_PYTHON });
    // The runtime is configured for this version and not for the two others. Its other producers are not listed: that list grows.
    expect(producers!.has(versionId)).toBe(true);
    for (const id of ["renewable-1_0_0", "renewable-ppa-project-1_0_0"]) expect(producers!.has(id)).toBe(false);
    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Synthetic renewable fixture',${project})`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${user},${user + '@example.test'},'Fixture',${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${user},ARRAY['models:read','models:write','runs:read','runs:write','evidence:read','evidence:write'])`;
    const content = JSON.stringify({ scope: "permitted_synthetic_renewable_fixture", selectedVersion: selected.version,
      selectedEvidenceSha256: hash(read(selectedPath)), input: selected.input });
    await repo.transaction(org, async state => {
      const stamp = new Date(), artifact = randomUUID();
      state.models.push({ id: model, organizationId: org, projectId: project, name: "Synthetic renewable", version: 1,
        status: "draft", contentHash: hash(content), createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot",
        content, sha256: hash(content), mediaType: "application/json", createdBy: user, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: hash(content),
        artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });
    const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, producers);
    const second = createApp(reopened, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, producers);
    const registry = createRegistryModelVersions(repo, { organizationId: org, subject }, {
      resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
    });
    // This descriptor is a negative test candidate, never an admitted version or
    // approved environment. A public worked-case ID cannot serve as shared evidence.
    const descriptor = ModelVersion.parse({ schemaVersion: "gefi.domain.v1", id: versionId,
      definitionId: declaration.modelDefinitionId, version: declaration.producer.version,
      engine: { id: "gefi_quant-renewable", sha256: declaration.producer.sha256,
        bytes: read(declaration.producer.path).length, mediaType: "text/x-python" },
      configuration: { id: "renewable-declaration-fixture", sha256: hash(read(declarationPath)),
        bytes: read(declarationPath).length, mediaType: "application/json" },
      environment: { id: "unapproved-reference-environment", sha256: "b".repeat(64), bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [selected.id], capabilities: ["deterministic"] });
    await expect(registry.append(scope, descriptor)).rejects.toThrow("model_version_evidence_unavailable");
    const eligibility = await repo.transaction(org, state => valuationAvailability(state, scope, descriptor,
      definitions.find(row => row.id === descriptor.definitionId), producers));
    expect(eligibility).toEqual({ status: "blocked", reason: "valuation_version_binding_mismatch" });
    // The true binding is not enough either: nobody activated the version in this project.
    const { configuration, engine } = producers!.get(versionId)!;
    expect(await repo.transaction(org, state => valuationAvailability(state, scope, { ...descriptor, configuration, engine },
      definitions.find(row => row.id === descriptor.definitionId), producers))).toEqual({ status: "blocked", reason: "valuation_activation_unavailable" });
    const base = `/v1/projects/${project}`;
    const discovery = await second.request(`${base}/model-registry?definitionId=${descriptor.definitionId}`, { headers });
    expect(discovery.status).toBe(200);
    const discoveryBody = await discovery.json();
    expect(discoveryBody.versions).toEqual([]);
    expect(discoveryBody.activations).toEqual([]);
    expect(discoveryBody.definitions).toMatchObject([{ id: descriptor.definitionId, activeCapabilities: [] }]);
    const counts = () => sql`select
      (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
      (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts,
      (select count(*)::int from domain_experiment_results where organization_id=${org}) as results`;
    const before = await counts();
    const missingFinance = structuredClone(selected.input);
    delete missingFinance.project.facilities[0].dayCount;
    const requests = [
      { id: "supplied-curtailment", input: selected.input },
      { id: "missing-finance-day-count", input: missingFinance },
    ];
    const observations = [];
    const post = (id: string, body: unknown, useHeaders: Record<string, string> = headers, useVersion = versionId) =>
      second.request(`${base}/model-registry/${useVersion}/runs`, { method: "POST",
        headers: { ...useHeaders, "Idempotency-Key": id }, body: JSON.stringify(body) });
    for (const row of requests) {
      const request = { modelId: model, modelVersion: 1, input: row.input, proofRequired: false };
      const response = await post(row.id, request);
      const body = await response.json();
      expect({ status: response.status, body }).toEqual({ status: 404, body: { error: "not_found" } });
      observations.push({ id: row.id, selectedVersionId: versionId, selectedVersion: selected.version,
        inputSha256: hash(JSON.stringify(row.input)), request, requestSha256: hash(JSON.stringify(request)),
        status: response.status, body, stage: "model_registry_lookup", financialInputValidationBegan: false,
        renewableExecutionBegan: false, newAttempt: null, newReceipt: null });
    }
    const body = { modelId: model, modelVersion: 1, input: selected.input, proofRequired: false };
    const unauthenticated = await post("missing-identity", body, { "Content-Type": "application/json" });
    expect(unauthenticated.status).toBe(401);
    await sql`update domain_project_grants set permissions=ARRAY['models:read','runs:read']
      where organization_id=${org} and project_id=${project} and user_id=${user}`;
    const revoked = await post("revoked-run-permission", body);
    // Shared domain authorization intentionally withholds existence, even for
    // an organization owner whose current project grant lacks runs:write.
    expect({ status: revoked.status, body: await revoked.clone().json() }).toEqual({ status: 404, body: { error: "not_found" } });
    await expect(registry.append(scope, descriptor)).rejects.toThrow("not_found");
    const after = await counts();
    expect(after).toEqual(before);
    expect(before).toEqual([{ attempts: 0, receipts: 0, results: 0 }]);
    const snapshot = await reopened.transaction(org, async state => {
      const saved = state.artifacts.find(row => row.kind === "version_snapshot" && row.modelId === model)!;
      return { content: saved.content, sha256: saved.sha256 };
    });
    expect(snapshot).toEqual({ content, sha256: hash(content) });
    const record = { scope: "synthetic_identity_real_postgresql_canonical_app_request_no_http_listener",
      sourceRevision: process.env.TEST_RENEWABLE_SOURCE_REVISION ?? null, postgres: (await sql`select version()`)[0].version,
      configuredRuntime: [...producers!].map(([id, producer]) => ({ versionId: id, environmentDigest: producer.environmentDigest })),
      selectedEvidence: { path: selectedPath, sha256: hash(read(selectedPath)), source: selected.source,
        executionSourceRevision: selected.executionSourceRevision, publicManifestSha256: hash(read(manifestPath)),
        declarationSha256: hash(read(declarationPath)), historicalVersion: declaration.evidence.historical.version,
        newerVersionExperimentStatus: declaration.evidence.revised.experimentStatus },
      modelSnapshot: { sha256: snapshot.sha256, selectedVersion: selected.version },
      registryAdmission: { error: "model_version_evidence_unavailable", admitted: false },
      eligibility: { ...eligibility, kind: "direct_existing_eligibility_check_not_route_execution" },
      discovery: discoveryBody, observations,
      authorization: { unauthenticated: { status: unauthenticated.status, body: await unauthenticated.json() },
        revokedRunPermission: { status: revoked.status, body: await revoked.json(), stage: "current_project_authorization",
          registryWriteWithRevokedGrant: "not_found" } },
      before, after, publicEvidenceUnchanged: hash(read(selectedPath)) === json(manifestPath).cases.find((r: { id: string }) => r.id === selected.id).sha256,
      limitations: ["Public worked evidence is not an admitted exact-version project result.",
        "Unavailable registry rejects before finance validation or producer execution.",
        "Independent repository reopen is not database restart or restore.",
        "Synthetic server identity verifier; no production login, deployed service, browser or source-rights approval."] };
    if (process.env.TEST_RENEWABLE_OBSERVATION) writeFileSync(process.env.TEST_RENEWABLE_OBSERVATION, JSON.stringify(record, null, 2) + "\n");
  } finally { await Promise.all([repo.close(), reopened.close(), sql.end()]); }
}, 60_000);
