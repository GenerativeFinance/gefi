import { describe, expect, it } from "vitest";
import {
  maskUpdate,
  unmaskWithRecovery,
  aggregateMaskedUpdates,
  DeterministicMaskSource,
  simulateMaskUpdate,
} from "./secure-agg.js";
import {
  addGaussianNoise,
  applyDpSgd,
  estimateEpsilon,
  simulateGaussianNoise,
  l2Clip,
} from "./dp.js";
import { aggregateAndAverage } from "./aggregator.js";
import {
  REFERENCE_ASSURANCE,
  requireReferenceAssurance,
} from "./reference-assurance.js";

const input = {
  roundId: "public-round",
  participantId: "alice",
  cohort: ["alice", "bob"],
  update: new Float64Array([1, 2]),
};
describe("required reference security fails closed", () => {
  it.each([
    "privateAggregation",
    "differentialPrivacy",
    "hardwareAttestation",
    "financialEvaluation",
  ])("rejects required %s", (capability) => {
    expect(() => requireReferenceAssurance({ [capability]: true })).toThrow(
      `${capability}_unavailable`,
    );
  });
  it.each([
    null,
    true,
    [],
    { privateAggregation: "true" },
    { privateAggregation: 1 },
    { production: true },
    { verified: true },
  ])("rejects malformed or downgrade requirements %#", (value) => {
    expect(() => requireReferenceAssurance(value)).toThrow(
      "invalid_security_requirements",
    );
  });
  it("reports independent capability states without a secure boolean", () => {
    expect(REFERENCE_ASSURANCE).toEqual({
      protocol: "simulated",
      numericalVerification: "not_run",
      differentialPrivacy: "unavailable",
      hardwareAttestation: "unavailable",
      financialEvaluation: "not_evaluated",
    });
    expect(Object.isFrozen(REFERENCE_ASSURANCE)).toBe(true);
  });
  it("never selects public-seed masking implicitly or trusts an injected source", async () => {
    await expect(maskUpdate(input)).rejects.toThrow(
      "private_secure_aggregation_unavailable",
    );
    const fake = {
      pairwiseMask: () => new Float64Array([0, 0]),
      verified: true,
    };
    await expect(maskUpdate(input, fake)).rejects.toThrow(
      "private_secure_aggregation_unavailable",
    );
    expect(() => aggregateMaskedUpdates([input.update])).toThrow(
      "private_secure_aggregation_unavailable",
    );
    expect(() => unmaskWithRecovery(input.update, "r", ["a"], ["b"])).toThrow(
      "private_secure_aggregation_recovery_unavailable",
    );
    expect(() => aggregateAndAverage([])).toThrow(
      "private_secure_aggregation_unavailable",
    );
  });
  it("proves the fixture mask is reconstructible from public context", async () => {
    const output = await simulateMaskUpdate(input);
    const mask = new DeterministicMaskSource().pairwiseMask(
      input.roundId,
      "alice",
      "bob",
      2,
    );
    expect(output.assurance).toBe("simulated");
    expect(output.private).toBe(false);
    for (let i = 0; i < 2; i++)
      expect(output.masked[i]! - mask[i]!).toBeCloseTo(input.update[i]!, 12);
  });
  it("rejects required DP/noise/accounting instead of returning seeded success", () => {
    expect(() =>
      addGaussianNoise({
        vector: input.update,
        noiseMultiplier: 1,
        clipNorm: 1,
        seed: 42,
      }),
    ).toThrow("privacy_sampler_unavailable");
    expect(() => applyDpSgd(input.update, 1, 1, 42)).toThrow(
      "private_training_unavailable",
    );
    expect(() => estimateEpsilon(1, 1, 1e-5, 1)).toThrow(
      "validated_privacy_accountant_unavailable",
    );
  });
  it("seeded fixture noise remains publicly reproducible and carries no DP status", () => {
    const args = {
      vector: input.update,
      noiseMultiplier: 1,
      clipNorm: 1,
      seed: 42,
    };
    expect(Array.from(simulateGaussianNoise(args))).toEqual(
      Array.from(simulateGaussianNoise(args)),
    );
    expect(REFERENCE_ASSURANCE.differentialPrivacy).toBe("unavailable");
  });
  it.each([
    new Float64Array([]),
    new Float64Array(4097),
    new Float64Array([NaN]),
    new Float64Array([Infinity]),
  ])("rejects invalid reference vectors %#", (v) => {
    expect(() => l2Clip(v, 1)).toThrow();
  });
  it("rejects invalid fixture parameters rather than disabling clipping", () => {
    expect(() => l2Clip(input.update, 0)).toThrow("invalid_clip_norm");
    expect(() =>
      simulateGaussianNoise({
        vector: input.update,
        noiseMultiplier: NaN,
        clipNorm: 1,
        seed: 42,
      }),
    ).toThrow("invalid_reference_noise_parameters");
    expect(() =>
      simulateGaussianNoise({
        vector: input.update,
        noiseMultiplier: 1,
        clipNorm: 1,
        seed: NaN,
      }),
    ).toThrow("invalid_reference_seed");
  });
});
