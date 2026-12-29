// Seeds one synthetic venture project on an empty PostgreSQL database and serves the real owner API, for the run record,
// venture round pack and evidence review browser checks (#1292, #1294, #1295).
// The three model versions are admitted from actual evidence: the admission bundles `python3 ci/run.py financial` writes.
// Fixture identities only: the bearer tokens below resolve through a fixture verifier, never a real identity provider.
// The URL names an administrator, for the set-up. The API signs in as gefi_app, so the server must accept that role too.
//   GEFI_PACK_DATABASE_URL=postgres://…/empty GEFI_PACK_PYTHON=/usr/bin/python3 GEFI_PACK_ADMISSIONS=<gfm-admissions dir> \
//   GEFI_PACK_API_PORT=8787 pnpm --dir platform/apps/api exec tsx ../web/scripts/round-pack-fixture.mjs
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const platform = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const load = (path) => import(pathToFileURL(resolve(platform, path)).href);
const fromDb = createRequire(resolve(platform, "packages/db/package.json"));
const dep = (name) => import(pathToFileURL(fromDb.resolve(name)).href);
const { drizzle } = await dep("drizzle-orm/postgres-js");
const { migrate } = await dep("drizzle-orm/postgres-js/migrator");
const { default: postgres } = await dep("postgres");
const { createApp } = await load("apps/api/src/index.ts");
const { admissionBundleOptionsFromEnvironment } = await load("apps/api/src/admission-bundle-runtime.ts");
const { valuationOptionsFromEnvironment } = await load("apps/api/src/valuation-producer.ts");
const { createRegistryModelVersions } = await load("apps/api/src/registry-model-versions.ts");
const { resolveProjectGrants } = await load("apps/api/src/project-admission.ts");
const { postgresRepository } = await load("packages/db/src/repository.ts");
const { DATABASE_ROLES } = await load("packages/db/src/row-level-security.ts");
const { validateRegistry } = await load("packages/schemas/src/domain/models.ts");
const catalogue = JSON.parse(readFileSync(resolve(platform, "packages/schemas/src/domain/catalogue.v1.json"), "utf8"));

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const ids = {
  org: "c1000000-0000-4000-8000-000000000001", model: "c1000000-0000-4000-8000-000000000002", project: "PRJ-014",
  analyst: "c1000000-0000-4000-8000-000000000011", partner: "c1000000-0000-4000-8000-000000000012",
  second: "c1000000-0000-4000-8000-000000000013", reader: "c1000000-0000-4000-8000-000000000014", outsider: "c1000000-0000-4000-8000-000000000015", admin: "c1000000-0000-4000-8000-000000000016",
};
/** Fixture bearer token and identity subject of each person. */
export const people = Object.fromEntries(["analyst", "partner", "second", "reader", "outsider", "admin"].map((name, index) =>
  [name, { authorization: `Bearer gho_pack${name}`, subject: `github|${7001 + index}` }]));
const READ = ["models:read", "runs:read", "evidence:read"];
/** A pilot reviewer replays a run before deciding (owner decision 1265-2). A replay needs `runs:write`, but the reviewer role still cannot start a new run. */
export const PILOT_REVIEWER = [...READ, "results:review", "replay:read", "replay:run", "runs:write"];
const GRANTS = { analyst: [...READ, "models:write", "models:activate", "runs:write", "evidence:write", "replay:read", "replay:run"],
  partner: PILOT_REVIEWER, second: PILOT_REVIEWER, reader: READ };
const ROLES = { analyst: "owner", partner: "reviewer", second: "reviewer", reader: "viewer", outsider: "analyst", admin: "admin" };
/** A person Google knows and GeFi does not: no user, no membership, and an address Google has verified. */
export const NEWCOMER = { name: "newcomer", email: "newcomer@example.test", subject: "google|7099" };
const VERSIONS = [["GF-M31", "startup-1_0_0"], ["GF-M32", "vc-valuation-1_0_0"], ["GF-M38", "runway-1_0_0"]];

/** Fails unless row-level security binds this connection's role. */
async function assertRestricted(url) {
  const app = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [role] = await app`select current_user as name, rolsuper or rolbypassrls as free from pg_roles where rolname = current_user`;
    assert.deepEqual({ ...role }, { name: DATABASE_ROLES.application, free: false }, "the API must run as the restricted role");
  } finally { await app.end(); }
}

