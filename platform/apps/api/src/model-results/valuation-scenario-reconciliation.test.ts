import { expect, it } from "vitest";
import { scenarioDifferences } from "./valuation-scenario-reconciliation.js";

it("reports no difference only for canonically identical inputs", () => {
  expect(scenarioDifferences({ b: [1, { c: "0" }], a: null }, { a: null, b: [1, { c: "0" }] })).toEqual([]);
});

it("keeps a missing term distinct from zero in either direction", () => {
  expect(scenarioDifferences({ feeMinor: null }, { feeMinor: "0" })).toEqual([
    { path: "$.feeMinor", kind: "missing_term", historical: null, recorded: "0" }]);
  expect(scenarioDifferences({ ratePpm: 0 }, { ratePpm: null })).toEqual([
    { path: "$.ratePpm", kind: "missing_term", historical: 0, recorded: null }]);
});

it("separates absent terms from values and walks arrays by position", () => {
  expect(scenarioDifferences(
    { terms: { capMinor: "10" }, rows: [{ id: "a", amountMinor: "1" }, { id: "b", amountMinor: "2" }] },
    { terms: { floorMinor: "5" }, rows: [{ id: "a", amountMinor: "3" }] },
  )).toEqual([
    { path: "$.rows[0].amountMinor", kind: "value", historical: "1", recorded: "3" },
    { path: "$.rows[1]", kind: "absent_in_result", historical: { id: "b", amountMinor: "2" }, recorded: undefined },
    { path: "$.terms.capMinor", kind: "absent_in_result", historical: "10", recorded: undefined },
    { path: "$.terms.floorMinor", kind: "absent_in_history", historical: undefined, recorded: "5" },
  ]);
  expect(scenarioDifferences({ a: "0" }, { a: 0 })).toEqual([{ path: "$.a", kind: "value", historical: "0", recorded: 0 }]);
});
