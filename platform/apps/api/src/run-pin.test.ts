import { describe, expect, it } from "vitest";
import { runPin } from "./project-evidence-routes.js";
import { valuationExecution } from "./valuation-runs.js";

// #82: GET /v1/projects/:p/runs/:runId reads back the model and scenario a valuation run was pinned to.
const modelId = "8b0a3d2e-5f1c-4c7a-9d4e-2a6b1c3d4e5f";
const scenarioId = "1f2e3d4c-5b6a-4978-8a6b-5c4d3e2f1a0b";
const digest = "a".repeat(64);
const valuation = { execution: valuationExecution, requestDigest: "b".repeat(64), modelId, modelVersion: 3,
  modelSnapshotDigest: digest, input: { assetValueMinor: "12500" }, configuration: {}, activationId: "act" };

describe("run pin readback", () => {
  it("returns exactly the pinned identity and never the run's input", () => {
    expect(runPin(valuation, true)).toEqual({ status: "pinned", modelId, modelVersion: 3, modelSnapshotDigest: digest, scenarioId: null });
    expect(runPin({ ...valuation, scenario: { scenarioId, inputField: "assetValueMinor" } }, true))
      .toEqual({ status: "pinned", modelId, modelVersion: 3, modelSnapshotDigest: digest, scenarioId });
  });
  it("withholds the pin from a reader without models:read instead of reporting none", () => {
    expect(runPin(valuation, false)).toEqual({ status: "withheld", reason: "models_read_required" });
  });
  it("reports a run with no model pin as not pinned", () => {
    expect(runPin({ execution: "cash_forecast_v1" }, true)).toEqual({ status: "not_pinned" });
    expect(runPin({}, false)).toEqual({ status: "not_pinned" });
  });
  it("refuses a valuation manifest whose pin is incomplete rather than guessing", () => {
    for (const broken of [{ modelId: undefined }, { modelVersion: 0 }, { modelSnapshotDigest: "short" }, { modelId: "not-a-uuid" },
      { scenario: { scenarioId: "not-a-uuid" } }]) {
      expect(() => runPin({ ...valuation, ...broken }, true)).toThrow("run_binding_mismatch");
      expect(() => runPin({ ...valuation, ...broken }, false)).toThrow("run_binding_mismatch");
    }
  });
});
