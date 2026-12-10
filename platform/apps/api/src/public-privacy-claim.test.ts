import { describe, expect, it } from "vitest";
import { createMemoryStore } from "@gefi/db";
import { PUBLIC_PRIVACY_CLAIM } from "@gefi/schemas";
import { createApp } from "./index.js";

// #64 criterion 4: the exported public claim must be the claim the API actually serves, so a consumer of
// @gefi/schemas cannot publish the superseded secure-aggregation and (ε,δ) wording.
describe("exported public privacy claim", () => {
  it("is the privacyClaim served on a synthetic round", async () => {
    const app = createApp(createMemoryStore(), null, { mode: "demo" });
    const post = (path: string, body: unknown) => app.request(path, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const org = await (await post("/v1/organizations", { name: "Synthetic", slug: "synthetic-claim" })).json();
    const model = await (await post("/v1/models", { organizationId: org.id, name: "Synthetic" })).json();
    const created = await post("/v1/federation/rounds", { modelId: model.id, modelVersionHash: "a".repeat(64) });
    expect(created.status).toBe(201);
    const round = await created.json();
    const read = await (await app.request(`/v1/federation/rounds/${round.id}`)).json();
    const budget = await (await app.request(`/v1/models/${model.id}/privacy-budget`)).json();
    const health = await (await app.request("/health")).json();
    for (const body of [health, round, read, budget]) expect(body.privacyClaim).toBe(PUBLIC_PRIVACY_CLAIM);
  });

  it("does not assert the superseded guarantees", () => {
    expect(PUBLIC_PRIVACY_CLAIM).toContain("unavailable");
    expect(PUBLIC_PRIVACY_CLAIM).not.toMatch(/\(ε,\s*δ\)|protected through secure aggregation|privacy guarantee under/);
  });
});
