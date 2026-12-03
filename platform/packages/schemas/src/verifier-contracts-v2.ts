import { z } from "zod";
import { PublicStatementSchema, canonicalStatementDigest } from "./service-contracts";
import { canonical, bytesDigest } from "./domain/common";

export const VERIFIER_V2 = "gefi.verifier.v2" as const;
const id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const timestamp = z.iso.datetime();
export const VerifierKeyContextV2 = z.object({ keyContextId: id, verifyingKeyDigest: hash, provingParametersDigest: hash }).strict();
export const ApplicationContextV2 = z.object({
  tenantId: id, projectId: id, modelId: id, modelVersionId: id, roundId: id, rosterDigest: hash, policyDigest: hash,
  parent: z.discriminatedUnion("kind", [z.object({ kind: z.literal("root") }).strict(),
    z.object({ kind: z.literal("continuation"), attemptId: id, artifactDigest: hash }).strict()]),
}).strict();
export const VerifierExpectedContextV2 = z.object({
  admissionContextId: id, application: ApplicationContextV2, key: VerifierKeyContextV2,
  upstreamRevision: z.literal("1a8192fb1552ae4e124ef305841e81f540079d43"),
  numericContractId: z.literal("fzknum-1.0.0"), numericContractDigest: z.literal("87d097bb7c7af37def94289290fb53e996fc63094144150bc4b1e7112a8b50c0"),
  statementDigest: hash, proofArtifact: z.object({ sha256: hash, byteLength: z.literal(128) }).strict(),
}).strict();
export const GenuineVerifyRequestV2 = z.object({
  schemaVersion: z.literal(VERIFIER_V2), requestId: id, backend: z.literal("fzkml_groth16"),
  relation: z.literal("fzknum-1.0.0"), deadlineAt: timestamp,
  expected: VerifierExpectedContextV2,
  // Reuse v1's exact numeric statement and existing 92-byte serialization.
  statement: PublicStatementSchema,
  proof: z.object({ encoding: z.literal("base64"), bytes: z.string().length(172).regex(/^[A-Za-z0-9+/]{171}=$/) }).strict(),
}).strict();
const resultBase = {
  schemaVersion: z.literal(VERIFIER_V2), requestId: id, backend: z.literal("fzkml_groth16"),
  proofDigest: hash, proofByteLength: z.literal(128), statementDigest: hash, expectedContextDigest: hash,
  key: VerifierKeyContextV2,
  verificationScope: z.literal("numeric_statement_only"), applicationBinding: z.literal("not_proven"),
  verifierSourceRevision: z.string().regex(/^[a-f0-9]{40}$/), verifierEnvironmentDigest: hash,
};
export const GenuineVerifyResultV2 = z.discriminatedUnion("status", [
  z.object({ ...resultBase, status: z.literal("passed"), verified: z.literal(true), reason: z.literal("verified_numeric_statement") }).strict(),
  z.object({ ...resultBase, status: z.literal("failed"), verified: z.literal(false), reason: z.enum(["proof_rejected", "artifact_mismatch", "statement_mismatch", "context_mismatch", "key_mismatch", "unauthorized"]) }).strict(),
  z.object({ ...resultBase, status: z.literal("blocked"), verified: z.literal(false), reason: z.enum(["backend_unavailable", "key_context_unavailable", "unsupported_relation", "deadline_exceeded", "internal_error"]) }).strict(),
]);
export const GenuineVerifierErrorV2 = z.discriminatedUnion("status", [
  z.object({ schemaVersion: z.literal(VERIFIER_V2), requestId: id.nullable(), status: z.literal("failed"), verified: z.literal(false),
    code: z.enum(["validation_failed", "unauthorized", "context_mismatch", "artifact_mismatch", "statement_mismatch", "key_mismatch"]) }).strict(),
  z.object({ schemaVersion: z.literal(VERIFIER_V2), requestId: id.nullable(), status: z.literal("blocked"), verified: z.literal(false),
    code: z.enum(["backend_unavailable", "key_context_unavailable", "unsupported_relation", "deadline_exceeded", "internal_error"]) }).strict(),
]);
export type GenuineVerifyRequestV2 = z.infer<typeof GenuineVerifyRequestV2>;
export type GenuineVerifyResultV2 = z.infer<typeof GenuineVerifyResultV2>;
export type TrustedVerifierAdmissionV2 = {
  requestId: string; expected: z.infer<typeof VerifierExpectedContextV2>;
  admissionExpiresAt: string; activeKey: z.infer<typeof VerifierKeyContextV2> | null;
};
export class VerifierBoundaryError extends Error {
  constructor(readonly code: "context_mismatch" | "artifact_mismatch" | "statement_mismatch" | "key_mismatch" | "key_context_unavailable" | "deadline_exceeded") { super(code); }
}
export async function expectedContextDigestV2(context: z.infer<typeof VerifierExpectedContextV2>): Promise<string> {
  return bytesDigest(new TextEncoder().encode("gefi/verifier-context/v2\0" + canonical(VerifierExpectedContextV2.parse(context))));
}

/** trusted MUST be loaded by authenticated service admission from immutable
 * server-owned records. Parsing body.expected never establishes authority.
 * This admits bytes for native verification; it never verifies a proof itself.
 */
export async function admitGenuineVerifyRequestV2(input: unknown, trusted: TrustedVerifierAdmissionV2, now = Date.now()) {
  const request = GenuineVerifyRequestV2.parse(input);
  const expected = VerifierExpectedContextV2.parse(trusted.expected);
  if (!Number.isFinite(now) || Date.parse(timestamp.parse(trusted.admissionExpiresAt)) <= now || Date.parse(request.deadlineAt) <= now
    || Date.parse(request.deadlineAt) > Date.parse(trusted.admissionExpiresAt) || Date.parse(request.deadlineAt) > now + 300_000) throw new VerifierBoundaryError("deadline_exceeded");
  if (request.requestId !== trusted.requestId || canonical(request.expected) !== canonical(expected)) throw new VerifierBoundaryError("context_mismatch");
  if (!trusted.activeKey) throw new VerifierBoundaryError("key_context_unavailable");
  if (canonical(VerifierKeyContextV2.parse(trusted.activeKey)) !== canonical(expected.key)) throw new VerifierBoundaryError("key_mismatch");
  const proofBytes = Uint8Array.from(atob(request.proof.bytes), (c) => c.charCodeAt(0));
  if (proofBytes.length !== 128 || btoa(String.fromCharCode(...proofBytes)) !== request.proof.bytes || await bytesDigest(proofBytes) !== expected.proofArtifact.sha256) throw new VerifierBoundaryError("artifact_mismatch");
  if (await canonicalStatementDigest(request.statement) !== expected.statementDigest) throw new VerifierBoundaryError("statement_mismatch");
  return { request, proofBytes: new Uint8Array(proofBytes), expectedContextDigest: await expectedContextDigestV2(expected) };
}

/** Authenticated verifier transport + actual native execution are prerequisites.
 * A structurally valid result/fixture alone is never genuine proof evidence.
 */
export async function bindGenuineVerifyResultV2(input: unknown, admitted: Awaited<ReturnType<typeof admitGenuineVerifyRequestV2>>) {
  const result = GenuineVerifyResultV2.parse(input), request = admitted.request;
  if (result.requestId !== request.requestId || result.proofDigest !== request.expected.proofArtifact.sha256 || result.statementDigest !== request.expected.statementDigest
    || result.expectedContextDigest !== admitted.expectedContextDigest || canonical(result.key) !== canonical(request.expected.key)) throw new VerifierBoundaryError("context_mismatch");
  return result;
}
