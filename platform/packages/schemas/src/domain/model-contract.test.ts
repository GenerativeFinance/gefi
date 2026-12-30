import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inputPlace, modelContract, refusalNote, refusedPlace, resultSeries, type ModelContract } from "./model-contract.js";

const quant = new URL("../../../../services/quant-engine/", import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, quant), "utf8"));
const declaration = (tag: string) => json(`declarations/${tag}.json`);
const observed = (study: string, id: string) => json(`tests/reference_studies/${study}-2026-12-04-observed.json`).cases
  .find((entry: { id: string }) => entry.id === id).observed;
const tags = readdirSync(new URL("declarations/", quant)).filter(name => name.endsWith(".json") && !name.endsWith("-example.json"))
  .map(name => name.slice(0, -5)).sort();
const table = (contract: ModelContract, path: string) => contract.result.tables.find(entry => entry.path === path)!;

type Seen = { path: string; row: Record<string, unknown> };
/** Every list of objects in a stored result, with its path, found without the schema. */
function storedRows(value: unknown, path = ""): Seen[] {
  if (Array.isArray(value)) {
    return value.flatMap(item => typeof item === "object" && item !== null && !Array.isArray(item)
      ? [{ path: `${path}[]`, row: item as Record<string, unknown> }, ...storedRows(item, `${path}[]`)] : storedRows(item, `${path}[]`));
  }
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([name, child]) => storedRows(child, path ? `${path}.${name}` : name));
}

