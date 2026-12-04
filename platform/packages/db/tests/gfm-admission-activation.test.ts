import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../../apps/api/src/index.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { projectAdmission, verifyAdmissionBundle, type AdmissionBundle } from "../../../ci/gfm-admission-bundle.mts";
import { admitRunwayVersion } from "./runway-activation-fixture.js";

/**
 * The actual GF-M38 admission exported by the financial tier (gfm-admissions/GF-M38.json at the
 * revision it names) is imported into a project and activated through the #416 routes. A version
 * whose identity differs from the evidence is refused, and the experiment result alone grants nothing.
 */
const url = process.env.TEST_GFM_DATABASE_URL;
const org = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";
const owner = "c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2";
const project = "runway-planning";
const other = "runway-elsewhere";
const definitionId = "model-startup-runway-tracker";
const headers = { authorization: "Bearer gho_gfmowner", "content-type": "application/json" };
const security: ApiSecurity = {
  mode: "authenticated", audience: "gfm-fixture",
  verifyIdentity: async request => {
    if (request.headers.get("authorization") !== headers.authorization) return { active: false };
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: "github|3801", aud: "gfm-fixture", iat, exp: iat + 60 } };
  },
};
const bundle = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/gfm-admission-GF-M38.json", import.meta.url)), "utf8")) as AdmissionBundle;

