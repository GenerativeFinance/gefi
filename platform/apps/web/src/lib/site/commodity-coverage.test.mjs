import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildCommodityCoverage, commodityCoverageSources } from "../../../scripts/build-commodity-coverage.mjs";

const published = JSON.parse(readFileSync(new URL("./commodity-coverage.json", import.meta.url)));
test("fictional holdout ports and dates retain their own origin and target-maturity roles", () => {
  const data = buildCommodityCoverage();
  assert.deepEqual(data, published);
  assert.equal(data.scope, "public_coverage_explanation_not_live_port_map_or_source_admission");
  assert.deepEqual(data.fictionalStudy.finalPorts, ["final-small", "final-large"]);
  assert.deepEqual(data.fictionalStudy.cargoClasses, ["oil"]);
  assert.deepEqual(data.fictionalStudy.finalWeekStarts, { first: "2025-01-06", last: "2025-06-16" });
  assert.deepEqual(data.fictionalStudy.finalTargetMaturityDates, { first: "2025-01-16", last: "2025-06-26" });
  assert.deepEqual(data.fictionalStudy.finalIsoWeeks, { first: "2025-W02", last: "2025-W25" });
  assert.deepEqual(data.fictionalStudy.phases.map(phase => [phase.firstWeekStart, phase.weeks, phase.ports]), [
    ["2024-01-01", 30, ["train-small", "train-large"]],
    ["2024-09-02", 12, ["dev-small", "dev-large"]],
    ["2025-01-06", 24, ["final-small", "final-large"]],
  ]);
});

test("fictional lineage cutoff clocks are separate from source edition dates and official rows", () => {
  const data = buildCommodityCoverage();
  assert.deepEqual(data.fictionalProbes.partitions.map(row => [row.loadPort, row.dischargePort, row.week]), [
    ["synthetic-load-west", "synthetic-north", "2024-W08"],
    ["synthetic-load-west", "synthetic-south", "2024-W11"],
  ]);
  assert.deepEqual(data.fictionalProbes.partitions[1].cutoffs, [
    "2024-03-18T07:59:59Z", "2024-03-18T08:00:00Z", "2024-03-19T11:59:59Z", "2024-03-19T12:00:00Z",
  ]);
  assert.deepEqual(data.fictionalProbes.sourceLabels.map(row => row.sourceId), [
    "synthetic-ais", "synthetic-customs", "synthetic-ais-roster", "synthetic-restricted-satellite",
  ]);
  assert.equal(data.noaa.cataloguePublicationDate, "2025-02-25");
  assert.deepEqual(data.noaa.observationPeriod, { from: "2024-01-01", through: "2024-12-31" });
  assert.equal(data.noaa.dictionaryUpdated, "2026-07-31");
  assert.equal(data.noaa.verifiedPortList, null);
  assert.equal(data.noaa.measuredCargoQuantity, null);
  assert.equal(data.noaa.historicalDeliveryClocks, null);
});

test("inspection-region and commodity labels stay paired with their original reporting week and edition", () => {
  const data = buildCommodityCoverage();
  assert.deepEqual(data.inspections.historical, {
    weekEnding: "2024-03-21",
    editions: [{ editionDate: "2024-03-28", availableAt: null }, { editionDate: "2024-04-04", availableAt: null }],
    categories: [{ portRegion: "Pacific Northwest", commodity: "Wheat" },
      { portRegion: "Mississippi Gulf", commodity: "Corn" }, { portRegion: "Mississippi Gulf", commodity: "Wheat" }],
  });
  assert.deepEqual(data.inspections.captured, {
    weekEnding: "2026-11-26", editionDate: "2026-12-03", availableAt: "2026-12-06T10:27:15Z",
    categories: [{ portRegion: "Pacific Northwest", commodity: "Wheat" }, { portRegion: "Mississippi Gulf", commodity: "Soybeans" }],
  });
  assert.equal(data.usdaMetadata.utcDischargeTime, null);
  assert.equal(data.usdaMetadata.stableVoyageId, null);
  assert.deepEqual(data.recordedAdmittedSourcesForEmpiricalReplay, []);
});

test("coverage explanation neither projects quantities nor changes missing-volume or source eligibility", () => {
  const data = buildCommodityCoverage();
  const forbidden = new Set(["observedQuantity", "observedBarrels", "estimate", "estimatedMissing", "actualBarrels", "samples", "scores", "coverage", "minCoverage", "policyVersion", "permittedUses"]);
  function inspect(value) {
    if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) {
      assert.ok(!forbidden.has(key), key); inspect(item);
    }
  }
  inspect(data);
  assert.equal(data.sources.length, 7);
  for (const source of data.sources) {
    assert.equal(source.url, `https://github.com/GenerativeFinance/gefi/blob/${source.revision}/platform/${source.path}`);
    assert.match(source.sha256, /^[a-f0-9]{64}$/);
    assert.ok(!source.url.includes("/main/"));
  }
});

test("missing or substituted source bytes cannot silently publish a different coverage record", () => {
  assert.throws(() => buildCommodityCoverage(() => { throw new Error("source_unavailable"); }), /source_unavailable/);
  assert.throws(() => buildCommodityCoverage(() => Buffer.from("{}")), /commodity_coverage_source_changed:studyProtocol/);
  const sources = new Map(commodityCoverageSources.map(source => [source.path,
    readFileSync(new URL(`../../../../../${source.path}`, import.meta.url))]));
  assert.throws(() => buildCommodityCoverage(path => path.includes("provider-metadata")
    ? Buffer.from('{"admittedSourcesForEmpiricalReplay":["imaginary-approved-feed"]}') : sources.get(path)),
  /commodity_coverage_source_changed:metadata/);
});
