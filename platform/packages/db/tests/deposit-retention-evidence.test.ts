import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createApp } from "../../../apps/api/src/index.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { DEPOSIT_ARTIFACT_ROLE, readDepositResult, type DepositReadPorts } from "../../../apps/api/src/model-results/deposit-readback.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { ExperimentPlan, ExperimentResult, evaluate } from "../../schemas/src/domain/evidence.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json";
import { buildManifest, type RunManifest } from "../../schemas/src/domain/manifests.js";
import { CONTRACT_VERSION } from "../../schemas/src/service-contracts.js";
import { postgresRepository } from "../src/repository.js";

// GF-M83 (#195): an authorized project retrieves the exact retained deposit
// cohort result, its model version and its receipt after the API process and
// its database connections restart. A separate balance-forecast version keeps
// its own run, receipt and bytes. This is a consumer test of the existing
// run-manifest/evidence stores. It admits no registry version, activates no
// capability and is not GF-M83's registered experiment.
const database = process.env.TEST_DEPOSIT_EVIDENCE_URL;
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const platform = fileURLToPath(new URL("../../../", import.meta.url));
const quant = join(platform, "services/quant-engine");
const read = (path: string) => readFileSync(join(platform, path));
const definition = catalogue.find(item => item.experimentId === "GF-M83")!;
const retentionDeclarationBytes = read("services/quant-engine/declarations/deposit-retention-grouped-1.0.0.json");
const retentionDeclaration = JSON.parse(retentionDeclarationBytes.toString("utf8"));
const behaviourDeclarationBytes = read("services/quant-engine/declarations/deposit-behavior-1.0.0.json");
const behaviourDeclaration = JSON.parse(behaviourDeclarationBytes.toString("utf8"));
const example = JSON.parse(read("services/quant-engine/declarations/deposit-retention-grouped-1.0.0-example.json").toString("utf8"));
const balanceCase = JSON.parse(read("services/quant-engine/tests/reference_studies/deposit-behavior-2026-12-04-inputs.json").toString("utf8"))
  .cases.find((row: { id: string }) => row.id === "reference-beta-km-balances");
const role = DEPOSIT_ARTIFACT_ROLE;
const jsonIdentity = (id: string, bytes: Uint8Array) =>
  ({ id, bytes: bytes.byteLength, sha256: sha256(bytes), mediaType: "application/json" });

/** Run the pinned producer entry exactly as its declaration names it. */
function produce(entry: string, input: unknown): Buffer {
  const [module, fn] = [entry.slice(0, entry.lastIndexOf(".")), entry.slice(entry.lastIndexOf(".") + 1)];
  return execFileSync(process.env.TEST_DEPOSIT_PYTHON ?? "python3", ["-B", "-c", [
    "import importlib, json, sys",
    `result = getattr(importlib.import_module(${JSON.stringify(module)}), ${JSON.stringify(fn)})(json.load(sys.stdin))`,
    "json.dump(result, sys.stdout, sort_keys=True, separators=(',', ':'), allow_nan=False)",
  ].join("\n")], { cwd: quant, input: JSON.stringify(input), timeout: 15_000,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: quant } });
}

