import { ASM_0007_V4 } from "../m8/fixtures.ts";
import { draftText, summarizeRun, type RunSnapshot } from "../m8/model-workspace.ts";
import { draftFromRun, type HandoffDraft, type HandoffInputId } from "./runway-handoff.ts";
import { calculateRunwayForm } from "./runway-inputs.ts";

/**
 * G02-S05: one public runway result kept in this browser at the visitor's request. The record holds
 * the six inputs, the model and assumption versions, the result ID and a three-value summary. On
 * reload the inputs are recalculated with the same calculator and compared with the kept summary;
 * a record that does not reproduce is never shown as a result. Browser storage only: this is not a
 * saved or durable run, and no other result is ever substituted for the one the address names.
 */
export const KEPT_KEY = "gefi.public.kept-result.MDL-0007";
export const KEPT_FORMAT = "gefi.public-kept-result.v1";
export const CURRENT_MODEL_VERSION = "1.3";
/** Closing cash tolerance for "Restored" (the C-01 reconciliation tolerance). */
export const CLOSING_TOLERANCE = 0.5;

export type KeptSummary = { runway: string; firstNegative: { label: string; cash: number } | null; closing: number };
export type KeptRecord = {
  format: typeof KEPT_FORMAT;
  modelId: "MDL-0007";
  modelVersion: string;
  assumptionVersion: string;
  resultId: string;
  keptAt: string;
  inputs: { id: string; value: number; unit: string }[];
  summary: KeptSummary;
};

export function summaryOf(run: RunSnapshot): KeptSummary {
  const s = summarizeRun(run);
  return {
    runway: s.runway,
    firstNegative: s.firstNegative ? { label: s.firstNegative.label, cash: s.firstNegative.cash } : null,
    closing: s.closing,
  };
}

export function keepRecord(run: RunSnapshot, keptAt: string): KeptRecord {
  return {
    format: KEPT_FORMAT,
    modelId: run.modelId,
    modelVersion: run.modelVersion,
    assumptionVersion: run.assumptionVersion,
    resultId: run.id,
    keptAt,
    inputs: run.assumptions.map((a) => ({ id: a.id, value: a.value, unit: a.unit })),
    summary: summaryOf(run),
  };
}

export type Difference = { field: string; kept: string; recalculated: string };
export type KeptReading =
  | { kind: "missing" }
  | { kind: "unreadable" }
  | { kind: "version"; record: KeptRecord }
  | { kind: "mismatch"; record: KeptRecord; differences: Difference[] }
  | { kind: "restored"; record: KeptRecord; run: RunSnapshot };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const money = (n: number) => `${n < 0 ? "−" : n > 0 ? "+" : ""}${Math.abs(Math.round(n)).toLocaleString("en-US")} USD`;
const firstText = (f: KeptSummary["firstNegative"]) => (f ? `${f.label} (${money(f.cash)})` : "none");

function wellFormed(value: unknown): value is KeptRecord {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  const summary = r.summary as Record<string, unknown> | undefined;
  const first = summary?.firstNegative as Record<string, unknown> | null | undefined;
  return (
    r.format === KEPT_FORMAT && r.modelId === "MDL-0007" &&
    typeof r.modelVersion === "string" && typeof r.assumptionVersion === "string" &&
    typeof r.resultId === "string" && typeof r.keptAt === "string" &&
    Array.isArray(r.inputs) &&
    r.inputs.every((i) => i && typeof i === "object" && typeof i.id === "string" && isNum(i.value) && typeof i.unit === "string") &&
    !!summary && typeof summary.runway === "string" && isNum(summary.closing) &&
    (first === null || (!!first && typeof first.label === "string" && isNum(first.cash)))
  );
}

