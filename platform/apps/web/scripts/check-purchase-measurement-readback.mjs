// Read the retained synthetic receipts only. No producer or experiment executes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import evidence from "../src/lib/m8/purchase-measurement-evidence.json" with { type: "json" };
import { readMeasurementComparison } from "../src/lib/m8/purchase-measurement.ts";

const archive = JSON.parse(readFileSync(new URL("../../../services/quant-engine/tests/reference_studies/purchase-allocation-2026-12-04-observed.json", import.meta.url)));
const comparison = await readMeasurementComparison(evidence, archive);
assert.ok(comparison, "The retained comparison must be readable");
const checks = [];
const check = (label, expected, observed) => {
  assert.deepEqual(observed, expected, label);
  checks.push({ label, expected, observed, passed: true });
};

// Hand references already registered in gfm28-measurement-period-fixture-v1.json:
// r1: 100 + 50 + 20 = 170; net 100 - 20 - 10 = 70; residual 100.
// r2: 100 + 50 + 30 = 180; net 250 - 20 - 30 = 200; residual -20.
const fields = ["measurementTotalMinor", "netIdentifiableAssetsMinor", "signedResidualMinor", "goodwillMinor", "bargainAmountRequiringReviewMinor", "allocationResidualMinor"];
for (const [version, expected, releasedOn, reportRevision] of [
  [comparison.original, ["170", "70", "100", "100", "0", "0"], "2026-02-12", "r1"],
  [comparison.revised, ["180", "200", "-20", "0", "20", "0"], "2026-04-30", "r2"],
]) {
  const { source, view } = version;
  const prefix = source.allocationId;
  check(prefix + "/effective-valuation-date", "2026-01-01", source.valuationDate);
  check(prefix + "/source-release", releasedOn, source.releasedOn);
  check(prefix + "/source-version", reportRevision, source.reportRevision);
  check(prefix + "/money-context", { currency: "USD", minorDigits: 2 }, { currency: view.allocation.currency, minorDigits: view.allocation.minorDigits });
  check(prefix + "/model-version", "purchase-allocation-1.0.0", view.allocation.modelVersion);
  fields.forEach((field, index) => check(prefix + "/" + field, expected[index], view.allocation[field]));
}
check("signed-residual-change-minor", "-120", comparison.signedResidualChangeMinor);
check("supplied-input-changes-minor", ["10", "150", "20"],
  ["contingentFairValueMinor", "fairValueMinor", "deferredTaxLiabilityMinor"].map(field =>
    (BigInt(comparison.revised.source[field]) - BigInt(comparison.original.source[field])).toString()));
const missing = { ...evidence, versions: [evidence.versions[0]] };
check("missing-revised-evidence", null, await readMeasurementComparison(missing, archive));
console.log(JSON.stringify({
  scope: "public_synthetic_retained_measurement_readback_only",
  sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  node: process.version, status: "passed", checked: checks.length, checks,
  observations: { original: comparison.original, revised: comparison.revised },
  limitations: ["No accounting approval or posted adjustment", "No authorized project run or durable revision admission", "Registered experiment and original receipts unchanged"],
}, null, 2));
