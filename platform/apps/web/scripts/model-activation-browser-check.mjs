// Browser check of the GF-M38 runway activation (#113, #81, #416, #427) against the real owner API on PostgreSQL.
// The financial tier's admitted GF-M38 bundle is adopted through the API into the fixture project, registry version
// runway-1_0_0 is admitted with that evidence, and an owner activates it. The review page must then show:
// - availability and the evidence for the exact version;
// - a member whose project grant was removed losing it;
// - a revoked activation;
// - an activation superseded by a later failed attempt.
// Fixture identities only.
// 1. Create an empty database; 2. start the web app with API_INTERNAL_URL=http://127.0.0.1:$GEFI_CASH_API_PORT;
// 3. pnpm --dir platform/apps/api exec tsx platform/apps/web/scripts/model-activation-browser-check.mjs
//    with GEFI_CASH_DATABASE_URL, GEFI_CASH_PYTHON (absolute), GEFI_CASH_API_PORT and WEB_TEST_URL.
// TEST_GFM38_BUNDLE may name a hosted gfm-admissions/GF-M38.json; otherwise the pinned export is used.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { ids, startAuthorizedCashApi, tokens } from "./authorized-cash-fixture.mjs";

const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const load = (path) => import(pathToFileURL(resolve(platform, path)).href);
const fromDb = createRequire(resolve(platform, "packages/db/package.json"));
const { default: postgres } = await import(pathToFileURL(fromDb.resolve("postgres")).href);
const { createRegistryModelVersions } = await load("apps/api/src/registry-model-versions.ts");
const { createRunManifestRepository } = await load("apps/api/src/run-manifests.ts");
const { createExperimentEvidenceRepository } = await load("apps/api/src/experiment-evidence.ts");
const { resolveProjectGrants } = await load("apps/api/src/project-admission.ts");
const { postgresRepository } = await load("packages/db/src/repository.ts");
const { validateRegistry } = await load("packages/schemas/src/domain/models.ts");
const catalogue = JSON.parse(readFileSync(resolve(platform, "packages/schemas/src/domain/catalogue.v1.json"), "utf8"));

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3000";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-model-activation";
mkdirSync(output, { recursive: true });
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const databaseUrl = process.env.GEFI_CASH_DATABASE_URL;
const api = await startAuthorizedCashApi({ databaseUrl, python: process.env.GEFI_CASH_PYTHON });
const sql = postgres(databaseUrl, { max: 1 });
const call = async (who, path, init = {}) => api.app.request(path, { ...init,
  headers: { authorization: tokens[who][0], "content-type": "application/json", ...(init.headers ?? {}) } });

const bundlePath = process.env.TEST_GFM38_BUNDLE ?? resolve(platform, "ci/fixtures/gfm-admission-GF-M38.json");
const bytes = readFileSync(bundlePath);
const bundle = JSON.parse(bytes.toString("utf8"));
const versionId = "runway-1_0_0";
const versionUrl = `/v1/projects/${ids.project}/model-registry/${versionId}`;
const ask = { capability: "deterministic", permittedUse: ["Deterministic startup runway projection for this project's planning"],
  limitations: ["GF-M38 is reference agreement on the public runway-2026-12-04 study, not a forecast-accuracy claim"],
  reason: "Financial tier GF-M38 v1 passed for producer runway-1.0.0" };

// Owner may activate models in the fixture project.
await sql`update domain_project_grants set permissions = array_append(permissions, 'models:activate')
  where organization_id = ${ids.org} and project_id = ${ids.project} and user_id = ${ids.owner}`;
const adoption = await call("owner", `/v1/projects/${ids.project}/model-evidence/admission-bundles`,
  { method: "POST", headers: { "X-Content-SHA256": sha(bytes) }, body: new Uint8Array(bytes) });
assert.equal(adoption.status, 201, await adoption.clone().text());
const adopted = await adoption.json();
const principal = { organizationId: ids.org, subject: tokens.owner[1] };
const repository = postgresRepository(databaseUrl);
const definitions = validateRegistry(catalogue);
await createRegistryModelVersions(repository, principal, { resolveGrants: resolveProjectGrants,
  resolveDefinition: (id) => definitions.find((item) => item.id === id), approveImplementation: () => false })
  .append({ tenantId: ids.org, projectId: ids.project }, {
    schemaVersion: "gefi.domain.v1", id: versionId, definitionId: "model-startup-runway-tracker", version: "runway-1.0.0",
    capabilities: ["deterministic"], engine: adopted.version.engine,
    configuration: { id: "GF-M38-v1-protocol", sha256: bundle.manifest.body.parameters.protocolSha256, bytes: 0, mediaType: "application/json" },
    environment: { id: "financial-tier-environment", sha256: adopted.version.environmentDigest, bytes: 0, mediaType: "application/json" },
    acceptedEvidenceIds: [adopted.resultId] });
const activate = async (key) => {
  const response = await call("owner", `${versionUrl}/activations`, { method: "POST", headers: { "Idempotency-Key": key },
    body: JSON.stringify({ ...ask, experimentResultId: adopted.resultId }) });
  assert.equal(response.status, 201, await response.clone().text());
  return response.json();
};
// A reviewer without models:activate cannot activate.
const refused = await call("reviewerOne", `${versionUrl}/activations`, { method: "POST", headers: { "Idempotency-Key": "refused" },
  body: JSON.stringify({ ...ask, experimentResultId: adopted.resultId }) });
