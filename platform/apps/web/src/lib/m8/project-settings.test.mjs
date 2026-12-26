// #1276 / #82: what /workspace/access/settings makes of every answer the service, the website's proxy or a broken
// connection can give. Every value is synthetic; no service runs here. project-settings-owner.test.mjs runs the same client
// against the real routes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { archiveProject, loadSettings, nameProblem, projectNames, recheckArchive, recheckRename, renameProject, writeAnswer } from "./project-settings.ts";

const ID = "prj_alpha", [ORGANIZATION, ME, OTHER] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
const row = (revision, name, actorId = ME) => ({ revision, name, actorId, createdAt: `2026-12-0${revision}T09:00:00.000Z` });
const view = (...history) => ({ projectId: ID, name: history.at(-1)?.name ?? null, revision: history.length, history });
const before = view(row(1, "Draft"), row(2, "Plan")), sent = { name: "Forecast", revision: 2 };
const after = view(...before.history, row(3, "Forecast"));
const json = (status, body) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const broken = () => { throw new TypeError("fetch failed"); };

/** Answers each request in turn and keeps what was asked. A request nobody expected fails the test. */
function answers(t, ...queue) {
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    asked.push(`${init.method ?? "GET"} ${url}${init.body ? ` ${init.body}` : ""}`);
    assert.ok(queue.length, `unexpected request: ${asked.at(-1)}`);
    return queue.shift()();
  });
  return asked;
}
const NAME = "/api/control/v1/projects/prj_alpha/name", ARCHIVE = "/api/control/v1/projects/prj_alpha/archive", ACCESS = "/api/workspace/access";
const PUT = `PUT ${NAME} {"name":"Forecast","expectedRevision":2}`, POST = `POST ${ARCHIVE} {"expectedRevision":2}`;

test("a name that cannot be sent is explained", () => {
  assert.equal(nameProblem("  ", "Plan"), "Enter a name.");
  assert.equal(nameProblem("x".repeat(134), "Plan"), "Use at most 120 characters. This name has 134.");
  for (const hidden of ["\t", "\u0000", "\u007f", "\u0085"]) assert.equal(nameProblem(`one${hidden}two`, "Plan"), "Remove the tab or other hidden character from this name.");
  assert.equal(nameProblem(" Plan ", "Plan"), "This is already the name of the project.");
  assert.deepEqual([nameProblem("Plan 2", "Plan"), nameProblem("Plan", null), nameProblem("x".repeat(120), null)], [null, null, null]);
});

test("each refusal has one meaning, and only an answer that proves nothing counts as lost", () => {
  const meaning = {
    signed_out: [[401, "unauthorized"], [401, "session_revoked"], [401, "mfa_required"]],
    denied: [[403, "membership_required"]],
    not_allowed: [[403, "permission_denied"]],
    not_found: [[404, "not_found"]],
    changed: [[409, "name_revision_conflict"], [409, "name_unchanged"], [409, "conflict"]],
    refused: [[400, "validation_failed"], [400, "invalid_control_path"], [403, "cross_origin_request"], [404, "unknown"], [413, "request_too_large"], [429, "unknown"],
      [503, "runtime_not_configured"], [503, "project_access_unavailable"], [503, "identity_verifier_unavailable"], [503, "identity_verifier_required"]],
    lost: [[0, "control_api_unavailable"], [408, "unknown"], [499, "control_request_cancelled"], [500, "internal_error"], [502, "unexpected_response_shape"],
      [502, "unknown"], [503, "control_api_unavailable"], [503, "unknown"], [504, "unknown"]],
  };
  for (const [kind, cases] of Object.entries(meaning)) for (const [status, error] of cases) assert.equal(writeAnswer(status, error), kind, `${status} ${error}`);
});

test("a rename is done only when the record shows the sent name as the next version", async (t) => {
  const asked = answers(t, json(200, after));
  assert.deepEqual(await renameProject(ID, sent), { kind: "renamed", names: after, lost: false });
  assert.deepEqual(asked, [PUT], "one request, and no second read is needed");
});

