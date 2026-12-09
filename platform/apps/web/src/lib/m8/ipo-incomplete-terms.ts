import evidence from "./ipo-incomplete-terms-evidence.json";

export const ipoReader = "/evaluation/owner-reference";
export const incompleteTermsScope = {
  label: "Public synthetic input context",
  detail: "Read-only reference; no terms are edited, approved or recalculated here.",
  unavailable: "Proceeds, ownership and dilution unavailable · conversion unresolved",
};

type Scenario = {
  id: string;
  source: { revision: string; path: string; sha256: string };
  errorCode: string | null;
  endpoints: unknown[] | null;
  currency: string;
  minorDigits: number;
  pricePointsMinor: string[];
};

/** Bind guidance to this exact rejected receipt, never another selected result. */
export function incompleteIpoTerms(scenario?: Scenario) {
  if (!scenario || scenario.id !== evidence.scenarioId || scenario.endpoints !== null
    || scenario.errorCode !== evidence.observed.errorCode
    || scenario.currency !== evidence.input.currency || scenario.minorDigits !== evidence.input.minorDigits
    || scenario.pricePointsMinor.join("/") !== evidence.input.pricePointsMinor.join("/")
    || (["revision", "path", "sha256"] as const).some((key) => scenario.source[key] !== evidence.source[key])) return undefined;
  return evidence;
}

export function ipoReviewHref(scenarioId: string, terms = false) {
  return {
    pathname: ipoReader,
    query: { ipoScenario: scenarioId, ...(terms ? { ipoTerms: "security" } : {}) },
    hash: terms ? "ipo-conversion-input" : "ipo-scenario-result",
  };
}

export function ipoTermsView(value?: string | string[]) {
  return value === undefined ? "scenario" : value === "security" ? "security" : "unavailable";
}
