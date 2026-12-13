import { z } from "zod";

export const CONTROLLED_PAIR_SHA256 = "62e3f110d278d6543bb7d37311d0302852219e34693ff56a8ef0b060cc6a302e";
export const CONTROLLED_PAIR_SOURCE = "2ae511281c801990253338ecbf6901a0dcf6a95f";
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const minor = z.string().regex(/^-?(0|[1-9][0-9]{0,18})$/).refine(v => BigInt(v) >= -(1n << 63n) && BigInt(v) < (1n << 63n));
const month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);
const trajectory = z.object({ receiptsMinor: z.array(minor).length(6), paymentsMinor: z.array(minor).length(6), closingCashMinor: z.array(minor).length(6) });
const input = z.object({ requestedAssurance: z.literal("none"), method: z.literal("seasonal_ar_bootstrap"), currency: z.literal("USD"), minorDigits: z.literal(2), origin: z.literal("2025-01"), openingCashMinor: minor, condition: z.array(z.boolean()).length(6), paths: z.literal(40), seed: z.literal(7), minHistoryMonths: z.literal(24), history: z.array(z.object({ month, receiptsMinor: minor, paymentsMinor: minor, stress: z.boolean() })).length(60) }).strict();
const output = z.object({ model: z.literal("ENG-28"), modelVersion: z.literal("cashflow-generator-1.3.1"), configurationSha256: digest, experimentStatus: z.literal("not_run"), computationStatus: z.literal("computed"), assurance: z.literal("unsupported_complete_workload"), sourceIdentityStatus: z.literal("caller_declared_not_registry_verified"), method: z.literal("seasonal_ar_bootstrap"), currency: z.literal("USD"), minorDigits: z.literal(2), origin: z.literal("2025-01"), condition: z.array(z.boolean()).length(6), horizonMonths: z.array(month).length(6), pathLabel: z.literal("generated_synthetic_scenario"), paths: z.array(trajectory).length(40), cumulativeNetMinorQuantiles: z.object({ "0.05": minor, "0.5": minor, "0.95": minor }), projectedZeroCash: z.object({ pathsCrossing: z.number().int().min(0).max(40), paths: z.literal(40) }).passthrough(), limitations: z.array(z.string()) }).passthrough();
const rational = z.object({ numerator: minor, denominator: z.string().regex(/^[1-9][0-9]*$/) });
const variant = z.object({ input, output, outputSha256: digest });
const schema = z.object({ id: z.literal("eng28-existing-fixture-stress-pair-1"), scope: z.literal("computed worked example from the repository's invented unit-test history"), usedRegisteredHoldout: z.literal(false), sourceRevision: z.literal(CONTROLLED_PAIR_SOURCE), sourceFiles: z.record(z.string(), digest), runtime: z.object({ implementation: z.string(), python: z.string(), system: z.string(), machine: z.string() }), producer: z.object({ entry: z.literal("gefi_quant.cashflow_generator.generate_cash_flow_scenarios"), version: z.literal("cashflow-generator-1.3.1") }), onlyChangedField: z.literal("condition"), sharedHistorySha256: digest, meanSixMonthReceiptsMinor: z.object({ normal: rational, stress: rational }), stressToNormalMeanReceiptsRatio: rational, variants: z.object({ normal: variant, stress: variant }) });
export type ControlledPair = z.infer<typeof schema>;
export type PairOutput = ControlledPair["variants"]["normal"]["output"];
export type PairCondition = keyof ControlledPair["variants"];

export const PAIR_QUERY = { base: "workedBase", comparison: "workedCompare", path: "workedPath" } as const;
const isPairCondition = (value: string): value is PairCondition => value === "normal" || value === "stress";

export type PairSelection =
  | { kind: "ready"; base: PairCondition; comparison: PairCondition; path: number }
  | { kind: "incomplete" | "incompatible"; message: string };

/** Explicit invalid selections must never publish the default comparison. */
export function readPairSelection(query: Pick<URLSearchParams, "getAll">): PairSelection {
  const base = query.getAll(PAIR_QUERY.base);
  const comparison = query.getAll(PAIR_QUERY.comparison);
  const paths = query.getAll(PAIR_QUERY.path);
  if (base.length > 1 || comparison.length > 1 || paths.length > 1) {
    return { kind: "incompatible", message: "The comparison link contains multiple values for a selection." };
  }
  if (base.length !== comparison.length || base[0] === "" || comparison[0] === "") {
    return { kind: "incomplete", message: "Choose both recorded conditions to complete the comparison." };
  }
  const first = base[0] ?? "stress";
  const second = comparison[0] ?? "normal";
  if (!isPairCondition(first) || !isPairCondition(second) || first === second) {
    return { kind: "incompatible", message: "Incompatible comparison. Choose the recorded no-stress and stress conditions once each." };
  }
  const path = paths[0] ?? "1";
  if (!/^(?:[1-9]|[1-3][0-9]|40)$/.test(path)) {
    return { kind: "incompatible", message: "This trajectory is outside the 40 recorded paths." };
  }
  return { kind: "ready", base: first, comparison: second, path: Number(path) };
}