test("an answer that shows something else counts as lost, and the name is read again", async (t) => {
  for (const body of [before, view(...before.history, row(3, "Other")), view(...before.history, row(3, "Plan 3"), row(4, "Forecast")), { ...after, projectId: "prj_beta" }, { ...after, name: "Plan" }, { ok: true }, null]) {
    const asked = answers(t, json(200, body), json(200, before));
    assert.deepEqual(await renameProject(ID, sent), { kind: "not_renamed", names: before }, JSON.stringify(body));
    assert.deepEqual(asked, [PUT, `GET ${NAME}`]);
    t.mock.restoreAll();
  }
});

test("a lost rename is settled by what the record says now", async (t) => {
  const read = (body) => json(200, body), taken = view(...before.history, row(3, "Theirs", OTHER)), again = view(...after.history, row(4, "Theirs", OTHER));
  for (const [second, result] of [
    [read(after), { kind: "renamed", names: after, lost: true }],
    [read(before), { kind: "not_renamed", names: before }],
    [read(taken), { kind: "conflict", names: taken }],
    [read(again), { kind: "replaced", names: again, revision: 3 }],
    [broken, { kind: "unknown" }], [json(503, { error: "control_api_unavailable" }), { kind: "unknown" }], [json(200, { ok: true }), { kind: "unknown" }],
    [json(401, { error: "unauthorized" }), { kind: "signed_out", lost: true }], [json(403, { error: "permission_denied" }), { kind: "denied", lost: true }],
    [json(404, { error: "not_found" }), { kind: "not_found", lost: true }],
  ]) {
    const asked = answers(t, broken, second);
    assert.deepEqual(await renameProject(ID, sent), result);
    assert.deepEqual(asked, [PUT, `GET ${NAME}`], "the rename is not sent again");
    t.mock.restoreAll();
    answers(t, second);
    assert.deepEqual(await recheckRename(ID, sent), result, "and the same when the person checks again");
    t.mock.restoreAll();
  }
});

test("a rename on an older version shows the newer name, and the same name is no change", async (t) => {
  const taken = view(...before.history, row(3, "Theirs", OTHER)), same = view(...before.history, row(3, "Forecast", OTHER));
  for (const [error, body, result] of [
    ["name_revision_conflict", json(200, taken), { kind: "conflict", names: taken }],
    ["name_revision_conflict", json(200, same), { kind: "same", names: same }],
    ["name_unchanged", json(200, view(row(1, "Draft"), row(2, "Forecast"))), { kind: "same", names: view(row(1, "Draft"), row(2, "Forecast")) }],
    // The storage refused it although the version is still the current one.
    ["ownership_or_constraint_violation", json(200, before), { kind: "refused" }],
    ["name_revision_conflict", broken, { kind: "refused" }],
    ["name_revision_conflict", json(404, { error: "not_found" }), { kind: "not_found", lost: false }],
  ]) {
    answers(t, json(409, { error, revision: 3 }), body);
    assert.deepEqual(await renameProject(ID, sent), result, error);
    t.mock.restoreAll();
  }
});

test("a definite refusal is final: nothing is read or sent again", async (t) => {
  for (const [status, error, result] of [
    [400, "validation_failed", { kind: "refused" }], [401, "unauthorized", { kind: "signed_out", lost: false }], [403, "membership_required", { kind: "denied", lost: false }],
    [403, "permission_denied", { kind: "not_allowed" }], [404, "not_found", { kind: "not_found", lost: false }], [503, "project_access_unavailable", { kind: "refused" }],
  ]) {
    const asked = answers(t, json(status, { error }), json(status, { error }));
    assert.deepEqual(await renameProject(ID, sent), result, error);
    assert.deepEqual(await archiveProject(ID, 2), result, error);
    assert.deepEqual(asked, [PUT, POST]);
    t.mock.restoreAll();
  }
});

test("nothing is archived without the tick, and archived only with the service's time", async (t) => {
  const record = { projectId: ID, name: "Plan", createdAt: "2026-12-01T09:00:00.000Z", archivedAt: "2026-12-20T09:00:00.000Z" };
  let asked = answers(t);
  assert.deepEqual(await archiveProject(ID, null), { kind: "not_confirmed" });
  assert.deepEqual(asked, []);
  t.mock.restoreAll();
  asked = answers(t, json(200, record));
  assert.deepEqual(await archiveProject(ID, 2), { kind: "archived", record });
  assert.deepEqual(asked, [POST], "one request, with the version the box was ticked for");
  t.mock.restoreAll();
  for (const body of [{ ...record, archivedAt: null }, { ...record, archivedAt: "today" }, { ...record, projectId: "prj_beta" }, { ok: true }]) {
    answers(t, json(200, body), json(404, { error: "not_found" }));
    assert.deepEqual(await archiveProject(ID, 2), { kind: "not_found", lost: true }, JSON.stringify(body));
    t.mock.restoreAll();
  }
});

