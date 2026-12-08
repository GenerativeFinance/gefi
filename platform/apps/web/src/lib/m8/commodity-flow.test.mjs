import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { inspectCommodityFlow, selectFlowRows } from "./commodity-flow.ts";

const studyPath = new URL("./fixtures/gfm05-missing-quantity-final.json", import.meta.url);
const study = JSON.parse(readFileSync(studyPath));
const lineagePath = new URL("./fixtures/gfm05-source-vintage.json", import.meta.url);
const lineage = JSON.parse(readFileSync(lineagePath));
const one = () => ({ ...structuredClone(study), observations: [structuredClone(study.observations[0])] });

test("retained #731 48 lane-weeks keep observed and missing quantities separate", () => {
  assert.equal(createHash("sha256").update(readFileSync(studyPath)).digest("hex"), "b11da262d7a363285aead0c6e20c562d4d9047987bfb999ec58dcfe0b611bcfc");
  const before = JSON.stringify(study);
  const view = inspectCommodityFlow(study);
  assert.equal(view.rows.length, 48);
  // Independently reconciled first origin: five reports 642+179+370+340+554=2085;
  // nearest-rank 32nd of 64 archived total draws =3636, residual=1551.
  assert.deepEqual([view.rows[0].observed, view.rows[0].missing, view.rows[0].total], ["2085", "1551", "3636"]);
  assert.equal(view.rows[0].coverage, "5/8 manifests · 62.5% · sufficient");
  assert.equal(JSON.stringify(study), before);
});
test("estimates cannot increase displayed observed coverage", () => {
  const raw = one(), before = inspectCommodityFlow(raw).rows[0];
  raw.observations[0].samples.conditional = [1000000, 2000000];
  const after = inspectCommodityFlow(raw).rows[0];
  assert.equal(after.coverage, before.coverage);
  assert.equal(after.observed, before.observed);
  assert.notEqual(after.missing, before.missing);
});
test("absent periods remain absent and reset recovers the original rows", () => {
  const view = inspectCommodityFlow(study);
  assert.equal(selectFlowRows(view, "final-small", "2025-W01").length, 0);
  assert.equal(selectFlowRows(view, "final-small", "2025-W02").length, 1);
  assert.equal(selectFlowRows(view, "", "").length, 48);
});
test("true zero observed, missing and total values survive serialization", () => {
  const raw = one(), row = raw.observations[0];
  row.asOfObserved.observedQuantity = "0.000000000000";
  row.asOfObserved.estimate = "0.000000000000";
  row.samples.conditional = [0, 0, 0];
  const value = inspectCommodityFlow(JSON.parse(JSON.stringify(raw))).rows[0];
  assert.deepEqual([value.observed, value.missing, value.total], ["0", "0", "0"]);
  assert.match(value.coverage, /5\/8/);
});
test("mismatched units preserve observed cargo and withhold the barrel estimate", () => {
  const raw = one(); raw.observations[0].asOfObserved.unit = "tonnes";
  const row = inspectCommodityFlow(raw).rows[0];
  assert.equal(row.unit, "tonnes"); assert.equal(row.observed, "2085");
  assert.equal(row.missing, null); assert.equal(row.total, null);
  assert.match(row.availability, /unit differs/);
  assert.match(row.coverage, /62.5%/);
});
test("missing roster or draws are unsupported, not zero", () => {
  const raw = one(), row = raw.observations[0];
  row.knownManifestCount = null;
  row.asOfObserved.coverage = null; row.asOfObserved.coverageFlag = "coverage_unavailable";
  row.asOfObserved.estimate = null;
  const value = inspectCommodityFlow(raw).rows[0];
  assert.equal(value.observed, "2085"); assert.equal(value.missing, null);
  assert.match(value.coverage, /Unavailable/);
  const noDraws = one(); noDraws.observations[0].samples.conditional = null;
  assert.equal(inspectCommodityFlow(noDraws).rows[0].missing, null);
});
test("#826 exact snapshot keeps revision cutoffs, missing roster and denied output separate", () => {
  assert.equal(createHash("sha256").update(readFileSync(lineagePath)).digest("hex"), "16aece87e7740a00f23f0afe688b7f0b87a02e147c357c14454654e2316307ee");
  const view = inspectCommodityFlow(JSON.parse(JSON.stringify(lineage)));
  assert.equal(view.rows.length, 7);
  assert.deepEqual(view.rows.map((row) => row.observed), ["700", "940", "1040", "1040", "1240", "1240", null]);
  assert.match(view.rows[1].coverage, /2\/4 receiver segments · 50%/);
  assert.match(view.rows[4].coverage, /3\/4 receiver segments · 75%/);
  assert.match(view.rows[5].coverage, /Unavailable/);
  assert.equal(view.rows[6].coverage, "Withheld");
  assert.ok(view.rows.every((row) => row.missing === null && row.total === null));
});
test("reject contradictory coverage, duplicate cells, and impossible ISO weeks", () => {
  for (const mutate of [
    (raw) => { raw.observations[0].asOfObserved.coverage = "1"; },
    (raw) => { raw.observations.push(structuredClone(raw.observations[0])); },
    (raw) => { raw.observations[0].asOfObserved.week = "2021-W53"; },
    (raw) => { raw.observations[0].asOfObserved.week = "2025-W03"; },
    (raw) => { raw.observations[0].origin.weekStart = "2025-01-07"; },
    (raw) => { raw.observations[0].asOfObserved.observedQuantity = "NaN"; },
    (raw) => { raw.observations[0].samples.conditional = [Number.MAX_SAFE_INTEGER + 1]; },
    (raw) => { raw.observations[0].samples.conditional = [2084]; },
    (raw) => { raw.observations[0].asOfObserved.estimate = "3336"; },
  ]) { const raw = one(); mutate(raw); assert.throws(() => inspectCommodityFlow(raw)); }
});
test("reject lineage version, partition, denied-output and roster mismatch", () => {
  for (const mutate of [
    (raw) => { raw.cases[0].producer.version = "commodity-flows-1.1.0"; },
    (raw) => { raw.cases[0].partition.dischargePort = ""; },
    (raw) => { raw.cases[0].partition.week = "2024-W09"; },
    (raw) => { raw.cases[0].observed.status = "use_denied"; },
    (raw) => { raw.cases[1].coverageEvidence.visibleSegments.push("s1"); },
  ]) { const raw = structuredClone(lineage); mutate(raw); assert.throws(() => inspectCommodityFlow(raw)); }
});
test("observed decimal quantities above JavaScript safe integer remain exact", () => {
  const raw = one(), row = raw.observations[0];
  row.asOfObserved.observedQuantity = "9007199254740993.123456789012";
  row.asOfObserved.estimate = null; row.samples.conditional = null;
  assert.equal(inspectCommodityFlow(raw).rows[0].observed, "9007199254740993.123456789012");
});
