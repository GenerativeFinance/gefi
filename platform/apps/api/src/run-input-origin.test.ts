import { describe, expect, it } from "vitest";
import { DATASET_BINDING_REQUIRED, requireDataBinding } from "./run-input-origin.js";

describe("dataset binding requirement (#1266)", () => {
  it("refuses only a version declared `snapshot` that has no bound snapshot", () => {
    expect(() => requireDataBinding("snapshot", 0)).toThrow(DATASET_BINDING_REQUIRED);
    expect(() => requireDataBinding("snapshot", 1)).not.toThrow();
    expect(() => requireDataBinding("none", 0)).not.toThrow();
    // Nothing declared for the version: no refusal is invented.
    expect(() => requireDataBinding(undefined, 0)).not.toThrow();
  });
});
