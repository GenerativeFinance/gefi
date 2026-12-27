import { describe, expect, it } from "vitest";
import { Component, costPerResult, maximumUsage, quoteJob, type RateCard } from "./compute-quote";
import type { JobSpec } from "./jobs";

// Invented prices. No line describes a provider's real rate.
const now = Date.parse("2026-12-23T12:00:00Z"), evidenceDigest = "e".repeat(64);
const rate = (micros: string | null, perUnits = 1) => ({ micros, perUnits, evidenceDigest });
const card: RateCard = { schemaVersion: "gefi.compute-quote.v1", id: "synthetic-card", revision: 3, basis: "synthetic", region: "eu", currency: "USD", minorDigits: 2,
  validFrom: "2026-12-01T00:00:00Z", expiresAt: "2026-12-23T18:00:00Z",
  rates: { compute: rate("100000"), storage: rate("1", 3), transfer: rate("0"), coordination: rate("500000"), data_rights: rate("1000000"), fee: rate("499999") } };
const spec: JobSpec = { schemaVersion: "gefi.domain.v1", id: "backtest", idempotencyKey: "k", scope: { tenantId: "northwind", projectId: "p" }, runId: "r", manifestId: "a".repeat(64),
  ceilings: { cpuSeconds: 119.5, memoryBytes: 1, wallSeconds: 600, artifactBytes: 1000, gpuCount: 0, spendingMicros: "15000000" }, inputBytes: 50, maxInputBytes: 50, cpuSlots: 1, maxAttempts: 2, leaseSeconds: 60 };
const expected = { compute: "100", storage: "10", transfer: "1100", coordination: "1", data_rights: "1", fee: "1" };
const quote = (change: Partial<Parameters<typeof quoteJob>[0]> = {}) => quoteJob({ spec, specDigest: "d".repeat(64), modelVersionId: "v1", datasets: [], purpose: "backtest", card,
  cardDigest: "c".repeat(64), expected, now, validForMs: 86_400_000, ...change });

describe("compute quote", () => {
  it("prices each line, rounds the total up once and binds the exact job", () => {
    const result = quote();
    expect(maximumUsage(spec)).toEqual({ compute: "120", storage: "1000", transfer: "1100", coordination: "2", data_rights: "1", fee: "1" });
    // Worked by hand: 10,000,000 + ceil(10/3) + 0 + 500,000 + 1,000,000 + 499,999 = 12,000,003 micros, so 1,201 cents.
    expect(result.lines.map(line => line.estimatedMicros)).toEqual(["10000000", "4", "0", "500000", "1000000", "499999"]);
    expect(result.lines.map(line => line.component)).toEqual(Component.options);
    // 12,000,000 + 334 + 0 + 1,000,000 + 1,000,000 + 499,999 = 14,500,333 micros.
    expect([result.estimateMinor, result.maximumMinor, result.capMinor]).toEqual(["1201", "1451", "1500"]);
    expect(result).toMatchObject({ basis: "synthetic", specDigest: "d".repeat(64), manifestId: spec.manifestId, region: "eu", currency: "USD", ceilings: spec.ceilings,
      rateCard: { id: "synthetic-card", revision: 3, validFrom: "2026-12-01T00:00:00Z" } });
    expect(result.expiresAt).toBe("2026-12-23T18:00:00.000Z"); // The rate card ends before the quote's own period.
  });

  it.each(Component.options)("refuses an unknown %s price and accepts a proven zero", component => {
    const priced = (value: RateCard["rates"]["fee"]) => () => quote({ card: { ...card, rates: { ...card.rates, [component]: value } } });
    expect(priced(rate(null))).toThrow("rate_unavailable");
    expect(priced({ ...rate("5"), evidenceDigest: null })).toThrow("rate_unavailable");
    expect(priced(rate("0"))().lines.find(line => line.component === component)!.maximumMicros).toBe("0");
  });

  it("refuses a missing, future or expired card, real prices, and an estimate above a ceiling or the cap", () => {
    for (const change of [{ card: null }, { now: Date.parse(card.expiresAt) }, { now: Date.parse(card.validFrom) - 1 }]) expect(() => quote(change)).toThrow("rate_card_unavailable");
    expect(() => quote({ card: { ...card, basis: "provider" as "synthetic" } })).toThrow();
    expect(() => quote({ expected: { ...expected, compute: "121" } })).toThrow("estimate_exceeds_ceiling");
    const capped = (spendingMicros: string) => () => quote({ spec: { ...spec, ceilings: { ...spec.ceilings, spendingMicros } } });
    expect(capped("12010000")().capMinor).toBe("1201");
    expect(capped("12000000")).toThrow("estimate_exceeds_cap");
    for (const cap of ["0", "15000001"]) expect(capped(cap)).toThrow("cap_not_in_minor_units");
  });

  it("stays exact beyond the range of a floating-point number", () => {
    const large = quote({ card: { ...card, rates: { ...card.rates, fee: rate("9007199254740993000000") } }, spec: { ...spec, ceilings: { ...spec.ceilings, spendingMicros: "9007199254741005010000" } } });
    expect(large.estimateMinor).toBe("900719925474100451");
  });

  it("leaves the cost per result undefined without a result or with an unknown cost", () => {
    expect(costPerResult([{ accepted: false, costMinor: "940" }])).toBeNull();
    expect(costPerResult([])).toBeNull();
    expect(costPerResult([{ accepted: true, costMinor: "940" }, { accepted: false, costMinor: null }])).toBeNull();
    expect(costPerResult([{ accepted: true, costMinor: "940" }, { accepted: false, costMinor: "61" }, { accepted: true, costMinor: "0" }])).toEqual({ costMinor: "1001", results: 2 });
  });
});
