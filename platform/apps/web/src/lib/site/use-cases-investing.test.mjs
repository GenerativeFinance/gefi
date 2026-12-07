import { test } from "node:test";
import assert from "node:assert/strict";
import { USE_CASES } from "./use-cases.ts";
import { findEntry } from "./inventory.ts";

test("seven investing and private-market decisions have valid model relationships", () => {
  const investing = USE_CASES.filter((item) => item.category === "Investing & private markets");
  assert.equal(investing.length, 7);
  assert.equal(new Set(investing.map((item) => item.slug)).size, 7);
  for (const item of investing) {
    assert.ok(item.modelSlugs.length >= 3, item.slug);
    assert.ok(item.modelSlugs.every((slug) => findEntry(slug)?.availability === "spec"), item.slug);
    assert.ok(item.limitations.length >= 2, item.slug);
  }
});

test("trading and performance disclosures do not imply observed performance or certified compliance", () => {
  const signals = USE_CASES.find((c) => c.slug === "screen-alternative-signals");
  assert.match(signals.limitations.join(" "), /Backtests/);
  assert.match(signals.limitations.join(" "), /no measured alpha/i);
  const reporting = USE_CASES.find((c) => c.slug === "prepare-investor-reports");
  assert.match(reporting.limitations.join(" "), /no compliance is claimed/i);
  for (const item of USE_CASES) for (const source of item.sources ?? []) {
    assert.equal(new URL(source.url).protocol, "https:");
  }
});
