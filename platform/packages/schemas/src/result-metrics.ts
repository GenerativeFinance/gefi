/**
 * #1530: one definition per metric, one source run per reading, and when two results may be compared.
 * Values are exact text: whole minor units for money, decimals otherwise. Nothing is rounded here, because the
 * rounding rule for a difference is undecided (#99, #108). Every surface that shows a reading prints `readingText`.
 */

/** Three ranges that are easy to confuse. Each has its own label, and none stands in for another. */
export const RANGE_KINDS = {
  none: "One calculated value. No range was calculated.",
  scenario_envelope: "Scenario range: the lowest and highest result of the scenarios chosen. It has no probability.",
  simulated_quantile: "Simulated quantile: a share of the simulated paths, under the model's assumptions.",
  statistical_interval: "Statistical interval: uncertainty in an estimate from a sample.",
} as const;
export const MISSING_REASONS = {
  restricted: "Your access does not include this value.",
  not_measured: "This was not measured.",
  incomplete_sample: "Some paths did not finish, and why is not known.",
} as const;

export type MetricDefinition = Readonly<{ key: string; revision: number; label: string; unit: string; /** Decimal places the value carries: 2 for cents. */ scale: number; rounding: "exact"; range: keyof typeof RANGE_KINDS; meaning: string }>;
export type MetricValue = Readonly<{ state: "measured"; exact: string }> | Readonly<{ state: "missing"; reason: keyof typeof MISSING_REASONS }>;
export type Horizon = Readonly<{ from: string; to: string }>;
export type MetricReading = Readonly<{ key: string; revision: number; runId: string; inputSha256: string; horizon: Horizon; population: Readonly<{ count: number; of: string }>; value: MetricValue }>;

const EXACT = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
function need(ok: boolean, code: string): asserts ok { if (!ok) throw new Error(code); }

/** A reading under its own definition. Refuses another revision, a missing source or a value finer than the unit. */
export function bindReading(definition: MetricDefinition, reading: MetricReading): MetricReading {
  need(definition.key === reading.key && definition.revision === reading.revision, "metric_definition_mismatch");
  need(reading.runId.trim() !== "" && /^[a-f0-9]{64}$/.test(reading.inputSha256), "metric_source_missing");
  need(MONTH.test(reading.horizon.from) && MONTH.test(reading.horizon.to) && reading.horizon.from <= reading.horizon.to, "metric_horizon_invalid");
  need(Number.isSafeInteger(reading.population.count) && reading.population.count > 0 && reading.population.of.trim() !== "", "metric_population_missing");
  if (reading.value.state === "measured") {
    need(EXACT.test(reading.value.exact), "metric_value_not_exact");
    need((reading.value.exact.split(".")[1] ?? "").length <= definition.scale, "metric_value_finer_than_unit");
  }
  return reading;
}

/** The one text for a reading: 2 decimals for cents, or the reason there is no value. A missing value is never zero. */
export function readingText(definition: MetricDefinition, reading: MetricReading): string {
  const { value } = bindReading(definition, reading);
  if (value.state === "missing") return `Unavailable. ${MISSING_REASONS[value.reason]}`;
  const [whole, decimals = ""] = value.exact.replace("-", "").split(".") as [string, string?];
  const amount = whole.replace(/\B(?=(\d{3})+$)/g, ",") + (definition.scale ? `.${decimals.padEnd(definition.scale, "0")}` : "");
  return `${value.exact.startsWith("-") && /[1-9]/.test(value.exact) ? "−" : ""}${amount} ${definition.unit}`;
}

/** What one surface (summary, chart, table, narrative or export) says it shows. */
export type Shown = Readonly<{ surface: string; key: string; revision: number; runId: string; inputSha256: string; text: string }>;
/** The surfaces that do not show this reading. Empty means they all agree with the record. */
export const disagreeing = (definition: MetricDefinition, reading: MetricReading, shown: readonly Shown[]) => shown.filter((item) =>
  item.key !== reading.key || item.revision !== reading.revision || item.runId !== reading.runId || item.inputSha256 !== reading.inputSha256 || item.text !== readingText(definition, reading)).map(({ surface }) => surface);

