import { test } from "node:test";
import assert from "node:assert/strict";
import { USE_CASES } from "./use-cases.ts";
import { findEntry } from "./inventory.ts";

test("five banking use cases map to real reviewed model identities", () => {
  const risk = USE_CASES.filter((c) => c.category === "Banking, risk & compliance");
  assert.equal(risk.length, 5);
  for (const item of risk) {
    assert.ok(item.modelSlugs.length >= 2);
    assert.ok(item.modelSlugs.every((slug) => findEntry(slug)));
    assert.ok(item.limitations.length >= 2);
  }
  const credit = risk.find((c) => c.slug === "estimate-credit-losses");
  assert.equal(findEntry(credit.modelSlugs[0]).availability, "sample");
  assert.ok(credit.limitations.some((line) => line.includes("IFRS 9")));
});

test("banking references are HTTPS sources, not arbitrary or untrusted uploads", () => {
  const risk = USE_CASES.filter((c) => c.category === "Banking, risk & compliance");
  for (const item of risk) for (const source of item.sources ?? []) {
    const url = new URL(source.url);
    assert.equal(url.protocol, "https:");
    assert.equal(url.hostname, "www.bis.org");
  }
});
