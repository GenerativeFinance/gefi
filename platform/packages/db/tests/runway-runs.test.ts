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
import { createApp } from "../../../apps/api/src/index.js";
import { createProvisionedDatasetRepository, resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { verifyManifest, OutputReceipt, Attempt } from "../../schemas/src/domain/manifests.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";
import { assumptionModelId, buildAssumptionVersions, fixture, selectionTime, selectRunwayAssumptions } from "./fixtures/runway-assumption-versions.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const org = "e4380000-0000-4000-8000-000000000001";
const user = "e4380000-0000-4000-8000-000000000002";
const model = "e4380000-0000-4000-8000-000000000003";
const projectId = "runway-execution-fixture";
const otherProject = "runway-unrelated-fixture";
const scope = { tenantId: org, projectId };
const versionId = "runway-1_0_0";
const base = `/v1/projects/${projectId}/model-registry/${versionId}`;
const subject = "github|8438";
const token = "Bearer gho_runwayFixture";
const headers = { Authorization: token, "Content-Type": "application/json" };
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const permissions = ["models:read", "models:write", "models:activate", "runs:read", "runs:write", "evidence:read", "evidence:write",
  "datasets:read", "datasets:write"];
const study = JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json"), "utf8"));
const worked = study.cases.find((entry: { id: string }) => entry.id === fixture.forecastInputCase);
const request = { modelId: model, modelVersion: 1, input: worked.input, proofRequired: false };
const database = process.env.TEST_RUNWAY_DATABASE_URL;
const reader = process.env.TEST_RUNWAY_PHASE === "read";

// This case needs no database, so it runs once: in the write phase, not again when the fixture reopens the suite
// with TEST_RUNWAY_PHASE=read. The Postgres gate counts a name that passes in two phases as a failure.
it.skipIf(reader)("qualifies exact dated runway inputs against two source versions without borrowing later information", async () => {
  const { versions: [original, corrected] } = await buildAssumptionVersions(scope, worked.input);
  const selection = async (body: typeof original.body) => {
    const snapshotDigest = await digest("dataset-snapshot", body);
    const binding = { datasetId: body.datasetId, snapshotId: body.id, snapshotDigest,
      schemaDigest: body.schemaDigest, policyDigest: body.policyDigest };
    const decision = { status: "permitted", boundary: "tenant", permittedOutput: "derived_artifact", binding } as const;
    return { snapshot: { body, snapshotDigest }, decision };
  };
  const first = await selection(original.body);
  const second = await selection(corrected.body);
  const v1 = await selectRunwayAssumptions(scope, first.snapshot, first.decision, original.input, selectionTime);
  const v2 = await selectRunwayAssumptions(scope, second.snapshot, second.decision, corrected.input, selectionTime);
  expect(v1.binding.snapshotId).toBe(fixture.original.id);
  expect(v2.binding.snapshotId).toBe(fixture.correction.id);
  expect(v1.inputSha256).not.toBe(v2.inputSha256);
  expect(v1.sourceObservedOn).toBe(v2.sourceObservedOn);
  await expect(selectRunwayAssumptions(scope, first.snapshot, first.decision, corrected.input, selectionTime))
    .rejects.toThrow("runway_snapshot_input_mismatch");
  await expect(selectRunwayAssumptions(scope, second.snapshot, second.decision, original.input, selectionTime))
    .rejects.toThrow("runway_snapshot_input_mismatch");
  await expect(selectRunwayAssumptions(scope, first.snapshot, second.decision, original.input, selectionTime))
    .rejects.toThrow("runway_snapshot_identity_mismatch");
  await expect(selectRunwayAssumptions(scope, second.snapshot, second.decision, corrected.input, new Date("2025-12-30T12:00:00Z")))
    .rejects.toThrow("runway_snapshot_after_forecast_cutoff");
  const late = await selection({ ...corrected.body, asOf: "2026-01-02T00:00:00Z" });
  await expect(selectRunwayAssumptions(scope, late.snapshot, late.decision, corrected.input, new Date("2026-01-03T00:00:00Z")))
    .rejects.toThrow("runway_snapshot_after_forecast_cutoff");
  const wrongDay = { ...corrected.input, sourceObservedOn: "2025-12-27" };
  const wrongRecord = await selection({ ...corrected.body, contentDigest: hash(canonical(wrongDay)) });
  await expect(selectRunwayAssumptions(scope, wrongRecord.snapshot, wrongRecord.decision, wrongDay, selectionTime))
    .rejects.toThrow("runway_snapshot_observation_date_mismatch");
});
function verifyPinnedContract() {
  const declaration = readFileSync(join(root, "services/quant-engine/declarations/runway-1.0.0.json"));
  expect(hash(declaration)).toBe("2c7c31dcc095de4531006b1fd42b17d88a3cedb2fadbcc458ee85df7b3d99915");
  expect(worked.observed).toMatchObject({ model: "GF-M38", modelVersion: "runway-1.0.0",
    experimentStatus: "not_run", alertDeliveryStatus: "not_measured",
    projection: { currency: "USD", minorDigits: 2 } });
}

if (!database) {
  it("preserves the pinned public GF-M38 calculation and worker contract", verifyPinnedContract);
} else {
  const runFixture = async () => {
    const evidencePath = process.env.TEST_RUNWAY_EVIDENCE;
    if (!evidencePath || !process.env.TEST_RUNWAY_PYTHON) {
      throw new Error("TEST_RUNWAY_EVIDENCE and TEST_RUNWAY_PYTHON are required for the live fixture");
    }
    const sql = postgres(database);
    const repo = postgresRepository(database);
    try {
      const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_RUNWAY_PYTHON });
      const producer = producers?.get(versionId);
      if (!producer) throw new Error("runway producer missing");
      const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
      const security: ApiSecurity = {
        mode: "authenticated", identityEnvironment: "dev", audience: "runway-test",
        verifyIdentity: async request => request.headers.get("authorization") === token
          ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "runway-test",
              iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }
          : { active: false },
      };
      const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
      const datasetRepository = createProvisionedDatasetRepository(repo, { organizationId: org, subject }, () => selectionTime, TEST_SOURCES);
      const run = (key: string, value: unknown = request, path = base) => app.request(`${path}/runs`, {
        method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(value),
      });
      const counts = async () => (await sql`select
        (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
        (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`)[0];
      async function verifiedBytes(uri: string, receipt: OutputReceipt) {
        const res = await app.request(uri, { headers });
        expect(res.status).toBe(200);
        expect(res.headers.get("x-content-sha256")).toBe(receipt.artifact.sha256);
        const bytes = Buffer.from(await res.arrayBuffer());
        expect(bytes.length).toBe(receipt.artifact.bytes);
        expect(hash(bytes)).toBe(receipt.artifact.sha256);
        return bytes;
      }
      async function verifyAssumptionReadback(phase: "write" | "read") {
        const saved = JSON.parse(readFileSync(evidencePath + ".assumptions.json", "utf8"));
        if (phase === "read") expect(process.pid).not.toBe(saved.writerPid);
        const snapshotIds = [];
        for (const [index, expected] of [fixture.original, fixture.correction].entries()) {
          const retained = saved.runs[index];
          const snapshot = await datasetRepository.resolve(scope, expected.id);
          expect(snapshot.body.parentSnapshotId).toBe(index === 0 ? null : fixture.original.id);
          expect(snapshot.body.asOf).toBe(expected.availableAt);
          const receipt = OutputReceipt.parse(retained.receipt);
          const bytes = await verifiedBytes(retained.artifactUri, receipt);
          expect(bytes.equals(readFileSync(`${evidencePath}.assumptions-v${index + 1}.artifact.json`))).toBe(true);
          const persisted = await repo.transaction(org, async state => ({
            manifest: await verifyManifest(state.runManifests.find(row => row.id === receipt.manifestId)?.manifest),
            snapshot: state.artifacts.find(row => row.modelId === assumptionModelId &&
              row.modelVersion === index + 1 && row.kind === "version_snapshot"),
            result: state.experimentResults.find(row => row.runId === receipt.runId && row.manifestId === receipt.manifestId)?.result,
          }));
          expect(persisted.manifest).toEqual(retained.manifest);
          expect(persisted.manifest.body.datasets).toEqual([]);
          expect(persisted.result).toMatchObject({ dataVersions: [] });
          const binding = retained.selection.binding;
          expect(binding).toMatchObject({ datasetId: fixture.datasetId, snapshotId: expected.id, snapshotDigest: snapshot.snapshotDigest });
          const parameters = persisted.manifest.body.parameters;
          expect(parameters).toMatchObject({ modelVersion: index + 1, modelSnapshotDigest: persisted.snapshot?.sha256,
            input: { sourceObservedOn: fixture.sourceObservedOn, funding: [{ date: expected.fundingDate }] } });
          expect(hash(canonical(parameters.input))).toBe(snapshot.body.contentDigest);
          expect(hash(persisted.snapshot!.content)).toBe(parameters.modelSnapshotDigest);
          expect(JSON.parse(persisted.snapshot!.content)).toEqual(retained.selection);
          const artifact = JSON.parse(bytes.toString("utf8"));
          expect(artifact).toMatchObject({ runId: receipt.runId, attemptId: receipt.attemptId, manifestId: receipt.manifestId,
            modelVersionId: versionId, output: { dataFreshness: { sourceObservedOn: fixture.sourceObservedOn } } });
          expect(artifact.output.projection.periods.slice(1).map((period: { closingMinor: string }) => period.closingMinor))
            .toEqual([expected.februaryClosingMinor, expected.marchClosingMinor]);
          expect(artifact.output.projection.points.filter((point: { inflowsMinor: string }) => point.inflowsMinor === "50000")
            .map((point: { date: string }) => point.date)).toEqual([expected.fundingDate]);
          snapshotIds.push(binding.snapshotId);
        }
        expect(snapshotIds).toEqual([fixture.original.id, fixture.correction.id]);
        if (phase === "read") writeFileSync(evidencePath + ".assumptions-readback.json", JSON.stringify({
          readerPid: process.pid, writerPid: saved.writerPid, snapshotIds, matchesBothStoredReceipts: true,
        }, null, 2) + "\n");
      }
      if (reader) {
        const prior = JSON.parse(readFileSync(evidencePath, "utf8"));
        expect(process.pid).not.toBe(prior.writerPid);
        const receipt = OutputReceipt.parse(prior.receipt);
        const downloaded = await verifiedBytes(prior.artifactUri, receipt);
        expect(downloaded.equals(readFileSync(evidencePath + ".artifact.json"))).toBe(true);
        const runReplay = await run("fresh-runway");
        expect(runReplay.status).toBe(200);
        expect(await runReplay.json()).toMatchObject({ replayed: true, receipt, attempt: { id: receipt.attemptId } });
        const wrongPath = prior.artifactUri.replace(`/${projectId}/`, `/${otherProject}/`);
        expect((await app.request(wrongPath, { headers })).status).toBe(404);
        const before = await counts();
        expect((await run("wrong-project", request, base.replace(`/${projectId}/`, `/${otherProject}/`))).status).toBe(404);
        await sql`update domain_project_grants set permissions=ARRAY['runs:read'] where organization_id=${org} and project_id=${projectId} and user_id=${user}`;
        try {
          expect((await app.request(prior.artifactUri, { headers })).status).toBe(403);
          expect((await run("revoked-grant")).status).toBe(404);
          expect(await counts()).toEqual(before);
        } finally {
          await sql`update domain_project_grants set permissions=${permissions} where organization_id=${org} and project_id=${projectId} and user_id=${user}`;
        }
        expect(await verifiedBytes(prior.artifactUri, receipt)).toEqual(downloaded);
        writeFileSync(evidencePath + ".readback.json", JSON.stringify({
          readerPid: process.pid, writerPid: prior.writerPid, runId: receipt.runId, attemptId: receipt.attemptId,
          manifestId: receipt.manifestId, receiptId: receipt.id, artifact: receipt.artifact,
          bytesEqual: true, wrongProjectReadStatus: 404, wrongProjectRunStatus: 404, revokedGrantReadStatus: 403,
          revokedGrantRunStatus: 404, restoredGrantReadStatus: 200, deniedCountsUnchanged: true,
        }, null, 2) + "\n");
        await verifyAssumptionReadback("read");
        return;
      }
      verifyPinnedContract();
      await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
      await sql`insert into organizations(id,name,slug) values (${org},'Runway execution','runway-execution')`;
      await sql`insert into users(id,email,display_name,identity_subject) values (${user},'runway-owner@example.test','Owner',${subject})`;
      await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
      await sql`insert into domain_projects(organization_id,id) values (${org},${projectId}), (${org},${otherProject})`;
      await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
        (${org},${projectId},${user},${permissions}), (${org},${otherProject},${user},${permissions})`;
      await repo.transaction(org, async state => {
        const content = '{"fixture":"runway"}';
        const sha = hash(content);
        const artifact = randomUUID();
        const stamp = new Date();
        state.models.push({ id: model, organizationId: org, projectId, name: "Runway fixture", version: 1, status: "draft",
          contentHash: sha, createdAt: stamp, updatedAt: stamp });
        state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
          sha256: sha, mediaType: "application/json", createdBy: user, createdAt: stamp });
        state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
      });
      const bundle = readFileSync(process.env.TEST_GFM38_BUNDLE ?? join(root, "ci/fixtures/gfm-admission-GF-M38.json"));
      const adoption = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
        method: "POST", headers: { ...headers, "X-Content-SHA256": hash(bundle) }, body: new Uint8Array(bundle),
      });
      expect({ status: adoption.status, body: await adoption.clone().json() }).toMatchObject({ status: 201, body: { version: { id: versionId } } });
      const admitted = await adoption.json();
      const definitions = validateRegistry(catalogue);
      const registry = createRegistryModelVersions(repo, { organizationId: org, subject }, {
        resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id),
        approveImplementation: () => false,
      });
      await registry.append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId,
        version: producer.tag, engine: producer.engine, configuration: producer.configuration,
        environment: { id: "runway-reference-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
        acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
      expect((await run("before-activation")).status).toBe(409);
      const activation = await app.request(`${base}/activations`, {
        method: "POST", headers: { ...headers, "Idempotency-Key": "runway-activation" },
        body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId,
          permittedUse: ["Public reference fixture"], limitations: ["No forecast calibration"], reason: "Registered reference comparison" }),
      });
      expect({ status: activation.status, body: await activation.clone().json() }).toMatchObject({ status: 201 });
      const active = await activation.json();
      expect(await (await app.request(base, { headers })).json()).toMatchObject({
        execution: { status: "available", activationId: active.activationId, configuration: producer.configuration },
      });
      const response = await run("fresh-runway");
      expect({ status: response.status, body: await response.clone().json() }).toMatchObject({
        status: 201, body: { replayed: false, result: { wire: { status: "passed" }, processExitCode: 0 } },
      });
      const created = await response.json();
      const manifest = await verifyManifest(created.manifest);
      const attempt = Attempt.parse(created.attempt);
      const receipt = OutputReceipt.parse(created.receipt);
      expect(manifest.body).toMatchObject({ modelVersionId: versionId, scope,
        sourceRevision: producer.sourceRevision, sourceDigest: producer.sourceDigest,
        parameters: { activationId: active.activationId, configuration: producer.configuration, input: request.input },
      });
      expect(receipt).toMatchObject({ modelVersionId: versionId, scope, manifestId: manifest.manifestId,
        attemptId: attempt.id, runId: attempt.runId });
      const bytes = await verifiedBytes(created.artifact.uri, receipt);
      expect(JSON.parse(bytes.toString("utf8"))).toEqual({
        runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: versionId, output: worked.observed,
      });
      expect((await app.request(`/v1/artifacts/${receipt.artifact.id}`, { headers })).status).toBe(404);
      expect((await run("fresh-runway", { ...request, proofRequired: true })).status).toBe(409);
      const stale = await (await run("stale-input", { ...request, input: { ...request.input, sourceObservedOn: "2025-01-01" } })).json();
      expect(stale).toMatchObject({ result: { wire: { status: "failed", reason: "STALE_INPUT" } }, receipt: null });
      const proof = await (await run("proof-required", { ...request, proofRequired: true })).json();
      expect(proof).toMatchObject({ result: { wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } }, receipt: null });
      writeFileSync(evidencePath + ".artifact.json", bytes);
      writeFileSync(evidencePath, JSON.stringify({
        writerPid: process.pid, artifactUri: created.artifact.uri, evidenceBundleSha256: hash(bundle), manifest, attempt, receipt,
      }, null, 2) + "\n");

      await sql`insert into domain_dataset_provider_grants (organization_id, project_id, user_id, provider_id)
        values (${org}, ${projectId}, ${user}, ${fixture.providerId})`;
      const { dataset, policy, versions } = await buildAssumptionVersions(scope, worked.input);
      await datasetRepository.register(dataset);
      await datasetRepository.policy(policy);
      const saved = [];
      for (const [index, version] of versions.entries()) {
        const choice = await datasetRepository.snapshot(version.body, testSource());
        const decision = await datasetRepository.admitUse(scope, version.id, "derived_artifact", "derived_artifact");
        const selection = await selectRunwayAssumptions(scope, choice, decision, version.input, selectionTime);
        const modelVersion = index + 1;
        await repo.transaction(org, async state => {
          const content = canonical(selection);
          const sha = hash(content);
          const artifactId = randomUUID();
          const stamp = new Date();
          const current = state.models.find(row => row.id === assumptionModelId);
          if (current) Object.assign(current, { version: modelVersion, contentHash: sha, updatedAt: stamp });
          else state.models.push({ id: assumptionModelId, organizationId: org, projectId, name: "Runway assumptions fixture",
            version: modelVersion, status: "draft", contentHash: sha, createdAt: stamp, updatedAt: stamp });
          state.artifacts.push({ id: artifactId, organizationId: org, modelId: assumptionModelId, modelVersion, kind: "version_snapshot",
            content, sha256: sha, mediaType: "application/json", createdBy: user, createdAt: stamp });
          state.modelVersions.push({ id: randomUUID(), modelId: assumptionModelId, version: modelVersion, contentHash: sha,
            artifactUri: `/v1/artifacts/${artifactId}`, createdAt: stamp });
        });
        const submitted = { modelId: assumptionModelId, modelVersion, input: version.input, proofRequired: false };
        const result = await run(`runway-assumptions-${modelVersion}`, submitted);
        expect({ status: result.status, body: await result.clone().json() }).toMatchObject({
          status: 201, body: { result: { wire: { status: "passed" }, dataVersions: [] } },
        });
        const recorded = await result.json();
        const boundManifest = await verifyManifest(recorded.manifest);
        expect(boundManifest.body.parameters.modelSnapshotDigest).toBe(hash(canonical(selection)));
        const boundReceipt = OutputReceipt.parse(recorded.receipt);
        const artifactBytes = await verifiedBytes(recorded.artifact.uri, boundReceipt);
        writeFileSync(`${evidencePath}.assumptions-v${modelVersion}.artifact.json`, artifactBytes);
        saved.push({ selection, manifest: boundManifest, receipt: boundReceipt, artifactUri: recorded.artifact.uri });
      }
      expect(saved[0].receipt.runId).not.toBe(saved[1].receipt.runId);
      expect(saved[0].receipt.manifestId).not.toBe(saved[1].receipt.manifestId);
      expect(saved[0].receipt.artifact.sha256).not.toBe(saved[1].receipt.artifact.sha256);
      const corrections = { modelId: assumptionModelId, modelVersion: 2, input: versions[1].input, proofRequired: false };
      const beforeRefusals = await counts();
      const relabel = await run("runway-assumptions-1", corrections);
      expect(relabel.status).toBe(409);
      expect(await relabel.json()).toEqual({ error: "idempotency_conflict" });
      const oldRevision = await run("stale-runway-model-revision", { ...corrections, modelVersion: 1 });
      expect(oldRevision.status).toBe(409);
      expect(await oldRevision.json()).toEqual({ error: "valuation_model_revision_changed" });
      expect(await counts()).toEqual(beforeRefusals);
      writeFileSync(evidencePath + ".assumptions.json", JSON.stringify({ writerPid: process.pid, runs: saved,
        rejectedRelabel: 409, rejectedOldRevision: 409 }, null, 2) + "\n");
      await verifyAssumptionReadback("write");
    } finally {
      await Promise.all([repo.close(), sql.end()]);
    }
  };

  // Both phase receipts must collect the same tests, with each body run once.
  it.skipIf(reader)("runs the pinned producer with current activation and persists a new scoped runway receipt", runFixture, 60_000);
  it.skipIf(!reader)("reads the exact runway receipt in a fresh API process and enforces current grants", runFixture, 60_000);
}
