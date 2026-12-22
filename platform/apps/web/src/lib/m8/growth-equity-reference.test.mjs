import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { growthReferenceChoices, growthReferencePin, growthReferenceView } from "./growth-equity-reference.ts";
const bytes = readFileSync(new URL("./fixtures/growth-equity-825-observed.json", import.meta.url));
const report = JSON.parse(bytes);
const view = (id) => growthReferenceView(report, id);
const funding = (record, fragment) => record.funding.find(r => r.label.includes(fragment)).value;
const payouts = (record) => record.payouts.map(r => [r.id, r.payout, r.election]);

test("the complete reference report is byte-identical to pinned #825, not a new admitted result", () => {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), growthReferencePin.sha256);
  assert.equal(report.sourceRevision, growthReferencePin.sourceRevision);
  assert.equal(report.admissionStatus, "not_admitted");
  assert.equal(report.experimentStatus, "not_run");
  assert.equal(growthReferenceChoices(report).length, 14);
});

for (const record of report.cases.concat(report.bridgeTransactions)) test(`selected artifact identity stays bound: ${record.id ?? record.case}`, () => {
  const selected = view(record.id ?? `bridge-${record.case}`);
  assert.equal(selected.status, "recorded");
  assert.equal(selected.artifactSha256, record.validation.artifactSha256);
  assert.equal(selected.configurationSha256, record.validation.configurationSha256);
  assert.equal(selected.entryDate, record.input.entryDate);
  assert.equal(selected.exitDate, record.input.exitDate);
});

test("mixed cheques go to distinct recipients and company closing cash excludes seller liquidity", () => {
  const mixed = view("mixed");
  assert.equal(funding(mixed, "new company funding"), "1.00 USD (100 minor units)");
  assert.equal(funding(mixed, "cash to selling holders"), "1.00 USD (100 minor units)");
  assert.equal(funding(mixed, "Company closing cash"), "1.50 USD (150 minor units)");
  assert.equal(funding(mixed, "Investor total outlay"), "2.00 USD (200 minor units)");
  assert.equal(mixed.ownership, "2/11 as-converted ownership · 110 post-round units");
  assert.deepEqual(payouts(mixed).map(r => [r[0],r[1]]), [["investorPrimary","1.00 USD (100 minor units)"],["investorSecondary","1.00 USD (100 minor units)"],["remainingCommon","9.00 USD (900 minor units)"]]);
});

test("all-primary and all-secondary preserve company funding and class rights", () => {
  assert.equal(funding(view("primary-only"), "new company funding"), "2.00 USD (200 minor units)");
  assert.equal(funding(view("secondary-only"), "new company funding"), "0.00 USD (0 minor units)");
  assert.equal(funding(view("secondary-only"), "cash to selling holders"), "2.00 USD (200 minor units)");
  assert.equal(view("secondary-only").payouts.some(p => p.id === "investorPrimary"), false);
  assert.match(view("secondary-only").preference, /No primary preferred class/);
});

test("fee labels distinguish issuer deductions from investor cost", () => {
  const fees = view("separate-fees");
  assert.equal(funding(fees, "Issuer fees"), "0.25 USD (25 minor units)");
  assert.equal(funding(fees, "Investor fees"), "0.05 USD (5 minor units)");
  assert.equal(funding(fees, "Company closing cash"), "1.25 USD (125 minor units)");
  assert.equal(funding(fees, "Investor total outlay"), "2.05 USD (205 minor units)");
  assert.equal(fees.moic, "30/41 exact multiple");
});

test("preference shortfall is an observed zero for common, not an unavailable result", () => {
  const low = view("mixed-preference-shortfall");
  assert.match(low.preference, /^1× non-participating/);
  assert.equal(low.payouts[0].preferenceClaim, "1.00 USD (100 minor units)");
  assert.equal(low.payouts[0].payout, "0.50 USD (50 minor units)");
  assert.equal(low.payouts[1].payout, "0.00 USD (0 minor units)");
  assert.equal(low.payouts[1].tier, "Common");
});

test("conversion is labelled as the recorded election, not a preference payout", () => {
  const converted = view("primary-converts");
  assert.equal(converted.payouts[0].election, "Converted to common");
  assert.equal(converted.payouts[0].payout, "4.00 USD (400 minor units)");
  assert.match(converted.participationCap, /not applicable/);
});

