import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";
import evidence from "./purchase-measurement-evidence.json" with { type: "json" };
import { readMeasurementComparison } from "./purchase-measurement.ts";

const platform = new URL("../../../../../", import.meta.url);
const fixture = "evaluation/protocols/gfm28-measurement-period-fixture-v1.json";
const archive = "services/quant-engine/tests/reference_studies/purchase-allocation-2026-12-04-observed.json";
const archiveBytes = readFileSync(new URL(archive, platform));
const frozen = JSON.parse(archiveBytes);
const digest = value => bytesDigest(new TextEncoder().encode(canonical(value)));

test("the earlier allocation remains pinned and the two versioned bridges reconcile", async () => {
  assert.equal(evidence.planSha256, await bytesDigest(readFileSync(new URL(fixture, platform))));
  assert.equal(evidence.baseline.archiveSha256, await bytesDigest(archiveBytes));
  const { original, revised, signedResidualChangeMinor } = await readMeasurementComparison(evidence, frozen);
  assert.equal(original.source.releasedOn, "2026-02-12");
  assert.equal(revised.source.releasedOn, "2026-04-30");
  assert.equal(original.source.valuationDate, revised.source.valuationDate);
  assert.equal(revised.source.supersedes, original.source.allocationId);
  assert.notEqual(original.sourceSha256, revised.sourceSha256);
  assert.notEqual(original.inputSha256, revised.inputSha256);
  assert.notEqual(original.outputSha256, revised.outputSha256);
  assert.deepEqual(original.observed, frozen.cases.find(row => row.id === "reference-allocation").observed);
  const expected = JSON.parse(readFileSync(new URL(fixture, platform)));
  for (const [index, value] of [original, revised].entries()) {
    assert.equal(value.view.allocation.currency, "USD");
    for (const [key, amount] of Object.entries(expected.versions[index].expected)) {
      assert.equal(value.view.allocation[key], amount);
    }
  }
  assert.equal(signedResidualChangeMinor, "-120");
  assert.equal(revised.view.allocation.computationStatus, "bargain_review_required");
});

test("unbound or incompatible dated source revisions are refused", async () => {
  const changed = structuredClone(evidence);
  changed.versions[1].source.releasedOn = "2026-04-29";
  assert.equal(await readMeasurementComparison(changed, frozen), null);
  for (const sourcePatch of [
    { releasedOn: "2026-02-11" }, { valuationDate: "2026-01-02" }, { supersedes: "other-allocation" },
    { reportId: "other-report" }, { reportRevision: "r1" }, { fairValueMinor: "251" },
  ]) {
    const candidate = structuredClone(evidence);
    const version = candidate.versions[1];
    Object.assign(version.source, sourcePatch);
    version.sourceSha256 = await digest(version.source);
    assert.equal(await readMeasurementComparison(candidate, frozen), null, JSON.stringify(sourcePatch));
  }
  const wrongGeneration = structuredClone(frozen);
  wrongGeneration.cases.find(row => row.id === "reference-allocation").observed.goodwillMinor = "101";
  assert.equal(await readMeasurementComparison(evidence, wrongGeneration), null);
});

test("a valid content hash cannot substitute a wrong financial bridge or acquisition input", async () => {
  const changedResult = structuredClone(evidence);
  const revision = changedResult.versions[1];
  revision.observed.signedResidualMinor = "-21";
  revision.outputSha256 = await digest(revision.observed);
  assert.equal(await readMeasurementComparison(changedResult, frozen), null);
  const changedInput = structuredClone(evidence);
  const replaced = changedInput.versions[1];
  replaced.input.measurementPolicy = "other-policy";
  replaced.inputSha256 = await digest(replaced.input);
  assert.equal(await readMeasurementComparison(changedInput, frozen), null);
});

test("missing revision evidence is unavailable without replacing the retained provisional record", async () => {
  const before = canonical(evidence);
  for (const missing of [undefined, null, {}, { ...evidence, versions: [] },
    { ...evidence, versions: [evidence.versions[0]] }]) {
    assert.equal(await readMeasurementComparison(missing, frozen), null);
  }
  const noRevisedOutput = structuredClone(evidence);
  delete noRevisedOutput.versions[1].observed;
  assert.equal(await readMeasurementComparison(noRevisedOutput, frozen), null);
  assert.equal(canonical(evidence), before);
  const restored = await readMeasurementComparison(evidence, frozen);
  assert.equal(restored.original.source.allocationId, "technology-allocation-v1");
  assert.equal(restored.original.view.allocation.signedResidualMinor, "100");
  assert.equal(restored.revised.view.allocation.signedResidualMinor, "-20");
});
