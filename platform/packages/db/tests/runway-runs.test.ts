import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it, vi } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createProvisionedDatasetRepository, resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment, type ValuationProducer } from "../../../apps/api/src/valuation-producer.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { MANIFEST_V2, buildManifest, verifyManifest, OutputReceipt, Attempt } from "../../schemas/src/domain/manifests.js";
import { canonical, digest } from "../../schemas/src/domain/common.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { postgresRepository } from "../src/repository.js";
import { readReviews, writeReviews } from "./evidence-review-journey.js";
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

  // #1265: exact and approximate replay of the run stored above, and what the database refuses.
  const replayFixture = async () => {
    const evidencePath = process.env.TEST_RUNWAY_EVIDENCE!;
    const prior = JSON.parse(readFileSync(evidencePath, "utf8"));
    const receipt = OutputReceipt.parse(prior.receipt);
    const sql = postgres(database, { onnotice: () => {} });
    const repo = postgresRepository(database);
    const grant = (list: string[]) => sql`update domain_project_grants set permissions=${list}
      where organization_id=${org} and project_id=${projectId} and user_id=${user}`;
    const replaying = [...permissions, "replay:read", "replay:run"];
    try {
      const producers = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_RUNWAY_PYTHON }))!;
      const producer = producers.get(versionId)!;
      const appWith = (changed: Partial<ValuationProducer> = {}) => createApp(repo, org, {
        mode: "authenticated", identityEnvironment: "dev", audience: "runway-test",
        verifyIdentity: async request => request.headers.get("authorization") === token
          ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "runway-test",
              iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } : { active: false },
      }, undefined, undefined, undefined, undefined, undefined, undefined, undefined, new Map([[versionId, { ...producer, ...changed }]]));
      const app = appWith();
      const path = `${base}/runs/${receipt.runId}/replays`;
      const replay = async (key: string, body: unknown = { mode: "exact_replay" }, target = app, url = path) => {
        const response = await target.request(url, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) });
        return { status: response.status, body: await response.json() };
      };
      const read = async (id: string, url = path) => {
        const response = await app.request(`${url}/${id}`, { headers });
        return { status: response.status, body: await response.json() };
      };
      const replays = async () => (await sql`select count(*)::int as n from domain_valuation_replays`)[0]!.n as number;
      // The stored run as the database holds it: replays may only add rows beside it.
      const originalRows = async () => JSON.stringify(await sql`select
        (select jsonb_agg(m.manifest order by m.id) from domain_run_manifests m) as manifests,
        (select jsonb_agg(to_jsonb(a) order by a.id) from domain_run_attempts a where parent_attempt_id is null) as attempts,
        (select jsonb_agg(to_jsonb(o) order by o.id) from domain_run_outputs o join domain_run_attempts a on a.id=o.attempt_id
          where a.parent_attempt_id is null) as outputs,
        (select jsonb_agg(to_jsonb(r) order by r.id) from domain_experiment_results r) as results,
        (select jsonb_agg(to_jsonb(x) order by x.id) from artifacts x) as artifacts`);
      const runner = { sourceRevision: producer.sourceRevision, sourceDigest: producer.sourceDigest,
        engineSha256: producer.engine.sha256, environmentDigest: producer.environmentDigest };
      const evidenceFile = evidencePath + ".replays.json";

      await grant(replaying);
      const before = await originalRows();
      const historyOf = async () => (await (await app.request(`${base}/runs?modelId=${model}`, { headers })).json()).runs;
      const history = await historyOf();

      if (reader) {
        // After a restore, the stored replay reads the same and the run replays again to the same bytes.
        const saved = JSON.parse(readFileSync(evidenceFile, "utf8"));
        expect(await read(saved.replay.requestAttemptId)).toEqual({ status: 200, body: saved });
        expect((await replay("exact")).body).toEqual(saved);
        const again = await replay("exact-after-restore");
        expect(again).toMatchObject({ status: 200, body: { replay: { status: "passed", outputDigest: receipt.artifact.sha256 }, runner } });
        await expect(sql`delete from domain_valuation_replays where id=${saved.replay.requestAttemptId}`).rejects.toMatchObject({ code: "23514" });
        expect(history.find((row: { runId: string }) => row.runId === receipt.runId)).toMatchObject({ attemptId: receipt.attemptId, status: "passed" });
        expect(await originalRows()).toBe(before);
        return;
      }

      // Exact replay: a new attempt under the same manifest, on the recorded runner, returning the original bytes.
      const exact = await replay("exact");
      expect(exact).toMatchObject({ status: 200, body: { runId: receipt.runId, runner, requestedBy: user,
        attempt: { runId: receipt.runId, manifestId: receipt.manifestId, parentAttemptId: receipt.attemptId },
        replay: { mode: "exact_replay", status: "passed", reason: "exact_output_digest_match", inputMatch: true, outputMatch: true,
          originalReceiptId: receipt.id, originalAttemptId: receipt.attemptId, engineDigest: producer.engine.sha256, outputDigest: receipt.artifact.sha256 } } });
      expect(exact.body.attempt.id).not.toBe(receipt.attemptId);
      expect(exact.body.output).toMatchObject({ attemptId: exact.body.attempt.id, artifact: receipt.artifact });
      expect(runner).toEqual({ sourceRevision: prior.manifest.body.sourceRevision, sourceDigest: prior.manifest.body.sourceDigest,
        engineSha256: prior.manifest.body.engine.sha256, environmentDigest: prior.manifest.body.environmentDigest });
      expect(await read(exact.body.replay.requestAttemptId)).toEqual({ status: 200, body: exact.body });
      writeFileSync(evidenceFile, JSON.stringify(exact.body, null, 2) + "\n");

      // One key names one request, also when it is sent twice at once.
      expect(await replay("exact")).toEqual(exact);
      expect(await replay("exact", { mode: "approximate_rerun" })).toEqual({ status: 409, body: { error: "idempotency_conflict" } });
      const count = await replays();
      const twice = await Promise.all([replay("twice"), replay("twice", undefined, appWith())]);
      expect(twice.map(item => item.body.replay.requestAttemptId)[0]).toBe(twice[1]!.body.replay.requestAttemptId);
      expect(await replays()).toBe(count + 1);

      // An approximate rerun never passes and keeps no output, on the same runner or another environment.
      const approximate = { status: 200, body: { output: null, replay: { mode: "approximate_rerun", status: "inconclusive", outputMatch: null,
        outputDigest: receipt.artifact.sha256, reason: "new_attempt_no_exact_reproduction_claim" } } };
      expect(await replay("approximate", { mode: "approximate_rerun" })).toMatchObject(approximate);
      const elsewhere = appWith({ environmentDigest: "e".repeat(64) });
      expect(await replay("approximate-elsewhere", { mode: "approximate_rerun" }, elsewhere)).toMatchObject({ ...approximate,
        body: { ...approximate.body, runner: { ...runner, environmentDigest: "e".repeat(64) } } });
      const unavailable = { status: 503, body: { output: null, runner: null, replay: { status: "blocked", outputDigest: null,
        reason: "exact_engine_environment_or_determinism_unavailable" } } };
      expect(await replay("exact-elsewhere", undefined, elsewhere)).toMatchObject(unavailable);
      for (const [name, change] of Object.entries({ source: { sourceDigest: "d".repeat(64) }, revision: { sourceRevision: "d".repeat(40) },
        engine: { engine: { ...producer.engine, sha256: "d".repeat(64) } }, configuration: { configuration: { ...producer.configuration, sha256: "d".repeat(64) } } })) {
        for (const mode of ["exact_replay", "approximate_rerun"]) {
          expect(await replay(`${name}-${mode}`, { mode }, appWith(change)), name).toMatchObject(unavailable);
        }
      }

      // Different output, and a runner that fails, are recorded as failures with the runner that produced them.
      const different = appWith({ produce: async () => ({ output: { ...worked.observed, model: "GF-M00" }, exitCode: 0 }) });
      expect(await replay("different", undefined, different)).toMatchObject({ status: 422, body: { output: null, runner,
        replay: { status: "failed", outputMatch: false, reason: "output_digest_mismatch" } } });
      const failing = appWith({ produce: async () => ({ reason: "valuation_producer_execution_failed", exitCode: 1 }) });
      expect(await replay("failing", undefined, failing)).toMatchObject({ status: 422, body: { output: null, runner,
        replay: { status: "failed", outputMatch: null, outputDigest: null, reason: "runner_or_output_admission_failed" } } });

      // Refused before any row: bad requests, input for a run that stores its own, a run without output, and other scopes.
      const rows = await replays();
      expect((await replay("bad key!")).status).toBe(400);
      expect((await replay("bad-mode", { mode: "retrieve_evidence" })).status).toBe(400);
      expect((await replay("extra", { mode: "exact_replay", note: "x" })).status).toBe(400);
      expect(await replay("input", { mode: "exact_replay", input: request.input })).toEqual({ status: 409, body: { error: "replay_input_already_stored" } });
      const [unproved] = await sql`select run_id from domain_experiment_results where result->'wire'->>'reason'='UNSUPPORTED_CAPABILITY'`;
      expect(await replay("no-output", undefined, app, `${base}/runs/${unproved!.run_id}/replays`)).toEqual({ status: 409, body: { error: "valuation_output_unavailable" } });
      const missing = { status: 404, body: { error: "not_found" } };
      const otherBase = path.replace(`/${projectId}/`, `/${otherProject}/`);
      expect(await replay("unknown", undefined, app, `${base}/runs/${"0".repeat(64)}/replays`)).toEqual(missing);
      expect(await replay("other-project", undefined, app, otherBase)).toEqual(missing);
      expect(await replay("other-version", undefined, app, path.replace(versionId, "startup-1_0_0"))).toEqual(missing);
      expect(await read(exact.body.replay.requestAttemptId, otherBase)).toEqual(missing);
      expect(await read(randomUUID())).toEqual(missing);
      for (const needed of ["replay:run", "runs:write", "replay:read", "runs:read", "evidence:read", "models:read"]) {
        await grant(replaying.filter(permission => permission !== needed));
        expect(await replay(`without-${needed}`), needed).toEqual(missing);
        expect((await read(exact.body.replay.requestAttemptId)).status, needed).toBe(["replay:run", "runs:write"].includes(needed) ? 200 : 404);
        // The replay's output receipt also needs the replay grant; the original receipt does not.
        if (needed === "replay:read") {
          const artifact = (id: string) => app.request(`/v1/projects/${projectId}/receipts/${id}/artifact`, { headers });
          expect((await artifact(exact.body.output.id)).status).toBe(403);
          expect((await artifact(receipt.id)).status).toBe(200);
        }
      }
      await grant(replaying);
      expect(await replays()).toBe(rows);

      // Access withdrawn while the producer runs: nothing is disclosed and the request is closed as blocked.
      for (const lost of [["replay:run"], ["runs:write"], ["replay:read", "replay:run"], replaying]) {
        const key = `withdrawn-${lost.length}-${lost[0]!}`;
        const withdrawn = appWith({ produce: async input => {
          await grant(replaying.filter(permission => !lost.includes(permission)));
          return producer.produce(input);
        } });
        expect(await replay(key, undefined, withdrawn), key).toEqual(missing);
        expect((await sql`select result, runner_source_revision, output_receipt_id from domain_valuation_replays where idempotency_key=${key}`)[0], key)
          .toMatchObject({ result: { status: "blocked", reason: "rerun_policy_denied", outputDigest: null }, runner_source_revision: null, output_receipt_id: null });
        await grant(replaying);
      }

      // A pending request, held open by its producer.
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      const pending = replay("pending", undefined, appWith({ produce: async input => { await held; return producer.produce(input); } }));
      const pendingRow = async () => (await sql`select id, result, completed_at from domain_valuation_replays where idempotency_key='pending'`)[0];
      await vi.waitFor(async () => expect(await pendingRow()).toBeDefined(), 5_000);
      const { id } = (await pendingRow())!;
      expect(await replay("pending")).toMatchObject({ status: 202, body: { completedAt: null, replay: { reason: "execution_in_progress" } } });
      const passed = { ...(await pendingRow())!.result, status: "passed", outputMatch: true, outputDigest: receipt.artifact.sha256 };
      const finish = (values: Record<string, unknown>) => sql`update domain_valuation_replays set ${sql({
        result: sql.json(passed), completed_at: new Date(), runner_source_revision: runner.sourceRevision, runner_source_digest: runner.sourceDigest,
        runner_engine_sha256: runner.engineSha256, runner_environment_digest: runner.environmentDigest, ...values } as never)} where id=${id}`;
      const refused = async (values: Record<string, unknown>, message: string) =>
        expect(finish(values), message).rejects.toMatchObject({ code: "23514", message: expect.stringContaining(message) });
      const noRunner = { runner_source_revision: null, runner_source_digest: null, runner_engine_sha256: null, runner_environment_digest: null };
      await refused(noRunner, "needs its runner identity");
      for (const field of Object.keys(noRunner)) await refused({ [field]: null }, "needs its runner identity");
      for (const field of Object.keys(noRunner)) {
        await refused({ [field]: "f".repeat(field === "runner_source_revision" ? 40 : 64) }, "not the original runner");
      }
      await refused({}, "must return the original output");
      await refused({ output_receipt_id: `${projectId}:${receipt.id}` }, "output binding mismatch");
      await refused({ result: sql.json({ ...passed, mode: "approximate_rerun" }) }, "mode is fixed");
      await refused({ result: sql.json({ ...passed, outputDigest: "f".repeat(64) }), output_receipt_id: `${projectId}:${receipt.id}` }, "original output");
      await refused({ result: sql.json({ ...passed, status: "failed" }), output_receipt_id: `${projectId}:${receipt.id}` }, "only a passed");
      await refused({ result: sql.json({ ...passed, status: "failed" }), runner_engine_sha256: null }, "domain_valuation_replay_runner");
      await refused({ original_run_id: "0".repeat(64) }, "transition once");
      // Its process is presumed lost after 30 seconds. An outcome that arrives later does not replace that record.
      const clock = Date.now;
      vi.spyOn(Date, "now").mockImplementation(() => clock() + 31_000);
      try {
        expect(await read(id)).toMatchObject({ status: 200, body: { replay: { status: "failed", reason: "execution_outcome_unavailable" }, runner: null } });
      } finally { vi.restoreAllMocks(); }
      release();
      expect(await pending).toMatchObject({ status: 422, body: { output: null, replay: { status: "failed", reason: "execution_outcome_unavailable" } } });

      await expect(sql`update domain_valuation_replays set completed_at=now() where idempotency_key='exact'`).rejects.toMatchObject({ code: "23514" });
      await expect(sql`delete from domain_valuation_replays where idempotency_key='exact'`).rejects.toMatchObject({ code: "23514" });
      await expect(sql`insert into domain_valuation_replays select (jsonb_populate_record(r, jsonb_build_object('id', gen_random_uuid(), 'idempotency_key', 'forged'))).*
        from domain_valuation_replays r where idempotency_key='exact'`).rejects.toMatchObject({ code: "23514", message: expect.stringContaining("pending request") });

      // The run itself, its history entry and an idempotent return of it are what they were before any replay.
      expect(await originalRows()).toBe(before);
      expect(await historyOf()).toEqual(history);
      const returned = await app.request(`${base}/runs`, { method: "POST", headers: { ...headers, "Idempotency-Key": "fresh-runway" }, body: JSON.stringify(request) });
      expect(await returned.json()).toMatchObject({ replayed: true, attempt: { id: receipt.attemptId }, receipt: { id: receipt.id } });
      const audit = await sql`select kind, count(*)::int as n from audit_events where kind like 'financial.valuation_replay.%' group by kind order by kind`;
      expect(audit.map(row => row.kind)).toEqual(["blocked", "failed", "inconclusive", "passed"].map(status => `financial.valuation_replay.${status}`));
    } finally {
      await grant(permissions);
      await Promise.all([repo.close(), sql.end()]);
    }
  };

  // #1264: the same run, replayed above, reviewed as a bundle.
  const reviewFixture = async () => {
    const receipt = OutputReceipt.parse(JSON.parse(readFileSync(process.env.TEST_RUNWAY_EVIDENCE!, "utf8")).receipt);
    const repo = postgresRepository(database);
    try {
      await (reader ? readReviews : writeReviews)({ url: database, repo, org, project: projectId, subject: { kind: "valuation_run", id: receipt.runId }, creator: user });
    } finally {
      await repo.close();
    }
  };

  // #1266: what a new run records about its input, and a run stored before that change.
  const originFixture = async () => {
    const saved = JSON.parse(readFileSync(process.env.TEST_RUNWAY_EVIDENCE!, "utf8"));
    const repo = postgresRepository(database), sql = postgres(database);
    try {
      const producers = (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_RUNWAY_PYTHON }))!;
      const producer = producers.get(versionId)!;
      const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "runway-test", verifyIdentity: async () => ({ active: true, credential_type: "user",
        claims: { iss: "https://github.com", sub: subject, aud: "runway-test", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }) };
      const appWith = (change: Partial<ValuationProducer> = {}) => createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        new Map([...producers, [versionId, { ...producer, ...change }]]));
      const post = async (path: string, key: string, body: unknown, app = appWith()) => {
        const response = await app.request(base + path, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) });
        return { status: response.status, body: await response.json() };
      };
      const rows = async () => (await sql`select (select count(*) from domain_run_manifests) as manifests, (select count(*) from domain_run_attempts) as attempts,
        (select count(*) from domain_experiment_results) as results, (select count(*) from domain_run_outputs) as outputs, (select count(*) from artifacts) as artifacts,
        (select count(*) from audit_events) as events`)[0];
      const legacyRun = await digest("valuation-idempotency-v1", { scope, subject: user, key: "before-v2" });
      if (!reader) {
        const current = await verifyManifest(saved.manifest);
        expect(current.body).toMatchObject({ manifestVersion: MANIFEST_V2, datasets: [], randomness: { kind: "deterministic" }, runtimeProfile: producer.runtimeProfile,
          inputs: [{ name: "valuation_input", origin: "caller_supplied", sha256: hash(canonical(request.input)), asOf: null, dataset: null }] });
        expect(producer.dependencies).toMatchObject({ kind: "stdlib_only", modules: ["gefi_quant", "gefi_quant.cash", "gefi_quant.runway", "gefi_quant.runway_worker"].map(name => ({ name })) });
        // The pack versions declare that they need no dataset (#1278). An undeclared one has no answer, and still runs.
        expect(["runway-1_0_0", "startup-1_0_0", "vc-valuation-1_0_0", "irrbb-1_0_0"].map(id => producers.get(id)!.dataRequirement)).toEqual(["none", "none", "none", undefined]);

        // Test-only: this version marked as needing a dataset. A run stored earlier is still returned.
        const needy = appWith({ dataRequirement: "snapshot" });
        const before = await rows();
        expect(await post("/runs", "needs-data", request, needy)).toEqual({ status: 409, body: { error: "dataset_binding_required" } });
        expect(await post("/runs", "fresh-runway", request, needy)).toMatchObject({ status: 200, body: { replayed: true, attempt: { id: saved.attempt.id } } });
        expect(await rows()).toEqual(before);

        // Stored as the run path did before manifest v2: the same body without the v2 fields, under its own run.
        const { manifestVersion: _v, protocol: _p, cutoff: _c, split: _s, randomness: _r, dependencies: _d, runtimeProfile: _rp, inputs: _i, ...v1 } = current.body as Record<string, unknown>;
        const manifest = await buildManifest(v1);
        await repo.transaction(org, async state => {
          const createdAt = new Date(), attemptId = randomUUID(), receiptId = randomUUID(), artifactId = randomUUID();
          const common = { organizationId: org, projectId, manifestId: manifest.manifestId, runId: legacyRun, attemptId: `${projectId}:${attemptId}`, createdAt };
          const output = JSON.parse(readFileSync(process.env.TEST_RUNWAY_EVIDENCE! + ".artifact.json", "utf8")).output;
          const content = canonical({ runId: legacyRun, attemptId, manifestId: manifest.manifestId, modelVersionId: versionId, output });
          const artifact = { id: artifactId, sha256: hash(content), bytes: Buffer.byteLength(content), mediaType: "application/json" };
          const [first] = state.experimentResults.filter(row => row.runId === saved.receipt.runId);
          const plan = { ...state.experimentPlans.find(row => row.id === first!.planId)!.plan as object, id: legacyRun, manifestId: manifest.manifestId };
          const result = first!.result as { wire: object };
          const planId = `${projectId}:${legacyRun}:valuation-v1`, resultId = randomUUID();
          state.runManifests.push({ id: manifest.manifestId, organizationId: org, projectId, manifest, createdAt });
          state.runAttempts.push({ id: common.attemptId, organizationId: org, projectId, manifestId: manifest.manifestId, runId: legacyRun, createdAt, parentAttemptId: null,
            attempt: { id: attemptId, runId: legacyRun, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: createdAt.toISOString() } } as never);
          state.experimentPlans.push({ id: planId, organizationId: org, projectId, manifestId: manifest.manifestId, plan, createdAt } as never);
          state.experimentResults.push({ ...common, id: `${projectId}:${resultId}`, planId, result: { ...result, id: resultId, experimentId: legacyRun, attemptId,
            manifestId: manifest.manifestId, wire: { ...result.wire, runId: legacyRun }, configurationDigest: await digest("configuration", manifest.body.parameters),
            artifacts: [{ role: "valuation_result", receiptId }] } } as never);
          state.artifacts.push({ id: artifactId, organizationId: org, modelId: model, modelVersion: 1, kind: "export", content, sha256: artifact.sha256,
            mediaType: artifact.mediaType, createdBy: user, createdAt });
          state.runOutputs.push({ ...common, id: `${projectId}:${receiptId}`, receipt: { id: receiptId, scope, runId: legacyRun, attemptId, manifestId: manifest.manifestId,
            modelVersionId: versionId, artifact, createdAt: createdAt.toISOString() } } as never);
        });
      }
      // It reads as v1, is returned as it is, and replays to its own bytes.
      const [stored] = await sql`select m.id, m.manifest from domain_run_manifests m join domain_run_attempts a on a.manifest_id=m.id and a.parent_attempt_id is null where a.run_id=${legacyRun}`;
      expect((await verifyManifest(stored!.manifest)).body).not.toHaveProperty("manifestVersion");
      const before = await rows();
      expect(await post("/runs", "before-v2", request)).toMatchObject({ status: 200, body: { replayed: true, manifest: { manifestId: stored!.id } } });
      expect(await rows()).toEqual(before);
      await sql`update domain_project_grants set permissions=${[...permissions, "replay:read", "replay:run"]} where project_id=${projectId} and user_id=${user}`;
      expect(await post(`/runs/${legacyRun}/replays`, reader ? "legacy-restored" : "legacy", { mode: "exact_replay" })).toMatchObject({ status: 200,
        body: { replay: { status: "passed", outputMatch: true }, attempt: { manifestId: stored!.id } } });
    } finally {
      await sql`update domain_project_grants set permissions=${permissions} where project_id=${projectId} and user_id=${user}`;
      await Promise.all([repo.close(), sql.end()]);
    }
  };

  // Both phase receipts must collect the same tests, with each body run once.
  it.skipIf(reader)("runs the pinned producer with current activation and persists a new scoped runway receipt", runFixture, 60_000);
  it.skipIf(!reader)("reads the exact runway receipt in a fresh API process and enforces current grants", runFixture, 60_000);
  it.skipIf(reader)("replays the stored runway run exactly on its recorded runner and refuses every other pass (#1265)", replayFixture, 60_000);
  it.skipIf(!reader)("reads the stored replay after a restore and replays the run again to the same bytes (#1265)", replayFixture, 60_000);
  it.skipIf(reader)("reviews the evidence of the stored runway run (#1264)", reviewFixture, 60_000);
  it.skipIf(!reader)("reads the runway run's reviews after a restore (#1264)", reviewFixture, 60_000);
  it.skipIf(reader)("records the origin of each input and refuses a version that needs a dataset without one (#1266)", originFixture, 60_000);
  it.skipIf(!reader)("reads, returns and replays a run stored before manifest v2 after a restore (#1266)", originFixture, 60_000);
}
