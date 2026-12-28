import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect, it } from "vitest";
import { adoptionInput, verifyAdmissionBundle } from "../../../ci/gfm-admission-bundle.mts";
import { createApp } from "../../../apps/api/src/index.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { supportsValuationVersion, valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { postgresRepository } from "../src/repository.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(root, path));
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const archived = read("ci/fixtures/gfm-admission-GF-M48.json");
const construction = read("services/quant-engine/tests/reference_studies/debt-construction-capitalization-2026-12-07-observed.json");
const candidateId = "debt-construction-capitalization-1_0_0";
const candidateTag = "debt-construction-capitalization-1.0.0";

it("keeps the two retained debt artifacts independently identified without promoting construction to admitted evidence", async () => {
  const v1 = await adoptionInput(JSON.parse(archived.toString()), read("services/quant-engine/gefi_quant/debt.py"));
  expect(hash(archived)).toBe("68b4c2ff8b33667ba4e14570bdb3133ec03c709d9dde752dbefdc4a23fa1be33");
  expect(hash(construction)).toBe("46e3eec2db70dad408453ff681f9d1f73a7bbe3f20d800d9be08793bde5f02fe");
  expect(v1.bundle.receipt.modelVersionId).toBe("debt-1_0_0");
  const record = JSON.parse(construction.toString());
  expect(record.cases).toHaveLength(3);
  for (const row of record.cases) {
    expect(row.observed.modelVersion).toBe(candidateTag);
    expect(row.observed.experimentStatus).toBe("not_run");
    expect(row.observed.configurationSha256).toMatch(/^[a-f0-9]{64}$/);
  }
  await expect(verifyAdmissionBundle(record)).rejects.toThrow("gfm_bundle_view");
});

