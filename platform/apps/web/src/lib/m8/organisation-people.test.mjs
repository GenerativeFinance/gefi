import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { changeRole, endedText, endSessions, invite, mayManage, organisationProblem, readOrganisation, removeMember, ROLES, withdraw } from "./organisation-people.ts";

const API = "/api/control/v1", [ME, ANA] = [1, 2].map((n) => `00000000-0000-4000-8000-00000000000${n}`), INV = "00000000-0000-4000-8000-0000000000a1";
const member = (userId, displayName, role) => ({ userId, displayName, role, email: `${displayName}@example.test`, disabled: false, createdAt: null });
const row = { id: INV, email: "new@example.test", role: "viewer", status: "open", createdAt: "2026-12-25T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z" };
const ana = member(ANA, "Ana", "analyst"), listed = [200, { items: [member(ME, "Me", "owner"), ana] }];
const all = { [`GET ${API}/members`]: listed, [`GET ${API}/invitations`]: [200, { items: [row] }], [`GET ${API}/auth/me`]: [200, { userId: ME, roles: ["owner"] }] };
function serve(t, routes) {
  t.mock.restoreAll();
  const sent = [];
  t.mock.method(globalThis, "fetch", async (path, init = {}) => {
    const key = `${init.method ?? "GET"} ${path}`, answer = routes[key];
    if (!key.startsWith("GET")) sent.push([key, init.body && JSON.parse(init.body)]);
    if (answer === "lost") throw new TypeError("network");
    return Response.json(answer?.[1] ?? { error: "not_found" }, { status: answer?.[0] ?? 404 });
  });
  return sent;
}

test("the roles are the API's, and only an owner may touch the owner role", () => {
  const api = readFileSync(new URL("../../../../api/src/member-routes.ts", import.meta.url), "utf8");
  assert.deepEqual(ROLES.map((role) => role.id).sort(), [.../MEMBER_ROLES = \[([^\]]+)\]/.exec(api)[1].matchAll(/"(\w+)"/g)].map((match) => match[1]).sort());
  assert.deepEqual([mayManage("owner", "owner"), mayManage("admin", "viewer"), mayManage("admin", "owner"), mayManage("admin", "viewer", "owner"), mayManage("analyst", "viewer")], [true, true, false, false, false]);
});
test("a refusal, an ended session and an outage are different answers, and none names a person", async (t) => {
  serve(t, all);
  assert.deepEqual((await readOrganisation()).members.map((person) => person.displayName), ["Ana", "Me"]);
  for (const [path, answer, kind] of [["members", [403, { error: "permission_denied" }], "refused"], ["auth/me", [401, { error: "session_revoked" }], "signed_out"], ["invitations", "lost", "unavailable"], ["members", [200, { items: [{}] }], "unavailable"]]) {
    serve(t, { ...all, [`GET ${API}/${path}`]: answer });
    const read = await readOrganisation();
    assert.deepEqual([read.kind, read.members, read.invitations], [kind, undefined, undefined]);
  }
});
test("a change is sent once: not over someone else's change, and not again after a lost answer", async (t) => {
  const put = `PUT ${API}/members/${ANA}`, removal = `POST ${API}/members/${ANA}/removal`, none = { projectsWithoutAdministrator: [] };
  let sent = serve(t, { ...all, [put]: [200, { projectsWithoutAdministrator: ["prj"] }] });
  assert.deepEqual(await changeRole(ana, "viewer"), { ok: true, value: { projectsWithoutAdministrator: ["prj"] } });
  assert.deepEqual(sent, [[put, { role: "viewer" }]]);
  sent = serve(t, { ...all, [put]: "lost" });
  assert.equal((await changeRole(ana, "viewer")).unknown, true);
  const became = (...people) => ({ [`GET ${API}/members`]: [200, { items: people }] });
  sent = serve(t, became({ ...ana, role: "viewer" }));
  assert.deepEqual([await changeRole(ana, "viewer"), (await removeMember(ana)).code], [{ ok: true, value: none }, "member_changed_since_read"]);
  assert.equal((await changeRole(ana, "admin")).code, "member_changed_since_read");
  assert.deepEqual(sent, []);
  sent = serve(t, became());
  assert.deepEqual(await removeMember(ana), { ok: true, value: none });
  assert.deepEqual([(await changeRole(ana, "viewer")).code, sent], ["member_changed_since_read", []]);
  sent = serve(t, { ...all, [removal]: [409, { error: "last_owner_required" }] });
  assert.match(organisationProblem(await removeMember(ana)), /at least one owner/);
});
test("signing a person out says how many sessions ended, and a lost answer may be repeated", async (t) => {
  const path = `POST ${API}/users/${ANA}/browser-sessions/revocations`;
  const sent = serve(t, { [path]: [200, { revoked: 2 }] });
  assert.deepEqual(await endSessions(ana), { ok: true, value: { revoked: 2 } });
  assert.deepEqual(sent, [[path, undefined]]);
  assert.deepEqual([0, 1, 2].map((count) => endedText("Ana", count)), ["Ana had no open session. Nothing was changed.", "Ana was signed out of 1 session. They can sign in again.", "Ana was signed out of 2 sessions. They can sign in again."]);
  for (const [answer, code, unknown] of [["lost", "control_api_unavailable", true], [[403, { error: "permission_denied" }], "permission_denied", false], [[404, { error: "not_found" }], "not_found", false], [[200, {}], "unexpected_response_shape", true]]) {
    serve(t, { [path]: answer });
    assert.deepEqual(await endSessions(ana), { ok: false, code, unknown });
  }
});
test("an invitation whose answer was lost says that its link is lost too, and never asks to press again", async (t) => {
  const path = `POST ${API}/invitations`, token = "t".repeat(43);
  serve(t, { [path]: [201, { ...row, token }] });
  assert.equal((await invite("new@example.test", "viewer")).value.token, token);
  for (const answer of ["lost", [503, { error: "down" }], [201, row]]) {
    serve(t, { [path]: answer });
    const got = await invite("new@example.test", "viewer");
    assert.deepEqual([got.code, got.unknown], ["invitation_unanswered", false]);
  }
  serve(t, { [`${path}/${INV}/revocations`]: [200, { ...row, status: "revoked" }] });
  assert.equal((await withdraw(INV)).ok, true);
});
test("every refusal of the member routes has its own words", () => {
  const api = readFileSync(new URL("../../../../api/src/member-routes.ts", import.meta.url), "utf8"), before = api.slice(0, api.indexOf('"/v1/invitations/acceptances"'));
  for (const [, code] of before.matchAll(/error: "(\w+)"/g)) if (code !== "authenticated_mode_required") assert.doesNotMatch(organisationProblem({ code, unknown: false }), /Code:/, code);
});
