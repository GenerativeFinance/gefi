import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CASH_FILE_LIMIT, checkCashReceipt } from "../src/lib/m8/cash-receipt.ts";
import { cashReportText, checkSavedCashReport, prepareCashReport } from "../src/lib/m8/cash-report.ts";
import { crossingNotes, figureSources, formatAmount, formatMinor, reportConclusion } from "../src/lib/m8/report-format.ts";

const fixture = name => new URL(`fixtures/cash-receipt/${name}.json`, import.meta.url);
const settings = { purpose: "Cash planning", audience: "Board review", classification: "synthetic" };
async function matched(name = "baseline") {
  const record = new File([await readFile(fixture(`${name}-run`))], "run.json");
  const artifact = new File([await readFile(fixture(`${name}-artifact`))], "artifact.json");
  const receipt = await checkCashReceipt(record, artifact);
  assert.equal(receipt.kind, "match");
  return { record, receipt };
}

test("private report retains exact matched values, identity and unavailable sharing for both draft audiences", async () => {
  const { record, receipt } = await matched();
  const before = structuredClone(receipt);
  for (const audience of ["Finance team", "Board review"]) {
    const report = await prepareCashReport(record, receipt, { ...settings, audience });
    assert.equal(report.source.runId, receipt.run.runId);
    assert.deepEqual(report.source.artifact, receipt.run.receipt.artifact);
    assert.equal(report.review, "unreviewed");
    assert.equal(report.sharingAuthorization, "unavailable");
    assert.equal(report.result.periods[0].openingMinor, "9007199254740993");
    assert.equal(formatMinor(report.result.periods[0].openingMinor, report.result.minorDigits, report.result.currency), "USD 90,071,992,547,409.93");
    assert.equal(JSON.parse(JSON.stringify(report)).result.periods[0].openingMinor, "9007199254740993");
    assert.deepEqual(report.assumptions, JSON.parse(await record.text()).manifest.body.parameters.input);
  }
  assert.deepEqual(receipt, before);
});

test("report refuses changed assumptions even when the previously matched receipt is retained", async () => {
  const { record, receipt } = await matched();
  const changed = JSON.parse(await record.text());
  changed.manifest.body.parameters.input.growthPpm = 9;
  await assert.rejects(prepareCashReport(new File([JSON.stringify(changed)], "changed.json"), receipt, settings));
});

test("retained JSON and print-format cash figures agree for every period and subtotal", async () => {
  const { record, receipt } = await matched();
  const saved = JSON.parse(JSON.stringify(await prepareCashReport(record, receipt, settings)));
  const { result } = saved;
  assert.deepEqual(saved.assumptions, JSON.parse(await record.text()).manifest.body.parameters.input);
  assert.equal(result.periods.length, 24);

  let cash = BigInt(saved.assumptions.openingCashMinor);
  let inflows = 0n;
  let outflows = 0n;
  for (const period of result.periods) {
    const [opening, incoming, outgoing, closing] = ["openingMinor", "inflowsMinor", "outflowsMinor", "closingMinor"]
      .map(field => {
        const printValue = formatAmount(period[field], result.minorDigits);
        assert.match(printValue, /^−?(?:[0-9]{1,3}(?:,[0-9]{3})*)\.[0-9]{2}$/);
        const displayedMinor = BigInt(printValue.replace("−", "-").replace(/[,.]/g, ""));
        assert.equal(displayedMinor, BigInt(period[field]));
        return displayedMinor;
      });
    assert.equal(opening, cash);
    assert.equal(closing, opening + incoming - outgoing);
    inflows += incoming;
    outflows += outgoing;
    cash = closing;
  }
  // Independent Decimal replay of the frozen artifact from its supplied opening cash and monthly flows.
  assert.equal(inflows, 390826070n);
  assert.equal(outflows, 1320000000n);
  assert.equal(cash, 9007198325567063n);
  assert.match(reportConclusion(result, saved.assumptions.thresholdMinor), /cash closes at USD 90,071,983,255,670\.63\./);
});

// #1552: where the figures come from.
test("every named source field resolves in the artifact and prints its exact value", async () => {
  const { record, receipt } = await matched();
  const { result, assumptions } = await prepareCashReport(record, receipt, settings);
  const artifact = JSON.parse(await readFile(fixture("baseline-artifact"), "utf8"));
  const resolve = path => path.split(/[.[\]]+/).filter(Boolean).reduce((value, key) => value[key], artifact);
  const rows = figureSources(result, assumptions.thresholdMinor);
  assert.equal(rows.length, 4);
  for (const row of rows) for (const field of row.fields) {
    const value = resolve(field);
    assert.notEqual(value, undefined, field);
    assert.ok(row.exact.includes(value ?? "No date"), field);
  }
  assert.equal(rows[0].fields[0], "result.periods[23].closingMinor");
  assert.equal(rows[1].exact, "9007199254740993 ÷ 45000000");
  assert.deepEqual(crossingNotes(result, assumptions.thresholdMinor), []);
});

