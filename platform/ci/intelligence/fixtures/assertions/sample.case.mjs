// #1610 fixture: one file that runs under node:test and under Vitest, so both reporters describe the same cases.
// Named *.case.mjs so no CI lane collects it; make-fixtures.sh runs it explicitly.
import assert from "node:assert/strict";

const { describe, it } = process.env.VITEST ? await import("vitest") : await import("node:test");

describe("ledger", () => {
  it("posts a balanced entry", () => assert.equal(100 - 100, 0));
  describe("rounding", () => {
    it("keeps minor units exact", () => assert.equal(1050n + 5n, 1055n));
    it("refuses a fractional minor unit", () => assert.equal(Number.isInteger(10.5), true));
  });
});

describe("repeats", () => {
  it("same title", () => assert.ok(true));
  it("same title", () => assert.ok(true));
});

it("spaced   title  with\ttab", () => assert.ok(true));
it.skip("skipped case", () => assert.fail("never runs"));
it.todo("todo case");
