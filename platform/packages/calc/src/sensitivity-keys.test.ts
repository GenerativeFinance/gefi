import { describe, expect, it } from "vitest";
import { runSensitivityTable } from "./index.js";

// #113 G10: each sensitivity scenario must be identified by its own shock. Expected values are derived by hand:
// cash 100, monthly burn 100, monthly revenue 99.90.
//   shock 0      -> net burn 0.10, runway 100 / 0.10 = 1000 months;
//   shock +0.4 % -> revenue 100.2996 > burn, runway unbounded (-1) with a warning.
//
// Today the key is `delta_${Math.round(d * 100)}pct`, so both shocks above are `delta_0pct` and one scenario overwrites the
// other. Whether the public key format may change, or colliding shocks are refused, is an owner decision on #113
// (comment 7683712590). The collision is pinned below as KNOWN_G10 so it is visible in CI and so the fix has to change
// this file: after the fix, `[0, 0.004]` must give two scenarios with the same values in either order (or a named
// refusal), and the one warning must name +0.4 %.
const ids = { modelId: "11111111-1111-1111-1111-111111111111", scenarioId: "22222222-2222-2222-2222-222222222222" };
const a = (key: string, value: number) => ({ key, value, unit: "currency" }) as never;
const request = { ...ids, assumptions: [a("cash_on_hand", 100), a("monthly_burn", 100), a("monthly_revenue", 99.9)] } as never;
const table = (deltas: number[]) => runSensitivityTable(request, "monthly_revenue", deltas);

const KNOWN_G10 = true;

describe("#113 G10: sensitivity scenario identity", () => {
  it("each shock alone gives the hand-derived runway", () => {
    expect(table([0]).metrics).toEqual({ delta_0pct: 1000 });
    expect(table([0]).warnings).toEqual([]);
    expect(table([0.004]).metrics).toEqual({ delta_0pct: -1 });
    expect(table([0.004]).warnings).toHaveLength(1);
  });

  it("the tool's default shocks and whole-percent shocks never share a key", () => {
    const defaults = [-0.2, -0.1, 0, 0.1, 0.2];
    expect(Object.keys(table(defaults).metrics)).toHaveLength(defaults.length);
    const whole = Array.from({ length: 41 }, (_, i) => (i - 20) / 100);
    expect(Object.keys(table(whole).metrics)).toHaveLength(whole.length);
  });

  it("pins the known collision of shocks that round to the same whole percent", () => {
    expect(KNOWN_G10).toBe(true);
    const forward = table([0, 0.004]), reverse = table([0.004, 0]), repeated = table([0, 0]);
    // Two scenarios, one row; the surviving value depends on request order, and the warning can sit on a row whose
    // value is bounded.
    expect(forward.metrics).toEqual({ delta_0pct: -1 });
    expect(reverse.metrics).toEqual({ delta_0pct: 1000 });
    expect(reverse.warnings).toEqual(["delta_0pct: runway_months is unbounded under flat net burn"]);
    // A repeated shock is neither refused nor reported.
    expect(repeated.metrics).toEqual({ delta_0pct: 1000 });
    expect(repeated.warnings).toEqual([]);
  });
});
