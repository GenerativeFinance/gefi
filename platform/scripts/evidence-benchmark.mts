// Compares the venture round pack's models with independent reference values (#1269).
// From platform/: pnpm evidence:benchmark [startup|vc-valuation|runway] [--python <path>] [--check | --register]
//   (no option)  runs the suites and writes ci/benchmarks/results/<suite>.json; needs a clean checkout
//   --check      runs them and compares with the committed results; writes nothing
//   --register   writes a `not_run` result for a suite that has none
// Exit codes: 0 every comparison with a reference passed, 1 a comparison failed or differs from its record, 2 it could not run.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { valuationOptionsFromEnvironment, type ValuationProducer, type ValuationProducers } from "../apps/api/src/valuation-producer.ts";
import { BENCHMARK_RESULT_VERSION, BenchmarkResult } from "../packages/schemas/src/domain/benchmark-result.ts";
import { canonical } from "../packages/schemas/src/domain/common.ts";
import { ResearchProtocol } from "../packages/schemas/src/domain/research-protocol.ts";

const platform = fileURLToPath(new URL("..", import.meta.url));
const SUITES = "ci/benchmarks", RESULTS = "ci/benchmarks/results";
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Check = { path: string; expected: Json };
type Case = { id: string; input: Record<string, unknown>; checks: Check[] };
type Comparison = BenchmarkResult["comparisons"][number];

const VECTORS = "twin-boundary-vectors-v1";
/** The registered references, by the name a suite gives them. Expected values are read from these files and nowhere else. */
const REFERENCES: Record<string, string> = {
  "startup-2026-12-04-inputs": "services/quant-engine/tests/reference_studies/startup-2026-12-04-inputs.json",
  "vc-valuation-2026-12-04-inputs": "services/quant-engine/tests/reference_studies/vc-valuation-2026-12-04-inputs.json",
  "runway-2026-12-04-inputs": "services/quant-engine/tests/reference_studies/runway-2026-12-04-inputs.json",
  [VECTORS]: "packages/calc/fixtures/twin-boundary-vectors-v1.json",
};
const PRODUCERS: Record<string, string> = { startup: "startup-1_0_0", "vc-valuation": "vc-valuation-1_0_0", runway: "runway-1_0_0" };
/** Baseline kinds that are compared here. Any other declared baseline reads `not_run` with its reason. */
export const HAND_DERIVED = "independent hand derivation", NAIVE = "naive forecast", ATLAS = "independent recomputation of another method";
/** What a suite's `environment.runtime` must say, so the registered protocol names the exact producer. */
export const runtimeLine = (versionId: string, declarationSha256: string) => `CPython 3.11 or later with producer ${versionId}, declaration sha256 ${declarationSha256}`;

/** #1239's runway vectors name the projection's fields in their own words. */
function vectorCases(text: string): Case[] {
  type Expected = { error?: { code: string; field: string }; hiringCostMinor: Json; periodClosingMinor: string[]; thresholdDate: Json; zeroDate: Json };
  return (JSON.parse(text) as { runway: { id: string; input: Case["input"]; expected: Expected }[] }).runway.map(({ id, input, expected: e }) => ({
    id, input, checks: e.error ? [{ path: "errorCode", expected: e.error.code }, { path: "field", expected: e.error.field }] : [
      { path: "hiringCostByPeriodMinor", expected: e.hiringCostMinor },
      ...e.periodClosingMinor.map((expected, i) => ({ path: `projection.periods.${i}.closingMinor`, expected })),
      { path: "projection.thresholdCrossing.date", expected: e.thresholdDate }, { path: "projection.zeroCashCrossing.date", expected: e.zeroDate }] }));
}

const at = (value: unknown, path: string): Json | undefined => path.split(".").reduce<unknown>((node, key) =>
  (node !== null && typeof node === "object" && Object.hasOwn(node, key) ? (node as Record<string, unknown>)[key] : undefined), value) as Json | undefined;

