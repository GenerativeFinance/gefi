// #1239: the TypeScript/Python twins are compared with independently derived boundary values, not only with each other.
// Every expected value in fixtures/twin-boundary-vectors-v1.json is derived by hand (each case carries its derivation).
// Both engines run against it. Then each exported result is parsed back from JSON, and its reconciliation is recomputed
// from the exported strings, so a value that only holds inside an engine fails here.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { amount, NumericalError, projectCash } from "./cash-flow.js";
import { planRunway } from "./runway.js";
import { workingCapitalPeriod } from "./working-capital.js";

type Failure = { error: { code: string; field: string } };
type Case = { id: string; derivation: string; input: any; expected: any };
const vectors = JSON.parse(readFileSync(new URL("../fixtures/twin-boundary-vectors-v1.json", import.meta.url), "utf8")) as {
  cashFlow: Case[]; runway: Case[]; workingCapital: Case[];
};

function typescript<T>(run: () => T): T | Failure {
  try { return run(); } catch (e) {
    if (e instanceof NumericalError) return { error: { code: e.code, field: e.field } };
    throw e;
  }
}
// One Python process for every case; a NumericalError is returned as {error: {code, field}}, anything else fails.
const python = (() => {
  const quant = fileURLToPath(new URL("../../../services/quant-engine/", import.meta.url));
  const script = [
    "import json, sys",
    "from gefi_quant.cash import NumericalError, project_cash",
    "from gefi_quant.runway import plan_runway",
    "from gefi_quant.working_capital import working_capital_period",
    "def run(f, x):",
    "    try: return f(x)",
    "    except NumericalError as e: return {'error': {'code': e.code, 'field': e.field}}",
    "v = json.load(sys.stdin)",
    "print(json.dumps({'cashFlow': [run(project_cash, c['input']) for c in v['cashFlow']],",
    "  'runway': [run(plan_runway, c['input']) for c in v['runway']],",
    "  'workingCapital': [run(working_capital_period, c['input']) for c in v['workingCapital']]}))",
  ].join("\n");
  const p = spawnSync(process.env.GEFI_PYTHON ?? "python3", ["-c", script], {
    env: { ...process.env, PYTHONPATH: quant, PYTHONDONTWRITEBYTECODE: "1" },
    input: JSON.stringify(vectors), encoding: "utf8", timeout: 30_000,
  });
  if (p.status !== 0) throw new Error(p.stderr);
  return JSON.parse(p.stdout) as Record<keyof typeof vectors, unknown[]>;
})();
// The value a consumer receives: the exported JSON text, parsed back.
const exported = (value: unknown) => JSON.parse(JSON.stringify(value));
const big = (s: string) => BigInt(s);

function checkCashExport(r: any) {
  // Every row reconciles from its exported strings, periods chain, and the residual is recomputed rather than read.
  for (const row of [...r.points, ...r.periods]) expect(big(row.openingMinor) + big(row.inflowsMinor) - big(row.outflowsMinor)).toBe(big(row.closingMinor));
  for (let i = 1; i < r.periods.length; i++) expect(r.periods[i].openingMinor).toBe(r.periods[i - 1].closingMinor);
  for (let i = 1; i < r.points.length; i++) expect(r.points[i].openingMinor).toBe(r.points[i - 1].closingMinor);
  const opening = big(r.points[0].closingMinor), last = big(r.points.at(-1).closingMinor);
  const flows = r.points.reduce((s: bigint, p: any) => s + big(p.inflowsMinor) - big(p.outflowsMinor), 0n);
  expect((last - opening - flows).toString()).toBe(r.reconciliationResidualMinor);
  expect(r.periods.at(-1).closingMinor).toBe(r.points.at(-1).closingMinor);
  for (const row of [...r.points, ...r.periods]) for (const k of ["openingMinor", "inflowsMinor", "outflowsMinor", "closingMinor"]) amount(row[k], k);
}

describe("GF cash projection: independent boundary vectors", () => {
  vectors.cashFlow.forEach((c, i) => it(c.id, () => {
    for (const result of [typescript(() => projectCash(c.input)), python.cashFlow[i]].map(exported)) {
      if (c.expected.error) { expect(result).toEqual({ error: c.expected.error }); continue; }
      expect(result.periods.map((p: any) => p.closingMinor)).toEqual(c.expected.periodClosingMinor);
      expect(result.staticRunway).toEqual(c.expected.staticRunway);
      expect(result.thresholdCrossing).toEqual(c.expected.thresholdCrossing);
      expect(result.zeroCashCrossing).toEqual(c.expected.zeroCashCrossing);
      expect(result.pendingReceiptsMinor).toBe(c.expected.pendingReceiptsMinor);
      expect(result.reconciliationResidualMinor).toBe(c.expected.reconciliationResidualMinor);
      checkCashExport(result);
    }
  }));
});

