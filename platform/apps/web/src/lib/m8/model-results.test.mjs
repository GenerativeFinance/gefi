import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { journeyQuery } from "./model-workspace.ts";
import { RECORDED_REFERENCES, RESULTS_LINK, persistedRunHref, recordType, resolveModelResults, resultsCoverage, resultsLinkFor } from "./model-results.ts";
import { purchaseReviewHref } from "./purchase-review.ts";

const catalogue = JSON.parse(readFileSync(new URL("./catalogue-definitions.json", import.meta.url), "utf8"));

test("every catalogue definition has one record type: 1 + 1 + 1 + 89 = 92", () => {
  assert.deepEqual(resultsCoverage(), { calculator: 1, sample: 1, recorded: 1, specification: 89, total: 92 });
  assert.equal(catalogue.length, 92);
  for (const model of catalogue) assert.ok(recordType(model.slug), model.slug);
});

test("an unknown slug resolves to nothing, so the route answers not found", () => {
  assert.equal(resolveModelResults("unknown-model-0000"), null);
  assert.equal(resolveModelResults(""), null);
  assert.equal(recordType("result-kinds"), null);
});

test("record types by slug", () => {
  assert.equal(resolveModelResults("fund-cash-flow-modeler").view, "specification");
  assert.equal(resolveModelResults("fund-cash-flow-modeler").definition.experimentId, "GF-M39");
  assert.equal(resolveModelResults("credit-oracle").view, "sample");
  assert.equal(resolveModelResults("renewable-project-modeler").view, "recorded");
  assert.deepEqual(RESULTS_LINK.specification.kinds, []);
  assert.deepEqual(RESULTS_LINK.calculator.kinds, ["demo_fixture", "browser_local"]);
});

test("the calculator opens a known run by an explicit builder link", () => {
  const plain = resolveModelResults("startup-runway-tracker");
  assert.equal(plain.view, "calculator");
  assert.equal(plain.run, "RUN-2291");
  assert.equal(plain.href, "/models/builder?" + journeyQuery("RUN-2291"));
  assert.equal(resolveModelResults("startup-runway-tracker", { run: "RUN-2291" }).href, "/models/builder?" + journeyQuery("RUN-2291"));
  assert.equal(resolveModelResults("startup-runway-tracker", { run: "RUN-2292", source: "demo" }).kind, "demo_fixture");
  const local = resolveModelResults("startup-runway-tracker", { run: "LOCAL-RUN-88b1fd41" });
  assert.equal(local.view, "calculator");
  assert.equal(local.kind, "browser_local");
});

test("a run the page cannot open is not resolved, and nothing is substituted", () => {
  for (const run of ["RUN-9999", "local-run-x", "RUN 2291", "<script>"]) {
    const result = resolveModelResults("startup-runway-tracker", { run });
    assert.equal(result.view, "run_unresolved", run);
    assert.equal("href" in result, false);
  }
  assert.equal(resolveModelResults("startup-runway-tracker", { run: "RUN 2291" }).run, null, "malformed IDs are not echoed");
});

test("a persisted or unknown source never resolves to a calculator link or figures", () => {
  for (const source of ["persisted", "typo", "Demo", "demo ", ""]) for (const run of ["RUN-2301", "RUN-2299", "RUN-2291", "bad id!", undefined]) {
    const result = resolveModelResults("startup-runway-tracker", { source, run });
    assert.equal(result.view, "saved_runs_unavailable", `${source} ${run}`);
    assert.equal("href" in result, false);
    assert.equal("kind" in result, false);
  }
  assert.equal(resolveModelResults("startup-runway-tracker", { source: "persisted", run: "RUN-2301" }).run, "RUN-2301");
  assert.equal(resolveModelResults("startup-runway-tracker", { source: "persisted", run: "bad id!" }).run, null);
  assert.equal(persistedRunHref("RUN-2301"), "/models/startup-runway-tracker/results?source=persisted&run=RUN-2301");
});

test("a repeated source or run parameter (passed as \"\") is invalid, never absent", () => {
  const source = resolveModelResults("startup-runway-tracker", { source: "" });
  assert.equal(source.view, "saved_runs_unavailable");
  assert.equal("kind" in source, false);
  const sourceAndRun = resolveModelResults("startup-runway-tracker", { source: "", run: "RUN-2301" });
  assert.equal(sourceAndRun.view, "saved_runs_unavailable");
  assert.equal(sourceAndRun.run, "RUN-2301");
  const run = resolveModelResults("startup-runway-tracker", { run: "" });
  assert.equal(run.view, "run_unresolved");
  assert.equal(run.run, null);
  assert.equal("href" in run, false);
});

test("definitions with recorded reference outputs do not resolve to the plain no-results answer", () => {
  assert.deepEqual(resultsCoverage(), { calculator: 1, sample: 1, recorded: 1, specification: 89, total: 92 });
  for (const slug of Object.keys(RECORDED_REFERENCES)) {
    assert.equal(recordType(slug), "specification", slug);
    const result = resolveModelResults(slug);
    assert.equal(result.view, "specification");
    assert.deepEqual(result.reference, RECORDED_REFERENCES[slug]);
    assert.notEqual(resultsLinkFor(slug).opens, RESULTS_LINK.specification.opens, slug);
  }
  assert.match(RECORDED_REFERENCES["vc-method-valuation"].href, /^\/models\/vc-method-valuation/);
  assert.equal(RECORDED_REFERENCES["purchase-price-allocation"].href, purchaseReviewHref);
  assert.equal(RECORDED_REFERENCES["fraud-graph"].href, "/models/fraud-graph/alert-history");
  const plain = resolveModelResults("fund-cash-flow-modeler");
  assert.equal(plain.reference, null);
  assert.equal(resultsLinkFor("fund-cash-flow-modeler").opens, RESULTS_LINK.specification.opens);
  assert.equal(resultsLinkFor("credit-oracle"), RESULTS_LINK.sample);
});
