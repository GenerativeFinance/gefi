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

async function remoteVerify(
  path: string,
  input: { proofUri: string },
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
    return result.data;
  } catch {
    return rejected("verifier_unavailable_or_invalid_json");
  }
}

export async function verifyClientUpdateProof(
  input: Omit<z.infer<typeof ClientVerifyRequestSchema>, "schemaVersion">,
): Promise<VerifyResult> {
  const request = ClientVerifyRequestSchema.parse({
    schemaVersion: CONTRACT_VERSION,
    publicInputsHash: input.publicInputsHash,
    proofUri: input.proofUri,
  });
  if (process.env.ZK_VERIFIER_URL)
    return remoteVerify("/v1/verify/client-update", request);
  if (process.env.GEFI_MODE !== "demo") return VerifyResultSchema.parse({ schemaVersion: CONTRACT_VERSION, verified: false, prover: "deterministic_stub", proofUri: request.proofUri, detail: "verifier_not_configured" });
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
): Promise<VerifyResult> {
  const request = AggregationVerifyRequestSchema.parse({
    ...input,
    schemaVersion: CONTRACT_VERSION,
    proofUri:
      input.proofUri ??
      `r2://gefi-proofs/agg/${input.roundId}/${input.aggregateCommitment.slice(0, 16)}.proof`,
  });
  if (process.env.ZK_VERIFIER_URL)
    return remoteVerify("/v1/verify/aggregation", request);
  if (process.env.GEFI_MODE !== "demo") return VerifyResultSchema.parse({ schemaVersion: CONTRACT_VERSION, verified: false, prover: "deterministic_stub", proofUri: request.proofUri, detail: "verifier_not_configured" });
  const ok = request.cohortSize >= request.minCohortSize;
  return VerifyResultSchema.parse({
    schemaVersion: CONTRACT_VERSION,
    verified: ok,
    prover: "deterministic_stub",
    proofUri: request.proofUri,
    detail: ok ? "stub_aggregate_ok" : "stub_cohort_too_small",
  });
}
