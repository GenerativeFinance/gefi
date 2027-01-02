// #1541: register evidence on the public list, the workspace catalogue and the workspace model page.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EvidenceChipLink } from "../../components/site/model-evidence.ts";
import { INVENTORY, filterInventory } from "../site/inventory.ts";
import { modelEvidenceFor } from "../site/model-evidence.ts";
import { definitions } from "./catalogue.ts";
import { datasetRunVersions } from "./dataset-run-selection.ts";
import { planVersionId, runwayVersionId, vcVersionId } from "./venture-round-pack.ts";
import {
  EVIDENCE_FILTERS, catalogueReturn, definitionHref, describePublicCatalogue, evidenceStateLabel, evidenceStateOf,
  filterDefinitionsByEvidence, filterPublicCatalogue, publicEvidenceState, readCatalogueFilters, workspaceAvailabilityOptions, workspaceEvidenceOptions,
} from "./model-register-filter.ts";
import { NOT_CONNECTED, VERSION_RELATIONS, registerCoverage, registerRecordFor, runPaths, runRecords } from "./model-register-record.ts";
import { RESULT_KINDS } from "./result-kind.ts";

const web = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, web), "utf8");
const register = JSON.parse(read("../../docs/financial/model-evidence-register.json"));
const rowOf = (experimentId) => register.models.find((row) => row.experimentId === experimentId);
const recordOf = (experimentId) => registerRecordFor(rowOf(experimentId).slug);
const listPage = read("src/app/(public)/explore/models/page.tsx");
const cataloguePart = read("src/components/m8/catalogue.tsx");
const detailPage = read("src/app/(workspace)/models/[slug]/page.tsx");
const recordPart = read("src/components/m8/model-register-record.tsx");

/* Public list ------------------------------------------------------------------------------------ */

test("the public list takes each card's evidence from the register, never a fixed phrase", () => {
  assert.doesNotMatch(listPage, /Not evaluated/);
  assert.match(listPage, /modelEvidenceFor\(e\.sourceSlug\)/);
  assert.match(listPage, /<EvidenceChipLink chip=\{evidence\.headline\} axis="Evidence" \/>/);
  const runway = listPage.slice(listPage.indexOf("function RunwayCard"), listPage.indexOf("function EntryCard"));
  assert.doesNotMatch(runway, /modelEvidenceFor|EvidenceChipLink/);
  const chip = (slug) => renderToStaticMarkup(createElement(EvidenceChipLink, { chip: modelEvidenceFor(slug).headline, axis: "Evidence" }));
  assert.match(chip(rowOf("GF-M64").slug), /Experiment failed/);
  assert.doesNotMatch(chip("credit-oracle"), /passed/i);
  assert.match(listPage, /e\.availability === "sample" && <span className="st out">Sample evaluation<\/span>/);
});

test("the list does not say that saved results are not connected; it prints the result-kind record", () => {
  assert.doesNotMatch(listPage, /Not connected/);
  assert.ok(RESULT_KINDS.authorized_run.rows.some(([term]) => term === "Today"));
});

test("public evidence filter: every card but the calculator has one state, and the counts come from the rows", () => {
  const all = filterPublicCatalogue({});
  assert.deepEqual(all.results, filterInventory({}).results);
  const calculator = INVENTORY.find((entry) => entry.slug === "cash-flow-runway");
  assert.equal(publicEvidenceState(calculator), null);
  assert.equal(all.evidenceCounts.reduce((sum, option) => sum + option.count, 0), INVENTORY.length - 1);
  for (const { state, label, count } of all.evidenceCounts) {
    const expected = register.models.filter((row) => row.evidenceState === state && row.slug !== calculator.sourceSlug);
    assert.equal(count, expected.length, state);
    assert.equal(label, evidenceStateLabel(state));
    assert.deepEqual(new Set(filterPublicCatalogue({ evidence: state }).results.map((entry) => entry.sourceSlug)), new Set(expected.map((row) => row.slug)));
  }
});

test("each public filter group counts with the other filters applied", () => {
  const { results, facetCounts, facetTotal, evidenceCounts, evidenceTotal } = filterPublicCatalogue({ job: "credit", availability: "spec", evidence: "no_admitted_evidence" });
  assert.equal(facetCounts.spec, results.length);
  assert.equal(facetTotal, facetCounts.spec + facetCounts.sample + facetCounts.run + facetCounts.down);
  assert.equal(evidenceCounts.find((option) => option.state === "no_admitted_evidence").count, results.length);
  assert.equal(evidenceTotal, filterInventory({ job: "credit", availability: "spec" }).results.length);
});

