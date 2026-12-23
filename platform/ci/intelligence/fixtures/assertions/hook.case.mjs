// #1610 fixture: a suite whose after-hook throws while its only case passes (node:test only).
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

describe("hooked", () => {
  after(() => { throw new Error("cleanup failed"); });
  it("passes on its own", () => assert.ok(true));
});
