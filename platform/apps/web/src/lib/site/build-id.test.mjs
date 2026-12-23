import assert from "node:assert/strict";
import { test } from "node:test";
import { commitBuildId } from "./build-id.mjs";

const A = "a".repeat(40);
const B = "b".repeat(40);
const noGit = () => null;

test("the Cloudflare Pages commit wins over other sources", () => {
  assert.equal(commitBuildId({ CF_PAGES_COMMIT_SHA: A, GITHUB_SHA: B }, () => B), A);
});

test("Workers Builds and GitHub Actions commits are used in that order", () => {
  assert.equal(commitBuildId({ WORKERS_CI_COMMIT_SHA: A, GITHUB_SHA: B }, noGit), A);
  assert.equal(commitBuildId({ GITHUB_SHA: B }, noGit), B);
});

test("a local build falls back to git HEAD, normalised", () => {
  assert.equal(commitBuildId({}, () => `${A.toUpperCase()}\n`), A);
});

test("anything that is not a full commit SHA is ignored, leaving Next.js its random ID", () => {
  assert.equal(commitBuildId({ CF_PAGES_COMMIT_SHA: "main", GITHUB_SHA: "abc123" }, noGit), null);
  assert.equal(commitBuildId({ CF_PAGES_COMMIT_SHA: `${A}x` }, () => "not a sha"), null);
  assert.equal(commitBuildId({}, noGit), null);
});

test("buildIdentity shows the commit used for the build ID, or unknown build", async () => {
  const { buildIdentity } = await import("./build-id.mjs");
  assert.deepEqual(buildIdentity({ GITHUB_SHA: A }, noGit), { sha: A, label: "aaaaaaaa" });
  assert.deepEqual(buildIdentity({ CF_PAGES_COMMIT_SHA: "main" }, noGit), { sha: null, label: "unknown build" });
});
