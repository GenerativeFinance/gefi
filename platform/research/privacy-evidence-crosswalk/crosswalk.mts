// Read-only verification of crosswalk.json against a platform tree (#64). It reads files only: no service, network
// or database. `verify` returns every problem it finds, so a stale row is named rather than hidden behind the first.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Evidence = { check: string; file: string; collectedBy: string; asserts: string[]; definedTests?: number };
export type Source = { file: string; contains: string[] };
export type Row = { id: string; source: Source; evidence: Evidence[]; state?: string; note?: string };
export type Crosswalk = { base: string; labels: Row[]; missingBackends: Row[]; pending: { pr: number; file: string; absentOnMain: string }[] };

/** Static count of test definitions: Python `def test_*` methods, or top-level vitest/node:test `it(`/`test(` calls. */
export function definedTests(text: string, file: string) {
  return file.endsWith(".py")
    ? (text.match(/^\s*def test_/gm) ?? []).length
    : (text.match(/^\s*(?:it|test)(?:\.each\([^\n]*?\))?\(/gm) ?? []).length;
}

export function verify(root: string, crosswalk: Crosswalk): string[] {
  const problems: string[] = [];
  const read = (file: string) => (existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : undefined);
  const runner = read("ci/run.py") ?? "", aggregate = read("ci/aggregate.py") ?? "";
  // A check is Required-counted when the aggregator measures it by name, directly or through the PostgreSQL suite list.
  const measured = (check: string) => aggregate.includes(`"${check}"`)
    || (check.startsWith("postgres-") && aggregate.includes("*POSTGRES_SUITES") && runner.includes(`"${check}"`));

  const checkRow = (row: Row) => {
    const source = read(row.source.file);
    if (source === undefined) problems.push(`${row.id}: source ${row.source.file} is missing`);
    else for (const literal of row.source.contains) if (!source.includes(literal)) problems.push(`${row.id}: ${row.source.file} lacks ${literal}`);
    for (const item of row.evidence) {
      if (!measured(item.check)) problems.push(`${row.id}: ${item.check} is not a measured Required check`);
      const collector = item.collectedBy === "apps/api" ? "f\"typescript-{package}\"" : item.collectedBy;
      if (!runner.includes(collector)) problems.push(`${row.id}: ci/run.py does not collect ${item.file} via ${item.collectedBy}`);
      const text = read(item.file);
      if (text === undefined) { problems.push(`${row.id}: evidence ${item.file} is missing`); continue; }
      for (const literal of item.asserts) if (!text.includes(literal)) problems.push(`${row.id}: ${item.file} does not assert ${literal}`);
      if (item.definedTests !== undefined) {
        const now = definedTests(text, item.file);
        // Fewer only: the cited files belong to other work, and a test added there does not make a row wrong.
        if (now < item.definedTests) problems.push(`${row.id}: ${item.file} defines ${now} tests, crosswalk records ${item.definedTests}`);
      }
    }
  };

  for (const row of crosswalk.labels) {
    checkRow(row);
    if (row.state === "counted" && row.evidence.length === 0) problems.push(`${row.id}: counted without evidence`);
    if (row.state !== "counted" && !row.note) problems.push(`${row.id}: a ${row.state} row must say what is missing`);
  }
  for (const row of crosswalk.missingBackends) {
    if (row.evidence.length === 0) problems.push(`${row.id}: missing backend without counted evidence`);
    checkRow(row);
  }
  const gaps = crosswalk.labels.filter((row) => row.state === "gap").map((row) => row.source.file);
  for (const file of ["apps/api/src/index.ts", "services/fl-coordinator/coordinator.py", "services/privacy-accountant/mechanism/mechanism.py"]) {
    const text = read(file) ?? "";
    if (/differential_?[pP]rivacy["']?\s*:\s*["'](established|enforced|applied|passed)["']/.test(text)) problems.push(`${file} claims established differential privacy`);
    if (/productionRelease["']?\s*:\s*["'](approved|released|ready)["']/.test(text)) problems.push(`${file} claims a production release`);
  }
  // #1080 closed L10, the last recorded gap; a new gap row must be added deliberately here.
  if (gaps.length) problems.push(`recorded gaps changed: ${gaps.join(", ")}`);
  // L10 regression: the exported public claim must not regain the secure-aggregation or tracked (ε,δ) wording.
  if (/protected through secure aggregation|subject to an explicitly tracked/.test(read("packages/schemas/src/index.ts") ?? ""))
    problems.push("packages/schemas/src/index.ts reintroduces the secure-aggregation or tracked (ε,δ) claim");
  for (const row of crosswalk.pending)
    if ((read(row.file) ?? "").includes(row.absentOnMain)) problems.push(`#${row.pr} has landed: move it from pending into labels or missingBackends`);
  return problems;
}
