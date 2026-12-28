import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MODEL_GUIDES, guideHref, guideSlug, guideState, versionOfSlug } from "./model-guide-index.ts";
import { searchGuides } from "./guide-search.ts";
import { GUIDE_TEXT, guideMap, guidePassages, guideSources, valueAt } from "./model-guides.ts";
import { INVENTORY } from "./inventory.ts";

const quant = new URL("../../../../../services/quant-engine/", import.meta.url);
const read = (path) => readFileSync(new URL(path, quant));

/** Every leaf a schema accepts, as the guides write it: `cash.events[].date`. */
function leaves(schema, path = "") {
  if (schema.oneOf) return schema.oneOf.flatMap((option) => leaves(option, path));
  if (schema.properties) return Object.entries(schema.properties).flatMap(([key, value]) => leaves(value, path ? `${path}.${key}` : key));
  if (schema.items) return leaves(schema.items, `${path}[]`);
  return [path];
}

for (const { versionId, declarationSha256 } of MODEL_GUIDES) {
  const guide = GUIDE_TEXT[versionId], { declaration, account, example } = guideSources(versionId);
  const file = versionId.replaceAll("_", ".");

  test(`${versionId}: the guide is bound to the committed declaration and its accountability record`, () => {
    assert.equal(createHash("sha256").update(read(`declarations/${file}.json`)).digest("hex"), declarationSha256);
    assert.equal(declaration.producer.modelVersionId, versionId);
    assert.equal(account.declarationSha256, declarationSha256);
  });

  test(`${versionId}: every input field is explained once, and none that does not exist`, () => {
    assert.deepEqual(guide.inputs.map((field) => field.path).sort(), [...new Set(leaves(declaration.inputSchema))].sort());
    for (const field of [...guide.inputs, ...guide.outputs]) assert.ok(field.label && field.unit && field.help, field.path);
  });

  test(`${versionId}: every result is explained, checked on the recorded case`, () => {
    // These name the model or the run and are printed elsewhere on a result.
    const identity = new Set(["model", "modelVersion", "experimentStatus", "assurance", "currency", "minorDigits"]);
    const explained = guide.outputs.map((field) => field.path);
    for (const path of explained) assert.notEqual(valueAt(example.observed, path), undefined, path);
    const cash = new Set(["numericsVersion", "method", "currency", "minorDigits", "startDate", "endExclusive"]);
    for (const [key, value] of Object.entries(example.observed)) {
      if (identity.has(key) || explained.includes(key)) continue;
      assert.equal(key, "projection", `${key} has no explanation`);
      for (const inner of Object.keys(value)) if (!cash.has(inner)) assert.ok(explained.includes(`projection.${inner}`), inner);
    }
    for (const path of guide.examplePaths) assert.notEqual(valueAt(example.observed, path), undefined, path);
  });

  test(`${versionId}: every refusal code is raised by the version's own code`, () => {
    const code = [declaration.producer, ...declaration.producer.dependencies].map((part) => read(`../../${part.path}`).toString()).join("\n");
    for (const refusal of guide.refusals) assert.ok(code.includes(`"${refusal.code}"`), refusal.code);
  });
}

test("a changed declaration withholds its guide, and an unknown version never borrows one", () => {
  const [first] = MODEL_GUIDES;
  assert.equal(guideState(first.versionId, first.declarationSha256), "current");
  assert.equal(guideState(first.versionId, "0".repeat(64)), "withheld");
  assert.equal(guideState(first.versionId, null), "withheld");
  assert.equal(guideState("vc-valuation-2_0_0", first.declarationSha256), "none");
  assert.equal(guideHref("vc-valuation-2_0_0", "outputs"), "/resources/model-guides/vc-valuation-2-0-0#outputs");
  for (const { versionId } of MODEL_GUIDES) assert.equal(versionOfSlug(guideSlug(versionId)), versionId);
  for (const bad of ["vc-valuation", "../x-1-0-0", "a--b-1-0-0", "VC-1-0-0", "<b>-1-0-0"]) assert.equal(versionOfSlug(bad), null, bad);
});

