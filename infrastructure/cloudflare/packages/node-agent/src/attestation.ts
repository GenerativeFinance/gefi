/* Copyright 2026 GeFi Labs. SPDX-License-Identifier: Apache-2.0 */
/** Hardware quote generation and vendor-chain verification are unavailable.
 * A deterministic stub is a public fixture and never a hardware attestation. */
import type { AttestationKind } from "@gefi/federation/types";
import { SecurityCapabilityUnavailable } from "@gefi/federation";

export interface AttestationQuote {
  kind: AttestationKind;
  quote: string;
  mrenclave: string | null;
  generatedAt: number;
  expiresAt: number | null;
  assurance: "simulated";
  hardwareVerified: false;
}
export interface Attestation {
  readonly kind: AttestationKind;
  generate(nonce: string): Promise<AttestationQuote>;
}

export class StubAttestation implements Attestation {
  readonly kind: AttestationKind = "stub";
  async generate(nonce: string): Promise<AttestationQuote> {
    if (typeof nonce !== "string" || nonce.length < 1 || nonce.length > 1024)
      throw new Error("invalid_stub_nonce");
    const bytes = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce)),
    );
    return {
      kind: "stub",
      quote: btoa(String.fromCharCode(...bytes)),
      mrenclave: null,
      generatedAt: Math.floor(Date.now() / 1000),
      expiresAt: null,
      assurance: "simulated",
      hardwareVerified: false,
    };
  }
}

/** A configured measurement does not supply a vendor quote generator or verifier. */
export class SgxAttestation implements Attestation {
  readonly kind: AttestationKind = "sgx";
  constructor(mrenclave: string) {
    if (
      typeof mrenclave !== "string" ||
      mrenclave.length !== 64 ||
      !/^[0-9a-f]+$/.test(mrenclave)
    )
      throw new Error("mrenclave_must_be_64_hex");
  }
  async generate(_nonce: string): Promise<AttestationQuote> {
    throw new SecurityCapabilityUnavailable("sgx_attestation_unavailable");
  }
}
export class NitroAttestation implements Attestation {
  readonly kind: AttestationKind = "nitro";
  constructor(pcr0: string) {
    if (
      typeof pcr0 !== "string" ||
      pcr0.length !== 96 ||
      !/^[0-9a-f]+$/.test(pcr0)
    )
      throw new Error("pcr0_must_be_96_hex");
  }
  async generate(_nonce: string): Promise<AttestationQuote> {
    throw new SecurityCapabilityUnavailable("nitro_attestation_unavailable");
  }
}

/** A fixture encoding check. Hardware kinds never receive ok:true. */
export function verifyQuoteShape(
  value: unknown,
):
  | { ok: true; assurance: "simulated"; hardwareVerified: false }
  | { ok: false; reason: string; hardwareVerified: false } {
  const fail = (reason: string) => ({
    ok: false as const,
    reason,
    hardwareVerified: false as const,
  });
  if (!value || typeof value !== "object" || Array.isArray(value))
    return fail("invalid_quote");
  const q = value as Record<string, unknown>;
  if (!["stub", "sgx", "nitro"].includes(q.kind as string))
    return fail("unknown_kind");
  if (
    q.verified === true ||
    (q.hardwareVerified !== undefined && q.hardwareVerified !== false)
  )
    return fail("caller_verification_not_trusted");
  if (
    typeof q.quote !== "string" ||
    q.quote.length === 0 ||
    q.quote.length > 262144
  )
    return fail("invalid_quote_size");
  try {
    atob(q.quote);
  } catch {
    return fail("quote_not_base64");
  }
  if (
    !Number.isSafeInteger(q.generatedAt) ||
    (q.generatedAt as number) < 0 ||
    (q.generatedAt as number) > Math.floor(Date.now() / 1000)
  )
    return fail("invalid_generation_time");
  if (
    q.expiresAt !== null &&
    (!Number.isSafeInteger(q.expiresAt) ||
      (q.expiresAt as number) <= Math.floor(Date.now() / 1000))
  )
    return fail("expired_or_invalid_expiry");
  if (q.kind !== "stub")
    return fail("hardware_attestation_verifier_unavailable");
  if (
    q.mrenclave !== null ||
    q.assurance !== "simulated" ||
    q.hardwareVerified !== false
  )
    return fail("stub_must_be_explicitly_simulated");
  return { ok: true, assurance: "simulated", hardwareVerified: false };
}

/** No vendor roots, revocation, nonce/policy binding or quote verification exists. */
export function verifyHardwareAttestation(_quote: unknown): {
  verified: false;
  status: "unavailable";
  reason: string;
} {
  return {
    verified: false,
    status: "unavailable",
    reason: "hardware_attestation_verifier_unavailable",
  };
}
