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
/** Changes a recorded gap result and renews both the reference code's digest of the result and the record digest. */
function recalculated(id, change) {
  const sorted = (value) => Array.isArray(value) ? value.map(sorted)
    : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value;
  return resealed(id, "outcome", (value) => {
    change(value.result);
    delete value.result.calculationSha256;
    value.result.calculationSha256 = sha(JSON.stringify(sorted(value.result)));
  });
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

/** Every figure of a gap case. The dated rows and the digest of the result are compared apart, because an added receipt is one more row. */
const figures = ({ id, label, notCounted, steps, calculationSha256, tests, ...rest }) =>
  ({ rest: { ...rest, tests: tests.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "steps"))) }, notCounted, steps, tests, named: Boolean(id && label && calculationSha256) });

test("a conditional loan receipt counts as no cash and changes no figure", () => {
  const { rest: plain, notCounted: plainNotCounted, steps: plainSteps, tests: plainTests } = figures(byId(view.gaps, "gap-open"));
  const { rest: conditional, notCounted, steps, tests } = figures(byId(view.gaps, "gap-open-conditional-credit"));
  assert.deepEqual(plainNotCounted, []);
  assert.deepEqual(notCounted, [{ id: "conditional-credit", date: "2027-04-29", state: "conditional", restriction: "unrestricted", instrument: "credit", amountMinor: "6000000", reason: "conditional" }]);
  assert.deepEqual(conditional, plain);
  // The only difference in the dated rows is the receipt itself, with no cash and the opening balance after it.
  assert.deepEqual(steps[0], { id: "conditional-credit", date: "2027-04-29", order: 1, kind: "receipt", instrument: "credit", amountMinor: "6000000", cashDeltaMinor: "0", closingMinor: "0", belowReserve: false });
  assert.deepEqual(steps.slice(1), plainSteps);
  tests.forEach((row, index) => assert.deepEqual(row.steps.filter((step) => step.id !== "conditional-credit"), plainTests[index].steps));
  for (const gap of view.gaps) assert.equal(gap.placeholderSources, true);
});

test("a grant counts as cash only when it is paid and not restricted", () => {
  const { rest: plain, steps: plainSteps } = figures(byId(view.gaps, "gap-open"));
  for (const [id, state, restriction, amountMinor, reason] of [["gap-open-unawarded-grant", "unawarded", "unrestricted", "20000000", "unawarded"],
    ["gap-open-restricted-grant", "settled", "restricted", "4000000", "restricted"]]) {
    const { rest, notCounted, steps } = figures(byId(view.gaps, id));
    assert.deepEqual(notCounted, [{ id: id.slice(9), date: "2027-04-29", state, restriction, instrument: "grant", amountMinor, reason }], id);
    assert.deepEqual(rest, plain, id);
    assert.deepEqual([steps[0].cashDeltaMinor, steps[0].closingMinor], ["0", "0"]);
    assert.deepEqual(steps.slice(1), plainSteps);
    assert.deepEqual(byId(view.gaps, id).counted, []);
  }
  const paid = byId(view.gaps, "gap-open-settled-grant");
  assert.deepEqual([paid.notCounted, paid.counted], [[], [{ id: "settled-grant", date: "2027-04-29", instrument: "grant", amountMinor: "4000000" }]]);
  assert.deepEqual([paid.requirementMinor, paid.first, paid.monthEnds.map((row) => row.balanceMinor)],
    ["2000000", { date: "2027-04-30", amountMinor: "2000000" }, ["-2000000", "-2000000", "-2000000"]]);
  assert.deepEqual(paid.tests.map((row) => [row.amountMinor, row.first, row.closingMinor]), [["6000000", null, "4000000"], ["5999999", null, "3999999"]]);
  // A paid, unrestricted receipt with no cash has no reason the page could give, and a restricted one cannot count.
  for (const change of [(row) => { row.restriction = "unrestricted"; }, (row) => { row.state = "scheduled"; row.restriction = "unrestricted"; }, (row) => { row.restriction = "limited"; }]) {
    assert.throws(() => decodeProjectFunding(recalculated("gap-open-restricted-grant", (result) => {
      for (const steps of [result.base, ...Object.values(result.hypotheticalScenarios)]) change(steps.eventReconciliation.find((row) => row.id === "restricted-grant"));
    })), (error) => error instanceof ZodError || /do not agree/.test(error.message));
  }
  assert.throws(() => decodeProjectFunding(recalculated("gap-open-settled-grant", (result) => { result.base.eventReconciliation[0].restriction = "restricted"; })), /do not agree/);
});

