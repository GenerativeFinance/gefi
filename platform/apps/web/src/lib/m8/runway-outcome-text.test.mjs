import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { printMonths } from "./round-pack-results.ts";
import { staticRunwayText } from "./runway-compare.ts";
import { runwayOutcomeNote } from "./runway-outcome-text.ts";

// The runs that the GF-M38 engine calculated for the shared cases of #2314.
const { runs } = JSON.parse(readFileSync(new URL("../../../../../ci/intelligence/specialists/fixtures/runway-outcome-v1.json", import.meta.url), "utf8"));
const runwayOf = (name) => runs[name].output.projection.staticRunway;
const START = "Monthly payments are not above monthly receipts at the start, so no number of months can be calculated. This leaves out growth, hiring, funding and dated payments.";

test("a number of months reads as before, also when it is zero, and gets no extra sentence", () => {
  assert.deepEqual([staticRunwayText(runwayOf("burn")), printMonths(runwayOf("burn"))], ["1200000 / 100000 months", "12.0 months"]);
  assert.deepEqual([staticRunwayText(runwayOf("burn_without_opening_cash")), printMonths(runwayOf("burn_without_opening_cash"))], ["0 / 100000 months", "0.0 months"]);
  assert.deepEqual([runwayOutcomeNote(runs.burn.output), runwayOutcomeNote(runs.burn_without_opening_cash.output)], [null, null]);
});

test("no current net burn is named, with no month count and no promise about later dates", () => {
  for (const name of ["zero_burn", "net_inflow"]) {
    assert.deepEqual([staticRunwayText(runwayOf(name)), printMonths(runwayOf(name))], ["No current net burn", "No current net burn"]);
    assert.deepEqual(runwayOutcomeNote(runs[name].output), [START, "The dated projection does not reach zero cash before 2027-05-01. It says nothing about later dates."]);
  }
});

test("a later shortfall stays visible beside no current net burn", () => {
  for (const [name, date] of [["zero_burn_then_dated_payment", "2027-03-15"], ["net_inflow_then_falling_receipts", "2027-03-31"]])
    assert.deepEqual(runwayOutcomeNote(runs[name].output), [START, `The dated projection still reaches zero cash on ${date}.`]);
});

test("missing or contradicting fields are never called no burn", () => {
  const broken = structuredClone(runs.zero_burn.output);
  delete broken.projection.currentNetBurnMinor;
  const contradicting = structuredClone(runs.burn.output);
  contradicting.projection.staticRunway = runwayOf("zero_burn");
  for (const [output, reason] of [[broken, "missing:currentNetBurnMinor"], [contradicting, "status_contradicts_net_burn"], [null, "missing:projection"]])
    assert.deepEqual(runwayOutcomeNote(output), [`The runway of this run cannot be shown, because its stored fields are missing or do not agree (${reason}).`]);
});
