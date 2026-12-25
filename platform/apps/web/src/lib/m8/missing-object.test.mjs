import assert from "node:assert/strict";
import test from "node:test";
import definitions from "./catalogue-definitions.json" with { type: "json" };
import { findEntry } from "../site/inventory.ts";
import { ACCESS_HREF, missingObject, missingState, suggestModels } from "./missing-object.ts";

const models = definitions.map(({ slug, name, experimentId }) => ({ slug, name, experimentId }));
const renewable = models.find(model => model.slug === "renewable-project-modeler");

test("an unknown model is named, with catalogue suggestions that exist", () => {
  const state = missingObject("/models/renewable-modeler", models);
  assert.equal(state.kind, "unknown_model");
  assert.equal(state.slug, "renewable-modeler");
  assert.equal(state.suggestions[0].slug, "renewable-project-modeler", "the model sharing most words comes first");
  assert.ok(state.suggestions.length <= 3);
  const copy = missingState(state);
  assert.equal(copy.heading, "Model not found");
  assert.equal(copy.links.at(-1).href, "/models");
  for (const link of copy.links.slice(0, -1)) assert.ok(models.some(model => link.href === `/models/${model.slug}`));
  assert.equal(missingObject("/models/zz/compare", models).kind, "unknown_model");
  assert.deepEqual(suggestModels("x-1", models), []);
});

test("a public model address offers that model first, before models that share a word with it", () => {
  const named = models.map(model => ({ ...model, publicSlug: findEntry(model.slug).slug }));
  const runway = models.find(model => model.slug === "startup-runway-tracker");
  assert.notEqual(suggestModels("cash-flow-runway", models)[0].slug, runway.slug, "shared words alone pick another model");
  for (const path of ["/models/cash-flow-runway", "/models/cash-flow-runway/results"]) {
    const copy = missingState(missingObject(path, named));
    assert.deepEqual(copy.links[0], { href: `/models/${runway.slug}`, label: `Open ${runway.name} (${runway.experimentId})` });
    assert.match(copy.detail, /^“cash-flow-runway” is the public site’s address for Startup Runway Tracker \(GF-M38\)\./);
    assert.ok(copy.links.length <= 4);
  }
});

test("a known model with a malformed version keeps the model and offers its page first", () => {
  const state = missingObject("/models/renewable-project-modeler/versions/v%201", models);
  assert.equal(state.kind, "malformed_version");
  assert.equal(state.versionId, "v 1");
  const copy = missingState(state);
  assert.equal(copy.heading, "Version identifier not recognised");
  assert.deepEqual(copy.links[0], { href: "/models/renewable-project-modeler", label: `Return to ${renewable.name}` });
});

test("a view the model does not offer is distinct from an unknown model", () => {
  const state = missingObject("/models/claim-fraud-vision/results", models);
  assert.equal(state.kind, "unoffered_view");
  assert.equal(state.view, "results");
  assert.equal(missingState(state).heading, "View not offered for this model");
});

test("other paths fall back to a workspace page state, and bad encoding does not throw", () => {
  assert.equal(missingObject("/reports/x", models).kind, "unknown_page");
  assert.equal(missingObject("/models", models).kind, "unknown_page");
  assert.equal(missingObject("/models/%E0%A4%A", models).kind, "unknown_model");
  assert.equal(missingState(missingObject("/reports/x", models)).links[0].href, "/home");
  assert.equal(missingState(missingObject("/evidence/unknown", models)).detail, "No workspace page exists at this address (/evidence/unknown).");
});

test("no state reads as an access decision or links outside the workspace", () => {
  assert.equal(ACCESS_HREF, "/workspace/access");
  for (const path of ["/models/zz", "/models/renewable-project-modeler/versions/a.b", "/models/claim-fraud-vision/results", "/x"]) {
    const copy = missingState(missingObject(path, models));
    assert.doesNotMatch(`${copy.heading} ${copy.detail}`, /denied|permission|forbidden|unauthori[sz]ed/i);
    for (const link of copy.links) assert.match(link.href, /^\/[a-z]/);
  }
});
