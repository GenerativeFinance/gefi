import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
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
import { reconcileValuationScenario, type ValuationScenarioPorts } from "../../../apps/api/src/model-results/valuation-scenario-reconciliation.js";
import { projectEvidenceServices } from "../../../apps/api/src/project-evidence-routes.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";

// Reserve #157/#158/#159: selected results stay bound to their historical
// scenario, model version and project across a PostgreSQL server restart.
// Writer and reader phases run in separate processes around `pg_ctl restart`
// (scripts/test-valuation-scenario-restart.sh). The dispatchable GF-M19
// liquidation version carries the test, as in valuation-scenario-reconciliation.test.ts,
// because the development, acquisition and lease-buy versions are not dispatchable on main.
const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e1580000-0000-4000-8000-000000000001";
const owner = "e1580000-0000-4000-8000-000000000002";
const reader = "e1580000-0000-4000-8000-000000000004";
const projects = { a: { id: "scenario-restart-a", model: "e1580000-0000-4000-8000-00000000000a" },
  b: { id: "scenario-restart-b", model: "e1580000-0000-4000-8000-00000000000b" } } as const;
const versionId = "liquidation-1_0_0";
const ownerToken = "Bearer gho_scenarioRestartOwner";
const subjects: Record<string, string> = { [ownerToken]: "github|15801", reader: "github|15802" };
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write"];
const readPermissions = ["models:read", "runs:read", "evidence:read"];
const study = JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies/liquidation-2026-12-04-observed.json"), "utf8"));
const frozen = (id: string) => study.cases.find((entry: { id: string }) => entry.id === id);
// Two historical scenarios, and one that fails, so its output is unavailable.
const scenarios = { seniority: frozen("reference-seniority"), surplus: frozen("surplus-retained"), negative: frozen("negative-priority") };
const database = process.env.TEST_SCENARIO_DATABASE_URL;
const phase = process.env.TEST_SCENARIO_PHASE;

type Kept = { key: string; project: keyof typeof projects; scenario: keyof typeof scenarios; resultId: string; runId: string;
  attemptId: string; manifestId: string; receiptId: string | null; artifactSha256: string | null; status: string };

