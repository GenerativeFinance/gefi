import { describe, expect, it } from "vitest";
import { definitionChanges, definitionPackage, evaluateDefinition, ModelDefinitionBody, replayDefinition, type ModelDefinitionBody as Body } from "./model-definition-body";
import { definitionFixture } from "./model-definition-body.fixture";

const change = (edit: (body: any) => void): Body => { const body = definitionFixture(); edit(body); return body; };
const problem = (edit: (body: any) => void) => { const result = ModelDefinitionBody.safeParse(change(edit)); return result.success ? "accepted" : result.error.issues.map(i => i.message).join("; "); };
const VALUES = { revenue: "1000", costs: "995", floor: "5", tax: "0.5" };
const ENGINE = [{ id: "engine", version: "1.0.0", sha256: "a".repeat(64) }];

describe("model definition", () => {
  it("accepts typed inputs and refuses anything that could carry code or mix units", () => {
    expect(problem(() => {})).toBe("accepted");
    expect(problem(b => { b.script = "x"; })).toMatch(/Unrecognized key/);
    expect(problem(b => { b.formulas[0].expression = "revenue-costs"; })).toMatch(/Unrecognized key/);
    expect(problem(b => { b.formulas[0].operation = "exec"; })).toMatch(/Invalid option/);
    expect(problem(b => { b.inputs[1].unit = { kind: "money", currency: "EUR", minorDigits: 2 }; })).toBe("mixes units: profit");
    expect(problem(b => { b.inputs[1].unit = { kind: "money", currency: "USD", minorDigits: 0 }; })).toBe("mixes units: profit");
    expect(problem(b => { b.formulas[2].arguments = ["profit", "floor"]; })).toBe("scale needs a value and a rate: charge");
    expect(problem(b => { b.formulas[1].arguments = ["profit", "tax"]; })).toBe("ratio needs two values in one unit: margin");
    expect(problem(b => { b.constraints[0].right = "tax"; })).toBe("compares different units: enough");
  });
  it("refuses cycles, unknown or repeated names and contradictory ranges", () => {
    expect(problem(b => { b.formulas[0].arguments = ["revenue", "charge"]; })).toBe("uses an unknown or later value: profit");
    expect(problem(b => { b.formulas[0].arguments = ["profit", "costs"]; })).toBe("uses an unknown or later value: profit");
    expect(problem(b => { b.formulas[1].id = "revenue"; })).toBe("duplicate id: revenue");
    expect(problem(b => { b.outputs = ["missing"]; })).toBe("unknown or repeated output");
    expect(problem(b => { b.inputs[0].minimum = "-1"; })).toBe("range contradicts sign: revenue");
    expect(problem(b => { b.inputs[0].maximum = "10.5"; })).toBe("money is counted in whole minor units: revenue");
    expect(problem(b => { b.inputs[3].uncertainty.high = "1.1"; })).toBe("uncertainty outside range: tax");
    for (const field of ["unit", "sign", "timing", "uncertainty", "source", "minimum"]) expect(problem(b => { delete b.inputs[0][field]; }), field).not.toBe("accepted");
  });
  it("computes exactly, rounds half to even once, and refuses missing, malformed or out-of-range values", () => {
    const body = definitionFixture();
    // Profit 5, tax 2.5 rounds to 2; profit 7, tax 3.5 rounds to 4.
    expect(evaluateDefinition(body, VALUES)).toEqual({ status: "computed", outputs: { profit: "5", margin: "0.005", charge: "2" }, constraints: [{ id: "enough", holds: true }] });
    expect(evaluateDefinition(body, { ...VALUES, costs: "993" })).toMatchObject({ outputs: { charge: "4" } });
    expect(evaluateDefinition(body, { ...VALUES, costs: "1005" })).toMatchObject({ outputs: { profit: "-5", charge: "-2" }, constraints: [{ holds: false }] });
    expect(evaluateDefinition(body, { ...VALUES, revenue: "3", costs: "1" })).toMatchObject({ outputs: { margin: "0.666666666667" } });
    const { tax: _, ...missing } = VALUES;
    expect(evaluateDefinition(body, missing)).toEqual({ status: "refused", reason: "input_missing", at: "tax" });
    expect(evaluateDefinition(body, { ...VALUES, tax: "1.01" })).toMatchObject({ reason: "input_out_of_range" });
    expect(evaluateDefinition(body, { ...VALUES, revenue: "10.5" })).toMatchObject({ reason: "input_malformed" });
    expect(evaluateDefinition(body, { ...VALUES, extra: "1" })).toMatchObject({ reason: "unknown_input" });
    expect(evaluateDefinition(body, { ...VALUES, revenue: "0", costs: "0" })).toEqual({ status: "refused", reason: "division_by_zero", at: "margin" });
  });
  it("treats everything but the notes as material", () => {
    const from = definitionFixture();
    expect(definitionChanges(from, change(b => { b.notes = []; }))).toEqual([{ path: "notes", kind: "changed", material: false }]);
    expect(definitionChanges(from, change(b => { b.inputs[0].label = "EBITDA"; }))).toEqual([{ path: "inputs.revenue", kind: "changed", material: true }]);
    expect(definitionChanges(from, change(b => { b.inputs.reverse(); }))).toEqual([{ path: "inputs order", kind: "changed", material: true }]);
    expect(definitionChanges(from, change(b => { b.formulas.pop(); b.outputs.pop(); }))).toEqual([
      { path: "formulas.charge", kind: "removed", material: true }, { path: "outputs", kind: "changed", material: true }]);
  });
});

