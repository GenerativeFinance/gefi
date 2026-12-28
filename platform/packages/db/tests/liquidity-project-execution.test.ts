import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { scopedDomainId } from "../../../apps/api/src/domain-access.js";
import { createApp } from "../../../apps/api/src/index.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { bytesDigest, DOMAIN_VERSION } from "../../schemas/src/domain/common.js";
import { ModelVersion } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";

const platform = new URL("../../../", import.meta.url);
const bytes = (path: string) => readFileSync(new URL(path, platform));
const declarationFile = "services/quant-engine/declarations/liquidity-stress-1.0.0.json";
const declaration = JSON.parse(bytes(declarationFile).toString("utf8"));
const definitionId = "model-liquidity-stress-engine";
const versionId = "liquidity-stress-1_0_0";
const fixtures = JSON.parse(bytes(declaration.evidence.referenceInput).toString("utf8")) as {
  cases: { id: string; input: Record<string, unknown> }[];
};
const selections = ["leap_ladder", "adverse"].map(id => {
  const scenario = fixtures.cases.find(item => item.id === id);
  if (!scenario) throw new Error(`Missing retained liquidity fixture ${id}`);
  return scenario;
});

it("binds the liquidity producer and scenario fixtures while preserving both archived study outcomes", async () => {
  const { producer, evidence } = declaration;
  expect(declaration).toMatchObject({ experimentId: "GF-M07", modelDefinitionId: definitionId,
    producer: { modelVersionId: versionId, version: "liquidity-stress-1.0.0" } });
  expect(await bytesDigest(bytes(producer.path))).toBe(producer.sha256);
  expect(await bytesDigest(bytes(evidence.referenceInput))).toBe(evidence.referenceInputSha256);
  const observations = bytes(evidence.referenceObservations);
  expect(await bytesDigest(observations)).toBe(evidence.referenceObservationsSha256);
  const results = JSON.parse(observations.toString("utf8")).cases as {
    id: string; observed: { scenario: unknown; closingFreeMinor: string };
  }[];
  expect(selections.map(({ id, input }) => {
    const row = results.find(candidate => candidate.id === id)?.observed;
    expect(row?.scenario).toEqual(input.scenario);
    return row?.closingFreeMinor;
  })).toEqual(["10", "5"]);
  for (const [stage, status, pin] of [
    ["development", "passed", "1a4789628f0b9146a851804680ae1a6306fe9296cccafb57de3e39ccf6ce52c0"],
    ["final", "inconclusive", "8bd311da06d89e9d1f9f8f02dbf45d9b4c9e79289fdb64a7e7b2a17746b23d81"],
  ]) {
    const report = bytes(`evaluation/results/gfm07-liquidity-early-warning/${stage}-attempt-1.json`);
    expect(await bytesDigest(report)).toBe(pin);
    expect(JSON.parse(report.toString("utf8"))).toMatchObject({
      experimentId: "GF-M07", stage, contract: { states: { computation: status } },
    });
  }
});

