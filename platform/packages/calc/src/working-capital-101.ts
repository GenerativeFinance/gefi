import { amount } from "./cash-flow.js";
import {
  forecastWorkingCapital,
  workingCapitalPeriod,
  type WorkingCapitalForecast,
  type WorkingCapitalInput,
} from "./working-capital.js";

const version = "working-capital-1.0.1" as const;

function checkedPeriod(result: ReturnType<typeof workingCapitalPeriod>) {
  amount(result.workingCapitalCashEffectMinor, "workingCapitalCashEffectMinor");
  return { ...result, modelVersion: version };
}

export function workingCapitalPeriod101(input: WorkingCapitalInput) {
  return checkedPeriod(workingCapitalPeriod(input));
}

export function forecastWorkingCapital101(input: WorkingCapitalForecast) {
  const result = forecastWorkingCapital(input);
  return { ...result, modelVersion: version, periods: result.periods.map(checkedPeriod) };
}
