import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildFxCashBridge, FX_SOURCES } from "../../../scripts/build-fx-cash-bridge.mjs";
import { readFxCashArchive, fxCashBridge, fxAmountText, fxArchiveSource } from "./fx-cash-bridge.ts";
import { checkExperimentReceipt } from "./experiment-receipt.ts";

const encoded = JSON.parse(readFileSync(new URL("./fx-cash-bridge-evidence.json", import.meta.url)));
const loaded = await readFxCashArchive(encoded);
assert.equal(loaded.state, "available");
const archive = loaded.archive;
const fixture = JSON.parse(readFileSync(new URL("../../../../../evaluation/fixtures/gfm62-cash-bridge-fee-erasure-v1.json", import.meta.url)));
const text = (v) => fxAmountText(v).replace("−", "-");
const q = (n, d = "1") => ({ numerator: n, denominator: d });
const open = (id) => { const view = fxCashBridge(archive.records.find((r) => r.id === id)); assert.equal(view.state, "available", view.reason); return view; };

test("exact #820 sources reproduce the extract; 18 full cycles and four partial views stay distinct", () => {
  assert.deepEqual(buildFxCashBridge(), encoded);
  assert.deepEqual([archive.measured.cases, archive.measured.cyclesAudited, archive.records.length], [10, 18, 23]);
  assert.equal(archive.records.filter((r) => r.id.includes(":partial:")).length, 4);
  assert.equal(new Set(archive.records.map((r) => r.id)).size, 23);
  assert.equal(archive.producer.version, "fx-triangular-cycle-1.0.0");
  assert.equal(archive.empiricalStatus, "not_run");
  assert.equal(archive.sources.report.sha256, FX_SOURCES.report.sha256);
});
test("missing or modified original source refuses extraction without a producer fallback", () => {
  assert.throws(() => buildFxCashBridge(() => { throw new Error("ENOENT"); }), /ENOENT/);
  assert.throws(() => buildFxCashBridge(() => Buffer.from("{}")), /fx_archive_source_mismatch:protocol/);
});
test("the existing shared receipt reader does not mistake a frozen synthetic report for authorized run admission", async () => {
  const report = JSON.parse(readFileSync(new URL("../../../../../evaluation/results/gfm62-fx-paper-replay-v1.json", import.meta.url)));
  await assert.rejects(checkExperimentReceipt(report));
  assert.equal(report.empiricalStatus, "not_run");
  assert.equal(report.attemptId, "quote-stress-001");
  // The bounded archive reader never constructs a replacement manifest, plan, attempt or output receipt.
  assert.equal(Object.hasOwn(archive, "manifest"), false);
});
test("archive reader refuses missing identity, mismatched producer, source and monetary bytes", async () => {
  for (const invalid of [null, {}, { ...encoded, payloadSha256: "0".repeat(64) }]) assert.equal((await readFxCashArchive(invalid)).state, "unavailable");
  for (const edit of [
    (v) => { v.payload.producer.version = "fx-triangular-cycle-2.0.0"; },
    (v) => { v.payload.sources.report.sha256 = "0".repeat(64); },
    (v) => { v.payload.records[0].ledger.returnedStartCurrency.numerator = "0"; },
    (v) => { v.payload.records[0].ledger.legs[0].feeCurrency = "USD"; },
    (v) => { delete v.payload.registrationCommit; },
  ]) { const bad = structuredClone(encoded); edit(bad); assert.equal((await readFxCashArchive(bad)).state, "unavailable"); }
});
test("all 22 retained complete ledgers reconcile after JSON round-trip, with no economic P&L promotion", () => {
  for (const record of archive.records.filter((r) => r.ledger)) {
    const view = fxCashBridge(JSON.parse(JSON.stringify(record)));
    assert.equal(view.state, "available", record.id + ":" + view.reason);
    assert.equal(view.rows.length, 3);
    assert.equal(view.economicPnL, null);
    assert.deepEqual(JSON.parse(JSON.stringify(view)), view);
  }
});
test("forward and reverse consistent-rate ledgers retain original units and exact closing 1000 USD", () => {
  for (const i of [0, 1]) {
    const v = open(`consistent-round-trip:${i}:full`);
    assert.equal(text(v.endingCash), "1000"); assert.equal(text(v.cashChange), "0");
    assert.equal(v.currency, "USD"); assert.deepEqual(v.foreignExposure, []);
  }
  const v = open("consistent-round-trip:0:full");
  assert.deepEqual(v.rows.map((r) => [r.from, r.to, text(r.debit), text(r.netCredit)]),
    [["USD", "EUR", "-1000", "800"], ["EUR", "GBP", "-800", "625"], ["GBP", "USD", "-625", "1000"]]);
});
test("size-capped fee case shows signed debit/fee units without adding different-currency fees", () => {
  const v = open("ask-size-cap:0:full");
  assert.deepEqual(v.rows.map((r) => [text(r.debit), text(r.grossOutput), text(r.fee), r.feeCurrency, text(r.netCredit)]),
    [["-375", "300", "-3", "EUR", "297"], ["-297", "237.6", "-0.594", "GBP", "237.006"], ["-237.006", "379.2096", "-0.3792096", "USD", "378.8303904"]]);
  assert.equal(text(v.record.unallocated), "625");
  assert.equal(text(v.endingCash), "1003.8303904");
  assert.equal(text(v.cashChange), "3.8303904");
});
test("partial wallet: returned cash differs from closing cash and USD residual is included once", () => {
  const v = open("partial-residuals:0:partial:0");
  assert.deepEqual([text(v.returnedCash), text(v.unspentAllocated), text(v.allocatedWalletCash), text(v.record.unallocated), text(v.endingCash)],
    ["113.64911712", "75", "188.64911712", "625", "813.64911712"]);
  assert.deepEqual(v.foreignExposure.map((r) => [r.currency, text(r.amount)]), [["EUR", "118.8"], ["GBP", "23.7006"]]);
  assert.equal(text(v.cashChange), "-186.35088288");
  assert.equal(text(v.record.ledger.cashDifferenceExcludingResidual), "-261.35088288");
  assert.equal(v.economicPnL, null);
  assert.equal(v.grossMargin, null);
});
test("zero final fill is a known zero return with retained GBP, distinct from an unavailable leg", () => {
  const v = open("partial-residuals:0:partial:1");
  assert.equal(text(v.returnedCash), "0"); assert.equal(text(v.endingCash), "625");
  assert.deepEqual(v.foreignExposure.map((r) => [r.currency, text(r.amount)]), [["GBP", "237.006"]]);
  assert.equal(text(v.rows[2].debit), "0"); assert.equal(text(v.rows[2].fee), "0");
  const bad = fxCashBridge(archive.records.find((r) => r.id === "unsupported-inverse:unavailable"));
  assert.equal(bad.state, "unavailable"); assert.match(bad.reason, /NO_SUPPORTED_CYCLE; UNSUPPORTED_CONVERSION: GBP->EUR/);
  assert.ok(!Object.hasOwn(bad, "endingCash"));
});
test("stale arithmetic and zero-capacity margins retain their recorded diagnostic states", () => {
  const stale = open("stale-one-leg:0:full");
  assert.equal(stale.record.quoteState, "rejected_stale_quote"); assert.equal(stale.record.diagnosticOnly, true);
  assert.equal(text(stale.endingCash), "1024");
  const zero = open("zero-ask-size:0:full");
  assert.equal(zero.record.quoteState, "no_opportunity"); assert.equal(text(zero.record.allocated), "0");
  assert.equal(text(zero.endingCash), "1000"); assert.equal(text(zero.cashChange), "0");
  assert.equal(text(zero.record.nativeNetBps), "240");
});
test("independent reporting-only fixture: +24 gross USD becomes -8.998912 cash after fees", () => {
  const v = fxCashBridge(fixture.record); assert.equal(v.state, "available", v.reason);
  const e = fixture.expected;
  assert.equal(v.record.origin, "reporting_fixture_not_admitted");
  assert.equal(text(v.grossMargin), e.grossMarginBeforeFees);
  assert.equal(text(v.cashChange), e.netCashDifference);
  assert.equal(text(v.endingCash), e.endingStartCurrencyCash);
  assert.deepEqual(v.rows.map((r) => text(r.debit)), e.legSignedDebits);
  assert.deepEqual(v.rows.map((r) => text(r.fee)), e.legSignedFees);
  assert.deepEqual(v.rows.map((r) => text(r.netCredit)), e.legNetCredits);
  assert.equal(v.feeErasesMargin, e.feeErasesMargin); assert.equal(v.foreignExposure.length, e.residualCurrencyCount);
  assert.ok(!archive.records.some((r) => r.caseId === fixture.record.caseId));
});
test("wrong signs, currencies, balances and residuals refuse instead of fabricating reconciliation", () => {
  const base = archive.records.find((r) => r.id === "partial-residuals:0:partial:0");
  for (const edit of [
    (v) => { v.ledger.legs[0].debit.numerator = "-300"; },
    (v) => { v.ledger.legs[0].feeInOutputCurrency.numerator = "-12"; },
    (v) => { v.ledger.legs[0].feeCurrency = "USD"; },
    (v) => { v.ledger.legs[1].from = "USD"; },
    (v) => { v.ledger.walletByCurrency.USD.closingBalance = q("999"); },
    (v) => { delete v.ledger.residualInventory.EUR; },
    (v) => { v.ledger.residualInventory.USD = q("150"); },
    (v) => { v.ledger.residualInventory.JPY = q("1"); },
    (v) => { v.allocated = q("300"); },
    (v) => { v.ledger.legs[1].debit = q("999999"); },
    (v) => { v.ledger.returnedStartCurrency = q("0"); },
    (v) => { v.ledger.cashDifferenceExcludingResidual = q("0"); },
  ]) { const bad = structuredClone(base); edit(bad); assert.equal(fxCashBridge(bad).state, "unavailable"); }
});
test("missing amounts or legs, invalid fractions and mismatched versions stay unavailable", () => {
  for (const edit of [
    (v) => { v.ledger.legs.pop(); }, (v) => { v.ledger.legs[0].debit = null; },
    (v) => { v.ledger.legs[0].debit = { numerator: 1000, denominator: "1" }; },
    (v) => { v.requested.denominator = "0"; }, (v) => { v.path = ["USD", "EUR", "GBP", "EUR"]; },
    (v) => { delete v.ledger.walletByCurrency.GBP; }, (v) => { v.producerVersion = "unknown"; },
  ]) { const bad = structuredClone(fixture.record); edit(bad); assert.equal(fxCashBridge(bad).state, "unavailable"); }
  assert.equal(fxCashBridge(undefined).state, "unavailable");
});
test("wide monetary integers and cents survive round-trip without Number conversion", () => {
  const v = structuredClone(fixture.record); const large = q("10000000000000001", "100");
  v.requested = v.allocated = v.grossBeforeFeesEnd = large;
  v.ledger.returnedStartCurrency = large; v.ledger.cashDifferenceExcludingResidual = q("0");
  for (const row of v.ledger.legs) { row.debit = row.grossOutput = row.netCredit = large; row.feeInOutputCurrency = q("0"); }
  for (const [c, w] of Object.entries(v.ledger.walletByCurrency)) {
    w.allocatedOpening = c === "USD" ? large : q("0"); w.debited = w.grossReceived = large;
    w.feesPaid = q("0"); w.closingBalance = c === "USD" ? large : q("0");
  }
  const checked = fxCashBridge(JSON.parse(JSON.stringify(v))); assert.equal(checked.state, "available", checked.reason);
  assert.equal(text(checked.endingCash), "100000000000000.01"); assert.deepEqual(checked.endingCash, large);
  assert.equal(text(checked.cashChange), "0");
  assert.equal(text(checked.rows[0].debit), "-100000000000000.01");
});
test("formatting preserves zero, tiny values, unreduced fractions and recurring exact values", () => {
  assert.equal(fxAmountText(q("0", "7")), "0"); assert.equal(fxAmountText(q("2", "4")), "0.5");
  assert.equal(fxAmountText(q("-1", "10000000000000000")), "−0.0000000000000001");
  assert.equal(fxAmountText(q("1", "3")), "1/3");
  assert.throws(() => fxAmountText(q("1", "0")));
});
test("reader projection is immutable and references only the verified repository and exact source head", () => {
  const before = JSON.stringify(archive); open("partial-residuals:0:partial:0");
  assert.equal(JSON.stringify(archive), before); assert.ok(Object.isFrozen(archive.records[0].ledger.legs[0]));
  assert.throws(() => { archive.records[0].ledger.legs[0].feeCurrency = "JPY"; }, TypeError);
  for (const k of ["protocol", "report"]) assert.equal(fxArchiveSource(archive, k),
    `https://github.com/GenerativeFinance/gefi/blob/ca2ff6851c4a34675ed9725d593ea6338080dbf5/${archive.sources[k].path}`);
});
