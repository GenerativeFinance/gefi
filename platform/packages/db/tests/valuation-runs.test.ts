import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { once } from "node:events";
import { buffer } from "node:stream/consumers";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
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
  { experiment: "GF-M21", version: "merger-1_0_0", study: "merger", caseId: "stub-period-mixed-deal",
    variants: ["funding-gap"] },
  { experiment: "GF-M22", version: "accretion-dilution-1_0_0", study: "accretion-dilution", caseId: "stub-period-dilution",
    variants: ["zero-baseline", "negative-baseline", "blocked-funding"] },
] as const;
type TransactionCase = { id: string; input: Record<string, unknown>; observed: Record<string, unknown> };

describe.runIf(database)("activated valuation runs in PostgreSQL", () => {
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

      const study = "study" in item
        ? (JSON.parse(readFileSync(join(root, "services/quant-engine/tests/reference_studies",
          `${item.study}-2026-12-04-observed.json`), "utf8")).cases as TransactionCase[])
        : [];
      const primary = "study" in item ? study.find(row => row.id === item.caseId)! : undefined;
      const example = "example" in item ? JSON.parse(readFileSync(join(root, "docs/financial/examples", item.example), "utf8"))
        : { input: primary!.input, output: primary!.observed };
      const { input, output } = example.cases?.[0] ?? example;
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
      const evidence = await app.request(`/v1/projects/${project}/evidence/${admitted.resultId}`, { headers });
      expect(evidence.status).toBe(200);
      expect(await evidence.json()).toMatchObject({ wire: { status: "passed" }, experimentId: item.experiment });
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
      }
      if ("variants" in item) {
        for (const variant of item.variants) {
          const { input: candidate, observed } = study.find(row => row.id === variant)!;
          const response = await run(`${item.experiment}-${variant}`, { ...request, input: candidate });
          expect(response.status).toBe(201);
          const runRecord = await response.json();
          expect(runRecord.result.wire.status).toBe(variant.includes("funding") ? "blocked" : "passed");
          const retained = await second.request(runRecord.artifact.uri, { headers: asReader });
          expect(retained.status).toBe(200);
          const bytes = await retained.text();
          expect(digest(bytes)).toBe(runRecord.receipt.artifact.sha256);
          expect(JSON.parse(bytes).output).toEqual(observed);
        }
        const browserUrl = process.env.TEST_VALUATION_BROWSER_URL;
        if (browserUrl) {
          const port = Number(process.env.TEST_VALUATION_BROWSER_API_PORT);
          const server = createServer(async (request, response) => {
            try {
              const method = request.method!;
              const webResponse = await app.fetch(new Request(`http://127.0.0.1:${port}${request.url}`, {
                headers: new Headers(request.headers as Record<string, string>),
                method,
                body: method === "GET" || method === "HEAD" ? undefined : await buffer(request),
              }));
              response.writeHead(webResponse.status, Object.fromEntries(webResponse.headers));
              response.end(Buffer.from(await webResponse.arrayBuffer()));
            } catch {
              response.writeHead(500).end();
            }
          });
          const directory = mkdtempSync(join(tmpdir(), "gefi-transaction-browser-"));
          try {
            server.listen(port, "127.0.0.1");
            await once(server, "listening");
            const cases = item.experiment === "GF-M21"
              ? [{ key: item.experiment, input, status: "passed", text: ["150 / 150", "100 / 65", "165 / 165", "15", "184 / 365", "190729 / 196300"] }]
              : [
                { key: item.experiment, input, status: "passed", text: ["7852 / 73", "190729 / 196300"] },
                { key: `${item.experiment}-zero-baseline`, input: study.find(row => row.id === "zero-baseline")!.input,
                  status: "passed", text: ["207 / 1000", "Undefined because standalone EPS is zero"] },
                { key: `${item.experiment}-negative-baseline`, input: study.find(row => row.id === "negative-baseline")!.input,
                  status: "passed", text: ["-1 / 2", "-293 / 1000", "Withheld because percentage accretion is misleading when standalone EPS is negative"] },
              ];
            const fixturePath = join(directory, "fixture.json");
            writeFileSync(fixturePath, JSON.stringify({
              project, modelId: model, tag: producer.tag, experiment: item.experiment, evidenceId: admitted.resultId,
              scenarios: [...cases, { key: `${item.experiment}-proof`, input, proofRequired: true, status: "blocked", text: [] }],
            }));
            const { stdout } = await promisify(execFile)(process.execPath, [join(root, "apps/web/scripts/transaction-workspace-check.mjs")], {
              timeout: 40_000, env: { ...process.env, WORKSPACE_URL: browserUrl, TRANSACTION_BROWSER_FIXTURE: fixturePath },
            });
            console.log(stdout.trim());
          } finally {
            server.closeAllConnections();
            await new Promise(resolve => server.close(resolve));
            rmSync(directory, { force: true, recursive: true });
          }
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
  it.runIf(restored)("reopens executed outputs by their exact receipt after database restore", async () => {
    const rows = await sql`select o.receipt from domain_run_outputs o join domain_run_manifests m
      on m.id=o.manifest_id and m.organization_id=o.organization_id
      where m.manifest->'body'->'parameters'->>'execution'='catalogue_valuation_v1' order by o.receipt->>'modelVersionId'`;
    expect(rows).toHaveLength(9);
    for (const { receipt } of rows) {
      const response = await second.request(`/v1/projects/${project}/receipts/${receipt.id}/artifact`, { headers });
      expect(response.status).toBe(200);
      expect(response.headers.get("x-content-sha256")).toBe(receipt.artifact.sha256);
      expect(digest(await response.text())).toBe(receipt.artifact.sha256);
    }
  });
});
