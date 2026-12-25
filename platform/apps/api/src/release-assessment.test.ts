import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true }); });
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

function assess(required: string, report?: object) {
  const folder = mkdtempSync(join(tmpdir(), "gefi-assessment-")); folders.push(folder);
  const input = join(folder, "required.json"), output = join(folder, "assessment.json");
  if (report) writeFileSync(input, JSON.stringify(report));
  const script = fileURLToPath(new URL("../../../ci/assess-release.mts", import.meta.url));
  const run = spawnSync(process.execPath, ["--import", createRequire(import.meta.url).resolve("tsx"), script, "--report", output],
    { encoding: "utf8", env: { ...process.env, GEFI_RELEASE_REQUIRED_REPORT: input, GEFI_RELEASE_REQUIRED_RESULT: required, GEFI_RELEASE_BROKER_MODULE: "" } });
  expect(run.status, run.stderr).toBe(1);
  return JSON.parse(readFileSync(output, "utf8")) as Record<string, unknown>;
}

// #1220: the reviewer sees which lanes ran and which report each verdict is about. The lanes never unblock the assessment.
const checks = [{ name: "python", status: "passed", reason: "passed", report_sha256: "a".repeat(64) },
  { name: "containers", status: "failed", reason: "report_missing", report_sha256: null }, { name: "aggregate-checkout", status: "passed", counts: null }];
it.each(["success", "failure"])("lists the lanes of Required's report while the assessment is blocked (Required: %s)", (required) => {
  expect(assess(required, { lane: "required", revision, checks })).toMatchObject({ status: "blocked", revision, publication: "not_run", lanes: [
    { lane: "python", status: "passed", reason: "passed", sha256: "a".repeat(64) }, { lane: "containers", status: "failed", reason: "report_missing", sha256: null }] });
}, 60_000);

it("does not list lanes from a missing report or one of another commit", () => {
  expect(assess("success").lanes).toBe("not_reported");
  expect(assess("success", { lane: "required", revision: "0".repeat(40), checks }).lanes).toBe("not_reported");
}, 60_000);
