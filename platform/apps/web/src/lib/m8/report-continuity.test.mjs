import { test } from "node:test";
import assert from "node:assert/strict";
import { ASM_0007_V4, runCashFlow } from "./fixtures.ts";
import { initialRuns } from "./model-workspace.ts";
import { formatUsd, latestLocalRun, summarizeRun } from "./report-continuity.ts";

const local = (id, overrides) => Object.freeze({
  ...initialRuns()[0], id, origin: "local_session", scenario: "Custom",
  periods: runCashFlow(ASM_0007_V4, overrides),
});

test("demo fixtures alone offer no local run", () => {
  assert.equal(latestLocalRun(initialRuns()), null);
});

test("the most recent local run is offered, not the first", () => {
  const runs = [...initialRuns(), local("LOCAL-RUN-a", {}), local("LOCAL-RUN-b", { "A-03": 0.03 })];
  assert.equal(latestLocalRun(runs).id, "LOCAL-RUN-b");
});

test("the 3% growth case summarizes to USD −927,715 and links to its own report", () => {
  const summary = summarizeRun(local("LOCAL-RUN-b", { "A-03": 0.03 }));
  assert.equal(formatUsd(summary.closingCash), "USD −927,715");
  assert.equal(summary.runway, 20);
  assert.equal(summary.href,"/reports?model=MDL-0007&source=demo&run=LOCAL-RUN-b&compare=RUN-2291");
});

test("positive amounts carry no sign", () => {
  assert.equal(formatUsd(1196313.4), "USD 1,196,313");
});
