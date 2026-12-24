import { describe, expect, it } from "vitest";
import { RANGE_KINDS, SUPPRESSED, bindReading, cashTiming, comparisonOf, countRate, disagreeing, draftState, exportSource, readingText, sameNumber, sampleValue, weightedScore, type Compared, type MetricDefinition, type MetricReading } from "./result-metrics.js";

// The figures are the synthetic ones #1530 states. Runs, inputs and digests are invented.
const closing: MetricDefinition = { key: "closing_cash", revision: 3, label: "Closing cash", unit: "USD", scale: 2, rounding: "exact", range: "none", meaning: "Cash at the end of the last month" };
const reading: MetricReading = { key: "closing_cash", revision: 3, runId: "RUN-A", inputSha256: "a".repeat(64), horizon: { from: "2027-01", to: "2027-03" }, population: { count: 1, of: "synthetic company" }, value: { state: "measured", exact: "-10000.5" } };

describe("one reading on every surface", () => {
  const shown = (surface: string, changes = {}) => ({ surface, key: "closing_cash", revision: 3, runId: "RUN-A", inputSha256: "a".repeat(64), text: "−10,000.50 USD", ...changes });
  it("prints one exact text", () => {
    expect(readingText(closing, reading)).toBe("−10,000.50 USD");
    expect(readingText(closing, { ...reading, value: { state: "measured", exact: "9007199254740993.01" } })).toBe("9,007,199,254,740,993.01 USD");
    expect(readingText(closing, { ...reading, value: { state: "measured", exact: "-0.00" } })).toBe("0.00 USD");
  });
  it("finds the surface that shows another run, input, definition or figure", () => {
    const surfaces = ["summary", "chart", "table", "narrative", "export"];
    expect(disagreeing(closing, reading, surfaces.map((name) => shown(name)))).toEqual([]);
    for (const change of [{ runId: "RUN-B" }, { inputSha256: "b".repeat(64) }, { revision: 2 }, { key: "x" }, { text: "−10,001 USD" }])
      expect(disagreeing(closing, reading, [shown("summary"), shown("export", change)])).toEqual(["export"]);
  });
  it("refuses a reading without its definition, source, months or population", () => {
    const cases: [Partial<MetricReading>, string][] = [[{ revision: 2 }, "metric_definition_mismatch"], [{ runId: " " }, "metric_source_missing"], [{ inputSha256: "x" }, "metric_source_missing"], [{ horizon: { from: "2027-03", to: "2027-01" } }, "metric_horizon_invalid"],
      [{ population: { count: 0, of: "x" } }, "metric_population_missing"], [{ value: { state: "measured", exact: "1e3" } }, "metric_value_not_exact"], [{ value: { state: "measured", exact: "0.005" } }, "metric_value_finer_than_unit"]];
    for (const [change, code] of cases) expect(() => bindReading(closing, { ...reading, ...change })).toThrow(code);
  });
  it("shows a missing value with its reason, never as zero", () => {
    for (const reason of ["restricted", "not_measured", "incomplete_sample"] as const) expect(readingText(closing, { ...reading, value: { state: "missing", reason } })).toMatch(/^Unavailable\. [A-Z]/);
  });
});

describe("the issue's figures", () => {
  it("scores 42, 56 and 67 at 40, 35 and 25 percent as 53.15", () => {
    expect(weightedScore([{ value: 42, weightPercent: 40 }, { value: 56, weightPercent: 35 }, { value: 67, weightPercent: 25 }])).toBe("53.15");
    expect(() => weightedScore([{ value: 42, weightPercent: 40 }])).toThrow("score_weights_not_100");
  });
  it("keeps the 1,204 of 50,000 action rate as counts", () => {
    expect(countRate(1204, 50_000)).toEqual({ kind: "rate", count: 1204, of: 50_000 });
    for (const [count, of] of [[1, 0], [2, 1], [-1, 5], [0.5, 1]] as const) expect(() => countRate(count, of)).toThrow("rate_counts_invalid");
  });
  const path = (february: string) => cashTiming([{ month: "2027-01", minor: "1500000" }, { month: "2027-02", minor: february }, { month: "2027-03", minor: "250000" }]);
  it("keeps the first deficit, the lowest and the last cash apart", () => {
    expect(path("-1000000")).toMatchObject({ firstDeficit: { month: "2027-02", exact: "-10000.00" }, lowest: { month: "2027-02", exact: "-10000.00" }, ending: { month: "2027-03", exact: "2500.00" }, horizon: { from: "2027-01", to: "2027-03" } });
    expect(cashTiming([{ month: "2027-01", minor: "-1" }, { month: "2027-02", minor: "-2" }])).toMatchObject({ firstDeficit: { month: "2027-01" }, lowest: { month: "2027-02" } });
    expect(path("-1000000").limit).toContain("2027-01 to 2027-03");
  });
  it("counts one cent below zero as a deficit, and zero as none", () => {
    expect(path("0")).toMatchObject({ firstDeficit: null, lowest: { exact: "0.00" } });
    expect(path("-1").firstDeficit).toEqual({ month: "2027-02", minor: "-1", exact: "-0.01" });
    expect(() => cashTiming([])).toThrow("cash_path_invalid");
    expect(() => cashTiming([{ month: "2027-02", minor: "1" }, { month: "2027-01", minor: "1" }])).toThrow("cash_path_invalid");
  });
  it("withholds full-sample values at 612 of 1,000 paths, and has no way to acknowledge them into view", () => {
    expect(sampleValue({ finished: 612, planned: 1000, missingness: "unknown" }, "1")).toEqual({ state: "missing", reason: "incomplete_sample" });
    expect(sampleValue({ finished: 612, planned: 1000, missingness: "none" }, "1").state).toBe("missing");
    expect(sampleValue({ finished: 1000, planned: 1000, missingness: "unknown" }, "1").state).toBe("missing");
    expect(sampleValue({ finished: 1000, planned: 1000, missingness: "none" }, "1")).toEqual({ state: "measured", exact: "1" });
    expect(sampleValue).toHaveLength(2);
  });
  it("gives each kind of range its own words", () => expect(new Set(Object.values(RANGE_KINDS)).size).toBe(4));
});

