// Display rows for the recorded venture sensitivity (#1542), written by platform/evaluation/venture_sensitivity_view.py.
// It is a synthetic replay beside the registered GF-M32 study, not part of its executions.
import observed from "./venture-sensitivity-observed.json" with { type: "json" };
import { formatMinor, ratioText } from "./report-format.ts";
import { VC_REFUSAL_MESSAGES } from "./vc-valuation-refusals.ts";

type Recorded = {
  value: number | string | number[]; status: string; reason: string | null;
  impliedPreMoneyMinor: string | null; impliedPostMoneyMinor: string | null; changeInPostMoneyMinor: string | null;
};
export type SensitivityRow = { value: string; postMoney: string; change: string; status: "Base case" | "Calculated" | "Infeasible" | "Undefined" | "Refused"; reason: string | null };

const { input, result } = observed;
const DRIVERS = { targetPpm: "Return target a year", exitMultiplePpm: "Exit multiple", dilutionPpm: "Dilution in the two later rounds", exitDate: "Exit date" } as const;
type Driver = keyof typeof DRIVERS;
// Only this table meets this refusal, so it is not one of the shared GF-M32 refusal codes.
const LOCAL_MESSAGES: Record<string, string> = {
  WHOLE_365_DAY_YEARS_REQUIRED: "An annual target needs a holding period of whole 365-day years. This date does not give one.",
};
// The recorded sentence speaks of an approval that this public case does not have.
const PLAIN_ASSUMPTIONS: Record<string, string> = {
  "One assumption changes in each row; the others keep their approved value.": "One assumption changes in each row. The others keep their base case value.",
};

const money = (minor: string) => formatMinor(minor, result.minorDigits, result.currency);
const percent = (ppm: number) => `${ratioText(String(ppm), "10000").replace(/\.0$/, "")}%`;
const signed = (minor: string) => (BigInt(minor) > 0n ? money(minor).replace(`${result.currency} `, `${result.currency} +`) : money(minor));

function valueText(driver: Driver, value: Recorded["value"]) {
  if (driver === "exitDate") return String(value);
  if (driver === "exitMultiplePpm") return `${Number(value) / 1_000_000}×`;
  return Array.isArray(value) ? value.map(percent).join(", then ") : percent(Number(value));
}

const base: Record<Driver, unknown> = {
  targetPpm: input.target.valuePpm, exitMultiplePpm: input.exitMultiplePpm, exitDate: input.exitDate, dilutionPpm: input.dilutionRounds.map((round) => round.dilutionPpm),
};

export function sensitivityRow(driver: Driver, row: Recorded): SensitivityRow {
  const value = valueText(driver, row.value);
  const message = row.reason ? (LOCAL_MESSAGES[row.reason] ?? VC_REFUSAL_MESSAGES[row.reason] ?? "The recorded reason is not known to this page.") : null;
  if (row.status === "computed" && row.impliedPostMoneyMinor !== null && row.changeInPostMoneyMinor !== null) {
    return { value, postMoney: money(row.impliedPostMoneyMinor), change: signed(row.changeInPostMoneyMinor), reason: null,
      status: JSON.stringify(row.value) === JSON.stringify(base[driver]) ? "Base case" : "Calculated" };
  }
  if (row.status === "infeasible" && row.impliedPreMoneyMinor !== null && row.impliedPostMoneyMinor !== null) {
    return { value, postMoney: "Not a valuation", change: "Not available", status: "Infeasible",
      reason: `${message} For diagnosis only: post-money ${money(row.impliedPostMoneyMinor)}, pre-money ${money(row.impliedPreMoneyMinor)}.` };
  }
  return { value, postMoney: "Not available", change: "Not available", status: row.status === "undefined" ? "Undefined" : "Refused", reason: message ?? "The recorded row has no usable value." };
}

export const VENTURE_SENSITIVITY = {
  version: result.version, modelVersion: result.modelVersion, inputSha256: result.inputSha256,
  base: `${percent(input.target.valuePpm)} annual return target, ${input.exitMultiplePpm / 1_000_000}× exit multiple, exit on ${input.exitDate}. Post-money is ${money(result.base.impliedPostMoneyMinor)}.`,
  groups: (Object.keys(DRIVERS) as Driver[]).map((driver) => ({
    driver, label: DRIVERS[driver], rows: (result.tables[driver] as Recorded[]).map((row) => sensitivityRow(driver, row)),
  })),
  assumptions: result.assumptions.map((item) => PLAIN_ASSUMPTIONS[item] ?? item),
  unsupported: result.unsupported,
};
