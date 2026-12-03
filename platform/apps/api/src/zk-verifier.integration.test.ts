import { afterEach, expect, it, vi } from "vitest";
import {
  verifyClientUpdateProof,
  verifyAggregationProof,
} from "./zk-verify-client";
import { CONTRACT_VERSION, ServiceErrorSchema } from "@gefi/schemas";
const url = process.env.TEST_ZK_VERIFIER_URL;
afterEach(() => vi.unstubAllEnvs());
it.runIf(url)("TypeScript talks to the actual Rust HTTP service", async () => {
  vi.stubEnv("ZK_VERIFIER_URL", url!);
  const ready = await fetch(`${url}/ready`);
  expect(ready.status).toBe(200);
  expect(await ready.json()).toMatchObject({
    ok: true, service: "gefi-zk-verifier", mode: "demo",
    proofVerification: "unavailable", productionReady: false,
  });
  const proofUri = "r2://gefi-proofs/aaaaaaaa/proof";
  const client = await verifyClientUpdateProof({
    publicInputsHash: "a".repeat(64),
    proofUri,
  });
  expect(client).toEqual({
    schemaVersion: CONTRACT_VERSION,
    verified: false,
    prover: "deterministic_stub",
    proofUri,
    detail: "verifier_internal_error",
  });
  const agg = await verifyAggregationProof({
    roundId: "r-1",
    aggregateCommitment: "a".repeat(64),
    modelVersionHash: "b".repeat(64),
    cohortSize: 2,
    minCohortSize: 3,
  });
  expect(agg.verified).toBe(false);
  expect(agg.detail).toBe("verifier_internal_error");
  const unavailable = await fetch(`${url}/v1/verify/client-update`, {
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({schemaVersion:CONTRACT_VERSION,publicInputsHash:"a".repeat(64),proofUri}),
  });
  expect(unavailable.status).toBe(503);
  expect(ServiceErrorSchema.parse(await unavailable.json()).error.code).toBe("internal_error");
  const response = await fetch(`${url}/v1/verify/client-update`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schemaVersion: "v2",
      publicInputsHash: "a".repeat(64),
      proofUri,
    }),
  });
  expect(response.status).toBe(422);
  expect(ServiceErrorSchema.parse(await response.json()).error.code).toBe(
    "unsupported_version",
  );
});
