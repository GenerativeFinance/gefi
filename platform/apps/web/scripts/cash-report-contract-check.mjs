import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { checkCashReceipt } from "../src/lib/m8/cash-receipt.ts";
import { prepareCashReport } from "../src/lib/m8/cash-report.ts";
import { formatMinor } from "../src/lib/m8/authorized-cash.ts";

const fixture = name => new URL(`fixtures/cash-receipt/${name}.json`, import.meta.url);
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

