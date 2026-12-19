// GF-M32 (vc-valuation-1.0.0) refusals, shared by the recorded-results panel and the venture round pack (#1294).
// Each entry names the rule the producer applied. The messages are unchanged from vc-valuation-results.tsx.

export type VcRefusalCode =
  | "full_future_dilution"
  | "infeasible_ownership_above_one"
  | "DILUTION_DATE_ORDER"
  | "TARGET_TERMS_REQUIRED";

export type VcRefusal = {
  code: VcRefusalCode;
  /** The run status the owner records for this refusal (valuation-runs.ts checkedOutput, or the producer's exit code 2). */
  runStatus: "inconclusive" | "blocked" | "failed";
  rule: string;
  message: string;
};

export const VC_REFUSALS: Readonly<Record<VcRefusalCode, VcRefusal>> = {
  full_future_dilution: {
    code: "full_future_dilution", runStatus: "inconclusive",
    rule: "Full future dilution",
    message: "The investor retains no ownership after the final round. Implied valuation and required ownership are undefined.",
  },
  infeasible_ownership_above_one: {
    code: "infeasible_ownership_above_one", runStatus: "blocked",
    rule: "Ownership above 100%",
    message: "The investment requires more than 100% ownership. The calculated values are retained for diagnosis.",
  },
  DILUTION_DATE_ORDER: {
    code: "DILUTION_DATE_ORDER", runStatus: "failed",
    rule: "Dilution after exit",
    message: "All future dilution rounds must occur before exit. This case produced no valuation.",
  },
  TARGET_TERMS_REQUIRED: {
    code: "TARGET_TERMS_REQUIRED", runStatus: "failed",
    rule: "Fixed multiple with a day count",
    message: "A fixed multiple target cannot specify a day-count convention. This case produced no valuation.",
  },
};

/** Message text keyed by reason, as the recorded-results panel reads it. */
export const VC_REFUSAL_MESSAGES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.values(VC_REFUSALS).map((refusal) => [refusal.code, refusal.message]),
);

export function vcRefusal(code: string): VcRefusal | null {
  return Object.hasOwn(VC_REFUSALS, code) ? VC_REFUSALS[code as VcRefusalCode] : null;
}
