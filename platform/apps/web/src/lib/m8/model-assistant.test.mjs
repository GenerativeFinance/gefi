import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPROVED_MODELS, assistantContext, DATA_CLASSES, OPERATIONS, WITHHELD } from "./model-assistant.ts";
import { buildContext, lines } from "../../../scripts/build-model-assistant-context.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const gate = read("../../../../api/src/generative/inference-gate.ts");
const block = (name) => { const start = gate.indexOf(`export const ${name} = {`); assert.ok(start > 0, name); return gate.slice(start, gate.indexOf("} as const", start)); };

test("every declared version has a name, and what it records under semantics is kept", () => {
  const models = JSON.parse(buildContext()).models;
  for (const row of Object.values(models).flat()) assert.ok(row.version, row.file);
  const dispersion = models["model-fund-cash-flow-modeler"].find((row) => row.version === "fund-cash-dispersion-1.1.0");
  for (const part of ["units", "horizon", "missingValues"]) assert.equal(dispersion[part].length, 1, part);
});
test("the committed context is what the declarations say now", () => assert.equal(read("./model-assistant-context.json"), buildContext()));
test("the page says off only while the gate approves no model, and names the same data, questions and refusals", () => {
  assert.match(gate, /export const INFERENCE_APPROVALS: readonly InferenceApproval\[\] = \[\];/, "a model is approved: change the page before this");
  assert.equal(APPROVED_MODELS, 0);
  assert.match(gate, new RegExp(`DATA_CLASSES = \\[${DATA_CLASSES.map((name) => `"${name}"`).join(", ")}\\]`));
  assert.deepEqual([...block("ASSISTANT_OPERATIONS").matchAll(/^ {2}(\w+): \{/gm)].map((match) => match[1]), Object.keys(OPERATIONS));
  assert.deepEqual([...block("WITHHELD_OPERATIONS").matchAll(/(\w+): "/g)].map((match) => match[1]), Object.keys(WITHHELD));
});
test("each model gets its own inputs, limits and results, and an undeclared model gets none", () => {
  const vc = assistantContext("model-vc-method-valuation", "vc-method-valuation"), runway = assistantContext("model-startup-runway-tracker", "startup-runway-tracker");
  assert.ok(vc.versions[0].inputs.some((input) => input.name === "exitMultiplePpm" && input.required));
  assert.ok(runway.versions[0].inputs.some((input) => input.name === "fundingScenarioId"));
  assert.match(vc.versions[0].limitations[0][1], /No forecast/);
  assert.ok(vc.evidence.items.every((item) => item.id.includes("GF-M32") || item.id.includes("vc-")));
  assert.deepEqual(assistantContext("model-none", "none"), { versions: [], evidence: assistantContext("x", "none").evidence });
  assert.equal(assistantContext("x", "none").evidence.items.length, 0);
});
test("every declared model is one the catalogue knows, so its context is reachable", () => {
  const known = new Set(JSON.parse(read("../../../../../docs/financial/model-evidence-register.json")).models.map((row) => row.definitionId));
  assert.deepEqual(Object.keys(JSON.parse(buildContext()).models).filter((id) => !known.has(id)), []);
});
test("sentences, lists and keyed objects all become readable lines", () => {
  assert.deepEqual(lines({ money: "minor units", rate: { annual: "PPM" } }), [["money", "minor units"], ["rate · annual", "PPM"]]);
  assert.deepEqual([lines("one"), lines(["a", "b"]), lines(undefined)], [[[null, "one"]], [[null, "a"], [null, "b"]], []]);
});
