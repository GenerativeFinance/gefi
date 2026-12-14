import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildYieldCurveEvidence, yieldSources } from "../../../scripts/build-yield-curve-evidence.mjs";

test("the published yield explanation copies the exact final record with tenor and horizon kept distinct", () => {
  const data = buildYieldCurveEvidence();
  const published = JSON.parse(readFileSync(new URL("./yield-curve-evidence.json", import.meta.url)));
  assert.deepEqual(published, data);
  assert.equal(data.experimentId, "GF-M04-JS");
  assert.equal(data.scope, "recorded_synthetic_study_not_selected_project_run");
  assert.equal(data.horizonMonths, 1);
  assert.deepEqual(data.scoredTenorsMonths, [12, 60, 120]);
  assert.deepEqual(data.curveAnchorMonths, [240]);
  assert.equal(data.forecastOrigins, 60);
  assert.equal(data.compounding, "continuous");
  assert.equal(data.methods[0].energyBp, 28.750678077103647);
  assert.equal(data.methods[1].energyBp, 37.86014700335908);
  assert.equal(data.methods[2].energyBp, 38.27313839648659);
});

test("a passed joint criterion does not become a claim of improved point RMSE or interval calibration", () => {
  const data = buildYieldCurveEvidence();
  assert.equal(data.status, "passed");
  assert.deepEqual(data.methods[0].pointRmseBp.map(c => c.value), [35.14043255283008, 31.042444061853978, 30.802056208420026]);
  assert.deepEqual(data.methods[1].pointRmseBp.map(c => c.value), [31.222854876943373, 26.697690287114103, 27.031463149448644]);
  for (let i = 0; i < 3; i++) assert.ok(data.methods[0].pointRmseBp[i].value > data.methods[1].pointRmseBp[i].value);
  assert.equal("interval" in data, false);
  assert.equal("coverage" in data, false);
});

test("underlying forecast and qualification links name immutable source revisions and exact bytes", () => {
  const data = buildYieldCurveEvidence();
  assert.equal(data.sources.length, 4);
  for (const source of data.sources) {
    assert.match(source.revision, /^[a-f0-9]{40}$/);
    assert.equal(source.url, `https://github.com/GenerativeFinance/gefi/blob/${source.revision}/platform/${source.path}`);
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert.ok(!source.url.includes("/main/"));
  }
  assert.notEqual(data.sources[0].revision, data.sources[2].revision);
});

test("missing or changed evidence fails the projection instead of publishing stale copied scores", () => {
  assert.throws(() => buildYieldCurveEvidence(() => { throw new Error("source_unavailable"); }), /source_unavailable/);
  assert.throws(() => buildYieldCurveEvidence(path => Buffer.from(path)), /yield_source_changed:forecastProtocol/);
  const originals = new Map(yieldSources.map(source => [source.path,
    readFileSync(new URL(`../../../../../${source.path}`, import.meta.url))]));
  assert.throws(() => buildYieldCurveEvidence(path => path.includes("final-attempt")
    ? Buffer.from('{"status":"passed"}') : originals.get(path)), /yield_source_changed:forecastRecord/);
});
