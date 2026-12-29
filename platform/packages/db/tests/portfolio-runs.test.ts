import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { supportsValuationVersion, valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";

// GF-M02 (#115): the project result path for the portfolio optimiser before a project has activated it.
// The valuation route has a portfolio entry since its experiment passed (#2235). An entry in the code is no
// permission: in a project that has not adopted the evidence and activated the version, discovery shows no
// project capability, other models' admitted evidence cannot authorize a portfolio version, and run requests
// (feasible or infeasible inputs, owner or reader) create no attempt, manifest or receipt.
// registered-model-runs.test.ts covers the runs after activation.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e4020000-0000-4000-8000-000000000001";
const owner = "e4020000-0000-4000-8000-000000000002";
const viewer = "e4020000-0000-4000-8000-000000000003";
const model = "e4020000-0000-4000-8000-000000000004";
const projectId = "portfolio-path-fixture";
const scope = { tenantId: org, projectId };
const versionId = "portfolio-optimiser-1_0_0";
const definitionId = "model-portfolio-optimiser";
const tokens = { owner: "Bearer gho_portfolioOwner", viewer: "Bearer gho_portfolioViewer" } as const;
const subjects = { owner: "github|8402", viewer: "github|8403" } as const;
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const declaration = readFileSync(join(root, "services/quant-engine/declarations/portfolio-optimiser-1.0.0.json"));
const fixture = JSON.parse(readFileSync(join(root, "evaluation/fixtures/gfm02-result-readback-v1.json"), "utf8"));
const input = (id: string) => fixture.cases.find((c: { id: string }) => c.id === id).input;
const database = process.env.TEST_PORTFOLIO_DATABASE_URL;

it("pins the portfolio declaration, whose entry in the valuation route activates nothing", () => {
  expect(hash(declaration)).toBe("a2a8ce4a69d68be76dff768f99252f3e0e04e382a226d99f5a7a00d0c9b33466");
  expect(fixture.producer).toBe("portfolio-optimiser-1.0.0");
  expect(supportsValuationVersion(versionId)).toBe(true);
  const definition = validateRegistry(catalogue).find(row => row.id === definitionId)!;
  expect({ availability: definition.availability, capabilities: definition.capabilities, experimentId: definition.experimentId })
    .toEqual({ availability: "planned", capabilities: [], experimentId: "GF-M02" });
  expect(["analytic", "infeasible"].map(id => typeof input(id))).toEqual(["object", "object"]);
});

it.runIf(database)("the project route exposes no portfolio execution without an activation and writes nothing", async () => {
  const sql = postgres(database!);
  const repo = postgresRepository(database!);
  try {
    const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_PORTFOLIO_PYTHON });
    // The refusals below are only worth something when the service could run the version.
    expect(producers?.has(versionId)).toBe(true);
    const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
    const security: ApiSecurity = {
      mode: "authenticated", identityEnvironment: "dev", audience: "portfolio-test",
      verifyIdentity: async request => {
        const who = (Object.keys(tokens) as (keyof typeof tokens)[]).find(k => tokens[k] === request.headers.get("authorization"));
        return who ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subjects[who], aud: "portfolio-test",
          iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } : { active: false };
      },
    };
    const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    const headers = (who: keyof typeof tokens) => ({ Authorization: tokens[who], "Content-Type": "application/json" });
    const base = `/v1/projects/${projectId}/model-registry`;
    const run = (who: keyof typeof tokens, key: string, body: unknown) => app.request(`${base}/${versionId}/runs`, {
      method: "POST", headers: { ...headers(who), "Idempotency-Key": key }, body: JSON.stringify(body) });
    const counts = async () => (await sql`select
      (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
      (select count(*)::int from domain_run_manifests where organization_id=${org}) as manifests,
      (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`)[0];

    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Portfolio path','portfolio-path')`;
    await sql`insert into users(id,email,display_name,identity_subject) values
      (${owner},'portfolio-owner@example.test','Owner',${subjects.owner}), (${viewer},'portfolio-viewer@example.test','Viewer',${subjects.viewer})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'), (${org},${viewer},'viewer')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${projectId})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${projectId},${owner},${permissions}), (${org},${projectId},${viewer},ARRAY['models:read','runs:read'])`;
    await repo.transaction(org, async state => {
      const content = '{"fixture":"portfolio"}';
      const sha = hash(content);
      const artifact = randomUUID();
      const stamp = new Date();
      state.models.push({ id: model, organizationId: org, projectId, name: "Portfolio fixture", version: 1, status: "draft",
        contentHash: sha, createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
        sha256: sha, mediaType: "application/json", createdBy: owner, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });

    // Discovery: the catalogue definition is planned and the project has no portfolio capability.
    const listing = await app.request(`${base}?definitionId=${definitionId}`, { headers: headers("owner") });
    expect(listing.status).toBe(200);
    expect(await listing.json()).toMatchObject({ versions: [], activations: [],
      definitions: [{ id: definitionId, experimentId: "GF-M02", availability: "planned", projectAvailability: "planned", activeCapabilities: [] }] });
    expect((await app.request(`${base}/${versionId}`, { headers: headers("owner") })).status).toBe(404);

    // Admitted, passed evidence of another model (GF-M38) cannot authorize a portfolio version.
    const bundle = readFileSync(join(root, "ci/fixtures/gfm-admission-GF-M38.json"));
    const adoption = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
      method: "POST", headers: { ...headers("owner"), "X-Content-SHA256": hash(bundle) }, body: new Uint8Array(bundle) });
    expect(adoption.status).toBe(201);
    const admitted = await adoption.json();
    const registry = createRegistryModelVersions(repo, { organizationId: org, subject: subjects.owner }, {
      resolveGrants: resolveProjectGrants, resolveDefinition: id => validateRegistry(catalogue).find(row => row.id === id),
      approveImplementation: () => false });
    await expect(registry.append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId, version: "portfolio-optimiser-1.0.0",
      engine: { id: "gefi_quant-portfolio_optimiser", sha256: "0".repeat(64), bytes: 1, mediaType: "text/x-python" },
      configuration: { id: `${versionId}-declaration`, sha256: hash(declaration), bytes: declaration.length, mediaType: "application/json" },
      environment: { id: "portfolio-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] })).rejects.toThrow("model_version_evidence_unavailable");
    const afterAdmission = await counts();

    // Run requests: feasible and infeasible inputs, owner and reader, ordinary and proof-required.
    const request = (id: string, proofRequired = false) => ({ modelId: model, modelVersion: 1, input: input(id), proofRequired });
    const statuses = {
      ownerAnalytic: (await run("owner", "analytic", request("analytic"))).status,
      ownerInfeasible: (await run("owner", "infeasible", request("infeasible"))).status,
      ownerProof: (await run("owner", "proof", request("analytic", true))).status,
      viewerAnalytic: (await run("viewer", "viewer", request("analytic"))).status,
      anonymous: (await app.request(`${base}/${versionId}/runs`, { method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "anon" }, body: JSON.stringify(request("analytic")) })).status,
    };
    expect(statuses).toEqual({ ownerAnalytic: 404, ownerInfeasible: 404, ownerProof: 404, viewerAnalytic: 403, anonymous: 401 });
    expect(await counts()).toEqual(afterAdmission);
    expect((await app.request(`${base}?definitionId=${definitionId}`, { headers: headers("viewer") })).status).toBe(200);
  } finally {
    await Promise.all([repo.close(), sql.end()]);
  }
}, 60_000);
