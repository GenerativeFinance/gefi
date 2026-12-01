import { createMemoryStore } from "@gefi/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  verifyClientUpdateProof,
  verifyAggregationProof,
} from "./zk-verify-client";
import { createApp } from "./index";
import { CONTRACT_VERSION, ServiceErrorSchema } from "@gefi/schemas";
const input = {
  publicInputsHash: "a".repeat(64),
  proofUri: "r2://gefi-proofs/aaaaaaaa/proof",
};
const result = {
  schemaVersion: CONTRACT_VERSION,
  verified: true,
  prover: "deterministic_stub",
  proofUri: input.proofUri,
  detail: "stub_match",
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function mock(body: unknown, status = 200) {
  vi.stubEnv("ZK_VERIFIER_URL", "http://verifier");
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
describe("verifier boundary", () => {
  it("sends versioned camelCase and validates success", async () => {
    const fetch = mock(result);
    expect(await verifyClientUpdateProof(input, {allowSimulation:true})).toEqual(result);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      ...input,
      schemaVersion: CONTRACT_VERSION,
    });
  });
  it("sends the aggregation contract", async () => {
    const fetch = mock(result);
    await verifyAggregationProof({
      roundId: "round-1",
      aggregateCommitment: "b".repeat(64),
      modelVersionHash: "c".repeat(64),
      cohortSize: 3,
      minCohortSize: 3,
      proofUri: input.proofUri,
    });
    expect(JSON.parse(fetch.mock.calls[0][1].body).schemaVersion).toBe(
      CONTRACT_VERSION,
    );
    expect(fetch.mock.calls[0][0]).toBe(
      "http://verifier/v1/verify/aggregation",
    );
  });
  for (const body of [
    { ...result, proof_uri: result.proofUri, proofUri: undefined },
    { ...result, schemaVersion: "v2" },
    { ...result, verified: "true" },
    { ...result, prover: "ezkl_stub" },
    { ...result, proofUri: "r2://other/proof" },
    { verified: true },
    null,
  ]) {
    it(`fails closed for malformed/mismatched response ${JSON.stringify(body)}`, async () => {
      mock(body);
      expect((await verifyClientUpdateProof(input)).verified).toBe(false);
    });
  }
  it("validates error envelopes", async () => {
    mock(
      ServiceErrorSchema.parse({
        schemaVersion: CONTRACT_VERSION,
        error: { code: "unsupported_version", message: "unknown version" },
      }),
      422,
    );
    expect((await verifyClientUpdateProof(input)).detail).toBe(
      "verifier_unsupported_version",
    );
  });
  it("rejects incompatible errors", async () => {
    mock({ error: "bad" }, 500);
    expect((await verifyClientUpdateProof(input)).detail).toBe(
      "verifier_invalid_error",
    );
  });
  it("fails closed on non-JSON and network failure", async () => {
    mock(null);
    vi.mocked(fetch).mockResolvedValueOnce(new Response("bad json"));
    expect((await verifyClientUpdateProof(input)).verified).toBe(false);
    vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
    expect((await verifyClientUpdateProof(input)).verified).toBe(false);
  });
  it("rejects invalid requests before fetch", async () => {
    const fetch = mock(result);
    await expect(
      verifyClientUpdateProof({ ...input, publicInputsHash: "" }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("control API proof adapter", () => {
  it("maps a client verification request without leaking kind to the wire", async () => {
    vi.stubEnv("ZK_VERIFIER_URL", "");
    vi.stubEnv("GEFI_MODE", "demo");
    const store = createMemoryStore();
    store.trainingRounds.push({ id: "round-1", modelId: "model-1", modelVersionHash: "b".repeat(64),
      status: "enrolling", protocolVersion: "gefi-fl-v0.1", minCohortSize: 3, privacy: {}, createdAt: new Date(), completedAt: null });
    const response = await createApp(store).request(
      "/v1/federation/rounds/round-1/proofs/verify",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "client_update", ...input }),
      },
    );
    expect(response.status).toBe(200);
    expect((await response.json()).prover).toBe("deterministic_stub");
  });
  it("leaves a full-quorum round and its budget unchanged when verification is unavailable", async () => {
    vi.stubEnv("GEFI_MODE", "");
    vi.stubEnv("ZK_VERIFIER_URL", "");
    const store = createMemoryStore();
    const app = createApp(store);
    const post = (path: string, body: unknown) => app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const organization = await (await post("/v1/organizations", { name: "Fixture", slug: "fixture" })).json();
    const model = await (await post("/v1/models", { organizationId: organization.id, name: "Fixture" })).json();
    const round = await (await post("/v1/federation/rounds", {
      modelId: model.id,
      modelVersionHash: "b".repeat(64),
      minCohortSize: 3,
    })).json();
    const path = "/v1/federation/rounds/" + round.id;
    for (const participantId of ["fixture-a", "fixture-b", "fixture-c"]) {
      expect((await post(path + "/updates", {
        participantId,
        updateCommitment: "c".repeat(64),
        datasetSnapshotCommitment: "d".repeat(64),
        signature: "synthetic legacy fixture",
        dpApplied: true,
      })).status).toBe(201);
    }
    const budgetPath = "/v1/models/" + model.id + "/privacy-budget";
    const before = await (await app.request(budgetPath)).json();

    const response = await post(path + "/aggregate", {});
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "verification_unavailable" });
    expect(await (await app.request(budgetPath)).json()).toEqual(before);
    expect(store.trainingRounds[0]).toMatchObject({ status: "enrolling", completedAt: null });
    expect(store.proofArtifacts).toEqual([]);
  });
  it("rejects unknown kinds and malformed bodies clearly", async () => {
    for (const body of [JSON.stringify({ kind: "new_kind", ...input }), "{"]) {
      const response = await createApp(createMemoryStore()).request(
        "/v1/federation/rounds/round-1/proofs/verify",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        },
      );
      expect(response.status).toBe(422);
      ServiceErrorSchema.parse(await response.json());
    }
  });
});

describe("ordinary verification cannot accept simulation or missing expected context",()=>{
 it("rejects local proof-shaped success unless explicitly simulated",async()=>{
  vi.stubEnv("ZK_VERIFIER_URL","");
  expect((await verifyClientUpdateProof(input)).verified).toBe(false);
  expect((await verifyClientUpdateProof(input,{allowSimulation:true})).verified).toBe(true);
 });
 it("rejects remote stub and named-prover success without approved key/statement context",async()=>{
  mock(result);
  expect((await verifyClientUpdateProof(input)).detail).toBe("verifier_context_not_configured");
  mock({...result,prover:"ezkl",detail:"named_backend_without_context"});
  expect((await verifyClientUpdateProof(input)).verified).toBe(false);
 });
 it("does not permit simulation in production",async()=>{
  vi.stubEnv("NODE_ENV","production");vi.stubEnv("ZK_VERIFIER_URL","");
  expect((await verifyClientUpdateProof(input,{allowSimulation:true})).verified).toBe(false);
 });
});
