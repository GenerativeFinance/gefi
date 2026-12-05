import { describe, expect, it, vi } from "vitest";
import {
  StubAttestation,
  SgxAttestation,
  NitroAttestation,
  verifyQuoteShape,
  verifyHardwareAttestation,
} from "./attestation.js";
import { simulateTrainOneRound, trainOneRound } from "./trainer.js";
import { StubSyntheticAdapter } from "./adapters.js";

describe("hardware evidence cannot be minted from hashes or labels", () => {
  it("refuses unavailable hardware generators", async () => {
    await expect(
      new SgxAttestation("a".repeat(64)).generate("nonce"),
    ).rejects.toThrow("sgx_attestation_unavailable");
    await expect(
      new NitroAttestation("a".repeat(96)).generate("nonce"),
    ).rejects.toThrow("nitro_attestation_unavailable");
  });
  it("keeps stub output explicitly simulated with no fake measurement", async () => {
    const quote = await new StubAttestation().generate("round|participant");
    expect(quote.mrenclave).toBeNull();
    expect(quote.hardwareVerified).toBe(false);
    expect(verifyQuoteShape(quote)).toEqual({
      ok: true,
      assurance: "simulated",
      hardwareVerified: false,
    });
    expect(verifyHardwareAttestation(quote).verified).toBe(false);
  });
  it.each(["sgx", "nitro"])(
    "rejects forged %s labels over a hash-shaped fixture",
    async (kind) => {
      const quote = await new StubAttestation().generate("nonce");
      const forged = {
        ...quote,
        kind,
        mrenclave: "a".repeat(kind === "sgx" ? 64 : 96),
        expiresAt: Math.floor(Date.now() / 1000) + 600,
      };
      expect(verifyQuoteShape(forged).ok).toBe(false);
      expect(verifyHardwareAttestation(forged)).toMatchObject({
        verified: false,
        status: "unavailable",
      });
      expect(
        verifyHardwareAttestation({
          ...forged,
          verified: true,
          hardwareVerified: true,
        }).verified,
      ).toBe(false);
    },
  );
  it.each([
    null,
    {},
    [],
    true,
    { kind: "sgx", quote: "!" },
    { kind: "nitro", quote: "a".repeat(262145) },
  ])("rejects malformed quote %# without throwing", (quote) => {
    expect(verifyQuoteShape(quote).ok).toBe(false);
    expect(verifyHardwareAttestation(quote).verified).toBe(false);
  });
  it("refuses caller verification flags on stub quotes", async () => {
    const quote = await new StubAttestation().generate("nonce");
    expect(verifyQuoteShape({ ...quote, hardwareVerified: true }).ok).toBe(
      false,
    );
    expect(verifyQuoteShape({ ...quote, verified: true }).ok).toBe(false);
  });
  it("does not read participant data for an unavailable private trainer", async () => {
    const adapter = { read: vi.fn() };
    await expect(
      trainOneRound({
        baseline: new Float64Array([0]),
        adapter: adapter as never,
        dpNoiseMultiplier: 1,
        dpL2Clip: 1,
        dpSeed: 42,
      }),
    ).rejects.toThrow("private_training_unavailable");
    expect(adapter.read).not.toHaveBeenCalled();
  });
  it("labels numerical training results independently from security and financial validation", async () => {
    const result = await simulateTrainOneRound({
      baseline: new Float64Array([0]),
      adapter: new StubSyntheticAdapter({ rows: 4, features: ["x"], seed: 1 }),
      dpNoiseMultiplier: 0,
      dpL2Clip: 1,
      dpSeed: 42,
    });
    expect(result.simulation).toBe(true);
    expect(result.assurance).toEqual({
      protocol: "simulated",
      numericalVerification: "not_run",
      differentialPrivacy: "unavailable",
      hardwareAttestation: "unavailable",
      financialEvaluation: "not_evaluated",
    });
  });
  it("rejects invalid simulation parameters before reading fixture data", async () => {
    const adapter = { read: vi.fn() };
    await expect(
      simulateTrainOneRound({
        baseline: new Float64Array([0]),
        adapter: adapter as never,
        epochs: Infinity,
        dpNoiseMultiplier: 1,
        dpL2Clip: 1,
        dpSeed: 42,
      }),
    ).rejects.toThrow("invalid_reference_training_parameters");
    expect(adapter.read).not.toHaveBeenCalled();
  });
});