describe("model contract", () => {
  it("reads every published declaration without inventing what it does not state", () => {
    expect(tags.length).toBeGreaterThan(100);
    for (const tag of tags) {
      const source = declaration(tag), contract = modelContract(source);
      expect(contract.modelDefinitionId, tag).toBe(source.modelDefinitionId);
      expect(contract.inputSchema, tag).toEqual(source.inputSchema);
      expect(contract.validation.requiredFields, tag).toEqual(source.inputSchema.required ?? []);
      if (source.dataRequirement === undefined) expect(contract.dataRequirement, tag).toBe("undeclared");
      if (source.errors === undefined) expect(contract.validation.refusalCodes, tag).toBeNull();
      for (const { path, axis, fields } of contract.result.tables) {
        expect(path, tag).toMatch(/\[\]$/);
        if (axis) expect(fields.map(field => field.name), `${tag} ${path}`).toContain(axis.field);
      }
    }
  });

  it("names the refused place in the words of the schema only, never in those of the input", () => {
    const row = { type: "object", properties: { revenueMinor: { type: "string" }, id: { type: "string" } } };
    const schema = { type: "object", properties: { periods: { type: "array", items: { $ref: "#/$defs/row" } }, kind: { enum: ["secret"], const: { hidden: 1 } },
      weights: { type: "object", patternProperties: { "^[a-z]+$": { type: "object", properties: { share: {} } } } }, either: { anyOf: [{ type: "null" }, { properties: { rate: {} } }] } }, $defs: { row } };
    for (const [named, place] of [["periods", "periods"], ["periods.2.revenueMinor", "periods.2.revenueMinor"], ["periods[2].revenueMinor", "periods.2.revenueMinor"],
      ["revenueMinor", "revenueMinor"], ["weights.acme.share", "weights"], ["either.rate", "either.rate"], ["period.revenueMinor", "revenueMinor"], ["periods.2.Acme Ltd", "periods.2"]]) {
      expect(inputPlace(schema, named), named).toBe(place);
    }
    for (const named of ["Acme Ltd", "", "3", "secret", "hidden", "row", "^[a-z]+$", "toString", "__proto__", "acme.ltd", undefined, null, 5, ["periods"]]) expect(inputPlace(schema, named), String(named)).toBeNull();
    expect(inputPlace(null, "periods")).toBeNull();
  });

  it("reads the refused place back from the line that a run stores", () => {
    expect(refusedPlace(["Caller-supplied inputs only.", refusalNote("periods.2.revenueMinor")])).toBe("periods.2.revenueMinor");
    expect(refusedPlace(["Caller-supplied inputs only."])).toBeNull();
    expect(refusedPlace([])).toBeNull();
  });

  it("finds every table of the published worked examples and draws every row of the ones with an axis", () => {
    let drawn = 0;
    for (const tag of tags) {
      let output: unknown;
      try { output = json(`declarations/${tag}-example.json`).output; } catch { continue; }
      const contract = modelContract(declaration(tag));
      const known = new Map(contract.result.tables.map(entry => [entry.path, entry]));
      const rows = storedRows(output).filter(({ row }) => !("numerator" in row && "denominator" in row));
      // A few results use free-form keys, which no schema path names; those stay out of the contract.
      for (const entry of known.values()) {
        const own = rows.filter(({ path }) => path === entry.path);
        const series = resultSeries(entry, output);
        for (const field of new Set(series.map(item => item.field))) {
          const points = series.filter(item => item.field === field).flatMap(item => item.points);
          expect(points.length, `${tag} ${entry.path} ${field}`).toBe(own.length);
          drawn += points.length;
          points.forEach((point, index) => {
            const { row } = own[index]!, [group, inner] = field.split(".") as [string, string?];
            const stored = inner === undefined ? row[group] : (row[group] as Record<string, unknown> | null | undefined)?.[inner];
            if (typeof stored === "string" && /^-?\d+$/.test(stored) || typeof stored === "number") expect(point.exact).toBe(String(stored));
            if (stored === null || stored === undefined) expect(point).toMatchObject({ exact: null, plot: null });
          });
        }
      }
    }
    expect(drawn).toBeGreaterThan(500);
  });

  it("states the inputs, refusals and results of a served model", () => {
    const contract = modelContract(declaration("spin-off-1.0.0"));
    expect(contract).toMatchObject({ contractVersion: "gefi.model-contract.v1", modelVersionId: "spin-off-1_0_0",
      modelDefinitionId: "model-spin-off-model", experimentId: "GF-M25", dataRequirement: "undeclared" });
    expect(contract.validation.unknownFieldsRefused).toBe(true);
    expect(contract.validation.refusalCodes).toEqual(expect.arrayContaining(["MISSING_POOL_OUTCOME", "INVALID_CURRENCY"]));
    expect(table(contract, "historicalAllocations[]").axis).toBeNull();
    expect(table(contract, "periods[]").axis).toEqual({ field: "endExclusive", kind: "date" });
    expect(modelContract(declaration("runway-1.0.0"), "none").dataRequirement).toBe("none");
  });

  it("gives chart values that equal the recorded reference results", () => {
    // spin-off reference case: one period to 1 January 2027, parent closing cash 245 minor units.
    const spin = observed("spin-off", json("tests/reference_studies/spin-off-2026-12-04-observed.json").cases[0].id);
    const parent = resultSeries(table(modelContract(declaration("spin-off-1.0.0")), "periods[]"), spin).find(item => item.field === "parentClosingCashMinor");
    expect(parent).toEqual({ group: "", field: "parentClosingCashMinor", unit: "currency_minor", points: [{ x: "2027-01-01", exact: "245", plot: 245 }] });
    // vc-valuation: two rounds leave 4/5 and then 3/5 of the stake. The exact ratio is kept beside the drawn number.
    const vc = observed("vc-valuation", "reference-two-round-dilution");
    expect(resultSeries(table(modelContract(declaration("vc-valuation-1.0.0")), "dilutionPath[]"), vc)).toEqual([{ group: "", field: "retention", unit: null,
      points: [{ x: "2027-01-01", exact: "4/5", plot: 0.8 }, { x: "2028-01-01", exact: "3/5", plot: 0.6 }] }]);
  });

  it("keeps an open-ended row with no position on the axis", () => {
    const irrbb = observed("irrbb", "reference-parallel-shocks");
    const gap = resultSeries(table(modelContract(declaration("irrbb-1.0.0")), "repricingGap[]"), irrbb).find(item => item.field === "gapMinor")!;
    expect(gap.points.map(point => [point.x, point.exact])).toEqual([[1, "100000"], [2, "-240000"], [null, "840000"]]);
  });

  it("does not draw separate items as a line, and keeps separate parents apart", () => {
    const fund = modelContract(declaration("fund-cash-model-1.0.0"));
    // Several investments can fall in one period: they are items, not points of one line.
    expect(table(fund, "investmentDetails[]").axis).toBeNull();
    const recap = modelContract(declaration("recapitalization-1.0.0"));
    expect(table(recap, "debtSchedule.periods[].cashEvents[]").axis).toBeNull();
    // A field that some branches fix at "0" is still an amount.
    expect(recap.result.summary.find(field => field.name === "fundingGapMinor")).toEqual({ name: "fundingGapMinor", kind: "integer", unit: "currency_minor" });
    const nested = { path: "scenarios[].rows[]", axis: { field: "date", kind: "date" as const }, fields: [{ name: "cashMinor", kind: "integer" as const, unit: null }] };
    expect(resultSeries(nested, { scenarios: [{ rows: [{ date: "2026-01-01", cashMinor: "1" }] }, { rows: [{ date: "2026-01-01", cashMinor: "2" }] }] })
      .map(item => [item.group, item.points[0]!.exact])).toEqual([["scenarios[0]", "1"], ["scenarios[1]", "2"]]);
  });

  it("names an axis only when every kind of row has it", () => {
    const row = (properties: Record<string, unknown>) => ({ type: "object", properties: { ...properties, cashMinor: { type: "string", pattern: "^[0-9]+$" } } });
    const date = { type: "string", format: "date" };
    const tableOf = (...rows: unknown[]) => modelContract({ modelDefinitionId: "model-x", experimentId: "GF-M01", version: "x-1.0.0", inputSchema: {},
      outputSchema: { type: "object", properties: { rows: { type: "array", items: { oneOf: rows } } } } }).result.tables[0]!;
    expect(tableOf(row({ date }), row({ date })).axis).toEqual({ field: "date", kind: "date" });
    expect(tableOf(row({ date }), row({})).axis).toBeNull();
  });

  it("never turns a missing value into zero, and keeps digits that a drawn number loses", () => {
    const rows = { path: "rows[]", axis: { field: "date", kind: "date" as const }, fields: [{ name: "v", kind: "integer" as const, unit: null }] };
    const values = [null, undefined, "", "n/a", { numerator: "1", denominator: "0" }, "9007199254740993"];
    const [series] = resultSeries(rows, { rows: values.map(v => ({ date: "2026-01-01", v })) });
    expect(series!.points.map(point => point.exact)).toEqual([null, null, null, null, null, "9007199254740993"]);
    expect(series!.points.slice(0, 5).every(point => point.plot === null)).toBe(true);
  });

  it("reads a ratio that is sent with its rounded number, and a value inside a group of a row", () => {
    const merger = modelContract(declaration("merger-arbitrage-spread-1.0.0"));
    expect(table(merger, "scenarios[]").fields.find(field => field.name === "breakevenCompletionLevel")?.kind).toBe("fraction");
    const rows = { path: "rows[]", axis: { field: "date", kind: "date" as const }, fields: [{ name: "pnl.total", kind: "fraction" as const, unit: null }] };
    const half = { exact: { numerator: "1", denominator: "2" }, value: 0.5 };
    expect(resultSeries(rows, { rows: [{ date: "2026-01-01", pnl: { total: half } }, { date: "2026-01-02", pnl: null }] })[0]!.points)
      .toEqual([{ x: "2026-01-01", exact: "1/2", plot: 0.5 }, { x: "2026-01-02", exact: null, plot: null }]);
  });

  it("lists the values inside a group of a row, with their unit", () => {
    const periods = table(modelContract(declaration("liquidity-stress-1.0.0")), "periods[]");
    expect(periods.fields.find(field => field.name === "free.closingMinor")).toEqual({ name: "free.closingMinor", kind: "integer", unit: "currency_minor" });
    expect(periods.fields.some(field => field.name === "free" || field.name.startsWith("contractualCoverageRatio."))).toBe(false);
    const study = json("tests/reference_studies/liquidity-2026-12-03-observed.json");
    const free = resultSeries(periods, study.cases[0].observed).find(series => series.field === "free.closingMinor")!;
    expect(free.points.map(point => point.exact)).toEqual(["100", "70", "10", "10"]);
    const spread = table(modelContract(declaration("fund-cash-dispersion-1.1.0")), "periodDispersion.periods[]").fields;
    expect(["calledMinor.min", "calledMinor.mean", "calledMinor.nonzeroCount"].map(name => spread.find(field => field.name === name)?.unit)).toEqual(["currency_minor", "currency_minor", null]);
  });

  it("refuses something that is not a declaration", () => {
    for (const bad of [null, [], {}, { inputSchema: {}, outputSchema: {} }]) expect(() => modelContract(bad)).toThrow("model_declaration_invalid");
  });
});
