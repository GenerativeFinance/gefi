import { test } from "node:test";
import assert from "node:assert/strict";
import { filterStudies, searchParamsRecord, studyFilterOptionsFor } from "./published-study-filter.ts";
import { filterPublishedStudies, publishedStudies, studyFilterOptions } from "./evaluation-evidence-list.ts";

test("browser filtering of the URL query gives the server's result for the same query", () => {
  for (const query of ["", "run=RUN-2291&family=Treasury&outcome=failed&period=2026", "period=no-dated-origins",
    "family=&outcome=&period=", "family=Treasury&family=Venture+%2F+Growth&outcome=failed", "period=1790"]) {
    const search = new URLSearchParams(query);
    const params = Object.fromEntries([...new Set(search.keys())].map((name) => {
      const values = search.getAll(name);
      return [name, values.length === 1 ? values[0] : values];
    }));
    assert.deepEqual(filterStudies(publishedStudies, studyFilterOptions, searchParamsRecord(search)), filterPublishedStudies(params), query);
  }
});

test("a repeated filter name stays a list, so it is ignored and reported", () => {
  const record = searchParamsRecord(new URLSearchParams("family=Treasury&family=Treasury&run=RUN-2291"));
  assert.deepEqual(record, { family: ["Treasury", "Treasury"], run: "RUN-2291" });
  const result = filterStudies(publishedStudies, studyFilterOptions, record);
  assert.equal(result.invalid, true);
  assert.equal(result.filters.family, "");
  assert.equal(result.matches.length, 4);
});

test("filter options come from the studies given, with no-dated-origins only when one lacks origins", () => {
  const options = studyFilterOptionsFor([{ id: "A", family: "F", outcome: "not_run", originMonths: ["2024-03"], years: ["2024"] }]);
  assert.deepEqual(options, {
    family: [{ value: "F", label: "F" }],
    outcome: [{ value: "not_run", label: "not run" }],
    period: [{ value: "2024", label: "2024" }],
  });
});
