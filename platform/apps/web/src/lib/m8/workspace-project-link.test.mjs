import assert from "node:assert/strict";
import test from "node:test";
import { workspaceProjectHint, currentWorkspaceSelection, workspaceProjectHref, workspaceVersionHref } from "./workspace-project-link.ts";
const access = { organizationId: "org-a", userId: "user-a", projectIds: ["alpha", "beta"], roles: ["analyst"] };
const selected = { organizationId: "org-a", userId: "user-a", projectId: "alpha" };
test("project hint rejects malformed, empty, oversized and duplicate identifiers", () => {
  assert.deepEqual(workspaceProjectHint("?other=alpha"), { kind: "none" });
  for (const query of ["?project=", "?project=a%2Fb", "?project=alpha&project=alpha", "?project=alpha&project=beta", `?project=${"a".repeat(129)}`])
    assert.deepEqual(workspaceProjectHint(query), { kind: "invalid" }, query);
});
test("restore only a project returned by the current access response", () => {
  assert.deepEqual(currentWorkspaceSelection(access, workspaceProjectHint("?project=alpha"), null), selected);
  for (const search of ["", "?project=foreign", "?project=alpha&project=beta"])
    assert.equal(currentWorkspaceSelection(access, workspaceProjectHint(search), null), null);
  assert.equal(currentWorkspaceSelection({ ...access, projectIds: [] }, workspaceProjectHint("?project=alpha"), selected), null);
});
test("shared project ID does not carry a previous user's or tenant's choice across identity changes", () => {
  const hint = workspaceProjectHint("?project=alpha");
  assert.equal(currentWorkspaceSelection({ ...access, userId: "user-b" }, hint, selected), null);
  assert.equal(currentWorkspaceSelection({ ...access, organizationId: "org-b" }, hint, selected), null);
  assert.equal(currentWorkspaceSelection(access, workspaceProjectHint("?project=beta"), selected)?.projectId, "beta");
});
test("all supported reader links retain the exact valid project without extra scope claims", () => {
  for (const path of ["/workspace/access", "/workspace/access/settings", "/workspace/models", "/reviews/cash"])
    assert.equal(workspaceProjectHref(path, "alpha-2026_12"), `${path}?project=alpha-2026_12`);
  assert.throws(() => workspaceProjectHref("/workspace/access", "../foreign"));
});
test("a public page's link names the version only, and its project is still the reader's choice", () => {
  assert.equal(workspaceVersionHref("liquidity-stress-1_0_0"), "/workspace/models?version=liquidity-stress-1_0_0");
  assert.deepEqual(workspaceProjectHint(workspaceVersionHref("liquidity-stress-1_0_0").split("?")[1]), { kind: "none" });
  assert.throws(() => workspaceVersionHref("../foreign"));
});
