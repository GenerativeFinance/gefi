// Setup of the rehearsed runway explanations (#2266): one calculated GF-M38 run from synthetic input, read as the application role.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { expect } from "vitest";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createAssistedRecords } from "../../../apps/api/src/generative/assisted-records.js";
import { rehearsalSources, rehearseRunway, type Rehearsal, type RehearsalEvent } from "../../../apps/api/src/generative/runway-rehearsal.js";
import { ASSISTANT_OPERATIONS, PROMPT_DIGEST } from "../../../apps/api/src/generative/inference-gate.js";
import { createApp } from "../../../apps/api/src/index.js";
import { createProvisionedDatasetRepository, resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { postgresRepository, type Repository } from "../src/repository.js";
import { DATABASE_ROLES } from "../src/row-level-security.js";
import { postgresTenantClient, type TenantClient } from "../src/tenant-client.js";
import { registerOf, USE } from "./cash-model-use-fixture.js";
import { TEST_SOURCES, testSource } from "./fixtures/dataset-sources.js";
import { buildAssumptionVersions, fixture as assumptions, selectionTime } from "./fixtures/runway-assumption-versions.js";
import { activationsAs, definitionOf, hash, INSURER, LENDER, personId, principal, PROJECT, provision, scopeOf, testClock, type Person } from "./model-use-fixture.js";

export const root = fileURLToPath(new URL("../../../", import.meta.url)), text = (path: string) => readFileSync(root + path, "utf8");
export type Trace = { request: string; answer: { claims: { kind: string; text: string; cites: object[] }[] }; digests: Record<string, string>; modelId: string };
export type Case = { name: string; trace?: Record<string, unknown>; request?: Record<string, unknown>; fields?: Record<string, Record<string, unknown> | null>; status: string; reason: string };
export const shared = JSON.parse(text("ci/intelligence/specialists/fixtures/runway-rehearsal-v1.json")) as {
  now: string; max_age_days: number; trace: Trace; expected: { statements: string[]; outcome: object; result_digest: string }; amounts: string[]; cases: Case[] };
export const study = JSON.parse(text("services/quant-engine/tests/reference_studies/runway-2026-12-04-observed.json")) as { cases: { id: string; input: Parameters<typeof buildAssumptionVersions>[1] }[] };
export const input = study.cases.find(row => row.id === assumptions.forecastInputCase)!.input;
export const versionId = "runway-1_0_0", modelId = "22660000-0000-4000-8000-000000000001", OTHER = "second-project", scope = scopeOf(LENDER);
export const base = `/v1/projects/${PROJECT}/model-registry/${versionId}`;
export const all = ["models:read", "runs:read", "evidence:read", "datasets:read"];
export const copy = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T;

/** The shared trace with one part changed. */
export function changed({ trace = {}, request = {}, fields = {} }: Partial<Case>) {
  const next = Object.assign(copy(shared.trace) as unknown as Record<string, unknown>, { ...trace, digests: { ...shared.trace.digests, ...trace.digests as object } });
  const asked = Object.assign(JSON.parse(shared.trace.request) as Record<string, unknown> & { arguments: { fields: { name: string }[] } }, request);
  asked.arguments.fields = asked.arguments.fields.flatMap(row => fields[row.name] === null ? [] : [{ ...row, ...fields[row.name] }]);
  return trace.request === undefined ? { ...next, request: JSON.stringify(asked) } : next;
}

export let admin: postgres.Sql, repository: Repository, app: ReturnType<typeof createApp>, register: ReturnType<typeof registerOf>, client: TenantClient;
export const events: RehearsalEvent[] = [], opened: { close(): Promise<void> }[] = [];
export const options = { gate: { operations: ASSISTANT_OPERATIONS, promptDigest: PROMPT_DIGEST }, synthetic: new Set([`${LENDER}/${PROJECT}`, `${LENDER}/${OTHER}`, `${INSURER}/${PROJECT}`]), now: () => new Date(shared.now), maxAgeDays: shared.max_age_days,
  record: (event: RehearsalEvent) => { events.push(event); } };
export const rehearse = (raw: unknown = shared.trace, { person = "admin", organizationId = LENDER, projectId = PROJECT, through = client }: { person?: Person; organizationId?: string; projectId?: string; through?: TenantClient } = {}) =>
  rehearseRunway(through, principal(organizationId, person), projectId, raw, options);
export const refusal = (reason: string) => ({ status: "refused", reason, statements: [], outcome: null, mappingDigest: null, evidenceDigest: null, manualPath: "available" });
/** Does `between` after the first reading of the evidence and before the second, as if the model were answering. */
export const during = async (between: () => Promise<unknown>) => {
  let readings = 0;
  return rehearse(shared.trace, { through: { close: async () => {}, transaction: async (tenantId, work) => { if (++readings === 2) await between(); return client.transaction(tenantId, work); } } });
};

export const records = (person: Person) => createAssistedRecords(client, principal(LENDER, person));
export const sources = rehearsalSources(shared.trace, options), RECORD = "runway-note";
export const paragraph = () => { const { text, cites } = shared.trace.answer.claims.find(claim => claim.kind === "prose")!; return { text, cites }; };
export const reasonOf = async (work: Promise<unknown>) => { try { await work; return "ok"; } catch (error) { return (error as { reason?: string }).reason ?? String(error); } };
export const shown = (purpose: "draft" | "release" = "release") => records("admin").export(PROJECT, RECORD, 1, purpose, sources);

export const grant = (person: Person, permissions: string[]) => admin`update domain_project_grants set permissions = ${permissions} where organization_id = ${LENDER} and project_id = ${PROJECT} and user_id = ${personId(LENDER, person)}`;
export const datasets = () => createProvisionedDatasetRepository(repository, principal(LENDER, "admin"), () => selectionTime, TEST_SOURCES);
export const policy = async (version: number, revoked: boolean) => datasets().policy({ ...(await buildAssumptionVersions(scope, input)).policy, id: `runway-assumption-policy-${version}`, version, revoked });
export const headers = { authorization: `Bearer gho_${principal(LENDER, "admin").subject.replace("github|", "")}`, "content-type": "application/json" };
export const run = async (key: string, body: object = {}) => {
  const response = await app.request(`${base}/runs`, { method: "POST", headers: { ...headers, "Idempotency-Key": key }, body: JSON.stringify({ modelId, modelVersion: 1, input, proofRequired: false, ...body }) });
  return { status: response.status, body: await response.json() as { attempt: { runId: string } } };
};
export const asking = (runId: string) => { const request = JSON.parse(shared.trace.request); request.arguments.run = runId; return changed({ trace: { request: JSON.stringify(request) } }); };

export const start = async (url: string, restored = false) => {
  admin = postgres(url, { max: 2, onnotice: () => {} });
  if (!restored) {
    await migrate(drizzle(admin), { migrationsFolder: root + "packages/db/drizzle" });
    await admin.unsafe(text("packages/db/scripts/setup-database-roles.sql"));
    await provision(admin);
  }
  const appUrl = new URL(url); appUrl.username = DATABASE_ROLES.application;
  repository = postgresRepository(appUrl.toString()); client = postgresTenantClient(appUrl.toString()); opened.push(repository, client);
  register = registerOf(repository, testClock());
  const security: ApiSecurity = { mode: "authenticated", identityEnvironment: "dev", audience: "runway-rehearsal", verifyIdentity: async request => {
    const iat = Math.floor(Date.now() / 1000);
    return { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: `github|${request.headers.get("authorization")!.replace("Bearer gho_", "")}`, aud: "runway-rehearsal", iat, exp: iat + 60 } };
  } };
  const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_RUNWAY_REHEARSAL_PYTHON });
  app = createApp(repository, LENDER, security, undefined, undefined, undefined, undefined, undefined, await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }), undefined, producers);
  if (restored) return;

  await grant("admin", [...all, "models:write", "models:activate", "runs:write", "evidence:write", "evidence:publish", "datasets:write"]);
  await grant("validator", [...all, "results:review"]);
  const id = personId(LENDER, "admin");
  await admin`insert into domain_projects(organization_id, id) values (${LENDER}, ${OTHER})`;
  await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${LENDER}, ${OTHER}, ${id}, ${all})`;
  await admin`update domain_project_grants set permissions = ${all} where organization_id = ${INSURER} and user_id = ${personId(INSURER, "admin")}`;
  await admin`insert into domain_dataset_provider_grants(organization_id, project_id, user_id, provider_id) values (${LENDER}, ${PROJECT}, ${id}, ${assumptions.providerId})`;
  const { dataset, policy: first, versions: [original] } = await buildAssumptionVersions(scope, input);
  await datasets().register(dataset); await datasets().policy(first); await datasets().snapshot(original.body, testSource());
  await repository.transaction(LENDER, async state => {
    const content = '{"fixture":"runway-rehearsal"}', sha256 = hash(content), artifactId = randomUUID(), createdAt = new Date();
    state.models.push({ id: modelId, organizationId: LENDER, projectId: PROJECT, name: "Synthetic runway", version: 1, status: "draft", contentHash: sha256, createdAt, updatedAt: createdAt });
    state.artifacts.push({ id: artifactId, organizationId: LENDER, modelId, modelVersion: 1, kind: "version_snapshot", content, sha256, mediaType: "application/json", createdBy: id, createdAt });
    state.modelVersions.push({ id: randomUUID(), modelId, version: 1, contentHash: sha256, artifactUri: `/v1/artifacts/${artifactId}`, createdAt });
  });
  const bundle = text("ci/fixtures/gfm-admission-GF-M38.json"), producer = producers!.get(versionId)!;
  const adoption = await app.request(`/v1/projects/${PROJECT}/model-evidence/admission-bundles`, { method: "POST", headers: { ...headers, "X-Content-SHA256": hash(bundle) }, body: bundle });
  expect(adoption.status, await adoption.clone().text()).toBe(201);
  const admitted = await adoption.json() as { resultId: string; version: { environmentDigest: string } };
  await createRegistryModelVersions(repository, principal(LENDER, "admin"), { resolveGrants: resolveProjectGrants, resolveDefinition: definitionOf, approveImplementation: () => false })
    .append(scope, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId, version: producer.tag, engine: producer.engine, configuration: producer.configuration,
      environment: { id: "runway-reference-environment", sha256: admitted.version.environmentDigest, bytes: 0, mediaType: "application/json" }, acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
  await activationsAs(repository, LENDER).activate(scope, versionId, "rehearsal-activation", { capability: "deterministic", experimentResultId: admitted.resultId, permittedUse: [USE], limitations: [], reason: "Synthetic activation" });
  const stored = await run("rehearsed-run");
  expect(stored, JSON.stringify(stored.body)).toMatchObject({ status: 201, body: { attempt: { runId: JSON.parse(shared.trace.request).arguments.run } } });
};
export const stop = async () => { await Promise.all(opened.map(one => one.close())); await admin?.end(); };

/** The answer, its figures and its digest are the committed ones, whatever database holds the run. */
export const matches = (result: Rehearsal) => expect(result).toMatchObject({ status: "supported", reason: null, statements: shared.expected.statements, outcome: shared.expected.outcome,
  resultDigest: shared.expected.result_digest, rehearsal: true, review: "required", watermark: "DRAFT", manualPath: "available" });