if (!database) {
  it("pins two distinct passed historical scenarios and one failed one", () => {
    expect(scenarios.seniority.input).not.toEqual(scenarios.surplus.input);
    expect([scenarios.seniority.observed.computationStatus, scenarios.surplus.observed.computationStatus]).toEqual(["computed", "computed"]);
    expect(scenarios.negative.observed.errorCode).toBe("INVALID_INTEGER");
  });
} else {
  const fixture = async () => {
    const evidencePath = process.env.TEST_SCENARIO_EVIDENCE, bundlePath = process.env.TEST_SCENARIO_BUNDLE, python = process.env.TEST_SCENARIO_PYTHON;
    if (!evidencePath || !bundlePath || !python) throw new Error("TEST_SCENARIO_EVIDENCE, TEST_SCENARIO_BUNDLE and TEST_SCENARIO_PYTHON are required");
    const sql = postgres(database);
    const repo = postgresRepository(database);
    try {
      const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python });
      const producer = producers?.get(versionId);
      if (!producer) throw new Error("liquidation producer missing");
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "scenario-restart-test",
        verifyIdentity: async req => {
          const subject = subjects[req.headers.get("authorization") ?? ""];
          return subject ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "scenario-restart-test",
            iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } : { active: false };
        },
      };
      const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined,
        await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }), undefined, producers);
      const headers = { Authorization: ownerToken, "Content-Type": "application/json" };
      const base = (project: keyof typeof projects) => `/v1/projects/${projects[project].id}/model-registry/${versionId}`;
      const run = (project: keyof typeof projects, key: string, input: unknown) => app.request(`${base(project)}/runs`, {
        method: "POST", headers: { ...headers, "Idempotency-Key": key },
        body: JSON.stringify({ modelId: projects[project].model, modelVersion: 1, input, proofRequired: false }) });
      const scopeOf = (project: keyof typeof projects) => ({ tenantId: org, projectId: projects[project].id });
      const keep = async (project: keyof typeof projects, scenario: keyof typeof scenarios, key: string): Promise<Kept> => {
        const response = await run(project, key, scenarios[scenario].input);
        expect(response.status).toBe(201);
        const body = await response.json();
        return { key, project, scenario, resultId: body.result.id, runId: body.attempt.runId, attemptId: body.attempt.id,
          manifestId: body.manifest.manifestId, receiptId: body.receipt?.id ?? null, artifactSha256: body.receipt?.artifact.sha256 ?? null,
          status: body.result.wire.status };
      };

      if (phase === "write") {
        await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
        await sql`insert into organizations(id,name,slug) values (${org},'Scenario restart','scenario-restart')`;
        await sql`insert into users(id,email,display_name,identity_subject) values
          (${owner},'scenario-restart-owner@example.test','Owner',${subjects[ownerToken]}),
          (${reader},'scenario-restart-reader@example.test','Reader',${subjects.reader})`;
        await sql`insert into memberships(organization_id,user_id,role) values (${org},${owner},'owner'), (${org},${reader},'viewer')`;
        const bundle = readFileSync(bundlePath);
        const definitions = validateRegistry(catalogue);
        for (const project of ["a", "b"] as const) {
          const { id, model } = projects[project];
          await sql`insert into domain_projects(organization_id,id) values (${org},${id})`;
          await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
            (${org},${id},${owner},${permissions}), (${org},${id},${reader},${readPermissions})`;
          await repo.transaction(org, async state => {
            const content = `{"fixture":"scenario-restart-${project}"}`;
            const sha = hash(content), artifact = randomUUID(), stamp = new Date();
            state.models.push({ id: model, organizationId: org, projectId: id, name: `Scenario restart ${project}`, version: 1, status: "draft",
              contentHash: sha, createdAt: stamp, updatedAt: stamp });
            state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
              sha256: sha, mediaType: "application/json", createdBy: owner, createdAt: stamp });
            state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
          });
          const adoption = await app.request(`/v1/projects/${id}/model-evidence/admission-bundles`, {
            method: "POST", headers: { ...headers, "X-Content-SHA256": hash(bundle) }, body: new Uint8Array(bundle) });
          expect(adoption.status).toBe(201);
          const admitted = await adoption.json();
          await createRegistryModelVersions(repo, { organizationId: org, subject: subjects[ownerToken] }, {
            resolveGrants: resolveProjectGrants, resolveDefinition: definitionId => definitions.find(row => row.id === definitionId),
            approveImplementation: () => false,
          }).append(scopeOf(project), { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId,
            version: producer.tag, engine: producer.engine, configuration: producer.configuration,
            environment: { id: "scenario-restart-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
            acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
          const activation = await app.request(`${base(project)}/activations`, { method: "POST",
            headers: { ...headers, "Idempotency-Key": `activation-${project}` },
            body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId, permittedUse: ["Fixture scenario binding"],
              limitations: ["Synthetic liquidation fixtures only"], reason: "Registered GF-M19 reference evidence" }) });
          expect(activation.status).toBe(201);
        }
        // Project A holds two historical scenarios and a failed one; project B holds the same seniority scenario.
        const kept = [await keep("a", "seniority", "a-seniority"), await keep("a", "surplus", "a-surplus"),
          await keep("a", "negative", "a-negative"), await keep("b", "seniority", "b-seniority")];
        expect(kept.map(row => row.status)).toEqual(["passed", "passed", "failed", "passed"]);
        const [{ started }] = await sql`select pg_postmaster_start_time()::text as started`;
        writeFileSync(evidencePath, JSON.stringify({ writerPid: process.pid, postmasterStartedAt: started, kept }, null, 2) + "\n");
        return;
      }

      // Reader phase: a fresh process against the restarted server.
      const prior = JSON.parse(readFileSync(evidencePath, "utf8"));
      expect(process.pid).not.toBe(prior.writerPid);
      const [{ started }] = await sql`select pg_postmaster_start_time()::text as started`;
      expect(started).not.toBe(prior.postmasterStartedAt);
      const counts = async () => (await sql`select
        (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
        (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`)[0];
      const services = { ...projectEvidenceServices(repo), checkBindings: () => true };
      const runs = createRunManifestRepository(repo, { subject: subjects.reader, organizationId: org }, services);
      const evidence = createExperimentEvidenceRepository(repo, { subject: subjects.reader, organizationId: org }, services);
      const ports: ValuationScenarioPorts = { getResult: (s, id) => evidence.get(s, id), getRun: (s, id) => runs.run(s, id),
        retrieveArtifact: (s, id, role) => evidence.retrieveArtifact(s, id, role) };
      const select = (row: Kept, scenario = row.scenario, project = row.project, modelVersionId = versionId, resultId = row.resultId) =>
        reconcileValuationScenario(ports, { scope: scopeOf(project), resultId, modelVersionId, historicalInput: scenarios[scenario].input });
      const byKey = (key: string) => prior.kept.find((row: Kept) => row.key === key) as Kept;
      const [aSeniority, aSurplus, aNegative, bSeniority] = ["a-seniority", "a-surplus", "a-negative", "b-seniority"].map(byKey);
      const before = await counts();

      // Each selected result returns its own scenario, version, project, attempt and receipt after the restart.
      for (const row of [aSeniority, aSurplus, bSeniority]) {
        const read = await select(row);
        expect(read).toMatchObject({ resultId: row.resultId, runId: row.runId, attemptId: row.attemptId, manifestId: row.manifestId,
          modelVersionId: versionId, status: "passed", engineSha256: producer.engine.sha256, declarationSha256: producer.configuration.sha256,
          input: { match: "exact", differences: [] },
          output: { availability: "available", receiptId: row.receiptId, artifactSha256: row.artifactSha256, value: scenarios[row.scenario].observed } });
      }
      // The same scenario in two projects stays two separately bound results with the same value.
      expect(new Set([aSeniority.manifestId, bSeniority.manifestId]).size).toBe(2);
      expect(new Set([aSeniority.receiptId, bSeniority.receiptId]).size).toBe(2);

      // Mismatched cases: another historical scenario, another project, another model version.
      const crossed = await select(aSeniority, "surplus");
      expect(crossed.input.match).toBe("differs");
      expect(crossed.input.differences.length).toBeGreaterThan(0);
      expect(crossed.output.value).toEqual(scenarios.seniority.observed);
      expect((await select(aSurplus, "seniority")).input.match).toBe("differs");
      await expect(select(aSeniority, "seniority", "b")).rejects.toThrow("not_found");
      await expect(select(bSeniority, "seniority", "a")).rejects.toThrow("not_found");
      await expect(select(aSeniority, "seniority", "a", "real-options-1_0_0")).rejects.toThrow("valuation_scenario_model_identity");
      await expect(select(aSeniority, "seniority", "a", "unknown-model-1_0_0")).rejects.toThrow("valuation_scenario_declaration_unavailable");

      // Missing results: a failed run has no output (never zero); unknown or non-result identifiers resolve to nothing.
      expect(await select(aNegative)).toMatchObject({ status: "failed", reason: "INVALID_INTEGER",
        input: { match: "exact" }, output: { availability: "unavailable", receiptId: null, artifactSha256: null, value: null } });
      for (const resultId of ["result-never-recorded", aSeniority.runId, aSeniority.attemptId, aSeniority.receiptId!])
        await expect(select(aSeniority, "seniority", "a", versionId, resultId)).rejects.toThrow("not_found");
      expect(await counts()).toEqual(before);

      // Refresh: re-running a scenario after the restart is a new result; the selected earlier one stays bound to its own attempt.
      const refreshed = await keep("a", "seniority", "a-seniority-refresh");
      expect(refreshed.resultId).not.toBe(aSeniority.resultId);
      expect(refreshed.attemptId).not.toBe(aSeniority.attemptId);
      expect((await select(refreshed)).output).toMatchObject({ receiptId: refreshed.receiptId, value: scenarios.seniority.observed });
      expect(await select(aSeniority)).toMatchObject({ attemptId: aSeniority.attemptId, output: { receiptId: aSeniority.receiptId } });

      // Stale access: removing the reader's grant on project B refuses B's result on the next read; A is unaffected.
      await sql`delete from domain_project_grants where organization_id=${org} and project_id=${projects.b.id} and user_id=${reader}`;
      await expect(select(bSeniority)).rejects.toThrow();
      expect((await select(aSeniority)).output.receiptId).toBe(aSeniority.receiptId);
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions)
        values (${org},${projects.b.id},${reader},${readPermissions})`;
      expect((await select(bSeniority)).output.receiptId).toBe(bSeniority.receiptId);
    } finally {
      await Promise.all([repo.close(), sql.end()]);
    }
  };
  if (phase === "write") it("records two historical scenarios across two projects before the restart", fixture, 60_000);
  else it("keeps selected results bound to their scenario, version and project after the restart", fixture, 60_000);
}