/** The kept record, whatever result it names, for the data-use readback; null when absent or unreadable. */
export function parseKept(text: string | null): KeptRecord | null {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return wellFormed(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The six inputs of a record as the text the public form shows (percentage points for rates). */
export function recordValues(record: KeptRecord): Record<string, string> {
  return Object.fromEntries(record.inputs.map((i) => [i.id, draftText({ value: i.value, unit: i.unit as (typeof ASM_0007_V4)[number]["unit"] })]));
}

/**
 * Reads the kept record for the result ID the address names. Never throws. A record for another ID
 * reads as missing: it is not offered in place of the requested one.
 */
export function readKept(text: string | null, requestedId: string, currentVersion = CURRENT_MODEL_VERSION): KeptReading {
  if (text === null) return { kind: "missing" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: "unreadable" };
  }
  if (!wellFormed(parsed)) return { kind: "unreadable" };
  const record = parsed;
  if (record.resultId !== requestedId) return { kind: "missing" };
  if (record.modelVersion !== currentVersion) return { kind: "version", record };
  const ids = ASM_0007_V4.map((a) => a.id);
  if (record.inputs.length !== ids.length || !ids.every((id) => record.inputs.some((i) => i.id === id)))
    return { kind: "unreadable" };
  const result = calculateRunwayForm(recordValues(record), 0);
  if (!result.ok) return { kind: "unreadable" };
  const again = summaryOf(result.run);
  const differences: Difference[] = [];
  if (again.runway !== record.summary.runway)
    differences.push({ field: "Runway", kept: `${record.summary.runway} months`, recalculated: `${again.runway} months` });
  if ((again.firstNegative?.label ?? null) !== (record.summary.firstNegative?.label ?? null))
    differences.push({ field: "First month below zero", kept: firstText(record.summary.firstNegative), recalculated: firstText(again.firstNegative) });
  if (Math.abs(again.closing - record.summary.closing) > CLOSING_TOLERANCE)
    differences.push({ field: "Closing cash, Dec 2028", kept: money(record.summary.closing), recalculated: money(again.closing) });
  if (differences.length) return { kind: "mismatch", record, differences };
  return { kind: "restored", record, run: Object.freeze({ ...result.run, id: record.resultId, assumptionVersion: record.assumptionVersion }) };
}

/**
 * A result this tab handed to the save step, calculated again from its six inputs under its own ID. Null when it does
 * not come out as the tab had calculated it: then it is not shown.
 */
export function restoreHandedOver(draft: HandoffDraft): { values: Record<string, string>; run: RunSnapshot } | null {
  const values = Object.fromEntries(ASM_0007_V4.map((a) => [a.id, draftText({ value: draft.inputs[a.id as HandoffInputId], unit: a.unit })]));
  const result = calculateRunwayForm(values, 0);
  const again = result.ok ? draftFromRun(result.run)?.tab : null;
  if (!result.ok || !again || again.runwayMonths !== draft.tab.runwayMonths || again.firstNegativeLabel !== draft.tab.firstNegativeLabel
    || Math.abs(again.closingCash - draft.tab.closingCash) > CLOSING_TOLERANCE) return null;
  return { values, run: Object.freeze({ ...result.run, id: draft.localRunId }) };
}

const SHORT: Record<string, string> = {
  "A-01": "opening cash", "A-02": "first-month revenue", "A-03": "growth",
  "A-04": "gross margin", "A-05": "first-month opex", "A-06": "opex growth",
};

/** "You changed growth from 3 to 4": the form fields that differ from the kept inputs, in form text. */
export function changedFrom(record: KeptRecord, values: Record<string, string>) {
  const kept = recordValues(record);
  const parts = ASM_0007_V4.filter((a) => (values[a.id] ?? "").trim() !== kept[a.id])
    .map((a) => `${SHORT[a.id]} from ${kept[a.id]} to ${(values[a.id] ?? "").trim() || "blank"}`);
  return parts.length ? `You changed ${parts.join(", ")}.` : "";
}

/** Writes the record; returns false when the browser refuses storage (private windows, settings). */
export function writeKept(storage: Pick<Storage, "setItem"> | null | undefined, record: KeptRecord): boolean {
  try {
    if (!storage) return false;
    storage.setItem(KEPT_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function readStorage(storage: Pick<Storage, "getItem"> | null | undefined): string | null {
  try {
    return storage ? storage.getItem(KEPT_KEY) : null;
  } catch {
    return null;
  }
}

export function removeKept(storage: Pick<Storage, "removeItem"> | null | undefined): boolean {
  try {
    storage?.removeItem(KEPT_KEY);
    return true;
  } catch {
    return false;
  }
}
