import { z } from "zod";
const minor = z.string().regex(/^-?(0|[1-9][0-9]{0,18})$/).pipe(z.string().refine(s => BigInt(s) >= -(1n << 63n) && BigInt(s) < (1n << 63n)));
const month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);
const path = z.object({ receiptsMinor: z.array(minor), paymentsMinor: z.array(minor), closingCashMinor: z.array(minor) });
const recordSchema = z.object({
  note: z.string(),
  input: z.object({ seed: z.string().regex(/^(0|[1-9][0-9]{0,18})$/).pipe(z.string().refine(s => BigInt(s) < (1n << 63n))), method: z.literal("seasonal_ar_bootstrap"), currency: z.literal("USD"), minorDigits: z.literal(2), origin: month, openingCashMinor: minor, condition: z.array(z.boolean()), paths: z.number().int().min(1).max(5000), minHistoryMonths: z.number().int().min(13).max(240), historyMonths: z.number().int().min(1).max(240), historyFirst: month, historyLast: month }).passthrough(),
  output: z.object({ model: z.literal("ENG-28"), modelVersion: z.literal("cashflow-generator-1.3.0"), configurationSha256: z.string().regex(/^[a-f0-9]{64}$/), experimentStatus: z.literal("not_run"), assurance: z.literal("unsupported_complete_workload"), sourceIdentityStatus: z.literal("caller_declared_not_registry_verified"), method: z.literal("seasonal_ar_bootstrap"), currency: z.literal("USD"), minorDigits: z.literal(2), origin: month, horizonMonths: z.array(month).min(1).max(24), condition: z.array(z.boolean()), staticRunway: z.object({ status: z.literal("unbounded"), numerator: z.null(), denominator: z.null(), unit: z.literal("months") }), computationStatus: z.literal("computed"), pathLabel: z.literal("generated_synthetic_scenario"), paths: z.array(path).max(5000), cumulativeNetMinorQuantiles: z.object({ "0.05": minor, "0.5": minor, "0.95": minor }), limitations: z.array(z.string()), projectedZeroCash: z.object({ pathsCrossing: z.number().int().min(0), paths: z.number().int().min(1), definition: z.string() }).passthrough() }).passthrough(),
  realised: z.object({ cumulativeNetMinor: z.number().int().refine(Number.isSafeInteger), zeroCashCrossing: z.boolean() }),
}).passthrough();
export type ScenarioReference = z.infer<typeof recordSchema>;

/** Source seed is an int64 JSON number. Quote its decimal lexeme BEFORE JSON.parse can round it. */
export function decodeScenarioRecord(raw: string): ScenarioReference {
  const record = recordSchema.parse(JSON.parse(raw.replace(/("seed"\s*:\s*)([0-9]+)(?=\s*[,}])/g, '$1"$2"')));
  const { input, output } = record;
  const n = output.horizonMonths.length;
  const origin = Number(input.origin.slice(0, 4)) * 12 + Number(input.origin.slice(5)) - 1;
  if (input.paths !== output.paths.length) {
    throw new Error(`Incomplete reference path set: found ${output.paths.length} of ${input.paths} declared paths. Distribution withheld.`);
  }
  if (input.condition.length !== n || output.condition.length !== n) {
    throw new Error(`Incomplete reference window: found ${n} reporting months for ${input.condition.length} requested months. Distribution withheld.`);
  }
  if (!Number(input.origin.slice(0, 4)) || input.origin !== output.origin || JSON.stringify(input.condition) !== JSON.stringify(output.condition)) throw new Error("Reference scope is inconsistent; no partial output is shown.");
  if (output.horizonMonths.some((m, i) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 !== origin + i)) throw new Error("Reference reporting months are inconsistent.");
  const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;
  if (monthIndex(input.historyLast) !== origin - 1 || monthIndex(input.historyLast) - monthIndex(input.historyFirst) + 1 !== input.historyMonths || input.historyMonths < input.minHistoryMonths) throw new Error("Reference history-summary cutoff is inconsistent; complete history is still not attached.");
  for (const trajectory of output.paths) {
    if ([trajectory.receiptsMinor, trajectory.paymentsMinor, trajectory.closingCashMinor].some(a => a.length !== n)) throw new Error(`Incomplete reference path: every path must cover all ${n} reporting months. Distribution withheld.`);
    let cash = BigInt(input.openingCashMinor);
    for (let i = 0; i < n; i++) {
      const receipts = BigInt(trajectory.receiptsMinor[i]), payments = BigInt(trajectory.paymentsMinor[i]);
      if (receipts < 0n || payments < 0n) throw new Error("Negative generated flow in the retained reference.");
      cash += receipts - payments;
      if (cash !== BigInt(trajectory.closingCashMinor[i])) throw new Error("Reference cash does not reconcile.");
    }
  }
  const quantiles = output.cumulativeNetMinorQuantiles;
  if (BigInt(quantiles["0.05"]) > BigInt(quantiles["0.5"]) || BigInt(quantiles["0.5"]) > BigInt(quantiles["0.95"])) throw new Error("Reference quantiles are unordered.");
  const cumulative = output.paths.map(p => BigInt(p.closingCashMinor.at(-1)!) - BigInt(input.openingCashMinor)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  for (const q of ["0.05", "0.5", "0.95"] as const) if (BigInt(quantiles[q]) !== cumulative[Math.ceil(Number(q) * cumulative.length) - 1]) throw new Error("Reference quantiles do not match the retained paths' nearest ranks.");
  const crossings = output.paths.filter(p => p.closingCashMinor.some(v => BigInt(v) <= 0n)).length;
  if (output.projectedZeroCash.paths !== output.paths.length || output.projectedZeroCash.pathsCrossing !== crossings) throw new Error("Reference crossing population is inconsistent.");
  return record;
}
export function scenarioMoney(value: string | bigint): string {
  const v = BigInt(value), abs = v < 0n ? -v : v;
  return `${v < 0n ? "−" : ""}${(abs / 100n).toLocaleString("en-US")}.${(abs % 100n).toString().padStart(2, "0")} USD`;
}
export function referenceDistribution(record: ScenarioReference) {
  const { horizonMonths, paths } = record.output;
  const firstMonth = horizonMonths[0];
  const lastMonth = horizonMonths[horizonMonths.length - 1];
  const endings = paths.map(path => BigInt(path.closingCashMinor[path.closingCashMinor.length - 1]));
  let low = endings[0];
  let high = endings[0];
  for (const ending of endings) {
    if (ending < low) low = ending;
    if (ending > high) high = ending;
  }
  const pathWord = paths.length === 1 ? "path" : "paths";
  const periodWord = horizonMonths.length === 1 ? "period" : "periods";
  const window = firstMonth === lastMonth ? firstMonth : `${firstMonth} to ${lastMonth}`;
  let ending = `In ${lastMonth}, closing cash ranges from ${scenarioMoney(low)} to ${scenarioMoney(high)} across the retained paths.`;
  if (paths.length === 1) ending = `The retained path ends at ${scenarioMoney(low)}.`;
  else if (low === high) {
    ending = `All ${paths.length} paths end at ${scenarioMoney(low)}.`;
    if (horizonMonths.length > 1) {
      const differs = paths.some(path => path.closingCashMinor.some((cash, month) =>
        BigInt(cash) !== BigInt(paths[0].closingCashMinor[month])));
      ending += differs
        ? " Closing cash differs earlier in the window."
        : " Closing cash also matches in each earlier month.";
    }
  }
  return {
    firstMonth, lastMonth, pathCount: paths.length, ending,
    scope: `${paths.length} retained synthetic ${pathWord} · ${horizonMonths.length} monthly ${periodWord} · ${window}`,
  };
}

