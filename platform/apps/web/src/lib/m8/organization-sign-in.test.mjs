import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_RETURN_PATH, emailDomain, isWorkEmail, safeReturnPath, signInHref } from "./organization-sign-in.ts";

test("work e-mail needs one @ with text on both sides and a dot in the domain", () => {
  for (const ok of ["name@company.example", " ana@northwind.example ", "a.b+c@sub.domain.example"]) assert.equal(isWorkEmail(ok), true, ok);
  for (const bad of ["", "name", "name@", "@company.example", "name@company", "na me@company.example", "a@b@c.example"])
    assert.equal(isWorkEmail(bad), false, bad);
});

test("only the lower-cased domain is derived, and only from a valid address", () => {
  assert.equal(emailDomain("Name@Company.Example"), "company.example");
  assert.equal(emailDomain("name@company"), null);
});

test("return address keeps the PRJ-014 project link", () => {
  assert.equal(safeReturnPath("/workspace/access?project=PRJ-014"), "/workspace/access?project=PRJ-014");
  assert.equal(safeReturnPath("/workspace/models?project=PRJ-014&version=MDL-0007-v1.3"), "/workspace/models?project=PRJ-014&version=MDL-0007-v1.3");
  assert.equal(safeReturnPath("/home"), "/home");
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
