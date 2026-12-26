import { test } from "node:test";
import assert from "node:assert/strict";
import { PF_01 } from "./fixtures.ts";
import { parseFee, parseReserve, proposeRebalance, shortfallMessage, proposalId, simulateOrders } from "./paper-rebalance.ts";

const base = { fee: "10", reserve: "0", condition: "complete" };

test("10 bps PF-01 proposal: whole-share changes, fees, ending cash and drift", () => {
  const p = proposeRebalance(base);
  assert.ok(p.ok);
  assert.equal(p.currency, "USD");
  assert.equal(p.priceDate, "2026-11-30");
  assert.equal(p.startCash, 12_750);
  assert.equal(p.startTotal, 108_204);
  assert.deepEqual(p.rows.map(r => [r.symbol, r.qtyBefore, r.shares, r.qtyAfter]),
    [["VTI", 90, 2, 92], ["MSFT", 40, -2, 38], ["AAPL", 70, 0, 70], ["NVDA", 95, -18, 77], ["BND", 160, 136, 296], ["GOOGL", 60, 1, 61]]);
  for (const r of p.rows) {
    assert.ok(Number.isInteger(r.shares) && Math.abs(r.shares) <= Math.abs(r.exactShares), `${r.symbol} rounds toward zero`);
    assert.ok(Math.abs(r.exactShares - r.shares) < 1, `${r.symbol} leaves less than one share of drift`);
  }
  assert.equal(p.fees.toFixed(4), "14.1055");
  assert.equal(p.endCash.toFixed(4), "5433.9945");
  assert.ok(p.maxDrift > 0 && p.maxDrift < 0.002);
  assert.ok(Math.abs(p.rows.reduce((s, r) => s + r.weightAfter, 0) + p.cashWeightAfter - 1) < 1e-12);
});

test("ending cash + holdings + fees equals the starting value exactly (integer arithmetic, no display rounding)", () => {
  const p = proposeRebalance(base);
  assert.ok(p.ok && p.reconciliation.reconciles);
  // Prices have one decimal and the fee is integer bps: work in units of 1e-5 USD, so every term is an integer.
  const unit = (usdTenths) => BigInt(usdTenths) * 10_000n;
  const tenths = (price) => Math.round(price * 10);
  const startHoldings = PF_01.holdings.reduce((s, h) => s + unit(h.qty * tenths(h.price)), 0n);
  const start = startHoldings + unit(PF_01.cash * 10);
  const notional = p.rows.map(r => BigInt(r.shares * tenths(r.price)) * 10_000n);
  const fees = notional.reduce((s, n) => s + (n < 0n ? -n : n) * 10n / 10_000n, 0n);
  const endCash = unit(PF_01.cash * 10) - notional.reduce((s, n) => s + n, 0n) - fees;
  const endHoldings = p.rows.reduce((s, r) => s + unit(r.qtyAfter * tenths(r.price)), 0n);
  assert.equal(endCash + endHoldings + fees, start);
  assert.equal(Number(fees) / 1e5, Number(p.fees.toFixed(5)));
  assert.equal(Number(endCash) / 1e5, Number(p.endCash.toFixed(5)));
});

test("fee field: empty, 101 bps and non-numeric block with a field error; the raw input is untouched", () => {
  for (const [raw, pattern] of [["", /Enter a fee/], ["   ", /Enter a fee/], ["101", /101 basis points is above/], ["abc", /not a number/], ["-1", /not a number/]]) {
    const p = proposeRebalance({ ...base, fee: raw });
    assert.equal(p.ok, false);
    assert.equal(p.fieldErrors[0].field, "fee");
    assert.match(p.fieldErrors[0].message, pattern);
  }
  assert.deepEqual(parseFee("100"), { ok: true, bps: 100 });
  assert.deepEqual(parseFee("0"), { ok: true, bps: 0 });
  assert.deepEqual(parseFee("12.5"), { ok: true, bps: 12.5 });
});

test("insufficient cash blocks with the cash figures instead of trimming orders", () => {
  const p = proposeRebalance({ ...base, reserve: "6000" });
  assert.equal(p.ok, false);
  assert.equal(p.cashShortfall.reserve, 6000);
  assert.equal(p.cashShortfall.endCash.toFixed(2), "5433.99");
  assert.ok(proposeRebalance({ ...base, reserve: "5433" }).ok);
  assert.equal(parseReserve("").ok, false);
  assert.equal(parseReserve("5,000").ok, true);
});