/** "-10000.05" from -1000005 cents. */
const fromMinor = (minor: bigint) => { const size = String(minor < 0n ? -minor : minor).padStart(3, "0"); return `${minor < 0n ? "-" : ""}${size.slice(0, -2)}.${size.slice(-2)}`; };

/** First deficit, lowest and last cash, each on its own. A later recovery does not remove the deficit, and zero is not one. */
export function cashTiming(closes: readonly Readonly<{ month: string; minor: string }>[]) {
  need(closes.length > 0 && closes.every(({ month, minor }, index) => MONTH.test(month) && /^(0|-?[1-9]\d*)$/.test(minor) && (index === 0 || closes[index - 1]!.month < month)), "cash_path_invalid");
  const at = (item: { month: string; minor: string }) => ({ month: item.month, minor: item.minor, exact: fromMinor(BigInt(item.minor)) });
  const deficit = closes.find(({ minor }) => BigInt(minor) < 0n), lowest = closes.reduce((low, item) => (BigInt(item.minor) < BigInt(low.minor) ? item : low));
  const horizon = { from: closes[0]!.month, to: closes.at(-1)!.month };
  return { firstDeficit: deficit ? at(deficit) : null, lowest: at(lowest), ending: at(closes.at(-1)!), horizon,
    limit: `This covers month-end cash from ${horizon.from} to ${horizon.to}. It says nothing about later months, or about days within a month.` };
}

/** A weighted score, exactly. Weights are whole percentages that add to 100. It is a score, never a percentile. */
export function weightedScore(parts: readonly Readonly<{ value: number; weightPercent: number }>[]): string {
  need(parts.length > 0 && parts.every(({ value, weightPercent }) => Number.isSafeInteger(value) && value >= 0 && Number.isSafeInteger(weightPercent) && weightPercent > 0), "score_input_invalid");
  need(parts.reduce((sum, { weightPercent }) => sum + weightPercent, 0) === 100, "score_weights_not_100");
  return fromMinor(parts.reduce((sum, { value, weightPercent }) => sum + BigInt(value) * BigInt(weightPercent), 0n));
}

/** A rate as its two counts. It says how often something happened, not how well a model ranks (that is AUC). */
export function countRate(count: number, of: number): Readonly<{ kind: "rate"; count: number; of: number }> {
  need(Number.isSafeInteger(count) && Number.isSafeInteger(of) && count >= 0 && of > 0 && count <= of, "rate_counts_invalid");
  return { kind: "rate", count, of };
}

/** Metrics over all paths need all paths. Reading a warning does not supply the missing ones, so acknowledgement is not asked for. */
export function sampleValue(sample: Readonly<{ finished: number; planned: number; missingness: "none" | "unknown" }>, exact: string): MetricValue {
  need(Number.isSafeInteger(sample.finished) && Number.isSafeInteger(sample.planned) && sample.finished >= 0 && sample.finished <= sample.planned && sample.planned > 0, "sample_counts_invalid");
  return sample.finished === sample.planned && sample.missingness === "none" ? { state: "measured", exact } : { state: "missing", reason: "incomplete_sample" };
}

