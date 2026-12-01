import { describe, expect, it } from "vitest";
import {
  AuditEventSchema,
  CalculationRequestSchema,
  CalculationResultSchema,
} from "./index";

const modelId = "00000000-0000-4000-8000-000000000001";
const scenarioId = "00000000-0000-4000-8000-000000000002";
const createdAt = "2026-12-01T00:00:00.000Z";

describe("financial and audit schemas after the Zod 4 migration", () => {
  it("preserves string-keyed numeric metric and series records", () => {
    const result = CalculationResultSchema.parse({
      calculationId: "00000000-0000-4000-8000-000000000003",
      modelId,
      scenarioId,
      version: 1,
      metrics: { runway_months: 20, net_burn: 50_000 },
      series: [{ period: "2026-12", values: { cash: 1_000_000 } }],
      engine: "typescript",
      createdAt,
    });

    expect(result.metrics.runway_months).toBe(20);
    expect(result.series?.[0].values.cash).toBe(1_000_000);
    expect(result.warnings).toEqual([]);
    expect(
      CalculationResultSchema.safeParse({ ...result, metrics: { cash: "100" } }).success,
    ).toBe(false);
  });

  it("retains arbitrary JSON values in an audit payload", () => {
    const payload = { ok: true, error: null, counts: [1, 2], source: { run: "r1" } };
    const event = AuditEventSchema.parse({
      id: modelId,
      kind: "calculation.completed",
      subjectType: "calculation",
      subjectId: "r1",
      payload,
      createdAt,
    });

    expect(event.payload).toEqual(payload);
  });

  it("accepts financial inputs and returns field errors for invalid collections", () => {
    const request = {
      modelId,
      scenarioId,
      assumptions: [{ key: "cash_on_hand", value: 1_000_000, unit: "currency" }],
    };
    expect(CalculationRequestSchema.parse(request)).toEqual(request);

    const invalid = CalculationRequestSchema.safeParse({
      ...request,
      assumptions: [{ key: "cash_on_hand", value: {}, unit: "currency" }],
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error.flatten().fieldErrors.assumptions).toBeDefined();
    }
  });
});
