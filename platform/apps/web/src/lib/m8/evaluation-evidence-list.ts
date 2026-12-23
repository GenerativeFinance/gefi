import evidence from "./evaluation-evidence.json" with { type: "json" };
import { filterStudies, studyFilterOptionsFor, type PublishedStudySummary, type StudyFilterParams } from "./published-study-filter.ts";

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

/** The published studies, as the filters and the evidence page list them. */
export const publishedStudies: readonly PublishedStudySummary[] = studies;
export const studyFilterOptions = studyFilterOptionsFor(studies);

export function filterPublishedStudies(params: StudyFilterParams) {
  return filterStudies(studies, studyFilterOptions, params);
}
