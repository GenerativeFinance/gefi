/** Seeded numerical SIMULATION only. It neither samples production privacy
 * randomness nor computes an admission/accounting bound. */
import {
  SecurityCapabilityUnavailable,
  validateReferenceVector,
} from "./reference-assurance.js";
import { gaussianFactory, mulberry32 } from "./prng.js";

/**
 * Clip a bounded finite reference vector to L2 norm `<= clipNorm`.
 * Invalid clipping bounds reject rather than silently disabling clipping.
 */
export function l2Clip(v: Float64Array, clipNorm: number): Float64Array {
  validateReferenceVector(v);
  if (!Number.isFinite(clipNorm) || clipNorm <= 0 || clipNorm > 1e9)
    throw new Error("invalid_clip_norm");
  let sq = 0;
  for (let i = 0; i < v.length; i++) sq += v[i]! * v[i]!;
  const norm = Math.sqrt(sq);
  if (norm <= clipNorm) return v;
  const scale = clipNorm / norm;
  const out = new Float64Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i]! * scale;
  return out;
}

export interface AddNoiseInput {
  vector: Float64Array;
  noiseMultiplier: number;
  clipNorm: number;
  /** Seed for the deterministic Gaussian PRNG. */
  seed: number;
}

/**
 * Deterministic Gaussian-shaped fixture perturbations with standard deviation
 * noiseMultiplier * clipNorm. Zero leaves the fixture untouched; neither mode is DP.
 */
export function simulateGaussianNoise(input: AddNoiseInput): Float64Array {
  const { vector, noiseMultiplier, clipNorm, seed } = input;
  validateReferenceVector(vector);
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error("invalid_reference_seed");
  if (
    !Number.isFinite(noiseMultiplier) ||
    noiseMultiplier < 0 ||
    noiseMultiplier > 1000 ||
    !Number.isFinite(clipNorm) ||
    clipNorm <= 0 ||
    clipNorm > 1e9
  )
    throw new Error("invalid_reference_noise_parameters");
  if (noiseMultiplier === 0) return vector;
  const stddev = noiseMultiplier * clipNorm;
  const gauss = gaussianFactory(mulberry32(seed));
  const out = new Float64Array(vector.length);
  for (let i = 0; i < vector.length; i++)
    out[i] = vector[i]! + gauss() * stddev;
  return out;
}

/** Simulate clipping plus seeded Gaussian-shaped numerical perturbations. */
export function simulateDpSgd(
  update: Float64Array,
  noiseMultiplier: number,
  clipNorm: number,
  seed: number,
): Float64Array {
  return simulateGaussianNoise({
    vector: l2Clip(update, clipNorm),
    noiseMultiplier,
    clipNorm,
    seed,
  });
}

/** Legacy heuristic for public fixtures only; never a privacy bound or budget cost. */
export function simulateEpsilonHeuristic(
  noiseMultiplier: number,
  rounds: number,
  delta: number,
  samplingRate: number,
): number {
  if (
    ![noiseMultiplier, rounds, delta, samplingRate].every(Number.isFinite) ||
    noiseMultiplier < 0 ||
    !Number.isSafeInteger(rounds) ||
    rounds < 0 ||
    rounds > 10000 ||
    samplingRate <= 0 ||
    samplingRate > 1
  )
    throw new Error("invalid_reference_heuristic_parameters");
  if (delta <= 0 || delta >= 1) throw new Error("delta_out_of_range");
  if (noiseMultiplier === 0) return Infinity;
  return (
    (samplingRate * Math.sqrt(2 * rounds * Math.log(1 / delta))) /
    noiseMultiplier
  );
}

/** No production sampler/accountant is integrated in these reference functions. */
export function addGaussianNoise(_input: AddNoiseInput): never {
  throw new SecurityCapabilityUnavailable("privacy_sampler_unavailable");
}
export function applyDpSgd(
  _update: Float64Array,
  _noiseMultiplier: number,
  _clipNorm: number,
  _seed: number,
): never {
  throw new SecurityCapabilityUnavailable("private_training_unavailable");
}
export function estimateEpsilon(
  _noiseMultiplier: number,
  _rounds: number,
  _delta: number,
  _samplingRate: number,
): never {
  throw new SecurityCapabilityUnavailable(
    "validated_privacy_accountant_unavailable",
  );
}
