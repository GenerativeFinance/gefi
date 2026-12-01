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
  const proofUri = "r2://gefi-proofs/aaaaaaaa/proof";
  const client = await verifyClientUpdateProof({
    publicInputsHash: "a".repeat(64),
    proofUri,
  }, {allowSimulation:true});
  expect(client).toEqual({
    schemaVersion: CONTRACT_VERSION,
    verified: true,
    prover: "deterministic_stub",
    proofUri,
    detail: "stub_match",
  });
  const agg = await verifyAggregationProof({
    roundId: "r-1",
    aggregateCommitment: "a".repeat(64),
    modelVersionHash: "b".repeat(64),
    cohortSize: 2,
    minCohortSize: 3,
  }, {allowSimulation:true});
  expect(agg.verified).toBe(false);
  expect(agg.detail).toBe("stub_cohort_too_small");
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
