import { canonical } from "@gefi/schemas/domain/common";
import type { CashFlowArtifactV1 } from "@gefi/schemas/financial-cash-v1";

/** One assumption as a model version snapshot records it (`gefi.financial-export.v1`). */
type SnapshotAssumption = { scenarioId: string; key: string; value: unknown; unit: string; source: string | null };
export type AssumptionChange = {
  key: string;
  before: { value: unknown; unit: string; source: string | null } | null;
  after: { value: unknown; unit: string; source: string | null } | null;
};

function snapshotAssumptions(content: string, scenarioId: string): Map<string, SnapshotAssumption> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  const rows = (parsed as { schemaVersion?: unknown; assumptions?: unknown }).assumptions;
  if ((parsed as { schemaVersion?: unknown }).schemaVersion !== "gefi.financial-export.v1" || !Array.isArray(rows)) return null;
  const out = new Map<string, SnapshotAssumption>();
  for (const row of rows as SnapshotAssumption[]) {
    if (row && row.scenarioId === scenarioId && typeof row.key === "string") out.set(row.key, row);
  }
  return out;
}

/**
 * The assumptions of one scenario that differ between two model version snapshots, keyed and ordered by assumption key.
 * Returns null when either snapshot is not a model export, so a caller reports the change as unknown, never as none.
 */
export function assumptionChanges(used: string, current: string, scenarioId: string): AssumptionChange[] | null {
  const before = snapshotAssumptions(used, scenarioId);
  const after = snapshotAssumptions(current, scenarioId);
  if (!before || !after) return null;
  const view = (row: SnapshotAssumption | undefined) => row ? { value: row.value, unit: row.unit, source: row.source ?? null } : null;
  return [...new Set([...before.keys(), ...after.keys()])].sort()
    .filter(key => canonical(view(before.get(key))) !== canonical(view(after.get(key))))
    .map(key => ({ key, before: view(before.get(key)), after: view(after.get(key)) }));
}

/** Exact decimal text for integer minor units: `-123456` with 2 digits is `-1234.56`. */
export function formatMinor(minor: string, digits: number) {
  const value = BigInt(minor);
  const negative = value < 0n;
  const text = (negative ? -value : value).toString().padStart(digits + 1, "0");
  const whole = digits ? text.slice(0, -digits) : text;
  return `${negative ? "-" : ""}${whole}${digits ? "." + text.slice(-digits) : ""}`;
}

export type Citation = { claim: string; pointer: string; value: unknown };

/**
 * A deterministic statement about the first threshold shortfall, built only from one admitted cash artifact.
 *
 * The shortfall is recomputed from the reported point series (the first closing balance strictly below
 * `input.thresholdMinor`, the producer's definition) and must agree with the producer's `thresholdCrossing`. Every
 * number in the statement is cited as a JSON pointer into the artifact with the exact value found there, so a reviewer
 * can resolve each pointer against the bytes whose digest the receipt records.
 */
export function firstShortfall(artifact: CashFlowArtifactV1) {
  const { input, result } = artifact;
  const threshold = BigInt(input.thresholdMinor);
  const money = (minor: string) => `${formatMinor(minor, result.minorDigits)} ${result.currency}`;
  const index = result.points.findIndex(point => BigInt(point.closingMinor) < threshold);
  const crossing = result.thresholdCrossing;
  if (index === -1 ? crossing.status !== "not_reached" : crossing.status !== "observed" || crossing.pointIndex !== index) {
    throw new Error("cash_explanation_inconsistent");
  }
  const citations: Citation[] = [
    { claim: "threshold", pointer: "/input/thresholdMinor", value: input.thresholdMinor },
    { claim: "producer_threshold_crossing", pointer: "/result/thresholdCrossing", value: crossing },
  ];
  if (index === -1) {
    const lowest = result.points.reduce((low, point, i) => BigInt(point.closingMinor) < BigInt(result.points[low].closingMinor) ? i : low, 0);
    const point = result.points[lowest];
    citations.push({ claim: "lowest_closing_point", pointer: `/result/points/${lowest}`, value: { date: point.date, closingMinor: point.closingMinor } });
    return {
      kind: "first_threshold_shortfall" as const, status: "not_reached" as const, period: null, citations,
      statement: `Closing cash stays at or above the ${money(input.thresholdMinor)} threshold through ${result.endExclusive} ` +
        `(exclusive). The lowest reported closing balance is ${money(point.closingMinor)} on ${point.date}.`,
    };
  }
  const point = result.points[index];
  const periodIndex = result.periods.findIndex(period => period.startDate <= point.date && point.date < period.endExclusive);
  const period = result.periods[periodIndex];
  if (!period) throw new Error("cash_explanation_inconsistent");
  citations.push({ claim: "first_shortfall_point", pointer: `/result/points/${index}`,
    value: { date: point.date, kind: point.kind, closingMinor: point.closingMinor } });
  const prior = index > 0 ? result.points[index - 1] : null;
  if (prior) {
    citations.push({ claim: "last_point_at_or_above_threshold", pointer: `/result/points/${index - 1}`,
      value: { date: prior.date, closingMinor: prior.closingMinor } });
  }
  citations.push({ claim: "period_containing_shortfall", pointer: `/result/periods/${periodIndex}`,
    value: { startDate: period.startDate, endExclusive: period.endExclusive, closingMinor: period.closingMinor } });
  const when = index === 0
    ? `Opening cash on ${point.date} is ${money(point.closingMinor)}, already below the ${money(input.thresholdMinor)} threshold.`
    : `Cash first falls below the ${money(input.thresholdMinor)} threshold on ${point.date}, closing at ${money(point.closingMinor)}, ` +
      `after ${money(prior!.closingMinor)} on ${prior!.date}.`;
  return {
    kind: "first_threshold_shortfall" as const, status: "observed" as const,
    period: { index: periodIndex, number: periodIndex + 1, startDate: period.startDate, endExclusive: period.endExclusive }, citations,
    statement: `${when} This is in period ${periodIndex + 1} (${period.startDate} to ${period.endExclusive}, exclusive), ` +
      `which closes at ${money(period.closingMinor)}.`,
  };
}
