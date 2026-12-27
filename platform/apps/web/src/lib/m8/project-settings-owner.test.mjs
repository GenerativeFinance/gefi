// #1276 / #82: the fake owner API of the browser check (scripts/fixtures/project-settings-owner.mjs) held to the real
// one. The same requests go to both and must get the same status and the same body: the real side is createApp from
// platform/apps/api, so its sign-in check, its role rules and the routes in project-names.ts and project-routes.ts are the
// service's own. Only the storage is replaced: an in-memory store stands in for PostgreSQL. The page's client is then run
// against the real routes through the website's own proxy. Identities are simulated and every record is synthetic.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { forwardControlRequest } from "../control-proxy.ts";
import { ORGANIZATION, PEOPLE, PROJECTS, projectSettingsOwner } from "../../../scripts/fixtures/project-settings-owner.mjs";
import { archiveProject, nameProblem, readProjectNames, renameProject } from "./project-settings.ts";

// The service's sources import each other as "./file.js", as its compiled build does. Plain Node reads the .ts files.
register("data:text/javascript," + encodeURIComponent(`
import { existsSync } from "node:fs";
const platform = ${JSON.stringify(new URL("../../../../../", import.meta.url).href)};
export async function resolve(specifier, context, next) {
  if (/^\\.\\.?\\/.*\\.js$/.test(specifier) && context.parentURL?.startsWith(platform)) {
    const source = new URL(specifier.replace(/\\.js$/, ".ts"), context.parentURL);
    if (existsSync(source)) return next(source.href, context);
  }
  return next(specifier, context);
}`), import.meta.url);
const { createApp } = await import("../../../../api/src/index.ts");
const { ProjectName } = await import("../../../../api/src/project-names.ts");
const { createMemoryStore, memoryRepository } = await import("../../../../../packages/db/src/index.ts");

const at = (time) => new Date(time), names = Object.keys(PEOPLE);
const subject = (who) => `github|${1000 + names.indexOf(who)}`;
/** The real service with the people, projects and names of the fake. */
function realOwner() {
  const state = createMemoryStore();
  let row = 0;
  const id = () => `10000000-0000-4000-8000-${String(++row).padStart(12, "0")}`;
  for (const [who, person] of Object.entries(PEOPLE)) {
    state.users.push({ id: person.id, email: `${who}@example.test`, displayName: who, identitySubject: subject(who), disabledAt: null, createdAt: at("2026-10-01T00:00:00Z") });
    if (person.role) state.memberships.push({ id: id(), organizationId: ORGANIZATION, userId: person.id, role: person.role, createdAt: at("2026-10-01T00:00:00Z"), removedAt: null });
  }
  for (const project of PROJECTS) {
    state.domainProjects.push({ id: project.id, organizationId: ORGANIZATION, createdAt: at(project.createdAt), archivedAt: null });
    project.names.forEach(([name, who, createdAt], i) => state.projectNames.push({ id: id(), organizationId: ORGANIZATION, projectId: project.id, revision: i + 1, name, actorId: PEOPLE[who].id, createdAt: at(createdAt) }));
    for (const who of project.grants) state.projectGrants.push({ id: id(), organizationId: ORGANIZATION, projectId: project.id, userId: PEOPLE[who].id,
      permissions: ["models:read"], createdAt: at(project.createdAt), expiresAt: null, revokedAt: null });
  }
  const memory = memoryRepository(state), transaction = (_tenant, work) => memory.transaction(null, work);
  // The project list answers only on the durable store, so this one says it is that store.
  const app = createApp({ kind: "postgres", transaction, administer: transaction, close: async () => {} }, ORGANIZATION, {
    mode: "authenticated", audience: "project-settings-test", identityEnvironment: "dev",
    async verifyIdentity(request) {
      const who = names.find((name) => request.headers.get("authorization") === `Bearer ${PEOPLE[name].token}`), now = Math.floor(Date.now() / 1000);
      return who ? { active: true, credential_type: "user", claims: { iss: "https://github.com", sub: subject(who), aud: "project-settings-test", iat: now - 1, exp: now + 60 } } : { active: false };
    },
  });
  return { state, app };
}

