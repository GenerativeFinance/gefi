/* Copyright 2026 GeFi Labs. SPDX-License-Identifier: Apache-2.0 */
/** Public-fixture linear trainer with deterministic perturbations.
 * No privacy randomness, DP accountant, confidential transport or attestation
 * is implemented here. Distinct fixture seeds do not prove independence/DP. */
import { simulateGaussianNoise } from "@gefi/federation/dp";
import {
  SecurityCapabilityUnavailable,
  REFERENCE_ASSURANCE,
  validateReferenceVector,
} from "@gefi/federation";
import type { DataAdapter } from "./adapters.js";

/** Deterministically vary public fixture perturbations, not privacy randomness. */
function mixSeed(dpSeed: number, epoch: number, batchIdx: number): number {
  let z =
    (dpSeed | 0) ^
    Math.imul(epoch + 1, 0x9e3779b1) ^
    Math.imul(batchIdx + 1, 0x85ebca77);
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  z = z ^ (z >>> 16);
  return z >>> 0;
}

export interface TrainInput {
  baseline: Float64Array;
  adapter: DataAdapter;
  /** Number of full passes over the local data. Default 1. */
  epochs?: number;
  /** SGD learning rate. */
  learningRate?: number;
  /** Mini-batch size — the adapter is asked for `batchSize` rows at a time. */
  batchSize?: number;
  /** Numerical fixture parameters; they do not establish differential privacy. */
  dpNoiseMultiplier: number;
  dpL2Clip: number;
  /** Public fixture seed, never production privacy randomness. */
  dpSeed: number;
}

export interface TrainOutput {
  simulation: true;
  assurance: typeof REFERENCE_ASSURANCE;
  /** weight-delta * sampleCount (orchestrator divides by Σ n). */
  scaledDelta: Float64Array;
  /** Total examples consumed in this training run. */
  sampleCount: number;
  /** Final local loss after training. Surfaced in the audit log. */
  finalLoss: number;
}

/** Simulate local clipping/seeded perturbations over public fixture data only. */
export async function simulateTrainOneRound(
  input: TrainInput,
): Promise<TrainOutput> {
  const epochs = input.epochs ?? 1;
  const lr = input.learningRate ?? 0.05;
  const batchSize = input.batchSize ?? 64;
  const dim = input.baseline.length;
  validateReferenceVector(input.baseline);
  if (
    !Number.isSafeInteger(epochs) ||
    epochs < 1 ||
    epochs > 100 ||
    !Number.isSafeInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > 4096 ||
    !Number.isFinite(lr) ||
    lr <= 0 ||
    lr > 1 ||
    !Number.isFinite(input.dpL2Clip) ||
    input.dpL2Clip <= 0 ||
    input.dpL2Clip > 1e9 ||
    !Number.isFinite(input.dpNoiseMultiplier) ||
    input.dpNoiseMultiplier < 0 ||
    input.dpNoiseMultiplier > 1000 ||
    !Number.isSafeInteger(input.dpSeed) ||
    input.dpSeed < 0 ||
    input.dpSeed > 0xffffffff
  )
    throw new Error("invalid_reference_training_parameters");

  // Working copy of the weights — gradient descent mutates this.
  const w = new Float64Array(dim);
  w.set(input.baseline);

  let total = 0;
  let lastLoss = 0;

  for (let epoch = 0; epoch < epochs; epoch++) {
    let cursor: string | null = null;
    let batchIdx = 0;
    do {
      const batch = await input.adapter.read(cursor, batchSize);
      cursor = batch.cursor;
      if (batch.X.length === 0) break;

      // Per-example gradient = 2 * (w·x − y) * x. We accumulate the
      // *clipped* per-example gradient sum so per-example sensitivity
      // is bounded to dpL2Clip regardless of outliers.
      const sumClipped = new Float64Array(dim);
      let batchLoss = 0;
      for (let i = 0; i < batch.X.length; i++) {
        const x = batch.X[i]!;
        if (x.length !== dim) throw new Error("batch_dim_mismatch");
        let pred = 0;
        for (let j = 0; j < dim; j++) pred += w[j]! * x[j]!;
        const err = pred - batch.y[i]!;
        batchLoss += err * err;
        const g = new Float64Array(dim);
        for (let j = 0; j < dim; j++) g[j] = 2 * err * x[j]!;
        // Per-example clip — see header comment.
        let sq = 0;
        for (let j = 0; j < dim; j++) sq += g[j]! * g[j]!;
        const norm = Math.sqrt(sq);
        const scale = norm <= input.dpL2Clip ? 1 : input.dpL2Clip / norm;
        for (let j = 0; j < dim; j++) sumClipped[j]! += scale * g[j]!;
      }
      lastLoss = batchLoss / batch.X.length;
      // Perturb the clipped fixture batch sum without re-clipping it.
      // The mixed seed only changes a deterministic reference stream;
      // it does not establish independent privacy randomness or an accountant.
      const noisy = simulateGaussianNoise({
        vector: sumClipped,
        noiseMultiplier: input.dpNoiseMultiplier,
        clipNorm: input.dpL2Clip,
        seed: mixSeed(input.dpSeed, epoch, batchIdx),
      });
      // Apply averaged update: w -= η * (1/N) * (Σ clipped + noise)
      const inv = 1 / batch.X.length;
      for (let j = 0; j < dim; j++) w[j]! -= lr * inv * noisy[j]!;
      total += batch.X.length;
      batchIdx++;
    } while (cursor !== null);
  }

  // Output: scaled weight delta = (w - baseline) * sampleCount.
  const delta = new Float64Array(dim);
  for (let j = 0; j < dim; j++) delta[j] = (w[j]! - input.baseline[j]!) * total;

  return {
    scaledDelta: delta,
    sampleCount: total,
    finalLoss: lastLoss,
    simulation: true,
    assurance: REFERENCE_ASSURANCE,
  };
}

/** Refuse private training before reading any adapter data. */
export async function trainOneRound(_input: TrainInput): Promise<never> {
  throw new SecurityCapabilityUnavailable("private_training_unavailable");
}
