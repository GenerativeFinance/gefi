// Reads the recorded dated-input cases (#1538) for /workspace/datasets. Nothing is selected here: the records come from
// platform/evaluation/dated_input_cases_view.py, which runs the unchanged rule in evaluation/dated_input_view.py on ten
// committed test vectors. This file only checks that each record agrees with itself and puts the decisions into words.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./dated-input-observed.json" with { type: "json" };

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = z.string().min(1);
const blob = z.object({ json: z.string(), sha256: digest }).strict();

export const EXCLUSION_WORDS = {
  duplicate_delivery: "Left out: the same revision was delivered again. The first delivery counts.",
  outside_universe: "Left out: the entity was not in the supplied list for that period.",
  period_not_requested: "Left out: the request did not ask for that period.",
  published_after_cutoff: "Left out: the source published it after the cutoff.",
  retrieved_after_cutoff: "Left out: published in time, but received here after the cutoff.",
  retracted: "Left out: withdrawn by a notice that was known at the cutoff.",
  retraction_notice: "Left out: this is a withdrawal notice, not a value.",
  superseded: "Left out: replaced by a later correction that was known at the cutoff.",
} as const;
export const MISSING_WORDS = {
  market_closed: "The market was closed that day, according to the calendar supplied with the request.",
  retracted: "The only value was withdrawn.",
  available_after_cutoff: "A value exists but was not available by the cutoff.",
  not_delivered: "No value was delivered.",
} as const;
export const REFUSAL_WORDS = {
  OFFSET_ZONE_MISMATCH: "The written clock offset is not that zone’s offset at that moment. Here the local time falls in the hour the spring clock change skips.",
  REVISION_CONFLICT: "Two deliveries carry the same revision id with different content, so neither can be trusted.",
} as const;
const keys = <T extends Record<string, string>>(value: T) => Object.keys(value) as [keyof T & string, ...(keyof T & string)[]];

const row = z.object({
  deliveryId: text, entityId: text, period: day, revisionId: text, correctionOf: text.nullable(),
  kind: z.enum(["value", "retraction"]), value: text.nullable(), unit: text,
  eventAt: text, publishedAt: text, retrievedAt: text, timeZone: text, transformationVersion: text,
}).strict();
const request = z.object({
  purpose: z.enum(["input", "target"]), cutoff: text, maxAgeDays: z.number().int().min(0).max(3660),
  calendar: z.object({ id: text, closed: z.array(day) }).strict(),
  universe: z.array(z.object({ entityId: text, from: day, to: day.nullable(), toKnownAt: text.nullable() }).strict()),
  periods: z.array(day).min(1), rows: z.array(row),
}).strict();
const view = z.object({
  view: z.literal("dated-input-view-v1"), purpose: z.enum(["input", "target"]), cutoff: text, calendarId: text,
  selected: z.array(z.object({ entityId: text, period: day, revisionId: text, value: text, unit: text, rowSha256: digest }).strict()),
  excluded: z.array(z.object({ deliveryId: text, reason: z.enum(keys(EXCLUSION_WORDS)) }).strict()),
  missing: z.array(z.object({ entityId: text, period: day, reason: z.enum(keys(MISSING_WORDS)) }).strict()),
  stale: z.array(z.object({ entityId: text, latestPeriod: day.nullable() }).strict()),
  viewSha256: digest,
}).strict();
const selectedOutcome = z.object({ status: z.literal("selected"), view }).strict();
const refusedOutcome = z.object({ status: z.literal("refused"), code: z.enum(keys(REFUSAL_WORDS)), field: text }).strict();
const identity = { id: text, label: text, request: blob, outcome: blob };
const record = z.discriminatedUnion("kind", [
  z.object({ ...identity, kind: z.literal("view"), expected: z.object({ viewSha256: digest, rowSha256: z.array(digest) }).strict() }).strict(),
  z.object({ ...identity, kind: z.literal("refusal"), expected: z.object({ code: z.enum(keys(REFUSAL_WORDS)) }).strict() }).strict(),
]);
const report = z.object({
  schema: z.literal("gefi.dated-input-cases-view.v1"), scope: z.literal("public_synthetic_reference_only"), issue: z.literal(1538),
  producers: z.array(z.object({ path: text, sourceRevision: z.string().regex(/^[a-f0-9]{40}$/), sha256: digest }).strict()).min(1),
  vectors: z.object({ path: text, sha256: digest, vectorCount: z.number().int().positive(), refusalCount: z.number().int().positive() }).strict(),
  cases: z.array(record).min(1),
}).strict();

