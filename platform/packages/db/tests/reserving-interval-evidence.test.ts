import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { digest } from "../../schemas/src/domain/common.js";
import { ExperimentPlan, ExperimentResult, evaluate } from "../../schemas/src/domain/evidence.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json";
import { buildManifest } from "../../schemas/src/domain/manifests.js";
import { CONTRACT_VERSION } from "../../schemas/src/service-contracts.js";
import { postgresRepository } from "../src/repository.js";

const database = process.env.TEST_RESERVING_EVIDENCE_URL;
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const platform = fileURLToPath(new URL("../../../", import.meta.url));
const definition = catalogue.find(item => item.experimentId === "GF-M92")!;
const study = "gfm92-truncation-intervals";
const protocolId = study + "-v1";
const read = (path: string) => readFileSync(join(platform, path));
const version = "reserving-intervals-1.0.0";
const modelVersionId = version.replaceAll(".", "_");
const role = "registered-synthetic-method-evaluation";
const jsonIdentity = (id: string, bytes: Uint8Array) =>
  ({ id, bytes: bytes.byteLength, sha256: sha256(bytes), mediaType: "application/json" });

describe("Supplemental GF-M92 project evidence", () => {
  it("retains the two measured outcomes under the original protocol", () => {
    const protocolBytes = read(`evaluation/protocols/${protocolId}.json`);
    const protocol = JSON.parse(protocolBytes.toString("utf8"));
    const protocolSha256 = sha256(protocolBytes);
    for (const [stage, observations] of [["development", 24], ["final", 84]] as const) {
      const attempt = JSON.parse(read(`evaluation/results/${study}/${stage}-attempt-1.json`).toString("utf8"));
      expect(attempt).toMatchObject({ stage, status: "failed", integrity: true, protocolSha256 });
      expect(attempt.observations).toHaveLength(observations);
      expect(attempt.sparseStress).toHaveLength(6);
      for (const row of attempt.sparseStress)
        expect(row).toMatchObject({ covered: null, unavailableReason: "insufficient_resolved_cohorts" });
    }
    expect(protocol.interval).toMatchObject({ nominalCoverage: "0.90", tailAssumptions: ["1", "1.05"] });
  });

  // Live project authorization needs a separately provisioned loopback database.
  if (database) it("serves the exact failed replay with its candidate version under live project authorization", async () => {
    const url = new URL(database!);
    if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_reserving_evidence_test") {
      throw new Error("Use an isolated loopback reserving evidence database");
    }
    const protocolBytes = read(`evaluation/protocols/${protocolId}.json`);
    const protocol = JSON.parse(protocolBytes.toString("utf8"));
    const finalArchive = read(`evaluation/results/${study}/final-attempt-1.json`);
    const developmentArchive = read(`evaluation/results/${study}/development-attempt-1.json`);
    const scratch = mkdtempSync(join(tmpdir(), "gefi-reserving-evidence-"));
    const replayPath = join(scratch, "final.json");
    let replayBytes: Buffer;
    const startedAt = new Date().toISOString();
    try {
      execFileSync(process.env.TEST_RESERVING_PYTHON ?? "python3", [
        "evaluation/reserving_interval_experiment.py", "--stage", "final", "--out", replayPath,
      ], {
        cwd: platform, timeout: 15_000,
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: join(platform, "services/quant-engine") },
      });
      replayBytes = readFileSync(replayPath);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    const completedAt = new Date().toISOString();
    const replay = JSON.parse(replayBytes.toString("utf8"));
    const observations = ({ sourceRevision, durationSeconds, environment, ...report }: typeof replay) => report;
    expect(observations(replay)).toEqual(observations(JSON.parse(finalArchive.toString("utf8"))));
    expect(replay).toMatchObject({ stage: "final", status: "failed", integrity: true, protocolSha256: sha256(protocolBytes) });
    expect(replay.observations).toHaveLength(84);
    expect(replay.sparseStress).toHaveLength(6);

    const org = randomUUID();
    const user = randomUUID();
    const model = randomUUID();
    const scope = { tenantId: org, projectId: "synthetic-reserving-study" };
    const principal = { subject: `github|${Number.parseInt(user.slice(0, 8), 16) + 1}`, organizationId: org };
    const repo = postgresRepository(database!);
    const sql = postgres(database!);
    try {
      await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
      await sql`insert into organizations (id, name, slug) values (${org}, 'Synthetic reserving fixture', ${org})`;
      await sql`insert into users (id, email, display_name, identity_subject)
        values (${user}, ${user + "@example.test"}, 'Fixture operator', ${principal.subject})`;
      await sql`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
      await sql`insert into domain_projects (organization_id, id) values (${org}, ${scope.projectId}), (${org}, 'other-project')`;
      const permissions = ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish", "models:read", "models:write"];
      await sql`insert into domain_project_grants (organization_id, project_id, user_id, permissions)
        values (${org}, ${scope.projectId}, ${user}, ${permissions}), (${org}, 'other-project', ${user}, ${permissions})`;
      await sql`insert into models (id, organization_id, project_id, name)
        values (${model}, ${org}, ${scope.projectId}, 'Synthetic reserve interval candidate')`;
      const artifact = jsonIdentity(randomUUID(), replayBytes);
      await sql`insert into artifacts (id, organization_id, model_id, kind, model_version, content, sha256, media_type, created_by)
        values (${artifact.id}, ${org}, ${model}, 'export', 1, ${replayBytes.toString("utf8")},
          ${artifact.sha256}, ${artifact.mediaType}, ${principal.subject})`;

      const configuration = jsonIdentity(protocolId, protocolBytes);
      const producerBytes = read("services/quant-engine/gefi_quant/reserving_intervals.py");
      const engine = { id: "reserving-intervals-producer", mediaType: "text/x-python", bytes: producerBytes.length, sha256: sha256(producerBytes) };
      const environmentDigest = await digest("environment", replay.environment);
      const parameters = {
        producer: { version }, pointProducer: protocol.pointProducer, population: protocol.scope,
        syntheticPopulationSha256: replay.syntheticPopulationSha256, protocolSha256: configuration.sha256,
        originalDevelopmentSha256: sha256(developmentArchive), originalFinalSha256: sha256(finalArchive),
      };
      const manifest = await buildManifest({
        schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: definition.id, modelVersionId,
        sourceRevision: replay.sourceRevision,
        sourceDigest: sha256(execFileSync("git", ["ls-tree", "-r", replay.sourceRevision], { cwd: platform, maxBuffer: 64 * 1024 * 1024 })),
        environmentDigest, engine, datasets: [], transforms: [], parameters, numericalSemanticsId: protocolId,
        policies: [await digest("policy", { scope: "synthetic-research-fixture" })],
        ceilings: { cpuSeconds: 15, wallSeconds: 15, memoryBytes: 268435456, artifactBytes: 131072, gpuCount: 0, spendingMicros: "0" },
        requestedAssurance: "none",
      });
      const project = projectEvidenceServices(repo);
      const services = { ...project, checkBindings: (_state: unknown, _principal: unknown, candidate: typeof manifest) =>
        candidate.manifestId === manifest.manifestId };
      const runs = createRunManifestRepository(repo, principal, services);
      const evidence = createExperimentEvidenceRepository(repo, principal, services);
      const attempt = { id: "interval-final-replay", runId: "interval-study-replay", parentAttemptId: null,
        manifestId: manifest.manifestId, createdAt: startedAt };
      const receipt = { id: "interval-final-replay-report", scope, runId: attempt.runId,
        manifestId: manifest.manifestId, attemptId: attempt.id, modelVersionId, artifact, createdAt: completedAt };
      const cells = protocol.methods.flatMap((method: string) => protocol.split.maturities.map((age: number) => ({
        id: `${method}-${age}`, observation: replay.summary[method][age],
      })));
      const metric = (id: string, value: number, unit: string, denominator: number | null = null) =>
        ({ id, value, unit, denominator, interval: null });
      const plan = ExperimentPlan.parse({
        schemaVersion: "gefi.domain.v1", id: study, version: protocol.version, scope, manifestId: manifest.manifestId,
        requiredArtifactRoles: [role], requiredSuite: false,
        criteria: [{ id: "integrity", metricId: "integrity", unit: "boolean", operator: "eq", threshold: 1,
          description: protocol.criteria.requiredIntegrity }, ...cells.flatMap(({ id }: { id: string }) => [
          { id: `${id}-coverage`, metricId: `${id}-coverage`, unit: "fraction", operator: "gte",
            threshold: Number(protocol.criteria.minimumObservedCoveragePerMethodAndMaturity), description: "Observed coverage per method and maturity" },
          { id: `${id}-width`, metricId: `${id}-width`, unit: "fraction", operator: "lte",
            threshold: Number(protocol.criteria.maximumMedianWidthOverMeanInitialPaid), description: "Median width divided by mean initial paid" },
        ])],
      });
      const metrics = [metric("integrity", Number(replay.integrity), "boolean"), ...cells.flatMap(({ id, observation }:
          { id: string; observation: { coverage: number; available: number; medianWidthOverMeanInitialPaid: number } }) => [
        metric(`${id}-coverage`, observation.coverage, "fraction", observation.available),
        metric(`${id}-width`, observation.medianWidthOverMeanInitialPaid, "fraction", observation.available),
      ])];
      expect(evaluate(plan, metrics)).toBe("failed");
      await runs.admit(manifest);
      const criteriaDigest = await evidence.registerPlan(plan);
      await runs.attempt(attempt);
      await runs.recordOutput(receipt);
      const result = ExperimentResult.parse({
        schemaVersion: "gefi.domain.v1", id: "interval-final-replay-result", experimentId: plan.id, experimentVersion: plan.version, scope,
        wire: { schemaVersion: CONTRACT_VERSION, runId: attempt.runId, status: "failed", sourceRevision: replay.sourceRevision },
        attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest,
        dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
        metrics, artifacts: [{ role, receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt, completedAt,
        states: { computation: "failed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
        limitations: [protocol.limits, "All six preregistered coverage gates failed on the final synthetic population."],
      });
      await evidence.ingest(result);

      const app = createApp(repo, org, {
        mode: "authenticated", identityEnvironment: "dev", audience: "reserving-evidence-fixture",
        async verifyIdentity(request) {
          if (request.headers.get("authorization") !== "Bearer gho_reservingfixture") return { active: false };
          const now = Math.floor(Date.now() / 1000);
          return { active: true, credential_type: "user", claims: { iss: "https://github.com",
            sub: principal.subject, aud: "reserving-evidence-fixture", iat: now, exp: now + 60 } };
        },
      });
      const headers = { authorization: "Bearer gho_reservingfixture" };
      const route = `/v1/projects/${scope.projectId}`;
      const get = (path: string) => app.request(route + path, { headers });
      expect(await (await get(`/runs/${attempt.runId}`)).json()).toMatchObject({
        modelDefinitionId: definition.id, modelVersionId, manifestId: manifest.manifestId, attempts: [attempt],
      });
      expect(await (await get(`/evidence/${result.id}`)).json()).toEqual(result);
      expect(await (await get(`/evidence/${result.id}/publication`)).json()).toMatchObject({
        sourceRevision: manifest.body.sourceRevision, manifestId: manifest.manifestId, attemptId: attempt.id,
        status: "failed", review: "unreviewed",
      });
      const downloaded = await get(`/receipts/${receipt.id}/artifact`);
      expect(downloaded.status).toBe(200);
      expect(downloaded.headers.get("x-content-sha256")).toBe(artifact.sha256);
      expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(replayBytes);
      const registry = createRegistryModelVersions(repo, principal, {
        resolveGrants: project.resolveGrants, resolveDefinition: id => id === definition.id ? definition : undefined,
        approveImplementation: () => false,
      });
      await expect(registry.append(scope, {
        schemaVersion: "gefi.domain.v1", id: modelVersionId, definitionId: definition.id, version,
        capabilities: ["deterministic"], engine, configuration,
        environment: { ...configuration, id: "replay-environment", sha256: environmentDigest, bytes: 0 },
        acceptedEvidenceIds: [result.id],
      })).rejects.toThrow("model_version_evidence_unavailable");
      expect((await get(`/model-registry/${modelVersionId}`)).status).toBe(404);
      expect((await app.request(`/v1/projects/other-project/evidence/${result.id}`, { headers })).status).toBe(404);
      await sql`delete from domain_project_grants where organization_id = ${org} and project_id = ${scope.projectId}`;
      expect((await get(`/evidence/${result.id}`)).status).toBe(404);
      expect((await get(`/receipts/${receipt.id}/artifact`)).status).toBe(404);
    } finally {
      await Promise.all([repo.close(), sql.end()]);
    }
  }, 45_000);
});
