import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { canonical } from "@gefi/schemas/domain/common";
import worked from "../../../../../docs/financial/examples/lease-buy-worked-example.json" with { type: "json" };
import { leaseBuyCases } from "./lease-buy-cases.ts";
import { leaseBuyResultView } from "./lease-buy-result.ts";

const get = id => leaseBuyCases.find(item => item.id === id).view;

test("admitted worked output reproduces the #713 API artifact and its receipt", () => {
  // Recorded GF-M47-response.json from the synthetic API test at 40b6f7b8.
  const payload = canonical({
    runId: "ae38c1fd11c89f3a53f81ced45fb427e05b41a50c3f230b38320800659b5cf06",
    attemptId: "72f8ca77-d969-4483-8424-cd6c9cdac27d",
    manifestId: "84ffa2d8f987234c4006b6fbe87eaf42036a2f732a850de21a0e0e3a5c033b1a",
    modelVersionId: "lease-buy-1_0_0",
    output: worked.expected,
  });
  assert.equal(Buffer.byteLength(payload), 1486);
  assert.equal(createHash("sha256").update(payload).digest("hex"), "51fd93a433b81d7a2417a632893f5d4d0e8ff4a40ea53130a024e659f091883c");
  const view = leaseBuyResultView(JSON.parse(payload).output, worked.input);
  assert.equal(view.kind, "result");
  assert.deepEqual([view.lease, view.buy, view.difference, view.breakEven], ["USD 1.00", "USD 0.80", "USD 0.20", "USD 0.00"]);
  assert.equal(view.direction, "Buy has the lower present cost.");
  assert.deepEqual([view.start, view.end, view.periods, view.periodDays], ["2026-01-01", "2027-01-01", 1, 365]);
});

test("equivalent streams tie and the admitted zero residual case reverses the ranking", () => {
  const equal = get("equivalent"), base = get("positive-residual"), reversed = get("reversed");
  assert.equal(equal.kind, "result");
  assert.deepEqual([equal.lease, equal.buy, equal.difference, equal.direction],
    ["USD 1.00", "USD 1.00", "USD 0.00", "Both alternatives have the same exact present cost."]);
  assert.equal(base.kind, "result");
  assert.equal(reversed.kind, "result");
  assert.deepEqual([base.difference, base.direction], ["USD 6.31", "Buy has the lower present cost."]);
  assert.deepEqual([reversed.lease, reversed.start, reversed.end], [base.lease, base.start, base.end]);
  assert.deepEqual([reversed.residual, reversed.difference, reversed.direction],
    ["USD 0.00", "USD −13.69", "Lease has the lower present cost."]);
});

test("termination shows the fee, refund and replacement inside the unchanged horizon", () => {
  const view = get("termination");
  assert.equal(view.kind, "result");
  assert.deepEqual([view.start, view.end, view.lease, view.buy, view.breakEven],
    ["2026-01-01", "2028-12-31", "USD 88.31", "USD 92.00", "3153139/1000 USD minor units"]);
  assert.deepEqual(view.termination, {
    date: "2028-01-01", period: 2, fee: "USD 1.21", refund: "USD 13.31",
    replacements: [{ date: "2028-12-31", amount: "USD 26.62" }],
  });
});

test("a missing required residual removes the comparison and attached stale output", () => {
  const input = { ...worked.input };
  delete input.purchaseResidualMinor;
  const missing = get("missing");
  assert.equal(missing.kind, "unavailable");
  assert.match(missing.reason, /terminal purchase residual/);
  assert.deepEqual(leaseBuyResultView(worked.expected, input), missing);
  assert.equal("lease" in missing, false);
});

test("output without input context leaves the terms unavailable", () => {
  const view = leaseBuyResultView(worked.expected);
  assert.equal(view.kind, "result");
  assert.deepEqual([view.lease, view.residual, view.termination, view.termsAvailable], ["USD 1.00", null, null, false]);
  assert.equal(view.breakEven, "USD 0.00");
});

test("exact sub-minor difference controls rank when displayed totals tie", () => {
  const view = leaseBuyResultView({
    ...worked.expected,
    leasePresentCostMinor: "0", buyPresentCostMinor: "0",
    leasePresentCostExactMinor: { numerator: "1", denominator: "2" },
    buyPresentCostExactMinor: { numerator: "0", denominator: "1" },
    leaseMinusBuyExactMinor: { numerator: "1", denominator: "2" },
  }, worked.input);
  assert.equal(view.kind, "result");
  assert.deepEqual([view.lease, view.buy, view.difference, view.direction],
    ["USD 0.00", "USD 0.00", "1/2 USD minor units", "Buy has the lower present cost."]);
});

test("rejects mismatched money, horizon, ranking and invented accounting", () => {
  assert.equal(leaseBuyResultView(worked.expected, { ...worked.input, currency: "CHF" }).kind, "unavailable");
  assert.equal(leaseBuyResultView(worked.expected, {
    ...worked.input, periods: [{ ...worked.input.periods[0], date: "2027-01-02" }],
  }).kind, "unavailable");
  assert.equal(leaseBuyResultView({ ...worked.expected, lowerPresentCost: "lease" }, worked.input).kind, "unavailable");
  assert.equal(leaseBuyResultView({ ...worked.expected, accounting: { status: "reconciled" } }, worked.input).kind, "unavailable");
});
