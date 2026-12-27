import assert from "node:assert/strict";
import test from "node:test";
import { addressProblems } from "./address-values.ts";

const bounty = (asked) => addressProblems([{ what: "bounty", asked, known: ["BNT-0007", "BNT-0009"], shown: "BNT-0009" }]);

test("a known, absent or blank value says nothing", () => {
  for (const asked of [undefined, "", "  ", [], "BNT-0007", ["BNT-0007", "BNT-0007"]]) assert.deepEqual(bounty(asked), []);
});

test("an unknown value is named beside what is shown in its place", () => {
  assert.deepEqual(bounty("BNT-0099"), ["This page has no bounty “BNT-0099”, which the address asks for. It shows BNT-0009 instead."]);
  assert.deepEqual(bounty(["BNT-0007", "BNT-0009"]), ["The address names more than one bounty. This page shows BNT-0009 instead."]);
  assert.equal(addressProblems([{ what: "start day", asked: "2026-02-31", known: () => false, shown: "2 Dec 2026" }]).length, 1);
});

test("the value cannot change the sentence: control and direction marks go, and a long one is cut", () => {
  assert.match(bounty("a\u202eb\u0007\nc")[0], /“a b c”/);
  assert.match(bounty("x".repeat(500))[0], /“x{60}…”/);
});
