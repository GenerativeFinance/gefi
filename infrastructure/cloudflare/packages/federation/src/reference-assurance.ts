/** Reference capabilities are independent; no generic secure/compliant boolean. */
export const REFERENCE_ASSURANCE = Object.freeze({
  protocol: "simulated",
  // No independent numerical check of an aggregate runs on this path.
  numericalVerification: "not_run",
  differentialPrivacy: "unavailable",
  hardwareAttestation: "unavailable",
  financialEvaluation: "not_evaluated",
} as const);

export const REFERENCE_MECHANISMS = Object.freeze({
  aggregation: "gefi.public-seed-mask.fixture.v1",
  differentialPrivacy: "gefi.mulberry32-gaussian.fixture.v1",
  hardwareQuoteCheck: "gefi.stub-quote-shape.v1",
  hardwareVerifier: null,
} as const);

export class SecurityCapabilityUnavailable extends Error {
  readonly status = 503;
  constructor(readonly code: string) {
    super(code);
    this.name = "SecurityCapabilityUnavailable";
  }
}

/** This reference implementation has no private-production capability. */
export function requireReferenceAssurance(requirements: unknown): void {
  if (
    !requirements ||
    typeof requirements !== "object" ||
    Array.isArray(requirements) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(requirements))
  )
    throw new Error("invalid_security_requirements");
  const allowed = [
    "privateAggregation",
    "differentialPrivacy",
    "hardwareAttestation",
    "financialEvaluation",
  ];
  for (const [key, required] of Object.entries(requirements)) {
    if (!allowed.includes(key) || typeof required !== "boolean")
      throw new Error("invalid_security_requirements");
    if (required) throw new SecurityCapabilityUnavailable(`${key}_unavailable`);
  }
}

export function validateReferenceVector(vector: Float64Array): void {
  if (
    !(vector instanceof Float64Array) ||
    vector.length < 1 ||
    vector.length > 4096
  )
    throw new Error("invalid_reference_vector_shape");
  for (const value of vector)
    if (!Number.isFinite(value) || Math.abs(value) > 1e100)
      throw new Error("invalid_reference_vector_value");
}
