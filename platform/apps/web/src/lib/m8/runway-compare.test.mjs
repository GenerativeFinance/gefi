import assert from "node:assert/strict";
import { test } from "node:test";
import { fixture } from "../../../scripts/fixtures/gfm38-workspace-runway.mjs";
import { compareRunways, runwayHref, runwayWarningText } from "./runway-compare.ts";

const result = (name) => { const item = fixture(name); return { receipt: item.receipt, output: JSON.parse(item.bytes).output }; };
const changed = (change) => { const value = structuredClone(result()); change(value.output); return value; };
const row = (comparison, label) => comparison.rows.find((item) => item.label === label);

test("a negative closing balance and a moved crossing are compared exactly", () => {
  const other = changed((output) => {
    output.projection.periods.at(-1).closingMinor = "9007199254740993";
    output.projection.zeroCashCrossing = { status: "not_reached", date: null, pointIndex: null };
    output.projection.thresholdCrossing = { ...output.projection.thresholdCrossing, date: "2026-01-30" };
    output.warnings = ["stale_source_observation"];
  });
  const answer = compareRunways(result(), other);
  assert.equal(answer.kind, "ok");
  assert.deepEqual(row(answer, "Closing cash, last month"), { label: "Closing cash, last month", open: "-70.00 USD",
    other: "90,071,992,547,409.93 USD", difference: "90,071,992,547,479.93 USD lower in the open run" });
  assert.deepEqual(row(answer, "First zero cash or below"), { label: "First zero cash or below", open: "2026-03-31",
    other: "Not reached within the horizon", difference: "Reached only in the open run" });
  assert.match(row(answer, "First threshold crossing").difference, /^\d+ days? later in the open run$/);
  assert.equal(row(answer, "Stored warnings").difference, "Different");
  assert.match(answer.summary, /^The open run closes with 90,071,992,547,479\.93 USD less cash than the compared run\./);
});

test("equal figures are called the same, and neither run reaching zero is stated", () => {
  const same = compareRunways(result(), result());
  assert.ok(same.rows.every((item) => item.difference === "Same"));
  const never = { status: "not_reached", date: null, pointIndex: null };
  const quiet = changed((output) => { output.projection.zeroCashCrossing = never; });
  assert.match(compareRunways(quiet, quiet).summary, /Neither run reaches zero cash within the horizon\.$/);
});

test("different currency, decimals, start or period give reasons and no difference", () => {
  for (const [field, value, reason] of [["currency", "EUR", /currencies \(USD and EUR\)/], ["minorDigits", 0, /decimal places/],
    ["startDate", "2026-02-01", /different dates/], ["endExclusive", "2027-01-01", /different periods/]]) {
    const answer = compareRunways(result(), changed((output) => { output.projection[field] = value; }));
    assert.equal(answer.kind, "mismatch");
    assert.equal(answer.reasons.length, 1);
    assert.match(answer.reasons[0], reason);
    assert.equal(answer.rows, undefined);
  }
});

test("links keep the page's own parameters, drop unknown ones and clear what they name", () => {
  const current = "project=alpha&version=runway-1_0_0&model=m&run=r&runwayReceipt=one&compareReceipt=two&other=x";
  assert.equal(runwayHref("/workspace/models", current, { runwayReceipt: null, compareReceipt: null }),
    "/workspace/models?project=alpha&version=runway-1_0_0&model=m&run=r");
  assert.equal(new URL(runwayHref("/p", current, { compareReceipt: "three" }), "http://x").searchParams.get("compareReceipt"), "three");
});

test("the engine's warning code has a plain sentence and any other code is shown as recorded", () => {
  assert.doesNotMatch(runwayWarningText("stale_source_observation"), /_/);
  assert.match(runwayWarningText("brand_new_code"), /brand_new_code/);
});
