import { describe, expect, it } from "vitest";
import { createApp } from "./index.js";
import { createMemoryStore } from "@gefi/db";

describe("gefi-api", () => {
  it("health reports unavailable private assurance", async () => {
    const app = createApp(createMemoryStore());
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.privacyClaim).toContain("unavailable");
    expect(body.privacyClaim).toContain("enforced differential privacy");
  });

  it("requires explicit demo mode and every legacy assumption before saving a runway calculation", async () => {
    const store = createMemoryStore();
    const app = createApp(store, null, { mode: "demo" });
    const post = (base: typeof app, path: string, body: unknown) => base.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const org = await (await post(app, "/v1/organizations", { name: "Acme Capital", slug: "acme" })).json();
    const model = await (await post(app, "/v1/models", {
      organizationId: org.id, name: "Runway Model",
    })).json();
    const scenario = await (await post(app, `/v1/models/${model.id}/scenarios`, { name: "Base" })).json();
    const path = `/v1/models/${model.id}/calculations`;
    const assumptions = [
      { key: "cash_on_hand", value: 1_000_000, unit: "currency" },
      { key: "monthly_burn", value: 100_000, unit: "currency" },
      { key: "monthly_revenue", value: 50_000, unit: "currency" },
    ];
    const missing = await post(app, path, { scenarioId: scenario.id, assumptions });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({
      error: "invalid_demo_cash_assumptions",
      issues: ["missing required assumption: revenue_growth_mom"],
    });
    expect(store.calculations).toEqual([]);

    const complete = {
      scenarioId: scenario.id,
      assumptions: [...assumptions, { key: "revenue_growth_mom", value: 0, unit: "percentage" }],
    };
    const implicitDemo = await post(createApp(store), path, complete);
    expect(implicitDemo.status).toBe(409);
    expect(store.calculations).toEqual([]);

    const calculated = await post(app, path, complete);
    expect(calculated.status).toBe(201);
    expect(calculated.headers.get("x-gefi-calculation-mode")).toBe("legacy_demo");
    const result = await calculated.json();
    expect(result.metrics.runway_months).toBe(20);
    expect(result.series[0].values.revenue).toBe(50_000);
    expect(store.calculations).toHaveLength(1);
    expect(store.calculations[0].id).toBe(result.calculationId);
  });

  it("returns validation details for invalid calculation input without saving a result", async () => {
    const store = createMemoryStore();
    const app = createApp(store);
    const res = await app.request("/v1/models/00000000-0000-4000-8000-000000000001/calculations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scenarioId: "00000000-0000-4000-8000-000000000002",
        assumptions: [{ key: "cash_on_hand", value: {}, unit: "currency" }],
      }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("validation_failed");
    expect(body.details.fieldErrors.assumptions).toBeDefined();
    expect(store.calculations).toEqual([]);
  });

  it("rejects aggregation below min cohort", async () => {
    const app = createApp(createMemoryStore());
    const orgRes = await app.request("/v1/organizations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Bank", slug: "bank" }),
    });
    const org = await orgRes.json();
    const modelRes = await app.request("/v1/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationId: org.id, name: "Credit FL" }),
    });
    const model = await modelRes.json();
    const roundRes = await app.request("/v1/federation/rounds", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        modelId: model.id,
        modelVersionHash: "a".repeat(64),
        minCohortSize: 3,
      }),
    });
    const round = await roundRes.json();
    const agg = await app.request(`/v1/federation/rounds/${round.id}/aggregate`, {
      method: "POST",
    });
    expect(agg.status).toBe(409);
    const body = await agg.json();
    expect(body.error).toBe("cohort_too_small");
  });

  it("rejects incomplete AI cash inputs and labels the explicit legacy demo result", async () => {
    const store = createMemoryStore();
    const app = createApp(store, null, { mode: "demo" });
    const input = {
      modelId: "11111111-1111-4111-8111-111111111111",
      scenarioId: "22222222-2222-4222-8222-222222222222",
      assumptions: [
        { key: "cash_on_hand", value: 500_000, unit: "currency" },
        { key: "monthly_burn", value: 50_000, unit: "currency" },
        { key: "monthly_revenue", value: 0, unit: "currency" },
      ],
    };
    const request = (body: unknown, tool = "calculate_runway", target = app) =>
      target.request("/v1/ai/tools/" + tool, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    const missing = await request(input);
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({
      ok: false,
      issues: ["missing required assumption: revenue_growth_mom"],
    });
    expect(store.auditEvents).toEqual([]);

    const complete = {
      ...input,
      assumptions: [...input.assumptions, { key: "revenue_growth_mom", value: 0, unit: "percentage" }],
    };
    expect((await request(complete, "calculate_runway", createApp(store))).status).toBe(409);
    const sensitivity = await request(complete, "generate_sensitivity_table");
    expect(sensitivity.status).toBe(400);
    expect(await sensitivity.json()).toMatchObject({ error: "invalid_demo_cash_assumptions" });
    expect(store.auditEvents).toEqual([]);

    const result = await request(complete);
    expect(result.status).toBe(200);
    expect(result.headers.get("x-gefi-calculation-mode")).toBe("legacy_demo");
    expect(await result.json()).toMatchObject({ ok: true, result: { metrics: { runway_months: 10 } } });
  });
});