export type SavedResult = Readonly<{ runId: string; inputSha256: string; reviewId: string | null; inputs: Readonly<Record<string, string>> }>;
export type DraftState = Readonly<{ state: "unchanged" | "changed" | "invalid"; changed: string[]; invalid: string[]; /** What the person typed, always kept. */ text: Readonly<Record<string, string>>; saved: SavedResult }>;
/** One number however it is typed: "1,500.0" and "1500" are equal. Null if it is not a number. */
export function sameNumber(text: string): string | null {
  const match = /^([-−]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) return null;
  const whole = match[2]!.replaceAll(",", "").replace(/^0+(?=\d)/, ""), typed = match[3] ?? "";
  let end = typed.length; // Counted by hand: a pattern for the last zeros takes far too long on a long run of zeros.
  while (typed[end - 1] === "0") end -= 1;
  const size = whole + (end ? `.${typed.slice(0, end)}` : "");
  return match[1] && size !== "0" ? `-${size}` : size;
}
/** The draft beside the saved result. The saved result and its review are returned as they were. */
export function draftState(saved: SavedResult, text: Readonly<Record<string, string>>): DraftState {
  const names = Object.keys(saved.inputs);
  need(names.length === Object.keys(text).length && names.every((name) => Object.hasOwn(text, name)), "draft_fields_mismatch");
  const invalid = names.filter((name) => sameNumber(text[name]!) === null);
  const changed = names.filter((name) => !invalid.includes(name) && sameNumber(text[name]!) !== sameNumber(saved.inputs[name]!));
  return { state: invalid.length ? "invalid" : changed.length ? "changed" : "unchanged", changed, invalid, text, saved };
}
/** What an export may say. History names its own run. The current draft needs a calculation made from exactly these inputs. */
export function exportSource(draft: DraftState, which: "historical" | "draft", calculated: SavedResult | null): Readonly<{ ok: true; runId: string; inputSha256: string }> | Readonly<{ ok: false; reason: "draft_invalid" | "draft_not_calculated" }> {
  if (which === "historical" || draft.state === "unchanged") return { ok: true, runId: draft.saved.runId, inputSha256: draft.saved.inputSha256 };
  if (draft.state === "invalid") return { ok: false, reason: "draft_invalid" };
  const names = Object.keys(draft.text);
  const matches = calculated !== null && Object.keys(calculated.inputs).length === names.length && names.every((name) => Object.hasOwn(calculated.inputs, name) && sameNumber(calculated.inputs[name]!) === sameNumber(draft.text[name]!));
  return matches ? { ok: true, runId: calculated.runId, inputSha256: calculated.inputSha256 } : { ok: false, reason: "draft_not_calculated" };
}

export type Compared = Readonly<{ reading: MetricReading; inputs: Readonly<Record<string, string>> }>;
export const SUPPRESSED = {
  no_declared_difference: "Say which input you meant to change before you compare.",
  no_baseline: "Choose a saved run to compare with.",
  same_run: "Choose two different runs.",
  metric_mismatch: "Both runs must use the same metric and definition. Calculate both again under one definition.",
  horizon_mismatch: "Both runs must cover the same months. Calculate one of them again over the other's months.",
  population_mismatch: "Both runs must describe the same population.",
  value_missing: "One run has no value for this metric.",
  other_inputs_differ: "Other inputs differ too. Calculate a run that changes only the input you named.",
  declared_input_unchanged: "The input you named is the same in both runs.",
} as const;
/** Both runs are always returned. The difference is put down to the declared input only when nothing else differs. */
export function comparisonOf(declared: string | null, base: Compared | null, other: Compared) {
  const suppress = (reason: keyof typeof SUPPRESSED, differing: string[] = []) => ({ base, other, attribution: "suppressed" as const, reason, next: SUPPRESSED[reason], differing });
  if (!declared) return suppress("no_declared_difference");
  if (!base) return suppress("no_baseline");
  const a = base.reading, b = other.reading;
  if (a.runId === b.runId) return suppress("same_run");
  if (a.key !== b.key || a.revision !== b.revision) return suppress("metric_mismatch");
  if (a.horizon.from !== b.horizon.from || a.horizon.to !== b.horizon.to) return suppress("horizon_mismatch");
  if (a.population.count !== b.population.count || a.population.of !== b.population.of) return suppress("population_mismatch");
  if (a.value.state === "missing" || b.value.state === "missing") return suppress("value_missing");
  const read = (inputs: Readonly<Record<string, string>>, name: string) => (Object.hasOwn(inputs, name) ? sameNumber(inputs[name]!) ?? inputs[name]! : null);
  const differing = [...new Set([...Object.keys(base.inputs), ...Object.keys(other.inputs)])].filter((name) => read(base.inputs, name) !== read(other.inputs, name)).sort();
  if (differing.some((name) => name !== declared)) return suppress("other_inputs_differ", differing);
  if (!differing.length) return suppress("declared_input_unchanged");
  return { base, other, attribution: "shown" as const, input: declared, differing };
}
