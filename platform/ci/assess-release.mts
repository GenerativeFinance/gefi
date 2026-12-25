import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { ReleasePlan, assessRelease } from "../packages/schemas/src/domain/releases.ts";
import { digest } from "../packages/schemas/src/domain/common.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const reportIndex = process.argv.indexOf("--report");
const output = reportIndex >= 0 ? resolve(process.argv[reportIndex + 1]) : resolve(root, "ci-results/release-assessment.json");
const planPath = process.argv[2];
const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
let report: Record<string, unknown>;
try {
  if (execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim()) throw new Error("candidate_checkout_dirty");
  const brokerPath = process.env.GEFI_RELEASE_BROKER_MODULE;
  const requiredResult = process.env.GEFI_RELEASE_REQUIRED_RESULT;
  if (requiredResult && requiredResult !== "success") {
    report = { status: "blocked", revision, reason: "required candidate CI did not pass", publication: "not_run", deployment: "not_run", financialUseApproval: "not_run" };
    process.exitCode = 1;
  } else if (!brokerPath || !existsSync(brokerPath) || !planPath || planPath === "--report" || !existsSync(planPath)) {
    report = { status: "blocked", revision, reason: "approved immutable release broker/plan is unavailable", publication: "not_run", deployment: "not_run", financialUseApproval: "not_run" };
    process.exitCode = 1;
  } else {
    const requested = ReleasePlan.parse(JSON.parse(readFileSync(planPath, "utf8")));
    const broker = await import(pathToFileURL(resolve(brokerPath)).href);
    // This module is approved deployment configuration, not a path or success
    // flag accepted from a release request. Session 01 resolves authenticated
    // current policy, scoped artifacts and actual immutable execution evidence.
    const { approvedPlan, admission, ports } = await broker.loadReleaseContext(requested.id);
    if (requested.sourceRevision !== revision || await digest("release-plan", requested) !== await digest("release-plan", ReleasePlan.parse(approvedPlan))) throw new Error("candidate_plan_not_approved_or_stale");
    report = { ...await assessRelease(requested, admission, ports, new Date().toISOString()) };
    if (report.status !== "eligible_for_review") process.exitCode = 1;
  }
} catch {
  report = { status: "blocked", revision, reason: "release broker/plan validation failed", publication: "not_run", deployment: "not_run", financialUseApproval: "not_run" };
  process.exitCode = 1;
}
// #1220: the lanes that `Platform / Required` read in this run, with its verdict and the digest of each report, so a reviewer sees
// them also while the assessment is blocked. They decide nothing here.
let lanes: { lane: string; status: string; reason: string | null; sha256: string | null }[] | "not_reported" = "not_reported";
try {
  const required = JSON.parse(readFileSync(process.env.GEFI_RELEASE_REQUIRED_REPORT ?? resolve(root, "ci-results/required.json"), "utf8"));
  if (required.lane === "required" && required.revision === revision) lanes = required.checks.filter((check: object) => "report_sha256" in check)
    .map((check: { name: string; status: string; reason?: string; report_sha256: string | null }) => ({ lane: check.name, status: check.status, reason: check.reason ?? null, sha256: check.report_sha256 }));
} catch { /* No report of this run: it stays not_reported. */ }
report = { ...report, lanes };
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report));
