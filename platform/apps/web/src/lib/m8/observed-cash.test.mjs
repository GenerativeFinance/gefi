import assert from "node:assert/strict";
import test from "node:test";
import { cashObservations, incompatibleCashObservations } from "./observed-cash.ts";

const observed = cashObservations.cases[0].observedTypeScript;

test("period deltas require identical units, numerics, and UTC period boundaries", () => {
  assert.equal(incompatibleCashObservations(observed, observed), null);
  assert.equal(
    incompatibleCashObservations(observed, { ...observed, currency: "EUR" }),
    "Currency or minor-unit precision differs.",
  );
  assert.equal(
    incompatibleCashObservations(observed, { ...observed, minorDigits: 0 }),
    "Currency or minor-unit precision differs.",
  );
  assert.equal(
    incompatibleCashObservations(observed, { ...observed, method: "other" }),
    "Numerical method or version differs.",
  );
  const withDifferentPeriod = structuredClone(observed);
  withDifferentPeriod.periods[1].endExclusive = "2026-03-02";
  assert.equal(
    incompatibleCashObservations(observed, withDifferentPeriod),
    "The UTC horizons or period boundaries differ.",
  );
});
