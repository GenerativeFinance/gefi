import { expect, it } from "vitest";
import { createMemoryStore } from "@gefi/db";
import { createApp } from "./index.js";

// #82 criterion 2: model and scenario creation run exactly once per Idempotency-Key.
// The PostgreSQL path, with concurrent instances, is packages/db/tests/model-scenario-idempotency.test.ts.
it("creates a model and a scenario once per key, refuses a changed body and leaves unkeyed creation unchanged", async () => {
  const store = createMemoryStore();
  const app = createApp(store);
  const post = (path: string, body: unknown, key?: string) => app.request(path, { method: "POST",
    headers: { "content-type": "application/json", ...(key === undefined ? {} : { "Idempotency-Key": key }) }, body: JSON.stringify(body) });
  const org = await (await post("/v1/organizations", { name: "Idempotent", slug: "idempotent" })).json();

  const first = await post("/v1/models", { organizationId: org.id, name: "Plan" }, "model-create-1");
  expect(first.status).toBe(201);
  const model = await first.json();
  const retry = await post("/v1/models", { organizationId: org.id, name: "Plan" }, "model-create-1");
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual(model);
  expect(store.models).toHaveLength(1);
  expect(store.privacyBudgets).toHaveLength(1);
  expect(await (await post("/v1/models", { organizationId: org.id, name: "Other" }, "model-create-1")).json())
    .toEqual({ error: "idempotency_conflict" });
  expect((await post("/v1/models", { organizationId: org.id, name: "Plan" }, "not a key!")).status).toBe(400);
  // A different key, or no key at all, is a new model as before.
  expect((await post("/v1/models", { organizationId: org.id, name: "Plan" }, "model-create-2")).status).toBe(201);
  expect((await post("/v1/models", { organizationId: org.id, name: "Plan" })).status).toBe(201);
  expect((await post("/v1/models", { organizationId: org.id, name: "Plan" })).status).toBe(201);
  expect(store.models).toHaveLength(4);

  const path = `/v1/models/${model.id}/scenarios`;
  const scenario = await (await post(path, { name: "Base", description: "first" }, "scenario-create-1")).json();
  const again = await post(path, { name: "Base", description: "first" }, "scenario-create-1");
  expect(again.status).toBe(200);
  expect(await again.json()).toEqual(scenario);
  expect((await post(path, { name: "Base", description: "changed" }, "scenario-create-1")).status).toBe(409);
  expect(store.scenarios).toHaveLength(1);
  // The same key on another model is that model's own scenario.
  const other = store.models[1]!;
  expect((await post(`/v1/models/${other.id}/scenarios`, { name: "Base", description: "first" }, "scenario-create-1")).status).toBe(201);
  expect(store.scenarios).toHaveLength(2);
});
