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

  it("scopes the ordinary per-model epsilon as a legacy counter, not differential privacy (#64)", async () => {
    const app = createApp(createMemoryStore());
    const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const org = await (await post("/v1/organizations", { name: "Scope", slug: "scope" })).json();
    const model = await (await post("/v1/models", { organizationId: org.id, name: "Counter" })).json();
    const roundRes = await post("/v1/federation/rounds", { modelId: model.id, modelVersionHash: "a".repeat(64), minCohortSize: 3 });
    expect(roundRes.status).toBe(201);
    const round = await roundRes.json();
    const budget = await (await app.request(`/v1/models/${model.id}/privacy-budget`)).json();
    const read = await (await app.request(`/v1/federation/rounds/${round.id}`)).json();
    expect(budget.epsilonReserved).toBe(0.5);
    for (const body of [round, budget, read]) {
      expect(body.accounting).toMatchObject({ status: "legacy_reservation_counter", differentialPrivacy: "not_established" });
      expect(body.privacyClaim).toContain("enforced differential privacy");
    }
  });

  it("carries calculation warnings and created model/scenario ids through the result envelope and its readback (#82)", async () => {
    const store = createMemoryStore();
    const app = createApp(store);
    const post = async (path: string, body: unknown) => {
      const res = await app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    };
    const org = (await post("/v1/organizations", { name: "Warnings", slug: "warnings" })).body;
    const model = (await post("/v1/models", { organizationId: org.id, name: "Unbounded runway" })).body;
    const scenario = (await post(`/v1/models/${model.id}/scenarios`, { name: "Revenue covers burn" })).body;
    const assumptions = [
      { key: "cash_on_hand", value: 1_000_000, unit: "currency" },
      { key: "monthly_burn", value: 50_000, unit: "currency" },
      { key: "monthly_revenue", value: 50_000, unit: "currency" },
    ];
    const validation = await post(`/v1/models/${model.id}/validations`, { scenarioId: scenario.id, assumptions });
    expect(validation.status).toBe(200);
    // A validation preview is discarded input: it saves no calculation.
    expect(store.calculations).toEqual([]);
    const calc = await post(`/v1/models/${model.id}/calculations`, { scenarioId: scenario.id, assumptions });
    expect(calc.status).toBe(201);
    expect(store.calculations.map(row => row.id)).toEqual([calc.body.calculationId]);
    expect(calc.body).toMatchObject({ modelId: model.id, scenarioId: scenario.id, runway: { staticEstimate: { status: "unbounded", months: null } } });
    expect(calc.body.warnings).toContain("runway_months is unbounded under flat net burn");
    // Validation warnings come first in the envelope, then the engine's own.
    expect(calc.body.warnings.slice(0, validation.body.warnings.length)).toEqual(validation.body.warnings);
    const stored = await app.request(`/v1/calculations/${calc.body.calculationId}`);
    expect(stored.status).toBe(200);
    expect(await stored.json()).toMatchObject({ id: calc.body.calculationId, modelId: model.id, scenarioId: scenario.id,
      warnings: calc.body.warnings, runway: calc.body.runway, metrics: calc.body.metrics });
    // A refused re-submission for the same scenario is discarded too: no second saved run, the first is unchanged.
    const refused = await post(`/v1/models/${model.id}/calculations`, { scenarioId: scenario.id, assumptions: assumptions.slice(1) });
    expect(refused).toEqual({ status: 400, body: { error: "calculation_input_invalid", code: "missing_required_assumption", key: "cash_on_hand" } });
    expect(store.calculations.map(row => row.id)).toEqual([calc.body.calculationId]);
    expect(await (await app.request(`/v1/calculations/${calc.body.calculationId}`)).json())
      .toMatchObject({ id: calc.body.calculationId, warnings: calc.body.warnings, runway: calc.body.runway });
  });

  it("runs a runway calculation", async () => {
    const store = createMemoryStore();
    const app = createApp(store);
    const orgRes = await app.request("/v1/organizations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Acme Capital", slug: "acme" }),
    });
    const org = await orgRes.json();
    const modelRes = await app.request("/v1/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationId: org.id, name: "Runway Model" }),
    });
    const model = await modelRes.json();
    const scenarioRes = await app.request(`/v1/models/${model.id}/scenarios`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Base" }),
    });
    const scenario = await scenarioRes.json();
    const calcRes = await app.request(`/v1/models/${model.id}/calculations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scenarioId: scenario.id,
        assumptions: [
          { key: "cash_on_hand", value: 1_000_000, unit: "currency" },
          { key: "monthly_burn", value: 100_000, unit: "currency" },
          { key: "monthly_revenue", value: 50_000, unit: "currency" },
        ],
      }),
    });
    expect(calcRes.status).toBe(201);
    const calc = await calcRes.json();
    expect(calc.metrics.runway_months).toBe(20);
    expect(calc.runway).toMatchObject({
      staticEstimate: { status: "finite", months: 20 },
      zeroCashCrossing: { status: "reached", period: 20 },
    });
    const stored = await app.request(`/v1/calculations/${calc.calculationId}`);
    expect(stored.status).toBe(200);
    expect(await stored.json()).toMatchObject({ runway: calc.runway, metrics: calc.metrics });
    delete store.calculations[0].runway;
    const historical = await (await app.request(`/v1/calculations/${calc.calculationId}`)).json();
    expect(historical.runway).toBeUndefined();
    expect(historical.metrics).toEqual(calc.metrics);
  });

  it("refuses a demo calculation with a missing required input instead of substituting a sample value", async () => {
    const store = createMemoryStore();
    const app = createApp(store);
    const org = await (await app.request("/v1/organizations", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Inputs Co", slug: "inputs" }),
    })).json();
    const model = await (await app.request("/v1/models", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ organizationId: org.id, name: "Inputs" }),
    })).json();
    const scenario = await (await app.request(`/v1/models/${model.id}/scenarios`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Base" }),
    })).json();
    const res = await app.request(`/v1/models/${model.id}/calculations`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ scenarioId: scenario.id, assumptions: [{ key: "monthly_burn", value: 50_000, unit: "currency" }] }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "calculation_input_invalid", code: "missing_required_assumption", key: "cash_on_hand" });
    expect(store.calculations).toHaveLength(0);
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

  it("invokes calculate_runway AI tool", async () => {
    const app = createApp(createMemoryStore());
    const res = await app.request("/v1/ai/tools/calculate_runway", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        modelId: "11111111-1111-4111-8111-111111111111",
        scenarioId: "22222222-2222-4222-8222-222222222222",
        assumptions: [
          { key: "cash_on_hand", value: 500_000, unit: "currency" },
          { key: "monthly_burn", value: 50_000, unit: "currency" },
          { key: "monthly_revenue", value: 0, unit: "currency" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.result.metrics.runway_months).toBe(10);
  });
});
