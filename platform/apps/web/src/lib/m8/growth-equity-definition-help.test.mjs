import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  growthEquityDefinitionAvailability,
  growthEquityDefinitionEvidence as help,
  growthEquityDefinitionSourceHref,
} from "./growth-equity-definition-help.ts";
import { formatMinor } from "./report-format.ts";

const bytes = readFileSync(new URL("../../../../../evaluation/results/growth-equity-result-validation/observed-7cb87dcf.json", import.meta.url));
const report = JSON.parse(bytes);
const sourceCase = id => report.cases.find(item => item.id === id);

test("help is bound to the exact #825 report and its three source locations", () => {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "b8e4376b9b493ebf65e3ae6fdbe4a738d772df87b6b3be2c36d39816afa7e31c");
  assert.equal(help.source.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(help.source.revision, "f5d37c71b86051d3e88bd628cb90dc1afba2a066");
  assert.equal(help.source.implementationRevision, report.sourceRevision);
  for (const item of [...help.fundingExamples, help.preferenceExample]) {
    const index = Number(item.sourcePointer.split("/").at(-1));
    assert.equal(report.cases[index].id, item.id);
    assert.equal(bytes.toString().split("\n")[item.sourceLine - 1].trim(), `"id": "${item.id}",`);
    assert.equal(growthEquityDefinitionSourceHref(item.sourceLine),
      `https://github.com/GenerativeFinance/gefi/blob/${help.source.revision}/${help.source.path}#L${item.sourceLine}`);
  }
});

test("funding help copies retained input and output values without substituting an exit scenario", () => {
  for (const item of help.fundingExamples) {
    const record = sourceCase(item.id);
    for (const field of ["entryDate", "exitDate", "priceMinorPerUnit", "primaryUnits", "secondaryUnits", "issuerOpeningCashMinor", "issuerFeesMinor", "investorFeesMinor"])
      assert.equal(item[field], record.input[field], `${item.id}/${field}`);
    for (const field of ["currency", "minorDigits", "modelVersion", "issuerGrossPrimaryMinor", "secondarySellerProceedsMinor", "issuerClosingCashMinor", "postRoundUnits"])
      assert.equal(item[field], record.validation.output[field], `${item.id}/${field}`);
  }
});

test("the same 200-minor-unit purchase distinguishes company funding, seller liquidity and share issuance", () => {
  const [primary, secondary] = help.fundingExamples;
  assert.deepEqual([primary.id, secondary.id], ["primary-only", "secondary-only"]);
  for (const item of [primary, secondary]) {
    assert.equal(item.currency, "USD");
    assert.equal(item.minorDigits, 2);
    assert.equal(item.issuerOpeningCashMinor, "50");
    assert.equal(item.issuerFeesMinor, "0");
    assert.equal(item.investorFeesMinor, "0");
    assert.equal(BigInt(item.priceMinorPerUnit) * (BigInt(item.primaryUnits) + BigInt(item.secondaryUnits)), 200n);
  }
  assert.deepEqual([primary.issuerGrossPrimaryMinor, primary.secondarySellerProceedsMinor, primary.issuerClosingCashMinor, primary.postRoundUnits], ["200", "0", "250", "120"]);
  assert.deepEqual([secondary.issuerGrossPrimaryMinor, secondary.secondarySellerProceedsMinor, secondary.issuerClosingCashMinor, secondary.postRoundUnits], ["0", "200", "50", "100"]);
  assert.equal(formatMinor(primary.issuerGrossPrimaryMinor, primary.minorDigits, primary.currency), "USD 2.00");
  assert.equal(formatMinor(secondary.issuerGrossPrimaryMinor, secondary.minorDigits, secondary.currency), "USD 0.00");
});

test("preference explanation retains the supplied non-participating right and recorded election", () => {
  const item = help.preferenceExample;
  const record = sourceCase("primary-below-breakpoint");
  assert.deepEqual(item.terms, record.input.primaryPreference);
  assert.deepEqual(item.terms, { conversionRight: "elect_common", kind: "non_participating", participationCapMultiplePpm: null, preferenceMultiplePpm: 1000000 });
  assert.equal(item.primaryElection, record.validation.output.exitWaterfall.classes[0].election);
  assert.equal(item.primaryElection, "preference");
  assert.deepEqual([item.exitEquityProceedsMinor, item.primaryPreferenceClaimMinor, item.primaryPayoutMinor, item.remainingCommonPayoutMinor], ["600", "200", "200", "400"]);
  assert.equal(item.primaryPayoutMinor, record.observedClassPayouts.investorPrimary);
  assert.equal(item.remainingCommonPayoutMinor, record.observedClassPayouts.remainingCommon);
  assert.equal(BigInt(item.primaryPayoutMinor) + BigInt(item.remainingCommonPayoutMinor), BigInt(item.exitEquityProceedsMinor));
});

test("availability labels distinguish numerical evidence from execution and predictive measurement", () => {
  assert.equal(report.scope, "public_authored_synthetic_numerical_conformance");
  assert.equal(help.source.scope, report.scope);
  assert.equal(help.source.admissionStatus, report.admissionStatus);
  assert.equal(report.admissionStatus, "not_admitted");
  assert.equal(help.source.experimentStatus, report.experimentStatus);
  assert.deepEqual(growthEquityDefinitionAvailability, [
    { label: "Recorded examples", value: "Available · synthetic numerical evidence" },
    { label: "Authorized execution", value: "Unavailable on this definition page" },
    { label: "Predictive performance", value: "Not measured by these examples" },
  ]);
});