describe("GF-M83 retained deposit evidence", () => {
  it("binds both declared producers to their pinned bytes", () => {
    for (const declaration of [retentionDeclaration, behaviourDeclaration]) {
      expect(sha256(read(declaration.producer.path))).toBe(declaration.producer.sha256);
      expect(declaration.modelDefinitionId).toBe(definition.id);
    }
    expect(retentionDeclaration.producer.modelVersionId).not.toBe(behaviourDeclaration.producer.modelVersionId);
    expect(balanceCase).toBeDefined();
  });

  // Live project authorization needs a separately provisioned loopback database.
  if (database) it("serves the exact retained cohort, version and receipt after restart and stops at revocation", async () => {
    const url = new URL(database!);
    if (url.hostname !== "127.0.0.1" || url.pathname !== "/gefi_deposit_evidence_test") {
      throw new Error("Use an isolated loopback deposit evidence database");
    }
    const sourceRevision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: platform, encoding: "utf8" }).trim();
    const environment = JSON.parse(execFileSync(process.env.TEST_DEPOSIT_PYTHON ?? "python3", ["-c",
      "import json, platform, sys; print(json.dumps({'python': sys.version.split()[0], 'platform': platform.platform()}))"],
      { encoding: "utf8" }));
    const environmentDigest = await digest("environment", environment);

    // Two cohorts of the same retention version and one balance forecast of
    // the separate deposit-behaviour version, all produced now from pinned code.
    const cohortB = { ...example.input, cohortId: "synthetic-cohort-b", informationCutoff: "2026-11-20" };
    const runsToRetain = [
      { key: "cohort-a", declaration: retentionDeclaration, declarationBytes: retentionDeclarationBytes, input: example.input },
      { key: "cohort-b", declaration: retentionDeclaration, declarationBytes: retentionDeclarationBytes, input: cohortB },
      { key: "balance", declaration: behaviourDeclaration, declarationBytes: behaviourDeclarationBytes, input: balanceCase.input },
    ].map(spec => ({ ...spec, bytes: produce(spec.declaration.producer.entry, spec.input), startedAt: new Date().toISOString() }));
    const [cohortA, cohortBRun, balance] = runsToRetain;
    // A digest-valid but crossed artifact: cohort A's bytes filed as a balance
    // forecast. The shared store accepts any permitted bytes whose digest the
    // receipt names; the GF-M83 reader must refuse to interpret them.
    const forged = { ...balance, key: "forged-balance", bytes: cohortA.bytes, startedAt: new Date().toISOString() };
    const outputA = JSON.parse(cohortA.bytes.toString("utf8"));
    expect(canonical(outputA)).toBe(canonical(example.output));
    const outputB = JSON.parse(cohortBRun.bytes.toString("utf8"));
    expect(outputB).toMatchObject({ cohortId: "synthetic-cohort-b", informationCutoff: "2026-11-20",
      excludedAfterCutoff: { accountsOpenedAfterCutoff: 0, accountEvents: 1 } });
    expect(canonical(outputB.segments)).not.toBe(canonical(outputA.segments));
    for (const output of [outputA, outputB]) {
      expect(output).toMatchObject({ modelVersion: "deposit-retention-grouped-1.0.0",
        target: "account_count_retention_not_balance_runoff", experimentStatus: "not_run" });
      expect(Object.keys(output)).not.toEqual(expect.arrayContaining(["currency"]));
    }
    const balanceOutput = JSON.parse(balance.bytes.toString("utf8"));
    expect(balanceOutput).toMatchObject({ modelVersion: "deposit-behavior-1.0.0", currency: "EUR" });

    const org = randomUUID();
    const user = randomUUID();
    const scope = { tenantId: org, projectId: "synthetic-deposit-study" };
    const principal = { subject: `github|${Number.parseInt(user.slice(0, 8), 16) + 1}`, organizationId: org };
    const permissions = ["runs:read", "runs:write", "evidence:read", "evidence:write", "models:read"];
    const admin = postgres(database!);
    let repo = postgresRepository(database!);
    const retained: { key: string; manifest: RunManifest; runId: string; attemptId: string; receiptId: string;
      resultId: string; artifact: ReturnType<typeof jsonIdentity>; bytes: Buffer }[] = [];
    try {
      await migrate(drizzle(admin), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
      await admin`insert into organizations (id, name, slug) values (${org}, 'Synthetic deposit fixture', ${org})`;
      await admin`insert into users (id, email, display_name, identity_subject)
        values (${user}, ${user + "@example.test"}, 'Fixture analyst', ${principal.subject})`;
      await admin`insert into memberships (organization_id, user_id, role) values (${org}, ${user}, 'owner')`;
      await admin`insert into domain_projects (organization_id, id) values (${org}, ${scope.projectId}), (${org}, 'other-project')`;
      await admin`insert into domain_project_grants (organization_id, project_id, user_id, permissions)
        values (${org}, ${scope.projectId}, ${user}, ${permissions}), (${org}, 'other-project', ${user}, ${permissions})`;
      const model = randomUUID();
      await admin`insert into models (id, organization_id, project_id, name)
        values (${model}, ${org}, ${scope.projectId}, 'Synthetic deposit behaviour')`;
      // Artifact content is unique per model row, so the crossed copy is filed under a second model.
      const crossedModel = randomUUID();
      await admin`insert into models (id, organization_id, project_id, name)
        values (${crossedModel}, ${org}, ${scope.projectId}, 'Synthetic crossed upload')`;

      const project = projectEvidenceServices(repo);
      const manifests: RunManifest[] = [];
      const services = { ...project, checkBindings: (_state: unknown, _principal: unknown, candidate: RunManifest) =>
        manifests.some(manifest => manifest.manifestId === candidate.manifestId) };
      const runs = createRunManifestRepository(repo, principal, services);
      const evidence = createExperimentEvidenceRepository(repo, principal, services);
      for (const spec of [...runsToRetain, forged]) {
        const { declaration, declarationBytes, bytes, key } = spec;
        const artifact = jsonIdentity(randomUUID(), bytes);
        await admin`insert into artifacts (id, organization_id, model_id, kind, model_version, content, sha256, media_type, created_by)
          values (${artifact.id}, ${org}, ${key === "forged-balance" ? crossedModel : model}, 'export', 1, ${bytes.toString("utf8")},
            ${artifact.sha256}, ${artifact.mediaType}, ${principal.subject})`;
        const producerBytes = read(declaration.producer.path);
        const configuration = jsonIdentity(`${declaration.producer.modelVersionId}-declaration`, declarationBytes);
        const manifest = await buildManifest({
          schemaVersion: "gefi.domain.v1", scope, modelDefinitionId: definition.id,
          modelVersionId: declaration.producer.modelVersionId, sourceRevision,
          sourceDigest: await digest("deposit-source-pins", { producer: declaration.producer.sha256, dependencies: declaration.producer.dependencies }),
          environmentDigest, datasets: [], transforms: [], numericalSemanticsId: declaration.producer.modelVersionId,
          engine: { id: declaration.producer.module.replaceAll(".", "-"), mediaType: "text/x-python", bytes: producerBytes.length, sha256: sha256(producerBytes) },
          parameters: { input: spec.input, configuration },
          policies: [configuration.sha256],
          ceilings: { cpuSeconds: 15, wallSeconds: 15, memoryBytes: 268435456, artifactBytes: 1048576, gpuCount: 0, spendingMicros: "0" },
          requestedAssurance: "none",
        });
        manifests.push(manifest);
        await runs.admit(manifest);
        const runId = `deposit-run-${key}`, attemptId = `deposit-attempt-${key}`, receiptId = `deposit-receipt-${key}`;
        await runs.attempt({ id: attemptId, runId, parentAttemptId: null, manifestId: manifest.manifestId, createdAt: spec.startedAt });
        const completedAt = new Date().toISOString();
        await runs.recordOutput({ id: receiptId, scope, runId, manifestId: manifest.manifestId, attemptId,
          modelVersionId: declaration.producer.modelVersionId, artifact, createdAt: completedAt });
        const plan = ExperimentPlan.parse({
          schemaVersion: "gefi.domain.v1", id: `gfm83-retained-${declaration.producer.modelVersionId}-${key}`, version: "1",
          scope, manifestId: manifest.manifestId, requiredArtifactRoles: [role], requiredSuite: false,
          criteria: [{ id: "reexecution", metricId: "reexecution", unit: "boolean", operator: "eq", threshold: 1,
            description: "The pinned producer's output was retained byte-for-byte under this manifest" }],
        });
        const metrics = [{ id: "reexecution", value: 1, unit: "boolean", denominator: null, interval: null }];
        expect(evaluate(plan, metrics)).toBe("passed");
        const criteriaDigest = await evidence.registerPlan(plan);
        const resultId = `deposit-result-${key}`;
        await evidence.ingest(ExperimentResult.parse({
          schemaVersion: "gefi.domain.v1", id: resultId, experimentId: plan.id, experimentVersion: plan.version, scope,
          wire: { schemaVersion: CONTRACT_VERSION, runId, status: "passed", sourceRevision },
          attemptId, parentAttemptId: null, manifestId: manifest.manifestId, environmentDigest,
          dataVersions: [], configurationDigest: await digest("configuration", manifest.body.parameters), criteriaDigest,
          metrics, artifacts: [{ role, receiptId }], suite: null, processExitCode: 0,
          startedAt: spec.startedAt, completedAt,
          states: { computation: "passed", proof: "not_run", privacy: "not_run", review: "unreviewed" },
          limitations: [...declaration.limitations.slice(0, 2),
            "Synthetic retained-readback consumer evidence; not GF-M83's registered experiment or an empirical forecast."],
        }));
        retained.push({ key, manifest, runId, attemptId, receiptId, resultId, artifact, bytes });
      }

      // A receipt cannot be recorded for a version its manifest does not bind:
      // a cohort result cannot be filed under the balance forecast run.
      const [a, b, bal, crossed] = retained;
      await expect(runs.recordOutput({ id: "deposit-receipt-crossed", scope, runId: bal.runId, manifestId: bal.manifest.manifestId,
        attemptId: bal.attemptId, modelVersionId: retentionDeclaration.producer.modelVersionId, artifact: a.artifact,
        createdAt: new Date().toISOString() })).rejects.toThrow("output_binding_mismatch");

      // Restart: drop every connection and the API, then compose them again.
      await repo.close();
      repo = postgresRepository(database!);
      const app = createApp(repo, org, {
        mode: "authenticated", identityEnvironment: "dev", audience: "deposit-evidence-fixture",
        async verifyIdentity(request) {
          if (request.headers.get("authorization") !== "Bearer gho_depositfixture") return { active: false };
          const now = Math.floor(Date.now() / 1000);
          return { active: true, credential_type: "user", claims: { iss: "https://github.com",
            sub: principal.subject, aud: "deposit-evidence-fixture", iat: now, exp: now + 60 } };
        },
      });
      const headers = { authorization: "Bearer gho_depositfixture" };
      const route = `/v1/projects/${scope.projectId}`;
      const get = (path: string, project = route) => app.request(project + path, { headers });

      for (const row of retained.slice(0, 3)) {
        const declaration = row.key === "balance" ? behaviourDeclaration : retentionDeclaration;
        const run = await get(`/runs/${row.runId}`);
        expect(run.status).toBe(200);
        expect(run.headers.get("cache-control")).toBe("private, no-store");
        expect(await run.json()).toMatchObject({ manifestId: row.manifest.manifestId, modelDefinitionId: definition.id,
          modelVersionId: declaration.producer.modelVersionId, sourceRevision, environmentDigest,
          attempts: [{ id: row.attemptId, parentAttemptId: null, manifestId: row.manifest.manifestId }] });
        const result = await (await get(`/evidence/${row.resultId}`)).json();
        expect(result).toMatchObject({ id: row.resultId, manifestId: row.manifest.manifestId, attemptId: row.attemptId,
          wire: { runId: row.runId, status: "passed" }, artifacts: [{ role, receiptId: row.receiptId }],
          states: { computation: "passed", proof: "not_run", review: "unreviewed" } });
        expect(await (await get(`/receipts/${row.receiptId}`)).json()).toMatchObject({
          runId: row.runId, attemptId: row.attemptId, manifestId: row.manifest.manifestId,
          modelVersionId: declaration.producer.modelVersionId, artifact: row.artifact });
        const downloaded = await get(`/receipts/${row.receiptId}/artifact`);
        expect(downloaded.status).toBe(200);
        expect(downloaded.headers.get("x-content-sha256")).toBe(row.artifact.sha256);
        const bytes = Buffer.from(await downloaded.arrayBuffer());
        expect(bytes).toEqual(row.bytes);
        // The manifest still binds the exact input that reproduces these bytes.
        expect(produce(declaration.producer.entry, row.manifest.body.parameters.input)).toEqual(bytes);
      }
      const artifactJson = async (receiptId: string) =>
        JSON.parse(Buffer.from(await (await get(`/receipts/${receiptId}/artifact`)).arrayBuffer()).toString("utf8"));
      const [retainedA, retainedB, retainedBalance] = [await artifactJson(a.receiptId), await artifactJson(b.receiptId),
        await artifactJson(bal.receiptId)];
      expect(retainedA).toMatchObject({ cohortId: "synthetic-cohort", informationCutoff: "2026-12-07" });
      expect(retainedB).toMatchObject({ cohortId: "synthetic-cohort-b", informationCutoff: "2026-11-20" });
      // Account-count retention never carries money; the balance forecast stays its own version.
      for (const output of [retainedA, retainedB]) expect(output).not.toHaveProperty("currency");
      expect(retainedBalance).toMatchObject({ modelVersion: "deposit-behavior-1.0.0", currency: "EUR" });
      expect(retainedBalance).not.toHaveProperty("cohortId");

      // The GF-M83 reader, composed on the restarted repository's authorized stores.
      const reader = () => {
        const restartedServices = { ...projectEvidenceServices(repo), checkBindings: () => true };
        const restartedRuns = createRunManifestRepository(repo, principal, restartedServices);
        const restartedEvidence = createExperimentEvidenceRepository(repo, principal, restartedServices);
        return {
          getResult: (s: typeof scope, id: string) => restartedEvidence.get(s, id),
          getRun: (s: typeof scope, runId: string) => restartedRuns.run(s, runId),
          retrieveReceipt: (s: typeof scope, id: string) => restartedRuns.retrieve(s, id),
        } satisfies DepositReadPorts;
      };
      const retention = retentionDeclaration.producer.modelVersionId, behaviour = behaviourDeclaration.producer.modelVersionId;
      const readA = await readDepositResult(reader(), { scope, resultId: a.resultId, modelVersionId: retention });
      expect(readA).toMatchObject({ runId: a.runId, attemptId: a.attemptId, receiptId: a.receiptId, manifestId: a.manifest.manifestId,
        artifactSha256: a.artifact.sha256, modelVersion: "deposit-retention-grouped-1.0.0", cohortId: "synthetic-cohort",
        target: "account_count_retention_not_balance_runoff" });
      expect(canonical(readA.output)).toBe(canonical(example.output));
      expect(await readDepositResult(reader(), { scope, resultId: b.resultId, modelVersionId: retention }))
        .toMatchObject({ receiptId: b.receiptId, cohortId: "synthetic-cohort-b" });
      expect(await readDepositResult(reader(), { scope, resultId: bal.resultId, modelVersionId: behaviour }))
        .toMatchObject({ receiptId: bal.receiptId, cohortId: null, modelVersion: "deposit-behavior-1.0.0",
          target: "balance_and_rate_forecast", output: { currency: "EUR" } });
      // A result is only ever read as its own version, in either direction.
      await expect(readDepositResult(reader(), { scope, resultId: a.resultId, modelVersionId: behaviour }))
        .rejects.toThrow("deposit_model_identity");
      await expect(readDepositResult(reader(), { scope, resultId: bal.resultId, modelVersionId: retention }))
        .rejects.toThrow("deposit_model_identity");
      // Digest-valid cohort bytes filed as a balance forecast are served raw but refused by the reader.
      expect(Buffer.from(await (await get(`/receipts/${crossed.receiptId}/artifact`)).arrayBuffer())).toEqual(a.bytes);
      await expect(readDepositResult(reader(), { scope, resultId: crossed.resultId, modelVersionId: behaviour }))
        .rejects.toThrow("deposit_output_version");
      await expect(readDepositResult(reader(), { scope: { ...scope, projectId: "other-project" }, resultId: a.resultId,
        modelVersionId: retention })).rejects.toThrow();

      // No registry version or capability was created by retaining evidence.
      expect((await get(`/model-registry/${retentionDeclaration.producer.modelVersionId}`)).status).toBe(404);
      // Another project of the same tenant cannot see these records.
      expect((await get(`/evidence/${a.resultId}`, "/v1/projects/other-project")).status).toBe(404);
      expect((await get(`/receipts/${a.receiptId}/artifact`, "/v1/projects/other-project")).status).toBe(404);

      // Revocation takes effect on the next request; nothing is served from a cache.
      await admin`delete from domain_project_grants where organization_id = ${org} and project_id = ${scope.projectId}`;
      for (const path of [`/runs/${a.runId}`, `/evidence/${a.resultId}`, `/receipts/${a.receiptId}`, `/receipts/${a.receiptId}/artifact`])
        expect((await get(path)).status).toBe(404);
      await expect(readDepositResult(reader(), { scope, resultId: a.resultId, modelVersionId: retention })).rejects.toThrow("not_found");
      // Restoring the grant restores exactly the same retained bytes.
      await admin`insert into domain_project_grants (organization_id, project_id, user_id, permissions)
        values (${org}, ${scope.projectId}, ${user}, ${permissions})`;
      expect(Buffer.from(await (await get(`/receipts/${a.receiptId}/artifact`)).arrayBuffer())).toEqual(a.bytes);
      // Membership removal also stops access, even with the project grant intact.
      await admin`delete from memberships where organization_id = ${org} and user_id = ${user}`;
      expect((await get(`/receipts/${a.receiptId}/artifact`)).status).not.toBe(200);
      expect((await get(`/evidence/${a.resultId}`)).status).not.toBe(200);

      // Hand the retained identities to the reader phase that runs after a
      // real PostgreSQL server restart (deposit-readback-restart.test.ts).
      const handoff = process.env.TEST_DEPOSIT_RESTART_EVIDENCE;
      if (handoff) {
        const [{ started, origin }] = await admin`select pg_postmaster_start_time()::text as started, current_database() as origin`;
        // The origin schema reference: the migration ledger the readers must find unchanged, after a restart and in a restored copy.
        const migrations = (await admin`select hash, created_at::text as "createdAt" from drizzle.__drizzle_migrations order by id`)
          .map(row => ({ hash: row.hash, createdAt: row.createdAt }));
        writeFileSync(handoff, JSON.stringify({ org, user, scope, principal, permissions, postmasterStartedAt: started, origin, migrations,
          retained: retained.map(({ key, manifest, runId, attemptId, receiptId, resultId, artifact }) =>
            ({ key, manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId,
              runId, attemptId, receiptId, resultId, artifact })) }));
      }
    } finally {
      await Promise.all([repo.close(), admin.end()]);
    }
  }, 60_000);
});
