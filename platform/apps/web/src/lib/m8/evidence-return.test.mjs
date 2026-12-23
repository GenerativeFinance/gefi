import assert from "node:assert/strict";
import test from "node:test";
import { runReturnContext } from "./evidence-return.ts";

test("a complete run context links back to the same run on the models page", () => {
  const ctx = runReturnContext(new URLSearchParams("project=PRJ-014&version=MDL-0007&run=RUN-2291"));
  assert.deepEqual(ctx, {
    projectId: "PRJ-014", versionId: "MDL-0007", runId: "RUN-2291",
    href: "/workspace/models?project=PRJ-014&version=MDL-0007&run=RUN-2291",
  });
  assert.deepEqual(runReturnContext({ project: "PRJ-014", version: "MDL-0007", run: "RUN-2291", dataset: "DS-0102@3" }), ctx);
});

test("missing values give no return link", () => {
  assert.equal(runReturnContext(new URLSearchParams("")), null);
  assert.equal(runReturnContext(new URLSearchParams("run=CASH-SYN-RECORDED")), null, "a bare run, as the reflow check uses, is not a context");
  assert.equal(runReturnContext({ project: "PRJ-014", version: "MDL-0007" }), null);
  assert.equal(runReturnContext({ project: "PRJ-014", run: "RUN-2291", version: undefined }), null);
});

test("duplicate values give no return link", () => {
  assert.equal(runReturnContext(new URLSearchParams("project=PRJ-014&project=PRJ-011&version=MDL-0007&run=RUN-2291")), null);
  assert.equal(runReturnContext({ project: "PRJ-014", version: "MDL-0007", run: ["RUN-2291", "RUN-2291"] }), null);
});

test("malformed values give no return link", () => {
  for (const search of [
    "project=PRJ%20014&version=MDL-0007&run=RUN-2291",
    "project=PRJ-014&version=MDL-0007-v1.3&run=RUN-2291",
    "project=PRJ-014&version=MDL-0007&run=",
    "project=PRJ-014&version=MDL-0007&run=%2F%2Fevil.example",
    `project=PRJ-014&version=MDL-0007&run=${"x".repeat(129)}`,
  ]) assert.equal(runReturnContext(new URLSearchParams(search)), null, search);
});

test("the return address is a same-site path built from encoded parameters", () => {
  const ctx = runReturnContext({ project: "PRJ_014", version: "a-b_c", run: "0f7c2a9e-1b2c-4d5e-8f90-123456789abc" });
  assert.ok(ctx);
  assert.match(ctx.href, /^\/workspace\/models\?/);
  const url = new URL(ctx.href, "https://gefi.invalid");
  assert.equal(url.origin, "https://gefi.invalid");
  assert.deepEqual([...url.searchParams.keys()], ["project", "version", "run"]);
  assert.equal(url.searchParams.get("run"), "0f7c2a9e-1b2c-4d5e-8f90-123456789abc");
});
