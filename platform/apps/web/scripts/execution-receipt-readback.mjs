// Retained-file inspection only: imports no trainer, scorer or simulator.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { checkExecutionEvidence, executionSources, selectExecutionRecord } from "../src/lib/m8/execution-receipt.ts";

const evidence = await checkExecutionEvidence();
const checks = [];
function check(label, expected, observed) {
  assert.deepEqual(observed, expected, label);
  checks.push({ label, expected, observed, status: "passed" });
}
for (const expected of executionSources.reference.expected) {
  const id = `${executionSources.report.attemptId}/${expected.key}/learned`;
  const { record } = selectExecutionRecord(evidence, id);
  for (const field of ["requestedQuantity", "executedQuantity", "unfilledQuantity", "horizonMs", "policyVersion"])
    check(`${expected.key}/${field}`, expected[field], record[field]);
  check(`${expected.key}/horizonBuckets`, expected.horizonBuckets, record.plannedHorizonBuckets);
  check(`${expected.key}/parentConservation`, 10, record.executedQuantity + record.unfilledQuantity);
}
const interrupted = evidence.records.at(-1);
for (const [field, expected] of Object.entries({ status: "interrupted", requestedQuantity: 10, executedQuantity: 2,
  unfilledQuantity: 8, horizonMs: 500, observedBuckets: 1, policyVersion: "execution-completion-policy-1.0.0",
  benchmark: null, shortfallMinor: null, penalizedCostBps: null })) check(`interrupted/${field}`, expected, interrupted[field]);
for (const source of evidence.sources) check(`byte-sha256/${source.path}`, source.sha256,
  createHash("sha256").update(readFileSync(new URL(`../../../${source.path}`, import.meta.url))).digest("hex"));
check("empiricalExperimentStatus", "not_run", evidence.empiricalStatus);
check("sharedAdmission", "not_admitted", evidence.admission);
console.log(JSON.stringify({ scope: "synthetic_readback_not_scoring", sourceBase: "3ce79cc8330aeb5c4dd954d3d1f8653c2fcf797a",
  runtime: process.version, status: "passed", checked: checks.length, records: evidence.records, checks }, null, 2));
