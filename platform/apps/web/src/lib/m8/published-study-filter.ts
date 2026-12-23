// Filtering of the published evaluation studies by family, recorded outcome and forecast-origin year.
// Pure, with no evidence JSON import, so the evidence page can apply filters in the browser.

export type PublishedStudySummary = {
  id: string;
  family: string;
  outcome: string;
  originMonths: readonly string[];
  years: readonly string[];
};
export type StudyFilterName = "family" | "outcome" | "period";
export type StudyFilterOptions = Record<StudyFilterName, readonly { value: string; label: string }[]>;
export type StudyFilterParams = Record<string, string | string[] | undefined>;

export const noOrigins = "no-dated-origins";

export function studyFilterOptionsFor(studies: readonly PublishedStudySummary[]): StudyFilterOptions {
  return {
    family: [...new Set(studies.map(({ family }) => family))].sort().map((family) => ({ value: family, label: family })),
    outcome: [...new Set(studies.map(({ outcome }) => outcome))].sort()
      .map((outcome) => ({ value: outcome, label: outcome.replaceAll("_", " ") })),
    period: [...new Set(studies.flatMap(({ years }) => years))].sort().map((year) => ({ value: year, label: year }))
      .concat(studies.some(({ years }) => years.length === 0) ? [{ value: noOrigins, label: "No dated origins" }] : []),
  };
}

export function filterStudies(studies: readonly PublishedStudySummary[], options: StudyFilterOptions, params: StudyFilterParams) {
  function selected(name: StudyFilterName) {
    return options[name].find(({ value }) => value === params[name])?.value ?? "";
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

/** URL search parameters as the page's searchParams record: a repeated name becomes an array. */
export function searchParamsRecord(search: URLSearchParams): StudyFilterParams {
  const record: Record<string, string | string[]> = {};
  for (const name of new Set(search.keys())) {
    const values = search.getAll(name);
    record[name] = values.length === 1 ? values[0] : values;
  }
  return record;
}