test("payroll before a receipt of the same day is shown in the order the cash moves", () => {
  const payroll = byId(view.gaps, "gap-payroll-same-close");
  assert.deepEqual([payroll.openingMinor, payroll.reserveMinor, payroll.requirementMinor, payroll.closingMinor], ["1500000", "1000000", "4500000", "8500000"]);
  assert.deepEqual([payroll.first, payroll.largest], [{ date: "2027-02-01", amountMinor: "4500000" }, { date: "2027-02-01", amountMinor: "4500000" }]);
  assert.deepEqual(payroll.firstAt, { date: "2027-02-01", order: 2, eventId: "payroll" });
  assert.deepEqual(payroll.steps.map((row) => [row.date, row.order, row.id, row.kind, row.amountMinor, row.cashDeltaMinor, row.closingMinor, row.belowReserve]), [
    ["2027-02-01", 2, "payroll", "payment", "5000000", "-5000000", "-3500000", true],
    ["2027-02-01", 5, "customer-settlement", "receipt", "12000000", "12000000", "8500000", false],
    ["2027-02-01", 6, "unawarded-grant", "receipt", "20000000", "0", "8500000", false],
    ["2027-02-02", 1, "restricted-grant", "receipt", "4000000", "0", "8500000", false],
    ["2027-02-02", 2, "conditional-credit", "receipt", "6000000", "0", "8500000", false],
  ]);
  // Three receipts add no cash, each for its own reason.
  assert.deepEqual(payroll.notCounted.map((row) => [row.id, row.instrument, row.reason]),
    [["unawarded-grant", "grant", "unawarded"], ["restricted-grant", "grant", "restricted"], ["conditional-credit", "credit", "conditional"]]);
  // No period end shows the breach, and the 13 weeks end inside May.
  assert.deepEqual(payroll.monthEnds.map((row) => [row.endExclusive, row.balanceMinor, row.shortfallMinor, row.monthEnd]),
    [["2027-03-01", "8500000", "0", true], ["2027-04-01", "8500000", "0", true], ["2027-05-01", "8500000", "0", true], ["2027-05-03", "8500000", "0", false]]);
  assert.equal(payroll.note, "No period end shows a shortfall. The balance falls below the reserve on 1 Feb 2027, before a receipt of the same day.");
  assert.doesNotMatch(payroll.note, /stays open at every month end/);
  // The late receipt closes at the same balance as the timely one and still leaves the whole breach.
  assert.deepEqual(payroll.tests.map((row) => [row.id, row.order, row.timing, row.amountMinor, row.closingMinor, row.first, row.firstAt]), [
    ["timely-credit", 1, "before", "4500000", "13000000", null, null],
    ["cent-short-equity", 1, "before", "4499999", "12999999", { date: "2027-02-01", amountMinor: "1" }, { date: "2027-02-01", order: 2, eventId: "payroll" }],
    ["late-grant", 3, "after", "4500000", "13000000", { date: "2027-02-01", amountMinor: "4500000" }, { date: "2027-02-01", order: 2, eventId: "payroll" }],
  ]);
  assert.deepEqual(payroll.tests[2].steps.slice(0, 3).map((row) => [row.id, row.order, row.closingMinor, row.belowReserve]),
    [["payroll", 2, "-3500000", true], ["late-grant", 3, "1000000", false], ["customer-settlement", 5, "13000000", false]]);
  for (const gap of view.gaps) for (const row of gap.tests) assert.equal(row.timing, gap.id === "gap-payroll-same-close" && row.id === "late-grant" ? "after" : "before", `${gap.id} ${row.id}`);

  // Figures that disagree are refused even when the digest of the result is made to match them.
  const ladders = (result) => [result.base, ...Object.values(result.hypotheticalScenarios)];
  for (const [name, change] of [
    ["order of payroll and the receipt", (result) => { for (const steps of ladders(result)) { steps.eventReconciliation.find((row) => row.id === "payroll").order = 5; steps.eventReconciliation.find((row) => row.id === "customer-settlement").order = 2; } }],
    ["balance after payroll", (result) => { result.base.eventReconciliation[0].closingMinor = "1000000"; }],
    ["place of the first breach", (result) => { result.base.firstReserveBreach.order = 5; }],
    ["event of the first breach", (result) => { result.base.firstReserveBreach.eventId = "customer-settlement"; }],
    ["place of the lowest balance", (result) => { result.base.minimum.eventId = "customer-settlement"; }],
    ["late receipt moved before payroll in the steps only", (result) => { const rows = result.hypotheticalScenarios["late-grant"].eventReconciliation; [rows[0], rows[1]] = [rows[1], rows[0]]; }],
    ["late receipt counted before payroll", (result) => { result.hypotheticalScenarios["late-grant"].firstReserveBreach = null; result.hypotheticalScenarios["late-grant"].minimumTimelyContributionMinor = "0"; }],
    ["restricted grant counted", (result) => { result.base.eventReconciliation[3].cashDeltaMinor = "4000000"; }],
    ["restricted flag removed", (result) => { for (const steps of ladders(result)) steps.eventReconciliation.find((row) => row.id === "restricted-grant").restriction = "unrestricted"; }],
    ["end of the 13 weeks", (result) => { result.endExclusive = "2027-06-01"; }],
  ]) assert.throws(() => decodeProjectFunding(recalculated("gap-payroll-same-close", change)), /do not agree/, name);
  assert.throws(() => decodeProjectFunding(resealed("gap-payroll-same-close", "input", (value) => { value.contributionScenarios[2].order = 1; })), /do not agree/);
});

