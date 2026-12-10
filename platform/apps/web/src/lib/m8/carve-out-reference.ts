import study from "../../../../../services/quant-engine/tests/reference_studies/carve-out-2026-12-04-observed.json" with { type: "json" };
import expiry from "./carve-out-expiry-case.json" with { type: "json" };
import expiryObservation from "./carve-out-expiry-observed.json" with { type: "json" };

export const carveOutProfile = "carve-out-reference";
export const carveOutStudy = study.profile;
export const carveOutStudySource =
  "https://github.com/GenerativeFinance/gefi/blob/2e538e0d0af9a87951ffed444c9d149575a1bedf/platform/services/quant-engine/tests/reference_studies/carve-out-2026-12-04-observed.json";

const labels = new Map([
  ["reference-ledger", "Shared pool · revenue allocation"],
  ["usage-allocation", "Shared pool · usage allocation"],
  ["unmapped-line-blocks", "Unmapped ledger line"],
  ["separation-funding-blocks", "Standalone funding shortfall"],
  [expiry.id, "Expired transition period"],
]);

const baseline = study.cases.find((item) => item.id === expiry.sourceCase)!;
const expiryCase = {
  id: expiry.id,
  input: {
    ...baseline.input,
    separation: { ...baseline.input.separation, ...expiry.change },
  },
  observed: expiryObservation.observed,
};

export const carveOutCases = [...study.cases, expiryCase].flatMap((item) => {
  const label = labels.get(item.id);
  if (!label || item.observed.model !== "GF-M26") return [];
  return [{ ...item, observed: item.observed, label, workedReplay: item === expiryCase }];
});

export function readCarveOutCase(id: string | string[] | undefined) {
  const item = id === undefined ? carveOutCases[0] : carveOutCases.find((entry) => entry.id === id);
  if (!item) return undefined;
  const { input, observed: result } = item;
  const terms = input.separation;
  const column = result.columns;
  const separation = result.separation;
  const allocations = separation?.historicalAllocations.map((row) => ({
    ...row,
    pool: terms.pools.find((term) => term.id === row.id),
  }));
  const periods = column?.standaloneForecast.map((row) => {
    const period = terms.periods.find((term) => term.endExclusive === row.endExclusive);
    return {
      ...row,
      terms: period,
      result: separation?.periods.find((value) => value.endExclusive === row.endExclusive),
      transition: period && (
        period.startDate >= terms.transitionEndExclusive ? "Expired" :
        period.endExclusive <= terms.transitionStartDate ? "Before transition" :
        terms.transitionStartDate === terms.transitionEndExclusive ? "No active days" : "Overlaps transition"
      ),
    };
  });
  return { ...item, result, terms, column, separation, allocations, periods };
}
