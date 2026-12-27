import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { scopedDomainId } from "../../../apps/api/src/domain-access.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { ECL_ARTIFACT_ROLE, readEclResult, type EclReadPorts } from "../../../apps/api/src/model-results/ecl-readback.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { createRunManifestRepository, type RunManifestServices } from "../../../apps/api/src/run-manifests.js";
import { supportsValuationVersion } from "../../../apps/api/src/valuation-producer.js";
import { bytesDigest, canonical, digest, DOMAIN_VERSION } from "../../schemas/src/domain/common.js";
import { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { buildManifest, OutputReceipt, verifyManifest } from "../../schemas/src/domain/manifests.js";
import { postgresRepository } from "../src/repository.js";

const archiveRoot = new URL("../../../evaluation/results/ecl-retained-result-validation/current-readbacks/", import.meta.url);
const modelVersionId = "ecl-1_0_0";
const definitionId = "model-cecl-ifrs9-ecl-engine";
const presets = [
  { id: "cecl-straight-line-reversion", allowance: "41667", movement: "1667",
    sha256: "7c82cb44a9534293b31dbee677bb6dfed8152188f30a6e1d232e078fa55258fb" },
  { id: "cecl-immediate-reversion", allowance: "35000", movement: "-5000",
    sha256: "ed8ce00d59a96555f79998368eefb4b46af10fe4ba2c6400e79bae518bc79013" },
] as const;

async function load(preset: typeof presets[number]) {
  const file = readFileSync(new URL(`${preset.id}.json`, archiveRoot));
  expect(await bytesDigest(file)).toBe(preset.sha256);
  const archive = JSON.parse(file.toString("utf8"));
  const manifest = await verifyManifest(archive.manifest);
  const receipt = OutputReceipt.parse(archive.receipt);
  const artifact = Buffer.from(archive.artifactContent, "utf8");
  const { output } = JSON.parse(artifact.toString("utf8"));
  const { policy, ...rest } = manifest.body.parameters.input as Record<string, unknown>;
  expect(receipt.artifact).toMatchObject({ sha256: await bytesDigest(artifact), bytes: artifact.length });
  expect(receipt).toMatchObject({ modelVersionId, manifestId: manifest.manifestId });
  expect(output).toEqual(archive.readback.output);
  expect(output).toMatchObject({
    framework: "cecl", currency: "USD", minorDigits: 2, modelVersion: "ecl-1.0.0", stageAllowancesMinor: null,
    accountingPolicyCompliance: "not_established", calibration: "supplied_pd_lgd_not_validated",
    configurationSha256: await bytesDigest(Buffer.from(canonical(manifest.body.parameters.input))),
    allowanceMinor: preset.allowance, bridge: { openingMinor: "40000", closingMinor: preset.allowance,
      residualMinor: "0", movements: { remeasurement: preset.movement } },
  });
  return { manifest, receipt, output, policy, rest };
}

it("verifies both archived CECL configurations and isolates the supplied reversion change", async () => {
  const [historic, revised] = await Promise.all(presets.map(load));
  expect(historic.rest).toEqual(revised.rest);
  expect(historic.policy).toEqual({ discounting: "undiscounted", forecastPeriods: 1,
    historicalLossRate: "0.01", reversion: "straight_line", reversionPeriods: 2 });
  expect(revised.policy).toEqual({ discounting: "undiscounted", forecastPeriods: 1,
    historicalLossRate: "0.01", reversion: "immediate", reversionPeriods: 0 });
  expect(BigInt(revised.output.allowanceMinor) - BigInt(historic.output.allowanceMinor)).toBe(-6667n);
  expect(revised.receipt.artifact.sha256).not.toBe(historic.receipt.artifact.sha256);
  expect(supportsValuationVersion(modelVersionId)).toBe(false);
});

const database = process.env.TEST_ECL_PROJECT_READBACK_URL;
if (database) it("reopens two retained CECL cases through durable project evidence and verifies each allowance receipt", async () => {
  const url = new URL(database);
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_ecl_project_readback_test") {
    throw new Error("Use the dedicated loopback ECL project readback database");
  }
  const org = randomUUID(), operator = randomUUID();
  const scope = { tenantId: org, projectId: "ecl-readback-fixture" };
  const subject = `github|${Number.parseInt(operator.slice(0, 8), 16) + 1}`;
  const principal = { organizationId: org, subject };
  const headers = { Authorization: "Bearer gho_eclfixture" };
  const security: ApiSecurity = {
    mode: "authenticated", identityEnvironment: "dev", audience: scope.projectId,
    async verifyIdentity(request) {
      if (request.headers.get("authorization") !== headers.Authorization) return { active: false };
      const now = Math.floor(Date.now() / 1000);
      return { active: true, credential_type: "user", claims: {
        iss: "https://github.com", sub: subject, aud: scope.projectId, iat: now, exp: now + 60,
      } };
    },
  };
  const sql = postgres(database);
  const writer = postgresRepository(database);
  const reader = postgresRepository(database);
  try {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await sql`insert into organizations (id,name,slug) values (${org},'Synthetic CECL readback',${org})`;
    await sql`insert into users (id,email,display_name,identity_subject)
      values (${operator},${operator + "@example.test"},'Fixture operator',${subject})`;
    await sql`insert into memberships (organization_id,user_id,role) values (${org},${operator},'owner')`;
    await sql`insert into domain_projects (organization_id,id) values (${org},${scope.projectId})`;
    await sql`insert into domain_project_grants (organization_id,project_id,user_id,permissions)
      values (${org},${scope.projectId},${operator},ARRAY['models:read','runs:read','runs:write','evidence:read','evidence:write'])`;

    const app = createApp(reader, org, security);
    const get = (path: string, requestedScope: { tenantId: string; projectId: string } = scope) => {
      if (requestedScope.tenantId !== org) throw new Error("not_found");
      return app.request(`/v1/projects/${encodeURIComponent(requestedScope.projectId)}${path}`, { headers });
    };
    const registry = await get(`/model-registry?definitionId=${definitionId}`);
    expect(registry.status).toBe(200);
    expect(await registry.json()).toMatchObject({
      definitions: [{ id: definitionId, projectAvailability: "planned", activeCapabilities: [] }], versions: [], activations: [],
    });
    expect((await get(`/model-registry/${modelVersionId}`)).status).toBe(404);

    const stored = [];
    for (const preset of presets) {
      const original = await load(preset);
      const policySha256 = await bytesDigest(Buffer.from(canonical(original.policy)));
      // Rebind the wrapper to the disposable project. The source receipt and numerical output are preserved.
      const parameters = { ...original.manifest.body.parameters, scope: "retained_cecl_project_fixture",
        originalReceiptId: original.receipt.id, originalArtifactSha256: original.receipt.artifact.sha256, policySha256 };
      const manifest = await buildManifest({ ...original.manifest.body, scope, parameters,
        policies: [...original.manifest.body.policies, policySha256] });
      const stamp = new Date().toISOString();
      const attempt = { id: `attempt-${preset.id}`, runId: `run-${preset.id}`, manifestId: manifest.manifestId,
        parentAttemptId: null, createdAt: stamp };
      const content = canonical({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
        modelVersionId, output: original.output });
      const bytes = Buffer.from(content);
      const receipt = { id: `receipt-${preset.id}`, scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId,
        modelVersionId, artifact: { id: `artifact-${preset.id}`, sha256: await bytesDigest(bytes), bytes: bytes.length,
          mediaType: "application/json" }, createdAt: stamp };
      const services: RunManifestServices = {
        resolveGrants: resolveProjectGrants,
        checkBindings: (_state, _actor, candidate) => candidate.manifestId === manifest.manifestId,
        async readPermittedArtifact(requestedScope, artifact) {
          if (canonical(requestedScope) !== canonical(scope) || canonical(artifact) !== canonical(receipt.artifact)) {
            throw new Error("fixture_artifact_unavailable");
          }
          return bytes;
        },
      };
      const runs = createRunManifestRepository(writer, principal, services);
      const evidence = createExperimentEvidenceRepository(writer, principal, services);
      await runs.admit(manifest);
      await runs.attempt(attempt);
      await runs.recordOutput(receipt);
      await writer.transaction(org, async state => { state.runOutputArtifacts.push({
        id: scopedDomainId(scope.projectId, receipt.id), organizationId: org, projectId: scope.projectId,
        artifactId: receipt.artifact.id, content, createdAt: new Date(stamp),
      }); });
      const experimentId = `cecl-project-readback-${preset.id}`;
      const criteriaDigest = await evidence.registerPlan({ schemaVersion: DOMAIN_VERSION, id: experimentId, version: "v1",
        scope, manifestId: manifest.manifestId, requiredSuite: false, requiredArtifactRoles: [ECL_ARTIFACT_ROLE],
        criteria: [{ id: "retained-output", metricId: "retained-output", description: "Retained output present",
          operator: "eq", threshold: 1, unit: "outputs" }] });
      const result = await evidence.ingest({ schemaVersion: DOMAIN_VERSION, id: `result-${preset.id}`, experimentId,
        experimentVersion: "v1", scope, manifestId: manifest.manifestId, attemptId: attempt.id, parentAttemptId: null,
        wire: { schemaVersion: "gefi.contracts.v1", runId: attempt.runId, status: "passed", sourceRevision: manifest.body.sourceRevision },
        environmentDigest: manifest.body.environmentDigest, dataVersions: [], configurationDigest: await digest("configuration", parameters),
        criteriaDigest, metrics: [{ id: "retained-output", value: 1, unit: "outputs", denominator: 1, interval: null }],
        artifacts: [{ role: ECL_ARTIFACT_ROLE, receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt: stamp, completedAt: stamp,
        states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
        limitations: ["Synthetic retained-output readback; no new calculation or GF-M81 experiment admission."],
      });
      stored.push({ original, result, receipt, content, policySha256 });
    }

    const durableRuns = createRunManifestRepository(reader, principal, projectEvidenceServices(reader));
    for (const { original, result, receipt, content, policySha256 } of stored) {
      const ports: EclReadPorts = {
        async getResult(projectScope, id) {
          const response = await get(`/evidence/${id}`, projectScope);
          expect(response.status).toBe(200);
          return ExperimentResult.parse(await response.json());
        },
        getRun: (projectScope, runId) => durableRuns.run(projectScope, runId),
        async retrieveArtifact(projectScope, id, role) {
          const entry = ExperimentResult.parse(await ports.getResult(projectScope, id)).artifacts.find(item => item.role === role);
          if (!entry) throw new Error("missing_ecl_receipt");
          const metadata = await get(`/receipts/${entry.receiptId}`, projectScope);
          expect(metadata.status).toBe(200);
          const storedReceipt = OutputReceipt.parse(await metadata.json());
          const response = await get(`/receipts/${entry.receiptId}/artifact`, projectScope);
          expect(response.status).toBe(200);
          expect(response.headers.get("X-Content-SHA256")).toBe(receipt.artifact.sha256);
          const bytes = new Uint8Array(await response.arrayBuffer());
          expect(storedReceipt).toEqual(receipt);
          expect(Buffer.from(bytes).toString("utf8")).toBe(content);
          return { receipt: storedReceipt, bytes };
        },
      };
      const selected = { scope, resultId: result.id, framework: "cecl", modelVersionId } as const;
      const readback = await readEclResult(ports, selected);
      expect(readback).toMatchObject({ framework: "cecl", receiptId: receipt.id, artifactSha256: receipt.artifact.sha256 });
      expect(readback.output).toEqual(original.output);
      const { manifest } = await durableRuns.run(scope, result.wire.runId);
      expect(manifest.body.parameters).toMatchObject({ policySha256, originalArtifactSha256: original.receipt.artifact.sha256 });
      await expect(readEclResult(ports, { ...selected, framework: "ifrs9" })).rejects.toThrow("ecl_framework_mismatch");
    }
    expect(stored[0].policySha256).not.toBe(stored[1].policySha256);
    expect(stored[0].result.configurationDigest).not.toBe(stored[1].result.configurationDigest);
    expect(stored[0].receipt.artifact.sha256).not.toBe(stored[1].receipt.artifact.sha256);
    await sql`delete from domain_project_grants where organization_id=${org} and project_id=${scope.projectId}`;
    expect((await get(`/receipts/${stored[0].receipt.id}/artifact`)).status).toBe(404);
  } finally {
    await Promise.all([reader.close(), writer.close(), sql.end()]);
  }
}, 45_000);
