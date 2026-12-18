// #1239: the shared criteria rule against hand-written, versioned vectors (criteria-vectors.v1.json), not against
// another implementation. The Python copies are held to the same file in evaluation/tests/test_criteria_vectors.py.
import { expect, it } from "vitest";
import { Criterion, evaluate, type ExperimentPlan, type ExperimentResult } from "./evidence";

type Vector = { id: string; criterion: { operator: "gte" | "lte" | "lt" | "gt" | "eq"; threshold: number };
  metric: { value: number | null; interval: [number, number] | null; unit?: string } | null; expected: "passed" | "failed" | "inconclusive" };
// The raw bytes go through JSON.parse: a bundler JSON import re-serialises the file and loses -0. @gefi/schemas is
// typechecked without Node types, so node:fs is loaded with its one used signature declared here.
const { readFileSync } = await import(/* @vite-ignore */ "node:fs" as string) as { readFileSync(path: URL, encoding: "utf8"): string };
const file = JSON.parse(readFileSync(new URL("./criteria-vectors.v1.json", import.meta.url), "utf8")) as
  { version: string; defaults: { metricId: string; unit: string }; vectors: Vector[] };

it("covers every operator, both threshold sides, intervals and metric problems", () => {
  expect(file.version).toBe("v1");
  const operators = new Set(file.vectors.map(v => v.criterion.operator));
  expect([...operators].sort()).toEqual(["eq", "gt", "gte", "lt", "lte"]);
  expect(new Set(file.vectors.map(v => v.id)).size).toBe(file.vectors.length);
  // JSON keeps the adjacent doubles and the sign of zero exactly.
  expect(file.vectors.find(v => v.id === "gte-1-point-below")!.metric!.value).toBe(1 - Number.EPSILON / 2);
  expect(file.vectors.find(v => v.id === "gt-1-point-above")!.metric!.value).toBe(1 + Number.EPSILON);
  expect(file.vectors.find(v => v.id === "lt-0-point-plus-tiny")!.metric!.value).toBe(Number.MIN_VALUE);
  expect(Object.is(file.vectors.find(v => v.id === "eq-0-point-negative-zero")!.metric!.value, -0)).toBe(true);
});

it("evaluate() matches every vector", () => {
  const mismatches = file.vectors.flatMap(v => {
    const criterion = Criterion.parse({ id: "c", metricId: file.defaults.metricId, unit: file.defaults.unit, description: v.id, ...v.criterion });
    const metrics: ExperimentResult["metrics"] = v.metric === null ? [] : [{ id: file.defaults.metricId, value: v.metric.value,
      unit: v.metric.unit ?? file.defaults.unit, denominator: null, interval: v.metric.interval }];
    const outcome = evaluate({ criteria: [criterion] } as unknown as ExperimentPlan, metrics);
    return outcome === v.expected ? [] : [`${v.id}: ${outcome} != ${v.expected}`];
  });
  expect(mismatches).toEqual([]);
  expect(file.vectors.length).toBe(94);
});