export type Suite = { name: string; protocol: ResearchProtocol; protocolSha256: string; cases: Case[]; changed: string[] };
export function readSuite(name: string, root = platform): Suite {
  const bytes = readFileSync(join(root, SUITES, `${name}.json`));
  const protocol = ResearchProtocol.parse(JSON.parse(bytes.toString("utf8")));
  const cases: Case[] = [], changed: string[] = [];
  for (const source of protocol.data.sources) {
    const path = REFERENCES[source.name];
    if (!path) throw new Error(`benchmark_reference_unknown:${source.name}`);
    const text = readFileSync(join(root, path), "utf8");
    if (sha256(text) !== source.snapshotSha256) changed.push(source.name);
    cases.push(...(source.name === VECTORS ? vectorCases(text) : (JSON.parse(text) as { cases: Case[] }).cases));
  }
  return { name, protocol, protocolSha256: sha256(bytes), cases, changed };
}

const declared = (suite: Suite) => /^CPython 3\.11 or later with producer (\S+), declaration sha256 ([a-f0-9]{64})$/.exec(suite.protocol.environment.runtime);
const toleranceOf = (suite: Suite, baselineId: string) => suite.protocol.baselines.find(b => b.id === baselineId)?.kind === HAND_DERIVED ? suite.protocol.criteria : [];
const emptyComparison = (suite: Suite, outcome: Comparison["outcome"], reason: string) => (baseline: ResearchProtocol["baselines"][number]): Comparison =>
  ({ baselineId: baseline.id, baselineKind: baseline.kind, outcome, reason, tolerance: toleranceOf(suite, baseline.id), observed: null });

function result(suite: Suite, comparisons: Comparison[], run: { sourceRevision: string; runtime: string } | null): BenchmarkResult {
  const [, modelVersionId, declarationSha256] = declared(suite) ?? [];
  if (!modelVersionId || modelVersionId !== PRODUCERS[suite.name]) throw new Error("benchmark_producer_unregistered");
  return BenchmarkResult.parse({
    version: BENCHMARK_RESULT_VERSION, suite: suite.name, experimentId: suite.protocol.experimentId, protocolSha256: suite.protocolSha256,
    modelVersionId, declarationSha256,
    inputSha256: sha256(canonical(suite.cases.map(({ id, input }) => ({ id, input })))),
    referenceSha256: sha256(canonical(suite.cases.map(({ id, checks }) => ({ id, checks })))),
    sourceRevision: run?.sourceRevision ?? null, runtime: run?.runtime ?? null, comparisons,
  });
}
export const registered = (suite: Suite) => result(suite, suite.protocol.baselines.map(emptyComparison(suite, "not_run", "registered_not_run")), null);

/** Runs every case and compares it with the reference. The model is given the input only, never an expected value. */
async function compare(suite: Suite, producer: Pick<ValuationProducer, "produce">): Promise<NonNullable<Comparison["observed"]>> {
  const observed: NonNullable<Comparison["observed"]> = { compared: 0, differences: [], notObserved: [] };
  for (const item of suite.cases) {
    const outcome = await producer.produce(structuredClone(item.input));
    for (const { path, expected } of item.checks) {
      const entry = { case: item.id, path, expected };
      // The producer reports a refusal as a code alone. When its declared input schema refuses first, the model never ran.
      if ("reason" in outcome && (outcome.reason === "valuation_input_invalid" || path === "field")) { observed.notObserved.push(entry); continue; }
      const value = "reason" in outcome ? (path === "errorCode" ? outcome.reason : `refused: ${outcome.reason}`) : at(outcome.output, path);
      observed.compared += 1;
      if (value === undefined || canonical(value) !== canonical(expected)) observed.differences.push({ ...entry, observed: value === undefined ? "missing" : value });
    }
  }
  return observed;
}