test("the map covers the 92 catalogue models, each with a public page, and guides only what can run", () => {
  const rows = guideMap(), slugs = new Set(INVENTORY.map((model) => model.slug));
  assert.equal(new Set(rows.map((row) => row.catalogueId)).size, 92);
  assert.deepEqual(rows.filter((row) => !slugs.has(row.page)).map((row) => row.slug), []);
  assert.deepEqual(rows.filter((row) => row.page !== row.slug).map((row) => row.catalogueId), ["GF-M38"]);
  assert.deepEqual(rows.filter((row) => row.pageShowsAnother).map((row) => row.catalogueId), ["GF-M38"]);
  for (const row of rows) assert.ok(row.guide === "none" || row.actions === "run", row.catalogueId);
  assert.deepEqual(rows.filter((row) => row.guide === "current").map((row) => row.versionId).sort(), MODEL_GUIDES.map((guide) => guide.versionId).sort());
  // Each version shows the owner of its own record (#2324). fund-cash-model-1.0.0 has a record that names nobody.
  const owner = (versionId) => rows.find((row) => row.versionId === versionId)?.owner;
  assert.deepEqual(["startup-1_0_0", "vc-valuation-1_0_0", "runway-1_0_0"].map(owner), ["Founder", "Founder", "Founder"]);
  for (const row of rows.filter(({ catalogueId }) => catalogueId === "GF-M39")) assert.equal(row.owner, null);
  // The demo's MDL-0007 is another model: it may not appear as a version of GF-M38.
  assert.ok(!JSON.stringify(rows).includes("MDL-0007"));
});

test("a row whose version changed is withheld and leaves the search", () => {
  const changed = guideMap([{ definitionId: "model-vc-method-valuation", experimentId: "GF-M32", slug: "vc-method-valuation", name: "VC", evidenceState: "experiment_passed",
    owner: "unassigned", routedApiVersions: ["vc-valuation-1_0_0"], declaredVersions: [{ version: "vc-valuation-1.0.0", sha256: "1".repeat(64), owner: null }] }]);
  assert.equal(changed[0].guide, "withheld");
});

// Judged questions (#1533): the section a reader needs must be among the first three answers.
const JUDGED = [
  ["when does cash run out", "runway-1_0_0", "outputs", "First day with no cash"],
  ["first day below the floor", "runway-1_0_0", "outputs", "First day below the floor"],
  ["how do I enter growth 3 percent", "runway-1_0_0", "inputs", "Monthly growth of receipts"],
  ["customers pay late", "runway-1_0_0", "inputs", "Days customers take to pay"],
  ["refused because the balance is stale", "runway-1_0_0", "refusals", "Refused: STALE_INPUT"],
  ["alerts", "runway-1_0_0", "outputs", "Alerts"],
  ["net cash at exit", "vc-valuation-1_0_0", "inputs", "Net debt at exit"],
  ["what does implied pre-money mean", "vc-valuation-1_0_0", "outputs", "Implied pre-money"],
  ["ownership needed today", "vc-valuation-1_0_0", "outputs", "Ownership needed today"],
  ["DILUTION_DATE_ORDER", "vc-valuation-1_0_0", "refusals", "Refused: DILUTION_DATE_ORDER"],
  ["why whole 365 day years", "vc-valuation-1_0_0", "refusals", "Refused: WHOLE_365_DAY_YEARS_REQUIRED"],
  ["exit multiple", "vc-valuation-1_0_0", "inputs", "Exit multiple"],
  ["monthly churn", "startup-1_0_0", "inputs", "Monthly churn"],
  ["forecast error", "startup-1_0_0", "outputs", "Forecast error"],
  ["extra funding needed", "startup-1_0_0", "outputs", "Extra funding needed"],
  ["export and reproduce a run", null, "reproduce", "Export and reproduce a run"],
];
test("16 judged questions find their section in the first three answers", () => {
  const passages = guidePassages(), missed = [];
  for (const [query, version, section, title] of JUDGED) {
    const hits = searchGuides(query, passages, 3);
    if (!hits.some((hit) => hit.title === title && hit.href.endsWith(`#${section}`) && (!version || hit.href.includes(guideSlug(version))))) missed.push([query, hits.map((hit) => hit.title)]);
  }
  assert.deepEqual(missed, []);
  // "run" says nothing about what a reader wants, so it matches nothing by itself.
  assert.ok(!searchGuides("when does cash run out", passages).some((hit) => hit.title === "Export and reproduce a run"));
  assert.deepEqual(searchGuides("", passages), []);
  assert.deepEqual(searchGuides("weather tomorrow", passages), []);
});
