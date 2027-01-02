import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CAUTIONS, runCautions } from "./run-cautions.ts";

const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const picks = load("../../../scripts/model-record-picks.json").models;
const declared = "../../../../../services/quant-engine/declarations/";

/** The schemas that a path of field names leads to, through references and alternatives. */
function schemasAt(root, path) {
  const open = node => {
    while (node?.$ref) node = node.$ref.split("/").slice(1).reduce((value, step) => value[step], root);
    return [node, ...[...(node.oneOf ?? []), ...(node.anyOf ?? [])].flatMap(open)];
  };
  return path.split(".").reduce((nodes, step) => nodes.flatMap(node => node.properties?.[step] ? open(node.properties[step]) : []), open(root));
}

test("every rule names a field that the version of its model returns, of a kind that can be counted", () => {
  for (const [experimentId, rules] of Object.entries(CAUTIONS)) {
    const { outputSchema } = load(declared + picks[experimentId].version.file);
    for (const [path, text] of rules) {
      const found = schemasAt(outputSchema, path);
      assert.ok(found.some(node => ["integer", "array"].includes(node.type) || node.enum?.every(Array.isArray) || node.properties?.numerator), `${experimentId} ${path}`);
      // These two lists hold at most one kind of finding, so a number would say nothing.
      assert.equal(["warnings", "documentFindings"].includes(path), !text.includes("{n}"), `${experimentId} ${path}`);
      assert.match(text, /\.$/);
    }
  }
});

test("a late exchange rate is said for the declared example of the payment router", () => {
  const { output } = load(`${declared}payment-router-1.0.0-example.json`);
  assert.equal(output.withheldQuotes.count, 1);
  assert.deepEqual(runCautions("GF-M14", output), ["Exchange rates that were quoted after the request, and so were not used: 1."]);
});

test("counts, lists and shares are given as they are, and nothing is said for none", () => {
  assert.deepEqual(runCautions("GF-M69", { staleSecurities: ["a", "b"] }), ["Companies whose last price is older than the limit: 2."]);
  assert.deepEqual(runCautions("GF-M33", { staleHoldingNavShare: { numerator: "1", denominator: "3" } }), ["Part of the portfolio value that rests on old valuations: about 33.3%."]);
  assert.deepEqual(runCautions("GF-M38", { warnings: ["stale_source_observation"] }), ["Some of the source data is older than the limit in the inputs."]);
  assert.deepEqual(runCautions("GF-M69", { staleSecurities: [] }), []);
  assert.deepEqual(runCautions("GF-M33", { staleHoldingNavShare: { numerator: "0", denominator: "1" } }), []);
  assert.deepEqual(runCautions("GF-M33", { staleHoldingNavShare: null }), []);
  assert.deepEqual(runCautions("GF-M34", { unresolvedInstrumentCount: 0 }), []);
});

test("a model without rules, a result without the field and names of built-in properties say nothing", () => {
  assert.deepEqual(runCautions("GF-M01", { warnings: ["x"] }), []);
  assert.deepEqual(runCautions("GF-M14", {}), []);
  assert.deepEqual(runCautions("constructor", { warnings: ["x"] }), []);
});
