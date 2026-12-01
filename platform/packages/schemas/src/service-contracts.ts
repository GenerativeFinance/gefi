/** Versioned wire adapters. Conformance vectors live in platform/contracts/v1. */
import { z } from "zod";
import wireSchema from "../../../contracts/v1/service.schema.json";

export const CONTRACT_VERSION = "gefi.contracts.v1" as const;
const version = z.literal(CONTRACT_VERSION);
const hash = z
  .string()
  .length(64)
  .regex(/^[0-9a-f]{64}$/);
const uri = z
  .string()
  .min(1)
  .max(2048)
  .regex(
    new RegExp(
      wireSchema.$defs.ClientVerifyRequest.properties.proofUri.pattern,
    ),
  );
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$(?![\s\S])/);
export const Int64Schema = z
  .string()
  .max(20)
  .regex(new RegExp(wireSchema.$defs.Int64.pattern));
export const Uint64Schema = z
  .string()
  .max(20)
  .regex(new RegExp(wireSchema.$defs.Uint64.pattern));
const message = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[\x20-\x7e]+$(?![\s\S])/);
const count = z.number().int().min(1).max(4294967295);
const small = Int64Schema.refine((v) => BigInt(v) >= -32n && BigInt(v) <= 32n);
const output = Int64Schema.refine((v) => BigInt(v) >= -80n && BigInt(v) <= 80n);
export const ClientVerifyRequestSchema = z
  .object({ schemaVersion: version, publicInputsHash: hash, proofUri: uri })
  .strict();
export const AggregationVerifyRequestSchema = z
  .object({
    schemaVersion: version,
    roundId: id,
    aggregateCommitment: hash,
    cohortSize: count,
    minCohortSize: count,
    modelVersionHash: hash,
    proofUri: uri,
  })
  .strict();
export const VerifyResultSchema = z
  .object({
    schemaVersion: version,
    verified: z.boolean(),
    prover: z.enum(["ezkl", "deterministic_stub"]),
    proofUri: uri,
    detail: message,
  })
  .strict();
export type VerifyResult = z.infer<typeof VerifyResultSchema>;
export const ServiceErrorSchema = z
  .object({
    schemaVersion: version,
    error: z
      .object({
        code: z.enum([
          "invalid_payload",
          "unsupported_version",
          "verification_failed",
          "internal_error",
        ]),
        message: message,
      })
      .strict(),
  })
  .strict();
export const PublicStatementSchema = z
  .object({
    schemaVersion: version,
    relation: z.literal("fzknum-1.0.0"),
    weight: small,
    clients: z
      .array(
        z
          .object({ x: small, y: small, count: z.number().int().min(1).max(4) })
          .strict(),
      )
      .length(3),
    output,
  })
  .strict();
export type PublicStatement = z.infer<typeof PublicStatementSchema>;
export const ProofManifestSchema = z
  .object({
    schemaVersion: version,
    kind: z.enum(["client_update", "aggregation"]),
    prover: z.enum(["ezkl", "deterministic_stub"]),
    proofUri: uri,
    publicInputsHash: hash,
    modelVersionHash: hash,
    commitment: hash,
    sequence: Uint64Schema,
    statement: PublicStatementSchema.optional(),
  })
  .strict();
export const EvidenceSchema = z
  .object({
    schemaVersion: version,
    runId: id,
    status: z.enum(["not_run", "blocked", "failed", "passed", "inconclusive"]),
    sourceRevision: z
      .string()
      .length(40)
      .regex(/^[0-9a-f]{40}$/),
    manifest: ProofManifestSchema.optional(),
    reason: message.optional(),
  })
  .strict();
export const ServiceSchemas = {
  Int64: Int64Schema,
  Uint64: Uint64Schema,
  ClientVerifyRequest: ClientVerifyRequestSchema,
  AggregationVerifyRequest: AggregationVerifyRequestSchema,
  VerifyResult: VerifyResultSchema,
  ServiceError: ServiceErrorSchema,
  PublicStatement: PublicStatementSchema,
  ProofManifest: ProofManifestSchema,
  Evidence: EvidenceSchema,
};

/** FZKNUM01's exact 84 input bytes followed by the signed i64 output. */
export function canonicalStatementBytes(value: unknown): Uint8Array {
  const s = PublicStatementSchema.parse(value);
  const bytes = new Uint8Array(92);
  bytes.set(new TextEncoder().encode("FZKNUM01"));
  const view = new DataView(bytes.buffer);
  view.setUint16(8, 1, true);
  view.setUint16(10, 3, true);
  view.setUint32(12, 16, true);
  view.setBigInt64(16, BigInt(s.weight), true);
  s.clients.forEach((c, i) => {
    view.setBigInt64(24 + 20 * i, BigInt(c.x), true);
    view.setBigInt64(32 + 20 * i, BigInt(c.y), true);
    view.setUint32(40 + 20 * i, c.count, true);
  });
  view.setBigInt64(84, BigInt(s.output), true);
  return bytes;
}
export async function canonicalStatementDigest(
  value: unknown,
): Promise<string> {
  const prefix = new TextEncoder().encode("gefi/statement/v1\0");
  const bytes = new Uint8Array(prefix.length + 92);
  bytes.set(prefix);
  bytes.set(canonicalStatementBytes(value), prefix.length);
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Exact rational round-to-nearest, ties-to-even, with checked i128 -> i64 bounds. */
export function roundEvenI64(numerator: string, denominator: string): string {
  const decimal = /^(?:0|[1-9][0-9]*|-[1-9][0-9]*)$(?![\s\S])/;
  if (!decimal.test(numerator) || !decimal.test(denominator))
    throw new Error("invalid rational encoding");
  const n = BigInt(numerator),
    d = BigInt(denominator);
  if (
    n < -(1n << 127n) ||
    n >= 1n << 127n ||
    d <= 0n ||
    d > 9223372036854775807n
  )
    throw new Error("rational out of range");
  let q = n / d,
    r = n % d;
  if (r < 0n) {
    q -= 1n;
    r += d;
  }
  if (2n * r > d || (2n * r === d && q % 2n !== 0n)) q += 1n;
  return Int64Schema.parse(q.toString());
}

/** Bounded rational export to fzknum's scale 16; check real [-2,2] before rounding. */
export function quantizeFzknum(numerator: string, denominator: string): string {
  const n = BigInt(Int64Schema.parse(numerator));
  const d = BigInt(Int64Schema.parse(denominator));
  if (d <= 0n || n < -2n * d || n > 2n * d)
    throw new Error("fzknum input out of range");
  return roundEvenI64((16n * n).toString(), d.toString());
}
