import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkCashReceipt } from "./cash-receipt.ts";
import { prepareCashReport } from "./cash-report.ts";
import { formatMinor } from "./authorized-cash.ts";

const fixture = name => new URL(`../../../scripts/fixtures/cash-receipt/${name}.json`, import.meta.url);
const settings = { purpose: "Cash planning", audience: "Board review", classification: "synthetic" };
async function matched() {
  const record = new File([await readFile(fixture("baseline-run"))], "run.json");
  const artifact = new File([await readFile(fixture("baseline-artifact"))], "artifact.json");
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
    assert.equal(formatMinor(report.result.periods[0].openingMinor, report.result.minorDigits, report.result.currency), "90,071,992,547,409.93 USD");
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

test("declared currency scales zero through six preserve exact tiny and large signed amounts", () => {
  for (const [amount, scale, currency, expected] of [
    ["1234", 0, "JPY", "1,234 JPY"],
    ["-1", 1, "USD", "-0.1 USD"],
    ["-1", 2, "USD", "-0.01 USD"],
    ["1234", 3, "KWD", "1.234 KWD"],
    ["0", 4, "USD", "0.0000 USD"],
    ["1", 5, "USD", "0.00001 USD"],
    ["-9007199254740993", 6, "USD", "-9,007,199,254.740993 USD"],
  ]) assert.equal(formatMinor(amount, scale, currency), expected);
});