/** Integer/string input canonicalization matches this fixture's documented Python JSON digest. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value);
}
const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;
export function ranked(values: readonly bigint[], probability: number): bigint {
  if (!values.length || !Number.isFinite(probability) || probability <= 0 || probability > 1) throw new Error("Invalid quantile population or rank.");
  return [...values].sort((a, b) => a < b ? -1 : a > b ? 1 : 0)[Math.ceil(probability * values.length) - 1];
}
export function cumulativeReceipts(output: PairOutput): bigint {
  return output.paths.reduce((total, path) => total + path.receiptsMinor.reduce((sum, v) => sum + BigInt(v), 0n), 0n);
}
export function decodeControlledPair(value: unknown): ControlledPair {
  const pair = schema.parse(value);
  const { normal, stress } = pair.variants;
  const changed = Object.keys(normal.input).filter(key => canonical(normal.input[key as keyof typeof normal.input]) !== canonical(stress.input[key as keyof typeof stress.input]));
  if (changed.length !== 1 || changed[0] !== "condition") throw new Error(`Incompatible comparison fields: ${changed.join(", ") || "condition did not change"}. Choose the recorded matching pair.`);
  if (normal.input.condition.some(Boolean) || stress.input.condition.some(v => !v)) throw new Error("Condition must compare no stress with stress in all six months.");
  for (const name of ["normal", "stress"] as const) {
    const { input: inputs, output: result } = pair.variants[name];
    if (result.condition.some((v, i) => v !== inputs.condition[i])) throw new Error("Output condition is not bound to its input.");
    if (inputs.history.some((row, i) => monthIndex(row.month) !== monthIndex("2020-01") + i || BigInt(row.receiptsMinor) < 0n || BigInt(row.paymentsMinor) < 0n)) throw new Error("History or its availability cutoff is inconsistent.");
    if (result.horizonMonths.some((m, i) => monthIndex(m) !== monthIndex(inputs.origin) + i)) throw new Error("Incompatible horizon or reporting months.");
    for (const path of result.paths) {
      let cash = BigInt(inputs.openingCashMinor);
      for (let i = 0; i < 6; i++) {
        const receipts = BigInt(path.receiptsMinor[i]), payments = BigInt(path.paymentsMinor[i]);
        if (receipts < 0n || payments < 0n) throw new Error("Negative generated flow.");
        cash += receipts - payments;
        if (cash !== BigInt(path.closingCashMinor[i])) throw new Error("Recorded cash does not reconcile.");
      }
    }
    const net = result.paths.map(p => BigInt(p.closingCashMinor[5]) - BigInt(inputs.openingCashMinor));
    for (const q of ["0.05", "0.5", "0.95"] as const) if (ranked(net, Number(q)) !== BigInt(result.cumulativeNetMinorQuantiles[q])) throw new Error("Recorded quantiles do not match their 40-path population.");
    const crossings = result.paths.filter(p => p.closingCashMinor.some(v => BigInt(v) <= 0n)).length;
    if (crossings !== result.projectedZeroCash.pathsCrossing) throw new Error("Crossing count does not match the recorded paths.");
    const mean = pair.meanSixMonthReceiptsMinor[name];
    if (cumulativeReceipts(result) * BigInt(mean.denominator) !== BigInt(mean.numerator) * 40n) throw new Error("Recorded mean receipts do not match the paths.");
  }
  const ratio = pair.stressToNormalMeanReceiptsRatio;
  if (cumulativeReceipts(stress.output) * BigInt(ratio.denominator) !== cumulativeReceipts(normal.output) * BigInt(ratio.numerator)) throw new Error("Recorded receipts ratio does not match the pair.");
  return pair;
}
async function sha(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer)), v => v.toString(16).padStart(2, "0")).join("");
}
export async function verifyControlledPair(bytes: Uint8Array): Promise<ControlledPair> {
  if (bytes.length > 200_000 || await sha(bytes) !== CONTROLLED_PAIR_SHA256) throw new Error("Worked-pair bytes do not match this build; comparison withheld.");
  const pair = decodeControlledPair(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  for (const item of Object.values(pair.variants)) if (await sha(new TextEncoder().encode(canonical(item.input))) !== item.output.configurationSha256) throw new Error("Configuration digest does not bind the recorded input.");
  if (await sha(new TextEncoder().encode(canonical(pair.variants.normal.input.history))) !== pair.sharedHistorySha256) throw new Error("Shared history digest does not match.");
  return pair;
}
export function monthlyClosingQuantiles(output: PairOutput) {
  return output.horizonMonths.map((month, i) => ({ month, p5: ranked(output.paths.map(p => BigInt(p.closingCashMinor[i])), .05), p50: ranked(output.paths.map(p => BigInt(p.closingCashMinor[i])), .5), p95: ranked(output.paths.map(p => BigInt(p.closingCashMinor[i])), .95) }));
}
/** Display percent uses exact integer division, rounded to one decimal percentage point. */
export function receiptsReduction(pair: ControlledPair): string {
  const normal = cumulativeReceipts(pair.variants.normal.output), stress = cumulativeReceipts(pair.variants.stress.output);
  if (normal <= 0n) return "Unavailable: normal receipts are not positive";
  const signed = (normal - stress) * 1000n, magnitude = signed < 0n ? -signed : signed;
  const tenths = (magnitude * 2n + normal) / (normal * 2n);
  return `${signed < 0n ? "−" : ""}${tenths / 10n}.${tenths % 10n}%`;
}
