import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeRenewableRecord, exactQuantity, readRenewableRecord, renewableManifest, renewableMoney, renewablePresentation, renewableSelection } from "./renewable-result.ts";

const publicRoot = new URL("../../../public/", import.meta.url);
const load = id => {
  const choice = renewableManifest.cases.find(c => c.id === id);
  assert.ok(choice);
  const bytes = readFileSync(new URL(choice.asset.slice(1), publicRoot));
  return { choice, bytes, raw: bytes.toString("utf8"), record: decodeRenewableRecord(bytes.toString("utf8"), choice) };
};
const change = (id, alter) => { const { choice, raw } = load(id); const record = JSON.parse(raw); alter(record); return () => decodeRenewableRecord(JSON.stringify(record), choice); };

test("all eight selected artifacts retain source, byte identity and complete result contracts", async () => {
  assert.equal(renewableManifest.cases.length, 8);
  for (const choice of renewableManifest.cases) {
    const { bytes, record } = load(choice.id);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), choice.sha256);
    assert.equal(record.version, choice.version);
    const r = await readRenewableRecord(choice, new AbortController().signal, async () => new Response(bytes));
    assert.deepEqual(r, record);
  }
});

test("money stays exact above Number safe range; MWh and ratios are not currency", () => {
  assert.equal(renewableMoney("9007199254740993", "USD", 2), "90,071,992,547,409.93 USD");
  assert.equal(renewableMoney("-90", "USD", 2), "−0.90 USD");
  assert.equal(exactQuantity({ numerator: "18", denominator: "1" }), "18");
  assert.equal(exactQuantity({ numerator: "120", denominator: "101" }), "120/101");
});

test("negative merchant-price case retains payment and supplied curtailed MWh", () => {
  const p = renewablePresentation(load("negative-price-250000").record);
  assert.equal(p.energy[0].generation, "18 MWh");
  assert.equal(p.energy[0].curtailed, "6 MWh · derived from supplied 25%");
  assert.equal(p.energy[0].cash, "−0.90 USD");
  assert.equal(p.energy[0].negativePayment, "0.90 USD");
  assert.equal(p.energy[0].market, "Not reported separately");
  assert.match(p.minimumDscr, /Unavailable/);
});

test("full supplied curtailment is zero generation, not missing data", () => {
  const p = renewablePresentation(load("negative-price-1000000").record);
  assert.equal(p.energy[0].generation, "0 MWh");
  assert.equal(p.energy[0].curtailed, "24 MWh · derived from supplied 100%");
  assert.equal(p.energy[0].cash, "0.00 USD");
});

test("construction interest paid and unpaid remain separate with outer default stop", () => {
  const paid = renewablePresentation(load("construction-paid").record);
  assert.equal(paid.financing[0].interestPaid, "0.12 USD");
  assert.equal(paid.financing[0].unpaidInterest, "0.00 USD");
  const blocked = renewablePresentation(load("construction-unpaid").record);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.status, "blocked_default_terms_required");
  assert.equal(blocked.financing[0].interestPaid, "0.00 USD");
  assert.equal(blocked.financing[0].unpaidInterest, "0.12 USD");
  assert.equal(blocked.maxShortfall, "0.12 USD");
  assert.match(blocked.minimumDscr, /Unavailable/);
  assert.equal(blocked.financing.length, 1);
  assert.equal(blocked.energy[1].included, false);
});

test("merged separate PPA version displays its signed market/contract cash and negative coverage", () => {
  const p = renewablePresentation(load("ppa-negative-price-suspension").record);
  assert.equal(p.version, "renewable-ppa-project-1.0.0");
  assert.equal(p.energy[0].market, "−1.50 USD");
  assert.equal(p.energy[0].contract, "−0.50 USD");
  assert.equal(p.energy[0].cash, "−2.00 USD");
  assert.equal(p.energy[0].curtailed, "Unavailable · curtailment not supplied");
  assert.equal(p.financing[1].cfads, "−2.20 USD");
  assert.equal(p.minimumDscr, "−2.2×");
});

test("case/version, owner money context and source substitutions are refused", () => {
  for (const mutate of [r => r.id = "another-case", r => r.version = "renewable-ppa-project-1.0.0", r => r.source.revision = "0".repeat(40),
    r => r.output.currency = "EUR", r => r.output.minorDigits = 0, r => r.output.projectFinance.currency = "EUR",
    r => r.output.modelVersion = "renewable-1.0.0"])
    assert.throws(change("construction-paid", mutate));
});

test("lost outer default, truncated computed finance, physical changes and wrong periods are refused", () => {
  assert.throws(change("construction-unpaid", r => r.output.computationStatus = "computed"));
  for (const mutate of [r => r.output.projectFinance.periods.pop(), r => r.output.generation[0].generationMwh.numerator = "999",
    r => r.output.generation[0].startDate = "2020-01-01", r => r.output.projectFinance.periods[0].cashResidualMinor = "1"])
    assert.throws(change("construction-paid", mutate));
  assert.throws(change("negative-price-250000", r => r.output.generation[0].negativeSettlementPaymentMinor = "0"));
});

test("PPA wrong period, omitted financing admission and substituted cash cannot display", () => {
  for (const mutate of [r => r.output.cashBridge[0].settlementPeriodId = "2026-01-01", r => r.output.cashBridge[0].includedInProjectFinance = false,
    r => r.output.settlement.periods[0].marketRevenueMinorExact.numerator = "0", r => r.output.cashBridge[0].signedElectricityCashMinor = "999"])
    assert.throws(change("ppa-full-hedge", mutate));
});

test("missing ratio is unavailable while reported zero coverage stays zero", () => {
  const p = renewablePresentation(load("construction-unpaid").record);
  assert.match(p.minimumDscr, /Unavailable/);
  assert.equal(p.financing[0].dscr, "0×");
  assert.equal(p.financing[0].covenant, "not tested construction");
});

test("unknown/version-mismatched selections and unresolved run never silently fall back to fixtures", () => {
  assert.equal(renewableSelection(null, null, null).kind, "reference");
  assert.equal(renewableSelection("missing", null, null).kind, "invalid");
  assert.equal(renewableSelection("construction-paid", "renewable-ppa-project-1.0.0", null).kind, "invalid");
  assert.equal(renewableSelection("construction-paid", "renewable-1.1.0", "private-run").kind, "run_unavailable");
});

test("fetch failure, byte substitution, oversized and abort paths retain no fallback result", async () => {
  const { choice, bytes } = load("construction-paid"), signal = new AbortController().signal;
  await assert.rejects(readRenewableRecord(choice, signal, async () => new Response("unavailable", { status: 503 })), /could not be loaded/);
  await assert.rejects(readRenewableRecord(choice, signal, async () => new Response(bytes.toString().replace('"USD"', '"EUR"'))), /integrity/);
  await assert.rejects(readRenewableRecord(choice, signal, async () => new Response("x".repeat(1_000_001))), /bound/);
  await assert.rejects(readRenewableRecord(choice, signal, async () => { throw new DOMException("aborted", "AbortError"); }), /aborted/);
});

test("all original source pins still match repository bytes", () => {
  const repo = new URL("../../../../../../", import.meta.url);
  for (const [path, expected] of Object.entries(renewableManifest.sources)) {
    assert.equal(createHash("sha256").update(readFileSync(new URL(path, repo))).digest("hex"), expected, path);
  }
});