const database = process.env.TEST_LIQUIDITY_PROJECT_EXECUTION_URL;
if (database) it("refuses new liquidity attempts with a current project snapshot through the configured valuation API", async () => {
  const url = new URL(database);
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_liquidity_project_execution_test") {
    throw new Error("Use the dedicated loopback liquidity project execution database");
  }
  const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_LIQUIDITY_PYTHON });
  expect(producers?.has("liquidation-1_0_0")).toBe(true);

  const org = randomUUID(), owner = randomUUID(), model = randomUUID();
  const project = "liquidity-execution-fixture";
  const subject = `github|${Number.parseInt(owner.slice(0, 8), 16) + 1}`;
  const headers = { Authorization: "Bearer gho_liquidityfixture", "Content-Type": "application/json" };
  const security: ApiSecurity = {
    mode: "authenticated", identityEnvironment: "dev", audience: project,
    async verifyIdentity(request) {
      if (request.headers.get("authorization") !== headers.Authorization) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: project, iat: now, exp: now + 60 } };
    },
  };
  const sql = postgres(database);
  const repo = postgresRepository(database);
  try {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations (id,name,slug) values (${org},'Synthetic liquidity fixture',${org})`;
    await sql`insert into users (id,email,display_name,identity_subject)
      values (${owner},${owner + "@example.test"},'Fixture operator',${subject})`;
    await sql`insert into memberships (organization_id,user_id,role) values (${org},${owner},'owner')`;
    await sql`insert into domain_projects (organization_id,id) values (${org},${project})`;
    await sql`insert into domain_project_grants (organization_id,project_id,user_id,permissions)
      values (${org},${project},${owner},ARRAY['models:read','runs:read','runs:write','evidence:read'])`;

    const content = JSON.stringify({ inputSha256: declaration.evidence.referenceInputSha256, selections });
    const sha256 = await bytesDigest(Buffer.from(content));
    const snapshot = randomUUID();
    const stamp = new Date();
    await repo.transaction(org, async state => {
      state.models.push({ id: model, organizationId: org, projectId: project, name: "Synthetic liquidity model", version: 1,
        status: "draft", contentHash: sha256, createdAt: stamp, updatedAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha256,
        artifactUri: `/v1/artifacts/${snapshot}`, createdAt: stamp });
      state.artifacts.push({ id: snapshot, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot",
        content, sha256, mediaType: "application/json", createdBy: owner, createdAt: stamp });
    });
    const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, producers);
    const base = `/v1/projects/${project}/model-registry`;
    expect(await (await app.request(`${base}?definitionId=${definitionId}`, { headers })).json()).toMatchObject({
      definitions: [{ id: definitionId, projectAvailability: "planned", activeCapabilities: [] }], versions: [], activations: [],
    });
    expect((await app.request(`${base}/${versionId}`, { headers })).status).toBe(404);

    // The version runs in projects since GF-M07's registered experiment, but only after a project admits the evidence and activates it.
    // This project has the right version in its registry, and neither of those.
    const identity = async (id: string, path: string, mediaType: string) => {
      const file = bytes(path);
      return { id, mediaType, bytes: file.length, sha256: await bytesDigest(file) };
    };
    const version = ModelVersion.parse({
      schemaVersion: DOMAIN_VERSION, id: versionId, definitionId, version: declaration.producer.version,
      engine: await identity("gefi_quant-liquidity_stress", declaration.producer.path, "text/x-python"),
      configuration: await identity(`${versionId}-declaration`, declarationFile, "application/json"),
      environment: { id: "fixture-environment", bytes: 0, sha256: await bytesDigest(Buffer.alloc(0)), mediaType: "application/json" },
      acceptedEvidenceIds: ["fixture-unadmitted"], capabilities: ["deterministic"],
    });
    await repo.transaction(org, async state => {
      state.registryModelVersions.push({ id: scopedDomainId(project, versionId), organizationId: org, projectId: project,
        definitionId, versionTag: version.version, body: version, createdAt: stamp });
    });
    const registry = `${base}/${versionId}`;
    const detail = await app.request(registry, { headers });
    expect(detail.status).toBe(200);
    const view = await detail.json();
    expect(view).toMatchObject({ version: { id: versionId }, evidenceStatus: "unavailable", activations: [] });
    expect(view.execution).toEqual({ status: "blocked", reason: "valuation_activation_unavailable" });
    expect(await (await app.request(`${registry}?definitionId=${definitionId}&capability=deterministic`, { headers })).json())
      .toMatchObject({ status: "blocked", reason: "model_not_implemented", execution: { reason: "valuation_activation_unavailable" } });

    const run = (key: string, input: Record<string, unknown>, extra = {}) => app.request(`${registry}/runs`, {
      method: "POST", headers: { ...headers, "Idempotency-Key": key },
      body: JSON.stringify({ modelId: model, modelVersion: 1, input, proofRequired: false, ...extra }),
    });
    for (const { id, input } of selections) {
      const response = await run(id, input);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "valuation_activation_unavailable" });
    }
    const stale = await run("stale-model-snapshot", selections[0].input, { modelVersion: 2 });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: "valuation_model_revision_changed" });
    const dataset = await run("provider-snapshot-selector", selections[1].input, { datasetSnapshotId: "synthetic-provider-snapshot" });
    expect(dataset.status).toBe(400);
    expect(await dataset.json()).toEqual({ error: "invalid_valuation_request" });

    await repo.transaction(org, async state => {
      expect(state.runManifests).toHaveLength(0);
      expect(state.runAttempts).toHaveLength(0);
      expect(state.runOutputs).toHaveLength(0);
      expect(state.experimentResults).toHaveLength(0);
      expect(state.artifacts).toMatchObject([{ id: snapshot, sha256, content }]);
      expect(state.artifacts).toHaveLength(1);
    });
  } finally {
    await Promise.all([repo.close(), sql.end()]);
  }
}, 30_000);
