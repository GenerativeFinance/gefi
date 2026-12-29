import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  EXAMPLE_RUNWAY_DATA_NOTICE,
  EXAMPLE_RUNWAY_ENGINE,
  EXAMPLE_RUNWAY_HORIZON_MONTHS,
  EXAMPLE_RUNWAY_INPUT_KEYS,
  ExampleRunwayInputError,
  exampleRunway,
  exampleRunwayInputDigest,
  parseExampleRunwayInputs,
} from "./example-runway.js";
import * as calc from "./index.js";

type Vector = {
  id: string;
  source: string;
  inputs: Record<string, number>;
  expected: {
    runwayMonths: number | null;
    firstNegativeMonth: number | null;
    firstNegativeLabel: string | null;
    closingLabel: string;
    closingCashUsd: number;
    monthEndCashCents: number[];
    inputDigest: string;
    resultDigest: string;
  };
};
const vectors = JSON.parse(readFileSync(new URL("./example-runway.vectors.json", import.meta.url), "utf8")) as {
  engine: string; horizonMonths: number; notice: string; cases: Vector[];
};
const byId = (id: string) => vectors.cases.find((c) => c.id === id)!;
const atlas = (growth: number) => ({ "A-01": 5_400_000, "A-02": 180_000, "A-03": growth, "A-04": 0.72, "A-05": 400_000, "A-06": 0.01 });
const refusal = (value: unknown) => {
  try { exampleRunway(value); } catch (error) {
    if (error instanceof ExampleRunwayInputError) return `${error.code}: ${error.key}`;
    throw error;
  }
  return "accepted";
};