const ORIGINAL = "correction-after-the-cutoff-keeps-the-original";
const LATER = "later-view-of-the-same-tape-takes-the-correction";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(Z|[+-]\d{2}:\d{2})$/;

/** "2026-03-27" → "27 Mar 2026". */
export function datedDay(value: string) {
  const [year, month, date] = value.split("-").map(Number);
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

/** One written moment as UTC, with the source's own clock reading beside it. Null when the text is not a full moment. */
export function datedInstant(value: string) {
  const parts = INSTANT.exec(value);
  const time = parts ? Date.parse(value) : Number.NaN;
  if (!parts || !Number.isFinite(time)) return null;
  const utc = new Date(time).toISOString();
  return {
    utc: `${datedDay(utc.slice(0, 10))}, ${utc.slice(11, 19)} UTC`, iso: utc.slice(0, 19) + "Z",
    written: parts[3] === "Z" ? null : `${datedDay(parts[1])}, ${parts[2]} (UTC${parts[3]})`,
  };
}

/** The rule's own canonical form: keys sorted, no spaces. The recorded values are text, whole numbers, null and lists. */
function canonical(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") { if (!Number.isSafeInteger(value)) throw new Error("number"); return String(value); }
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (typeof value !== "object") throw new Error("value");
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + entries.map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
}
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function unpack(value: z.infer<typeof blob>): unknown {
  if (sha(value.json) !== value.sha256) throw new Error("digest");
  return JSON.parse(value.json);
}
function fail(): never { throw new Error("disagree"); }

type Row = z.infer<typeof row>;
function delivery(item: Row, decision: { used: boolean; words: string } | null) {
  return {
    deliveryId: item.deliveryId, entityId: item.entityId, period: item.period, revisionId: item.revisionId, correctionOf: item.correctionOf,
    content: item.kind === "retraction" ? "Withdrawal notice" : `${item.value} ${item.unit}`,
    timeZone: item.timeZone, eventAt: { text: item.eventAt, at: datedInstant(item.eventAt) },
    publishedAt: { text: item.publishedAt, at: datedInstant(item.publishedAt) },
    retrievedAt: { text: item.retrievedAt, at: datedInstant(item.retrievedAt) }, decision,
  };
}
function facts(input: z.infer<typeof request>) {
  return {
    purpose: input.purpose === "input" ? "Input to a calculation" : "Outcome to compare against",
    cutoff: { text: input.cutoff, at: datedInstant(input.cutoff) }, maxAgeDays: input.maxAgeDays,
    calendarId: input.calendar.id, closed: input.calendar.closed, periods: input.periods,
    universe: input.universe.map((member) => ({ entityId: member.entityId, from: member.from, to: member.to })),
  };
}

function viewCase(item: Extract<z.infer<typeof record>, { kind: "view" }>) {
  const input = request.parse(unpack(item.request));
  const { view: result } = selectedOutcome.parse(unpack(item.outcome));
  const { viewSha256, ...body } = result;
  // The view digest covers every decision in the view, so a changed reason, row or cutoff is caught here.
  if (sha(canonical(body)) !== viewSha256 || viewSha256 !== item.expected.viewSha256) fail();
  if (canonical(result.selected.map((entry) => entry.rowSha256)) !== canonical(item.expected.rowSha256)) fail();
  const leftOut = new Map(result.excluded.map((entry) => [entry.deliveryId, entry.reason]));
  if (leftOut.size !== result.excluded.length || result.selected.length + result.excluded.length !== input.rows.length) fail();
  const used = new Map(result.selected.map((entry) => [entry.rowSha256, entry]));
  const rows = input.rows.map((entry) => {
    const reason = leftOut.get(entry.deliveryId);
    if (reason) return delivery(entry, { used: false, words: EXCLUSION_WORDS[reason] });
    // A delivery without a reason must be the exact row the view selected.
    const match = used.get(sha(canonical(entry)));
    if (!match || match.revisionId !== entry.revisionId || match.entityId !== entry.entityId || match.period !== entry.period) fail();
    return delivery(entry, { used: true, words: "Used." });
  });
  if (result.excluded.some((entry) => !input.rows.some((source) => source.deliveryId === entry.deliveryId))) fail();
  const cutoff = datedInstant(input.cutoff);
  if (!cutoff || cutoff.iso !== result.cutoff || result.purpose !== input.purpose || result.calendarId !== input.calendar.id) fail();
  return {
    id: item.id, label: item.label, kind: "view" as const, request: facts(input), rows,
    selected: result.selected.map(({ entityId, period, revisionId, value, unit, rowSha256 }) => ({ entityId, period, revisionId, value: `${value} ${unit}`, rowSha256 })),
    missing: result.missing.map((entry) => ({ entityId: entry.entityId, period: entry.period, words: MISSING_WORDS[entry.reason] })),
    stale: result.stale, viewSha256, requestSha256: item.request.sha256, outcomeSha256: item.outcome.sha256,
    /** The deliveries exactly as requested, to compare two cases that read the same deliveries. Not shown. */
    tape: canonical(input.rows),
  };
}

function refusalCase(item: Extract<z.infer<typeof record>, { kind: "refusal" }>) {
  const input = request.parse(unpack(item.request));
  const outcome = refusedOutcome.parse(unpack(item.outcome));
  if (outcome.code !== item.expected.code) fail();
  return {
    id: item.id, label: item.label, kind: "refusal" as const, request: facts(input), rows: input.rows.map((entry) => delivery(entry, null)),
    code: outcome.code, field: outcome.field, words: REFUSAL_WORDS[outcome.code], requestSha256: item.request.sha256, outcomeSha256: item.outcome.sha256,
  };
}

function decode(source: unknown) {
  const parsed = report.parse(source);
  if (new Set(parsed.cases.map((item) => item.id)).size !== parsed.cases.length) fail();
  const cases = parsed.cases.map((item) => (item.kind === "view" ? viewCase(item) : refusalCase(item)));
  const [original, later] = [ORIGINAL, LATER].map((id) => cases.find((item) => item.id === id));
  // The page shows these two as one set of deliveries read at two cutoffs: that must be what was recorded.
  if (original?.kind !== "view" || later?.kind !== "view" || original.tape !== later.tape || original.viewSha256 === later.viewSha256
      || Date.parse(original.request.cutoff.text) >= Date.parse(later.request.cutoff.text)) fail();
  return {
    producers: parsed.producers, vectors: parsed.vectors, pair: { original: ORIGINAL, later: LATER },
    cases,
  };
}

export type DatedInputCases = ReturnType<typeof decode>;
export type DatedInputCase = DatedInputCases["cases"][number];
export type DatedInputRead = { status: "available"; data: DatedInputCases } | { status: "unavailable"; reason: string };

/** Either every recorded case, checked, or a plain reason. A record that fails any check shows nothing. */
export function readDatedInputCases(source: unknown = observed): DatedInputRead {
  try {
    return { status: "available", data: decode(source) };
  } catch {
    return { status: "unavailable", reason: "The recorded dated-input cases could not be verified, so none is shown." };
  }
}

/** The chosen case, or the first when the address names none or an unknown one. */
export function chooseDatedInputCase(data: DatedInputCases, id: string | undefined) {
  return data.cases.find((item) => item.id === id) ?? data.cases[0];
}