/** `mode: "staging"` serves the same project with the synthetic-data notice required (#1293); people then sign in with `signIn`. */
export async function startRoundPackApi({ databaseUrl, python, admissions, port = 0, mode = "demo" }) {
  assert.ok(databaseUrl && python && admissions, "database URL, absolute Python path and admission bundle directory are required");
  const subjects = new Map(Object.values(people).map((person) => [person.authorization, person.subject]));
  const security = { mode: "authenticated", audience: "round-pack-fixture", identityEnvironment: "dev",
    verifyIdentity: async (request) => {
      const header = request.headers.get("authorization") ?? "";
      // A browser token, as `signIn` makes it: unsigned claims, then the person. Its session decides whether it works.
      const who = /^Bearer e30\.[\w-]+\.([a-z]+)$/.exec(header)?.[1], invited = who === NEWCOMER.name;
      const browser = invited ? NEWCOMER.subject : people[who]?.subject.replace("github", "google");
      const subject = browser ?? subjects.get(header);
      const iat = Math.floor(Date.now() / 1000);
      return subject ? { active: true, credential_type: "user", claims: { iss: browser ? "https://accounts.google.com" : "https://github.com", sub: subject, aud: "round-pack-fixture", iat, exp: iat + 60, ...(invited ? { email: NEWCOMER.email, email_verified: true } : {}) } }
        : { active: false };
    } };
  const sql = postgres(databaseUrl, { onnotice: () => {} });
  await migrate(drizzle(sql), { migrationsFolder: resolve(platform, "packages/db/drizzle") });
  // The API gets the role it has in production, so row-level security applies. The operator's own steps keep the given one.
  await sql.unsafe(readFileSync(resolve(platform, "packages/db/scripts/setup-database-roles.sql"), "utf8"));
  const restricted = new URL(databaseUrl);
  restricted.username = DATABASE_ROLES.application;
  await assertRestricted(restricted.href);
  const repository = postgresRepository(restricted.href);
  const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python });
  const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: platform });
  const app = createApp(repository, ids.org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers);
  const { org, project, model } = ids;
  await sql`insert into organizations(id,name,slug) values (${org},'Synthetic ventures','synthetic-ventures')`;
  for (const [name, { subject }] of Object.entries(people)) {
    await sql`insert into users(id,email,display_name,identity_subject) values (${ids[name]},${`${name}@example.test`},${`Synthetic ${name}`},${subject})`;
    await sql`insert into memberships(organization_id,user_id,role) values (${org},${ids[name]},${ROLES[name]})`;
  }
  // The project and its grants are added as an operator would, so these checks do not depend on #1276's routes.
  await sql`insert into domain_projects(organization_id,id) values (${org},${project})`;
  for (const [name, permissions] of Object.entries(GRANTS))
    await sql`insert into domain_project_grants(organization_id,project_id,user_id,permissions) values (${org},${project},${ids[name]},${permissions})`;
  const call = async (who, path, init = {}) => app.request(path, { ...init,
    headers: { authorization: people[who].authorization, "content-type": "application/json", ...(init.headers ?? {}) } });
  const definitions = validateRegistry(catalogue);
  const registry = createRegistryModelVersions(repository, { organizationId: org, subject: people.analyst.subject }, {
    resolveGrants: resolveProjectGrants, resolveDefinition: (id) => definitions.find((row) => row.id === id), approveImplementation: () => false });
  /** The operator's part, for which no route exists: one saved model and the three admitted versions, on one project. */
  const equip = async (project, model) => {
    const content = '{"fixture":"Northwind Series A"}', createdAt = new Date(), artifact = randomUUID();
    await repository.transaction(org, async (state) => {
      state.models.push({ id: model, organizationId: org, projectId: project, name: "Northwind Series A", version: 1, status: "draft", contentHash: hash(content), createdAt, updatedAt: createdAt });
      state.artifacts.push({ id: artifact, organizationId: org, modelId: model, modelVersion: 1, kind: "version_snapshot", content, sha256: hash(content),
        mediaType: "application/json", createdBy: ids.analyst, createdAt });
      state.modelVersions.push({ id: randomUUID(), modelId: model, version: 1, contentHash: hash(content), artifactUri: `/v1/artifacts/${artifact}`, createdAt });
    });
    for (const [experiment, versionId] of VERSIONS) {
      const bytes = readFileSync(resolve(admissions, `${experiment}.json`));
      const adoption = await call("analyst", `/v1/projects/${project}/model-evidence/admission-bundles`, { method: "POST",
        headers: { "X-Content-SHA256": hash(bytes) }, body: new Uint8Array(bytes) });
      assert.equal(adoption.status, 201, `${experiment}: ${await adoption.clone().text()}`);
      const admitted = await adoption.json(), producer = producers.get(versionId);
      await registry.append({ tenantId: org, projectId: project }, { schemaVersion: "gefi.domain.v1", id: versionId, definitionId: producer.definitionId,
        version: producer.tag, engine: producer.engine, configuration: producer.configuration,
        environment: { id: "valuation-admission-environment", sha256: admitted.environment.digest, bytes: 0, mediaType: "application/json" },
        acceptedEvidenceIds: [admitted.resultId], capabilities: ["deterministic"] });
      const activation = await call("analyst", `/v1/projects/${project}/model-registry/${versionId}/activations`, { method: "POST",
        headers: { "Idempotency-Key": project === ids.project ? experiment : `${project}-${experiment}` }, body: JSON.stringify({ capability: "deterministic", experimentResultId: admitted.resultId,
          permittedUse: ["Synthetic fixture"], limitations: ["Caller-supplied inputs"], reason: "Recorded reference cases" }) });
      assert.equal(activation.status, 201, `${experiment}: ${await activation.clone().text()}`);
    }
  };
  await equip(project, model);
  const browserToken = (name) => `Bearer e30.${Buffer.from(JSON.stringify({ sub: name, nonce: randomUUID(), exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.${name}`;
  /** Opens a browser session (#1273) and returns the headers the web proxy adds for it. */
  const signIn = async (name) => {
    const authorization = browserToken(name);
    const opened = await api.request("/v1/browser-sessions", { method: "POST", headers: { authorization } });
    assert.equal(opened.status, 201, await opened.clone().text());
    return { authorization, "x-gefi-session": (await opened.json()).id };
  };
  // The operator's set-up above ran without a session; the pilot's own API is the staging one.
  // People there sign in through a browser, which has the Google issuer; a GitHub token cannot open a session.
  if (mode === "staging") await sql`update users set identity_subject=replace(identity_subject,'github','google')`;
  const api = mode === "staging" ? createApp(repository, ids.org, security, undefined, undefined, undefined, undefined, undefined, bundles, undefined, producers, "staging") : app;
  const server = createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const answer = await api.request(request.url, { method: request.method, headers: request.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(Buffer.from(await answer.arrayBuffer()));
    } catch (error) { response.destroy(error); }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  /** One stored run, as the analyst would make it. */
  const run = async (versionId, input, key = randomUUID()) => {
    const response = await call("analyst", `/v1/projects/${project}/model-registry/${versionId}/runs`, { method: "POST",
      headers: { "Idempotency-Key": key }, body: JSON.stringify({ modelId: model, modelVersion: 1, input, proofRequired: false }) });
    assert.ok([200, 201].includes(response.status), await response.clone().text());
    return response.json();
  };
  const setGrant = (name, permissions) => sql`update domain_project_grants set permissions=${permissions}
    where organization_id=${org} and project_id=${project} and user_id=${ids[name]}`;
  const setRevoked = (name, revoked) => sql`update domain_project_grants set revoked_at=case when ${revoked} then now() end
    where organization_id=${org} and project_id=${project} and user_id=${ids[name]}`;
  const close = async () => { server.close(); await Promise.allSettled([sql.end(), repository.close()]); };
  return { url: `http://127.0.0.1:${server.address().port}`, app: api, sql, call, run, equip, signIn, browserToken, setGrant, setRevoked, grants: GRANTS, close };
}

export const startFromEnvironment = () => startRoundPackApi({ databaseUrl: process.env.GEFI_PACK_DATABASE_URL, python: process.env.GEFI_PACK_PYTHON,
  admissions: process.env.GEFI_PACK_ADMISSIONS, port: Number(process.env.GEFI_PACK_API_PORT ?? 0), mode: process.env.GEFI_PACK_MODE });

/** The board's own fictional case (#1261), with the figures it was calculated to. */
export const northwind = JSON.parse(readFileSync(resolve(platform, "docs/design/g11-workbench/data/northwind-vc.json"), "utf8"));

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const api = await startFromEnvironment();
  console.log(JSON.stringify({ api: api.url, people }));
}
