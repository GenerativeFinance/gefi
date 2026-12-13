import { readPath } from "./evaluation-evidence.ts";

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function probability(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

/** Read the existing GF-M08 population result at each declared elapsed-month horizon. */
export function readMortgageOutcomeEvidence(horizons: readonly number[], evidence: unknown) {
  if (horizons.some((month, index) =>
    !Number.isInteger(month) || month < 1 || month > 480 || (index > 0 && month <= horizons[index - 1]),
  )) throw new RangeError("Invalid mortgage evidence horizons. Expected increasing whole months from 1 to 480.");

  return horizons.map((horizonMonths) => {
    const events = readPath(evidence, `eventsByHorizon.${horizonMonths}`);
    const observed = readPath(evidence, `byHorizon.${horizonMonths}.observed`);
    return {
      horizonMonths,
      defaultedLoans: count(readPath(events, "defaults")),
      prepaidLoans: count(readPath(events, "prepays")),
      censoredLoans: count(readPath(events, "censoredBefore")),
      atRiskLoans: count(readPath(events, "atRisk")),
      cumulativeDefault: probability(readPath(observed, "cumulativeDefault")),
      cumulativePrepayment: probability(readPath(observed, "cumulativePrepay")),
      eventFreeSurvival: probability(readPath(observed, "survival")),
      censoringSurvival: probability(readPath(evidence, `censoringSurvival.${horizonMonths}`)),
    };
  });
}