describe("example-runway-1 (six-input demo engine)", () => {
  it("names itself as the demo example, not the GF-M38 runway model", () => {
    expect(EXAMPLE_RUNWAY_ENGINE).toBe("example-runway-1");
    expect(vectors.engine).toBe(EXAMPLE_RUNWAY_ENGINE);
    expect(vectors.horizonMonths).toBe(EXAMPLE_RUNWAY_HORIZON_MONTHS);
    expect(vectors.notice).toBe(EXAMPLE_RUNWAY_DATA_NOTICE);
    expect(EXAMPLE_RUNWAY_DATA_NOTICE).toBe("Synthetic data only. Do not enter real company figures.");
    expect(JSON.stringify(exampleRunway(atlas(0.06)))).not.toMatch(/runway-1\.0\.0|GF-M38/);
    expect(calc.exampleRunway).toBe(exampleRunway);
  });

  it("has the four fixed cases of the brief and at least eight seeded ones", () => {
    expect(vectors.cases.filter((c) => c.source === "brief").map((c) => c.id))
      .toEqual(["atlas-growth-6", "atlas-growth-5", "atlas-growth-4", "atlas-growth-2"]);
    expect(vectors.cases.filter((c) => c.source === "seeded").length).toBeGreaterThanOrEqual(8);
    expect(new Set(vectors.cases.map((c) => c.id)).size).toBe(vectors.cases.length);
    for (const c of vectors.cases) expect(c.expected.monthEndCashCents).toHaveLength(24);
  });

  it.each([
    [0.06, null, null, 1_196_313],
    [0.05, null, null, 378_073],
    [0.04, 22, "Nov 2028", -324_280],
    [0.02, 19, "Aug 2028", -1_446_713],
  ] as const)("growth %s: runway %s, first negative %s, Dec 2028 %s", (growth, months, label, closing) => {
    const { summary, periods } = exampleRunway(atlas(growth));
    expect(summary.runwayMonths).toBe(months);
    expect(summary.firstNegativeLabel).toBe(label);
    expect(summary.closingLabel).toBe("Dec 2028");
    expect(Math.round(summary.closingCash)).toBe(closing);
    expect(periods).toHaveLength(24);
    expect(periods[0].label).toBe("Jan 2027");
  });

  it("4% shows the last positive and first negative month-end of the brief", () => {
    const { periods } = exampleRunway(atlas(0.04));
    expect([periods[21].label, Math.round(periods[21].cash)]).toEqual(["Oct 2028", 49_902]);
    expect([periods[22].label, Math.round(periods[22].cash)]).toEqual(["Nov 2028", -140_842]);
    expect(Math.round(periods[23].cash - exampleRunway(atlas(0.06)).periods[23].cash)).toBe(-1_520_593);
  });

  for (const c of vectors.cases) {
    it(`vector ${c.id}: all 24 month-end balances, summary and digests`, () => {
      const r = exampleRunway(c.inputs);
      expect(r.periods.map((p) => Math.round(p.cash * 100) + 0)).toEqual(c.expected.monthEndCashCents);
      expect(r.summary.runwayMonths).toBe(c.expected.runwayMonths);
      expect(r.summary.firstNegativeMonth).toBe(c.expected.firstNegativeMonth);
      expect(r.summary.firstNegativeLabel).toBe(c.expected.firstNegativeLabel);
      expect(r.summary.closingLabel).toBe(c.expected.closingLabel);
      expect(Math.round(r.summary.closingCash) + 0).toBe(c.expected.closingCashUsd);
      expect(r.inputDigest).toBe(c.expected.inputDigest);
      expect(r.resultDigest).toBe(c.expected.resultDigest);
    });

    it(`vector ${c.id}: reconciles and rounds nothing inside the calculation`, () => {
      const r = exampleRunway(c.inputs);
      expect(r.summary.reconciles).toBe(true);
      let cash = c.inputs["A-01"];
      for (const p of r.periods) {
        expect(p.grossProfit).toBe(p.revenue * c.inputs["A-04"]);
        expect(p.netCashFlow).toBe(p.grossProfit - p.opex);
        cash += p.netCashFlow;
        expect(p.cash).toBe(cash);
      }
      expect(r.periods[0].revenue).toBe(c.inputs["A-02"]);
      expect(r.periods[0].opex).toBe(c.inputs["A-05"]);
      expect(r.summary.closingCash).toBe(r.periods[23].cash);
    });
  }

  it("is deterministic and does not change or keep the caller's object", () => {
    const input = atlas(0.04), before = structuredClone(input);
    const first = exampleRunway(input), second = exampleRunway(input);
    expect(second).toEqual(first);
    expect(input).toEqual(before);
    expect(first.inputs).not.toBe(input);
    expect(Object.isFrozen(first.inputs)).toBe(true);
  });

  it("gives the same digests whatever the key order", () => {
    const forward = atlas(0.04);
    const reversed = Object.fromEntries(Object.entries(forward).reverse());
    expect(Object.keys(reversed)).not.toEqual(Object.keys(forward));
    expect(exampleRunway(reversed).inputDigest).toBe(exampleRunway(forward).inputDigest);
    expect(exampleRunway(reversed).resultDigest).toBe(exampleRunway(forward).resultDigest);
    expect(exampleRunwayInputDigest(reversed)).toBe(exampleRunway(forward).inputDigest);
    expect(exampleRunway(forward).inputDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(exampleRunway(forward).resultDigest).toMatch(/^[a-f0-9]{64}$/);
  });

  it("changes both digests when any one input changes", () => {
    const base = exampleRunway(atlas(0.04));
    for (const key of EXAMPLE_RUNWAY_INPUT_KEYS) {
      const changed = exampleRunway({ ...atlas(0.04), [key]: atlas(0.04)[key] * 0.99 });
      expect(changed.inputDigest, key).not.toBe(base.inputDigest);
      expect(changed.resultDigest, key).not.toBe(base.resultDigest);
    }
  });

  it("reads negative zero as zero", () => {
    const zero = byId("edge-zero-everything");
    const r = exampleRunway({ ...zero.inputs, "A-03": -0, "A-01": -0 });
    expect(Object.is(r.inputs["A-01"], 0)).toBe(true);
    expect(r.inputDigest).toBe(zero.expected.inputDigest);
    expect(r.resultDigest).toBe(zero.expected.resultDigest);
  });

  it("refuses anything that is not exactly six in-range numbers", () => {
    const ok = atlas(0.06);
    expect(refusal(ok)).toBe("accepted");
    for (const value of [null, undefined, "A-01", 5, [], [1, 2, 3, 4, 5, 6], new Map(), new Date(0)]) {
      expect(refusal(value)).toBe("inputs_not_an_object: inputs");
    }
    expect(refusal({ ...ok, result: { closingCash: 1 } })).toBe("unknown_input: result");
    expect(refusal({ ...ok, "A-07": 1 })).toBe("unknown_input: A-07");
    expect(refusal({ ...ok, note: "free text" })).toBe("unknown_input: note");
    expect(refusal({ ...ok, [Symbol("x")]: 1 })).toBe("unknown_input: Symbol(x)");
    for (const key of EXAMPLE_RUNWAY_INPUT_KEYS) {
      const { [key]: _dropped, ...rest } = ok;
      expect(refusal(rest)).toBe(`missing_input: ${key}`);
      for (const bad of ["5400000", null, undefined, true, NaN, Infinity, -Infinity, 1n, {}, [1]]) {
        expect(refusal({ ...ok, [key]: bad })).toBe(`non_numeric_input: ${key}`);
      }
    }
    // An inherited value is not an input.
    expect(refusal(Object.create(ok))).toBe("inputs_not_an_object: inputs");
    expect(refusal(Object.assign(Object.create(null), ok))).toBe("accepted");
  });

  it("refuses an accessor, a hidden extra key and a posted __proto__ instead of reading through them", () => {
    const ok = atlas(0.06);
    const { "A-01": _opening, ...rest } = ok;
    let read = 0;
    const withGetter = Object.defineProperty({ ...rest }, "A-01", { enumerable: true, get: () => { read += 1; return 5_400_000; } });
    expect(refusal(withGetter)).toBe("non_numeric_input: A-01");
    expect(read).toBe(0);
    expect(refusal(Object.defineProperty({ ...ok }, "result", { enumerable: false, value: 1 }))).toBe("unknown_input: result");
    expect(refusal(JSON.parse(`{"__proto__":{"A-01":1},${JSON.stringify(rest).slice(1)}`))).toBe("unknown_input: __proto__");
    expect(refusal(JSON.parse(`{"__proto__":{"note":"x"},${JSON.stringify(ok).slice(1)}`))).toBe("unknown_input: __proto__");
  });

  it("only ever answers with a full result or its own refusal, across the whole accepted range", () => {
    let seed = 20270101;
    const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    const usd = () => [0, 0.01, 1e12, next() * 1e12, Math.round(next() * 1e7)][Math.floor(next() * 5)];
    const rate = () => [-0.9999999999999999, 0, 1, next() * 2 - 1, next() * 0.1][Math.floor(next() * 5)];
    let accepted = 0, refused = 0;
    for (let i = 0; i < 3000; i++) {
      const inputs = { "A-01": usd(), "A-02": usd(), "A-03": rate(), "A-04": [0, 1, next()][Math.floor(next() * 3)], "A-05": usd(), "A-06": rate() };
      const outcome = refusal(inputs); // any error that is not an ExampleRunwayInputError is rethrown and fails here
      if (outcome === "accepted") {
        accepted += 1;
        const r = exampleRunway(inputs);
        expect(r.periods).toHaveLength(24);
        expect(r.resultDigest).toMatch(/^[a-f0-9]{64}$/);
        expect(Math.max(...r.periods.map(p => Math.abs(p.cash)))).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER / 100);
      } else {
        refused += 1;
        expect(outcome).toMatch(/^calculation_out_of_range: (revenue|grossProfit|opex|netCashFlow|cash)\/\d+$/);
      }
    }
    expect(accepted).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(100);
  }, 20_000); // 3,000 inputs: about a second alone, several on a busy machine

  it("applies the calculator form's ranges", () => {
    const ok = atlas(0.06);
    for (const key of ["A-01", "A-02", "A-05"] as const) {
      expect(refusal({ ...ok, [key]: -0.01 })).toBe(`input_out_of_range: ${key}`);
      expect(refusal({ ...ok, [key]: 1e12 + 1 })).toBe(`input_out_of_range: ${key}`);
      expect(refusal({ ...ok, [key]: 0 })).toBe("accepted");
    }
    expect(refusal({ ...ok, "A-04": -0.001 })).toBe("input_out_of_range: A-04");
    expect(refusal({ ...ok, "A-04": 1.001 })).toBe("input_out_of_range: A-04");
    expect(refusal({ ...ok, "A-04": 72 })).toBe("input_out_of_range: A-04");
    for (const key of ["A-03", "A-06"] as const) {
      expect(refusal({ ...ok, [key]: -1 })).toBe(`input_out_of_range: ${key}`);
      expect(refusal({ ...ok, [key]: 1.0001 })).toBe(`input_out_of_range: ${key}`);
      expect(refusal({ ...ok, [key]: 6 })).toBe(`input_out_of_range: ${key}`);
      expect(refusal({ ...ok, [key]: -0.999 })).toBe("accepted");
      expect(refusal({ ...ok, [key]: 1 })).toBe("accepted");
    }
    expect(() => parseExampleRunwayInputs({ ...ok, "A-04": 2 })).toThrow(ExampleRunwayInputError);
  });

  it("refuses a calculation that leaves the safe range instead of returning it", () => {
    const top = byId("edge-upper-bounds");
    expect(refusal(top.inputs)).toBe("accepted");
    expect(refusal({ ...top.inputs, "A-03": 1 })).toMatch(/^calculation_out_of_range: (revenue|cash)\/\d+$/);
    expect(refusal({ ...top.inputs, "A-06": 1 })).toMatch(/^calculation_out_of_range: (opex|netCashFlow|cash)\/\d+$/);
  });
});
