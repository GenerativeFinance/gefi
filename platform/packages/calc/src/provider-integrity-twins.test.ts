// #1238: what the TypeScript and Python twins each do with a provider fault, side by side.
// evaluation/tests/test_provider_integrity_routes.py writes the inputs from its own table, so both engines judge the same
// call. A different decision is a row of DIFFERENCES linked to the model issue; it is not a failing test. The outputs of
// both calls (or the refusal codes) must be equal.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { NumericalError, projectCash } from "./cash-flow.js";
import { planRunway } from "./runway.js";
import { scheduleCollections, workingCapitalPeriod } from "./working-capital.js";

type Entry = "cash.project_cash" | "runway.plan_runway" | "working_capital.working_capital_period" | "working_capital.schedule_collections";
type Row = { entry: Entry; family: string; python: string; reason?: string; reference?: any; mutated?: any };
type Answer = { value: any } | { refused: string };

const { rows } = JSON.parse(readFileSync(new URL("../fixtures/provider-integrity-twins-v1.json", import.meta.url), "utf8")) as { rows: Row[] };
const run = rows.filter((row) => row.python !== "not_applicable");

/** entry/family: [TypeScript, Python, model issue]. Empty: the engines agree on every row. */
const DIFFERENCES: Record<string, [string, string, string]> = {};

const engines: Record<Entry, (input: any) => unknown> = {
  "cash.project_cash": projectCash, "runway.plan_runway": planRunway,
  "working_capital.working_capital_period": workingCapitalPeriod, "working_capital.schedule_collections": scheduleCollections,
};
const flagged = (entry: Entry, value: any) => entry === "runway.plan_runway" ? value.warnings.length > 0
  : entry === "working_capital.schedule_collections" && value.amountByStatusMinor.missing_due_date !== "0";

/** Slice 1's rule: a refusal is reported by code; otherwise flagged, ignored (same output) or used. */
function decision(entry: Entry, reference: Answer, mutated: Answer): string {
  if ("refused" in reference) throw new Error(`${entry}: the reference input must compute, got ${reference.refused}`);
  if ("refused" in mutated) return `refused:${mutated.refused}`;
  if (flagged(entry, mutated.value) && !flagged(entry, reference.value)) return "flagged";
  return isDeepStrictEqual(mutated.value, reference.value) ? "ignored" : "used";
}
function typescript(entry: Entry, input: unknown): Answer {
  try { return { value: JSON.parse(JSON.stringify(engines[entry](input))) }; } catch (e) {
    if (e instanceof NumericalError) return { refused: e.code };
    throw e;
  }
}
const python = (() => {
  const quant = fileURLToPath(new URL("../../../services/quant-engine/", import.meta.url));
  const script = [
    "import json, sys",
    "from gefi_quant.cash import NumericalError, project_cash",
    "from gefi_quant.runway import plan_runway",
    "from gefi_quant.working_capital import schedule_collections, working_capital_period",
    "engines = {'cash.project_cash': project_cash, 'runway.plan_runway': plan_runway,",
    "  'working_capital.working_capital_period': working_capital_period, 'working_capital.schedule_collections': schedule_collections}",
    "def run(entry, x):",
    "    try: return {'value': engines[entry](x)}",
    "    except NumericalError as e: return {'refused': e.code}",
    "print(json.dumps([[run(r['entry'], r['reference']), run(r['entry'], r['mutated'])] for r in json.load(sys.stdin)]))",
  ].join("\n");
  const p = spawnSync(process.env.GEFI_PYTHON ?? "python3", ["-c", script], {
    env: { ...process.env, PYTHONPATH: quant, PYTHONDONTWRITEBYTECODE: "1" },
    input: JSON.stringify(run), encoding: "utf8", timeout: 30_000,
  });
  if (p.status !== 0) throw new Error(p.stderr);
  return JSON.parse(p.stdout) as [Answer, Answer][];
})();

describe("provider faults in the TypeScript and Python twins", () => {
  it("covers all seven families for each twin, with a reason where one does not apply", () => {
    for (const entry of Object.keys(engines)) {
      expect(new Set(rows.filter((row) => row.entry === entry).map((row) => row.family)).size, entry).toBe(7);
    }
    for (const row of rows) expect(Boolean(row.reason), `${row.entry}/${row.family}`).toBe(row.python === "not_applicable");
  });

  it.each(run.map((row, i) => [`${row.entry}/${row.family}`, row, i] as const))("%s", (key, row, i) => {
    const sides = { typescript: decision(row.entry, typescript(row.entry, row.reference), typescript(row.entry, row.mutated)),
      python: decision(row.entry, ...python[i]) };
    const [ts, py] = DIFFERENCES[key] ?? [row.python, row.python];
    expect(sides).toEqual({ typescript: ts, python: py });
  });

  it.each(run.map((row, i) => [`${row.entry}/${row.family}`, row, i] as const))("%s: equal outputs", (_, row, i) => {
    expect([typescript(row.entry, row.reference), typescript(row.entry, row.mutated)]).toEqual(python[i]);
  });

  it("lists only real differences", () => {
    const keys = new Set(run.map((row) => `${row.entry}/${row.family}`));
    for (const [key, [ts, py, issue]] of Object.entries(DIFFERENCES)) {
      expect(keys.has(key), key).toBe(true);
      expect(ts, key).not.toBe(py);
      expect(issue, key).toMatch(/^#(113|161)$/);
    }
  });
});
