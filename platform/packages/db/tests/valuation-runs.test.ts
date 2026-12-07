import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { createProvisionedDatasetRepository, resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import type { ValuationRequest } from "../../../apps/api/src/valuation-runs.js";
import { postgresRepository } from "../src/repository.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { canonical, digest as domainDigest } from "../../schemas/src/domain/common.js";
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { Attempt, OutputReceipt, verifyManifest } from "../../schemas/src/domain/manifests.js";

const database = process.env.TEST_VALUATION_DATABASE_URL;
const restored = process.env.TEST_VALUATION_RESTORED === "1";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const org = "e4110000-0000-4000-8000-000000000001";
const foreignOrg = "e4110000-0000-4000-8000-000000000005";
const user = "e4110000-0000-4000-8000-000000000002";
const reader = "e4110000-0000-4000-8000-000000000003";
const model = "e4110000-0000-4000-8000-000000000004";
const project = "valuation-fixture";
const secondProject = "valuation-secondary";
const scope = { tenantId: org, projectId: project };
const subject = "github|8011";
const readerSubject = "github|8012";
const headers = { Authorization: "Bearer gho_valuationOwner", "Content-Type": "application/json" };
const asReader = { ...headers, Authorization: "Bearer gho_valuationReader" };
const security: ApiSecurity = {
  mode: "authenticated", audience: "valuation-test",
  verifyIdentity: async request => ({ active: true, credential_type: "user",
    claims: { iss: "https://github.com", sub: request.headers.get("authorization") === asReader.Authorization ? readerSubject : subject,
      aud: "valuation-test", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }),
};
const cases = [
  { experiment: "GF-M19", version: "liquidation-1_0_0", example: "gfm19-worked-example.json" },
  { experiment: "GF-M20", version: "real-options-1_0_0", example: "gfm20-worked-example.json" },
] as const;

// The ordinary counted lane has no PostgreSQL database or retained admission bundles.
if (!database) it.each(cases)("binds the recorded $experiment API example to its declaration and receipt", async item => {
  const read = (name: string) => JSON.parse(readFileSync(join(root, "docs/financial/examples/valuation-api", name), "utf8"));
  const request = read(`${item.experiment}-request.json`);
  const response = read(`${item.experiment}-response.json`);
  const manifest = await verifyManifest(response.manifest);
  const attempt = Attempt.parse(response.attempt);
  const result = ExperimentResult.parse(response.result);
  const receipt = OutputReceipt.parse(response.receipt);
  const tag = item.version.replaceAll("_", ".");
  const declaration = readFileSync(join(root, "services/quant-engine/declarations", tag + ".json"));
  expect(manifest.body.modelVersionId).toBe(item.version);
  expect(manifest.body.parameters).toMatchObject({
    input: request.input, modelId: request.modelId, modelVersion: request.modelVersion,
    configuration: { sha256: digest(declaration), bytes: declaration.byteLength },
  });
  expect(attempt).toMatchObject({ runId: response.runId, manifestId: manifest.manifestId, parentAttemptId: null });
  expect(result).toMatchObject({
    manifestId: manifest.manifestId, attemptId: attempt.id, environmentDigest: manifest.body.environmentDigest,
    wire: { status: "passed", runId: response.runId }, states: { review: "unreviewed" },
    artifacts: [{ receiptId: receipt.id }],
  });
  expect(receipt).toMatchObject({
    modelVersionId: item.version, manifestId: manifest.manifestId, attemptId: attempt.id, runId: response.runId,
    scope: manifest.body.scope,
  });
  expect(response.artifact).toEqual({
    ...receipt.artifact, uri: `/v1/projects/${receipt.scope.projectId}/receipts/${receipt.id}/artifact`,
  });
});

if (database) describe("activated valuation runs in PostgreSQL", () => {
  const sql = postgres(database!);
  const repo = postgresRepository(database!);
  const reopenedRepo = postgresRepository(database!);
  let app: ReturnType<typeof createApp>, second: ReturnType<typeof createApp>, unconfigured: ReturnType<typeof createApp>;
  let producers: Awaited<ReturnType<typeof valuationOptionsFromEnvironment>>;

  beforeAll(async () => {
    producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_VALUATION_PYTHON });
    if (!producers) throw new Error("TEST_VALUATION_PYTHON required");
    const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
    app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    second = createApp(reopenedRepo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    unconfigured = createApp(reopenedRepo, org, security, undefined, undefined, undefined, undefined, undefined, bundles);
    if (restored) return;
    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Valuations','valuation-fixture'), (${foreignOrg},'Foreign valuation','foreign-valuation-fixture')`;
    await sql`insert into users(id,email,display_name,identity_subject) values
      (${user},'valuation-owner@example.test','Owner',${subject}), (${reader},'valuation-reader@example.test','Reader',${readerSubject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner'), (${org},${reader},'viewer'), (${foreignOrg},${user},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project}), (${org},${secondProject}), (${foreignOrg},${project})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${user},ARRAY['models:read','models:write','models:activate','runs:read','runs:write','evidence:read','evidence:write','datasets:read','datasets:write']),
      (${org},${project},${reader},ARRAY['models:read','runs:read']),
      (${org},${secondProject},${user},ARRAY['models:read','runs:read','runs:write','datasets:read','datasets:write']),
      (${foreignOrg},${project},${user},ARRAY['models:read','runs:read','runs:write','datasets:read'])`;
    await sql`insert into domain_dataset_provider_grants(organization_id,project_id,user_id,provider_id)
      values (${org},${project},${user},'valuation-provider'), (${org},${secondProject},${user},'valuation-provider')`;
    const content = '{"fixture":"valuation"}';
    const sha = digest(content);
    await repo.transaction(org, async state => {
      const stamp = new Date();
      const artifact = randomUUID();
      state.models.push({ id: model, organizationId: org, projectId: project, name: "Fixture valuation", version: 1, status: "draft",
        contentHash: sha, createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
        sha256: sha, mediaType: "application/json", createdBy: user, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });
  }, 30_000);
  afterAll(async () => { await Promise.all([repo.close(), reopenedRepo.close(), sql.end()]); });

  for (const item of cases) {
    it.runIf(!restored)(`${item.experiment} adopts actual producer evidence, executes with receipt, and enforces scope`, async () => {
      const bundleDirectory = process.env.TEST_VALUATION_BUNDLES_DIR;
      if (!bundleDirectory) throw new Error("TEST_VALUATION_BUNDLES_DIR required");
      const bytes = readFileSync(join(bundleDirectory, `${item.experiment}.json`));
      const bundle = JSON.parse(bytes.toString("utf8"));
      const adoption = await app.request(`/v1/projects/${project}/model-evidence/admission-bundles`, {
        method: "POST", headers: { ...headers, "X-Content-SHA256": digest(bytes) }, body: new Uint8Array(bytes),
      });
      expect({ status: adoption.status, body: await adoption.clone().json() }).toMatchObject({ status: 201, body: { version: { id: item.version } } });
      const admitted = await adoption.json();
      const producer = producers!.get(item.version)!;
      const definitions = validateRegistry(catalogue);
      const registry = createRegistryModelVersions(repo, { organizationId: org, subject }, {
        resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
      });
      await registry.append(scope, { schemaVersion: "gefi.domain.v1", id: item.version, definitionId: producer.definitionId,
        version: producer.tag, engine: producer.engine, configuration: producer.configuration,
        environment: { id: "valuation-admission-environment", sha256: admitted.environment.digest, bytes: 0, mediaType: "application/json" },
        acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
      const base = `/v1/projects/${project}/model-registry/${item.version}`;
      expect(await (await app.request(base, { headers })).json()).toMatchObject({ execution: { status: "blocked", reason: "valuation_activation_unavailable" } });
      const activation = await app.request(`${base}/activations`, { method: "POST", headers: { ...headers, "Idempotency-Key": item.experiment },
        body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId, permittedUse: ["Fixture research only"],
          limitations: ["Caller-supplied inputs"], reason: "Measured reference cases" }) });
      expect({ status: activation.status, body: await activation.clone().json() }).toMatchObject({ status: 201 });
      const active = await activation.json();
      expect(await (await app.request(base, { headers })).json()).toMatchObject({ execution: { status: "available", activationId: active.activationId } });
      expect(await (await unconfigured.request(base, { headers })).json()).toMatchObject({ execution: { status: "blocked", reason: "valuation_runtime_unavailable" } });

      const example = JSON.parse(readFileSync(join(root, "docs/financial/examples", item.example), "utf8"));
      const { input, output } = example.cases?.[0] ?? example;
      const request = { modelId: model, modelVersion: 1, input, proofRequired: false };
      const run = (key: string, value: z.infer<typeof ValuationRequest> = request, target = app, useHeaders = headers) => target.request(`${base}/runs`, {
        method: "POST", headers: { ...useHeaders, "Idempotency-Key": key }, body: JSON.stringify(value),
      });
      const attemptsBefore = await sql`select count(*)::int as total from domain_run_attempts where organization_id=${org}`;
      const unavailable = await run(`${item.experiment}-unavailable`, request, unconfigured);
      expect(unavailable.status).toBe(503);
      expect(await unavailable.json()).toEqual({ error: "valuation_runtime_unavailable" });
      expect((await run(`${item.experiment}-invalid-request`, { ...request, modelVersion: 0 })).status).toBe(400);
      expect(await sql`select count(*)::int as total from domain_run_attempts where organization_id=${org}`).toEqual(attemptsBefore);
      const replies = await Promise.all([run(item.experiment), run(item.experiment, request, second)]);
      expect(replies.map(response => response.status).sort()).toEqual([200, 201]);
      const [first, repeat] = await Promise.all(replies.map(response => response.json()));
      expect(first.runId).toBe(repeat.runId);
      expect(first.receipt).toEqual(repeat.receipt);
      expect(first.result.wire.status).toBe("passed");
      expect(first.manifest.body.parameters).toMatchObject({ configuration: producer.configuration, activationId: active.activationId });
      expect(first.manifest.body.environmentDigest).toBe(producer.environmentDigest);
      const artifact = await second.request(first.artifact.uri, { headers: asReader });
      expect(artifact.status).toBe(200);
      const content = await artifact.text();
      expect(digest(content)).toBe(first.receipt.artifact.sha256);
      expect(JSON.parse(content)).toMatchObject({ runId: first.runId, output });
      expect((await second.request(`/v1/artifacts/${first.artifact.id}`, { headers: asReader })).status).toBe(404);
      expect((await run(item.experiment, { ...request, proofRequired: true })).status).toBe(409);
      expect((await run("unknown-model", { ...request, modelId: randomUUID() })).status).toBe(404);
      expect((await run("readonly", request, app, asReader)).status).toBe(403);
      const blocked = await (await run(item.experiment + "-proof", { ...request, proofRequired: true })).json();
      expect(blocked).toMatchObject({ result: { wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } }, receipt: null });
      const failed = await (await run(item.experiment + "-invalid", { ...request, input: { ...input, currency: "?" } })).json();
      expect(failed).toMatchObject({ result: { wire: { status: "failed" } }, receipt: null });
      if (item.experiment === "GF-M19") {
        const claims = input.claims.map((claim: { priority: number | null }, index: number) =>
          index === 4 ? { ...claim, priority: null } : claim);
        const unresolved = await (await run("unresolved-estate", { ...request, input: { ...input, claims } })).json();
        expect(unresolved.result).toMatchObject({ wire: { status: "blocked", reason: "blocked_unresolved_priorities" },
          artifacts: [{ role: "valuation_diagnostic", receiptId: unresolved.receipt.id }] });
        expect((await second.request(unresolved.artifact.uri, { headers })).status).toBe(200);

        // Select an actual provider-enrolled snapshot of the complete canonical input.
        const datasets = createProvisionedDatasetRepository(repo, { organizationId: org, subject });
        const dataset = { schemaVersion: "gefi.domain.v1", id: "valuation-input", scope, providerId: "valuation-provider",
          name: "Approved liquidation case", storageBoundary: "tenant",
          fields: [{ name: "valuation-input", type: "string", unit: "canonical JSON" }] };
        const policy = { schemaVersion: "gefi.domain.v1", id: "valuation-policy", datasetId: dataset.id, scope,
          providerId: dataset.providerId, version: 1, validFrom: "2024-01-01T00:00:00Z", expiresAt: "2099-12-01T00:00:00Z",
          retentionUntil: "2099-12-01T00:00:00Z", revoked: false, permittedUses: ["derived_artifact"],
          permittedOutputs: ["derived_artifact"], existingArtifactAction: "quarantine" };
        await datasets.register(dataset);
        const initialPolicy = await datasets.policy(policy);
        const original = { schemaVersion: "gefi.domain.v1", id: "liquidation-input-v1", datasetId: dataset.id, scope,
          providerId: dataset.providerId, policyDigest: initialPolicy, schemaDigest: await domainDigest("data-schema", dataset.fields),
          contentDigest: digest(canonical(input)), asOf: "2026-01-01T00:00:00Z",
          interval: { start: "2024-02-01T00:00:00Z", end: "2024-02-03T00:00:00Z" },
          records: [{ id: "private-source-id", eventTime: "2024-02-02T00:00:00Z", availableAt: "2024-02-03T00:00:00Z", vintageId: "v1" }],
          parentSnapshotId: null, correctionReason: null,
          quality: [{ checkId: "worked-valuation", status: "passed", limitation: "Public synthetic worked input" }] };
        const snapshot = await datasets.snapshot(original);
        const datasetPath = `/v1/projects/${project}/datasets`;
        expect(await (await app.request(datasetPath, { headers })).json()).toMatchObject({ datasets: [{ id: dataset.id }] });
        const selected = await (await app.request(`${datasetPath}/${dataset.id}?snapshotId=${original.id}&use=derived_artifact&output=derived_artifact`,
          { headers })).json();
        expect(selected).toMatchObject({ snapshot: { id: original.id, snapshotDigest: snapshot.snapshotDigest },
          decision: { status: "permitted" } });
        expect(JSON.stringify(selected)).not.toContain("private-source-id");
        const committed = { ...request, datasetSnapshotId: original.id };
        const scopedCounts = async () => (await sql`select
          (select count(*)::int from domain_run_manifests where organization_id=${org}) as manifests,
          (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
          (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`)[0];
        const before = await scopedCounts();
        const substitution = await run("substituted-input", { ...committed, input: { ...input, openingCashMinor: "1" } });
        expect(substitution.status).toBe(409);
        expect(await substitution.json()).toEqual({ error: "dataset_input_mismatch" });
        expect((await run("missing-snapshot", { ...committed, datasetSnapshotId: "unknown-snapshot" })).status).toBe(404);

        // The same provider and local IDs in another authorized project are independent.
        const secondScope = { ...scope, projectId: secondProject };
        await datasets.register({ ...dataset, scope: secondScope });
        const secondPolicy = await datasets.policy({ ...policy, scope: secondScope });
        const otherBytes = digest(canonical({ ...input, openingCashMinor: "1" }));
        const otherSnapshot = await datasets.snapshot({ ...original, scope: secondScope, policyDigest: secondPolicy, contentDigest: otherBytes });
        expect(otherSnapshot.snapshotDigest).not.toBe(snapshot.snapshotDigest);
        await datasets.snapshot({ ...otherSnapshot.body, id: "secondary-only" });
        const otherMetadata = await second.request(`/v1/projects/${secondProject}/datasets/${dataset.id}?snapshotId=${original.id}&use=derived_artifact&output=derived_artifact`,
          { headers });
        expect(otherMetadata.status).toBe(200);
        expect(await otherMetadata.json()).toMatchObject({
          snapshot: { snapshotDigest: otherSnapshot.snapshotDigest },
          decision: { status: "permitted", binding: { policyDigest: secondPolicy } },
        });
        expect((await run("other-project-source", { ...committed, datasetSnapshotId: "secondary-only" })).status).toBe(404);

        const later = await datasets.snapshot({ ...original, id: "after-valuation-day", asOf: "2026-01-02T00:00:00Z" });
        const lateRun = await run("late-source-cutoff", { ...committed, datasetSnapshotId: later.body.id });
        expect(lateRun.status).toBe(409);
        expect(await lateRun.json()).toEqual({ error: "dataset_after_valuation_date" });
        const malformedDate = await run("invalid-bound-date", { ...committed, input: { ...input, valuationDate: "2026-02-30" } });
        expect(malformedDate.status).toBe(400);
        const participant = { ...dataset, id: "participant-input", storageBoundary: "participant_local" };
        await datasets.register(participant);
        const participantPolicy = await datasets.policy({ ...policy, id: "participant-policy", datasetId: participant.id });
        await datasets.snapshot({ ...original, id: "participant-v1", datasetId: participant.id, policyDigest: participantPolicy });
        expect((await run("participant-input", { ...committed, datasetSnapshotId: "participant-v1" })).status).toBe(403);
        expect(await scopedCounts()).toEqual(before);

        const writes = await Promise.all([run("snapshot-run", committed), run("snapshot-run", committed, second)]);
        expect(writes.map(result => result.status).sort()).toEqual([200, 201]);
        const results = await Promise.all(writes.map(result => result.json()));
        const retained = results[0];
        expect(retained.receipt).toEqual(results[1].receipt);
        expect(await scopedCounts()).toEqual({
          manifests: before.manifests + 1, attempts: before.attempts + 1, receipts: before.receipts + 1,
        });
        expect(retained.manifest.body.datasets).toEqual([selected.decision.binding]);
        expect(retained.manifest.body.parameters).toMatchObject({ inputSha256: original.contentDigest, datasetValuationDate: "2026-01-01" });
        expect(retained.manifest.body.parameters).not.toHaveProperty("input");
        expect(retained.result.dataVersions).toEqual([original.id]);
        const readBack = await second.request(retained.artifact.uri, { headers });
        expect(readBack.status).toBe(200);
        const retainedBytes = Buffer.from(await readBack.arrayBuffer());
        expect(digest(retainedBytes)).toBe(retained.receipt.artifact.sha256);
        expect(JSON.parse(retainedBytes.toString())).toMatchObject({ output });
        expect((await second.request(retained.artifact.uri, { headers: asReader })).status).toBe(403);
        expect((await second.request(retained.artifact.uri.replace(`/projects/${project}/`, `/projects/${secondProject}/`), { headers })).status).toBe(404);
        const foreign = createApp(reopenedRepo, foreignOrg, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, producers);
        expect((await run("foreign-project", committed, foreign)).status).toBe(404);
        expect((await foreign.request(retained.artifact.uri, { headers })).status).toBe(404);
        expect((await foreign.request(`${datasetPath}/${dataset.id}`, { headers })).status).toBe(404);

        // Interrupt receipt insertion after the worker succeeds. All run writes must roll back.
        await sql`create function fixture_interrupt_valuation_receipt() returns trigger language plpgsql as $$
          begin raise exception 'fixture interrupted receipt insertion'; end $$`;
        await sql`create trigger fixture_interrupt_valuation_receipt before insert on domain_run_outputs
          for each row execute function fixture_interrupt_valuation_receipt()`;
        const beforeInterruption = await scopedCounts();
        try {
          const failedWrite = await run("interrupted-database-write", committed);
          expect(failedWrite.status).toBe(503);
          expect(await failedWrite.json()).toEqual({ error: "valuation_integrity_unavailable" });
          expect(await scopedCounts()).toEqual(beforeInterruption);
        } finally {
          await sql`drop trigger fixture_interrupt_valuation_receipt on domain_run_outputs`;
          await sql`drop function fixture_interrupt_valuation_receipt()`;
        }
        const recoveredWrite = await run("interrupted-database-write", committed, second);
        expect({ status: recoveredWrite.status, body: await recoveredWrite.json() }).toMatchObject({
          status: 201, body: { result: { wire: { status: "passed" }, dataVersions: [original.id] } },
        });

        // End the current authorization after a real worker outcome and before the API commits.
        const interrupted = new Map(producers);
        interrupted.set(item.version, { ...producer, async produce(input) {
          const outcome = await producer.produce(input);
          expect(outcome.exitCode).toBe(0);
          await datasets.policy({ ...policy, version: 2, revoked: true });
          return outcome;
        } });
        const racingApp = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, interrupted);
        const beforeRevocation = await scopedCounts();
        const raced = await run("snapshot-policy-race", committed, racingApp);
        expect(raced.status).toBe(403);
        expect(await raced.json()).toEqual({ error: "dataset_use_denied" });
        expect((await run("snapshot-run", committed, second)).status).toBe(403);
        expect((await second.request(retained.artifact.uri, { headers })).status).toBe(403);
        expect(await scopedCounts()).toEqual(beforeRevocation);

        // Re-enrollment and correction create new provenance rather than rewriting the old receipt.
        const policyDigest = await datasets.policy({ ...policy, version: 3 });
        const correctedInput = { ...input, openingCashMinor: "1" };
        const corrected = await datasets.snapshot({ ...original, id: "liquidation-input-v2", asOf: "2026-01-01T23:59:59Z",
          parentSnapshotId: original.id, correctionReason: "Corrected opening estate cash", policyDigest,
          contentDigest: digest(canonical(correctedInput)) });
        expect(corrected.snapshotDigest).not.toBe(snapshot.snapshotDigest);
        expect((await run("snapshot-run", committed, second)).status).toBe(403);
        const updated = await run("corrected-snapshot-run", { ...request, datasetSnapshotId: corrected.body.id, input: correctedInput }, second);
        expect({ status: updated.status, body: await updated.clone().json() }).toMatchObject({
          status: 201, body: { result: { wire: { status: "passed" }, dataVersions: [corrected.body.id] } },
        });
        const next = await updated.json();
        expect(next.manifest.manifestId).not.toBe(retained.manifest.manifestId);
        const nextArtifact = await app.request(next.artifact.uri, { headers });
        expect(nextArtifact.status).toBe(200);
        const nextBytes = Buffer.from(await nextArtifact.arrayBuffer());
        expect(digest(nextBytes)).toBe(next.receipt.artifact.sha256);
        expect(JSON.parse(nextBytes.toString()).output).not.toEqual(JSON.parse(retainedBytes.toString()).output);
        const evidencePath = process.env.TEST_VALUATION_EXAMPLES_DIR;
        if (evidencePath) {
          writeFileSync(join(evidencePath, "snapshot-valuations.json"), JSON.stringify({ retained, corrected: next }, null, 2) + "\n");
          writeFileSync(join(evidencePath, "corrected-valuation-artifact.json"), nextBytes);
        }
      }
      const examples = process.env.TEST_VALUATION_EXAMPLES_DIR;
      if (examples) {
        writeFileSync(join(examples, `${item.experiment}-request.json`), JSON.stringify(request, null, 2) + "\n");
        writeFileSync(join(examples, `${item.experiment}-response.json`), JSON.stringify({ runId: first.runId,
          manifest: first.manifest, attempt: first.attempt, result: first.result, receipt: first.receipt, artifact: first.artifact }, null, 2) + "\n");
      }
      const principal = { organizationId: org, subject };
      const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true,
        readPermittedArtifact: async () => { throw new Error("unexpected artifact fetch for a failed experiment"); } };
      const retryId = `${item.experiment}-failed-retry`;
      const stamp = new Date().toISOString();
      await createRunManifestRepository(repo, principal, services).attempt({
        id: retryId, runId: bundle.result.wire.runId, manifestId: admitted.manifestId, parentAttemptId: admitted.attemptId, createdAt: stamp,
      });
      await createExperimentEvidenceRepository(repo, principal, services).ingest({ ...bundle.result, scope,
        id: `${retryId}-result`, manifestId: admitted.manifestId, attemptId: retryId, parentAttemptId: admitted.attemptId,
        wire: { ...bundle.result.wire, status: "failed" }, artifacts: [], processExitCode: 1,
        states: { ...bundle.result.states, computation: "failed" }, startedAt: stamp, completedAt: stamp,
      });
      const superseded = await second.request(base, { headers });
      expect(await superseded.json()).toMatchObject({
        execution: { status: "blocked", reason: "valuation_activation_unavailable" },
        activations: expect.arrayContaining([expect.objectContaining({ activationId: active.activationId, reason: "superseded_by_later_attempt" })]),
      });
      expect((await run(`${item.experiment}-superseded`, request, second)).status).toBe(409);
      expect((await second.request(first.artifact.uri, { headers })).status).toBe(200);
      const revoked = await app.request(`${base}/activations/${active.activationId}/revocations`, {
        method: "POST", headers: { ...headers, "Idempotency-Key": item.experiment + "-revoke" }, body: '{"reason":"Fixture review expired"}',
      });
      expect(revoked.status).toBe(200);
      expect((await run(item.experiment + "-revoked")).status).toBe(409);
      await sql`update domain_project_grants set permissions=ARRAY['runs:read'] where project_id=${project} and user_id=${reader}`;
      expect((await second.request(first.artifact.uri, { headers: asReader })).status).toBe(403);
      await sql`update domain_project_grants set permissions=ARRAY['models:read','runs:read'] where project_id=${project} and user_id=${reader}`;
    }, 60_000);
  }
  it.runIf(restored)("reopens both executed outputs by their exact receipt after database restore", async () => {
    const rows = await sql`select o.receipt, m.manifest->'body'->'datasets'->0->>'snapshotId' as snapshot
      from domain_run_outputs o join domain_run_manifests m
      on m.id=o.manifest_id and m.organization_id=o.organization_id
      where m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1' order by o.receipt->>'modelVersionId'`;
    expect(rows).toHaveLength(6);
    for (const { receipt, snapshot } of rows) {
      const response = await second.request(`/v1/projects/${project}/receipts/${receipt.id}/artifact`, { headers });
      if (snapshot === "liquidation-input-v1") {
        expect(response.status).toBe(403);
        continue;
      }
      expect(response.status).toBe(200);
      expect(response.headers.get("x-content-sha256")).toBe(receipt.artifact.sha256);
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(bytes.length).toBe(receipt.artifact.bytes);
      expect(digest(bytes)).toBe(receipt.artifact.sha256);
      if (snapshot === "liquidation-input-v2") {
        const base = `/v1/projects/${project}`;
        const run = await second.request(`${base}/runs/${receipt.runId}`, { headers });
        expect(await run.json()).toMatchObject({
          runId: receipt.runId, manifestId: receipt.manifestId, modelVersionId: receipt.modelVersionId,
          attempts: [{ id: receipt.attemptId }],
        });
        const attempt = await (await second.request(`${base}/attempts/${receipt.attemptId}`, { headers })).json();
        expect(attempt).toMatchObject({ receipts: [receipt], evidence: { status: "passed" } });
        const evidence = await (await second.request(`${base}/evidence/${attempt.evidence.id}`, { headers })).json();
        expect(evidence).toMatchObject({ attemptId: receipt.attemptId, manifestId: receipt.manifestId, dataVersions: [snapshot] });
        const evidencePath = process.env.TEST_VALUATION_EXAMPLES_DIR;
        if (evidencePath) expect(bytes.equals(readFileSync(join(evidencePath, "corrected-valuation-artifact.json")))).toBe(true);
      }
    }
  });
});
