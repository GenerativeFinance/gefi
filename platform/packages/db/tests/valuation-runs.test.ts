import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createExperimentEvidenceRepository } from "../../../apps/api/src/experiment-evidence.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { createRunManifestRepository } from "../../../apps/api/src/run-manifests.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { postgresRepository } from "../src/repository.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";
import { ExperimentResult } from "../../schemas/src/domain/evidence.js";
import { Attempt, OutputReceipt, verifyManifest } from "../../schemas/src/domain/manifests.js";

const database = process.env.TEST_VALUATION_DATABASE_URL;
const restored = process.env.TEST_VALUATION_RESTORED === "1";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const org = "e4110000-0000-4000-8000-000000000001";
const user = "e4110000-0000-4000-8000-000000000002";
const reader = "e4110000-0000-4000-8000-000000000003";
const model = "e4110000-0000-4000-8000-000000000004";
const project = "valuation-fixture";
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
  { experiment: "GF-M25", version: "spin-off-1_0_0", example: "spin-off-worked-example.json" },
  { experiment: "GF-M26", version: "carve-out-1_0_0", example: "carve-out-worked-example.json" },
  { experiment: "GF-M47", version: "lease-buy-1_0_0", example: "lease-buy-worked-example.json" },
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
    await sql`insert into organizations(id,name,slug) values (${org},'Valuations','valuation-fixture')`;
    await sql`insert into users(id,email,display_name,identity_subject) values
      (${user},'valuation-owner@example.test','Owner',${subject}), (${reader},'valuation-reader@example.test','Reader',${readerSubject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner'), (${org},${reader},'viewer')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${user},ARRAY['models:read','models:write','models:activate','runs:read','runs:write','evidence:read','evidence:write']),
      (${org},${project},${reader},ARRAY['models:read','runs:read'])`;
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
      const worked = example.cases?.[0] ?? example;
      const carveOut = item.experiment === "GF-M26";
      const input = carveOut
        ? { ...worked.input, dependencies: worked.input.dependencies.map((dependency: { status: string }) =>
            ({ ...dependency, status: "resolved" })) }
        : worked.input;
      const output = carveOut
        ? { ...worked.expected, computationStatus: "computed", unresolvedDependencyIds: [], unresolvedDiligenceCount: 0 }
        : worked.output ?? worked.expected;
      const request = { modelId: model, modelVersion: 1, input, proofRequired: false };
      const run = (key: string, value = request, target = app, useHeaders = headers) => target.request(`${base}/runs`, {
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
      if (["GF-M25", "GF-M26", "GF-M47"].includes(item.experiment)) expect(JSON.parse(content).output).toEqual(output);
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
      if (item.experiment === "GF-M47") {
        const invalid = await run("lease-refund-over-deposit", { ...request, input: { ...input, leaseDepositRefundMinor: "999" } });
        expect(invalid.status).toBe(201);
        expect(await invalid.json()).toMatchObject({ result: {
          wire: { status: "failed", reason: "LEASE_DEPOSIT_OR_TERMINATION_TERMS" }, artifacts: [],
        }, receipt: null });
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
  it.runIf(restored)("reopens executed outputs and diagnostics by their exact receipts after database restore", async () => {
    const rows = await sql`select o.receipt from domain_run_outputs o join domain_run_manifests m
      on m.id=o.manifest_id and m.organization_id=o.organization_id
      where m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1' order by o.receipt->>'modelVersionId'`;
    expect(rows).toHaveLength(cases.length + 4);
    for (const { receipt } of rows) {
      const response = await second.request(`/v1/projects/${project}/receipts/${receipt.id}/artifact`, { headers });
      expect(response.status).toBe(200);
      expect(response.headers.get("x-content-sha256")).toBe(receipt.artifact.sha256);
      expect(digest(await response.text())).toBe(receipt.artifact.sha256);
    }
  });
});