// This optional live diagnostic is explicitly separate from ordinary archived readback.
// Set TEST_DEBT_DATABASE_URL to a fresh disposable database; never use a shared database.
const database = process.env.TEST_DEBT_DATABASE_URL;
if (database) it("retains v1 through the PostgreSQL API while the separate construction version remains unavailable", async () => {
  const sql = postgres(database);
  const repo = postgresRepository(database);
  const reopened = postgresRepository(database);
  const org = randomUUID(), user = randomUUID(), model = randomUUID();
  const subject = `github|${BigInt("0x" + user.replaceAll("-", ""))}`;
  const project = `debt-fixture-${org}`;
  const scope = { tenantId: org, projectId: project };
  const headers = { Authorization: "Bearer gho_debtSyntheticFixture", "Content-Type": "application/json" };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "debt-fixture", verifyIdentity: async request => {
    if (request.headers.get("authorization") !== headers.Authorization) return { active: false };
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject,
      aud: "debt-fixture", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } };
  } };
  try {
    if (!process.env.TEST_DEBT_PYTHON) throw new Error("TEST_DEBT_PYTHON required for the live runtime diagnostic");
    const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_DEBT_PYTHON });
    expect(producers?.size).toBeGreaterThan(0);
    expect(producers?.has(candidateId)).toBe(false);
    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Synthetic debt fixture',${project})`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${user},${user + '@example.test'},'Fixture',${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
    await sql`insert into domain_projects(organization_id,id) values (${org},${project})`;
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values
      (${org},${project},${user},ARRAY['models:read','models:write','runs:read','runs:write','evidence:read','evidence:write'])`;
    const content = '{"scope":"permitted_synthetic_debt_fixture"}';
    await repo.transaction(org, async state => {
      const stamp = new Date(), artifact = randomUUID();
      state.models.push({ id: model, organizationId: org, projectId: project, name: "Synthetic debt", version: 1,
        status: "draft", contentHash: hash(content), createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot",
        content, sha256: hash(content), mediaType: "application/json", createdBy: user, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: hash(content),
        artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });
    const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
    const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    const second = createApp(reopened, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    const base = `/v1/projects/${project}`;
    const adopted = await app.request(`${base}/model-evidence/admission-bundles`, {
      method: "POST", headers: { ...headers, "X-Content-SHA256": hash(archived) }, body: new Uint8Array(archived),
    });
    expect({ status: adopted.status, body: await adopted.clone().json() }).toMatchObject({ status: 201,
      body: { version: { id: "debt-1_0_0", tag: "debt-1.0.0" }, meaning: "experiment_result_in_project_not_activation" } });
    const adoption = await adopted.json();
    const bundle = await verifyAdmissionBundle(JSON.parse(archived.toString()));
    const definitions = validateRegistry(catalogue);
    const registry = createRegistryModelVersions(repo, { organizationId: org, subject }, {
      resolveGrants: resolveProjectGrants, resolveDefinition: id => definitions.find(row => row.id === id), approveImplementation: () => false,
    });
    const protocol = read("evaluation/gfm_protocols/GF-M48.json");
    // A historical experiment descriptor only, not a construction declaration or execution approval.
    const v1 = { schemaVersion: "gefi.domain.v1", id: bundle.producer.modelVersionId,
      definitionId: bundle.producer.modelDefinitionId, version: bundle.producer.version, engine: bundle.producer.engine,
      configuration: { id: "debt-v1-frozen-protocol", sha256: hash(protocol), bytes: protocol.length, mediaType: "application/json" },
      environment: { id: "debt-v1-admission-environment", sha256: bundle.environment.digest, bytes: 0, mediaType: "application/json" },
      acceptedEvidenceIds: [adoption.resultId], capabilities: ["deterministic"] };
    await registry.append(scope, v1);
    const uri = `${base}/receipts/${adoption.receipt.id}/artifact`;
    const before = await second.request(uri, { headers });
    expect(before.status).toBe(200);
    const originalBytes = await before.text();
    expect(hash(originalBytes)).toBe(bundle.report.sha256);
    const constructEngine = read("services/quant-engine/gefi_quant/debt_construction.py");
    await expect(registry.append(scope, { ...v1, id: candidateId, version: candidateTag,
      engine: { id: "gefi_quant-debt_construction", sha256: hash(constructEngine), bytes: constructEngine.length, mediaType: "text/x-python" },
    })).rejects.toThrow("model_version_evidence_unavailable");
    const beforeCounts = await sql`select (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
      (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`;
    const post = async (version: string, input: unknown) => second.request(`${base}/model-registry/${version}/runs`, {
      method: "POST", headers: { ...headers, "Idempotency-Key": `synthetic-${version}` },
      body: JSON.stringify({ modelId: model, modelVersion: 1, input, proofRequired: false }),
    });
    const v1Input = JSON.parse(read("services/quant-engine/tests/reference_studies/debt-2026-12-04-inputs.json").toString()).cases[0].input;
    const unavailableV1 = await post(v1.id, v1Input);
    expect(unavailableV1.status).toBe(409);
    // debt-1.0.0 can run (next test), but not from this historical descriptor: it names a protocol, not the declaration.
    expect(await unavailableV1.json()).toEqual({ error: "valuation_version_binding_mismatch" });
    const unavailableConstruction = await post(candidateId, JSON.parse(construction.toString()).cases[0].input);
    expect(unavailableConstruction.status).toBe(404);
    expect(await unavailableConstruction.json()).toEqual({ error: "not_found" });
    expect(supportsValuationVersion(candidateId)).toBe(false);
    const afterCounts = await sql`select (select count(*)::int from domain_run_attempts where organization_id=${org}) as attempts,
      (select count(*)::int from domain_run_outputs where organization_id=${org}) as receipts`;
    expect(afterCounts).toEqual(beforeCounts);
    const after = await second.request(uri, { headers });
    expect(after.status).toBe(200);
    expect(await after.text()).toBe(originalBytes);
    const detail = await second.request(`${base}/model-registry/${v1.id}`, { headers });
    expect(await detail.json()).toMatchObject({ version: { id: "debt-1_0_0", version: "debt-1.0.0" }, evidenceStatus: "bound" });
    const record = { scope: "synthetic_loopback_identity_real_postgresql_hono_request_no_listener",
      sourceRevision: process.env.TEST_DEBT_SOURCE_REVISION ?? null, postgres: (await sql`select version()`)[0].version,
      configuredRuntime: [...producers!].map(([versionId, producer]) => ({ versionId, environmentDigest: producer.environmentDigest })),
      historical: { originalManifestId: bundle.manifest.manifestId, projectedManifestId: adoption.manifestId,
        attemptId: adoption.attemptId, receiptId: adoption.receipt.id, modelVersionId: bundle.receipt.modelVersionId,
        reportSha256: hash(originalBytes), beforeStatus: before.status, afterStatus: after.status },
      construction: { producerTag: candidateTag, registryCandidateId: candidateId, archiveSha256: hash(construction),
        admittedEvidence: false, newServiceReceipt: null, registryAppendError: "model_version_evidence_unavailable",
        runStatus: unavailableConstruction.status, runError: "not_found", stage: "model_registry_lookup", executionBegan: false },
      v1Run: { status: unavailableV1.status, error: "valuation_version_binding_mismatch", stage: "execution_eligibility", executionBegan: false },
      beforeCounts, afterCounts, limits: ["Repository reopen is not PostgreSQL restart or restore.",
        "Fixture identity verifier and permitted invented inputs; no production identity or deployed execution claim."] };
    if (process.env.TEST_DEBT_OBSERVATION) writeFileSync(process.env.TEST_DEBT_OBSERVATION, JSON.stringify(record, null, 2) + "\n");
  } finally { await Promise.all([repo.close(), reopened.close(), sql.end()]); }
}, 60_000);

// GF-M48 (#160): `debt-1.0.0` in one project, from adopted evidence to stored results, on the recorded synthetic study.
if (database) it("runs debt-1.0.0 in a project on adopted evidence and an activation, and stores the recorded study's results", async () => {
  const sql = postgres(database), repo = postgresRepository(database);
  const org = randomUUID(), user = randomUUID(), model = randomUUID(), versionId = "debt-1_0_0";
  const subject = `github|${BigInt("0x" + user.replaceAll("-", ""))}`;
  const headers = { Authorization: "Bearer gho_debtRunFixture", "Content-Type": "application/json" };
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "debt-run", verifyIdentity: async request =>
    request.headers.get("authorization") !== headers.Authorization ? { active: false }
      : { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject, aud: "debt-run",
        iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } } };
  type Case = { id: string; input: Record<string, unknown>; observed: Record<string, unknown> };
  const cases: Case[] = JSON.parse(read("services/quant-engine/tests/reference_studies/debt-2026-12-04-observed.json").toString()).cases;
  try {
    const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_DEBT_PYTHON });
    const producer = producers!.get(versionId)!;
    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Debt runs',${`debt-runs-${org}`})`;
    await sql`insert into users(id,email,display_name,identity_subject) values (${user},${user + "@example.test"},'Fixture',${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${user},'owner')`;
    const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
    const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
    const post = (path: string, key: string, body: unknown) =>
      app.request(path, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify(body) });
    const created = await post("/v1/projects", "debt-runs", { name: "Debt runs" });
    expect(created.status).toBe(201);
    const { projectId } = await created.json();
    const content = '{"fixture":"debt-runs"}', stamp = new Date(), snapshot = randomUUID();
    await repo.transaction(org, async state => {
      state.models.push({ id: model, organizationId: org, projectId, name: "Debt runs", version: 1, status: "draft",
        contentHash: hash(content), createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: snapshot, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot",
        content, sha256: hash(content), mediaType: "application/json", createdBy: user, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: hash(content),
        artifactUri: `/v1/artifacts/${snapshot}`, createdAt: stamp });
    });
    const base = `/v1/projects/${projectId}/model-registry/${versionId}`;
    let sent = 0;
    const run = (input: unknown, proofRequired = false) => post(`${base}/runs`, `debt-${++sent}`, { modelId: model, modelVersion: 1, input, proofRequired });

    // Evidence, version and activation are three separate steps. None of them can be skipped.
    expect((await run(cases[0]!.input)).status).toBe(404);
    const adopted = await app.request(`/v1/projects/${projectId}/model-evidence/admission-bundles`, {
      method: "POST", headers: { ...headers, "X-Content-SHA256": hash(archived) }, body: new Uint8Array(archived) });
    expect(adopted.status).toBe(201);
    const { resultId } = await adopted.json();
    const added = await post(base, "", { experimentResultId: resultId });
    expect({ status: added.status, body: await added.json() }).toMatchObject({ status: 201,
      body: { id: versionId, engine: producer.engine, configuration: producer.configuration } });
    const early = await run(cases[0]!.input);
    expect({ status: early.status, body: await early.json() }).toEqual({ status: 409, body: { error: "valuation_activation_unavailable" } });
    const activation = await post(`${base}/activations`, "debt-activation", { capability: "deterministic", experimentResultId: resultId,
      permittedUse: ["Reproduce the recorded debt schedule study"], limitations: ["Synthetic terms; no lender approval"], reason: "Registered GF-M48 evidence" });
    expect(activation.status).toBe(201);

    const outputOf = async (response: Response) => {
      const body = await response.json();
      const download = await app.request(body.artifact.uri, { headers });
      const bytes = Buffer.from(await download.arrayBuffer());
      expect(hash(bytes)).toBe(body.receipt.artifact.sha256);
      return { wire: body.result.wire, output: JSON.parse(bytes.toString("utf8")).output };
    };
    // Every recorded case returns its recorded result: a schedule, or the producer's own refusal code and no artifact.
    let schedules = 0, refusals = 0;
    for (const entry of cases) {
      const response = await run(entry.input);
      expect(response.status, entry.id).toBe(201);
      if ("errorCode" in entry.observed) {
        expect(await response.json(), entry.id).toMatchObject({ result: { wire: { status: "failed", reason: entry.observed.errorCode } }, receipt: null });
        refusals++;
      } else {
        expect(await outputOf(response), entry.id).toMatchObject({ wire: { status: "passed", reason: "valuation_output_recorded" }, output: entry.observed });
        schedules++;
      }
    }
    expect({ schedules, refusals }).toEqual({ schedules: 5, refusals: 2 });

    // No cash at all: January's interest is missed, so February is not calculated and the run does not pass.
    const terms = structuredClone(cases[0]!.input) as { openingCashMinor: string;
      periods: { startDate: string; endExclusive: string; operatingCashFlowMinor: string; actions: { drawMinor: string }[] }[] };
    terms.openingCashMinor = "0";
    terms.periods.push({ ...structuredClone(terms.periods[0]!), startDate: "2026-02-01", endExclusive: "2026-03-01" });
    for (const period of terms.periods) {
      period.operatingCashFlowMinor = "0";
      for (const action of period.actions) action.drawMinor = "0";
    }
    const missed = await outputOf(await run(terms));
    expect(missed).toMatchObject({ wire: { status: "blocked", reason: "DEFAULT_OR_ARREARS_TERMS_REQUIRED" },
      output: { computationStatus: "blocked", fundingStatus: "shortfall", blockedPeriodIndex: 1 } });
    expect(missed.output.periods).toHaveLength(1);
    expect(await (await run(cases[0]!.input, true)).json()).toMatchObject({ result: { wire: { status: "blocked", reason: "UNSUPPORTED_CAPABILITY" } }, receipt: null });
  } finally { await Promise.all([repo.close(), sql.end()]); }
}, 120_000);
