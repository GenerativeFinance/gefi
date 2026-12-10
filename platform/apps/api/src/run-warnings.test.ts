import { describe, expect, it } from "vitest";
import { runWarnings } from "./run-warnings.js";

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const envelope = (output: unknown) => json({ runId: "run", attemptId: "attempt", manifestId: "manifest", modelVersionId: "v", output });

describe("runWarnings (#82)", () => {
  it("returns the producer's own warnings, in order, from the run envelope", () => {
    expect(runWarnings(envelope({ warnings: ["b warning", "a warning"] }), "application/json"))
      .toEqual({ warningsStatus: "reported", warnings: ["b warning", "a warning"] });
    expect(runWarnings(json({ warnings: ["top-level"] }), "application/json; charset=utf-8"))
      .toEqual({ warningsStatus: "reported", warnings: ["top-level"] });
  });

  it("distinguishes an explicit empty list from a producer that reports no warnings field", () => {
    expect(runWarnings(envelope({ warnings: [] }), "application/json")).toEqual({ warningsStatus: "none_reported", warnings: [] });
    expect(runWarnings(envelope({ metrics: {} }), "application/json")).toEqual({ warningsStatus: "not_reported_by_producer", warnings: null });
  });

  it("prefers the envelope output over a top-level field", () => {
    expect(runWarnings(json({ warnings: ["outer"], output: { warnings: ["inner"] } }), "application/json"))
      .toEqual({ warningsStatus: "reported", warnings: ["inner"] });
  });

  it("never invents warnings from unreadable or malformed bytes", () => {
    const unreadable = { warningsStatus: "unreadable", warnings: null };
    expect(runWarnings(envelope({ warnings: ["x"] }), "text/csv")).toEqual(unreadable);
    expect(runWarnings(new TextEncoder().encode("{not json"), "application/json")).toEqual(unreadable);
    expect(runWarnings(new Uint8Array([0xff, 0xfe]), "application/json")).toEqual(unreadable);
    expect(runWarnings(json([1, 2]), "application/json")).toEqual(unreadable);
    for (const warnings of ["one", [1], [""], [null], ["x".repeat(2049)], Array.from({ length: 257 }, () => "w"), null])
      expect(runWarnings(envelope({ warnings }), "application/json")).toEqual(unreadable);
  });
});
