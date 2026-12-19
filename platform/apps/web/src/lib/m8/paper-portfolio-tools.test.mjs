import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXAMPLE_WATCHLIST, addToWatchlist, applyOverride, currentDrift, formatPp, matchesWatch, parseBand, parseChange, previewWithBand,
  recalcId, removeFromWatchlist, sleeveWeights, undoRemove, watchCounts, watchRow,
} from "./paper-portfolio-tools.ts";
import { proposeRebalance, proposalId } from "./paper-rebalance.ts";
import { driftTableRows, overrideTableRows, recalcSummary } from "./paper-portfolio-tools.ts";
import { readFileSync } from "node:fs";

const board = JSON.parse(readFileSync(new URL("./paper-portfolio-board.json", import.meta.url), "utf8"));
const stateRows = (screen, key) => (key ? board.screens[screen].states.find(s => s.key === key).rows : null) ?? board.screens[screen].rows;

test("drift before any trade: BND −9.19 pp, cash +6.78 pp, 20.16 pp in total, drifts sum to zero", () => {
  const d = currentDrift();
  assert.deepEqual(d.rows.map(r => formatPp(r.drift)), ["−0.65", "+0.90", "−0.03", "+2.40", "−9.19", "−0.21"]);
  assert.equal(formatPp(d.cash.drift), "+6.78");
  assert.equal((d.totalAbsDrift * 100).toFixed(2), "20.16");
  const sum = d.rows.reduce((s, r) => s + r.drift, 0) + d.cash.drift;
  assert.ok(Math.abs(sum) < 1e-12);
});

test("formatPp uses a true minus and never prints −0.00", () => {
  assert.equal(formatPp(-0.00001), "0.00");
  assert.equal(formatPp(0.0305), "+3.05");
  assert.equal(formatPp(-0.0984), "−9.84");
});

test("full proposal through recalculate keeps the accepted figures (fees 14.1055, cash 5,433.9945, drift 0.36)", () => {
  const r = previewWithBand({ fee: "10", reserve: "0", band: "0" });
  assert.ok(r.ok);
  assert.equal(r.fees.toFixed(4), "14.1055");
  assert.equal(r.endCash.toFixed(4), "5433.9945");
  assert.equal((r.totalAbsDrift * 100).toFixed(2), "0.36");
  assert.equal(r.orders, 5);
  assert.ok(r.reconciliation.reconciles);
});

test("threshold 1.00 pp: only NVDA and BND trade, fees 12.4832, residual drift 1.90", () => {
  const r = previewWithBand({ fee: "10", reserve: "0", band: "1" });
  assert.ok(r.ok);
  assert.deepEqual(r.rows.filter(x => x.change !== 0).map(x => x.symbol), ["NVDA", "BND"]);
  assert.deepEqual(r.rows.filter(x => x.source === "Left alone").map(x => x.symbol), ["VTI", "MSFT", "AAPL", "GOOGL"]);
  assert.equal(r.fees.toFixed(4), "12.4832");
  assert.equal((r.totalAbsDrift * 100).toFixed(2), "1.90");
  assert.ok(r.reconciliation.reconciles);
});

test("threshold and fee validation name the field and make no preview", () => {
  assert.equal(parseBand("20.01").ok, false);
  assert.equal(parseBand("0.5").ok, true);
  const fee = previewWithBand({ fee: "101", reserve: "0", band: "0" });
  assert.equal(fee.ok, false);
  assert.equal(fee.field, "fee");
  assert.match(fee.message, /101 basis points is above the 100 basis-point maximum/);
  const band = previewWithBand({ fee: "10", reserve: "0", band: "21" });
  assert.equal(band.field, "band");
  const short = previewWithBand({ fee: "10", reserve: "6000", band: "0" });
  assert.equal(short.ok, false);
  assert.equal(short.reason, "reserve");
  assert.equal((short.reserve - short.endCash).toFixed(4), "566.0055");
});