test("a project that is not what the box was ticked for is not archived: the service refuses, and the page reads why", async (t) => {
  const taken = view(...before.history, row(3, "Theirs", OTHER)), unnamed = { projectId: ID, name: null, revision: 0, history: [] };
  for (const [ticked, read, result] of [
    [2, json(200, taken), { kind: "changed", names: taken }], [0, json(200, before), { kind: "changed", names: before }], [2, json(200, unnamed), { kind: "changed", names: unnamed }],
    // Refused for another reason, or the name cannot be read: the refusal is certain, the reason is not guessed.
    [2, json(200, before), { kind: "refused" }], [2, broken, { kind: "refused" }], [2, json(503, { error: "control_api_unavailable" }), { kind: "refused" }], [2, json(200, { ...before, projectId: "prj_beta" }), { kind: "refused" }],
    [2, json(401, { error: "unauthorized" }), { kind: "signed_out", lost: false }], [2, json(403, { error: "membership_required" }), { kind: "denied", lost: false }],
    [2, json(404, { error: "not_found" }), { kind: "not_found", lost: false }],
  ]) {
    const asked = answers(t, json(409, { error: "name_revision_conflict", revision: 3 }), read);
    assert.deepEqual(await archiveProject(ID, ticked), result);
    assert.deepEqual(asked, [`POST ${ARCHIVE} {"expectedRevision":${ticked}}`, `GET ${NAME}`], "the archive is not sent again");
    t.mock.restoreAll();
  }
});

test("no wait around a write is without an end", { timeout: 5_000 }, async (t) => {
  // The time limit is over at once here. A request without one is never settled, and then neither is this test.
  const answered = [];
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort());
  t.mock.method(globalThis, "fetch", async (url, { signal }) => answered.shift()?.() ?? new Promise((resolve, reject) => { if (signal?.aborted) reject(signal.reason); }));
  assert.deepEqual(await renameProject(ID, sent), { kind: "unknown" });
  assert.deepEqual(await archiveProject(ID, 2), { kind: "unknown" });
  answered.push(json(409, { error: "name_revision_conflict" }));
  assert.deepEqual(await archiveProject(ID, 2), { kind: "refused" });
});

test("a lost archive is never called archived: the project is read again", async (t) => {
  for (const [second, result] of [
    [json(200, before), { kind: "still_open", names: before }], [json(404, { error: "not_found" }), { kind: "not_found", lost: true }],
    [broken, { kind: "unknown" }], [json(503, {}), { kind: "unknown" }], [json(404, {}), { kind: "unknown" }],
    [json(401, { error: "unauthorized" }), { kind: "signed_out", lost: true }], [json(403, { error: "membership_required" }), { kind: "denied", lost: true }],
  ]) {
    const asked = answers(t, broken, second, second);
    assert.deepEqual(await archiveProject(ID, 2), result);
    assert.deepEqual(await recheckArchive(ID), result);
    assert.deepEqual(asked, [POST, `GET ${NAME}`, `GET ${NAME}`], "the archive is not sent again");
    t.mock.restoreAll();
  }
});

test("a record whose name is not the newest of its history is not shown", () => {
  assert.equal(projectNames.safeParse(before).success, true);
  assert.equal(projectNames.safeParse(view()).success, true, "a project without a name");
  for (const wrong of [{ ...before, name: "Draft" }, { ...before, name: null }, { ...before, revision: 3 }, { ...view(), revision: 1 }, { ...view(), name: "Plan" }])
    assert.equal(projectNames.safeParse(wrong).success, false, JSON.stringify(wrong));
});

const access = (roles, projectIds) => json(200, { organizationId: ORGANIZATION, userId: ME, roles, projectIds });

