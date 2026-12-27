// What the access page says about a change, and that its lists match the service (#1517).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { changeLabel, endings, endsAccessPage, explainAccess, findingLabel, permissionLabel, PERMISSIONS, receiptResponse, reviewResponse, ROLES, trialResponse } from "./access-control.ts";

const api = (file) => readFileSync(new URL(`../../../../api/src/${file}`, import.meta.url), "utf8");
const user = "15510000-0000-4000-8000-000000000011", name = (id) => ({ treasury: "Treasury" })[id] ?? id;
const plan = { schema: "gefi.access-change/v1", change: { kind: "removal", userId: user }, role: { before: "reviewer", after: null }, projectsWithoutAdministrator: [],
  ends: { projects: [{ projectId: "treasury", permissions: ["results:review", "runs:read"], expiresAt: null, manages: false }], reportCopies: [], schedules: [{ scheduleId: "s1", projectId: "treasury", as: ["recipient", "reviewer"] }], approvals: [{ kind: "cash_run", id: "r1", projectId: "treasury" }], waiting: [], jobs: [{ jobId: "j1", projectId: "other" }], sending: [{ projectId: "treasury", providerId: "own-data" }] } };

test("every ending the service names is shown, and an empty group is left out", () => {
  const { plan: read } = trialResponse.parse({ plan, planSha256: "a".repeat(64), sessionsEnded: 1 }), groups = endings(read, name);
  assert.deepEqual(groups.map((g) => g.rows.map((r) => r.text)), [["Treasury: Review results, Read calculations"], ["Treasury, as recipient and reviewer"], ["calculation in Treasury"], ["Job in other"], ["Your organization's own files for Treasury"]]);
  assert.equal(changeLabel(read, name), "Removed from the organization");
  assert.equal(changeLabel({ ...read, change: { kind: "role", userId: user, role: "viewer" }, role: { before: "reviewer", after: "viewer" } }, name), "Role changed from Reviewer to Viewer");
  const earlier = { ...plan, ends: { ...plan.ends, sending: undefined } };
  assert.throws(() => trialResponse.parse({ plan: earlier, planSha256: "a".repeat(64), sessionsEnded: 0 }));
  assert.equal(endings(receiptResponse.parse({ receiptId: user, plan: earlier, planSha256: "a".repeat(64), sessionsEnded: 0, by: user, at: "2026-12-27T10:00:00.000Z" }).plan, name).length, 4, "an earlier receipt still opens");
  assert.throws(() => trialResponse.parse({ plan: { ...plan, ends: { ...plan.ends, approvals: undefined } }, planSha256: "a".repeat(64), sessionsEnded: 0 }), "a missing list is never read as an empty one");
});

test("the roles, permissions, refusals and findings are the service's own", () => {
  const listed = (text, name) => [...new RegExp(`${name} = \\[([^\\]]+)\\]`).exec(text)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...ROLES], listed(api("member-routes.ts"), "MEMBER_ROLES"));
  assert.deepEqual([...PERMISSIONS], listed(api("project-routes.ts"), "PROJECT_PERMISSIONS"));
  for (const permission of PERMISSIONS) assert.notEqual(permissionLabel(permission), permission);
  const sources = api("access-changes.ts") + api("access-elevations.ts") + api("access-review.ts") + api("member-routes.ts").slice(0, api("member-routes.ts").indexOf('app.get("/v1/invitations"'));
  for (const [, code] of sources.matchAll(/error: (?:status === "lapsed" \? )?"([a-z_]+)"/g)) assert.ok(!explainAccess(code).includes("The service answered"), code);
  assert.ok(!explainAccess("elevation_decided").includes("The service answered"));
  for (const [, code] of api("access-review.ts").matchAll(/\["([a-z_]+)"\]/g)) if (code !== "reviewer") assert.notEqual(findingLabel(code), code);
});

test("the review keeps every field, so the saved file still matches its digest", () => {
  const review = { schema: "gefi.access-review/v1", organizationId: user, generatedAt: "2026-12-27T10:00:00.000Z", limits: { dormantAfterDays: 90, expiringWithinDays: 30 }, people: [], projects: [], added: "later" };
  const read = reviewResponse.parse({ reviewId: "e1", sha256: "b".repeat(64), review });
  assert.equal(read.review.added, "later"); assert.equal(read.shown.people.length, 0);
  assert.equal(reviewResponse.safeParse({ reviewId: "e1", sha256: "b".repeat(64), review: { ...review, people: undefined } }).success, false);
});

test("a person who lost the role sees nobody; a refused action keeps the page", () => {
  assert.equal(endsAccessPage(403, "permission_denied"), true); assert.equal(endsAccessPage(403, "membership_required"), true); assert.equal(endsAccessPage(401, "unauthorized"), true);
  assert.equal(endsAccessPage(403, "self_approval_refused"), false); assert.equal(endsAccessPage(409, "last_owner_required"), false);
});