/** Chart coordinates are approximate; tables retain exact integer minor units. Unsafe geometry is unavailable. */
export function referenceChartValues(record: ScenarioReference): number[][] | null {
  const values = record.output.paths.map(p => p.closingCashMinor.map(BigInt));
  if (values.flat().some(v => v < -BigInt(Number.MAX_SAFE_INTEGER) || v > BigInt(Number.MAX_SAFE_INTEGER))) return null;
  return values.map(p => p.map(Number));
}
export type ScenarioDraft = { task: string; data: string; horizon: string; paths: string; seed: string; condition: string; assurance: string };
export const DEFAULT_SCENARIO_DRAFT: ScenarioDraft = { task: "monthly_operating_cash", data: "eng28_summary", horizon: "6", paths: "3", seed: "447553635756223879", condition: "stress", assurance: "none" };
export function scenarioDraftErrors(draft: ScenarioDraft): Partial<Record<keyof ScenarioDraft, string>> {
  const errors: Partial<Record<keyof ScenarioDraft, string>> = {};
  if (draft.task !== "monthly_operating_cash") errors.task = "No accepted producer/run contract is exposed here for that task.";
  if (draft.data !== "eng28_summary") errors.data = draft.data === "no_access" ? "Access-denied example: no data preview or generation is permitted." : draft.data === "stale" ? "Stale-input example: choose the frozen study summary; no new source version is inferred." : "No compatible monthly USD history is attached. This screen cannot grant data rights.";
  for (const [field, max] of [["horizon", 24], ["paths", 5000]] as const) if (!/^[1-9][0-9]*$/.test(draft[field]) || Number(draft[field]) > max) errors[field] = `Enter a whole number from 1 to ${max}; blank, zero, negative and fractional values are invalid.`;
  if (!/^(0|[1-9][0-9]{0,18})$/.test(draft.seed) || BigInt(draft.seed || "0") > (1n << 63n) - 1n) errors.seed = "Enter an exact decimal seed from 0 to 9223372036854775807; do not use exponent or fractional notation.";
  if (!["stress", "no_stress"].includes(draft.condition)) errors.condition = "Choose a specified illustrative stress condition.";
  if (draft.assurance !== "none") errors.assurance = "Complete-workload proof is unsupported; no verified or private execution is implied.";
  return errors;
}

const methodQuantiles = z.object({ method: z.string(), q05Minor: minor, q50Minor: minor, q95Minor: minor });
const studyComparisonSchema = z.object({
  unit: z.literal("e089@2025-07"), origin: z.literal("2025-07"), horizonMonths: z.literal(6), paths: z.literal(500), currency: z.literal("USD"), modelVersion: z.literal("cashflow-generator-1.3.0"), registeredSeed: z.number().int().refine(Number.isSafeInteger), actualMinor: minor,
  model: methodQuantiles.extend({ method: z.literal("seasonal_ar_bootstrap") }), baseline: methodQuantiles.extend({ method: z.literal("seasonal_naive_bootstrap") }),
  sourceFinal: z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }), sourceProtocol: z.object({ path: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }),
});
export type StudyScenarioComparison = z.infer<typeof studyComparisonSchema>;
export function decodeStudyComparison(value: unknown): StudyScenarioComparison {
  const comparison = studyComparisonSchema.parse(value);
  for (const method of [comparison.model, comparison.baseline]) if (BigInt(method.q05Minor) > BigInt(method.q50Minor) || BigInt(method.q50Minor) > BigInt(method.q95Minor)) throw new Error("Study comparison quantiles are unordered.");
  return comparison;
}
