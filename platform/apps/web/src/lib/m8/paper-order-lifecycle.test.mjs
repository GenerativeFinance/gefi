import { test } from "node:test";
import assert from "node:assert/strict";
import { paperOrderExample, paperAmount } from "./paper-order-lifecycle.ts";
import { PF_01 } from "./fixtures.ts";

test("BND sample fills conserve PF-01 value and cancellation preserves executed fills and fees", () => {
  const before = structuredClone(PF_01);
  const partial = paperOrderExample("136", "partial");
  assert.equal(partial.ok, true);
  assert.deepEqual([partial.filled, partial.remaining, partial.cancelled], [90, 46, 0]);
  assert.equal(paperAmount(partial.notional), "6,579.0000 USD");
  assert.equal(paperAmount(partial.fees), "6.5790 USD");
  assert.equal(paperAmount(partial.endCash), "6,164.4210 USD");
  assert.equal(paperAmount(partial.endHoldings), "102,033.0000 USD");
  const cancelled = paperOrderExample("136", "cancelled", true);
  assert.deepEqual([cancelled.filled, cancelled.remaining, cancelled.cancelled], [90, 0, 46]);
  assert.equal(cancelled.endCash, partial.endCash);
  assert.equal(cancelled.fees, partial.fees);
  for (const state of ["pending", "partial", "filled", "rejected", "cancelled"]) {
    const result = paperOrderExample("136", state);
    assert.equal(result.sum, 1_082_040_000n, state);
    assert.equal(result.filled + result.remaining + result.cancelled + result.rejected, result.requested, state);
    if (["pending", "rejected", "cancelled"].includes(state)) assert.equal(result.fees, 0n, state);
  }
  assert.equal(paperAmount(paperOrderExample("136", "filled").endCash), "2,798.4584 USD");
  assert.deepEqual(PF_01, before);
});
test("invalid or unaffordable sizes produce no sample receipt", () => {
  for (const text of ["", "0", "-1", "0.5", "1e2", "NaN", "10000"]) assert.equal(paperOrderExample(text, "pending").ok, false, text);
  assert.equal(paperOrderExample("1000", "pending").ok, false);
  assert.equal(paperOrderExample("1", "partial").ok, false);
  assert.equal(paperOrderExample("1", "filled").ok, true);
  assert.equal(paperOrderExample(" 136 ", "pending").ok, true);
  assert.equal(paperOrderExample("136", "not-a-state").ok, false);
  assert.equal(paperOrderExample("136", "filled", true).ok, false);
});
