/**
 * GF-M32 (vc-valuation-1.0.0) refusal and undefined-result states, shared by the recorded study reader
 * (`vc-valuation-results.tsx`) and the venture round pack (#1294). Each state names the producer's rule and says
 * that the analyst's entered inputs are kept. Codes are the producer's own: `errorCode` for an input it rejects,
 * `reason` for an undefined result and `feasibility` for a computed but infeasible one. The project API (#777)
 * carries the same strings as the attempt's wire reason.
 */

export type VcRefusalOutcome = "undefined" | "infeasible" | "refused";

export type VcRefusal = {
  /** Stable state id, used by the pack page and its tests. */
  readonly rule: string;
  /** Producer codes that map to this state. */
  readonly codes: readonly string[];
  readonly title: string;
  /** One-line message. The first four keep the wording the study reader already printed. */
  readonly message: string;
  readonly outcome: VcRefusalOutcome;
  /** True when the producer still returns values (kept for diagnosis, sign included). */
  readonly valuesKept: boolean;
  /** One of the four refusals #1261 and #1294 require as designed states. */
  readonly specified: boolean;
};

export const INPUTS_KEPT = "Your inputs are kept as entered. Change one and run again.";

export const VC_REFUSALS: readonly VcRefusal[] = [
  {
    rule: "full_future_dilution", codes: ["full_future_dilution"], title: "Full future dilution",
    message: "The investor retains no ownership after the final round. Implied valuation and required ownership are undefined.",
    outcome: "undefined", valuesKept: false, specified: true,
  },
  {
    rule: "ownership_above_100", codes: ["infeasible_ownership_above_one"], title: "Ownership above 100%",
    message: "The investment requires more than 100% ownership. The calculated values are retained for diagnosis.",
    outcome: "infeasible", valuesKept: true, specified: true,
  },
  {
    rule: "dilution_after_exit", codes: ["DILUTION_DATE_ORDER"], title: "Dilution after exit",
    message: "All future dilution rounds must occur before exit. This case produced no valuation.",
    outcome: "refused", valuesKept: false, specified: true,
  },
  {
    rule: "fixed_multiple_with_day_count", codes: ["TARGET_TERMS_REQUIRED"], title: "Fixed multiple with a day count",
    message: "A fixed multiple target cannot specify a day-count convention. This case produced no valuation.",
    outcome: "refused", valuesKept: false, specified: true,
  },
  {
    rule: "annual_target_part_year", codes: ["WHOLE_365_DAY_YEARS_REQUIRED"], title: "Annual target over a part year",
    message: "An annual return target needs whole 365-day years between the valuation and exit dates. This case produced no valuation.",
    outcome: "refused", valuesKept: false, specified: false,
  },
  {
    rule: "zero_exit_equity", codes: ["no_exit_equity"], title: "Zero exit equity",
    message: "Net debt at exit is at least the exit enterprise value, so no equity remains. Implied valuation and required ownership are undefined.",
    outcome: "undefined", valuesKept: false, specified: false,
  },
  {
    rule: "too_many_rounds", codes: ["DILUTION_LIMIT"], title: "Too many rounds",
    message: "At most 50 future dilution rounds are accepted. This case produced no valuation.",
    outcome: "refused", valuesKept: false, specified: false,
  },
  {
    rule: "exit_before_valuation", codes: ["EXIT_DATE_ORDER"], title: "Exit on or before the valuation date",
    message: "The exit date must fall after the valuation date. This case produced no valuation.",
    outcome: "refused", valuesKept: false, specified: false,
  },
  {
    rule: "positive_investment_required", codes: ["POSITIVE_INVESTMENT_REQUIRED"], title: "Investment of zero",
    message: "The investment must be greater than zero. This case produced no valuation.",
    outcome: "refused", valuesKept: false, specified: false,
  },
  {
    rule: "valuation_policy", codes: ["VALUATION_POLICY"], title: "Unsupported metric or equity policy",
    message: "The exit metric must be revenue or EBITDA, with equity as enterprise value less net debt, floored at zero. This case produced no valuation.",
    outcome: "refused", valuesKept: false, specified: false,
  },
] as const;

const byCode = new Map(VC_REFUSALS.flatMap((refusal) => refusal.codes.map((code) => [code, refusal] as const)));

/** The designed state for a producer code, or null when the code is not a GF-M32 refusal. */
export function vcRefusalFor(code: string | null | undefined): VcRefusal | null {
  return (code && byCode.get(code)) || null;
}

/** The one-line message for a producer code; undefined for any other code, as the study reader expects. */
export function vcRefusalMessage(code: string | null | undefined): string | undefined {
  return vcRefusalFor(code)?.message;
}

/** The refusal state for a producer output: rejected input, undefined result or infeasible ownership. */
export function vcRefusalForOutput(output: {
  errorCode?: string; computationStatus?: string; reason?: string | null; feasibility?: string | null;
}): VcRefusal | null {
  if (output.errorCode) return vcRefusalFor(output.errorCode);
  if (output.computationStatus === "undefined") return vcRefusalFor(output.reason);
  if (output.feasibility && output.feasibility !== "feasible") return vcRefusalFor(output.feasibility);
  return null;
}

/** The API's code when the pinned declaration's input schema refuses a request before the producer runs (#777). */
export const DECLARED_INPUT_INVALID = "valuation_input_invalid";

/**
 * Names the declared rule that the analyst's own inputs break, for labelling a `valuation_input_invalid` answer.
 * The declaration's input schema refuses a multiple target with a day count and more than 50 rounds before the
 * producer runs, so the API's answer cannot name them. This reads the inputs only; it never stands in for a run.
 */
export function vcDeclaredInputRule(input: { target?: { kind?: unknown; dayCount?: unknown }; dilutionRounds?: unknown }): VcRefusal | null {
  const target = input.target;
  if (target && ((target.kind === "moic" && target.dayCount !== "not_applicable") ||
    (target.kind === "annual_rate" && target.dayCount !== "ACT/365F_whole_years"))) return vcRefusalFor("TARGET_TERMS_REQUIRED");
  if (Array.isArray(input.dilutionRounds) && input.dilutionRounds.length > 50) return vcRefusalFor("DILUTION_LIMIT");
  return null;
}
