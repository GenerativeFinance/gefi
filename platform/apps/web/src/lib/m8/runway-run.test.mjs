import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture, pinnedReceipt, scope } from "../../../scripts/fixtures/gfm38-workspace-runway.mjs";
import { prepareRunwayRequest, reopenRunway, requestRunway } from "./runway-run.ts";

function stub(t, item, options = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    calls.push({ path, init });
    if (init.method === "POST") return Response.json(options.response ?? item.response, { status: 201 });
    if (!path.endsWith("/artifact")) return Response.json(options.receipt ?? item.receipt);
    return new Response(options.bytes ?? item.bytes, { status: options.status ?? 200, headers: {
      "x-content-sha256": item.receipt.artifact.sha256,
    } });
  });
  return calls;
}
const signal = () => new AbortController().signal;

test("run request and exact reopened #726 receipt bind the same identities", async (t) => {
  const item = fixture();
  assert.deepEqual(item.receipt, pinnedReceipt);
  const calls = stub(t, item);
  const body = prepareRunwayRequest(JSON.stringify(item.request));
  const run = await requestRunway(scope, body, "runway-idempotency-1", signal());
  const fresh = await reopenRunway(scope, run.receipt.id, signal(), run.receipt);
  const historical = await reopenRunway(scope, item.receipt.id, signal());
  assert.deepEqual(fresh, historical);
  assert.deepEqual(calls.map(({ init }) => init.method ?? "GET"), ["POST", "GET", "GET", "GET", "GET"]);
  assert.equal(calls[0].init.headers["Idempotency-Key"], "runway-idempotency-1");
  assert.equal(JSON.parse(calls[0].init.body).proofRequired, false);
  const p = fresh.output.projection;
  assert.deepEqual(p.periods.map(({ openingMinor, inflowsMinor, outflowsMinor, closingMinor }) =>
    [openingMinor, inflowsMinor, outflowsMinor, closingMinor]), [
    ["100000", "0", "46000", "54000"], ["54000", "60000", "67200", "46800"], ["46800", "10000", "63800", "-7000"],
  ]);
  assert.deepEqual(p.points.filter((x) => x.date === "2026-02-15").map((x) => x.inflowsMinor), ["10000"]);
  assert.deepEqual(p.zeroCashCrossing, { status: "observed", date: "2026-03-31", pointIndex: 6 });
  assert.equal(p.reconciliationResidualMinor, "0");
  assert.equal(fresh.output.alertDeliveryStatus, "not_measured");
});

test("zero burn and a first exact zero remain different results", async (t) => {
  for (const name of ["zeroBurn", "firstExactZero"]) {
    await t.test(name, async (child) => {
      const item = fixture(name);
      stub(child, item);
      const { output } = await reopenRunway(scope, item.receipt.id, signal());
      const p = output.projection;
      if (name === "zeroBurn") {
        assert.equal(p.currentNetBurnMinor, "0");
        assert.equal(p.staticRunway.status, "unbounded");
        assert.equal(p.zeroCashCrossing.status, "not_reached");
      } else {
        assert.equal(p.periods[0].closingMinor, "0");
        assert.equal(p.periods[1].closingMinor, "-10000");
        assert.equal(p.zeroCashCrossing.date, "2026-01-31");
        assert.equal(p.thresholdCrossing.date, "2026-02-28");
      }
    });
  }
});

test("stale-input refusal keeps the attempt and no receipt, while allowed stale values stay tagged", async (t) => {
  await t.test("blocked", async (child) => {
    const item = fixture("staleBlocked");
    const calls = stub(child, item);
    const run = await requestRunway(scope, prepareRunwayRequest(JSON.stringify(item.request)), "stale-key", signal());
    assert.equal(run.result.wire.reason, "STALE_INPUT");
    assert.equal(run.result.wire.status, "failed");
    assert.equal(run.receipt, null);
    assert.equal(calls.length, 1);
  });
  await t.test("allowed with warning", async (child) => {
    const item = fixture("staleAllowed");
    stub(child, item);
    const { output } = await reopenRunway(scope, item.receipt.id, signal());
    assert.deepEqual(output.dataFreshness, { status: "stale", sourceObservedOn: "2025-12-01", ageDays: 31, maxAgeDays: 7 });
  });
});

test("refuses wrong scope, changed bytes, crossing and balance substitutions", async (t) => {
  await t.test("wrong project", async (child) => {
    const item = fixture();
    const calls = stub(child, item);
    await assert.rejects(reopenRunway({ ...scope, projectId: "other" }, item.receipt.id, signal()), /receipt_mismatch/);
    assert.equal(calls.length, 1);
  });
  await t.test("changed bytes", async (child) => {
    const item = fixture();
    const bytes = Buffer.from(item.bytes);
    bytes[0] = 32;
    stub(child, item, { bytes });
    await assert.rejects(reopenRunway(scope, item.receipt.id, signal()), /artifact_bytes_mismatch/);
  });
  await t.test("rehashed bad crossing", async (child) => {
    const item = fixture("firstExactZero", (row) => {
      row.output.projection.zeroCashCrossing = { status: "observed", date: "2026-02-28", pointIndex: 2 };
      return row;
    });
    stub(child, item);
    await assert.rejects(reopenRunway(scope, item.receipt.id, signal()), /artifact_reconciliation_failed/);
  });
  await t.test("rehashed bad balance", async (child) => {
    const item = fixture("zeroBurn", (row) => {
      row.output.projection.periods[1].openingMinor = "1";
      return row;
    });
    stub(child, item);
    await assert.rejects(reopenRunway(scope, item.receipt.id, signal()), /artifact_reconciliation_failed/);
  });
  await t.test("artifact denied after receipt metadata", async (child) => {
    const item = fixture();
    stub(child, item, { status: 403, bytes: "denied" });
    await assert.rejects(reopenRunway(scope, item.receipt.id, signal()), { status: 403 });
  });
});
