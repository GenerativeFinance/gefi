import { test } from "node:test";
import assert from "node:assert/strict";
import { baselineDraft } from "../m8/model-workspace.ts";
import { calculateRunwayForm } from "./runway-inputs.ts";
import { KEPT_KEY, changedFrom, keepRecord, readKept, readStorage, recordValues, removeKept, writeKept } from "./runway-keep.ts";

const three = () => {
  const r = calculateRunwayForm({ ...baselineDraft(), "A-03": "3" }, 7);
  assert.ok(r.ok);
  return r.run;
};
const KEPT_AT = "2026-12-10T09:00:00.000Z";

test("a kept 3% result restores the same result under its own ID", () => {
  const run = three();
  const record = keepRecord(run, KEPT_AT);
  assert.equal(record.format, "gefi.public-kept-result.v1");
  assert.equal(record.inputs.length, 6);
  const read = readKept(JSON.stringify(record), run.id);
  assert.equal(read.kind, "restored");
  assert.equal(read.run.id, run.id);
  assert.notEqual(read.run.id, "RUN-2291");
  assert.equal(read.run.assumptionVersion, run.assumptionVersion);
  assert.equal(read.record.summary.runway, "20");
  assert.equal(read.record.summary.firstNegative.label, "Sep 2028");
  assert.equal(Math.round(read.record.summary.firstNegative.cash), -179205);
  assert.equal(Math.round(read.record.summary.closing), -927715);
  assert.deepEqual(recordValues(record), { ...baselineDraft(), "A-03": "3" });
});

test("a tampered closing cash does not reproduce and lists both values", () => {
  const run = three();
  const record = keepRecord(run, KEPT_AT);
  record.summary.closing = -680627;
  const read = readKept(JSON.stringify(record), run.id);
  assert.equal(read.kind, "mismatch");
  assert.deepEqual(read.differences, [{ field: "Closing cash, Dec 2028", kept: "−680,627 USD", recalculated: "−927,715 USD" }]);
});

test("an earlier model version is read only; another ID or bad text is not a result", () => {
  const run = three();
  const record = { ...keepRecord(run, KEPT_AT), modelVersion: "1.2" };
  assert.equal(readKept(JSON.stringify(record), run.id).kind, "version");
  assert.equal(readKept(JSON.stringify(keepRecord(run, KEPT_AT)), "LOCAL-RUN-other").kind, "missing");
  assert.equal(readKept(null, run.id).kind, "missing");
  assert.equal(readKept("{not json", run.id).kind, "unreadable");
  assert.equal(readKept(JSON.stringify({ format: "x" }), run.id).kind, "unreadable");
  const short = keepRecord(run, KEPT_AT);
  short.inputs = short.inputs.slice(1);
  assert.equal(readKept(JSON.stringify(short), run.id).kind, "unreadable");
});

test("changedFrom names the fields that differ from the kept inputs", () => {
  const record = keepRecord(three(), KEPT_AT);
  assert.equal(changedFrom(record, { ...baselineDraft(), "A-03": "4" }), "You changed growth from 3 to 4.");
  assert.equal(changedFrom(record, { ...baselineDraft(), "A-03": "3" }), "");
});

test("storage that refuses writes reports failure instead of throwing", () => {
  const record = keepRecord(three(), KEPT_AT);
  const blocked = { setItem() { throw new Error("QuotaExceededError"); }, getItem() { throw new Error("SecurityError"); }, removeItem() { throw new Error("SecurityError"); } };
  assert.equal(writeKept(blocked, record), false);
  assert.equal(readStorage(blocked), null);
  assert.equal(removeKept(blocked), false);
  const map = new Map();
  const ok = { setItem: (k, v) => map.set(k, v), getItem: (k) => map.get(k) ?? null, removeItem: (k) => map.delete(k) };
  assert.equal(writeKept(ok, record), true);
  assert.equal(readStorage(ok), JSON.stringify(record));
  assert.ok(map.has(KEPT_KEY));
  assert.equal(removeKept(ok), true);
  assert.equal(readStorage(ok), null);
});
