import { test } from "node:test";
import assert from "node:assert/strict";
import { canGive, endOfDay, giveAccess, LEVELS, levelOf, peopleProblem, permissionsFor, readPeople, removeAccess } from "./project-people.ts";

const API = "/api/control/v1", GRANTS = `${API}/projects/prj_1/grants`;
const [ME, ANA, BEN] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
const FULL = [...new Set(LEVELS.flatMap((level) => level.permissions))];
const grant = (userId, extra = {}) => ({ projectId: "prj_1", userId, permissions: FULL, createdAt: "2026-12-01T00:00:00.000Z", expiresAt: null, revokedAt: null, ...extra });
const member = (userId, displayName, role = "analyst") => ({ userId, displayName, role, email: `${displayName}@example.test`, disabled: false, createdAt: null });
function serve(t, routes) {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (path, init = {}) => {
    const key = `${init.method ?? "GET"} ${path}`, listed = routes[key], answer = typeof listed === "function" ? listed() : listed;
    seen.push({ key, body: init.body && JSON.parse(init.body) });
    if (answer === "lost") throw new TypeError("network");
    return Response.json(answer?.[1] ?? { error: "not_found" }, { status: answer?.[0] ?? 404 });
  });
  return { seen, sent: () => seen.filter((row) => !row.key.startsWith("GET")) };
}
const base = (grants) => ({ [`GET ${API}/projects`]: [200, { organizationId: "org", projectIds: ["prj_1"] }], [`GET ${API}/projects/prj_1/name`]: [200, { projectId: "prj_1", name: "Trial" }], [`GET ${API}/auth/me`]: [200, { userId: ME }],
  [`GET ${API}/members`]: [200, { items: [member(ANA, "Ana"), member(BEN, "Ben"), member(ME, "Me", "owner")] }], [`GET ${GRANTS}`]: [200, { items: grants }] });
const NOW = new Date("2026-12-25T12:00:00Z");

test("people with current access come first, and ended or removed access is not current", async (t) => {
  serve(t, base([grant(ME), grant(ANA, { expiresAt: "2026-12-25T11:59:59.000Z" }), grant(BEN, { revokedAt: "2026-12-20T00:00:00.000Z" })]));
  const read = await readPeople("prj_1", undefined, NOW);
  assert.equal(read.kind, "ready");
  assert.deepEqual(read.people.map((person) => [person.displayName, person.standing, person.you]), [["Me", "current", true], ["Ana", "ended", false], ["Ben", "removed", false]]);
  assert.deepEqual([read.mine, read.name], [FULL, "Trial"]);
});
test("a refusal, an ended session, a lost project and an outage are different answers, and none of them lists a person", async (t) => {
  for (const [change, expected] of [[{ [`GET ${API}/members`]: [403, { error: "permission_denied" }] }, "refused"], [{ [`GET ${GRANTS}`]: [404, { error: "not_found" }] }, "no_current_access"],
    [{ [`GET ${API}/projects`]: [200, { organizationId: "org", projectIds: [] }] }, "no_current_access"], [{ [`GET ${API}/projects`]: [401, { error: "unauthorized" }] }, "unavailable"], [{ [`GET ${GRANTS}`]: "lost" }, "unavailable"]]) {
    serve(t, { ...base([grant(ME)]), ...change });
    const read = await readPeople("prj_1", undefined, NOW);
    assert.equal(read.kind, expected);
    assert.equal(read.people, undefined);
    t.mock.restoreAll();
  }
});
test("a level holding more than the reader holds cannot be chosen", () => {
  const read = LEVELS[0].permissions;
  assert.deepEqual(["read", "review", "calculate", "same"].map((level) => canGive(level, read)), [true, false, false, true]);
  assert.deepEqual(permissionsFor("same", read), read);
  assert.equal(levelOf(grant(ANA, { permissions: [...LEVELS[1].permissions].reverse() }), FULL), "review");
  assert.equal(levelOf(grant(ANA, { permissions: ["jobs:read"] }), FULL), null);
});
test("the last day ends at 23:59 UTC, and a day that is over or does not exist is refused", () => {
  assert.equal(endOfDay("", NOW), null);
  assert.equal(endOfDay("2026-12-25", NOW), "2026-12-25T23:59:59.000Z");
  for (const day of ["2026-12-24", "2027-02-30", "25/12/2026"]) assert.equal(endOfDay(day, NOW), undefined);
});
test("giving access sends exactly the chosen permissions once", async (t) => {
  const { sent } = serve(t, { ...base([grant(ME)]), [`PUT ${GRANTS}/${ANA}`]: [201, grant(ANA, { permissions: LEVELS[0].permissions })] });
  assert.equal((await giveAccess("prj_1", { userId: ANA, grant: null }, LEVELS[0].permissions, null)).ok, true);
  assert.deepEqual(sent(), [{ key: `PUT ${GRANTS}/${ANA}`, body: { permissions: LEVELS[0].permissions, expiresAt: null } }]);
});
test("a change someone else made in the meantime is not overwritten", async (t) => {
  const { sent } = serve(t, base([grant(ME), grant(ANA, { permissions: ["runs:read"] })]));
  for (const answer of [await giveAccess("prj_1", { userId: ANA, grant: null }, FULL, null), await removeAccess("prj_1", { userId: ANA, grant: grant(ANA) })]) {
    assert.deepEqual(answer, { ok: false, code: "access_changed_since_read", unknown: false });
    assert.match(peopleProblem(answer), /Nothing was sent/);
  }
  assert.deepEqual(sent(), []);
});
test("after a lost answer, a repeat finds the change stored and sends nothing more", async (t) => {
  let stored = grant(ANA);
  const { sent } = serve(t, { ...base([]), [`GET ${GRANTS}`]: () => [200, { items: [grant(ME), stored] }],
    [`POST ${GRANTS}/${ANA}/revocations`]: () => { stored = { ...stored, revokedAt: "2026-12-25T12:00:00.000Z" }; return "lost"; } });
  const person = { userId: ANA, grant: grant(ANA) }, first = await removeAccess("prj_1", person);
  assert.deepEqual([first.ok, first.unknown], [false, true]);
  assert.match(peopleProblem(first), /may have happened/);
  assert.equal((await removeAccess("prj_1", person)).ok, true);
  assert.equal(sent().length, 1);
});
test("the last administrator's refusal says what to do first", () => {
  assert.match(peopleProblem({ code: "last_project_administrator", unknown: false }), /Give another one access first/);
});
