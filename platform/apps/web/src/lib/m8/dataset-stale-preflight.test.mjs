import { test } from "node:test";
import assert from "node:assert/strict";
import { datasetKey, datasetPreflight } from "./data-workspace.ts";
import { catalogueMetadata, inputStatus, versionByKey } from "./dataset-versions.ts";

const rows = new Map(catalogueMetadata().map((row) => [datasetKey(row), row]));

test("superseded catalogue versions fail the separate preflight with the version /data names", () => {
  for (const [key, current] of [["DS-0102@1", "DS-0102@3"], ["DS-0102@2", "DS-0102@3"], ["DS-0111@1", "DS-0111@2"]]) {
    const row = rows.get(key);
    assert.equal(row.supersededBy, current, key);
    const preflight = datasetPreflight(row);
    assert.equal(preflight.metadataCompatible, false, key);
    assert.equal(preflight.execution, "unavailable");
    assert.equal(
      preflight.reasons[0],
      `Stale version: superseded by ${current.replace("@", " v")}; it is kept only to reproduce earlier results.`,
    );
    // Same verdict and the same current version as the /data input status.
    const status = inputStatus(versionByKey(key), "2026-12-10T00:00:00Z");
    assert.equal(status.recordedAllows, false, key);
    assert.ok(status.blockers.some((b) => b.startsWith(`Superseded by ${current.replace("@", " v")};`)), key);
  }
});

test("current versions keep their earlier preflight result", () => {
  assert.equal(rows.get("DS-0102@3").supersededBy, undefined);
  assert.equal(datasetPreflight(rows.get("DS-0102@3")).metadataCompatible, true);
  assert.deepEqual(datasetPreflight(rows.get("DS-0111@2")).reasons.filter((r) => r.startsWith("Stale")), []);
  assert.equal(datasetPreflight(rows.get("DS-0102@3"), true).metadataCompatible, false, "proof requirement still blocks");
  // Unreadable versions stay out of the catalogue rows entirely.
  assert.equal(rows.has("DS-0120@1"), false);
});
