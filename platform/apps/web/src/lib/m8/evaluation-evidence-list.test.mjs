import { test } from "node:test";
import assert from "node:assert/strict";
import { filterPublishedStudies, studyFilterOptions } from "./evaluation-evidence-list.ts";

const ids = (params) => filterPublishedStudies(params).matches.map(({ id }) => id);

test("counts published studies once and filters their recorded outcomes", () => {
  assert.equal(filterPublishedStudies({}).total, 4);
  assert.deepEqual(ids({}), ["GF-M38", "ENG-28", "GF-M49-FA", "GF-M50-SC"]);
  assert.deepEqual(ids({ outcome: "passed" }), ["GF-M38", "ENG-28", "GF-M50-SC"]);
  assert.deepEqual(ids({ outcome: "failed" }), ["GF-M49-FA"]);
});

test("intersects model family, final outcome and any recorded origin year", () => {
  assert.deepEqual(studyFilterOptions.period.map(({ value }) => value), ["2025", "2026", "no-dated-origins"]);
  assert.deepEqual(ids({ period: "2025" }), ["ENG-28", "GF-M49-FA"]);
  assert.deepEqual(ids({ period: "no-dated-origins" }), ["GF-M38", "GF-M50-SC"]);
  const filters = { family: "Treasury", outcome: "failed", period: "2026" };
  const result = filterPublishedStudies(filters);
  assert.equal(result.total, 4);
  assert.deepEqual(ids(filters), ["GF-M49-FA"]);
  assert.equal(result.matches[0].originMonths[0], "2025-01");
  assert.equal(result.matches[0].originMonths.at(-1), "2026-06");
  assert.deepEqual(ids({ ...filters, period: "no-dated-origins" }), []);
});

test("invalid or duplicate URL filters do not override the recognized filters", () => {
  const result = filterPublishedStudies({ family: ["Treasury", "Venture / Growth"], outcome: "failed", period: "1790" });
  assert.equal(result.invalid, true);
  assert.deepEqual(result.filters, { family: "", outcome: "failed", period: "" });
  assert.deepEqual(result.matches.map(({ id }) => id), ["GF-M49-FA"]);
});
