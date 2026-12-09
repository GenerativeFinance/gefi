import evidence from "./evaluation-evidence.json" with { type: "json" };

// Catalogue families for GF-M38, GF-M49 and GF-M50. ENG-28 is a research generator.
const families: Readonly<Record<string, string>> = {
  "GF-M38": "Venture / Growth",
  "ENG-28": "Cash-flow generation",
  "GF-M49-FA": "Treasury",
  "GF-M50-SC": "Structured Finance",
};

const studies = [
  { ...evidence.runway.experiment, originMonths: [] },
  { ...evidence.generator, originMonths: evidence.generator.population.origins },
  ...evidence.supplemental,
].map(({ experimentId, status, originMonths }) => ({
  id: experimentId,
  family: families[experimentId] ?? "Family unclassified",
  outcome: status,
  originMonths,
  years: [...new Set(originMonths.map((month) => month.slice(0, 4)))],
}));

const noOrigins = "no-dated-origins";

export const studyFilterOptions = {
  family: [...new Set(studies.map(({ family }) => family))].sort().map((family) => ({ value: family, label: family })),
  outcome: [...new Set(studies.map(({ outcome }) => outcome))].sort()
    .map((outcome) => ({ value: outcome, label: outcome.replaceAll("_", " ") })),
  period: [...new Set(studies.flatMap(({ years }) => years))].sort().map((year) => ({ value: year, label: year }))
    .concat(studies.some(({ years }) => years.length === 0) ? [{ value: noOrigins, label: "No dated origins" }] : []),
};

export function filterPublishedStudies(params: Record<string, string | string[] | undefined>) {
  function selected(name: keyof typeof studyFilterOptions) {
    return studyFilterOptions[name].find(({ value }) => value === params[name])?.value ?? "";
  }
  const filters = { family: selected("family"), outcome: selected("outcome"), period: selected("period") };
  const invalid = Object.entries(filters).some(([key, value]) => !value && params[key] !== undefined && params[key] !== "");
  const matches = studies.filter((study) => (
    (!filters.family || study.family === filters.family)
    && (!filters.outcome || study.outcome === filters.outcome)
    && (!filters.period || study.years.includes(filters.period) || (filters.period === noOrigins && !study.years.length))
  ));
  return { filters, invalid, matches, total: studies.length };
}
