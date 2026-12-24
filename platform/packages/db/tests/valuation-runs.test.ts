import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { runProducerCommand } from "../../../apps/api/src/cash-producer.js";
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
import { MANIFEST_V2, Attempt, OutputReceipt, verifyManifest } from "../../schemas/src/domain/manifests.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";

const database = process.env.TEST_VALUATION_DATABASE_URL;
const restored = process.env.TEST_VALUATION_RESTORED === "1";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const org = "e4110000-0000-4000-8000-000000000001";
const foreignOrg = "e4110000-0000-4000-8000-000000000005";
const user = "e4110000-0000-4000-8000-000000000002";
const reader = "e4110000-0000-4000-8000-000000000003";
const model = "e4110000-0000-4000-8000-000000000004";
const admin = "e4110000-0000-4000-8000-000000000006";
const project = "valuation-fixture";
const secondProject = "valuation-secondary";
const scope = { tenantId: org, projectId: project };
const subject = "github|8011";
const readerSubject = "github|8012";
const adminSubject = "github|8013";
const headers = { Authorization: "Bearer gho_valuationOwner", "Content-Type": "application/json" };
const asReader = { ...headers, Authorization: "Bearer gho_valuationReader" };
const asAdmin = { ...headers, Authorization: "Bearer gho_valuationAdmin" };
const security: ApiSecurity = {
  mode: "authenticated", audience: "valuation-test",
  verifyIdentity: async request => ({ active: true, credential_type: "user",
    claims: { iss: "https://github.com", sub: request.headers.get("authorization") === asReader.Authorization ? readerSubject :
        request.headers.get("authorization") === asAdmin.Authorization ? adminSubject : subject,
      aud: "valuation-test", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }),
};
const cases = [
  { experiment: "GF-M19", version: "liquidation-1_0_0", example: "gfm19-worked-example.json" },
  // GF-M32 runs against model version 1, so it precedes GF-M20, whose scenario checks save later model versions.
  { experiment: "GF-M32", version: "vc-valuation-1_0_0", example: "vc-valuation-2026-12-04-observed.json" },
  { experiment: "GF-M20", version: "real-options-1_0_0", example: "gfm20-worked-example.json" },
  { experiment: "GF-M25", version: "spin-off-1_0_0", example: "spin-off-worked-example.json" },
  { experiment: "GF-M26", version: "carve-out-1_0_0", example: "carve-out-worked-example.json" },
] as const;

const loadVentureStudy = (example: string) => JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies", example), "utf8")).cases;

function expectVentureReconciliations(output: {
  impliedPreMoneyMinor: string; impliedPostMoneyMinor: string;
  impliedPostMoneyExactMinor: { numerator: string; denominator: string };
  retention: { numerator: string; denominator: string };
  requiredCurrentOwnership: { numerator: string; denominator: string };
  requiredExitOwnership: { numerator: string; denominator: string };
}, investmentMinor: string) {
  expect(BigInt(output.impliedPreMoneyMinor) + BigInt(investmentMinor)).toBe(BigInt(output.impliedPostMoneyMinor));
  const [post, current, retained, exit] = [output.impliedPostMoneyExactMinor, output.requiredCurrentOwnership, output.retention, output.requiredExitOwnership]
    .map(ratio => ({ n: BigInt(ratio.numerator), d: BigInt(ratio.denominator) }));
  expect(post.n * current.n).toBe(BigInt(investmentMinor) * post.d * current.d);
  expect(current.n * retained.n * exit.d).toBe(exit.n * current.d * retained.d);
}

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
      (${user},'valuation-owner@example.test','Owner',${subject}), (${reader},'valuation-reader@example.test','Reader',${readerSubject}),
      (${admin},'valuation-admin@example.test','Admin',${adminSubject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner'), (${org},${reader},'viewer'), (${org},${admin},'admin'), (${foreignOrg},${user},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project}), (${org},${secondProject}), (${foreignOrg},${project})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${user},ARRAY['models:read','models:write','models:activate','runs:read','runs:write','evidence:read','evidence:write','datasets:read','datasets:write']),
      (${org},${project},${reader},ARRAY['models:read','runs:read']),
      (${org},${project},${admin},ARRAY['models:read','models:write']),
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

      const ventureStudy = item.experiment === "GF-M32" ? loadVentureStudy(item.example) : undefined;
      const ventureCase = ventureStudy?.find((sample: { id: string }) => sample.id === "reference-two-round-dilution");
      const example = ventureCase ? { input: ventureCase.input, output: ventureCase.observed } :
        JSON.parse(readFileSync(join(root, "docs/financial/examples", item.example), "utf8"));
      const worked = example.cases?.[0] ?? example;
      const carveOut = item.experiment === "GF-M26";
      const input = carveOut
        ? { ...worked.input, dependencies: worked.input.dependencies.map((dependency: { status: string }) =>
            ({ ...dependency, status: "resolved" })) }
        : worked.input;
      const output = carveOut
        ? { ...worked.expected, computationStatus: "computed", unresolvedDependencyIds: [], unresolvedDiligenceCount: 0 }
        : worked.output ?? worked.expected;
      // The real-options case before these leaves the shared workspace model at its third reviewed revision.
      const modelVersion = carveOut || item.experiment === "GF-M25" ? 3 : 1;
      // GF-M32 runs before the real-options case revises the workspace model, so it still uses revision 1.
      const request = { modelId: model, modelVersion: ventureCase ? 1 : modelVersion, input, proofRequired: false };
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
      expect(first.attempt).toEqual(repeat.attempt);
      expect(first.manifest.manifestId).toBe(repeat.manifest.manifestId);
      expect(await sql`select count(*)::int as total from domain_run_attempts where organization_id=${org} and run_id=${first.runId}`)
        .toEqual([{ total: 1 }]);
      expect(first.result.wire.status).toBe("passed");
      expect(first.manifest.body.parameters).toMatchObject({ configuration: producer.configuration, activationId: active.activationId });
      expect(first.manifest.body.environmentDigest).toBe(producer.environmentDigest);
      const artifact = await second.request(first.artifact.uri, { headers: asReader });
      expect(artifact.status).toBe(200);
      const content = await artifact.text();
      expect(digest(content)).toBe(first.receipt.artifact.sha256);
      expect(JSON.parse(content)).toMatchObject({ runId: first.runId, output });
      if (carveOut || item.experiment === "GF-M25") expect(JSON.parse(content).output).toEqual(output);
      expect((await second.request(`/v1/artifacts/${first.artifact.id}`, { headers: asReader })).status).toBe(404);
      expect((await run(item.experiment, { ...request, proofRequired: true })).status).toBe(409);
      expect((await run("unknown-model", { ...request, modelId: randomUUID() })).status).toBe(404);
      const beforeDenied = await sql`select count(*)::int as total from domain_run_attempts where organization_id=${org}`;
      expect((await run("readonly", request, app, asReader)).status).toBe(403);
      expect(await sql`select count(*)::int as total from domain_run_attempts where organization_id=${org}`).toEqual(beforeDenied);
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
        const datasets = createProvisionedDatasetRepository(repo, { organizationId: org, subject }, undefined, TEST_SOURCES);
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
        const snapshot = await datasets.snapshot(original, testSource());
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
        const otherSnapshot = await datasets.snapshot({ ...original, scope: secondScope, policyDigest: secondPolicy, contentDigest: otherBytes }, testSource());
        expect(otherSnapshot.snapshotDigest).not.toBe(snapshot.snapshotDigest);
        await datasets.snapshot({ ...otherSnapshot.body, id: "secondary-only" }, testSource());
        const otherMetadata = await second.request(`/v1/projects/${secondProject}/datasets/${dataset.id}?snapshotId=${original.id}&use=derived_artifact&output=derived_artifact`,
          { headers });
        expect(otherMetadata.status).toBe(200);
        expect(await otherMetadata.json()).toMatchObject({
          snapshot: { snapshotDigest: otherSnapshot.snapshotDigest },
          decision: { status: "permitted", binding: { policyDigest: secondPolicy } },
        });
        expect((await run("other-project-source", { ...committed, datasetSnapshotId: "secondary-only" })).status).toBe(404);

        const later = await datasets.snapshot({ ...original, id: "after-valuation-day", asOf: "2026-01-02T00:00:00Z" }, testSource());
        const lateRun = await run("late-source-cutoff", { ...committed, datasetSnapshotId: later.body.id });
        expect(lateRun.status).toBe(409);
        expect(await lateRun.json()).toEqual({ error: "dataset_after_valuation_date" });
        const malformedDate = await run("invalid-bound-date", { ...committed, input: { ...input, valuationDate: "2026-02-30" } });
        expect(malformedDate.status).toBe(400);
        const participant = { ...dataset, id: "participant-input", storageBoundary: "participant_local" };
        await datasets.register(participant);
        const participantPolicy = await datasets.policy({ ...policy, id: "participant-policy", datasetId: participant.id });
        await datasets.snapshot({ ...original, id: "participant-v1", datasetId: participant.id, policyDigest: participantPolicy }, testSource());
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
        // #1266: the input came from the snapshot, so the manifest says so with the snapshot's own as-of.
        expect(retained.manifest.body).toMatchObject({ manifestVersion: MANIFEST_V2, inputs: [{ name: "valuation_input", origin: "source_snapshot",
          sha256: original.contentDigest, asOf: original.asOf, dataset: selected.decision.binding }] });
        // The first run of this case sent the same bytes without the snapshot: they are only what the caller typed in.
        const typed = await (await run(item.experiment, request)).json();
        expect(typed.manifest.body).toMatchObject({ manifestVersion: MANIFEST_V2, datasets: [], inputs: [{ name: "valuation_input", origin: "caller_supplied",
          sha256: original.contentDigest, asOf: null, dataset: null }] });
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

        // #1265: the manifest of this run holds only its input's digest, so a replay needs the same bytes supplied again.
        const replay = async (key: string, body: unknown, target = app) => {
          const response = await target.request(`${base}/runs/${retained.runId}/replays`,
            { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) });
          return { status: response.status, body: await response.json() };
        };
        await sql`update domain_project_grants set permissions = permissions || ARRAY['replay:read','replay:run']
          where organization_id=${org} and project_id=${project} and user_id=${user}`;
        const notStored = { status: 503, body: { output: null, runner: null, replay: { status: "blocked", reason: "input_not_stored", outputDigest: null } } };
        expect(await replay("snapshot-replay-no-input", { mode: "exact_replay" })).toMatchObject({ ...notStored,
          body: { ...notStored.body, replay: { ...notStored.body.replay, inputMatch: null } } });
        expect(await replay("snapshot-replay-other-input", { mode: "exact_replay", input: { ...input, openingCashMinor: "1" } })).toMatchObject({ ...notStored,
          body: { ...notStored.body, replay: { ...notStored.body.replay, inputMatch: false } } });
        expect(await replay("snapshot-replay", { mode: "exact_replay", input })).toMatchObject({ status: 200, body: {
          attempt: { parentAttemptId: retained.attempt.id, manifestId: retained.manifest.manifestId },
          replay: { status: "passed", inputMatch: true, outputMatch: true, outputDigest: retained.receipt.artifact.sha256 } } });
        expect(JSON.stringify(await sql`select binding, result from domain_valuation_replays`)).not.toContain("openingCashMinor");
        await sql`update domain_project_grants set permissions = array_remove(permissions, 'datasets:read')
          where organization_id=${org} and project_id=${project} and user_id=${user}`;
        expect((await replay("snapshot-replay-no-dataset-grant", { mode: "exact_replay", input })).status).toBe(404);
        await sql`update domain_project_grants set permissions = permissions || ARRAY['datasets:read']
          where organization_id=${org} and project_id=${project} and user_id=${user}`;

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
        expect(await replay("snapshot-replay-revoked", { mode: "exact_replay", input })).toEqual({ status: 403, body: { error: "dataset_use_denied" } });
        expect(await scopedCounts()).toEqual(beforeRevocation);
        await sql`update domain_project_grants set permissions = array_remove(array_remove(permissions, 'replay:read'), 'replay:run')
          where organization_id=${org} and project_id=${project} and user_id=${user}`;

        // Re-enrollment and correction create new provenance rather than rewriting the old receipt.
        const policyDigest = await datasets.policy({ ...policy, version: 3 });
        const correctedInput = { ...input, openingCashMinor: "1" };
        const corrected = await datasets.snapshot({ ...original, id: "liquidation-input-v2", asOf: "2026-01-01T23:59:59Z",
          parentSnapshotId: original.id, correctionReason: "Corrected opening estate cash", policyDigest,
          contentDigest: digest(canonical(correctedInput)) }, testSource());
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
      if (item.experiment === "GF-M32") {
        const observed = JSON.parse(content).output;
        expect(observed).toEqual(output);
        expect(observed).toMatchObject({
          impliedPreMoneyMinor: "500", impliedPostMoneyMinor: "600", feasibility: "feasible",
          retention: { numerator: "3", denominator: "5" },
          requiredCurrentOwnership: { numerator: "1", denominator: "6" },
          requiredExitOwnership: { numerator: "1", denominator: "10" },
          prePlusInvestmentResidualMinor: "0", targetProceedsResidualExactMinor: { numerator: "0", denominator: "1" },
        });
        expectVentureReconciliations(observed, input.investmentMinor);
        expect(first.manifest.body).toMatchObject({ modelDefinitionId: "model-vc-method-valuation", modelVersionId: item.version,
          sourceRevision: "2abe4c40457c3ecf4fc5372892b9a078a11c73db", datasets: [], engine: producer.engine });
        expect(failed).toMatchObject({ result: { wire: { reason: "valuation_input_invalid" }, processExitCode: null } });

        for (const [caseId, status, reason] of [["full-future-dilution", "inconclusive", "full_future_dilution"],
          ["ownership-above-one", "blocked", "infeasible_ownership_above_one"]] as const) {
          const reference = ventureStudy.find((sample: { id: string }) => sample.id === caseId);
          const applied = await run(caseId, { ...request, input: reference.input });
          expect(applied.status).toBe(201);
          const diagnostic = await applied.json();
          expect(diagnostic.result).toMatchObject({ wire: { status, reason }, processExitCode: 0,
            artifacts: [{ role: "valuation_diagnostic", receiptId: diagnostic.receipt.id }] });
          const delivered = await second.request(diagnostic.artifact.uri, { headers: asReader });
          expect(delivered.status).toBe(200);
          const bytes = await delivered.text();
          expect(digest(bytes)).toBe(diagnostic.receipt.artifact.sha256);
          const actual = JSON.parse(bytes).output;
          expect(actual).toEqual(reference.observed);
          if (caseId === "ownership-above-one") expectVentureReconciliations(actual, reference.input.investmentMinor);
          else expect(actual).toMatchObject({ computationStatus: "undefined", impliedPreMoneyMinor: null,
            impliedPostMoneyMinor: null, requiredCurrentOwnership: null });
        }

        const noEquity = { ...request, input: { ...input, exitNetDebtMinor: "10000" } };
        const zero = await run("no-exit-equity", noEquity);
        expect(zero.status).toBe(201);
        const diagnostic = await zero.json();
        expect(diagnostic.result).toMatchObject({ wire: { status: "inconclusive", reason: "no_exit_equity" }, processExitCode: 0,
          artifacts: [{ role: "valuation_diagnostic", receiptId: diagnostic.receipt.id }] });
        const retried = await run("no-exit-equity", noEquity, second);
        expect(retried.status).toBe(200);
        expect(await retried.json()).toMatchObject({ attempt: diagnostic.attempt, receipt: diagnostic.receipt });
        const zeroArtifact = await second.request(diagnostic.artifact.uri, { headers: asReader });
        expect(zeroArtifact.status).toBe(200);
        const zeroBytes = await zeroArtifact.text();
        expect(digest(zeroBytes)).toBe(diagnostic.receipt.artifact.sha256);
        expect(JSON.parse(zeroBytes).output).toMatchObject({
          computationStatus: "undefined", reason: "no_exit_equity", impliedPreMoneyMinor: null, impliedPostMoneyMinor: null,
          requiredCurrentOwnership: null, exitEquityValueExactMinor: { numerator: "0", denominator: "1" },
          retention: { numerator: "3", denominator: "5" },
        });
      }
      if (item.experiment === "GF-M25") {
        const periods = input.periods.map((period: Record<string, unknown>, index: number) =>
          index === 0 ? { ...period, spinOneTimeCostMinor: "500" } : period);
        const reply = await run("spin-underfunded", { ...request, input: { ...input, periods } });
        expect(reply.status).toBe(201);
        const underfunded = await reply.json();
        expect(underfunded.result).toMatchObject({ wire: { status: "blocked", reason: "blocked_funding" },
          artifacts: [{ role: "valuation_diagnostic", receiptId: underfunded.receipt.id }] });
        const diagnostic = await second.request(underfunded.artifact.uri, { headers: asReader });
        expect(diagnostic.status).toBe(200);
        const body = await diagnostic.text();
        expect(digest(body)).toBe(underfunded.receipt.artifact.sha256);
        expect(JSON.parse(body).output.periods[0]).toMatchObject({ spinFundingGapMinor: "370", combinedResidualMinor: "0" });
      }
      if (carveOut) {
        const unmapped = { id: "unmapped-1", kind: "cost", perimeter: "unmapped", poolId: null, amountMinor: "1" };
        const diagnostics = [
          { reason: "computed_with_diligence_gaps", input: worked.input, expected: worked.expected },
          { reason: "blocked_unmapped_ledger", input: { ...input, ledgerLines: [...input.ledgerLines, unmapped] },
            expected: { columns: null, separation: null, unmappedLedgerIds: [unmapped.id], unresolvedDiligenceCount: 1 } },
        ];
        for (const diagnostic of diagnostics) {
          const response = await run(diagnostic.reason, { ...request, input: diagnostic.input });
          expect(response.status).toBe(201);
          const recorded = await response.json();
          expect(recorded.result).toMatchObject({ wire: { status: "blocked", reason: diagnostic.reason },
            artifacts: [{ role: "valuation_diagnostic", receiptId: recorded.receipt.id }] });
          const readback = await second.request(recorded.artifact.uri, { headers: asReader });
          expect(readback.status).toBe(200);
          const body = await readback.text();
          expect(digest(body)).toBe(recorded.receipt.artifact.sha256);
          expect(JSON.parse(body).output).toMatchObject({ ...diagnostic.expected, computationStatus: diagnostic.reason });
        }
      }
      const examples = process.env.TEST_VALUATION_EXAMPLES_DIR;
      if (examples) {
        writeFileSync(join(examples, `${item.experiment}-request.json`), JSON.stringify(request, null, 2) + "\n");
        writeFileSync(join(examples, `${item.experiment}-response.json`), JSON.stringify({ runId: first.runId,
          manifest: first.manifest, attempt: first.attempt, result: first.result, receipt: first.receipt, artifact: first.artifact }, null, 2) + "\n");
      }
      const listUrl = `${base}/runs?modelId=${model}`;
      const history = await second.request(listUrl, { headers });
      expect(history.status).toBe(200);
      expect(history.headers.get("cache-control")).toBe("private, no-store");
      const full = await history.json();
      expect(full).toMatchObject({ modelId: model, modelVersionId: item.version, next: null,
        runs: expect.arrayContaining([expect.objectContaining({ runId: first.runId, attemptId: first.attempt.id,
          manifestId: first.manifest.manifestId, status: "passed" }), expect.objectContaining({ status: "blocked" }),
          expect.objectContaining({ status: "failed" })]) });
      expect(full.runs.find((run: { runId: string }) => run.runId === bundle.result.wire.runId)).toBeUndefined();
      expect(Object.keys(full.runs[0]).sort()).toEqual(["attemptId", "createdAt", "manifestId", "revision", "runId", "scenarioId", "status"]);
      const page = await (await app.request(listUrl + "&limit=1", { headers })).json();
      expect(page).toMatchObject({ runs: [full.runs[0]], next: full.runs[0].runId });
      const remainder = await (await second.request(listUrl + `&after=${page.next}`, { headers })).json();
      expect(remainder.runs).toEqual(full.runs.slice(1));
      expect(await (await unconfigured.request(listUrl, { headers })).json()).toEqual(full);
      const readerHistory = await (await second.request(listUrl, { headers: asReader })).json();
      expect(readerHistory.runs).toEqual(full.runs.map((run: object) => ({ ...run, status: null })));
      expect((await app.request(listUrl + `&after=${"0".repeat(64)}`, { headers })).status).toBe(404);
      expect((await app.request(listUrl + "&limit=51", { headers })).status).toBe(400);
      expect((await app.request(`${base}/runs?modelId=${randomUUID()}`, { headers })).status).toBe(404);
      expect((await app.request(listUrl.replace(project, "ungranted-project"), { headers })).status).toBe(404);

      if (item.experiment === "GF-M20") {
        async function interruptedWorker(cancel: boolean) {
          const directory = mkdtempSync(join(tmpdir(), "gefi-valuation-worker-test-"));
          const marker = join(directory, "worker-pid");
          const controller = new AbortController();
          try {
            const interrupted = new Map(producers);
            interrupted.set(item.version, { ...producer, async produce(_input, signal) {
              const child = await runProducerCommand(process.env.TEST_VALUATION_PYTHON!, [
                "-I", "-S", "-c",
                "import os, pathlib, sys, time; pathlib.Path(sys.argv[1]).write_text(str(os.getpid())); time.sleep(90)",
                marker,
              ], 4096, undefined, signal);
              return { reason: "valuation_producer_execution_failed", exitCode: child.exitCode };
            } });
            const api = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, undefined, undefined, interrupted);
            const key = cancel ? "cancel-valuation-worker" : "kill-valuation-worker";
            const pending = api.request(new Request(`http://local.test${base}/runs`, {
              method: "POST", headers: { ...headers, "Idempotency-Key": key },
              body: JSON.stringify(request), signal: controller.signal,
            }));
            let worker = 0;
            for (let wait = 0; wait < 200 && !worker; wait++) {
              try { worker = Number(readFileSync(marker, "utf8")); }
              catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
              if (!worker) await delay(10);
            }
            expect(worker).toBeGreaterThan(1);
            if (cancel) controller.abort();
            else process.kill(worker, "SIGKILL");
            const response = await pending;
            expect(response.status).toBe(201);
            const observed = await response.json();
            expect(observed).toMatchObject({ receipt: null, artifact: null, result: {
              wire: { status: "failed", reason: cancel ? "valuation_request_cancelled" : "valuation_producer_execution_failed" },
              processExitCode: null,
            } });
            expect(() => process.kill(worker, 0)).toThrow(/ESRCH/);
            const replay = await run(key, request, second);
            expect(replay.status).toBe(200);
            expect(await replay.json()).toMatchObject({ replayed: true, attempt: observed.attempt, result: observed.result, receipt: null });
          } finally {
            controller.abort();
            rmSync(directory, { recursive: true, force: true });
          }
        }
        await interruptedWorker(true);
        await interruptedWorker(false);

        const createScenario = await app.request(`/v1/models/${model}/scenarios`, {
          method: "POST", headers, body: JSON.stringify({ name: "Asset value sensitivity" }),
        });
        expect(createScenario.status).toBe(201);
        const scenario = await createScenario.json();
        const bound = { ...request, scenarioId: scenario.id };
        const unavailable = await run("scenario-before-review", bound);
        expect(unavailable.status).toBe(409);
        expect(await unavailable.json()).toEqual({ error: "valuation_scenario_binding_unavailable" });
        const confirm = async (assetValue: number, revision: number) => {
          const proposal = await app.request("/v1/ai/tools/add_assumption", { method: "POST",
            headers: { ...headers, "Idempotency-Key": `scenario-assumption-${revision}`, "X-GeFi-Tool-Source": `Approved asset value v${revision}` },
            body: JSON.stringify({ modelId: model, scenarioId: scenario.id, key: "asset_value_minor", value: assetValue, unit: "currency" }),
          });
          expect(proposal.status).toBe(201);
          const change = await proposal.json();
          const review = await second.request(`/v1/ai/changes/${change.id}/review`, { method: "POST", headers: asAdmin,
            body: JSON.stringify({ decision: "approve", reason: "Independent asset valuation review" }),
          });
          expect(review.status).toBe(200);
          const applyUrl = `/v1/ai/changes/${change.id}/apply`;
          const applications = await Promise.all([app.request(applyUrl, { method: "POST", headers, body: "{}" }),
            second.request(applyUrl, { method: "POST", headers, body: "{}" })]);
          expect(applications.map(response => response.status)).toEqual([200, 200]);
          const replies = await Promise.all(applications.map(response => response.json()));
          expect(replies[0]).toEqual(replies[1]);
          expect(replies[0]).toMatchObject({ applied: true, modelId: model, version: revision });
          return replies[0].artifact.sha256;
        };
        const datasets = createProvisionedDatasetRepository(repo, { organizationId: org, subject }, undefined, TEST_SOURCES);
        const dataset = { schemaVersion: "gefi.domain.v1", id: "scenario-valuation-input", scope, providerId: "valuation-provider",
          name: "Reviewed real-options scenario inputs", storageBoundary: "tenant",
          fields: [{ name: "valuation-input", type: "string", unit: "canonical JSON" }] };
        await datasets.register(dataset);
        const policyDigest = await datasets.policy({ schemaVersion: "gefi.domain.v1", id: "scenario-valuation-policy", datasetId: dataset.id, scope,
          providerId: dataset.providerId, version: 1, validFrom: "2024-01-01T00:00:00Z", expiresAt: "2099-12-01T00:00:00Z",
          retentionUntil: "2099-12-01T00:00:00Z", revoked: false, permittedUses: ["derived_artifact"],
          permittedOutputs: ["derived_artifact"], existingArtifactAction: "quarantine" });
        const originalSource = { schemaVersion: "gefi.domain.v1", id: "real-options-input-v2", datasetId: dataset.id, scope,
          providerId: dataset.providerId, policyDigest, schemaDigest: await domainDigest("data-schema", dataset.fields),
          contentDigest: digest(canonical(input)), asOf: `${input.valuationDate}T12:00:00Z`,
          interval: { start: "2024-02-01T00:00:00Z", end: "2024-02-03T00:00:00Z" },
          records: [{ id: "real-options-input", eventTime: "2024-02-02T00:00:00Z", availableAt: "2024-02-03T00:00:00Z", vintageId: "v2" }],
          parentSnapshotId: null, correctionReason: null,
          quality: [{ checkId: "worked-valuation", status: "passed", limitation: "Public synthetic worked input" }] };
        await datasets.snapshot(originalSource, testSource());
        const originalValue = Number(input.assetValueMinor);
        const sha2 = await confirm(originalValue, 2);
        const original = await (await run("scenario-v2", { ...bound, modelVersion: 2, datasetSnapshotId: originalSource.id })).json();
        expect(original).toMatchObject({ result: { wire: { status: "passed" }, dataVersions: [originalSource.id] }, manifest: { body: {
          datasets: [{ snapshotId: originalSource.id }], parameters: {
          modelVersion: 2, inputSha256: originalSource.contentDigest, modelSnapshotDigest: sha2, scenario: { scenarioId: scenario.id, inputField: "assetValueMinor",
            amountMinor: input.assetValueMinor, source: "Approved asset value v2" },
        } } } });
        expect(original.manifest.body.inputs).toEqual([
          { name: "valuation_input", origin: "source_snapshot", sha256: originalSource.contentDigest, asOf: originalSource.asOf, dataset: original.manifest.body.datasets[0] },
          { name: "scenario_assumption", origin: "caller_supplied", asOf: null, dataset: null,
            sha256: await domainDigest("valuation-scenario-assumption-v1", original.manifest.body.parameters.scenario) }]);
        const firstBytes = await (await second.request(original.artifact.uri, { headers })).text();
        expect(digest(firstBytes)).toBe(original.receipt.artifact.sha256);

        const updatedValue = originalValue + 2500;
        const sha3 = await confirm(updatedValue, 3);
        const stale = await run("stale-scenario", { ...bound, modelVersion: 2 });
        expect(stale.status).toBe(409);
        expect(await stale.json()).toEqual({ error: "valuation_model_revision_changed" });
        const substituted = await run("scenario-unapproved-value", { ...bound, modelVersion: 3 });
        expect(substituted.status).toBe(409);
        expect(await substituted.json()).toEqual({ error: "valuation_scenario_input_mismatch" });
        expect((await run("foreign-scenario", { ...bound, modelVersion: 3, scenarioId: randomUUID() })).status).toBe(404);
        const laterInput = { ...input, assetValueMinor: String(updatedValue) };
        const currentSource = await datasets.snapshot({ ...originalSource, id: "real-options-input-v3", contentDigest: digest(canonical(laterInput)),
          asOf: `${input.valuationDate}T13:00:00Z`, parentSnapshotId: originalSource.id, correctionReason: "Approved revised input",
          records: originalSource.records.map(record => ({ ...record, vintageId: "v3" })) }, testSource());
        const mismatchedSource = await run("revised-scenario-old-source", { ...bound, modelVersion: 3,
          input: laterInput, datasetSnapshotId: originalSource.id });
        expect(mismatchedSource.status).toBe(409);
        expect(await mismatchedSource.json()).toEqual({ error: "dataset_input_mismatch" });
        const newer = await (await run("scenario-v3", { ...bound, modelVersion: 3,
          input: laterInput, datasetSnapshotId: currentSource.body.id })).json();
        expect(newer).toMatchObject({ result: { wire: { status: "passed" }, dataVersions: [currentSource.body.id] }, manifest: { body: {
          datasets: [{ snapshotId: currentSource.body.id }], parameters: {
          modelVersion: 3, inputSha256: currentSource.body.contentDigest, modelSnapshotDigest: sha3, scenario: { scenarioId: scenario.id, amountMinor: String(updatedValue) },
        } } } });
        const secondBytes = await (await second.request(newer.artifact.uri, { headers })).text();
        expect(digest(secondBytes)).toBe(newer.receipt.artifact.sha256);
        expect(JSON.parse(firstBytes).output.underlyingStaticNpvMinor).toBe(originalValue);
        expect(JSON.parse(secondBytes).output.underlyingStaticNpvMinor).toBe(updatedValue);
        expect(await (await second.request(original.artifact.uri, { headers })).text()).toBe(firstBytes);
        // PostgreSQL refuses the write. Inject a same-length read fault at the repository boundary
        // to check that the actual scoped download also fails closed if storage returns changed bytes.
        const damaged = "[" + firstBytes.slice(1);
        await expect(sql`update artifacts set content=${damaged} where id=${original.receipt.artifact.id}`)
          .rejects.toMatchObject({ code: "23514" });
        const faultingReader: typeof reopenedRepo = {
          ...reopenedRepo,
          transaction: (tenant, work) => reopenedRepo.transaction(tenant, async state => {
            const readView = structuredClone(state);
            const artifact = readView.artifacts.find(row => row.id === original.receipt.artifact.id);
            if (artifact) artifact.content = damaged;
            return work(readView);
          }),
        };
        const faultingApp = createApp(faultingReader, org, security);
        const corrupted = await faultingApp.request(original.artifact.uri, { headers });
        expect(corrupted.status).toBe(503);
        expect(await corrupted.json()).toEqual({ error: "evidence_integrity_unavailable" });
        expect(await (await second.request(original.artifact.uri, { headers })).text()).toBe(firstBytes);
        const scenarioHistory = await (await second.request(listUrl + `&scenarioId=${scenario.id}`, { headers })).json();
        expect(scenarioHistory.runs).toMatchObject([
          { runId: newer.runId, scenarioId: scenario.id, revision: { status: "current", used: { modelVersion: 3, snapshotDigest: sha3 } } },
          { runId: original.runId, scenarioId: scenario.id, revision: { status: "stale", used: { modelVersion: 2, snapshotDigest: sha2 },
            current: { modelVersion: 3, snapshotDigest: sha3 } } },
        ]);
        expect((await sql`select count(*)::int as total from model_versions where model_id=${model}`)[0].total).toBe(3);
        expect((await sql`select count(*)::int as total from organizations where id=${org}`)[0].total).toBe(1);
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
      const currentRequest = item.experiment === "GF-M20" ? { ...request, modelVersion: 3 } : request;
      const supersededRun = await run(`${item.experiment}-superseded`, currentRequest, second);
      expect(supersededRun.status).toBe(409);
      expect(await supersededRun.json()).toEqual({ error: "valuation_activation_unavailable" });
      expect((await second.request(first.artifact.uri, { headers })).status).toBe(200);
      const revoked = await app.request(`${base}/activations/${active.activationId}/revocations`, {
        method: "POST", headers: { ...headers, "Idempotency-Key": item.experiment + "-revoke" }, body: '{"reason":"Fixture review expired"}',
      });
      expect(revoked.status).toBe(200);
      expect((await run(item.experiment + "-revoked", currentRequest)).status).toBe(409);
      await sql`update domain_project_grants set permissions=ARRAY['runs:read'] where project_id=${project} and user_id=${reader}`;
      expect((await second.request(first.artifact.uri, { headers: asReader })).status).toBe(403);
      expect((await second.request(listUrl, { headers: asReader })).status).toBe(404);
      await sql`update domain_project_grants set permissions=ARRAY['models:read','runs:read'] where project_id=${project} and user_id=${reader}`;
    }, 60_000);
  }
  it.runIf(restored)("reopens the executed valuations and diagnostics by their exact receipts after database restore", async () => {
    const rows = await sql`select o.receipt, m.manifest->'body'->'datasets'->0->>'snapshotId' as snapshot
      from domain_run_outputs o join domain_run_manifests m
      on m.id=o.manifest_id and m.organization_id=o.organization_id
      join domain_run_attempts a on a.id=o.attempt_id and a.organization_id=o.organization_id and a.parent_attempt_id is null
      where m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1' order by o.receipt->>'modelVersionId'`;
    // The one exact replay (#1265) has its own receipt, for a child attempt and the original's artifact.
    expect(await sql`select r.result->>'status' as status, o.receipt->'artifact' = source.receipt->'artifact' as same
      from domain_valuation_replays r join domain_run_outputs o on o.id=r.output_receipt_id
      join domain_run_outputs source on source.attempt_id=r.original_attempt_id`).toEqual([{ status: "passed", same: true }]);
    // Eight liquidation and real-options receipts, four VC receipts, the spin-off output and funding
    // diagnostic, and the carve-out output with its two diagnostics.
    expect(rows).toHaveLength(17);
    const ventureOutcomes: string[] = [];
    for (const { receipt, snapshot } of rows) {
      const base = `/v1/projects/${project}`;
      const venture = receipt.modelVersionId === "vc-valuation-1_0_0";
      if (venture) {
        const detail = await unconfigured.request(`${base}/runs/${receipt.runId}`, { headers });
        expect(detail.status).toBe(200);
        expect(await detail.json()).toMatchObject({ runId: receipt.runId, manifestId: receipt.manifestId,
          modelVersionId: receipt.modelVersionId, attempts: [{ id: receipt.attemptId }] });
        const attempt = await unconfigured.request(`${base}/attempts/${receipt.attemptId}`, { headers });
        expect(attempt.status).toBe(200);
        expect(await attempt.json()).toMatchObject({ receipts: [receipt] });
        const metadata = await unconfigured.request(`${base}/receipts/${receipt.id}`, { headers });
        expect(metadata.status).toBe(200);
        expect(await metadata.json()).toEqual(receipt);
      }
      const response = await (venture ? unconfigured : second).request(`${base}/receipts/${receipt.id}/artifact`, { headers });
      if (snapshot === "liquidation-input-v1") {
        expect(response.status).toBe(403);
        continue;
      }
      expect(response.status).toBe(200);
      expect(response.headers.get("x-content-sha256")).toBe(receipt.artifact.sha256);
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(bytes.length).toBe(receipt.artifact.bytes);
      expect(digest(bytes)).toBe(receipt.artifact.sha256);
      if (venture) {
        const { output } = JSON.parse(bytes.toString());
        ventureOutcomes.push(output.computationStatus === "undefined" ? output.reason : output.feasibility);
      }
      if (snapshot === "liquidation-input-v2") {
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
    expect(ventureOutcomes.sort()).toEqual(["feasible", "full_future_dilution", "infeasible_ownership_above_one", "no_exit_equity"]);
  });

  it.runIf(restored)("discovers saved valuations and reopens the same run, attempt, and receipt after restore", async () => {
    const prior = await sql`select o.receipt from domain_run_outputs o join domain_run_manifests m
      on m.id=o.manifest_id and m.organization_id=o.organization_id
      where o.organization_id=${org} and o.receipt->>'modelVersionId'='real-options-1_0_0'
        and m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1'
        and m.manifest->'body'->'parameters'->'scenario' is null`;
    expect(prior).toHaveLength(1);
    const receipt = OutputReceipt.parse(prior[0].receipt);
    const base = `/v1/projects/${project}`;
    const history = await unconfigured.request(`${base}/model-registry/real-options-1_0_0/runs?modelId=${model}`, { headers });
    expect(history.status).toBe(200);
    const list = await history.json();
    expect(list.runs).toHaveLength(7);
    expect(list.runs).toEqual(expect.arrayContaining([expect.objectContaining({
      runId: receipt.runId, manifestId: receipt.manifestId, attemptId: receipt.attemptId, status: "passed",
    })]));
    const attempt = await unconfigured.request(`${base}/attempts/${receipt.attemptId}`, { headers });
    expect(await attempt.json()).toMatchObject({ receipts: [receipt] });
    // #82: the reopened run names the model it was pinned to; this run had no scenario.
    const reopened = await (await unconfigured.request(`${base}/runs/${receipt.runId}`, { headers })).json();
    expect(reopened).toMatchObject({ runId: receipt.runId, manifestId: receipt.manifestId,
      pin: { status: "pinned", modelId: model, scenarioId: null }, inputs: [{ name: "valuation_input" }] });
    const artifact = await unconfigured.request(`${base}/receipts/${receipt.id}/artifact`, { headers });
    expect(artifact.status).toBe(200);
    expect(digest(Buffer.from(await artifact.arrayBuffer()))).toBe(receipt.artifact.sha256);

    const [scenario] = await sql`select id from scenarios where model_id=${model} and name='Asset value sensitivity'`;
    const comparison = await (await unconfigured.request(
      `${base}/model-registry/real-options-1_0_0/runs?modelId=${model}&scenarioId=${scenario.id}`, { headers })).json();
    expect(comparison.runs).toMatchObject([
      { scenarioId: scenario.id, revision: { status: "current", used: { modelVersion: 3 } } },
      { scenarioId: scenario.id, revision: { status: "stale", used: { modelVersion: 2 } } },
    ]);
    const scenarioRuns: { runId: string; attemptId: string; manifestId: string; revision: { used: { modelVersion: number; snapshotDigest: string } } }[] = comparison.runs;
    for (const [index, entry] of scenarioRuns.entries()) {
      // #82: each reopened run reads back the same model revision and scenario the history list reports for it.
      const reopenedRun = await (await unconfigured.request(`${base}/runs/${entry.runId}`, { headers })).json();
      expect(reopenedRun).toMatchObject({ runId: entry.runId, manifestId: entry.manifestId, pin: { status: "pinned", modelId: model,
        modelVersion: entry.revision.used.modelVersion, modelSnapshotDigest: entry.revision.used.snapshotDigest, scenarioId: scenario.id } });
      const savedAttempt = await (await unconfigured.request(`${base}/attempts/${entry.attemptId}`, { headers })).json();
      const saved = OutputReceipt.parse(savedAttempt.receipts[0]);
      expect(saved.manifestId).toBe(entry.manifestId);
      const evidence = await (await unconfigured.request(`${base}/evidence/${savedAttempt.evidence.id}`, { headers })).json();
      expect(evidence).toMatchObject({ attemptId: entry.attemptId, manifestId: entry.manifestId,
        dataVersions: [["real-options-input-v3"], ["real-options-input-v2"]][index] });
      const downloaded = await unconfigured.request(`${base}/receipts/${saved.id}/artifact`, { headers });
      const bytes = Buffer.from(await downloaded.arrayBuffer());
      expect(downloaded.status).toBe(200);
      expect(digest(bytes)).toBe(saved.artifact.sha256);
      expect(JSON.parse(bytes.toString()).output.underlyingStaticNpvMinor).toBe([12500, 10000][index]);
    }
  });

  it.runIf(restored)("continues scenario history across tied timestamps and intervening writes", async () => {
    const [scenario] = await sql`select id from scenarios where model_id=${model} and name='Asset value sensitivity'`;
    const listUrl = `/v1/projects/${project}/model-registry/real-options-1_0_0/runs?modelId=${model}`;
    const scenarioUrl = listUrl + `&scenarioId=${scenario.id}`;
    const read = async (url: string) => {
      const response = await unconfigured.request(url, { headers });
      expect(response.status).toBe(200);
      return response.json();
    };
    const historical = await read(scenarioUrl);
    expect(historical.runs).toHaveLength(2);
    const direct = (await read(listUrl)).runs.find((row: { scenarioId: string | null }) => row.scenarioId === null);
    expect(direct).toBeDefined();
    const tiedTime = Date.parse(historical.runs[0].createdAt) + 1000;
    const timestamp = new Date(tiedTime).toISOString();
    const manifests = createRunManifestRepository(repo, { organizationId: org, subject }, {
      resolveGrants: resolveProjectGrants, checkBindings: () => true,
      readPermittedArtifact: async () => { throw new Error("history must not fetch artifacts"); },
    });
    const addRun = (runId: string, manifestId: string, createdAt = timestamp) => manifests.attempt({
      id: randomUUID(), runId, manifestId, parentAttemptId: null, createdAt,
    });
    const scenarioManifest = historical.runs[0].manifestId;
    const firstId = "a".repeat(64);
    const otherId = "ab".repeat(32);
    const nextId = "b".repeat(64);
    await addRun(nextId, scenarioManifest);
    await addRun(otherId, direct.manifestId);
    await addRun(firstId, scenarioManifest);
    expect((await read(listUrl)).runs.slice(0, 3).map((row: { runId: string }) => row.runId))
      .toEqual([firstId, otherId, nextId]);

    const pageUrl = scenarioUrl + "&limit=1";
    const first = await read(pageUrl);
    expect(first).toMatchObject({ modelId: model, modelVersionId: "real-options-1_0_0",
      runs: [{ runId: firstId, createdAt: timestamp, scenarioId: scenario.id }], next: firstId });
    const addedId = "c".repeat(64);
    const addedAfterCursorId = "bc".repeat(32);
    await addRun(addedId, scenarioManifest, new Date(tiedTime + 1000).toISOString());
    await addRun(addedAfterCursorId, scenarioManifest);
    expect((await read(pageUrl)).runs[0].runId).toBe(addedId);
    const second = await read(pageUrl + `&after=${first.next}`);
    expect(second).toMatchObject({ runs: [{ runId: nextId, createdAt: timestamp, scenarioId: scenario.id }], next: nextId });
    const third = await read(pageUrl + `&after=${second.next}`);
    expect(third).toMatchObject({
      runs: [{ runId: addedAfterCursorId, createdAt: timestamp, scenarioId: scenario.id }], next: addedAfterCursorId,
    });
    const fourth = await read(pageUrl + `&after=${third.next}`);
    expect(fourth).toMatchObject({ runs: [historical.runs[0]], next: historical.runs[0].runId });
    const last = await read(pageUrl + `&after=${fourth.next}`);
    expect(last).toMatchObject({ runs: [historical.runs[1]], next: null });
    expect((await unconfigured.request(pageUrl + `&after=${otherId}`, { headers })).status).toBe(404);

    for (const repeated of [`scenarioId=${randomUUID()}`, `modelId=${model}`, `after=${nextId}`, "limit=2"]) {
      const ambiguous = await unconfigured.request(pageUrl + `&after=${first.next}&${repeated}`, { headers });
      expect(ambiguous.status).toBe(400);
      expect(await ambiguous.json()).toEqual({ error: "invalid_valuation_history_query" });
    }
  }, 15_000);

  // #1231 part 2: every surface that serves a stored valuation run rechecks current authorization on each read.
  // Case ids SR-01 to SR-04 are stable so a later gate can require them by name. Revocation on the next request is
  // #61's rule, applied here to stored runs. Each case puts back what it removed, so the rest of the suite is unchanged.
  async function storedRun() {
    const [row] = await sql`select o.receipt, m.manifest->'body'->'parameters' as parameters
      from domain_run_outputs o join domain_run_manifests m on m.id=o.manifest_id and m.organization_id=o.organization_id
      where o.organization_id=${org} and o.receipt->>'modelVersionId'='real-options-1_0_0'
        and m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1' order by o.receipt->>'runId' limit 1`;
    const receipt = OutputReceipt.parse(row.receipt);
    const base = `/v1/projects/${project}`;
    const attempt = await (await unconfigured.request(`${base}/attempts/${receipt.attemptId}`, { headers })).json();
    // The surfaces that serve a stored run: history list, reopen, attempt, receipt, evidence and artifact download.
    const surfaces = {
      list: `${base}/model-registry/real-options-1_0_0/runs?modelId=${model}`,
      reopen: `${base}/runs/${receipt.runId}`,
      attempt: `${base}/attempts/${receipt.attemptId}`,
      receipt: `${base}/receipts/${receipt.id}`,
      evidence: `${base}/evidence/${attempt.evidence.id}`,
      artifact: `${base}/receipts/${receipt.id}/artifact`,
    };
    // Values private to this stored run: its identifiers and digests, the scenario's recorded source, and a result
    // value from the artifact bytes. None may appear in a denial or in another workspace.
    const artifact = JSON.parse(Buffer.from(await (await unconfigured.request(surfaces.artifact, { headers })).arrayBuffer()).toString());
    const privateValues = [receipt.runId, receipt.id, receipt.manifestId, receipt.attemptId, attempt.evidence.id,
      receipt.artifact.sha256, row.parameters.inputSha256, row.parameters.requestDigest, row.parameters.scenario.source,
      `"underlyingStaticNpvMinor":${JSON.stringify(artifact.output.underlyingStaticNpvMinor)}`];
    expect(privateValues.every(value => typeof value === "string" && value.length > 8)).toBe(true);
    type Read = { status: number; text: string };
    const readAll = async (target = unconfigured): Promise<Record<string, Read>> => Object.fromEntries(await Promise.all(Object.entries(surfaces).map(
      async ([name, path]) => { const response = await target.request(path, { headers }); return [name, { status: response.status, text: await response.text() }]; })));
    // The same app instance serves every read, so a denial after a success could only be skipped through a cache.
    const expectServed = async () => {
      for (const [name, read] of Object.entries(await readAll())) expect({ name, status: read.status }).toEqual({ name, status: 200 });
    };
    const expectHidden = (name: string, text: string) => {
      for (const value of privateValues) expect({ name, leaked: text.includes(value) }).toEqual({ name, leaked: false });
    };
    const expectDenied = (reads: Record<string, Read>, status: number, error: string) => {
      for (const [name, read] of Object.entries(reads)) {
        // A recoverable denial: one status and JSON error code, and nothing else.
        expect({ name, status: read.status, body: JSON.parse(read.text) }).toEqual({ name, status, body: { error } });
        expectHidden(name, read.text);
      }
    };
    return { readAll, expectServed, expectDenied };
  }

  it("#1231 SR-01: removing the membership denies every stored-run read on the next request, and re-adding restores it", async () => {
    const { readAll, expectServed, expectDenied } = await storedRun();
    await expectServed();
    // Removing the membership also removes the member's project and provider grants (the foreign keys cascade).
    const grants = await sql`select * from domain_project_grants where organization_id=${org} and user_id=${user}`;
    const providerGrants = await sql`select * from domain_dataset_provider_grants where organization_id=${org} and user_id=${user}`;
    const [membership] = await sql`delete from memberships where organization_id=${org} and user_id=${user} returning *`;
    try {
      expect(await sql`select 1 from domain_project_grants where organization_id=${org} and user_id=${user}`).toHaveLength(0);
      expectDenied(await readAll(), 403, "membership_required");
    } finally {
      await sql`insert into memberships ${sql(membership)}`;
      await sql`insert into domain_project_grants ${sql(grants)}`;
      if (providerGrants.length) await sql`insert into domain_dataset_provider_grants ${sql(providerGrants)}`;
    }
    await expectServed();
  }, 30_000);

  it("#1231 SR-02: revoking the project grant denies every stored-run read without disclosure, and restoring it serves them", async () => {
    const { readAll, expectServed, expectDenied } = await storedRun();
    await expectServed();
    await sql`update domain_project_grants set revoked_at=now() where organization_id=${org} and project_id=${project} and user_id=${user}`;
    try {
      expectDenied(await readAll(), 404, "not_found");
    } finally {
      await sql`update domain_project_grants set revoked_at=null where organization_id=${org} and project_id=${project} and user_id=${user}`;
    }
    await expectServed();
  }, 30_000);

  it("#1231 SR-03: after a tenant switch, the same person sees nothing of workspace A's stored run in workspace B", async () => {
    const { readAll, expectServed, expectDenied } = await storedRun();
    await expectServed();
    // The same subject owns another organization holding a project with the same id, and asks it for A's model and
    // run ids. Workspace B neither serves them nor says they exist.
    const foreign = createApp(reopenedRepo, foreignOrg, security);
    expectDenied(await readAll(foreign), 404, "not_found");
    await expectServed();
  }, 30_000);

  it("#1231 SR-04: an identity with no membership in the organization is denied every stored-run read", async () => {
    const { readAll, expectServed, expectDenied } = await storedRun();
    const stranger = createApp(reopenedRepo, org, { ...security, verifyIdentity: async () => ({ active: true, credential_type: "user",
      claims: { iss: "https://github.com", sub: "github|8099", aud: "valuation-test",
        iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }) });
    expectDenied(await readAll(stranger), 403, "membership_required");
    await expectServed();
  }, 30_000);
});
