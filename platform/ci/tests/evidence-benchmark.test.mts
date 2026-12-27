import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import type { ValuationProducer } from "../../apps/api/src/valuation-producer.ts";
import { BenchmarkResult } from "../../packages/schemas/src/domain/benchmark-result.ts";
import { comparable, loadProducers, readSuite, registered, runSuite, runtimeLine, suiteNames, type Suite } from "../../scripts/evidence-benchmark.mts";

const platform = fileURLToPath(new URL("../..", import.meta.url));
const python = execFileSync(process.env.GEFI_PYTHON ?? "python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
const producers = await loadProducers(python);
assert.ok(!("failure" in producers));
const run = { sourceRevision: "a".repeat(40), runtime: "test" };
const NAMES = ["runway", "startup", "vc-valuation"];
/** The suite's pinned producer with another `produce`. */
const stub = (suite: Suite, produce: ValuationProducer["produce"]) => new Map([...producers].map(([id, p]) => [id, suite.protocol.environment.runtime.includes(id) ? { ...p, produce } : p]));
const top = mkdtempSync(join(tmpdir(), "gefi-benchmark-"));
after(() => rmSync(top, { recursive: true, force: true }));

test("every registered suite runs and matches its committed result", async t => {
  assert.deepEqual(suiteNames(), NAMES);
  for (const name of NAMES) {
    const result = await runSuite(readSuite(name), producers, run);
    const committed = BenchmarkResult.parse(JSON.parse(readFileSync(join(platform, `ci/benchmarks/results/${name}.json`), "utf8")));
    t.diagnostic(`${name}: ${result.comparisons.map(c => `${c.baselineId} ${c.outcome}`).join(", ")}`);
    assert.equal(comparable(result), comparable(committed));
  }
});

test("a comparison without a usable reference reads not_run with its reason, never a pass", async () => {
  const find = async (name: string, id: string) => (await runSuite(readSuite(name), producers, run)).comparisons.find(c => c.baselineId === id);
  assert.deepEqual(await find("startup", "flat-net-cash-flow"), { baselineId: "flat-net-cash-flow", baselineKind: "naive forecast", outcome: "not_run",
    reason: "no_registered_held_out_series", tolerance: [], observed: null });
  assert.partialDeepStrictEqual(await find("runway", "atlas-exact-balances"), { outcome: "not_run", reason: "method_not_shown_to_match", observed: null });
});

test("expected values come from the reference files, and the model never sees them", async () => {
  for (const name of NAMES) {
    const suite = readSuite(name), before = structuredClone(suite.cases), inputs: unknown[] = [];
    const result = await runSuite(suite, stub(suite, async input => { inputs.push(structuredClone(input)); input.currency = "changed"; return { output: {}, exitCode: 0 }; }), run);
    const [hand] = result.comparisons;
    // A producer that returns nothing useful differs on every value, and the expected side is still the file's.
    assert.equal(hand!.outcome, "failed");
    assert.equal(hand!.observed!.differences.length, before.flatMap(c => c.checks).length);
    assert.deepEqual(hand!.observed!.differences.map(d => [d.case, d.path, d.expected]), before.flatMap(c => c.checks.map(k => [c.id, k.path, k.expected])));
    assert.deepEqual(inputs, before.map(c => c.input));
    assert.deepEqual(suite.cases, before);
  }
});

test("one wrong value, fewer compared values or another producer fails", async () => {
  const suite = readSuite("runway"), real = producers.get("runway-1_0_0")!;
  const outcome = async (map: Parameters<typeof runSuite>[1], from = suite) => { const [c] = (await runSuite(from, map, run)).comparisons; return [c!.outcome, c!.reason, c!.observed?.differences.length]; };
  assert.deepEqual(await outcome(stub(suite, async input => {
    const made = await real.produce(input);
    if ("output" in made) (made.output as { projection: { periods: { closingMinor: string }[] } }).projection.periods[0]!.closingMinor += "0";
    return made;
  })), ["failed", "criterion_not_met:no-difference", 3]);
  // Refusals by the declared input schema leave nothing to compare, and nothing different.
  assert.deepEqual(await outcome(stub(suite, async () => ({ reason: "valuation_input_invalid", exitCode: null }))), ["failed", "criterion_not_met:all-checks-compared", 0]);
  assert.deepEqual(await outcome(new Map([["runway-1_0_0", { ...real, configuration: { ...real.configuration, sha256: "0".repeat(64) } }]])), ["failed", "producer_differs_from_protocol", undefined]);
  assert.deepEqual(await outcome(new Map()), ["failed", "producer_differs_from_protocol", undefined]);
  assert.equal(suite.protocol.environment.runtime, runtimeLine("runway-1_0_0", real.configuration.sha256));
});

test("a missing interpreter is blocked, not failed or passed", async () => {
  const none = await loadProducers(join(top, "no-python"));
  assert.ok("failure" in none);
  assert.ok((await runSuite(readSuite("startup"), none, run)).comparisons.every(c => c.outcome === "blocked"));
});

test("the result schema refuses an unsupported pass", () => {
  const start = registered(readSuite("startup")), [hand, naive] = start.comparisons;
  const seen = { compared: 17, differences: [], notObserved: [] };
  const valid = (comparisons: unknown[], extra: object = {}) => BenchmarkResult.safeParse({ ...start, ...run, comparisons, ...extra }).success;
  const pass = { ...hand!, outcome: "passed", reason: null, observed: seen };
  assert.ok(valid([pass, naive]));
  assert.ok(!valid([{ ...pass, observed: null }, naive]));
  assert.ok(!valid([{ ...pass, observed: { ...seen, compared: 0 } }, naive]));
  assert.ok(!valid([{ ...pass, tolerance: [] }, naive]));
  assert.ok(!valid([{ ...pass, observed: { ...seen, differences: [{ case: "a", path: "b", expected: 1, observed: 2 }] } }, naive]));
  assert.ok(!valid([{ ...hand!, outcome: "failed", reason: null, observed: seen }, naive]));
  assert.ok(!valid([{ ...hand!, observed: seen }, naive]));
  assert.ok(!valid([pass, naive], { sourceRevision: null }));
  assert.ok(!valid([pass, naive], { note: "x" }));
});

// The command itself, on a copy of the files it reads.
test("on a scratch copy, a changed reference or model byte fails the suite", () => {
  const root = join(top, "platform");
  for (const path of ["apps/api/src", "packages/schemas/src", "packages/schemas/package.json", "packages/calc/fixtures", "contracts", "services/quant-engine/gefi_quant",
    "services/quant-engine/declarations", "services/quant-engine/tests/reference_studies", "ci/benchmarks", "scripts/evidence-benchmark.mts", "package.json"]) {
    cpSync(join(platform, path), join(root, path), { recursive: true });
  }
  for (const path of ["apps/api/node_modules", "packages/schemas/node_modules"]) symlinkSync(join(platform, path), join(root, path));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd: top, stdio: ["ignore", "pipe", "pipe"] });
  writeFileSync(join(top, ".gitignore"), "node_modules\n");
  git("init", "-q"); git("add", "-A"); git("commit", "-q", "-m", "x");
  const command = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", join(platform, "apps/api/node_modules/tsx/dist/loader.mjs"), "scripts/evidence-benchmark.mts", ...args, "--python", python], { cwd: root, encoding: "utf8" });
    return { status, stdout, stderr };
  };
  const result = (name: string) => BenchmarkResult.parse(JSON.parse(readFileSync(join(root, `ci/benchmarks/results/${name}.json`), "utf8")));
  const edit = (path: string, from: string, to: string) => {
    const text = readFileSync(join(root, path), "utf8");
    assert.ok(text.includes(from));
    writeFileSync(join(root, path), text.replace(from, to));
  };
  const checked = command("--check");
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.equal(command("--register").status, 2, "a suite that has a result is not registered again");
  assert.equal(command("no-such-suite").status, 2);

  edit("services/quant-engine/tests/reference_studies/vc-valuation-2026-12-04-inputs.json", '"expected": "600"', '"expected": "601"');
  const refused = command("vc-valuation");
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /commit or remove local changes first/);
  assert.equal(command("vc-valuation", "--check").status, 1);
  git("commit", "-qam", "x");
  assert.equal(command("vc-valuation").status, 1);
  assert.partialDeepStrictEqual(result("vc-valuation").comparisons[0], { outcome: "failed", reason: "reference_changed:vc-valuation-2026-12-04-inputs",
    observed: { compared: 21, differences: [{ case: "reference-two-round-dilution", path: "impliedPostMoneyMinor", expected: "601", observed: "600" }] } });

  edit("services/quant-engine/gefi_quant/runway.py", "\n", "\n\n");
  git("commit", "-qam", "x");
  assert.equal(command().status, 1);
  for (const name of NAMES) for (const c of result(name).comparisons) assert.deepEqual([c.outcome, c.reason, c.observed], ["failed", "valuation_producer_source_unapproved", null]);
});
