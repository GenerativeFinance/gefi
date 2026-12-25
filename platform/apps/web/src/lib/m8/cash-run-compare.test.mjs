import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { compareCashRuns, verifyCashRunBytes } from "./cash-run-compare.ts";

const MONTHS = ["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01"];
/** One stored run: 10,000.00 opening, 1,000.00 in and `payments` out each month, as the browser fixture's burn plan. */
function run(runId, modelVersion, payments, change = {}) {
  let cash = 1000000n;
  const periods = MONTHS.slice(0, -1).map((startDate, index) => {
    const openingMinor = cash.toString();
    cash += 100000n - BigInt(payments);
    return { startDate, endExclusive: MONTHS[index + 1], openingMinor, inflowsMinor: "100000", outflowsMinor: String(payments), closingMinor: cash.toString() };
  });
  const points = [{ date: MONTHS[0], closingMinor: "1000000" }, ...periods.map((period, index) => ({ date: `2026-0${index + 1}-28`, closingMinor: period.closingMinor }))];
  const at = points.findIndex((point) => BigInt(point.closingMinor) <= 0n);
  const document = { runId, manifestId: "m".repeat(64), scope: { projectId: "project-1" }, input: { thresholdMinor: "400000" },
    result: { currency: "USD", minorDigits: 2, numericsVersion: "cash-flow-1.0.0", periods, points,
      zeroCashCrossing: at < 0 ? { status: "not_reached", date: null, pointIndex: null } : { status: "observed", date: points[at].date, pointIndex: at } } };
  return { runId, modelVersion, currency: "USD", minorDigits: 2, periods, document, ...change };
}
const original = () => run("run-a", 1, 250000);
const recalculated = () => run("run-b", 2, 300000);

test("each period's difference is the recalculated closing less the original, in exact minor units", () => {
  const result = compareCashRuns(original(), recalculated());
  assert.equal(result.state, "compared");
  // Worked by hand: 1,500.00 leaves each month before, 2,000.00 after, so the gap grows by 500.00 a month.
  assert.deepEqual(result.rows.map((row) => [row.startDate, row.originalMinor, row.recalculatedMinor, row.differenceMinor]), [
    ["2026-01-01", "850000", "800000", "-50000"], ["2026-02-01", "700000", "600000", "-100000"], ["2026-03-01", "550000", "400000", "-150000"],
    ["2026-04-01", "400000", "200000", "-200000"], ["2026-05-01", "250000", "0", "-250000"], ["2026-06-01", "100000", "-200000", "-300000"],
  ]);
  assert.deepEqual([result.original.firstBelowZero, result.original.lowest], ["None in this run", { date: "2026-06-28", closingMinor: "100000" }]);
  assert.deepEqual([result.recalculated.firstBelowZero, result.recalculated.lowest], ["2026-06-28", { date: "2026-06-28", closingMinor: "-200000" }]);
  // The other direction has the opposite sign, and amounts beyond the safe integer range stay exact.
  assert.equal(compareCashRuns(recalculated(), original()).rows[5].differenceMinor, "300000");
  const large = (id, closing) => { const value = run(id, 1, 250000); value.periods[0].closingMinor = closing; return value; };
  assert.equal(compareCashRuns(large("a", "-9007199254740993"), large("b", "9007199254740993")).rows[0].differenceMinor, "18014398509481986");
});

test("runs that do not measure the same thing over the same periods are refused with the reason", () => {
  const other = (change) => { const value = recalculated(); change(value); return value; };
  const cases = [
    [other((value) => { value.currency = "EUR"; }), /currencies differ: USD and EUR/],
    [other((value) => { value.minorDigits = 0; }), /decimal places differs/],
    [other((value) => { value.periods = value.periods.slice(0, 4); }), /horizons differ: 6 and 4 periods/],
    [other((value) => { value.periods = value.periods.map((period) => ({ ...period, startDate: period.startDate.replace("2026", "2027") })); }), /start dates differ/],
    [other((value) => { value.periods[2] = { ...value.periods[2], endExclusive: "2026-04-02" }; }), /period boundaries differ/],
    [other((value) => { value.document.input.thresholdMinor = "0"; }), /thresholds differ/],
    [other((value) => { delete value.document.input; }), /does not record its cash threshold/],
    [other((value) => { value.document.result.numericsVersion = "cash-flow-2.0.0"; }), /calculation versions differ: cash-flow-1\.0\.0 and cash-flow-2\.0\.0/],
    [other((value) => { delete value.document.result.numericsVersion; }), /does not name its calculation version/],
    [other((value) => { value.periods = []; }), /records no periods/],
    [original(), /same run/],
  ];
  for (const [second, reason] of cases) {
    const result = compareCashRuns(original(), second);
    assert.equal(result.state, "refused");
    assert.match(result.reason, reason);
    assert.ok(!("rows" in result));
  }
});

test("dated balances that cannot be read leave the period comparison and say so", () => {
  const second = recalculated();
  delete second.document.result.points;
  const result = compareCashRuns(original(), second);
  assert.equal(result.state, "compared");
  assert.deepEqual([result.recalculated.firstBelowZero, result.recalculated.lowest], ["Unavailable", null]);
  assert.match(result.recalculated.note, /no usable dated balances/);
});

test("stored bytes are shown only when digest, run, manifest and project all match", async () => {
  const { document } = recalculated();
  const bytes = new TextEncoder().encode(JSON.stringify(document));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const record = { runId: "run-b", manifest: { manifestId: document.manifestId }, receipt: { id: "r", modelVersionId: "v", artifact: { sha256, bytes: bytes.length } }, wire: { status: "passed" } };
  const verified = await verifyCashRunBytes("run-b", "project-1", record, bytes.buffer);
  assert.equal(verified.ok, true);
  assert.deepEqual([verified.document.runId, verified.result.periods.length, verified.text.length], ["run-b", 6, bytes.length]);
  const wrongDigest = { ...record, receipt: { ...record.receipt, artifact: { ...record.receipt.artifact, sha256: "0".repeat(64) } } };
  assert.deepEqual(await verifyCashRunBytes("run-b", "project-1", wrongDigest, bytes.buffer), { ok: false, kind: "integrity" });
  assert.deepEqual(await verifyCashRunBytes("run-b", "project-1", { ...record, receipt: null }, bytes.buffer), { ok: false, kind: "integrity" });
  assert.deepEqual(await verifyCashRunBytes("run-a", "project-1", record, bytes.buffer), { ok: false, kind: "identity" });
  assert.deepEqual(await verifyCashRunBytes("run-b", "project-2", record, bytes.buffer), { ok: false, kind: "identity" });
  assert.deepEqual(await verifyCashRunBytes("run-b", "project-1", { ...record, manifest: { manifestId: "n".repeat(64) } }, bytes.buffer), { ok: false, kind: "identity" });
  // Bytes with the right digest and no periods are not a result.
  const empty = new TextEncoder().encode(JSON.stringify({ ...document, result: { currency: "USD", minorDigits: 2, periods: [] } }));
  const emptyRecord = { ...record, receipt: { ...record.receipt, artifact: { ...record.receipt.artifact, sha256: createHash("sha256").update(empty).digest("hex") } } };
  assert.deepEqual(await verifyCashRunBytes("run-b", "project-1", emptyRecord, empty.buffer), { ok: false, kind: "integrity" });
  await assert.rejects(verifyCashRunBytes("run-b", "project-1", record, new TextEncoder().encode("not json").buffer));
});
