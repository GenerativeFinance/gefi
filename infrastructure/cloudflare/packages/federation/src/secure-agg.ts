/** Public-seed masking SIMULATION only. No ECDH, confidential transport,
 * secret sharing or verified recovery is implemented by this reference. */
import { SecurityCapabilityUnavailable, validateReferenceVector } from "./reference-assurance.js";
import { mulberry32, seedFromString } from "./prng.js";

const enc = new TextEncoder();

/** sha-256 helper that returns 64-hex. */
async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(input));
  const b = new Uint8Array(buf);
  let h = "";
  for (let i = 0; i < b.length; i++) h += b[i]!.toString(16).padStart(2, "0");
  return h;
}

/** Deterministic JSON canonicaliser (matches compliance-engine/merkle). */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const obj = value as Record<string, unknown>;
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

export interface PairwiseMaskSource {
  /**
   * Generate a length-d mask for a pair `(self, peer)`. By contract:
   *   - The same pair, regardless of who asks, must yield the same mask.
   *   - Identity convention: `self < peer` adds; `self > peer` subtracts.
   * The implementation handles the sign internally based on lexical order.
   */
  pairwiseMask(roundId: string, self: string, peer: string, dim: number): Float64Array;
}

/**
 * Deterministic mask source — reproducible across all participants given
 * the same `roundId` + the same pair. Publicly reconstructible fixture source; no production source is implemented.
 */
export class DeterministicMaskSource implements PairwiseMaskSource {
  readonly assurance = "simulated" as const;
  pairwiseMask(roundId: string, self: string, peer: string, dim: number): Float64Array {
    if (!Number.isSafeInteger(dim) || dim < 1 || dim > 4096) throw new Error("invalid_reference_vector_shape");
    if (self === peer) throw new Error("pairwise_mask_self_peer_equal");
    const [lo, hi] = self < peer ? [self, peer] : [peer, self];
    const sign = self === lo ? 1 : -1;
    const seed = seedFromString(`${roundId}|${lo}|${hi}`);
    const rand = mulberry32(seed);
    const out = new Float64Array(dim);
    for (let i = 0; i < dim; i++) {
      // Centred uniform draws scale-matched to the gradient magnitudes a
      // typical FedAvg round operates at (≈ 1e-2). Real Bonawitz uses
      // much wider Z_q masks; we deliberately keep the magnitude small
      // so unit tests can sanity-check without floating-point flakes.
      out[i] = sign * (rand() - 0.5) * 0.01;
    }
    return out;
  }
}

export interface MaskInput {
  roundId: string;
  participantId: string;
  /** Sorted, deduplicated set of all participants in this round. */
  cohort: string[];
  /** The plaintext update to mask. */
  update: Float64Array;
}

export interface MaskOutput {
  assurance: "simulated";
  private: false;
  masked: Float64Array;
  /** sha-256(canonical(roundId, participantId, peers)) — tamper anchor. */
  maskSumSha256: string;
}

/**
 * Apply the sum of pairwise masks across `cohort \ {self}` to the update.
 * Returns the masked update and a fingerprint over the (roundId, self, peers)
 * tuple for fixture comparison. This public fingerprint does not verify
 * that any mask or privacy mechanism was correctly computed.
 */
export async function simulateMaskUpdate(
  input: MaskInput,
  source: PairwiseMaskSource = new DeterministicMaskSource(),
): Promise<MaskOutput> {
  const { roundId, participantId, cohort, update } = input;
  validateReferenceVector(update);
  if (cohort.length > 256 || new Set(cohort).size !== cohort.length) throw new Error("invalid_reference_cohort");
  if (!cohort.includes(participantId)) throw new Error("self_not_in_cohort");
  if (cohort.length < 2) throw new Error("cohort_too_small");
  const dim = update.length;
  const masked = new Float64Array(dim);
  masked.set(update);
  const peers = cohort.filter((p) => p !== participantId).sort();
  for (const peer of peers) {
    const m = source.pairwiseMask(roundId, participantId, peer, dim);
    validateReferenceVector(m);
    if (m.length !== dim) throw new Error("dim_mismatch");
    for (let i = 0; i < dim; i++) masked[i]! += m[i]!;
  }
  const maskSumSha256 = await sha256Hex(
    canonicalJson({ roundId, self: participantId, peers }),
  );
  return { masked, maskSumSha256, assurance: "simulated", private: false };
}

/**
 * Sum a list of masked updates. If every cohort member submitted, the
 * pairwise masks cancel exactly and the result equals Σ plaintext_update.
 * Returns the SUM, not the average — the FedAvg weighted-mean is computed
 * downstream in `aggregator.ts` because it needs sample counts.
 */
export function simulateAggregateMaskedUpdates(updates: Float64Array[]): Float64Array {
  if (updates.length === 0) throw new Error("no_updates");
  if (updates.length > 256) throw new Error("invalid_reference_cohort");
  updates.forEach(validateReferenceVector);
  const dim = updates[0]!.length;
  const out = new Float64Array(dim);
  for (const u of updates) {
    if (u.length !== dim) throw new Error("dim_mismatch");
    for (let i = 0; i < dim; i++) out[i]! += u[i]!;
  }
  return out;
}

/**
 * Dropout recovery. If a participant masked but didn't submit, their
 * pairwise masks are stuck in the aggregate. The surviving participants
 * each contribute the masks they shared with the dropout, signed
 * appropriately, so the orchestrator can subtract them out.
 *
 * Inputs:
 *   - `aggregate` — sum over the surviving submissions.
 *   - `dropouts`  — participant ids that masked-but-didn't-submit.
 *   - `survivors` — participant ids that submitted.
 *   - `roundId`   — round seed.
 * Returns the de-masked aggregate (Σ over the survivors' plaintext updates).
 *
 * Note this only works because masks are pairwise: each pairwise mask
 * appears in exactly one survivor's submission and must be subtracted
 * exactly once. We sum (survivor, dropout) masks across all such pairs.
 */
export function simulateUnmaskWithRecovery(
  aggregate: Float64Array,
  roundId: string,
  survivors: string[],
  dropouts: string[],
  source: PairwiseMaskSource = new DeterministicMaskSource(),
): Float64Array {
  validateReferenceVector(aggregate);
  if (survivors.length + dropouts.length > 256) throw new Error("invalid_reference_cohort");
  const out = new Float64Array(aggregate.length);
  out.set(aggregate);
  for (const s of survivors) {
    for (const d of dropouts) {
      // The survivor's submission carries +mask(s, d); subtract it so
      // the dropout's missing -mask(d, s) doesn't unbalance the sum.
      const m = source.pairwiseMask(roundId, s, d, aggregate.length);
      for (let i = 0; i < aggregate.length; i++) out[i]! -= m[i]!;
    }
  }
  return out;
}

/** Fail closed even if a caller injects a purportedly secure mask source. */
export async function maskUpdate(_input: MaskInput, _source?: PairwiseMaskSource): Promise<never> {
  throw new SecurityCapabilityUnavailable("private_secure_aggregation_unavailable");
}
export function aggregateMaskedUpdates(_updates: Float64Array[]): never {
  throw new SecurityCapabilityUnavailable("private_secure_aggregation_unavailable");
}
export function unmaskWithRecovery(_aggregate: Float64Array, _roundId: string, _survivors: string[], _dropouts: string[], _source?: PairwiseMaskSource): never {
  throw new SecurityCapabilityUnavailable("private_secure_aggregation_recovery_unavailable");
}
