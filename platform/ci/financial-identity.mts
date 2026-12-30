import { execFileSync } from "node:child_process";
import { bytesDigest, digest } from "../packages/schemas/src/domain/common.ts";

/**
 * The source and environment identity of the financial tier, as its manifests bind them. The conformance run and
 * `pnpm evidence:reproduce` (#1265) measure it with this one definition. `root` is the platform directory.
 */
const SOURCES = ["packages/calc", "packages/schemas", "services/quant-engine", "evaluation",
  "ci/financial-owner-reference-admission.mts", "ci/financial-owner-reference-plans.json", "ci/gfm-experiment-admission.mts", "ci/gfm-experiment-order.mts", "ci/gfm-manifest-v2.mts", "ci/gfm-protocol-revision.mts", "ci/gfm-admission-bundle.mts", "ci/gfm-replay.mts", "ci/model-declarations.mts", "ci/import_closure.py", "ci/registered-studies.mts", "ci/experiment-coverage.mts", "ci/compared-reference-admission.mts",
  "ci/quote-iv-reference-admission.mts", "ci/variance-curve-reference-admission.mts", "ci/financial-conformance.mts", "ci/financial-identity.mts",
  "ci/financial_owner_evidence.py", "ci/financial-owner-studies.json", "ci/financial-owner-observations.mts", "pnpm-lock.yaml"];

const read = (root: string, program: string, args: string[]) => execFileSync(program, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).trim();

/** The source the financial tier depends on, measured from the checkout's HEAD. The caller checks for a clean checkout. */
export async function sourceIdentity(root: string) {
  const revision = read(root, "git", ["rev-parse", "HEAD"]);
  const sourceTree = read(root, "git", ["ls-tree", "-r", "HEAD", "--", ...SOURCES]);
  return { revision, sourceDigest: await bytesDigest(new TextEncoder().encode(sourceTree)) };
}

/** The interpreters and platform the run executes on. */
export async function environmentIdentity(root: string, python: string) {
  const runtime = { node: process.version, pnpm: read(root, "pnpm", ["--version"]), python: read(root, python, ["--version"]), platform: process.platform, arch: process.arch };
  return { runtime, environmentDigest: await digest("environment", runtime) };
}
