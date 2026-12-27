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
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { reconcileValuationScenario, scenarioDifferences, type ValuationScenarioPorts } from "../../../apps/api/src/model-results/valuation-scenario-reconciliation.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";

// Reserve #157/#158/#159: one reusable reconciliation of an exact historical
// scenario input with a selected authorized valuation result. Exercised with
// the dispatchable GF-M19 liquidation version (passed, blocked-with-diagnostic
// and failed attempts) because the development, acquisition and lease-buy
// versions are not yet dispatchable on main. The reader is model-agnostic.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e1570000-0000-4000-8000-000000000001";
const owner = "e1570000-0000-4000-8000-000000000002";
const reader = "e1570000-0000-4000-8000-000000000004";
const model = "e1570000-0000-4000-8000-000000000003";
const projectId = "scenario-reconciliation-fixture";
const otherProject = "scenario-reconciliation-unrelated";
const scope = { tenantId: org, projectId };
const versionId = "liquidation-1_0_0";
const base = `/v1/projects/${projectId}/model-registry/${versionId}`;
const ownerToken = "Bearer gho_scenarioOwner";
const subjects: Record<string, string> = { [ownerToken]: "github|15701", reader: "github|15702" };
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
const study = JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies/liquidation-2026-12-04-observed.json"), "utf8"));
const frozen = (id: string) => study.cases.find((entry: { id: string }) => entry.id === id);
const request = (input: unknown) => ({ modelId: model, modelVersion: 1, input, proofRequired: false });
const database = process.env.TEST_SCENARIO_DATABASE_URL;

it("classifies a historical missing term against a recorded zero without equating them", () => {
  const historical = { ...frozen("reference-seniority").input, estateCostsMinor: null };
  expect(scenarioDifferences(historical, frozen("reference-seniority").input)).toEqual([
    { path: "$.estateCostsMinor", kind: "missing_term", historical: null, recorded: "20" }]);
});