const NOW = "a time of this test";
const seeded = new Set(PROJECTS.flatMap((project) => [project.createdAt, ...project.names.map((row) => row[2])]));
/** The two sides write at their own moment, so a time that is not from the start data is compared by its form only. */
const timeless = (body) => JSON.parse(JSON.stringify(body, (key, value) => {
  if (!/^(createdAt|archivedAt)$/.test(key) || seeded.has(value)) return value;
  assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, key);
  return NOW;
}));
const [RUNWAY, BUDGET, UNNAMED, FOREIGN] = PROJECTS.map((project) => project.id);
const name = (id) => `/v1/projects/${id}/name`, archive = (id) => `/v1/projects/${id}/archive`;
const put = (who, id, body) => [who, "PUT", name(id), typeof body === "string" ? body : JSON.stringify(body)];

test("the fake answers every request as the real routes do", async () => {
  const fake = projectSettingsOwner(), { app } = realOwner();
  const compare = async (who, method, path, text) => {
    const authorization = who === null ? undefined : who in PEOPLE ? `Bearer ${PEOPLE[who].token}` : `Bearer ${who}`;
    const real = await app.request(path, { method, headers: { ...(authorization && { authorization }), ...(text !== undefined && { "content-type": "application/json" }) }, body: text });
    const [status, body] = fake.handle(method, decodeURIComponent(path), authorization, text);
    const label = `${who} ${method} ${path} ${text?.slice(0, 80) ?? ""}`;
    assert.deepEqual({ status, body: timeless(body) }, { status: real.status, body: timeless(await real.json()) }, label);
    return status;
  };
  const reads = [];
  for (const who of [...names, null, "gho_Unknown", "not a token"]) {
    reads.push([who, "GET", "/v1/auth/me"], [who, "GET", "/v1/projects"]);
    for (const id of [RUNWAY, UNNAMED, FOREIGN, "never-existed", "with%20space", "x".repeat(129)]) reads.push([who, "GET", name(id)]);
  }
  const good = { name: "Cash runway 2027", expectedRevision: 3 };
  const writes = [
    // Who may write.
    ...[...names, null].filter((who) => who !== "owner" && who !== "admin").flatMap((who) => [put(who, RUNWAY, good), [who, "POST", archive(RUNWAY)]]),
    // A project that is not there for the caller comes before a request that cannot be read.
    put("owner", FOREIGN, good), put("owner", "never-existed", "{"), ["owner", "POST", archive(FOREIGN)], ["owner", "POST", archive("never-existed")], ["owner", "POST", archive("with%20space")],
    // Requests the service cannot accept.
    ...["", "{", "[]", "null", '"name"', { name: "x" }, { expectedRevision: 3 }, { ...good, extra: 1 }, { ...good, name: "" }, { ...good, name: "   " }, { ...good, name: 7 },
      { ...good, name: null }, { ...good, name: "x".repeat(121) }, { ...good, name: "\u{1F4C8}".repeat(121) }, { ...good, name: "one\ttwo" }, { ...good, name: "one\ntwo" }, { ...good, name: "one\u007ftwo" },
      { ...good, expectedRevision: -1 }, { ...good, expectedRevision: 1.5 }, { ...good, expectedRevision: "3" }, { ...good, expectedRevision: null }].map((body) => put("owner", RUNWAY, body)),
    // An older or a newer version than the current one, then the name it already has, with and without spaces around it.
    put("owner", RUNWAY, { ...good, expectedRevision: 2 }), put("owner", RUNWAY, { ...good, expectedRevision: 4 }),
    put("owner", RUNWAY, { ...good, name: "Cash runway plan" }), put("admin", RUNWAY, { ...good, name: "  Cash runway plan " }),
    // Accepted: trimmed, the longest name, a first name, and the name of another project.
    put("owner", RUNWAY, { ...good, name: "  Cash runway 2027\n" }), put("admin", RUNWAY, { name: "\u{1F4C8}".repeat(120), expectedRevision: 4 }),
    put("admin", UNNAMED, { name: "Treasury", expectedRevision: 1 }), put("admin", UNNAMED, { name: "Treasury", expectedRevision: 0 }), put("owner", BUDGET, { name: "Treasury", expectedRevision: 1 }),
    // An archive that names a version is accepted for the current one only.
    ...["{", "[]", "null", "1", '{"expectedRevision":"4"}', '{"expectedRevision":-1}', '{"expectedRevision":1.5}', '{"expectedRevision":null}', '{"expectedRevision":2,"name":"Treasury"}',
      '{"expectedRevision":1}', '{"expectedRevision":3}'].map((body) => ["owner", "POST", archive(BUDGET), body]),
    ["owner", "POST", archive("never-existed"), "{"], ["analyst", "POST", archive(BUDGET), '{"expectedRevision":2}'],
    // Archived once. From then on it is not found, for everyone and for every request.
    ["owner", "POST", archive(BUDGET), '{"expectedRevision":2}'], ["owner", "POST", archive(BUDGET), '{"expectedRevision":2}'], ["owner", "POST", archive(BUDGET)], ["admin", "POST", archive(BUDGET)], put("admin", BUDGET, { name: "Again", expectedRevision: 2 }),
    ...names.map((who) => [who, "GET", name(BUDGET)]), ["admin", "POST", archive(UNNAMED)], ["owner", "POST", archive(RUNWAY), "{}"],
  ];
  const seen = new Set();
  for (const request of [...reads, ...writes, ...reads]) seen.add(await compare(...request));
  assert.deepEqual([...seen].sort(), [200, 400, 401, 403, 404, 409], "every status of these routes was met");
});

