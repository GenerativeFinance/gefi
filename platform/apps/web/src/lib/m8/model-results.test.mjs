import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { MODELS, journeyQuery } from "./model-workspace.ts";
import {
  DEMO_CALCULATOR, MODEL_AVAILABILITY, RECORDED_REFERENCES, RESULTS_LINK, modelAvailability, persistedRunHref, recordType, resolveModelResults, resultsCoverage, resultsLinkFor,
} from "./model-results.ts";
import { STUDY_PAGES } from "./model-register-record.ts";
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

// The heading is looked up in all sources together, so this does not prove that it stands on the page of the address.
// scripts/model-results-browser-check.mjs opens each address and does.
test("every recorded address names a page and a heading that exist on this site", () => {
  const web = new URL("../../../", import.meta.url);
  const source = ["src/app", "src/components"].flatMap((folder) => readdirSync(new URL(folder, web), { recursive: true })
    .filter((file) => file.endsWith(".tsx")).map((file) => readFileSync(new URL(`${folder}/${file}`, web), "utf8"))).join("\n");
  // The supplemental studies on the evaluation evidence page build their heading id from the experiment ID.
  const composed = ["gf-m49-fa-heading", "gf-m50-sc-heading"];
  assert.match(source, /<h3 id=\{`\$\{key\}-heading`\}>\{item\.experimentId\} supplemental study/);
  for (const [slug, reference] of Object.entries(RECORDED_REFERENCES)) {
    const { pathname, hash } = new URL(reference.href, "https://gefi.test");
    const routes = [pathname, pathname.replace(`/models/${slug}`, "/models/[slug]")];
    assert.ok(routes.some((route) => ["(workspace)", "(public)"].some((group) => existsSync(new URL(`src/app/${group}${route}/page.tsx`, web)))), `${slug}: ${pathname}`);
    const heading = hash.slice(1);
    if (heading && !composed.includes(heading)) assert.ok(source.includes(`id="${heading}"`), `${slug}: ${hash}`);
    assert.match(reference.label, /^Open the recorded /, slug);
    assert.match(reference.opens, /^Recorded .+ · no run of yours$/, slug);
  }
});

test("a registered study with its own page is never behind “no results”", () => {
  const recorded = Object.values(RECORDED_REFERENCES).map((reference) => reference.href.split("#")[0]);
  for (const page of Object.values(STUDY_PAGES)) assert.ok(recorded.includes(page), page);
});

test("each definition has one availability, and only the demo calculator can be calculated", () => {
  const counts = Object.fromEntries(Object.keys(MODEL_AVAILABILITY).map((value) => [value, catalogue.filter((model) => modelAvailability(model.slug) === value).length]));
  assert.equal(counts.calculate, 1);
  assert.equal(counts.recorded, 2 + Object.keys(RECORDED_REFERENCES).length, "the sample, the recorded fixtures and every recorded reference");
  assert.equal(counts.calculate + counts.recorded + counts.specification, catalogue.length);
  assert.equal(modelAvailability("startup-runway-tracker"), "calculate");
  assert.equal(modelAvailability("fund-cash-flow-modeler"), "specification");
  const calculable = MODELS.filter((model) => model.capability === "local_fixture");
  assert.deepEqual(calculable.map((model) => model.id), [DEMO_CALCULATOR.id]);
  assert.equal(DEMO_CALCULATOR.version, calculable[0].version);
  assert.equal(DEMO_CALCULATOR.href, "/models/builder?source=demo&model=MDL-0007");
});