test("one project is read after the access check, with controls for owners and administrators only", async (t) => {
  for (const [role, administers] of [["owner", true], ["admin", true], ["analyst", false], ["viewer", false], ["developer", false], ["regulator", false]]) {
    const asked = answers(t, access([role], [ID]), json(200, before));
    assert.deepEqual(await loadSettings(`project=${ID}`), { kind: "project", names: before, userId: ME, administers }, role);
    assert.deepEqual(asked, [`GET ${ACCESS}`, `GET ${NAME}`]);
    t.mock.restoreAll();
  }
  // The access check refuses reviewers. If the name route answers them, they see the name, and no control.
  answers(t, json(403, null), json(200, before));
  assert.deepEqual(await loadSettings(`project=${ID}`), { kind: "project", names: before, userId: null, administers: false });
  t.mock.restoreAll();
  const asked = answers(t, access(["owner"], ["prj_beta"]));
  assert.deepEqual(await loadSettings(`project=${ID}`), { kind: "missing", projectId: ID, userId: ME });
  assert.deepEqual(asked, [`GET ${ACCESS}`], "a project outside the grant is not asked for");
});

test("without an answer no project is shown", async (t) => {
  for (const [first, second, kind] of [
    [json(401, null), null, "signed_out"], [json(503, null), null, "unavailable"], [json(200, { ok: true }), null, "unavailable"], [broken, null, "unavailable"],
    [json(403, null), json(403, { error: "permission_denied" }), "denied"], [json(403, null), json(403, { error: "membership_required" }), "denied"],
    [access(["owner"], [ID]), json(401, { error: "unauthorized" }), "signed_out"], [access(["owner"], [ID]), json(404, { error: "not_found" }), "missing"],
    [access(["owner"], [ID]), broken, "unavailable"], [access(["owner"], [ID]), json(200, { ...before, projectId: "prj_beta" }), "unavailable"],
  ]) {
    answers(t, ...[first, second].filter(Boolean));
    assert.equal((await loadSettings(`project=${ID}`)).kind, kind);
    t.mock.restoreAll();
  }
  answers(t, json(403, null));
  assert.deepEqual(await loadSettings(""), { kind: "denied" }, "without a project there is nothing more to ask");
});

test("the list is sorted by name, with the projects that have none at the end", async (t) => {
  const names = { a1: "plan 10", a2: "Plan 9", a3: null, a4: "Archive me", a5: null, a6: undefined };
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url === ACCESS) return access(["viewer"], Object.keys(names).reverse())();
    const id = url.split("/").at(-2), name = names[id];
    if (name === undefined) return json(404, { error: "not_found" })();
    return id === "a5" ? json(503, {})() : json(200, { projectId: id, name, revision: name ? 1 : 0, history: name ? [row(1, name)] : [] })();
  });
  const list = await loadSettings("project=a1&project=a2");
  assert.equal(list.kind, "list");
  assert.equal(list.badLink, true, "two projects in the address open neither");
  assert.deepEqual(list.rows, [["a4", "Archive me", true], ["a2", "Plan 9", true], ["a1", "plan 10", true], ["a3", null, true], ["a5", null, false]]
    .map(([projectId, name, read]) => ({ projectId, name, read })), "a project archived between the two reads is left out");
});

test("when names are not answered, the rest of a long list is not asked for", async (t) => {
  const ids = Array.from({ length: 40 }, (_, i) => `p${String(i).padStart(2, "0")}`);
  let asked = 0;
  t.mock.method(globalThis, "fetch", async (url) => url === ACCESS ? access(["owner"], ids)() : (asked += 1, json(503, {})()));
  const list = await loadSettings("");
  assert.deepEqual([list.rows.length, list.rows.every((item) => !item.read), list.badLink], [40, true, false]);
  assert.ok(asked <= 8, `${asked} names were asked for`);
  for (const [status, error, kind] of [[401, "unauthorized", "signed_out"], [403, "membership_required", "denied"]]) {
    t.mock.method(globalThis, "fetch", async (url) => url === ACCESS ? access(["owner"], ids)() : json(status, { error })());
    assert.deepEqual(await loadSettings(""), { kind }, "a session or a membership that ends while the names are read ends the list");
  }
});
