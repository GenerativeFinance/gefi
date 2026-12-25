import type { ReviewScope } from "@gefi/schemas/domain/evidence-bundle";

/** The uses a result can be reviewed for (#1258 row 3), in plain words. An approval covers one of them. */
export const SCOPES: readonly { scope: ReviewScope; label: string; meaning: string }[] = [
  { scope: "numerical_validation", label: "Numbers", meaning: "The arithmetic follows from the recorded inputs and method." },
  { scope: "scientific_evaluation", label: "Scientific evaluation", meaning: "The method and evidence support the stated finding." },
  { scope: "research_use", label: "Research use", meaning: "The result may be used in research, within its limits." },
  { scope: "paper_use", label: "Paper use", meaning: "The result may be used in a paper portfolio or exercise, with no real money." },
];
export const scopeLabel = (scope: ReviewScope) => SCOPES.find((entry) => entry.scope === scope)!.label;