assert.equal(refused.status, 403);
const first = await activate("browser-first");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const evidence = { bundle: { path: bundlePath, sha256: sha(bytes), origin: process.env.TEST_GFM38_BUNDLE ? "hosted" : "pinned" },
  adopted: { manifestId: adopted.manifestId, attemptId: adopted.attemptId, resultId: adopted.resultId, receipt: adopted.receipt },
  states: [] };
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  let actor = "owner";
  await page.route(base + "/api/control/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), authorization: tokens[actor][0] } }));
  const region = () => page.getByRole("region", { name: "Authorized cash result review" });
  const panel = () => region().getByRole("region", { name: "Model capability activations" });
  const open = async (who) => {
    actor = who;
    await page.goto(base + "/reviews/cash");
    await region().getByLabel("Authorized project").selectOption(ids.project);
    await region().getByLabel("Returned model version").selectOption(versionId);
  };
  const capture = async (name, expected) => {
    await panel().getByText(expected, { exact: false }).first().waitFor();
    const text = await panel().innerText();
    await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
    const owner = await (await call("owner", versionUrl)).json();
    evidence.states.push({ name, shown: text, owner: owner.activations.map(({ activationId, status, reason }) => ({ activationId, status, reason })) });
    return text;
  };

  // 1. Available: the exact version, its admitted result, report digest, limitations and unsupported proof.
  await open("owner");
  const available = await capture("available", "Available · deterministic");
  for (const shown of ["GF-M38 v1 · passed", bundle.result.id, bundle.attempt.id, bundle.report.sha256, "runway-1.0.0 (runway-1_0_0)",
    bundle.producer.engine.id, "reference-check-agreement: 24 checks (n=24)", ask.limitations[0], "unsupported · not_run"])
    assert.ok(available.includes(shown), `available view lacks ${shown}`);

  // 2. A member whose project grant is removed sees no project data at all.
  await api.revokeGrant(ids.readOnly);
  actor = "readOnly";
  await page.goto(base + "/reviews/cash");
  await region().getByText(/no longer|access|not authorized|sign in/i).first().waitFor().catch(() => {});
  assert.equal(await region().getByLabel("Returned model version").count(), 0);
  await page.screenshot({ path: `${output}/grant-removed.png`, fullPage: true });
  assert.equal((await call("readOnly", versionUrl)).status, 404);
  evidence.states.push({ name: "grant-removed", shown: await region().innerText(), owner: [{ status: 404 }] });
  await api.restoreGrant(ids.readOnly);

  // 3. Revocation: the same activation is now revoked and grants nothing.
  const revoked = await call("owner", `${versionUrl}/activations/${first.activationId}/revocations`,
    { method: "POST", headers: { "Idempotency-Key": "browser-revoke" }, body: JSON.stringify({ reason: "Board asked for a re-review" }) });
  assert.equal(revoked.status, 200);
  await open("owner");
  const revokedText = await capture("revoked", "Revoked · deterministic");
  assert.ok(revokedText.includes("Board asked for a re-review"));
  assert.ok(!revokedText.includes("Available · deterministic"));

  // 4. A new activation, then a later failed attempt of the same plan supersedes the adopted result.
  await activate("browser-renewed");
  const scope = { tenantId: ids.org, projectId: ids.project };
  const failedMetrics = bundle.result.metrics.map((m) => m.id === "reference-check-agreement" ? { ...m, value: 23 } : m);
  const report = JSON.stringify({ experimentId: "GF-M38", attemptId: "GF-M38-attempt-2", metrics: failedMetrics });
  const services = { resolveGrants: resolveProjectGrants, checkBindings: () => true, readPermittedArtifact: async () => Buffer.from(report) };
  const stamp = new Date().toISOString();
  const runs = createRunManifestRepository(repository, principal, services);
  await runs.attempt({ id: "GF-M38-attempt-2", runId: "GF-M38", manifestId: adopted.manifestId, parentAttemptId: adopted.attemptId, createdAt: stamp });
  const receipt = await runs.recordOutput({ id: "GF-M38-attempt-2-report", scope, manifestId: adopted.manifestId, runId: "GF-M38",
    attemptId: "GF-M38-attempt-2", modelVersionId: versionId, createdAt: stamp,
    artifact: { id: "gfm-experiment-GF-M38-retry", sha256: sha(report), bytes: Buffer.byteLength(report), mediaType: "application/json" } });
  await createExperimentEvidenceRepository(repository, principal, services).ingest({ ...bundle.result, scope, manifestId: adopted.manifestId,
    id: "GF-M38-attempt-2-result", attemptId: "GF-M38-attempt-2", parentAttemptId: adopted.attemptId, metrics: failedMetrics,
    wire: { ...bundle.result.wire, status: "failed" }, states: { ...bundle.result.states, computation: "failed" },
    artifacts: [{ role: "gfm-experiment-report", receiptId: receipt.id }], startedAt: stamp, completedAt: stamp });
  await open("owner");
  const supersededText = await capture("superseded", "superseded_by_later_attempt");
  assert.ok(!supersededText.includes("Available · deterministic"));
  // The original passing result stays readable: the superseded activation still names it.
  assert.ok(supersededText.includes(bundle.result.id));
  const retained = await (await call("owner", `/v1/projects/${ids.project}/evidence/GF-M38-attempt-2-result`)).json();
  assert.equal(retained.wire.status, "failed");
  const original = await (await call("owner", `/v1/projects/${ids.project}/evidence/${adopted.resultId}`)).json();
  assert.equal(original.wire.status, "passed");
  evidence.attempts = [{ resultId: original.id, status: original.wire.status }, { resultId: retained.id, status: retained.wire.status }];
  await context.close();
} finally {
  await browser.close();
  await sql.end();
  await repository.close();
  await api.close();
}
assert.deepEqual(errors, []);
writeFileSync(`${output}/model-activation-evidence.json`, JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify({ states: evidence.states.map(({ name, owner }) => ({ name, owner })), attempts: evidence.attempts }, null, 2));