test("bridge scenarios bind their own all-primary financing and distinct exit distributions", () => {
  const base = view("bridge-base"), up = view("bridge-upside"), down = view("bridge-downside");
  assert.deepEqual([base.investorExit,up.investorExit,down.investorExit], ["2.00 USD (200 minor units)","3.58 USD (358 minor units)","0.00 USD (0 minor units)"]);
  assert.deepEqual([base.moic,up.moic,down.moic], ["1/1 exact multiple","179/100 exact multiple","0/1 exact multiple"]);
  assert.equal(funding(up, "new company funding"), "2.00 USD (200 minor units)");
  assert.equal(up.exitDate, "2028-01-01");
  assert.equal(up.payouts[1].payout, "17.92 USD (1792 minor units)");
  assert.notEqual(base.artifactSha256, up.artifactSha256);
  assert.equal(view("mixed").exitDate, "2027-01-01");
});

test("each payout shows its exact amount and the penny adjustment to the displayed amount", () => {
  // Upside: 1075/3 is displayed as 358 = 1074/3 and 5375/3 as 1792 = 5376/3, so one third of a cent moves.
  assert.deepEqual(view("bridge-upside").payouts.map(r => [r.id, r.exactPayout, r.payout, r.pennyAdjustment]), [
    ["investorPrimary", "1075/3 minor units", "3.58 USD (358 minor units)", "−1/3 minor units"],
    ["remainingCommon", "5375/3 minor units", "17.92 USD (1792 minor units)", "+1/3 minor units"]]);
  assert.deepEqual(view("mixed").payouts.map(r => [r.exactPayout, r.pennyAdjustment]),
    [["100 minor units", "0 minor units"], ["100 minor units", "0 minor units"], ["900 minor units", "0 minor units"]]);
  assert.equal(view("wide-secondary").payouts[1].exactPayout, "144115188075855888 minor units");
});

test("wide monetary strings retain every digit without Number coercion", () => {
  assert.equal(funding(view("wide-secondary"), "cash to selling holders"), "1,801,439,850,948,198.60 USD (180143985094819860 minor units)");
});

test("issuer gap retains known financing but withholds distributions and multiples", () => {
  const gap = view("secondary-cannot-fund-issuer-gap");
  assert.equal(gap.blocked, true);
  assert.equal(gap.fundingGap, "0.01 USD (1 minor units)");
  assert.equal(gap.payouts, null);
  assert.equal(gap.investorExit, "Unavailable: issuer funding gap");
  assert.equal(gap.moic, "Unavailable: issuer funding gap");
  assert.equal(view("zero-exit").investorExit, "0.00 USD (0 minor units)");
});

test("unresolved terms have no result artifact or invented numeric payout", () => {
  const unresolved = view("unresolved-terms");
  assert.equal(unresolved.status, "unavailable");
  assert.match(unresolved.reason, /UI-only failure fixture has no computed result/);
  assert.equal(unresolved.payouts, undefined);
  assert.equal(unresolved.artifactSha256, undefined);
});
for (const id of ["unknown", "", "mixed/mixed"]) test(`unknown selection ${JSON.stringify(id)} does not reuse a result`, () => {
  assert.equal(view(id).status, "unavailable");
});
for (const [name, change] of [
  ["unresolved conversion", c => { c.input.primaryPreference.conversionRight = null; }],
  ["wrong model version", c => { c.validation.output.modelVersion = "growth-equity-9"; }],
  ["wrong currency", c => { c.validation.output.currency = "EUR"; }],
  ["numeric money", c => { c.validation.output.issuerGrossPrimaryMinor = 100; }],
  ["seller funding substitution", c => { c.validation.output.issuerGrossPrimaryMinor = "200"; }],
  ["missing distribution", c => { c.validation.output.exitWaterfall = null; }],
  ["missing exact payout", c => { delete c.validation.output.exitWaterfall.classes[0].payoutExactMinor; }],
  ["displayed payout a whole unit from exact", c => { c.validation.output.exitWaterfall.classes[0].payoutExactMinor = { numerator: "101", denominator: "1" }; }],
  ["unknown stakeholder", c => { c.validation.output.exitWaterfall.classes[0].classId = "founder"; }],
]) test(`unsupported reference fields are unavailable: ${name}`, () => {
  const edited = structuredClone(report);
  change(edited.cases.find(c => c.id === "mixed"));
  assert.equal(growthReferenceView(edited, "mixed").status, "unavailable");
});
