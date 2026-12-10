import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../../", import.meta.url);
const read = (relative) => readFileSync(new URL(relative, root), "utf8");

const leads = JSON.parse(read("src/lib/site/model-leads.json"));
const catalogue = read("src/app/(public)/explore/models/[slug]/page.tsx");
const resources = read("src/app/(public)/resources/page.tsx");
const method = read("src/app/(public)/resources/methods/credit-oracle/page.tsx");

test("Credit Oracle public summary does not claim real partner-lender training", () => {
  assert.match(leads["credit-oracle"], /research specification/i);
  assert.match(leads["credit-oracle"], /fictional sample/i);
  assert.doesNotMatch(leads["credit-oracle"], /trained on anonymised|14 partner lenders/i);
});

test("Credit Oracle research route is discoverable from the model and resources", () => {
  assert.match(catalogue, /e\.sourceSlug === "credit-oracle"/);
  assert.match(catalogue, /href="\/resources\/methods\/credit-oracle#study"/);
  assert.match(catalogue, /sample && !creditOracle/);
  assert.match(catalogue, /No confirmed model price/);
  assert.match(method, /id="study"/);
  assert.match(resources, /href="\/resources\/methods\/credit-oracle"/);
  assert.match(method, /href="\/explore\/models\/credit-oracle"/);
});

test("Credit Oracle method preserves synthetic and inconclusive evidence labels", () => {
  assert.match(method, /synthetically generated consumer/);
  assert.match(method, /ten simulated lenders/);
  assert.match(method, /9\.8%/);
  assert.match(method, /13\.8%/);
  assert.match(method, /inconclusive/);
  assert.match(method, /No working underwriting model/);
  assert.match(method, /not SHAP|not<\/b> SHAP/);
  assert.match(method, /IFRS 9/);
});