// #1552: reopening a saved report.
const saved = (value, name = "saved.json") => new File([value], name);
async function savedText() {
  const { record, receipt } = await matched();
  const text = cashReportText(await prepareCashReport(record, receipt, settings));
  return { text, check: value => checkSavedCashReport(saved(value), record, receipt) };
}

test("an unchanged saved report matches byte for byte, for both source runs", async () => {
  for (const name of ["baseline", "alternate"]) {
    const { record, receipt } = await matched(name);
    const text = cashReportText(await prepareCashReport(record, receipt, settings));
    const check = await checkSavedCashReport(saved(text), record, receipt);
    assert.equal(check.kind, "match");
    assert.match(check.sha256, /^[0-9a-f]{64}$/);
  }
});

test("each changed value in a saved report is named with both values", async () => {
  const { text, check } = await savedText();
  for (const [field, change] of [
    ["result.periods[23].closingMinor", report => { report.result.periods[23].closingMinor = "9007198325567064"; }],
    ["result.periods[0].inflowsMinor", report => { report.result.periods[0].inflowsMinor = "-10000000"; }],
    ["result.periods[3].startDate", report => { report.result.periods[3].startDate = "2027-04-02"; }],
    ["assumptions.growthPpm", report => { report.assumptions.growthPpm = 9; }],
    ["review", report => { report.review = "approved"; }],
    ["sharingAuthorization", report => { report.sharingAuthorization = "granted"; }],
    ["source.receiptId", report => { delete report.source.receiptId; }],
    ["approvedBy", report => { report.approvedBy = "someone"; }],
    ["result.periods[24]", report => { report.result.periods.push({}); }],
    ["result.periods", report => { report.result.periods = "none"; }],
    ["source.runId", report => { report.source.runId = 7; }],
  ]) {
    const report = JSON.parse(text);
    change(report);
    const result = await check(JSON.stringify(report, null, 2) + "\n");
    assert.equal(result.kind, "mismatch", field);
    assert.deepEqual([result.total, result.differences.map(item => item.field)], [1, [field]]);
  }
  const report = JSON.parse(text);
  report.result.periods[23].closingMinor = "9007198325567064";
  assert.deepEqual((await check(JSON.stringify(report))).differences[0], {
    field: "result.periods[23].closingMinor",
    saved: "USD 90,071,983,255,670.64 (9007198325567064)",
    rebuilt: "USD 90,071,983,255,670.63 (9007198325567063)",
  });
  report.result.periods = Array(200).fill("9".repeat(1000));
  const many = await check(JSON.stringify(report));
  assert.deepEqual([many.total, many.differences.length], [200, 50]);
  assert.ok(many.differences[0].saved.length <= 121);
});

test("changed bytes with the same values are their own result, not a match", async () => {
  const { text, check } = await savedText();
  const reordered = Object.fromEntries(Object.entries(JSON.parse(text)).reverse());
  for (const changed of [
    text.trimEnd(),
    JSON.stringify(JSON.parse(text)),
    JSON.stringify(reordered, null, 2) + "\n",
    "\ufeff" + text,
    // A repeated field: JSON readers keep the last value and drop the first without a warning.
    text.replace('"review": "unreviewed"', '"review": "approved",\n  "review": "unreviewed"'),
  ]) assert.equal((await check(changed)).kind, "resaved");
});

test("a report from another run, another kind of file and unreadable files are refused", async () => {
  const { text, check } = await savedText();
  const other = await matched("alternate");
  const otherText = cashReportText(await prepareCashReport(other.record, other.receipt, settings));
  const another = await check(otherText);
  assert.deepEqual([another.kind, another.savedRunId], ["another-run", other.receipt.run.runId]);
  for (const [value, message] of [
    [new Uint8Array(CASH_FILE_LIMIT + 1), /at most 4 MiB/],
    [new Uint8Array([0x7b, 0xff, 0x7d]), /UTF-8 JSON/],
    ["{", /UTF-8 JSON/],
    ["", /UTF-8 JSON/],
    ["null", /not a private cash report/],
    ["[]", /not a private cash report/],
    ['{"format":"gefi.local-demo-report.v1"}', /not a private cash report/],
    [text.replace('"Board review"', '"Everyone"'), /purpose, audience or source classification/],
    [text.replace('"Board review"', "7"), /purpose, audience or source classification/],
  ]) {
    const result = await check(value);
    assert.equal(result.kind, "error");
    assert.match(result.message, message);
  }
});

test("a changed audience cannot be detected, so the result returns what the file says", async () => {
  const { text, check } = await savedText();
  const result = await check(text.replace('"Board review"', '"Finance team"'));
  assert.equal(result.kind, "match");
  assert.equal(result.settings.audience, "Finance team");
});
