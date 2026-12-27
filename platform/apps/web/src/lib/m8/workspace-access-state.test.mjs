import assert from "node:assert/strict";
import test from "node:test";
import { accessMessage, accessOutcome, endedSession, formatCheckedAt, serviceHeader } from "./workspace-access-state.ts";

test("access outcome: offline makes no request, 401 after an earlier answer is an expired session", () => {
  const online = { online: true, hadSession: false };
  assert.equal(accessOutcome(200, online), "current");
  assert.equal(accessOutcome(401, online), "signed_out");
  assert.equal(accessOutcome(401, { online: true, hadSession: true }), "expired");
  assert.equal(accessOutcome(403, { online: true, hadSession: true }), "denied");
  for (const status of [null, 404, 500, 502, 503]) assert.equal(accessOutcome(status, online), "unavailable", String(status));
  for (const status of [null, 200, 401]) assert.equal(accessOutcome(status, { online: false, hadSession: true }), "offline");
});

test("checked-at time is UTC with minute precision", () => {
  assert.equal(formatCheckedAt(new Date("2026-12-10T14:05:59Z")), "14:05 UTC");
  assert.equal(formatCheckedAt(new Date("2026-12-10T03:07:00+02:00")), "01:07 UTC");
});

test("messages keep the phrases other checks rely on", () => {
  assert.match(accessMessage({ kind: "signed_out" }), /^A current browser session is required\. Sign in through your organization/);
  const expired = accessMessage({ kind: "expired", hint: null });
  assert.match(expired, /^Your session has ended\./);
  assert.match(expired, /Sign in through your organization/);
  assert.match(accessMessage({ kind: "expired", hint: "PRJ-014" }), /address keeps PRJ-014 for your return/);
  assert.match(accessMessage({ kind: "unavailable", hint: null }), /^The workspace access service is unavailable\. .*This is not a refusal: nothing was decided about your access and nothing was changed\.$/);
  assert.match(accessMessage({ kind: "unavailable", hint: "PRJ-014" }), /unknown: not zero, and not refused\. The address keeps PRJ-014/);
  assert.match(accessMessage({ kind: "denied" }), /does not have workspace access.*confirm your GeFi profile and workspace membership/);
  assert.match(accessMessage({ kind: "loading", hint: null }), /^Checking workspace access…/);
  assert.match(accessMessage({ kind: "noprojects" }), /no authorized projects.*Ask the project owner to grant you access/);
  assert.match(accessMessage({ kind: "invalid", projectCount: 2 }), /invalid or ambiguous.*A link is a hint, never a grant, so nothing was opened\./);
});

test("project states name the project and the count, never a zero for unknown", () => {
  assert.equal(accessMessage({ kind: "choose", projectCount: 2 }),
    "Choose an authorized project. Your session is current: the access service answered with your organization and 2 projects. The address names none, so no project is assumed for you.");
  assert.match(accessMessage({ kind: "choose", projectCount: 1 }), /and 1 project\./);
  assert.match(accessMessage({ kind: "revoked", hint: "PRJ-014", projectCount: 1, cause: "grant" }),
    /no longer available.*PRJ-014 was in your address, but the latest check did not return it\. .*nothing from PRJ-014 is shown\. Choose an authorized project below/);
  assert.match(accessMessage({ kind: "revoked", hint: "PRJ-014", projectCount: 0, cause: "identity" }), /different user or organization.*no authorized projects/);
  assert.equal(accessMessage({ kind: "active", projectId: "PRJ-011", discarded: false }),
    "Active project PRJ-011. This link preserves your choice; every page checks your access again.");
  assert.match(accessMessage({ kind: "active", projectId: "PRJ-011", discarded: true }), /discarded only because you chose to discard them\.$/);
  assert.match(accessMessage({ kind: "offline", hint: null, checkedAt: new Date("2026-12-10T14:05:00Z") }), /true at 14:05 UTC and cannot be rechecked now/);
  assert.match(accessMessage({ kind: "offline", hint: "PRJ-014", checkedAt: null }), /keeps your project link \(PRJ-014\) and shows no cached private record/);
  assert.equal(accessMessage({ kind: "offline", hint: null, checkedAt: null }),
    "You are offline. Access cannot be checked without a connection, and no cached private record is shown.");
  for (const kind of ["unavailable", "offline", "loading", "signed_out", "expired", "denied"])
    assert.doesNotMatch(accessMessage({ kind, hint: null, checkedAt: null }), /\b0 projects\b/);
});

test("service header: signed out offers organization sign-in back to the same page, except on the access pages", () => {
  const out = serviceHeader({ outcome: "signed_out" }, "/workspace/models?project=PRJ-014");
  assert.equal(out.identity, "Signed out");
  assert.equal(out.project, "No project selected");
  assert.deepEqual(out.action, { label: "Sign in through your organization", href: "/workspace/access/sign-in?return=%2Fworkspace%2Fmodels%3Fproject%3DPRJ-014" });
  assert.equal(serviceHeader({ outcome: "signed_out" }, "/workspace/access?project=PRJ-014").action, null);
  assert.equal(serviceHeader({ outcome: "expired" }, "/workspace/access/sign-in").action, null);
  assert.equal(serviceHeader({ outcome: "expired" }, "/workspace").identity, "Signed out");
  assert.equal(serviceHeader({ outcome: "expired" }, "/workspace/access/people").action.href, "/workspace/access/sign-in?return=%2Fworkspace%2Faccess%2Fpeople");
});

test("service header: current session shows the user ID as returned and the confirmed project", () => {
  const user = "20000000-0000-4000-8000-000000000001";
  const signed = serviceHeader({ outcome: "current", userId: user, projectId: "PRJ-014" }, "/workspace/models?project=PRJ-014");
  assert.equal(signed.identity, `Signed in · ${user}`);
  assert.equal(signed.project, "PRJ-014");
  assert.equal(signed.projectHref, "/workspace/access?project=PRJ-014");
  assert.deepEqual(signed.action, { label: "See project access", href: "/workspace/access?project=PRJ-014" });
  assert.equal(serviceHeader({ outcome: "current", userId: user, projectId: null }, "/workspace").project, "No project selected");
  assert.equal(serviceHeader({ outcome: "offline" }, "/workspace").identity, "Offline");
  assert.deepEqual(serviceHeader({ outcome: "offline" }, "/workspace").action, { label: "Check project access", href: "/workspace/access" });
  assert.equal(serviceHeader({ outcome: "checking" }, "/workspace").identity, "Checking session");
});

test("header announcements never repeat the panel's status phrases", () => {
  for (const outcome of ["checking", "current", "signed_out", "expired", "offline", "denied", "unavailable"]) {
    const { announce } = serviceHeader({ outcome, userId: "u", projectId: "alpha" }, "/workspace/access");
    assert.doesNotMatch(announce, /Checking workspace access|Sign in through your organization|Your session has ended|current browser session|Active project|service is unavailable|does not have workspace access/);
  }
});

test("only a missing or ended session asks for a new sign-in", () => {
  for (const code of ["session_required", "session_revoked", "unauthorized", "verified_identity_required"]) assert.equal(endedSession(code), true, code);
  for (const code of ["permission_denied", "membership_required", "not_found", "control_api_unavailable", ""]) assert.equal(endedSession(code), false, code);
});
