import { execFileSync } from "node:child_process";

// The Next.js build ID is embedded in every app-router page payload ("b" in the initial RSC data).
// Deriving it from the source commit lets anyone read which commit a deployed page was built from;
// left to Next.js it is random and cannot be traced back to the repository.
const SHA = /^[0-9a-f]{40}$/;

// Build-time commit variables, most specific first: Cloudflare Pages, Cloudflare Workers Builds,
// GitHub Actions. On a pull_request run GITHUB_SHA is the test merge commit, not the branch head.
export const COMMIT_ENV = ["CF_PAGES_COMMIT_SHA", "WORKERS_CI_COMMIT_SHA", "GITHUB_SHA"];

const normalise = (value) => {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  return SHA.test(text) ? text : null;
};

/** The full commit SHA to use as the build ID, or null to keep Next.js's own random ID. */
export function commitBuildId(env, readGitHead = gitHead) {
  for (const name of COMMIT_ENV) {
    const sha = normalise(env[name]);
    if (sha) return sha;
  }
  return normalise(readGitHead());
}

export function gitHead() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

/**
 * The build a page was rendered from, for /programme (#1288): the same commit `generateBuildId`
 * uses, shortened for display, or "unknown build" when none is available. Never a hard-coded value.
 */
export function buildIdentity(env, readGitHead = gitHead) {
  const sha = commitBuildId(env, readGitHead);
  return sha ? { sha, label: sha.slice(0, 8) } : { sha: null, label: "unknown build" };
}