test("the public count line names the evidence filter beside the others", () => {
  const alone = describePublicCatalogue({ evidence: "experiment_failed" }, 1);
  assert.equal(alone.countLine, "1 of 92 models match “experiment failed”");
  assert.equal(alone.appliedLine, "Filters applied: evidence “experiment failed”.");
  assert.match(alone.remainingLine, /^The other 91 records are/);
  const both = describePublicCatalogue({ q: "option", job: "portfolio", evidence: "experiment_failed" }, 0);
  assert.equal(both.state, "empty");
  assert.equal(both.countLine, "0 of 92 models match “option · portfolio exposure · experiment failed”");
  assert.equal(both.appliedLine, "Filters applied: search “option”, job “portfolio exposure”, evidence “experiment failed”.");
  assert.equal(describePublicCatalogue({}, 92).state, "all");
  // A search is printed as typed, also when it holds the replacement patterns of String.replace.
  for (const q of ["$&", "US$$", "$'", "$`"])
    assert.equal(describePublicCatalogue({ q, evidence: "experiment_failed" }, 0).countLine, `0 of 92 models match “${q} · experiment failed”`);
});

/* Workspace catalogue ---------------------------------------------------------------------------- */

test("workspace evidence counts add up to the catalogue and match the rows", () => {
  const options = workspaceEvidenceOptions();
  assert.equal(options.reduce((sum, option) => sum + option.count, 0), definitions.length);
  for (const { value, count } of options) assert.equal(filterDefinitionsByEvidence("", "", value).length, count);
  assert.deepEqual([...EVIDENCE_FILTERS].sort(), [...new Set(register.models.map((row) => row.evidenceState))].sort());
});

test("an unknown evidence value matches nothing", () => {
  assert.equal(filterDefinitionsByEvidence("", "", "passed").length, 0);
  assert.equal(filterDefinitionsByEvidence("", "", "constructor").length, 0);
  assert.equal(filterDefinitionsByEvidence("", "", "").length, definitions.length);
  assert.match(cataloguePart, /Unknown evidence filter/);
});

test("availability counts add up to the catalogue and match the rows; an unknown value matches nothing", () => {
  const options = workspaceAvailabilityOptions();
  assert.equal(options.reduce((sum, option) => sum + option.count, 0), definitions.length);
  for (const { value, count } of options) assert.equal(filterDefinitionsByEvidence("", "", "", value).length, count);
  assert.deepEqual(filterDefinitionsByEvidence("", "", "", "calculate").map((model) => model.slug), ["startup-runway-tracker"]);
  for (const value of ["run", "constructor"]) assert.equal(filterDefinitionsByEvidence("", "", "", value).length, 0);
  assert.match(cataloguePart, /Unknown availability filter/);
});

test("the workspace search finds a model by its public name and address, in catalogue order", () => {
  const found = (query) => filterDefinitionsByEvidence(query, "", "").map((model) => model.slug);
  for (const query of ["Cash-flow & runway", "cash-flow-runway", "runway"]) assert.deepEqual(found(query), ["startup-runway-tracker"], query);
  assert.deepEqual(found("cash-flow"), ["startup-runway-tracker", "fund-cash-flow-modeler"]);
  for (const entry of INVENTORY) assert.ok(found(entry.name).includes(entry.sourceSlug), entry.name);
});

test("row links are plain without filters and carry only the active ones", () => {
  assert.equal(definitionHref("merger-model", readCatalogueFilters({})), "/models/merger-model");
  assert.equal(definitionHref("merger-model", readCatalogueFilters({ q: "a&b", evidence: "experiment_passed" })), "/models/merger-model?q=a%26b&evidence=experiment_passed");
  assert.equal(definitionHref("merger-model", readCatalogueFilters({ availability: "specification" })), "/models/merger-model?availability=specification");
});

test("the back link is built from known filters; unknown, repeated and overlong values are dropped", () => {
  const family = definitions[0].category;
  const back = catalogueReturn({ q: "cash", family, evidence: "experiment_passed", next: "https://example.com", comparison: "worked" });
  const url = new URL(back.href, "https://gefi.test");
  assert.equal(url.pathname, "/models");
  assert.deepEqual([...url.searchParams], [["q", "cash"], ["family", family], ["evidence", "experiment_passed"]]);
  assert.equal(back.kept.length, 3);
  assert.deepEqual(catalogueReturn({ availability: "recorded" }), { href: "/models?availability=recorded", kept: ["availability “Recorded results only”"] });
  assert.deepEqual(catalogueReturn({ q: ["a", "b"], family: "Nowhere", evidence: "passed", availability: "run" }), { href: "/models", kept: [] });
  assert.equal(catalogueReturn({ q: "x".repeat(121) }).href, "/models");
  assert.equal(catalogueReturn({}).href, "/models");
});