test("the field accepts exactly the names the service accepts", () => {
  const samples = ["", " ", "\t", "a", " a ", "x".repeat(120), "x".repeat(121), ` ${"x".repeat(120)} `, "\u{1F4C8}".repeat(120), "\u{1F4C8}".repeat(121), "a\tb", "a\nb", "a\u0000b", "a\u007fb", "\u00a0a\u00a0", "Q1 & Q2", "עברית", "\ufeff"];
  for (const typed of samples) assert.equal(nameProblem(typed, null) === null, ProjectName.safeParse(typed).success, JSON.stringify(typed));
  // The one difference: the route's rule lets U+0080 to U+009F through, and then its table refuses them (0031_project_names.sql).
  for (const typed of ["a\u0080b", "a\u009fb"]) assert.deepEqual([nameProblem(typed, null) === null, ProjectName.safeParse(typed).success], [false, true]);
});

test("through the website's proxy, the page's client renames and archives in the real service", async (t) => {
  const { app, state } = realOwner();
  const env = { GEFI_MODE: "production", API_INTERNAL_URL: "https://control.example" }, forwarded = [];
  let who = "owner";
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = String(input);
    if (url.startsWith("/api/control/")) {
      const request = new Request(`https://site.example${url}`, init);
      request.headers.set("authorization", `Bearer ${PEOPLE[who].token}`);
      return forwardControlRequest(request, url.slice("/api/control/".length).split("/"), env);
    }
    forwarded.push([init.method, new URL(url).pathname, init.headers.get("content-type"), Buffer.from(init.body ?? "").toString()]);
    return app.request(new URL(url).pathname, { method: init.method, headers: init.headers, ...(init.body && { body: init.body }) });
  });

  const renamed = await renameProject(RUNWAY, { name: "Cash runway 2027", revision: 3 });
  assert.deepEqual([renamed.kind, renamed.lost, renamed.names.name, renamed.names.revision], ["renamed", false, "Cash runway 2027", 4]);
  assert.deepEqual(forwarded, [["PUT", name(RUNWAY), "application/json", '{"name":"Cash runway 2027","expectedRevision":3}']], "sent once, as typed");

  // The other administrator still has version 3 on screen. Their name is refused and the newer one is read.
  who = "admin";
  const stale = await renameProject(RUNWAY, { name: "Runway for the board", revision: 3 });
  assert.deepEqual([stale.kind, stale.names.name, stale.names.revision, stale.names.history.at(-1).actorId], ["conflict", "Cash runway 2027", 4, PEOPLE.owner.id]);
  assert.equal((await renameProject(RUNWAY, { name: "Cash runway 2027", revision: 4 })).kind, "same");
  assert.equal((await renameProject(RUNWAY, { name: "Runway for the board", revision: 4 })).names.revision, 5);

  who = "viewer";
  assert.deepEqual([await renameProject(RUNWAY, { name: "Mine", revision: 5 }), await archiveProject(RUNWAY, 5)], [{ kind: "not_allowed" }, { kind: "not_allowed" }]);
  assert.equal((await readProjectNames(RUNWAY)).names.revision, 5, "a viewer reads the name and its history");
  // Reported as a fault of the service: its own comment says that any member may read a granted project's name.
  who = "reviewer";
  assert.deepEqual(await readProjectNames(RUNWAY), { kind: "denied" });

  // The box was ticked while the project had its earlier name. The service refuses, and the project stays open.
  who = "owner";
  forwarded.length = 0;
  const early = await archiveProject(RUNWAY, 4);
  assert.deepEqual([early.kind, early.names.name, state.domainProjects.find((row) => row.id === RUNWAY).archivedAt], ["changed", "Runway for the board", null]);
  assert.deepEqual(forwarded, [["POST", archive(RUNWAY), "application/json", '{"expectedRevision":4}'], ["GET", name(RUNWAY), null, ""]]);

  forwarded.length = 0;
  const archived = await archiveProject(RUNWAY, 5);
  assert.equal(archived.kind, "archived");
  assert.equal(archived.record.name, "Runway for the board");
  assert.equal(archived.record.archivedAt, state.domainProjects.find((row) => row.id === RUNWAY).archivedAt.toISOString());
  assert.deepEqual(forwarded, [["POST", archive(RUNWAY), "application/json", '{"expectedRevision":5}']], "sent once, with the version of the name on screen");
  assert.deepEqual([await archiveProject(RUNWAY, 5), await readProjectNames(RUNWAY), await renameProject(RUNWAY, { name: "Back", revision: 5 })],
    [{ kind: "not_found", lost: false }, { kind: "not_found" }, { kind: "not_found", lost: false }]);
  assert.deepEqual(state.auditEvents.map((event) => event.kind), ["project.renamed", "project.renamed", "project.archived"], "the activity entries are kept");
});

test("archiving deletes nothing, but activity about the project's models is no longer shown", async () => {
  const { app, state } = realOwner(), when = at("2026-12-01T09:00:00Z");
  state.models.push({ id: "model-1", organizationId: ORGANIZATION, projectId: RUNWAY, name: "Runway", version: 1, status: "draft", contentHash: null, createdAt: when, updatedAt: when });
  state.auditEvents.push({ id: "event-1", organizationId: ORGANIZATION, actorId: PEOPLE.owner.id, kind: "model.created", subjectType: "model", subjectId: "model-1", payload: {}, createdAt: when });
  const headers = { authorization: `Bearer ${PEOPLE.owner.token}` };
  const shown = async () => (await (await app.request("/v1/audit", { headers })).json()).items.map((event) => event.kind);
  assert.deepEqual(await shown(), ["model.created"]);
  assert.equal((await app.request(archive(RUNWAY), { method: "POST", headers })).status, 200);
  assert.deepEqual(await shown(), ["project.archived"]);
  assert.deepEqual([state.models.length, state.auditEvents.map((event) => event.kind)], [1, ["model.created", "project.archived"]]);
});
