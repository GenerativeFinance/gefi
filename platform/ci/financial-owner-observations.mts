import { canonical } from "../packages/schemas/src/domain/common.ts";
import { numericalUnits, requireMatchingNumericalUnits, type NumericalContextPath } from "../packages/schemas/src/domain/numerical-evidence.ts";
import { CASHFLOW_NUMERICS, CashFlowArtifactV1 } from "../packages/schemas/src/financial-cash-v1.ts";

const transactionContexts = {
  "purchase-allocation-stepup": { model: "GF-M28", algorithm: "purchase-allocation-stepup-1.0.0", input: "/allocation" },
  "merger-forecast": { model: "GF-M21", algorithm: "merger-forecast-1.0.0", input: "/transaction" },
  "accretion-forecast": { model: "GF-M22", algorithm: "accretion-forecast-1.0.0", input: "/forecast/transaction" },
  "accretion-sensitivity": { model: "GF-M22", algorithm: "accretion-sensitivity-1.0.0", input: "/baseForecast/transaction" },
  "accretion-dated-forecast": { model: "GF-M22", algorithm: "accretion-dated-shares-1.0.0", input: "/forecast/transaction" },
  "accretion-dated-sensitivity": { model: "GF-M22", algorithm: "accretion-dated-sensitivity-1.0.0", input: "/sensitivity/baseForecast/transaction" },
  "merger-accrual": { model: "GF-M21", algorithm: "merger-accrual-1.0.0", input: "/forecast/transaction" },
  "purchase-journals": { model: "GF-M28", algorithm: "purchase-policy-journals-1.0.0", input: "/stepup/allocation" },
} satisfies Record<string, { model: string; algorithm: string; input: NumericalContextPath }>;

export type OwnerReplayCase = {
  component: string; caseId: string; fullRecordedObservationMatched: true; inputUnchanged: true;
};
type OwnerObservation = OwnerReplayCase & { input: unknown; observed: unknown };

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_owner_observation");
  return value as Record<string, unknown>;
}

function validateSensitivity(observation: Record<string, unknown>) {
  const cells = observation.cells;
  if (!Array.isArray(cells) || cells.length !== observation.cellCount) throw new Error("invalid_sensitivity_cell_count");
  let blocked = 0;
  for (const cell of cells.map(object)) {
    if (typeof cell.computationStatus !== "string") throw new Error("invalid_sensitivity_cell");
    if (cell.computationStatus.startsWith("blocked_")) {
      if (cell.periods !== null) throw new Error("blocked_sensitivity_cell_has_output");
      blocked++;
    } else if (cell.computationStatus !== "computed_provisional" || !Array.isArray(cell.periods) || !cell.periods.length) {
      throw new Error("invalid_computed_sensitivity_cell");
    }
  }
  if (blocked !== observation.blockedCellCount || cells.length - blocked !== observation.computedCellCount
    || observation.computationStatus !== (blocked ? "computed_with_blocked_cells" : "computed_provisional")) {
    throw new Error("contradictory_sensitivity_outcome");
  }
}

export function validateOwnerObservation({ component, input, observed }: OwnerObservation): boolean {
  if (component === "cash-artifact-producer") {
    const artifact = CashFlowArtifactV1.parse(observed);
    const { result, ...bound } = artifact;
    const supplied = object(input);
    if (result.numericsVersion !== CASHFLOW_NUMERICS
      || canonical(bound) !== canonical({ schemaVersion: artifact.schemaVersion, input: supplied.input, ...object(supplied.bindings) })) {
      throw new Error("cash_producer_binding_mismatch");
    }
    requireMatchingNumericalUnits(numericalUnits(input, "/input"), artifact, "/result");
    return true;
  }

  const context = (transactionContexts as Record<string, (typeof transactionContexts)[keyof typeof transactionContexts]>)[component];
  if (!Object.hasOwn(transactionContexts, component) || !context) return false;
  const result = object(observed);
  if (result.model !== context.model || result.modelVersion !== context.algorithm || result.experimentStatus !== "not_run"
    || result.assurance !== "unsupported_complete_workload") throw new Error("owner_observation_identity_mismatch");

  const units = numericalUnits(input, context.input);
  const unavailableBeforeComputation = component === "merger-accrual"
    && result.computationStatus === "unavailable_accrual_balance_sheets"
    && result.forecastBalanceSheetStatus === "unavailable_new_borrowing_contract_required"
    && Array.isArray(result.periods) && result.periods.length === 0 && result.uncomputedPeriodCount === null
    && result.currency === undefined && result.minorDigits === undefined;
  if (!unavailableBeforeComputation) requireMatchingNumericalUnits(units, result);

  if (component === "accretion-sensitivity" || component === "accretion-dated-sensitivity") validateSensitivity(result);
  return true;
}

export function validateExtendedObservations(rows: OwnerReplayCase[], observations: OwnerObservation[]) {
  const key = (row: OwnerReplayCase) => JSON.stringify([row.component, row.caseId]);
  const expected = new Set(rows.map(key));
  const validated = new Set<string>();
  const observed = new Set<string>();
  for (const row of observations) {
    const identity = key(row);
    if (!expected.has(identity) || observed.has(identity) || row.fullRecordedObservationMatched !== true || row.inputUnchanged !== true) {
      throw new Error("owner_observation_binding_mismatch");
    }
    observed.add(identity);
    if (validateOwnerObservation(row)) validated.add(row.component);
  }
  if (observed.size !== rows.length || validated.size !== Object.keys(transactionContexts).length + 1) {
    throw new Error("incomplete_owner_observation_coverage");
  }
}