export async function runSuite(suite: Suite, producers: ValuationProducers | { failure: string }, run: { sourceRevision: string; runtime: string }): Promise<BenchmarkResult> {
  if ("failure" in producers) {
    // Changed model or declaration bytes are a failed check of this suite. A missing interpreter says nothing about the model.
    const outcome = /_unapproved$|_mismatch$/.test(producers.failure) ? "failed" : "blocked";
    return result(suite, suite.protocol.baselines.map(emptyComparison(suite, outcome, producers.failure)), run);
  }
  const versionId = PRODUCERS[suite.name]!, producer = producers.get(versionId);
  if (!producer || suite.protocol.environment.runtime !== runtimeLine(versionId, producer.configuration.sha256)) {
    return result(suite, suite.protocol.baselines.map(emptyComparison(suite, "failed", "producer_differs_from_protocol")), run);
  }
  const comparisons: Comparison[] = [];
  for (const baseline of suite.protocol.baselines) {
    if (baseline.kind !== HAND_DERIVED) {
      comparisons.push(emptyComparison(suite, "not_run", baseline.kind === NAIVE ? "no_registered_held_out_series"
        : baseline.kind === ATLAS ? "method_not_shown_to_match" : "baseline_kind_unsupported")(baseline));
      continue;
    }
    const observed = await compare(suite, producer);
    const values: Record<string, number> = { "reference-checks-compared": observed.compared, "reference-check-differences": observed.differences.length };
    const unmet = suite.protocol.criteria.find(c => c.operator !== "eq" || values[c.metricId] !== c.threshold);
    const reason = suite.changed.length ? `reference_changed:${suite.changed.join(",")}` : unmet ? `criterion_not_met:${unmet.id}` : null;
    comparisons.push({ baselineId: baseline.id, baselineKind: baseline.kind, outcome: reason ? "failed" : "passed", reason, tolerance: suite.protocol.criteria, observed });
  }
  return result(suite, comparisons, run);
}

export async function loadProducers(python: string): Promise<ValuationProducers | { failure: string }> {
  try { return (await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: python }))!; }
  catch (error) { return { failure: error instanceof Error && /^[\w:.,-]{1,200}$/.test(error.message) ? error.message : "valuation_producer_unavailable" }; }
}

export const suiteNames = (root = platform) => readdirSync(join(root, SUITES)).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)).sort();
/** What two runs of one suite must share. Revision and interpreter are recorded, not compared. */
export const comparable = ({ sourceRevision: _revision, runtime: _runtime, ...rest }: BenchmarkResult) => canonical(rest);

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { python: { type: "string" }, check: { type: "boolean" }, register: { type: "boolean" } } });
  const names = positionals.length ? positionals : suiteNames();
  if (names.some(name => !suiteNames().includes(name)) || (values.check && values.register)) { console.error("usage: pnpm evidence:benchmark [suite] [--python <path>] [--check | --register]"); return 2; }
  const file = (name: string) => join(platform, RESULTS, `${name}.json`);
  const write = (value: BenchmarkResult) => writeFileSync(file(value.suite), JSON.stringify(value, null, 2) + "\n");
  if (values.register) {
    for (const name of names) {
      if (existsSync(file(name))) { console.error(`${name}: already has a result`); return 2; }
      write(registered(readSuite(name)));
    }
    return 0;
  }
  const git = (...args: string[]) => execFileSync("git", args, { cwd: platform, encoding: "utf8" }).trim();
  // The recorded revision must hold everything that ran. A result written by this command is the one permitted change.
  if (!values.check && git("status", "--porcelain", "--", ".", `:(exclude)${RESULTS}`) !== "") { console.error("commit or remove local changes first: the result names the revision it ran at"); return 2; }
  let python: string, runtime: string;
  try {
    [python, runtime] = execFileSync(values.python ?? process.env.GEFI_PYTHON ?? "python3", ["-I", "-c", "import platform, sys; print(sys.executable); print(platform.python_implementation(), platform.python_version())"],
      { encoding: "utf8" }).trim().split("\n") as [string, string];
  } catch { console.error("python_unavailable"); return 2; }
  const producers = await loadProducers(python);
  let code = 0;
  for (const name of names) {
    const outcome = await runSuite(readSuite(name), producers, { sourceRevision: git("rev-parse", "HEAD"), runtime });
    for (const c of outcome.comparisons) {
      console.log(`${name}\t${c.baselineId}\t${c.outcome}\t${c.observed ? `${c.observed.compared} compared, ${c.observed.differences.length} different, ${c.observed.notObserved.length} not observed` : "-"}${c.reason ? `\t${c.reason}` : ""}`);
      if (c.outcome === "failed") code = 1;
      else if (c.outcome === "blocked" && code === 0) code = 2;
    }
    if (!values.check) write(outcome);
    else if (!existsSync(file(name)) || comparable(BenchmarkResult.parse(JSON.parse(readFileSync(file(name), "utf8")))) !== comparable(outcome)) {
      console.log(`${name}\tdiffers from ${RESULTS}/${name}.json`); code ||= 1;
    }
  }
  return code;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
