import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bytesDigest, digest, type Admission } from "../../schemas/src/domain/common.js";
import { EvidenceRepository } from "../../schemas/src/domain/evidence.js";
import { ManifestRepository } from "../../schemas/src/domain/manifests.js";
import { admitGfmExperiments } from "../../../ci/gfm-experiment-admission.mts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
export const RUNWAY_PRODUCER = join(root, "services/quant-engine/gefi_quant/runway.py");

export type AdmittedGfm38 = {
  origin: "financial-tier-output" | "financial-tier-admission";
  manifest: { manifestId: string; body: Record<string, unknown> & { scope: unknown; engine: { sha256: string } } };
  result: { status: string; metrics: { id: string; value: number | null }[]; artifacts: { sha256: string }[]; limitations: string[] };
  report: Buffer;
  producer: Buffer;
};

/**
 * One admitted GF-M38 result, as the financial tier publishes it: the manifest and result publication from the tier's
 * summary, plus the admitted report bytes. With `TEST_GFM38_TIER_DIR` set to a `ci-results/financial-conformance`
 * folder from `ci/financial-conformance.mts`, that run's admission is used unchanged. Otherwise the tier's own admission
 * (`admitGfmExperiments`) runs here over every registered protocol, as the tier does, with the real reference plans,
 * producer identities and runner, in the tier's synthetic scope; GF-M38 is taken from its results.
 */
export async function admittedGfm38(python: string): Promise<AdmittedGfm38> {
  const producer = readFileSync(RUNWAY_PRODUCER);
  const tier = process.env.TEST_GFM38_TIER_DIR;
  if (tier) {
    const summary = JSON.parse(readFileSync(join(tier, "summary.json"), "utf8"));
    const entry = summary.gfmExperiments.find((row: { experimentId: string }) => row.experimentId === "GF-M38");
    return { origin: "financial-tier-output", manifest: entry.manifest, result: entry.evidence,
      report: readFileSync(join(tier, "gfm-experiment-GF-M38.json")), producer };
  }
  const work = mkdtempSync(join(tmpdir(), "gefi-gfm38-"));
  const protocols = join(root, "evaluation/gfm_protocols");
  const output = join(work, "output");
  mkdirSync(output);
  const env = { ...process.env, PYTHONPATH: join(root, "services/quant-engine"), PYTHONDONTWRITEBYTECODE: "1" };
  const run = (command: string, args: string[]) => execFileSync(command, args, { cwd: root, env, encoding: "utf8" }).trim();
  const runnerPath = join(root, "evaluation/gfm_experiments.py");
  const runner = readFileSync(runnerPath);
  const runtime = { node: process.version, python: run(python, ["--version"]), platform: process.platform, arch: process.arch };
  const sourceTree = run("git", ["ls-tree", "-r", "HEAD", "--", "services/quant-engine", "evaluation", "ci/gfm-experiment-admission.mts",
    "ci/financial-owner-reference-plans.json"]);
  const context: Admission = { subjectId: "financial-fixture-ci", tenantId: "synthetic", projectIds: ["financial-conformance"],
    permissions: ["runs:read", "runs:write", "evidence:read", "evidence:write", "evidence:publish"] };
  const runs = new ManifestRepository();
  const all = await admitGfmExperiments({
    runs, evidence: new EvidenceRepository(runs), context, scope: { tenantId: "synthetic", projectId: "financial-conformance" },
    sourceRevision: run("git", ["rev-parse", "HEAD"]), sourceDigest: await bytesDigest(new TextEncoder().encode(sourceTree)),
    environmentDigest: await digest("environment", runtime), policy: "d".repeat(64),
    runner: { id: "gfm-experiment-runner", sha256: await bytesDigest(runner), bytes: runner.length, mediaType: "text/x-python" },
    protocols, output, pythonVersion: runtime.python,
    referencePlans: JSON.parse(readFileSync(join(root, "ci/financial-owner-reference-plans.json"), "utf8")),
    producerRoot: join(root, "services/quant-engine"), evaluationRoot: join(root, "evaluation"),
    measures: () => JSON.parse(run(python, [runnerPath, "--measures"])),
    observe() {
      const reports = join(work, "reports");
      run(python, [runnerPath, reports]);
      return reports;
    },
  });
  const admitted = all.find(row => row.experimentId === "GF-M38")!;
  return { origin: "financial-tier-admission", manifest: admitted.manifest as unknown as AdmittedGfm38["manifest"],
    result: admitted.evidence as AdmittedGfm38["result"], report: readFileSync(join(output, "gfm-experiment-GF-M38.json")), producer };
}
