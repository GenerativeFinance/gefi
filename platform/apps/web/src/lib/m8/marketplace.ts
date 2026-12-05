import { MODELS } from "./model-workspace.ts";

/**
 * Marketplace listing facts for the six demo descriptors (#106). Each states the financial
 * question, the output a user would get and the evidence that exists today. Entitlements are
 * demo records: one expired record shows how an expired entitlement differs from an
 * unavailable price. No listing carries a price, because none has been approved.
 */
export type MarketListing = {
  question: string;
  output: string;
  evidence: string;
  entitlement: { state: "none" } | { state: "expired"; id: string; ended: string };
};

const NONE = { state: "none" } as const;

export const MARKET_LISTINGS: Readonly<Record<string, MarketListing>> = {
  "MDL-0007": {
    question: "How many months of cash do we have, and what changes it?",
    output: "Monthly cash balance, runway in months and the assumption that moves it most.",
    evidence: "Deterministic calculation on demo assumption set ASM-0007 v4; reconciles period by period.",
    entitlement: NONE,
  },
  "MDL-0009": {
    question: "What is this company worth under a discounted cash-flow method?",
    output: "Enterprise value range from projected free cash flow and a discount rate (planned).",
    evidence: "None yet. Draft template; no evaluation or review.",
    entitlement: NONE,
  },
  "MDL-0010": {
    question: "What does each repayment look like over the life of an SME loan?",
    output: "Amortisation schedule of interest, principal and balance per period (planned).",
    evidence: "Historical approved review record only; the loan engine is not connected.",
    entitlement: NONE,
  },
  "MDL-0012": {
    question: "Which SME borrowers are likely to default within 12 months?",
    output: "Default probability per borrower with a calibration note (planned).",
    evidence: "Demo evaluation record EVAL-0440 (AUC 0.781 on a fixture split); not a validated result.",
    entitlement: { state: "expired", id: "ENT-DEMO-0012", ended: "Nov 30, 2026" },
  },
  "MDL-0015": {
    question: "Which revenue paths are plausible under stated conditions?",
    output: "Synthetic revenue scenarios labelled as generated, not forecast (planned).",
    evidence: "Synthetic fixture outputs only; no evaluation.",
    entitlement: NONE,
  },
  "MDL-0018": {
    question: "How would we explain a runway change in plain language, with sources?",
    output: "A cited narrative of the drivers behind a runway result (planned).",
    evidence: "None yet. Narrative provider not configured.",
    entitlement: NONE,
  },
};

export const MARKET_CLASSES = ["deterministic", "predictive", "generative", "grounded_narrative"] as const;

export function marketListing(id: string): MarketListing {
  const listing = MARKET_LISTINGS[id];
  if (!listing) throw new Error(`No marketplace listing for ${id}`);
  return listing;
}

export type MarketState = { q: string; class: string; model: string };

/** Read search, class and selection from a URL query; unknown values fall back to defaults. */
export function marketQuery(search: string): MarketState {
  const params = new URLSearchParams(search);
  const cls = params.get("class") ?? "";
  const model = params.get("model") ?? "";
  return {
    q: (params.get("q") ?? "").slice(0, 200),
    class: (MARKET_CLASSES as readonly string[]).includes(cls) ? cls : "",
    model: MODELS.some((record) => record.id === model) ? model : "",
  };
}

/** Write the state back as a query string, omitting empty values. */
export function marketSearch(state: MarketState): string {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.class) params.set("class", state.class);
  if (state.model) params.set("model", state.model);
  const text = params.toString();
  return text ? `?${text}` : "";
}
