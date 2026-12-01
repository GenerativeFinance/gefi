import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AuditEventSchema, CalculationRequestSchema, CalculationResultSchema } from "./index";

describe("Zod 4 compatibility", () => {
  it("keeps arbitrary string-keyed result and audit records", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const result = CalculationResultSchema.parse({
      calculationId: id, modelId: id, scenarioId: id, version: 1,
      metrics: { runway_months: 20 }, series: [{ period: "2026-12", values: { cash: 1e6 } }],
      engine: "typescript", createdAt: "2026-12-01T00:00:00.000Z",
    });
    expect(result.warnings).toEqual([]);
    expect(result.metrics.runway_months).toBe(20);
    expect(result.series?.[0].values.cash).toBe(1e6);
    const event = AuditEventSchema.parse({
      id, kind: "model.created", subjectType: "model", subjectId: id,
      payload: { nested: { value: 1 }, nullable: null }, createdAt: result.createdAt,
    });
    expect(event.payload.nested).toEqual({ value: 1 });
    expect(CalculationResultSchema.safeParse({ ...result, metrics: { cash: "invalid" } }).success).toBe(false);
  });

  it("reports invalid assumptions with the existing flattened error envelope", () => {
    const result = CalculationRequestSchema.safeParse({ modelId: "bad", assumptions: [null] });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.flatten().fieldErrors).toHaveProperty("modelId");
      expect(result.error.flatten().fieldErrors).toHaveProperty("assumptions");
    }
  });

  it("rejects oversized constrained collections before parsing their elements", () => {
    let visited = 0;
    const bounded = z.array(z.string().superRefine(() => { visited++; })).max(10);
    const result = bounded.safeParse(Array(10_000).fill("invalid"));
    expect(result.success).toBe(false);
    expect(visited).toBe(0);
    if (!result.success) expect(result.error.issues).toHaveLength(1);
  });
});