describe.runIf(url)("the financial tier's GF-M38 admission activates runway-1.0.0 in one project", () => {
  const sql = postgres(url!);
  let repository: ReturnType<typeof import("../src/repository.js").postgresRepository>;
  let app: ReturnType<typeof createApp>;
  const principal = { organizationId: org, subject: "github|3801" };
  const scope = { tenantId: org, projectId: project };
  const registry = `/v1/projects/${project}/model-registry`;
  const activate = (versionId: string, key: string, body: Record<string, unknown>) => app.request(`${registry}/${versionId}/activations`,
    { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) });
  const ask = { capability: "deterministic", experimentResultId: bundle.result.id,
    permittedUse: ["Deterministic runway projection for this project's planning"],
    limitations: ["GF-M38 reference agreement on the public runway study only; not an empirical forecast evaluation"],
    reason: "GF-M38 passed in the financial tier against runway-1.0.0" };
  let versions: ReturnType<typeof createRegistryModelVersions>;
  const version = (overrides: Record<string, unknown> = {}) => ({
    schemaVersion: "gefi.domain.v1", id: bundle.producer.modelVersionId, definitionId, version: bundle.producer.version,
    capabilities: ["deterministic"], engine: bundle.producer.engine,
    configuration: { id: `${bundle.experimentId}-${bundle.experimentVersion}-protocol`,
      sha256: (bundle.manifest.body.parameters as { protocolSha256: string }).protocolSha256, bytes: 0, mediaType: "application/json" },
    environment: { id: "financial-tier-environment", sha256: bundle.environment.digest, bytes: 0, mediaType: "application/json" },
    acceptedEvidenceIds: [bundle.result.id], ...overrides,
  });

  beforeAll(async () => {
    const { postgresRepository } = await import("../src/repository.js");
    repository = postgresRepository(url!);
    app = createApp(repository, org, security);
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations(id,name,slug) values (${org},'GF-M38 fixture','gfm-fixture')`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${owner},'gfm@example.test','GF-M38 owner','github|3801')`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project}), (${org},${other})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${owner},ARRAY['runs:read','runs:write','models:read','models:write','models:activate','evidence:read','evidence:write','evidence:publish']),
      (${org},${other},${owner},ARRAY['runs:read','models:read','evidence:read'])`;

    // Import: verify the bundle, then re-record it in this project's scope with every content identity kept.
    const admission = await projectAdmission(bundle, scope);
    const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => admission.report };
    const runs = createRunManifestRepository(repository, principal, services);
    const evidence = createExperimentEvidenceRepository(repository, principal, services);
    await runs.admit(admission.manifest);
    await runs.attempt(admission.attempt);
    await runs.recordOutput(admission.receipt);
    await evidence.registerPlan(admission.plan);
    await evidence.ingest(admission.result);
    versions = createRegistryModelVersions(repository, principal, {
      resolveGrants: resolveProjectGrants, resolveDefinition: id => validateRegistry(catalogue).find(item => item.id === id),
      approveImplementation: () => false,
    });
  }, 30_000);
  afterAll(async () => { await Promise.all([sql.end(), repository?.close()]); });

  it("verifies the exported bundle and keeps every content identity on import", async () => {
    await verifyAdmissionBundle(bundle);
    expect(bundle).toMatchObject({ experimentId: "GF-M38", status: "passed",
      producer: { modelVersionId: "runway-1_0_0", version: "runway-1.0.0", module: "gefi_quant.runway", entry: "gefi_quant.runway.plan_runway" },
      coverage: { evidenceState: "experiment_passed", availability: { catalogue: "planned", effective: "unavailable", reason: "model_not_activated" } } });
    const admission = await projectAdmission(bundle, scope);
    expect(admission.manifest.manifestId).not.toBe(bundle.manifest.manifestId);
    expect({ ...admission.manifest.body, scope: bundle.manifest.body.scope }).toEqual(bundle.manifest.body);
    expect(admission.result.configurationDigest).toBe(bundle.result.configurationDigest);
    expect(admission.receipt.artifact).toEqual(bundle.receipt.artifact);
  });

  it("admits only the version the evidence names, then activates it through the #416 policy", async () => {
    // The experiment result alone grants nothing: no version yet, catalogue still planned.
    const before = await (await app.request(`${registry}?definitionId=${definitionId}`, { headers })).json();
    expect(before.definitions).toEqual([expect.objectContaining({ id: definitionId, availability: "planned", projectAvailability: "planned", activeCapabilities: [] })]);
    expect(before.versions).toEqual([]);

    // A version that differs from the evidence's producer identity cannot cite it.
    await expect(versions.append(scope, version({ id: "runway-1_0_1", version: "runway-1.0.1" }))).rejects.toThrow("model_version_evidence_unavailable");
    await expect(versions.append(scope, version({ engine: { ...bundle.producer.engine, sha256: "0".repeat(64) } })))
      .rejects.toThrow("model_version_evidence_unavailable");
    await expect(versions.append(scope, version({ environment: { id: "other", sha256: "e".repeat(64), bytes: 0, mediaType: "application/json" } })))
      .rejects.toThrow("model_version_evidence_unavailable");
    await versions.append(scope, version());
    // A second version, runway-1.0.1, admitted with its own evidence.
    const otherVersion = await admitRunwayVersion(repository, principal, project,
      { sourceRevision: bundle.source.revision, environmentDigest: bundle.environment.digest },
      { versionId: "runway-1_0_1", tag: "runway-1.0.1", planVersion: "fixture-v1" });

    const capability = `${registry}/runway-1_0_0?definitionId=${definitionId}&capability=deterministic`;
    expect(await (await app.request(capability, { headers })).json()).toEqual({ status: "blocked", reason: "model_not_implemented", catalogueAvailability: "planned" });

    // Evidence bound to a different version is refused in both directions.
    const crossed = await activate("runway-1_0_1", "crossed", ask);
    expect({ status: crossed.status, body: await crossed.json() }).toEqual({ status: 409,
      body: { error: "activation_evidence_rejected", reason: "evidence_not_admitted_with_version" } });
    const reversed = await activate("runway-1_0_0", "reversed", { ...ask, experimentResultId: otherVersion.resultId });
    expect({ status: reversed.status, body: await reversed.json() }).toEqual({ status: 409,
      body: { error: "activation_evidence_rejected", reason: "evidence_not_admitted_with_version" } });

    const created = await activate("runway-1_0_0", "gf-m38-financial-tier", ask);
    expect(created.status).toBe(201);
    const activation = await created.json();
    const parameters = bundle.manifest.body.parameters as { protocolSha256: string };
    expect(activation).toMatchObject({ capability: "deterministic", status: "active", reason: null, record: {
      definitionId, experimentId: "GF-M38", experimentVersion: "v1", capability: "deterministic",
      modelVersion: { id: "runway-1_0_0", version: "runway-1.0.0", engine: bundle.producer.engine,
        configuration: { sha256: parameters.protocolSha256 }, environment: { sha256: bundle.environment.digest } },
      source: { sourceRevision: bundle.source.revision, sourceDigest: bundle.source.digest, environmentDigest: bundle.environment.digest },
      resultId: bundle.result.id, inputDigest: bundle.result.configurationDigest, criteriaDigest: bundle.criteriaDigest,
      outputs: [{ role: "gfm-experiment-report", sha256: bundle.report.sha256, bytes: bundle.report.bytes, mediaType: "application/json" }],
      proof: { capability: "unsupported" } } });
    expect(activation.record.outcome.metrics).toEqual(bundle.result.metrics);
    expect(await (await app.request(capability, { headers })).json()).toMatchObject({ status: "available", versionId: "runway-1_0_0",
      activationId: activation.activationId, catalogueAvailability: "planned" });

    // Project authorization stays in this project; the shared catalogue and the other project are unchanged.
    const after = await (await app.request(`${registry}?definitionId=${definitionId}`, { headers })).json();
    expect(after.definitions).toEqual([expect.objectContaining({ availability: "planned", projectAvailability: "implemented", activeCapabilities: ["deterministic"] })]);
    const elsewhere = await (await app.request(`/v1/projects/${other}/model-registry?definitionId=${definitionId}`, { headers })).json();
    expect(elsewhere).toMatchObject({ versions: [], activations: [] });
    expect(elsewhere.definitions).toEqual([expect.objectContaining({ availability: "planned", projectAvailability: "planned", activeCapabilities: [] })]);
    expect((await app.request(`/v1/projects/${other}/model-registry/runway-1_0_0`, { headers })).status).toBe(404);
  }, 30_000);
});
