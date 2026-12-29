import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_RETURN_PATH, memberReturn, safeReturnPath, signInHref } from "./organization-sign-in.ts";

test("return address keeps the PRJ-014 project link", () => {
  assert.equal(safeReturnPath("/workspace/access?project=PRJ-014"), "/workspace/access?project=PRJ-014");
  assert.equal(safeReturnPath("/workspace/models?project=PRJ-014&version=MDL-0007-v1.3"), "/workspace/models?project=PRJ-014&version=MDL-0007-v1.3");
  assert.equal(safeReturnPath("/home"), "/home");
  for (const page of ["/funding/applications", "/governance/controls?project=PRJ-014", "/admin/access", "/admin/activity/exports"]) assert.equal(safeReturnPath(page), page);
  for (const page of ["/admin", "/admin/settings", "/funding", "/governance/controls-2"]) assert.equal(safeReturnPath(page), DEFAULT_RETURN_PATH, page);
});

test("return address refuses other sites, ambiguous values and non-workspace paths", () => {
  for (const raw of [
    undefined, null, "", "//evil.example", "///evil.example", "https://evil.example/workspace", "/\\evil.example",
    "\\\\evil.example", "javascript:alert(1)", "/workspace\n/evil", "/workspace#x", "/ workspace", ["/workspace", "/home"],
    "/admin", "/api/auth/google/start", "/sign-in", "/workspace/access/sign-in?return=/home", "/workspaces", "/%2F%2Fevil.example",
  ])
    assert.equal(safeReturnPath(raw), DEFAULT_RETURN_PATH, String(raw));
});

test("sign-in links encode the return address", () => {
  assert.equal(signInHref("/workspace/access"), "/workspace/access/sign-in?return=%2Fworkspace%2Faccess");
  assert.equal(signInHref("/workspace/access?project=PRJ-014"), "/workspace/access/sign-in?return=%2Fworkspace%2Faccess%3Fproject%3DPRJ-014");
  assert.equal(signInHref("//evil.example"), "/workspace/access/sign-in?return=%2Fworkspace%2Faccess");
});

test("a member returns to an address only when it is already exact; nothing is repaired", () => {
  for (const ok of ["/workspace/access?project=PRJ-014", "/workspace/runs?project=PRJ-014&run=RUN-1", "/reviews/bundle?project=p&run=r", "/venture-round-pack?project=p"]) assert.equal(memberReturn(ok), ok);
  for (const bad of [undefined, null, 1, ["/home"], "", "/workspace/access", "/workspace/personal", "/workspace/personal/x", "/workspace/personal?run=RUN-0001", "//evil.example", "https://evil.example/workspace", "/workspace/../admin", "/workspace/./runs",
    "/workspace#x", "/admin", "/sign-in", "/api/auth/sign-out", "/workspace/access/sign-in?return=/home", "/workspace/" + "a".repeat(512)]) assert.equal(memberReturn(bad), undefined, String(bad));
});