describe("GF-M38 runway: independent boundary vectors", () => {
  vectors.runway.forEach((c, i) => it(c.id, () => {
    for (const result of [typescript(() => planRunway(c.input)), python.runway[i]].map(exported)) {
      if (c.expected.error) { expect(result).toEqual({ error: c.expected.error }); continue; }
      expect(result.hiringCostByPeriodMinor).toEqual(c.expected.hiringCostMinor);
      expect(result.projection.periods.map((p: any) => p.closingMinor)).toEqual(c.expected.periodClosingMinor);
      expect(result.projection.thresholdCrossing.date).toBe(c.expected.thresholdDate);
      expect(result.projection.zeroCashCrossing.date).toBe(c.expected.zeroDate);
      checkCashExport(result.projection);
      // The hiring charges posted as events equal the exported per-period hiring cost.
      const opening = big(c.input.cash.openingCashMinor);
      expect((opening - result.hiringCostByPeriodMinor.reduce((s: bigint, x: string) => s + big(x), 0n)).toString())
        .toBe(result.projection.periods.at(-1).closingMinor);
      for (const x of result.hiringCostByPeriodMinor) amount(x, "hiringCostMinor");
    }
  }));
});

describe("GF-M49 working capital: independent boundary vectors", () => {
  vectors.workingCapital.forEach((c, i) => it(c.id, () => {
    const e = c.expected;
    for (const result of [typescript(() => workingCapitalPeriod(c.input)), python.workingCapital[i]].map(exported)) {
      expect(result.closing).toEqual(e.closing);
      expect(result.changeWorkingCapitalMinor).toBe(e.changeWorkingCapitalMinor);
      expect(result.cashGeneratedMinor).toBe(e.cashGeneratedMinor);
      expect(result.operatingIncomeBeforeOtherExpensesMinor).toBe(e.operatingIncomeBeforeOtherExpensesMinor);
      expect(result.reconciliationResidualMinor).toBe(e.reconciliationResidualMinor);
      expect(result.ratios).toEqual(e.ratios);
      // Recomputed from the exported strings: closing balances, the change, and the reconciliation identity.
      const o = c.input.opening, k = result.closing;
      const openingWC = big(o.receivablesMinor) + big(o.inventoryMinor) - big(o.payablesMinor);
      const closingWC = big(k.receivablesMinor) + big(k.inventoryMinor) - big(k.payablesMinor);
      expect(result.openingWorkingCapitalMinor).toBe(openingWC.toString());
      expect(result.closingWorkingCapitalMinor).toBe(closingWC.toString());
      expect(big(result.changeWorkingCapitalMinor)).toBe(closingWC - openingWC);
      expect((big(result.cashGeneratedMinor) - big(result.operatingIncomeBeforeOtherExpensesMinor) + big(result.changeWorkingCapitalMinor)).toString())
        .toBe(result.reconciliationResidualMinor);
      expect(big(result.workingCapitalCashEffectMinor)).toBe(-big(result.changeWorkingCapitalMinor));
      // Every other exported minor amount is one the shared parser accepts.
      for (const key of ["openingWorkingCapitalMinor", "closingWorkingCapitalMinor", "changeWorkingCapitalMinor", "cashGeneratedMinor",
        "operatingIncomeBeforeOtherExpensesMinor", "fundingGapLevelMinor", "incrementalFundingNeedMinor", "reconciliationResidualMinor"]) amount(result[key], key);
      const effect = e.workingCapitalCashEffectMinor;
      if (typeof effect === "string") {
        expect(result.workingCapitalCashEffectMinor).toBe(effect);
        amount(result.workingCapitalCashEffectMinor, "workingCapitalCashEffectMinor");
      } else {
        // Known deviation (#161), recorded, not accepted: the rule requires a refusal because the exported cash effect is
        // outside the range the shared parser accepts; both engines export it today. A fix for #161 makes this case fail
        // until the vector file records the refusal.
        expect(() => amount(result.workingCapitalCashEffectMinor, "workingCapitalCashEffectMinor")).toThrow(effect.required.error);
        expect(result.workingCapitalCashEffectMinor).toBe(effect.knownDeviation.observed);
      }
    }
  }));
});

describe("twin boundary vector coverage", () => {
  it("each twin has an int64-bound case and a tie or exact-half case", () => {
    for (const name of ["cashFlow", "runway", "workingCapital"] as const) {
      const cases = vectors[name];
      expect(cases.some(c => c.id.startsWith("int64-")), name).toBe(true);
      expect(cases.some(c => c.id.startsWith("half-even-") || c.id.startsWith("exact-half-")), name).toBe(true);
      for (const c of cases) expect(c.derivation.length, c.id).toBeGreaterThan(20);
    }
  });
});
