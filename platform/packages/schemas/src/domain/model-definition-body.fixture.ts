// Synthetic definition: gross profit, margin and a minimum-cash check. Nothing here describes a real company.
import type { ModelDefinitionBody } from "./model-definition-body";
const usd = { kind: "money" as const, currency: "USD", minorDigits: 2 };
const money = (id: string, label: string) => ({ id, label, unit: usd, sign: "nonnegative" as const, timing: "period_flow" as const, minimum: "0", maximum: "1000000000",
  uncertainty: { kind: "exact" as const }, source: { kind: "caller_supplied" as const } });
const body: ModelDefinitionBody = {
  schemaVersion: "gefi.model-definition-body.v1", name: "Synthetic margin", notes: ["Synthetic example."], templateId: "synthetic-margin",
  inputs: [money("revenue", "Revenue"), money("costs", "Cost of sales"), { ...money("floor", "Least profit"), source: { kind: "assumption", reason: "Synthetic limit" } },
    { id: "tax", label: "Tax rate", unit: { kind: "rate" }, sign: "nonnegative", timing: "instant", minimum: "0", maximum: "1", uncertainty: { kind: "range", low: "0.2", high: "0.3" }, source: { kind: "caller_supplied" } }],
  formulas: [{ id: "profit", label: "Profit", operation: "subtract", arguments: ["revenue", "costs"] }, { id: "margin", label: "Margin", operation: "ratio", arguments: ["profit", "revenue"] },
    { id: "charge", label: "Tax", operation: "scale", arguments: ["profit", "tax"] }],
  constraints: [{ id: "enough", label: "Profit covers the floor", left: "profit", relation: "at_least", right: "floor" }],
  outputs: ["profit", "margin", "charge"], dependencies: [{ id: "engine", version: "1.0.0", sha256: "a".repeat(64) }],
};
/** A fresh copy with nothing shared, so an edit to one input reaches neither another input nor another test. */
export const definitionFixture = (): ModelDefinitionBody => JSON.parse(JSON.stringify(body));