test("cash to keep: commas only group digits in threes; a decimal comma is refused, never read as a larger amount", () => {
  for (const raw of ["1,5", "10,50", "50,00", "2500,50", "1,,000", "5,40,000", ",500", "5.000", "1234,567", "1 000", "-5"]) {
    const parsed = parseReserve(raw);
    assert.equal(parsed.ok, false, raw);
    assert.equal(parsed.error.field, "reserve");
    assert.match(parsed.error.message, /Use a period for decimals, and commas only to group digits in threes\.$/);
  }
  for (const [raw, usd] of [["0", 0], ["5,000", 5000], ["5000.50", 5000.5], ["1,234,567.89", 1234567.89], [" 6000 ", 6000], ["999999999", 999999999]])
    assert.deepEqual(parseReserve(raw), { ok: true, usd }, raw);
  const p = proposeRebalance({ ...base, reserve: "10,50" });
  assert.equal(p.ok, false);
  assert.deepEqual(p.fieldErrors.map(e => e.field), ["reserve"]);
  assert.equal(p.cashShortfall, undefined, "a malformed entry is not a cash shortfall");
});

test("cash to keep: an amount over the limit is refused with the limit stated", () => {
  assert.equal(parseReserve("999,999,999.99").ok, true);
  assert.match(parseReserve("1,000,000,000").error.message, /from 0 to 999,999,999\.99/);
});

test("a shortfall smaller than a cent never says an amount is below itself", () => {
  const message = (fee, reserve) => shortfallMessage(proposeRebalance({ ...base, fee, reserve }).cashShortfall);
  assert.equal(message("10", "6000"), "Ending cash would be USD 5,433.99, below the USD 6,000.00 you asked to keep.");
  assert.equal(message("25", "5412.84"), "Ending cash would be USD 5,412.8363, below the USD 5,412.8400 you asked to keep.");
  assert.equal(message("48.91", "5379.11"), "Ending cash would be USD 5,379.10999950, below the USD 5,379.11000000 you asked to keep.");
});

test("unavailable price and unsupported asset name the blocking holding and make no proposal", () => {
  const price = proposeRebalance({ ...base, condition: "price_unavailable" });
  assert.equal(price.ok, false);
  assert.deepEqual(price.holdingBlockers.map(b => [b.symbol, b.reason]), [["NVDA", "price_unavailable"]]);
  const asset = proposeRebalance({ ...base, condition: "unsupported_asset" });
  assert.equal(asset.ok, false);
  assert.deepEqual(asset.holdingBlockers.map(b => [b.symbol, b.reason]), [["BTC", "unsupported_asset"]]);
  // Blockers are reported alongside field errors, so every problem is named at once.
  const both = proposeRebalance({ fee: "101", reserve: "0", condition: "price_unavailable" });
  assert.equal(both.fieldErrors.length, 1);
  assert.equal(both.holdingBlockers.length, 1);
});

test("simulated receipt: labelled, sells first, totals match the proposal, id changes with the fee", () => {
  const p = proposeRebalance(base);
  const receipt = simulateOrders(p);
  assert.equal(receipt.label, "Simulated order receipt");
  assert.equal(receipt.receiptId, `SIM-${proposalId(p)}`);
  assert.deepEqual(receipt.orders.map(o => `${o.side} ${o.qty} ${o.symbol}`),
    ["sell 2 MSFT", "sell 18 NVDA", "buy 2 VTI", "buy 136 BND", "buy 1 GOOGL"]);
  assert.ok(receipt.orders.every(o => o.outcome === "simulated_fill"));
  assert.deepEqual(receipt.unchanged, ["AAPL"]);
  assert.ok(Math.abs(receipt.orders.reduce((s, o) => s + o.fee, 0) - p.fees) < 1e-9);
  assert.notEqual(proposalId(proposeRebalance({ ...base, fee: "11" })), proposalId(p));
  assert.equal(proposalId(proposeRebalance(base)), proposalId(p));
});

test("loading, stale and unrecognised snapshots withhold orders without mutating the request", () => {
  for (const [condition, reason] of [["prices_loading", "price_loading"], ["stale_price", "stale_price"], ["unknown", "snapshot_unavailable"]]) {
    const request = { ...base, condition };
    const before = structuredClone(request);
    const result = proposeRebalance(request);
    assert.equal(result.ok, false, condition);
    assert.equal(result.holdingBlockers[0].reason, reason);
    assert.deepEqual(request, before);
  }
});
