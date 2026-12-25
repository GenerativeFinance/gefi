import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ZodError } from "zod";
import raw from "./project-funding-observed.json" with { type: "json" };
import { decodeProjectFunding, fundingDay, fundingMoney, ratioText, readProjectFunding } from "./project-funding.ts";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const PLATFORM = new URL("../../../../../", import.meta.url);
/** Changes one recorded case and gives it a matching digest, so only the agreement checks can refuse it. */
function resealed(id, part, change) {
  const copy = structuredClone(raw);
  const record = copy.cases.find((item) => item.id === id)[part];
  const value = JSON.parse(record.json);
  change(value);
  record.json = JSON.stringify(value);
  record.sha256 = sha(record.json);
  return copy;
}
const view = decodeProjectFunding(raw);
const byId = (rows, id) => rows.find((row) => row.id === id);

test("the recorded sources and plan are the committed files", () => {
  assert.equal(raw.producers.length, 7);
  for (const { path, sha256 } of [...raw.producers, raw.plan]) assert.equal(sha(readFileSync(new URL(path, PLATFORM))), sha256, path);
});

test("the unpaid amount comes before the ratio, and the distribution comes last", () => {
  assert.deepEqual(view.payment.facts.map((fact) => fact.id), ["unpaid", "paid", "ratio", "distribution"]);
  assert.deepEqual(view.payment.facts.map((fact) => fact.value), [
    "USD 10,000.00 on 1 Jan 2028", "Fees USD 35,000.00, then USD 90,000.00 of USD 100,000.00 principal", "1.25x", "USD 0.00, held",
  ]);
  assert.match(view.payment.facts[1].detail, /zero interest/);
  assert.match(view.payment.facts[2].detail, /leave fees out of this ratio/);
  assert.match(view.payment.facts[2].detail, /under the supplied definitions, not a lender's decision/);
});

test("a second year is recorded as not calculated", () => {
  assert.equal(view.stopped.status, "blocked_default_terms_required");
  assert.equal(view.stopped.inputPeriods, 2);
  assert.equal(view.stopped.unpaidMinor, "1000000");
});

test("extra opening cash pays the debt before the reserve, and the reserve before any distribution", () => {
  assert.equal(view.edgeReserveMinor, "500000");
  assert.deepEqual(view.edges.map((row) => [row.openingCashMinor, row.unpaidMinor, row.reserveHeldMinor, row.reserveShortMinor, row.distributionMinor, row.held]), [
    ["999999", "1", "0", "500000", "0", true], ["1000000", "0", "0", "500000", "0", true], ["1499999", "0", "499999", "1", "0", true],
    ["1500000", "0", "500000", "0", "0", false], ["1500001", "0", "500000", "0", "1", false],
  ]);
});

test("each loan shows what it can lend, with settled cash of zero", () => {
  const computed = view.draws.filter((row) => row.status === "computed");
  assert.equal(computed.length, 7);
  for (const row of computed) assert.equal(row.loan.settledCashMinor, "0");
  const asked = byId(view.draws, "draw-200000").loan;
  assert.deepEqual([asked.nominalUndrawnMinor, asked.collateral.netBorrowingBaseMinor, asked.drawablePrincipalMinor, asked.requestedDrawShortfallMinor],
    ["20000000", "50000000", "10000000", "10000000"]);
  assert.equal(byId(view.draws, "draw-100000-00").loan.netCashIfRequestSettlesMinor, "9975000");
  assert.equal(byId(view.draws, "draw-100000-01").loan.requestedDrawShortfallMinor, "1");
  const repaid = byId(view.draws, "draw-repaid-loan");
  assert.deepEqual([repaid.loan.nominalUndrawnMinor, repaid.loan.drawablePrincipalMinor, repaid.reasons], ["20000000", "0", ["Amounts repaid on this loan cannot be drawn again."]]);
});

test("every blocker and refusal code has plain words, and a refusal shows no amount", () => {
  const words = {
    "draw-200000": /borrowing base allows less/, "draw-conditions-missing": /conditions for drawing are not confirmed/,
    "draw-certificate-expired": /certificate is not valid through the settlement date/, "draw-after-term": /outside the period in which this loan can be drawn/,
  };
  for (const [id, pattern] of Object.entries(words)) assert.match(byId(view.draws, id).reasons.join(" "), pattern, id);
  const recorded = new Set(raw.cases.filter((item) => item.kind === "draw").flatMap((item) => {
    const outcome = JSON.parse(item.outcome.json);
    return outcome.status === "refused" ? [outcome.code] : outcome.result.facilities.flatMap((row) => row.drawBlockers);
  }));
  assert.deepEqual([...recorded].sort(), ["DUPLICATE_COLLATERAL_CERTIFICATE", "DUPLICATE_COLLATERAL_POOL", "collateral_certificate_not_current", "draw_conditions_unconfirmed", "outside_draw_term"]);
  for (const [id, pattern, evidence] of [["draw-pool-twice", /one collateral pool is pledged to two loans/, "receivables-west"],
    ["draw-certificate-twice", /one collateral certificate is used for two loans/, "certificate-july"]]) {
    const row = byId(view.draws, id);
    assert.equal(row.status, "refused");
    assert.match(row.reason, pattern);
    assert.equal(row.evidenceId, evidence);
    assert.ok(!("loan" in row));
    assert.doesNotMatch(JSON.stringify(row), /Minor|USD/);
  }
  // A code with no words is refused, not shown raw.
  assert.throws(() => decodeProjectFunding(resealed("draw-conditions-missing", "outcome", (value) => { value.result.facilities[0].drawBlockers = ["new_blocker"]; })));
  assert.throws(() => decodeProjectFunding(resealed("draw-pool-twice", "outcome", (value) => { value.code = "FACILITY_LIMIT"; })));
});

test("the cash needed is the recorded largest shortfall and never the month ends added together", () => {
  const open = byId(view.gaps, "gap-open");
  assert.deepEqual(open.monthEnds.map((row) => [row.endExclusive, row.balanceMinor, row.shortfallMinor]),
    [["2027-05-01", "-6000000", "6000000"], ["2027-06-01", "-6000000", "6000000"], ["2027-07-01", "-6000000", "6000000"]]);
  assert.equal(open.requirementMinor, "6000000");
  assert.deepEqual([open.first, open.largest], [{ date: "2027-04-30", amountMinor: "6000000" }, { date: "2027-04-30", amountMinor: "6000000" }]);
  assert.match(open.note, /not added up/);
  assert.deepEqual(open.tests.map((row) => [row.amountMinor, row.first, row.largest]),
    [["6000000", null, null], ["5999999", { date: "2027-04-30", amountMinor: "1" }, { date: "2027-04-30", amountMinor: "1" }]]);
  assert.doesNotMatch(JSON.stringify(open), /18000000/);

  const deep = byId(view.gaps, "gap-deepening");
  assert.deepEqual(deep.monthEnds.map((row) => row.balanceMinor), ["-6000000", "-11000000", "-15000000"]);
  assert.equal(deep.requirementMinor, "15000000");
  assert.deepEqual([deep.first, deep.largest], [{ date: "2027-04-30", amountMinor: "6000000" }, { date: "2027-06-30", amountMinor: "15000000" }]);
  assert.deepEqual(deep.tests.map((row) => [row.amountMinor, row.first, row.largest]), [
    ["15000000", null, null],
    ["14999999", { date: "2027-06-30", amountMinor: "1" }, { date: "2027-06-30", amountMinor: "1" }],
    // The first shortfall left (50,000 on 31 May) is kept apart from the largest (90,000 on 30 June).
    ["6000000", { date: "2027-05-31", amountMinor: "5000000" }, { date: "2027-06-30", amountMinor: "9000000" }],
  ]);
  assert.doesNotMatch(JSON.stringify(deep), /32000000/);
});

test("a conditional loan receipt counts as no cash and changes no figure", () => {
  const figures = ({ id, label, notCounted, ...rest }) => ({ rest, notCounted, named: Boolean(id && label) });
  const { rest: plain, notCounted: plainNotCounted } = figures(byId(view.gaps, "gap-open"));
  const { rest: conditional, notCounted } = figures(byId(view.gaps, "gap-open-conditional-credit"));
  assert.deepEqual(plainNotCounted, []);
  assert.deepEqual(notCounted, [{ id: "conditional-credit", date: "2027-04-29", state: "conditional", instrument: "credit", amountMinor: "6000000" }]);
  assert.deepEqual(conditional, plain);
  for (const gap of view.gaps) assert.equal(gap.placeholderSources, true);
});

test("amounts, dates and ratios are written in plain forms", () => {
  assert.equal(fundingMoney("1000000"), "USD 10,000.00");
  assert.equal(fundingDay("2028-01-01"), "1 Jan 2028");
  assert.deepEqual([ratioText(5n, 4n), ratioText(1250000n, 1000000n), ratioText(1n, 3n), ratioText(2n, 1n)], ["1.25x", "1.25x", "1/3", "2.00x"]);
});

test("changed bytes and figures that disagree show nothing", () => {
  assert.equal(readProjectFunding().kind, "ready");
  const bytes = structuredClone(raw);
  bytes.cases[0].outcome.json = bytes.cases[0].outcome.json.replace('"1000000"', '"1000001"');
  assert.throws(() => decodeProjectFunding(bytes), /digest/);
  const inputBytes = structuredClone(raw);
  inputBytes.cases.at(-1).input.json += " ";
  assert.throws(() => decodeProjectFunding(inputBytes), /digest/);
  for (const [id, part, change] of [
    ["payment-gap", "outcome", (value) => { value.result.periods[0].debt.unpaidMandatoryMinor = "999999"; }],
    ["payment-gap", "outcome", (value) => { value.result.periods[0].dscr.numerator = "6"; }],
    ["payment-gap", "outcome", (value) => { value.result.periods[0].sponsorDistributionMinor = "1"; }],
    ["payment-gap", "outcome", (value) => { value.result.periods[0].debt.facilities[0].segments[0].effectiveRatePpm = 50000; }],
    ["payment-gap", "outcome", (value) => { value.result.periods[0].debt.cashEvents[1].date = "2027-12-31"; }],
    ["payment-gap", "input", (value) => { value.dscrMinimumPpm = 1300000; }],
    ["payment-gap", "input", (value) => { value.dscrDefinition = "another_definition"; }],
    ["payment-two-periods", "outcome", (value) => { value.result.computationStatus = "computed"; }],
    ["payment-reserve-1499999", "outcome", (value) => { value.result.periods[0].closingReserveMinor = "500000"; }],
    ["draw-200000", "outcome", (value) => { value.result.facilities[0].drawablePrincipalMinor = "20000000"; }],
    ["draw-200000", "outcome", (value) => { value.result.facilities[0].collateral.netBorrowingBaseMinor = "56000000"; }],
    ["draw-200000", "outcome", (value) => { value.result.facilities[0].requestedDrawShortfallMinor = "0"; }],
    ["draw-200000", "outcome", (value) => { value.result.facilities[0].settledCashMinor = "10000000"; }],
    ["draw-conditions-missing", "outcome", (value) => { value.result.facilities[0].drawablePrincipalMinor = "10000000"; }],
    ["draw-100000-00", "outcome", (value) => { value.result.facilities[0].netCashIfRequestSettlesMinor = "10000000"; }],
    ["gap-open", "outcome", (value) => { value.result.base.minimumTimelyContributionMinor = "18000000"; }],
    ["gap-open", "outcome", (value) => { value.result.base.eventReconciliation[2].closingMinor = "-7000000"; }],
    ["gap-deepening", "outcome", (value) => { value.result.hypotheticalScenarios["cash-60000-00"].minimum.balanceMinor = "-5000000"; }],
    ["gap-deepening", "outcome", (value) => { value.result.monthlyOverlap[1].netMinor = "0"; }],
    ["gap-deepening", "outcome", (value) => { value.result.version = "project-funding-gap-reference-2.0.0"; }],
    ["gap-deepening", "input", (value) => { value.contributionScenarios[0].amountMinor = "1"; }],
  ]) assert.throws(() => decodeProjectFunding(resealed(id, part, change)), (error) => error instanceof ZodError || /do not agree/.test(error.message), `${id} ${part} ${change}`);
  // A stopped case must leave out exactly one year, and a no-cash receipt must be in a state the page has words for.
  assert.throws(() => decodeProjectFunding(resealed("payment-two-periods", "input", (value) => { value.periods.push(value.periods[1]); })), /do not agree/);
  assert.throws(() => decodeProjectFunding(resealed("gap-open-conditional-credit", "outcome", (value) => { value.result.base.eventReconciliation[0].state = "scheduled"; })), /do not agree/);
  const missing = structuredClone(raw);
  missing.cases = missing.cases.filter((item) => item.id !== "payment-two-periods");
  assert.throws(() => decodeProjectFunding(missing), /do not agree/);
  assert.throws(() => decodeProjectFunding({ ...raw, schema: "gefi.project-funding-view.v2" }));
});
