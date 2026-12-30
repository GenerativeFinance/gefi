import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// A file of its own, because `ci/financial-conformance.mts` leaves it out: that run executes the same Python tests
// itself, counts them and refuses a skipped one. Everywhere else, the TypeScript CI job included, it runs here.
const PARTS = 4;

describe("exact calendar cash numerical conventions", () => {
  it("collects and passes the independent Python reference and invariant suite", async () => {
    const quant = fileURLToPath(new URL("../../../services/quant-engine/", import.meta.url)), tests = `${quant}tests`;
    // The files that `unittest discover` takes, dealt out in turn over four processes.
    const modules = readdirSync(tests).filter(name => /^test.*\.py$/.test(name)).sort().map(name => name.slice(0, -3));
    const env = { ...process.env, PYTHONPATH: `${tests}:${quant}`, PYTHONDONTWRITEBYTECODE: "1" };
    const results = await Promise.all(Array.from({ length: PARTS }, (_, part) => new Promise<{ failure: string | null; text: string }>(resolve => {
      execFile(process.env.GEFI_PYTHON ?? "python3", ["-m", "unittest", "-v", ...modules.filter((_, i) => i % PARTS === part)],
        { env, encoding: "utf8", timeout: 360_000, maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => resolve({ failure: error && `part ${part + 1} of ${PARTS}: ${error.message.slice(0, 200)}`, text: stdout + stderr }));
    })));
    for (const { failure, text } of results) {
      expect(failure, text).toBeNull();
      expect(text).toMatch(/Ran [1-9][0-9]* tests?/);
    }
  }, 365_000); // Keep the processes bounded.
});
