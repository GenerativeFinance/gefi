/**
 * What the federation API can actually claim today (#77). Mirrors `REFERENCE_ASSURANCE` in
 * `@gefi/federation`; `assurance.test.ts` fails if the two drift. Each capability keeps its own status:
 * there is no combined "secure" or "compliant" flag, and a node's attestation label is a claim, never
 * verified hardware evidence.
 */
export const DASHBOARD_ASSURANCE = Object.freeze({
  protocol: "simulated",
  numericalVerification: "not_run",
  differentialPrivacy: "unavailable",
  hardwareAttestation: "unavailable",
  financialEvaluation: "not_evaluated",
} as const);

export const CAPABILITY_ROWS: readonly { key: keyof typeof DASHBOARD_ASSURANCE; label: string; detail: string }[] = [
  { key: "protocol", label: "Private aggregation",
    detail: "Reference masks derive from public round and participant IDs, so they can be reconstructed. Rounds that require private aggregation are refused (503)." },
  { key: "numericalVerification", label: "Numerical verification",
    detail: "No independent numerical verification of a reference aggregate runs on this path." },
  { key: "differentialPrivacy", label: "Differential privacy",
    detail: "Seeded reference noise is not a validated DP mechanism. Rounds that require DP are refused (503)." },
  { key: "hardwareAttestation", label: "Hardware attestation",
    detail: "No SGX or Nitro vendor quote verifier is integrated. Submissions claiming hardware attestation are refused (503)." },
  { key: "financialEvaluation", label: "Financial evaluation",
    detail: "Round results carry no financial evaluation." },
];

export const STATUS_TEXT: Record<string, string> = {
  simulated: "Simulated only",
  unavailable: "Unavailable",
  not_run: "Not run",
  not_evaluated: "Not evaluated",
};

export const REFERENCE_BUDGET_NOTICE = "Differential privacy is unavailable. These illustrative counters are not measured privacy expenditure and establish no privacy guarantee. A new accounting period does not erase exposure.";

/** A node-reported attestation kind is shown as an unverified claim. */
export function attestationClaim(kind: string): string {
  return kind === "stub" || kind === "" ? "none claimed" : `${kind} claimed · unverified`;
}
