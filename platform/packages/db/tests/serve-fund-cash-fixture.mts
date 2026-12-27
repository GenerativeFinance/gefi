/** Disposable loopback-only fixture. Not an authentication implementation or deployment. */
import { createRequire } from "node:module";
import { createServer, request as httpRequest } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { admissionBundleOptionsFromEnvironment } from "../../../apps/api/src/admission-bundle-runtime.js";
import type { ApiSecurity } from "../../../apps/api/src/authorization.js";
import { createApp } from "../../../apps/api/src/index.js";
import { resolveProjectGrants } from "../../../apps/api/src/project-admission.js";
import { createRegistryModelVersions } from "../../../apps/api/src/registry-model-versions.js";
import { valuationOptionsFromEnvironment } from "../../../apps/api/src/valuation-producer.js";
import { postgresRepository } from "../src/repository.js";
import catalogue from "../../schemas/src/domain/catalogue.v1.json" with { type: "json" };
import { validateRegistry } from "../../schemas/src/domain/models.js";


const database = process.env.TEST_FUND_DATABASE_URL;
if (!database || !/^postgres:\/\/gefi_s03@127\.0\.0\.1:4689\/gefi_s03_fund151_browser[0-9]*$/.test(database)) throw new Error("new_local_fund_browser_database_required");
const root = fileURLToPath(new URL("../../../", import.meta.url));
const digest = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const org = "e1510000-0000-4000-8000-000000000001";
const user = "e1510000-0000-4000-8000-000000000002";
const reader = "e1510000-0000-4000-8000-000000000003";
const model = "e1510000-0000-4000-8000-000000000004";
const project = "fund151-fixture";
const scope = { tenantId: org, projectId: project };
const subject = "github|8151";
const readerSubject = "github|8152";
const headers = { Authorization: "Bearer gho_valuationOwner", "Content-Type": "application/json" };
const asReader = { ...headers, Authorization: "Bearer gho_valuationReader" };
const security: ApiSecurity = {
  mode: "authenticated", identityEnvironment: "dev", audience: "valuation-test",
  verifyIdentity: async request => ({ active: [headers.Authorization, asReader.Authorization].includes(request.headers.get("authorization") ?? ""), credential_type: "user",
    claims: { iss: "https://github.com", sub: request.headers.get("authorization") === asReader.Authorization ? readerSubject : subject,
      aud: "valuation-test", iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } }),
};
const sql = postgres(database);
const repo = postgresRepository(database);
const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.TEST_FUND_PYTHON });
if (!producers) throw new Error("TEST_FUND_PYTHON required");
const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root });
const app = createApp(repo, org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
if (process.env.TEST_FUND_FIXTURE_RESUME !== "1") {
    await migrate(drizzle(sql), { migrationsFolder: join(root, "packages/db/drizzle") });
    await sql`insert into organizations(id,name,slug) values (${org},'Valuations','fund151-fixture')`;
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
      state.models.push({ id: model, organizationId: org, projectId: project, name: "Local synthetic fund plan", version: 1, status: "draft",
        contentHash: sha, createdAt: stamp, updatedAt: stamp });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content,
        sha256: sha, mediaType: "application/json", createdBy: user, createdAt: stamp });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: sha, artifactUri: `/v1/artifacts/${artifact}`, createdAt: stamp });
    });

const item = { experiment: "GF-M39", version: "fund-cash-model-1_0_0" };
  const bytes = readFileSync(join(root, "evaluation/results/gfm39-fund-lifecycle/attempt-1/admission-bundle.json"));
  const adoption = await app.request(`/v1/projects/${project}/model-evidence/admission-bundles`, {
    method: "POST", headers: { ...headers, "X-Content-SHA256": digest(bytes) }, body: new Uint8Array(bytes),
  });
  if (adoption.status !== 201) throw new Error(JSON.stringify(await adoption.json()));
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
  const activation = await app.request(`${base}/activations`, { method: "POST", headers: { ...headers, "Idempotency-Key": "fund-browser-activation" },
    body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId, permittedUse: ["Local synthetic browser fixture only"],
      limitations: ["Fixture-backed identity, not production sign-in"], reason: "Measured fund references" }) });
  if (activation.status !== 201) throw new Error(JSON.stringify(await activation.json()));

}

const { serve } = createRequire(join(root, "apps/api/package.json"))("@hono/node-server");
serve({ fetch: app.fetch, port: 4789, hostname: "127.0.0.1" });
createServer(async (req, res) => {
  try {
    if (req.headers.host !== "127.0.0.1:4891" || req.headers.origin && req.headers.origin !== "http://127.0.0.1:4891" || req.headers["sec-fetch-site"] === "cross-site") {
      res.writeHead(403); res.end("Synthetic fixture is same-origin loopback only"); return;
    }
    const body: Buffer[] = []; for await (const piece of req) body.push(Buffer.from(piece));
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (value && !["host", "accept-encoding", "connection", "content-length"].includes(name)) headers.set(name, Array.isArray(value) ? value.join(",") : value);
    headers.set("authorization", "Bearer gho_valuationOwner"); headers.set("accept-encoding", "identity");
    // The upstream host and port are constants. Only a same-origin path is forwarded.
    const requested = req.url ?? "";
    if (!requested.startsWith("/") || requested.startsWith("//") || requested.includes("..")) {
      res.writeHead(400); res.end("Synthetic fixture path required"); return;
    }
    const payload = ["GET", "HEAD"].includes(req.method!) ? undefined : Buffer.concat(body);
    await new Promise<void>((resolve, reject) => {
      const upstream = httpRequest({ hostname: "127.0.0.1", port: 4890, path: requested, method: req.method,
        headers: Object.fromEntries(headers.entries()) }, response => {
        const chunks: Buffer[] = [];
        response.on("data", chunk => chunks.push(Buffer.from(chunk)));
        response.on("end", () => {
          let content = Buffer.concat(chunks);
          if (String(response.headers["content-type"] ?? "").includes("text/html")) {
            content = Buffer.from(content.toString("utf8").replace(/<body([^>]*)>/, '<body$1><p role="note">Local synthetic owner identity fixture. Real PostgreSQL/Python API; production browser sign-in is not tested.</p>'));
          }
          const outputHeaders = { ...response.headers };
          for (const key of ["content-encoding", "content-length", "transfer-encoding"]) delete outputHeaders[key];
          res.writeHead(response.statusCode ?? 502, outputHeaders); res.end(content); resolve();
        });
      });
      upstream.on("error", reject);
      upstream.end(payload);
    });
  } catch { res.writeHead(502); res.end("Local fixture gateway unavailable"); }
}).listen(4891, "127.0.0.1", () => console.log("Synthetic fixture UI http://127.0.0.1:4891/workspace/models?project=fund151-fixture&version=fund-cash-model-1_0_0"));