describe("a draft beside its saved result", () => {
  const saved = { runId: "RUN-A", inputSha256: "a".repeat(64), reviewId: "REV-1", inputs: { opening: "1500", months: "24" } };
  it("keeps the saved result and its review, and is unchanged again once the values are equal", () => {
    expect(draftState(saved, { opening: "2000", months: "24" })).toMatchObject({ state: "changed", changed: ["opening"], saved });
    expect(draftState(saved, { opening: "1,500.00", months: "24" }).state).toBe("unchanged");
  });
  it("keeps text that is not a number", () => {
    expect(draftState(saved, { opening: "1,2O0", months: "24" })).toMatchObject({ state: "invalid", invalid: ["opening"], text: { opening: "1,2O0" }, saved });
    expect(["1,50", "", "1.", "--1"].map(sameNumber)).toEqual([null, null, null, null]);
    expect(["−1,500.10", "-0.0", "007"].map(sameNumber)).toEqual(["-1500.1", "0", "7"]);
    expect(["1.000", "1.0500", "0.00", "10"].map(sameNumber)).toEqual(["1", "1.05", "0", "10"]);
    // The time grows with the length, not its square: the old pattern took seconds here.
    const long = `1.${"0".repeat(200_000)}1`, start = performance.now();
    expect(sameNumber(long)).toBe(long);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it("exports history under its own run, and a draft only with a calculation of the same inputs", () => {
    const draft = draftState(saved, { opening: "2,000", months: "24" }), calculated = { ...saved, runId: "RUN-B", inputSha256: "b".repeat(64), reviewId: null, inputs: { opening: "2000", months: "24" } };
    expect(exportSource(draft, "historical", calculated)).toMatchObject({ ok: true, runId: "RUN-A" });
    expect(exportSource(draft, "draft", null)).toEqual({ ok: false, reason: "draft_not_calculated" });
    expect(exportSource(draft, "draft", saved)).toEqual({ ok: false, reason: "draft_not_calculated" });
    expect(exportSource(draft, "draft", calculated)).toMatchObject({ ok: true, runId: "RUN-B" });
    expect(exportSource(draftState(saved, { opening: "x", months: "24" }), "draft", calculated)).toEqual({ ok: false, reason: "draft_invalid" });
  });
});

describe("a comparison", () => {
  const base: Compared = { reading, inputs: { opening: "1500", months: "24" } };
  const other: Compared = { reading: { ...reading, runId: "RUN-B", inputSha256: "b".repeat(64) }, inputs: { opening: "2000", months: "24.0" } };
  const reason = (...args: Parameters<typeof comparisonOf>) => { const result = comparisonOf(...args); return result.attribution === "suppressed" ? result.reason : "shown"; };
  it("names the declared input when only that differs", () => expect(comparisonOf("opening", base, other)).toMatchObject({ base, other, attribution: "shown", input: "opening", differing: ["opening"] }));
  it("shows both runs and says how to get a matched pair otherwise", () => {
    const changed = (value: Partial<MetricReading>): Compared => ({ ...other, reading: { ...other.reading, ...value } });
    const cases: [string, Parameters<typeof comparisonOf>][] = [
      ["no_declared_difference", [null, base, other]], ["no_baseline", ["opening", null, other]], ["same_run", ["opening", base, base]], ["metric_mismatch", ["opening", base, changed({ revision: 2 })]], ["metric_mismatch", ["opening", base, changed({ key: "x" })]],
      ["horizon_mismatch", ["opening", base, changed({ horizon: { from: "2027-01", to: "2028-12" } })]], ["population_mismatch", ["opening", base, changed({ population: { count: 2, of: "synthetic company" } })]],
      ["value_missing", ["opening", base, changed({ value: { state: "missing", reason: "restricted" } })]], ["other_inputs_differ", ["opening", base, { ...other, inputs: { opening: "2000", months: "12" } }]], ["other_inputs_differ", ["opening", base, { ...other, inputs: { opening: "2000" } }]], ["other_inputs_differ", ["opening", base, { ...other, inputs: { ...other.inputs, extra: "1" } }]],
      ["declared_input_unchanged", ["opening", base, { ...other, inputs: base.inputs }]],
    ];
    for (const [expected, args] of cases) {
      expect(reason(...args)).toBe(expected);
      expect(comparisonOf(...args)).toMatchObject({ other: args[2], next: SUPPRESSED[expected as keyof typeof SUPPRESSED] });
    }
    expect(new Set(cases.map(([name]) => name)).size).toBe(Object.keys(SUPPRESSED).length);
  });
});
