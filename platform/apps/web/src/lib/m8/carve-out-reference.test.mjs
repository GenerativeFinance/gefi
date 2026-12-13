import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readCarveOutCase } from "./carve-out-reference.ts";
import expiry from "./carve-out-expiry-case.json" with { type: "json" };

test("carve-out keeps source segment, allocation, standalone and stranded amounts separate", () => {
  const baseline = readCarveOutCase();
  const usage = readCarveOutCase("usage-allocation");
  assert.equal(baseline.result.modelVersion, "carve-out-1.0.0");
  assert.deepEqual([baseline.result.currency, baseline.result.minorDigits], ["USD", 2]);
  assert.deepEqual(baseline.column.reportedHistory, {
    revenueMinor: "400", directCostMinor: "200", directContributionMinor: "200",
  });
  assert.deepEqual(baseline.allocations.map((pool) => [pool.id, pool.basis, pool.pool.costMinor,
    pool.parentAllocatedMinor, pool.spinAllocatedMinor]), [["it", "revenue", "100", "60", "40"]]);
  assert.deepEqual(baseline.column.allocatedHistory, {
    allocatedSharedCostMinor: "40", allocatedContributionMinor: "160",
  });
  assert.deepEqual(usage.column.reportedHistory, baseline.column.reportedHistory);
  assert.equal(usage.column.allocatedHistory.allocatedContributionMinor, "125");
  assert.deepEqual(usage.column.standaloneForecast, baseline.column.standaloneForecast);
  const [forecast] = baseline.periods;
  assert.deepEqual([forecast.terms.spinNewCostMinor, forecast.terms.spinOneTimeCostMinor,
    forecast.terms.poolOutcomes[0].spinCostMinor, forecast.result.parentStrandedCostMinor,
    forecast.operatingCashMinor, forecast.transitionFeeMinor], ["30", "15", "20", "10", "115", "20"]);
  assert.deepEqual(baseline.result.unresolvedDependencyIds, ["erp"]);
});

test("carve-out preserves an unmapped diagnostic without presenting zero financial columns", () => {
  const blocked = readCarveOutCase("unmapped-line-blocks");
  assert.equal(blocked.result.computationStatus, "blocked_unmapped_ledger");
  assert.deepEqual(blocked.result.unmappedLedgerIds, ["unknown"]);
  assert.deepEqual(blocked.result.unresolvedDependencyIds, ["erp"]);
  assert.equal(blocked.column, null);
  assert.equal(blocked.separation, null);
  assert.equal(blocked.periods, undefined);
  assert.equal(readCarveOutCase(["reference-ledger", "unmapped-line-blocks"]), undefined);
  assert.equal(readCarveOutCase("missing"), undefined);
});

test("a term expired at the forecast start retains the recorded zero fee and separate diligence", () => {
  const archivedStudy = readFileSync(new URL(
    "../../../../../services/quant-engine/tests/reference_studies/carve-out-2026-12-04-observed.json",
    import.meta.url,
  ));
  assert.equal(createHash("sha256").update(archivedStudy).digest("hex"), expiry.sourceStudySha256);
  const reference = readCarveOutCase(expiry.sourceCase);
  const expired = readCarveOutCase(expiry.id);
  const [period] = expired.periods;
  assert.equal(expired.workedReplay, true);
  assert.deepEqual(expired.input, {
    ...reference.input, separation: { ...reference.terms, ...expiry.change },
  });
  assert.equal(expired.terms.transitionEndExclusive, period.terms.startDate);
  assert.equal(period.transition, "Expired");
  assert.deepEqual({
    transitionFeeMinor: period.transitionFeeMinor,
    operatingCashMinor: period.operatingCashMinor,
    closingCashMinor: period.closingCashMinor,
    parentStrandedCostMinor: period.result.parentStrandedCostMinor,
    directContributionMinor: expired.column.reportedHistory.directContributionMinor,
    allocatedContributionMinor: expired.column.allocatedHistory.allocatedContributionMinor,
    unresolvedDependencyIds: expired.result.unresolvedDependencyIds,
  }, expiry.expected);
  assert.equal(expired.result.experimentStatus, "not_run");
});
