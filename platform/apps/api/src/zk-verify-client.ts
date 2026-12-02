/** Validated v1 wire boundary. The local stub remains a simulation, not a proof. */
import { z } from "zod";
import {
  CONTRACT_VERSION,
  ClientVerifyRequestSchema,
  AggregationVerifyRequestSchema,
  VerifyResultSchema,
  ServiceErrorSchema,
  type VerifyResult,
} from "@gefi/schemas";
export type { VerifyResult } from "@gefi/schemas";
export type VerificationPolicy = { allowSimulation?: boolean };
const permitsSimulation = (policy: VerificationPolicy) => policy.allowSimulation === true && process.env.NODE_ENV !== "production";
const unavailable = (proofUri: string, detail: string): VerifyResult => ({schemaVersion:CONTRACT_VERSION,verified:false,prover:"deterministic_stub",proofUri,detail});

async function remoteVerify(
  path: string,
  input: { proofUri: string },
  policy: VerificationPolicy,
): Promise<VerifyResult> {
  const rejected = (detail: string): VerifyResult => ({
    schemaVersion: CONTRACT_VERSION,
    verified: false,
    prover: "deterministic_stub",
    proofUri: input.proofUri,
    detail,
  });
  try {
    const res = await fetch(`${process.env.ZK_VERIFIER_URL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(10_000),
    });
    const body: unknown = await res.json();
    if (!res.ok) {
      const error = ServiceErrorSchema.safeParse(body);
      return rejected(
        error.success
          ? `verifier_${error.data.error.code}`
          : "verifier_invalid_error",
      );
    }
    const result = VerifyResultSchema.safeParse(body);
    if (!result.success) return rejected("verifier_invalid_response");
    if (result.data.proofUri !== input.proofUri)
      return rejected("verifier_proof_uri_mismatch");
    // #74/#75: a named prover/URI is not an approved expected statement or key.
    // Enable ordinary success only when Session 04's context-bound adapter lands.
    if (result.data.verified && !permitsSimulation(policy)) return rejected("verifier_context_not_configured");
    return result.data;
  } catch {
    return rejected("verifier_unavailable_or_invalid_json");
  }
}

export async function verifyClientUpdateProof(
  input: Omit<z.infer<typeof ClientVerifyRequestSchema>, "schemaVersion">,
  policy: VerificationPolicy = {},
): Promise<VerifyResult> {
  const request = ClientVerifyRequestSchema.parse({
    schemaVersion: CONTRACT_VERSION,
    publicInputsHash: input.publicInputsHash,
    proofUri: input.proofUri,
  });
  if (process.env.ZK_VERIFIER_URL)
    return remoteVerify("/v1/verify/client-update", request, policy);
  if (!permitsSimulation(policy)) return unavailable(request.proofUri, "verifier_unconfigured");
  const ok = request.proofUri.includes(request.publicInputsHash.slice(0, 8));
  return VerifyResultSchema.parse({
    schemaVersion: CONTRACT_VERSION,
    verified: ok,
    prover: "deterministic_stub",
    proofUri: request.proofUri,
    detail: ok ? "stub_match" : "stub_mismatch",
  });
}

export async function verifyAggregationProof(
  input: Omit<
    z.infer<typeof AggregationVerifyRequestSchema>,
    "schemaVersion" | "proofUri"
  > & { proofUri?: string },
  policy: VerificationPolicy = {},
): Promise<VerifyResult> {
  const request = AggregationVerifyRequestSchema.parse({
    ...input,
    schemaVersion: CONTRACT_VERSION,
    proofUri:
      input.proofUri ??
      `r2://gefi-proofs/agg/${input.roundId}/${input.aggregateCommitment.slice(0, 16)}.proof`,
  });
  if (process.env.ZK_VERIFIER_URL)
    return remoteVerify("/v1/verify/aggregation", request, policy);
  if (!permitsSimulation(policy)) return unavailable(request.proofUri, "verifier_unconfigured");
  const ok = request.cohortSize >= request.minCohortSize;
  return VerifyResultSchema.parse({
    schemaVersion: CONTRACT_VERSION,
    verified: ok,
    prover: "deterministic_stub",
    proofUri: request.proofUri,
    detail: ok ? "stub_aggregate_ok" : "stub_cohort_too_small",
  });
}