test("recorded events must follow the reference code's counting rule, and a test adds one receipt only", () => {
  const ladders = (result) => [result.base, ...Object.values(result.hypotheticalScenarios)];
  const everywhere = (id, change) => (result) => { for (const steps of ladders(result)) change(steps.eventReconciliation.find((row) => row.id === id)); };
  for (const [caseId, name, change] of [
    // A restricted receipt that is only scheduled is not "paid but restricted", so the page has no true sentence for it.
    ["gap-open-restricted-grant", "scheduled restricted receipt", everywhere("restricted-grant", (row) => { row.state = "scheduled"; })],
    ["gap-open-restricted-grant", "unknown receipt state", everywhere("restricted-grant", (row) => { row.state = "promised"; })],
    ["gap-open", "payment in a state the rule does not know", everywhere("pay-april", (row) => { row.state = "planned"; })],
    // The rows of a test table are the base events: one changed only there is refused, even with every balance unchanged.
    ["gap-payroll-same-close", "event renamed in one test only", (result) => { result.hypotheticalScenarios["late-grant"].eventReconciliation.find((row) => row.id === "payroll").sourceRef = "another-source"; }],
    ["gap-payroll-same-close", "amount changed in one test only", (result) => { result.hypotheticalScenarios["late-grant"].eventReconciliation.find((row) => row.id === "unawarded-grant").amountMinor = "1"; }],
    ["gap-payroll-same-close", "test cash that is not hypothetical", (result) => { result.hypotheticalScenarios["late-grant"].eventReconciliation.find((row) => row.id === "late-grant").state = "settled"; }],
  ]) assert.throws(() => decodeProjectFunding(recalculated(caseId, change)), /do not agree/, name);
});

test("the digest of each result is checked and is the reference code's own", () => {
  assert.equal(view.gaps.length, 7);
  for (const gap of view.gaps) {
    const { result } = JSON.parse(raw.cases.find((item) => item.id === gap.id).outcome.json);
    assert.equal(gap.calculationSha256, result.calculationSha256);
    assert.match(gap.calculationSha256, /^[a-f0-9]{64}$/);
  }
  assert.equal(new Set(view.gaps.map((gap) => gap.calculationSha256)).size, view.gaps.length);
  // A result changed in a way every other check accepts (a source label) no longer matches its digest.
  assert.throws(() => decodeProjectFunding(resealed("gap-open", "outcome", (value) => { value.result.sources.dated.runId = "another-run"; })), /do not agree/);
  assert.throws(() => decodeProjectFunding(resealed("gap-open", "outcome", (value) => { value.result.calculationSha256 = "0".repeat(64); })), /do not agree/);
  assert.doesNotThrow(() => decodeProjectFunding(recalculated("gap-open", (result) => { result.sources.dated.runId = "another-run"; })));
});

