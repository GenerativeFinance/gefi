import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createMemoryStore } from "@gefi/db";
import { createApp } from "./index.js";

// #64 criterion 4: a stored `clipped: true` is a server constant and `dpApplied` is the participant's own claim.
// Neither may be presented as verified privacy evidence.
describe("contribution assurance labels", () => {
  const expected = { clipping: "not_verified", dpApplied: "participant_declared" };

  async function round() {
    const state = createMemoryStore();
    const app = createApp(state, null, { mode: "demo" });
    const post = (path: string, body: unknown) => app.request(path, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const org = await (await post("/v1/organizations", { name: "Synthetic", slug: "synthetic" })).json();
    const model = await (await post("/v1/models", { organizationId: org.id, name: "Synthetic" })).json();
    const created = await (await post("/v1/federation/rounds", { modelId: model.id, modelVersionHash: "a".repeat(64) })).json();
    return { state, app, post, roundId: created.id as string };
  }

  it("rejects non-object round requests without changing the cohort or budget", async () => {
    const { state, post } = await round();
    for (const body of [null, [], false, 42, "round"]) {
      const denied = await post("/v1/federation/rounds", body);
      expect(denied.status).toBe(400);
      expect(await denied.json()).toEqual({ error: "invalid_round_configuration" });
    }
    expect(state.trainingRounds).toHaveLength(1);
    expect(state.budgetReservations).toHaveLength(1);
  });

  it("labels a contribution that declares no DP as unverified, even though it is stored clipped", async () => {
    const { state, post, roundId } = await round();
    const response = await post(`/v1/federation/rounds/${roundId}/updates`, {
      participantId: randomUUID(), updateCommitment: "commit-synthetic-0", datasetSnapshotCommitment: "data-synthetic-0",
      signature: "synthetic-signature", dpApplied: false,
    });
    expect(response.status).toBe(201);
    const body = await response.json();
    // The stored stamp is unconditional: nothing checked this update's clipping.
    expect(body.clipped).toBe(true);
    expect(state.clientUpdates[0].clipped).toBe(true);
    expect(body.dpApplied).toBe(false);
    expect(body.assurance).toMatchObject(expected);
    // The label is a response annotation, not a stored claim.
    expect(state.clientUpdates[0]).not.toHaveProperty("assurance");
  });

  it("labels the updates returned by the round read", async () => {
    const { app, post, roundId } = await round();
    for (let i = 0; i < 2; i++) {
      expect((await post(`/v1/federation/rounds/${roundId}/updates`, {
        participantId: randomUUID(), updateCommitment: `commit-synthetic-${i}`, datasetSnapshotCommitment: `data-synthetic-${i}`,
        signature: "synthetic-signature", dpApplied: true,
      })).status).toBe(201);
    }
    const read = await (await app.request(`/v1/federation/rounds/${roundId}`)).json();
    expect(read.updates).toHaveLength(2);
    for (const update of read.updates) {
      expect(update).toMatchObject({ clipped: true, dpApplied: true, assurance: expected });
    }
    expect(read.accounting.differentialPrivacy).toBe("not_established");
  });
});