test("manual override keeps NVDA: cash 2,894.9361, fees 11.5639, NVDA +2.40 pp, cash −2.32 pp, new proposal ID", () => {
  const r = applyOverride({ symbol: "NVDA", change: "0", reason: "Keep NVDA until the next review of the momentum sleeve" });
  assert.ok(r.ok);
  assert.equal(r.endCash.toFixed(4), "2894.9361");
  assert.equal(r.fees.toFixed(4), "11.5639");
  assert.equal((r.endHoldings + r.endCash).toFixed(4), "108192.4361");
  assert.equal(formatPp(r.rows.find(x => x.symbol === "NVDA").drift), "+2.40");
  assert.equal(formatPp(r.cashDrift), "−2.32");
  assert.equal((r.totalAbsDrift * 100).toFixed(2), "5.01");
  assert.equal(r.rows.find(x => x.symbol === "NVDA").source, "Manual override");
  assert.equal(r.orders, 4);
  const base = proposeRebalance({ fee: "10", reserve: "0", condition: "complete" });
  assert.notEqual(recalcId(r), proposalId(base), "the earlier receipt ID can never attach to the overridden proposal");
  assert.ok(r.reconciliation.reconciles);
});

test("manual override refusals: cash to keep, overselling, bad numbers and short reasons; nothing is trimmed", () => {
  const reserve = applyOverride({ symbol: "NVDA", change: "0", reason: "Keep NVDA for now", reserve: "6000" });
  assert.equal(reserve.ok, false);
  assert.equal(reserve.reason, "reserve");
  assert.match(reserve.message, /2,894\.9361, below the 6,000\.00/);
  const oversell = applyOverride({ symbol: "NVDA", change: "−96", reason: "Sell everything" });
  assert.equal(oversell.reason, "oversell");
  assert.match(oversell.message, /NVDA: 95/);
  assert.equal(applyOverride({ symbol: "NVDA", change: "1.5", reason: "Keep NVDA for now" }).field, "chg");
  assert.equal(applyOverride({ symbol: "NVDA", change: "0", reason: "no" }).field, "why");
  assert.equal(applyOverride({ symbol: "TSLA", change: "0", reason: "Keep it" }).field, "sym");
  assert.deepEqual(parseChange("−18"), { ok: true, shares: -18 });
  assert.deepEqual(parseChange("-0"), { ok: true, shares: 0 });
});

test("override equal to the proposal is not marked as an override", () => {
  const r = applyOverride({ symbol: "NVDA", change: "-18", reason: "Same as proposed" });
  assert.ok(r.ok);
  assert.ok(r.rows.every(x => x.source === "Proposal"));
  assert.equal(r.fees.toFixed(4), "14.1055");
});

test("sleeves: STR-04 53.05% (target 50%), core 35.16% (target 45%), cash 11.78% (target 5%)", () => {
  const s = sleeveWeights();
  assert.equal(s.rows[0].value, 57406);
  assert.equal((s.rows[0].weight * 100).toFixed(2), "53.05");
  assert.equal(formatPp(s.rows[0].drift), "+3.05");
  assert.equal(formatPp(s.rows[1].drift), "−9.84");
  assert.equal(formatPp(s.cash.drift), "+6.78");
});

test("watchlist rows: change since 31 Oct, one-observation, missing, stale and unsupported never read 0.00", () => {
  assert.equal(watchRow("NVDA").change, "+7.70 (+5.77%)");
  assert.equal(watchRow("BND").change, "−0.20 (−0.27%)");
  assert.equal(watchRow("VXUS").change, "Unavailable — one observation");
  assert.equal(watchRow("IEF").last, "No price in this snapshot");
  assert.equal(watchRow("SCHD").last, "27.90 (stale, not used)");
  assert.equal(watchRow("BTC").last, "Not shown");
  assert.equal(watchRow("NVDA", "loading").last, "Loading");
  assert.equal(watchRow("NVDA", "unavailable").last, "Unavailable");
  assert.equal(watchRow("VEA").last, "No price in this snapshot");
  for (const e of EXAMPLE_WATCHLIST) for (const mode of ["read", "loading", "unavailable"]) assert.notEqual(watchRow(e.symbol, mode).last, "0.00");
  assert.deepEqual(watchCounts(EXAMPLE_WATCHLIST), { total: 6, priced: 3, missing: 1, stale: 1, unsupported: 1 });
});

