// Read-only check of crosswalk.json against the working tree (#64). It reads files only: no service, network or database.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const platform = join(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(join(platform, file), "utf8");
type Evidence = { check: string; file: string; collectedBy: string; asserts: string[] };
type Source = { file: string; contains: string[] };
type Row = { id: string; source: Source; evidence: Evidence[]; state?: string; note?: string };
const crosswalk = JSON.parse(read("research/privacy-evidence-crosswalk/crosswalk.json")) as {
  labels: Row[]; missingBackends: Row[]; pending: { pr: number; file: string; absentOnMain: string }[];
};
const runner = read("ci/run.py"), aggregate = read("ci/aggregate.py");

/** A check is Required-counted when the aggregator measures it by name, directly or through a ci/run.py name list. */
function measured(check: string) {
  if (aggregate.includes(`"${check}"`)) return true;
  return check.startsWith("postgres-") && aggregate.includes("*POSTGRES_SUITES") && runner.includes(`"${check}"`);
}

function checkRow(row: Row) {
  for (const literal of row.source.contains) assert.ok(read(row.source.file).includes(literal), `${row.id}: ${row.source.file} lacks ${literal}`);
  for (const item of row.evidence) {
    assert.ok(measured(item.check), `${row.id}: ${item.check} is not a measured Required check`);
    assert.ok(existsSync(join(platform, item.file)), `${row.id}: ${item.file} is missing`);
    // The collecting folder, pattern or suite entry must be registered where the check is built.
    const collector = item.collectedBy === "apps/api" ? "f\"typescript-{package}\"" : item.collectedBy;
    assert.ok(runner.includes(collector), `${row.id}: ci/run.py does not collect ${item.file} via ${item.collectedBy}`);
    const text = read(item.file);
    for (const literal of item.asserts) assert.ok(text.includes(literal), `${row.id}: ${item.file} does not assert ${literal}`);
  }
}

test("every runtime label is present at its source and each counted row is asserted by a Required check", () => {
  assert.ok(crosswalk.labels.length >= 10);
  for (const row of crosswalk.labels) {
    checkRow(row);
    if (row.state === "counted") assert.ok(row.evidence.length > 0, `${row.id}: counted without evidence`);
    if (row.state !== "counted") assert.ok(row.note, `${row.id}: a ${row.state} row must say what is missing`);
  }
});

test("every missing backend stays visibly unavailable under a counted Required assertion", () => {
  assert.ok(crosswalk.missingBackends.length >= 5);
  for (const row of crosswalk.missingBackends) {
    assert.ok(row.evidence.length > 0, `${row.id}: no counted evidence`);
    checkRow(row);
  }
});

test("no runtime label on main claims an established privacy guarantee outside the recorded gap", () => {
  const gaps = crosswalk.labels.filter((row) => row.state === "gap").map((row) => row.source.file);
  for (const file of ["apps/api/src/index.ts", "services/fl-coordinator/coordinator.py", "services/privacy-accountant/mechanism/mechanism.py"]) {
    const text = read(file);
    assert.doesNotMatch(text, /differential_?[pP]rivacy["']?\s*:\s*["'](established|enforced|applied|passed)["']/, file);
    assert.doesNotMatch(text, /productionRelease["']?\s*:\s*["'](approved|released|ready)["']/, file);
  }
  assert.deepEqual(gaps, ["packages/schemas/src/index.ts"]);
});

test("pending rows are not yet on main, so the crosswalk goes stale visibly when they merge", () => {
  for (const row of crosswalk.pending)
    assert.ok(!read(row.file).includes(row.absentOnMain), `#${row.pr} has landed: move it from pending into labels or missingBackends`);
});
