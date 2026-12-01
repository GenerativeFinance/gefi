import { expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

it("release CLI fails closed without an approved broker and never records deployment", () => {
  const temporary = mkdtempSync(join(tmpdir(), "gefi-release-readiness-"));
  try {
    const report = join(temporary, "report.json");
    const cli = createRequire(import.meta.url).resolve("tsx/cli");
    const script = fileURLToPath(new URL("../../../ci/assess-release.mts", import.meta.url));
    const result = spawnSync(process.execPath, [cli, script, "--report", report], { env: { ...process.env, GEFI_RELEASE_BROKER_MODULE: "" }, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(1);
    const observation = JSON.parse(readFileSync(report, "utf8"));
    expect(observation.status).toBe("blocked"); expect(observation.deployment).toBe("not_run");
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});
