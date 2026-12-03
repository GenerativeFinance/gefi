import { CONTRACT_VERSION } from "@gefi/schemas";
import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createMemoryStore } from "@gefi/db";
import { createApp } from "./index.js";
import * as verifier from "./zk-verify-client.js";

// Failure history and possible disclosure survive the rejected HTTP request.
describe("failed acceptance", () => {
  it("retains a conservative exposure charge without accepted artifacts on verification failure", async () => {
    const state = createMemoryStore();
    const app = createApp(state, null, { mode: 'demo' });
    const post = async (path: string, body: unknown) => app.request(path, {
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
    });
    const org = await (await post("/v1/organizations",{name:"Test",slug:"test"})).json();
    const model = await (await post("/v1/models",{organizationId:org.id,name:"Test"})).json();
    const round = await (await post("/v1/federation/rounds",{modelId:model.id,modelVersionHash:"a".repeat(64),epsilonPerRound:0.75})).json();
    for (let i=0;i<3;i++) expect((await post(`/v1/federation/rounds/${round.id}/updates`,{
      participantId:randomUUID(),updateCommitment:`commit-${i}`,datasetSnapshotCommitment:`data-${i}`,signature:"demo-signature",dpApplied:true,
    })).status).toBe(201);
    const mock = vi.spyOn(verifier,"verifyAggregationProof").mockResolvedValue({schemaVersion:CONTRACT_VERSION,verified:false,prover:"ezkl",proofUri:"r2://invalid",detail:"invalid-proof"});
    try {
      expect((await post(`/v1/federation/rounds/${round.id}/aggregate`,{})).status).toBe(422);
      expect(state.privacyBudgets[0].epsilonSpent).toBe(0.75);
      expect(state.budgetReservations[0].status).toBe('spent');
      expect(state.exposureEvents).toHaveLength(1);
      expect(state.proofArtifacts).toEqual([]);
      expect(state.roundOperations[0].stage).toBe('failed');
      expect(state.roundEvents.some(e=>e.kind==='evidence.quarantined')).toBe(true);
    } finally { mock.mockRestore(); }
  });
});
