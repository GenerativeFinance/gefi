import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createProject, listProjects, projectLabel, projectNameProblem, readProjectNames } from "./projects.ts";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("a project whose name cannot be read is listed by its id", async () => {
  globalThis.fetch = async (url) => String(url).endsWith("/v1/projects") ? answer(200, { organizationId: "org-1", projectIds: ["a", "b"] })
    : String(url).includes("/a/") ? answer(200, { projectId: "a", name: "Seed round" }) : answer(404, { error: "not_found" });
  assert.deepEqual(await listProjects(), { ok: true, projects: [{ id: "a", name: "Seed round" }, { id: "b", name: null }] });
});

test("names are read a few at a time, only for the asked projects, and an ended request asks no more", async () => {
  const ids = Array.from({ length: 20 }, (_, index) => `p${index}`);
  let open = 0, most = 0, asked = 0;
  globalThis.fetch = async (url) => { asked += 1; most = Math.max(most, ++open); await new Promise((done) => setTimeout(done, 1)); open -= 1; const id = /projects\/(p\d+)\/name$/.exec(String(url))[1]; return answer(200, { projectId: id === "p3" ? "p4" : id, name: id === "p5" ? null : `Name ${id}` }); };
  const names = await readProjectNames(ids);
  assert.deepEqual([names.size, names.get("p0"), names.get("p3"), names.get("p5"), asked, most], [18, "Name p0", undefined, undefined, 20, 6]);
  asked = 0;
  assert.equal((await readProjectNames(ids, AbortSignal.abort())).size, 0);
  assert.equal(asked, 0);
  assert.deepEqual([projectLabel("p0", "Seed round"), projectLabel("p0", null), projectLabel("p0", undefined)], ["Seed round · p0", "p0", "p0"]);
});

test("someone who may not list projects gets those whose cash results they can read, and any other refusal stays one", async () => {
  const reply = (status, cash) => async (url) => String(url).endsWith("/v1/projects") ? answer(status, { error: "permission_denied" }) : String(url).endsWith("/cash-projects") ? cash : answer(403, { error: "permission_denied" });
  globalThis.fetch = reply(403, answer(200, { projectIds: ["a"] }));
  assert.deepEqual(await listProjects(), { ok: true, projects: [{ id: "a", name: null }] });
  globalThis.fetch = reply(403, answer(403, { error: "permission_denied" }));
  assert.deepEqual(await listProjects(), { ok: false, status: 403, error: "permission_denied" });
  globalThis.fetch = reply(401, answer(200, { projectIds: ["a"] }));
  assert.equal((await listProjects()).status, 401);
});

test("creating sends the trimmed name under the given key and sorts every answer", async () => {
  let sent;
  const reply = (status, body) => { globalThis.fetch = async (url, init) => { sent = { url: String(url), init }; return answer(status, body); }; };
  reply(201, { projectId: "prj_1", name: "Seed round", createdAt: "x", archivedAt: null });
  assert.deepEqual(await createProject("  Seed round ", "key-1"), { kind: "created", project: { id: "prj_1", name: "Seed round" } });
  assert.deepEqual([sent.init.method, sent.init.headers["Idempotency-Key"], sent.init.body], ["POST", "key-1", '{"name":"Seed round"}']);
  for (const [status, error, kind] of [[401, "unauthorized", "signed_out"], [403, "permission_denied", "refused"], [404, "not_found", "refused"], [409, "idempotency_conflict", "conflict"], [503, "x", "unknown"], [400, "validation_failed", "failed"]]) {
    reply(status, { error });
    assert.deepEqual(await createProject("a", "k"), { kind, code: error });
  }
  globalThis.fetch = async () => { throw new TypeError("offline"); };
  assert.equal((await createProject("a", "k")).kind, "unknown");
  reply(201, { nothing: true });
  assert.equal((await createProject("a", "k")).kind, "unknown", "an answer that cannot be read may still have made the project");
});

test("a name is checked by the API's rule", () => {
  assert.equal(projectNameProblem(" Seed round "), null);
  assert.equal(projectNameProblem("x".repeat(120)), null);
  for (const bad of ["", "   ", "x".repeat(121), "a\nb"]) assert.ok(projectNameProblem(bad), JSON.stringify(bad));
});