test("the catalogue keeps its first two columns and says that nothing runs from it", () => {
  const heads = [...cataloguePart.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(([, text]) => text);
  assert.deepEqual(heads, ["Model definition", "Source category", "Recorded evidence", "Declared versions", "Run from this page", "Results link opens", "Result kind"]);
  assert.match(cataloguePart, /The version and capability service is unavailable, so no specification can be started from this page\./);
  const coverage = registerCoverage();
  assert.deepEqual(coverage, {
    total: register.models.length,
    withDeclaredVersion: register.models.filter((row) => row.declaredVersions.length).length,
    withRoutedApiVersion: register.models.filter((row) => row.routedApiVersions.length).length,
    withOwner: register.models.filter((row) => row.owner !== "unassigned").length,
    withOwnerForSomeVersions: register.models.filter((row) => row.owner === "unassigned" && row.declaredVersions.some((version) => version.owner !== null)).length,
  });
});

test("the filter form is not rebuilt when a filter is applied, so its button keeps focus, and its four fields follow the page", () => {
  assert.match(cataloguePart, /<Form action="\/models"/);
  assert.deepEqual([...cataloguePart.matchAll(/<(?:input|select)\b[^>]*?\bname="(\w+)"/g)].map(match => match[1]), ["q", "availability", "family", "evidence"]);
  assert.match(cataloguePart, /<FieldsFollowPage values=\{\{ q: query, availability, family, evidence \}\} \/>/);
});

/* Workspace model page --------------------------------------------------------------------------- */

test("every catalogue slug reads its own register row", () => {
  for (const model of definitions) {
    const row = register.models.find((item) => item.slug === model.slug);
    const record = registerRecordFor(model.slug);
    assert.equal(record.loaded, true, model.slug);
    assert.equal(row.experimentId, model.experimentId, model.slug);
    assert.equal(evidenceStateOf(model.slug), row.evidenceState);
    assert.equal(record.evidence.headline.label, modelEvidenceFor(model.slug).headline.label);
    assert.equal(record.issue?.number ?? null, row.issue);
    assert.deepEqual(record.versions.map(({ version, file, sha256, relation }) => ({ version, file, sha256, relation })),
      row.declaredVersions.map(({ version, file, sha256, relation }) => ({ version, file, sha256, relation })));
    assert.deepEqual(record.routedApiVersions, row.routedApiVersions);
    for (const { file, relation } of record.versions) {
      assert.ok(existsSync(new URL(`../../services/quant-engine/declarations/${file}`, web)), file);
      assert.ok(Object.hasOwn(VERSION_RELATIONS, relation), relation);
    }
  }
});

test("a declared version never denies a result that the register holds for the model", () => {
  for (const model of definitions) {
    const { evidence, versions } = registerRecordFor(model.slug);
    if (evidence.items.some((item) => item.kind === "experiment"))
      for (const { file, meaning } of versions) assert.doesNotMatch(meaning, /admitted for this model/, file);
  }
  // GF-M49 declares one version string in two files; the second names its own experiment, so the file tells them apart.
  const cash = recordOf("GF-M49").versions;
  assert.equal(new Set(cash.map((item) => item.version)).size, 1);
  assert.equal(new Set(cash.map((item) => item.file)).size, 2);
  const schedule = cash.find((item) => item.relation === "no_registered_experiment");
  assert.equal(JSON.parse(read(`../../services/quant-engine/declarations/${schedule.file}`)).experimentId, "GF-M49-FA");
  assert.match(recordPart, /aria-label=\{`Read declaration \$\{version\.file\}`\}/);
});

test("a missing register row is not loaded and assumes nothing", () => {
  for (const record of [registerRecordFor("unknown-model-0000"), registerRecordFor("credit-oracle", null)]) {
    assert.equal(record.loaded, false);
    assert.equal(record.evidence.headline.label, "Evidence not loaded");
    assert.match(runRecords(record).missing[0], /could not be read/);
  }
});

test("the missing records are named in order, for each kind of model", () => {
  assert.equal(recordOf("GF-M84").evidence.headline.label, "Synthetic experiment passed");
  assert.deepEqual(runRecords(recordOf("GF-M84")).missing, ["No API version is routed for this model."]);
  // GF-M42 has the same evidence and is routed (#154), so nothing is missing.
  assert.deepEqual(runRecords(recordOf("GF-M42")).missing, []);
  const failed = recordOf("GF-M64");
  assert.ok(failed.evidence.pairs.length > 0);
  assert.equal(runRecords(failed).missing[0], "No passed result is recorded for this model’s own experiment. The register says: Experiment failed.");
  assert.match(runRecords(recordOf("GF-M06")).missing[0], /The register says: No admitted evidence\./);
  // A passed experiment on another version does not cover the declared one.
  const other = recordOf("GF-M85"), unmeasured = { ...other, versions: other.versions.map((version) => ({ ...version, relation: null })) };
  assert.deepEqual(runRecords(other).missing, ["No API version is routed for this model."]);
  assert.match(runRecords(unmeasured).missing[0], /did not measure any version declared here/);
  for (const row of register.models.filter((item) => !item.declaredVersions.length))
    assert.equal(runRecords(registerRecordFor(row.slug)).missing[0], "No version of this model is declared.", row.slug);
  const routed = runRecords(recordOf("GF-M32"));
  assert.deepEqual(routed.missing, []);
  assert.match(routed.routed, /cannot read whether a project may use it/);
});

test("nothing on the model page says that a model can run", () => {
  for (const model of definitions) {
    const { missing, routed } = runRecords(registerRecordFor(model.slug));
    assert.ok(missing.length || routed, model.slug);
    assert.doesNotMatch([...missing, routed ?? ""].join(" "), /runnable|can run|approved|ready/i, model.slug);
  }
  assert.match(NOT_CONNECTED, /cannot start a model/);
  assert.match(detailPage, /title="Executable version unavailable"/);
  assert.match(detailPage, /<ModelRegisterRecord record=\{record\} showReason=\{vc\} \/>/);
  assert.doesNotMatch(detailPage, /Initial experiment status/);
});

test("every routed version names the page that saves its runs, and its guide if there is one", () => {
  const paths = definitions.flatMap((model) => runPaths(registerRecordFor(model.slug)));
  const at = (href) => paths.filter(({ page }) => page.href === href).map(({ versionId }) => versionId).sort();
  assert.deepEqual(at("/venture-round-pack"), [planVersionId, runwayVersionId, vcVersionId].sort());
  assert.deepEqual(at("/workspace/datasets"), [...datasetRunVersions].sort());
  const registry = read("src/components/m8/project-model-registry.tsx"), api = read("../api/src/valuation-producer.ts");
  assert.match(registry, /detail\.version\.id === "fund-cash-model-1_0_0" && <FundCashRunner/);
  // Any other version gets a form from its contract, if the API runs it and it needs no stored dataset.
  assert.match(registry, /runsFromContract = [^;]*valuationVersion && !runwaySelected && detail\.version\.id !== "fund-cash-model-1_0_0";/);
  assert.match(registry, /\{runsFromContract && projectId && \(\s*<ModelRunPanel/);
  const declaration = (path) => { const file = new URL(`../../services/quant-engine/declarations/${path}.json`, web); return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}; };
  for (const versionId of at("/workspace/models")) {
    const entry = new RegExp(`^  "${versionId}": \\{([\\s\\S]*?)^  \\}`, "m").exec(api)?.[1];
    assert.ok(entry, `${versionId}: the API does not run it`);
    const tag = /\btag: "([^"]+)"/.exec(entry)[1], own = /\bdeclaration: "([^"]+)"/.exec(entry)?.[1] ?? tag;
    assert.notEqual(declaration(own).dataRequirement ?? declaration(`accountability/${tag}`).dataRequirement, "snapshot", `${versionId}: needs a stored dataset`);
  }
  assert.deepEqual(paths.filter(({ guide }) => guide).map(({ guide }) => guide),
    ["startup", "vc-valuation", "runway"].map((name) => `/resources/model-guides/${name}-1-0-0`));
  assert.equal(paths.length, 68);
  // A guide written for another declaration is not offered.
  const record = registerRecordFor("startup-financial-model");
  assert.equal(runPaths({ ...record, versions: record.versions.map((version) => ({ ...version, sha256: "0".repeat(64) })) })[0].guide, null);
});

test("the register stays out of the browser bundle", () => {
  for (const source of [recordPart, cataloguePart, detailPage, listPage]) assert.doesNotMatch(source, /^["']use client["']/m);
  for (const name of readdirSync(new URL("src/components", web), { recursive: true }).filter((file) => /\.tsx?$/.test(file))) {
    const source = read(`src/components/${name}`);
    if (/^["']use client["']/m.test(source)) assert.doesNotMatch(source, /model-register-(filter|record)["']/, name);
  }
});