describe("replay from a package", () => {
  it("carries an approval only to the same definition with the same dependencies", async () => {
    const packed = await definitionPackage(definitionFixture(), VALUES);
    expect(await replayDefinition(packed, definitionFixture(), ENGINE)).toMatchObject({ approvalCarries: true, blockers: [], comparison: [{ id: "profit", equal: true }, { equal: true }, { equal: true }] });
    expect(await replayDefinition(packed, change(b => { b.notes = ["Reworded."]; }), ENGINE)).toMatchObject({ approvalCarries: true });
    for (const available of [[], [{ ...ENGINE[0]!, version: "1.0.1" }], [{ ...ENGINE[0]!, sha256: "b".repeat(64) }]])
      expect(await replayDefinition(packed, definitionFixture(), available)).toMatchObject({ approvalCarries: false, blockers: ["incompatible dependency: engine@1.0.0"] });
  });
  it("blocks the old approval when a unit changes and compares without calling the numbers equal", async () => {
    const packed = await definitionPackage(definitionFixture(), VALUES);
    const euros = change(b => { for (const input of b.inputs) if (input.unit.kind === "money") input.unit = { ...input.unit, currency: "EUR" }; });
    const replay = await replayDefinition(packed, euros, ENGINE);
    expect(replay).toMatchObject({ status: "replayed", approvalCarries: false, blockers: ["changed: inputs.revenue", "changed: inputs.costs", "changed: inputs.floor"] });
    expect((replay as any).comparison).toEqual([{ id: "profit", packaged: "5", candidate: "5", comparable: false, equal: null },
      { id: "margin", packaged: "0.005", candidate: "0.005", comparable: true, equal: true }, { id: "charge", packaged: "2", candidate: "2", comparable: false, equal: null }]);
    const other = await replayDefinition(packed, change(b => { b.formulas[2].arguments[0] = "revenue"; }), ENGINE);
    expect((other as any).comparison[2]).toEqual({ id: "charge", packaged: "2", candidate: "500", comparable: true, equal: false });
  });
  it("refuses an altered package and one whose stored result does not recompute", async () => {
    const packed = await definitionPackage(definitionFixture(), VALUES);
    expect(await replayDefinition({ ...packed, values: { ...VALUES, costs: "1" } }, definitionFixture(), ENGINE)).toEqual({ status: "refused", reason: "package_altered" });
    const { packageSha256: _, ...content } = packed, { digest } = await import("./common");
    const forged = { ...content, result: { ...content.result, outputs: { profit: "6", margin: "0.005", charge: "2" } } } as typeof content;
    expect(await replayDefinition({ ...forged, packageSha256: await digest("model-definition-package", forged) }, definitionFixture(), ENGINE)).toEqual({ status: "refused", reason: "not_reproduced" });
  });
});