test("watchlist add: upper-cases, adds at the top, refuses invalid, unknown and duplicate entries", () => {
  const added = addToWatchlist(EXAMPLE_WATCHLIST, " vea ", "Candidate for an international sleeve");
  assert.ok(added.ok);
  assert.equal(added.list[0].symbol, "VEA");
  assert.equal(added.list.length, 7);
  assert.equal(addToWatchlist(EXAMPLE_WATCHLIST, "VAE", "").reason, "unknown");
  const dup = addToWatchlist(EXAMPLE_WATCHLIST, "nvda", "");
  assert.equal(dup.reason, "duplicate");
  assert.equal(dup.symbol, "NVDA");
  assert.equal(addToWatchlist([], "VE A", "").field, "sym");
  assert.equal(addToWatchlist([], "ABCDEF", "").field, "sym");
  assert.equal(addToWatchlist([], "V1", "").field, "sym");
  assert.equal(addToWatchlist([], "VEA", "x".repeat(81)).field, "note");
});

test("watchlist remove and undo put the entry back in place with its note", () => {
  const { list, removed } = removeFromWatchlist(EXAMPLE_WATCHLIST, "SCHD");
  assert.equal(list.length, 5);
  assert.equal(removed.index, 4);
  const back = undoRemove(list, removed);
  assert.deepEqual(back, [...EXAMPLE_WATCHLIST]);
  assert.deepEqual(undoRemove(back, removed), back, "undo twice adds nothing");
  assert.equal(removeFromWatchlist(EXAMPLE_WATCHLIST, "TSLA").removed, null);
});

test("watchlist search matches symbol, name and note", () => {
  const n = q => EXAMPLE_WATCHLIST.filter(e => matchesWatch(e, q)).length;
  assert.equal(n(""), 6);
  assert.equal(n("bond"), 2);
  assert.equal(n("nvidia"), 1);
  assert.equal(n("zzz"), 0);
});

test("drift and override tables equal the design fixture (full, threshold 1.00 pp, no override, NVDA kept)", () => {
  assert.deepEqual(driftTableRows(previewWithBand({ fee: "10", reserve: "0", band: "0" })), stateRows("drift"));
  assert.deepEqual(driftTableRows(previewWithBand({ fee: "10", reserve: "0", band: "1" })), stateRows("drift", "threshold"));
  const strip = rows => rows.map(r => r.filter(c => typeof c === "string"));
  assert.deepEqual(overrideTableRows(applyOverride({ symbol: "NVDA", change: "-18", reason: "As proposed" })), strip(stateRows("override", "none")));
  assert.deepEqual(overrideTableRows(applyOverride({ symbol: "NVDA", change: "0", reason: "Keep NVDA until the next review" })), strip(stateRows("override")));
});

test("recalculation summary names orders, fees, cash after and the reconciliation", () => {
  const kv = Object.fromEntries(recalcSummary(applyOverride({ symbol: "NVDA", change: "0", reason: "Keep NVDA until the next review" })));
  assert.equal(kv.Override, "NVDA: −18 → 0 shares");
  assert.equal(kv.Orders, "4 (1 sell, 3 buys)");
  assert.equal(kv["Cash after"], "USD 2,894.9361 (2.68%; target 5%)");
  assert.equal(kv.Reconciles, "2,894.9361 + 105,297.5000 + 11.5639 = 108,204.0000");
  const none = Object.fromEntries(recalcSummary(previewWithBand({ fee: "10", reserve: "0", band: "0" })));
  assert.equal(none["Drift you are leaving"], "0.36 pp in total · largest MSFT +0.11 pp");
});