test("a refused funding gap input gives a reason read from the input, and no amount", () => {
  assert.deepEqual(view.refusedGaps.map((row) => [row.id, row.code, row.reason, row.changed]), [
    ["gap-refused-other-project", "SOURCE_CONTEXT_MISMATCH", "The two schedules name different projects.", "Project: fictional-project in the dated schedule, another-fictional-project in the monthly plan."],
    ["gap-refused-other-currency", "SOURCE_CONTEXT_MISMATCH", "The two schedules are in different currencies.", "Currency: USD in the dated schedule, EUR in the monthly plan."],
    ["gap-refused-plan-mismatch", "MONTHLY_OVERLAP_MISMATCH", "The receipts and payments in the monthly plan are not the ones the dated events give for the same period. The net amount is the same, and that is not enough.",
      "1 Feb 2027 to 28 Feb 2027: the plan has receipts USD 120,000.01 and payments USD 50,000.01; the dated events give USD 120,000.00 and USD 50,000.00."],
    ["gap-refused-later-cutoff", "LOOK_AHEAD_CUTOFF", "The cutoff date of the schedules is later than the start of the 13 weeks.", "Cutoff 2 Feb 2027; start 1 Feb 2027."],
    ["gap-refused-same-order", "AMBIGUOUS_INTRADAY_ORDER", "Two events have the same date and the same place in the day, so their order is not known.", "payroll and customer-settlement: 1 Feb 2027, place 2 in the day."],
  ]);
  for (const row of view.refusedGaps) {
    assert.deepEqual(Object.keys(row).sort(), ["changed", "code", "id", "label", "reason"]);
    assert.ok(!view.gaps.some((gap) => gap.id === row.id));
    assert.ok(view.digests.some((item) => item.id === row.id));
  }
  // The reason is not taken from the label: the same label over an input with another fault reads as that fault.
  const entity = resealed("gap-refused-other-project", "input", (value) => { value.monthlySource.projectId = value.datedSource.projectId; value.monthlySource.entityId = "another-fictional-entity"; });
  assert.equal(byId(decodeProjectFunding(entity).refusedGaps, "gap-refused-other-project").reason, "The two schedules name different entities.");
  // An input that does not show the stated cause is refused, and so are an unknown code, another field and a refusal with a result.
  for (const [id, part, change] of [
    ["gap-refused-other-project", "input", (value) => { value.monthlySource.projectId = value.datedSource.projectId; }],
    ["gap-refused-other-currency", "outcome", (value) => { value.code = "LOOK_AHEAD_CUTOFF"; value.field = "cutoff"; }],
    ["gap-refused-later-cutoff", "input", (value) => { value.datedSource.cutoff = "2027-02-01"; value.monthlySource.cutoff = "2027-02-01"; }],
    ["gap-refused-later-cutoff", "input", (value) => { value.monthlySource.cutoff = "2027-02-03"; }],
    ["gap-refused-same-order", "input", (value) => { value.events[1].order = 5; }],
    ["gap-refused-same-order", "input", (value) => { value.events[1].id = "payroll"; }],
    ["gap-refused-plan-mismatch", "input", (value) => { value.monthlySlices[0].receiptsMinor = "12000000"; value.monthlySlices[0].paymentsMinor = "5000000"; }],
    ["gap-refused-plan-mismatch", "input", (value) => { value.events[1].order = 2; }],
    ["gap-refused-plan-mismatch", "outcome", (value) => { value.field = "events"; }],
    ["gap-refused-same-order", "outcome", (value) => { value.code = "EVENT_LIMIT"; }],
    ["gap-refused-same-order", "outcome", (value) => { value.result = JSON.parse(raw.cases.find((item) => item.id === "gap-payroll-same-close").outcome.json).result; }],
    ["gap-refused-other-project", "outcome", (value) => { value.amountMinor = "4500000"; }],
  ]) assert.throws(() => decodeProjectFunding(resealed(id, part, change)), (error) => error instanceof ZodError || /do not agree/.test(error.message), `${id} ${part} ${change}`);
  // Refused cases do not stand in for a computed one.
  const onlyRefused = structuredClone(raw);
  onlyRefused.cases = onlyRefused.cases.filter((item) => item.kind !== "gap" || item.id.startsWith("gap-refused-"));
  assert.throws(() => decodeProjectFunding(onlyRefused), /do not agree/);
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