// Defined only with a database, so the no-database run collects no skipped test.
if (database) it("reconciles exact historical inputs with selected authorized liquidation results under current rights", async () => {
  const bundlePath = process.env.TEST_SCENARIO_BUNDLE, python = process.env.TEST_SCENARIO_PYTHON;
  if (!bundlePath || !python) throw new Error("TEST_SCENARIO_BUNDLE (GF-M19 admission bundle) and TEST_SCENARIO_PYTHON are required");
  const sql = postgres(database!);
  const repo = postgresRepository(database!);
  try {
    const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python });
    const producer = producers?.get(versionId);
    if (!producer) throw new Error("liquidation producer missing");
    const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
    const security: ApiSecurity = {
      mode: "authenticated", identityEnvironment: "dev", audience: "scenario-test",
      verifyIdentity: async req => {
        const subject = subjects[req.headers.get("authorization") ?? ""];
        return subject ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "scenario-test",
          iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } : { active: false };
      },
    };
    const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    const headers = { Authorization: ownerToken, "Content-Type": "application/json" };
    const run = async (key: string, input: unknown) => (await app.request(`${base}/runs`, {
      method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(request(input)) })).json();

    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Scenario reconciliation','scenario-reconciliation')`;
    await sql`insert into users(id,email,display_name,identity_subject) values
      (${owner},'scenario-owner@example.test','Owner',${subjects[ownerToken]}),
      (${reader},'scenario-reader@example.test','Reader',${subjects.reader})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'), (${org},${reader},'viewer')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${projectId}), (${org},${otherProject})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${projectId},${owner},${permissions}), (${org},${otherProject},${owner},${permissions}),
      (${org},${projectId},${reader},${["models:read", "runs:read", "evidence:read"]})`;
    await repo.transaction(org, async state => {
      const content = '{"fixture":"scenario-reconciliation"}';
      const sha = hash(content), artifact = randomUUID(), stamp = new Date();
      state.models.push({ id: model, organizationId: org, projectId, name: "Scenario reconciliation fixture", version: 1, status: "draft",
        contentHash: sha, createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
        sha256: sha, mediaType: "application/json", createdBy: owner, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });

    const bundle = readFileSync(bundlePath);
    const adoption = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
      method: "POST", headers: { ...headers, "X-Content-SHA256": hash(bundle) }, body: new Uint8Array(bundle) });
    expect({ status: adoption.status, body: await adoption.clone().json() }).toMatchObject({ status: 201, body: { version: { id: versionId } } });
    const admitted = await adoption.json();
    const definitions = validateRegistry(catalogue);
    await createRegistryModelVersions(repo, { organizationId: org, subject: subjects[ownerToken] }, {
      resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
    }).append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId, version: producer.tag,
      engine: producer.engine, configuration: producer.configuration,
      environment: { id: "scenario-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
    const activation = await app.request(`${base}/activations`, { method: "POST", headers: { ...headers, "Idempotency-Key": "scenario-activation" },
      body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId, permittedUse: ["Fixture scenario reconciliation"],
        limitations: ["Synthetic liquidation fixtures only"], reason: "Registered GF-M19 reference evidence" }) });
    expect(activation.status).toBe(201);

    const seniority = frozen("reference-seniority"), unresolved = frozen("unresolved-priority-blocks"), negative = frozen("negative-priority");
    const passed = await run("seniority", seniority.input);
    const blocked = await run("unresolved", unresolved.input);
    const failed = await run("negative", negative.input);
    expect([passed.result.wire.status, blocked.result.wire.status, failed.result.wire.status]).toEqual(["passed", "blocked", "failed"]);

    const portsFor = (subject: string): ValuationScenarioPorts => {
      const principal = { subject, organizationId: org };
      const services = { ...projectEvidenceServices(repo), checkBindings: () => true };
      const runs = createRunManifestRepository(repo, principal, services);
      const evidence = createExperimentEvidenceRepository(repo, principal, services);
      return { getResult: (s, id) => evidence.get(s, id), getRun: (s, runId) => runs.run(s, runId),
        retrieveArtifact: (s, id, role) => evidence.retrieveArtifact(s, id, role) };
    };
    const ports = portsFor(subjects.reader);
    const select = (resultId: string, historicalInput: Record<string, unknown>, modelVersionId = versionId, s = scope) =>
      reconcileValuationScenario(ports, { scope: s, resultId, modelVersionId, historicalInput });

    // Exact historical input against the selected passed result: identical digests, the frozen output.
    const exact = await select(passed.result.id, seniority.input);
    expect(exact).toMatchObject({ status: "passed", modelVersionId: versionId, sourceRevision: producer.sourceRevision,
      engineSha256: producer.engine.sha256, declarationSha256: producer.configuration.sha256,
      input: { match: "exact", differences: [] }, output: { availability: "available", receiptId: passed.receipt.id, value: seniority.observed } });
    expect(exact.input.historicalSha256).toBe(exact.input.recordedSha256);
    expect(exact.input.recordedSha256).toBe(seniority.observed.configurationSha256 ?? exact.input.recordedSha256);

    // A historical scenario with a missing term, an extra asset and a changed recovery is reported term by term.
    const historical = structuredClone(seniority.input);
    historical.estateCostsMinor = null;
    historical.assets[0].recoveryPpm = 0;
    historical.assets.push({ ...historical.assets[0], id: "historical-only" });
    const differs = await select(passed.result.id, historical);
    expect(differs.input.match).toBe("differs");
    expect(differs.input.historicalSha256).not.toBe(differs.input.recordedSha256);
    expect(differs.input.differences).toEqual(expect.arrayContaining([
      { path: "$.estateCostsMinor", kind: "missing_term", historical: null, recorded: seniority.input.estateCostsMinor },
      { path: "$.assets[0].recoveryPpm", kind: "value", historical: 0, recorded: seniority.input.assets[0].recoveryPpm },
      { path: `$.assets[${seniority.input.assets.length}]`, kind: "absent_in_result", historical: historical.assets.at(-1), recorded: undefined },
    ]));
    // The selected result's output is unchanged by a differing historical scenario.
    expect(differs.output).toEqual(exact.output);

    // Blocked: a diagnostic, not a valuation. Failed: unavailable output, never zero.
    expect(await select(blocked.result.id, unresolved.input)).toMatchObject({ status: "blocked", reason: "blocked_unresolved_priorities",
      input: { match: "exact" }, output: { availability: "diagnostic", receiptId: blocked.receipt.id, value: unresolved.observed } });
    expect(await select(failed.result.id, negative.input)).toMatchObject({ status: "failed", reason: negative.observed.errorCode,
      input: { match: "exact" }, output: { availability: "unavailable", receiptId: null, artifactSha256: null, value: null } });

    // A result is only read as its own reviewed version; an unknown version has no declaration.
    await expect(select(passed.result.id, seniority.input, "real-options-1_0_0")).rejects.toThrow("valuation_scenario_model_identity");
    await expect(select(passed.result.id, seniority.input, "unknown-model-1_0_0")).rejects.toThrow("valuation_scenario_declaration_unavailable");
    // Rights are current on every read: another project, a removed evidence right and a deleted grant all refuse.
    await expect(select(passed.result.id, seniority.input, versionId, { tenantId: org, projectId: otherProject })).rejects.toThrow();
    await sql`update domain_project_grants set permissions=ARRAY['models:read','runs:read'] where organization_id=${org} and project_id=${projectId} and user_id=${reader}`;
    await expect(select(passed.result.id, seniority.input)).rejects.toThrow();
    await sql`delete from domain_project_grants where organization_id=${org} and project_id=${projectId} and user_id=${reader}`;
    await expect(select(passed.result.id, seniority.input)).rejects.toThrow();
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${projectId},${reader},${["models:read", "runs:read", "evidence:read"]})`;
    expect(await select(passed.result.id, seniority.input)).toEqual(exact);
  } finally {
    await Promise.all([repo.close(), sql.end()]);
  }
}, 60_000);
