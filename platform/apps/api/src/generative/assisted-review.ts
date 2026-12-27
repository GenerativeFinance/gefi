// #1575: what happens to a suggestion before it counts. A suggestion from a model and one typed by a person pass the same
// checks, and nothing here changes a record by itself: a person accepts a field, runs a scenario or releases a paragraph.
import { createHash } from "node:crypto";
import { z } from "zod";
import { canonical } from "@gefi/schemas/domain/common";
import { checkAnswer, compareDecimals, type EvidenceSource } from "./assistance-claims.js";
import { hash } from "./grounding.js";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const Origin = z.discriminatedUnion("kind", [z.strictObject({ kind: z.literal("person") }), z.strictObject({ kind: z.literal("model"), modelId: z.string().min(1).max(128), promptDigest: z.string().regex(/^[a-f0-9]{64}$/) })]);
export type Origin = z.infer<typeof Origin>;
export type ReviewEvent = { step: string; outcome: string; actorId: string; origin: Origin; references: string[]; contentSha256: string | null };
export type RecordReview = (event: ReviewEvent) => void;
export class ReviewRefused extends Error { constructor(readonly reason: string) { super(reason); } }
const refuse = (reason: string): never => { throw new ReviewRefused(reason); };
const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/** A model that does not answer in time is a failed call. The manual path never waits for it. */
export function within<A extends unknown[], T>(milliseconds: number, infer: (...input: A) => Promise<T>) {
  return async (...input: A) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([infer(...input), new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new ReviewRefused("inference_timed_out")), milliseconds); })]); }
    finally { clearTimeout(timer); }
  };
}

// --- one field from a document

const DATE_FORMATS = ["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"] as const;
export const FieldProposal = z.strictObject({ field: id, start: z.number().int().nonnegative(), end: z.number().int().positive(), text: z.string().min(1).max(256), reading: z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text") }),
  z.strictObject({ kind: z.literal("date"), format: z.enum(DATE_FORMATS), value: z.iso.date() }),
  z.strictObject({ kind: z.literal("money"), currency: z.string().regex(/^[A-Z]{3}$/), minorDigits: z.number().int().min(0).max(6), decimalMark: z.enum([".", ","]), amountMinor: z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/) }),
]) });
export type FieldProposal = z.infer<typeof FieldProposal>;
export type DocumentAccess = () => Promise<{ permitted: boolean; text: string }>;

function readDate(text: string, format: typeof DATE_FORMATS[number]) {
  const parts = format === "YYYY-MM-DD" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) : /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!parts) return null;
  const [y, m, d] = format === "YYYY-MM-DD" ? [parts[1], parts[2], parts[3]] : format === "DD/MM/YYYY" ? [parts[3], parts[2], parts[1]] : [parts[3], parts[1], parts[2]];
  const value = `${y}-${m}-${d}`;
  return z.iso.date().safeParse(value).success ? value : null;
}
function readMoney(text: string, { currency, minorDigits, decimalMark }: { currency: string; minorDigits: number; decimalMark: "." | "," }) {
  const mark = decimalMark === "." ? "\\." : ",", group = decimalMark === "." ? "," : "\\.";
  // The currency code is part of the span: a symbol such as $ names several currencies.
  const found = new RegExp(`^(?:${currency} )?(-?)(\\d{1,3}(?:${group}\\d{3})+|\\d+)(?:${mark}(\\d+))?(?: ${currency})?$`).exec(text);
  if (!found || !text.includes(currency) || (found[3]?.length ?? 0) > minorDigits) return null;
  const amount = BigInt(found[2]!.replace(/[.,]/g, "") + (found[3] ?? "").padEnd(minorDigits, "0"));
  return (found[1] ? -amount : amount).toString();
}
const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));
/** The usual number of decimals of a listed currency; null for a code that is not listed. */
const usualDigits = (currency: string) => CURRENCIES.has(currency) ? new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? null : null;
/** Whether the text supports a different value under another reading, which only a person can settle. */
function otherReading(text: string, reading: FieldProposal["reading"]) {
  if (reading.kind === "date") return DATE_FORMATS.some(format => { const value = readDate(text, format); return value !== null && value !== reading.value; });
  // "USD 100" is 100 or 10000 minor units depending on the scale, which the document does not state.
  if (reading.kind === "money" && usualDigits(reading.currency) !== reading.minorDigits) return true;
  if (reading.kind === "money") { const value = readMoney(text, { ...reading, decimalMark: reading.decimalMark === "." ? "," : "." }); return value !== null && value !== reading.amountMinor; }
  return false;
}

export type CheckedField = { field: string; value: string; reading: FieldProposal["reading"]; span: { start: number; end: number; text: string; documentSha256: string }; needsConfirmation: boolean };
/** The span must be in the document and the value must follow from the span alone. */
export async function checkField(raw: unknown, access: DocumentAccess): Promise<CheckedField> {
  const { permitted, text } = await access();
  if (!permitted) return refuse("access_denied");
  const parsed = FieldProposal.safeParse(raw);
  if (!parsed.success) return refuse("proposal_invalid");
  const { field, start, end, text: quoted, reading } = parsed.data;
  if (text.slice(start, end) !== quoted) return refuse("span_not_in_document");
  const value = reading.kind === "text" ? quoted : reading.kind === "date" ? reading.value : reading.amountMinor;
  if (reading.kind !== "text" && (reading.kind === "date" ? readDate(quoted, reading.format) : readMoney(quoted, reading)) !== value) return refuse("value_not_in_span");
  return { field, value, reading, span: { start, end, text: quoted, documentSha256: sha(text) }, needsConfirmation: otherReading(quoted, reading) };
}

export type InputRevision = { revision: number; parent: number | null; actorId: string | null; fields: Readonly<Record<string, { value: string; money?: { currency: string; minorDigits: number }; source: CheckedField["span"] | null; origin: Origin }>> };
/** A person decides one field. Accepting makes a new revision; rejecting leaves the inputs as they are. */
export async function decideField(current: InputRevision, raw: unknown, origin: Origin, decision: { accept: boolean; confirmed: boolean }, actorId: string, access: DocumentAccess, record: RecordReview): Promise<InputRevision> {
  const checked = await checkField(raw, access);
  const note = (outcome: string) => record({ step: "field", outcome, actorId, origin, references: [checked.field, checked.span.documentSha256], contentSha256: sha(checked.value) });
  if (!decision.accept) { note("rejected"); return current; }
  if (checked.needsConfirmation && !decision.confirmed) return refuse("reading_needs_confirmation");
  note("accepted");
  // An amount in minor units means nothing without its currency and scale, so they are kept with it.
  const money = checked.reading.kind === "money" ? { money: { currency: checked.reading.currency, minorDigits: checked.reading.minorDigits } } : {};
  return { revision: current.revision + 1, parent: current.revision, actorId, fields: { ...current.fields, [checked.field]: { value: checked.value, ...money, source: checked.span, origin } } };
}

// --- why two runs differ

export type RunEvidence = { runId: string; receiptId: string; source: EvidenceSource };
function subtract(left: string, right: string) {
  const places = Math.max(...[left, right].map(value => value.split(".")[1]?.length ?? 0));
  const whole = (value: string) => { const [a, b = ""] = value.split("."); return BigInt(a + b.padEnd(places, "0")); };
  const n = whole(left) - whole(right), digits = (n < 0n ? -n : n).toString().padStart(places + 1, "0");
  return (n < 0n ? "-" : "") + (places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits);
}
type Change = { factId: string; before: string | null; after: string | null; unit: string | null; change: string | null; reason: "value_missing" | "not_comparable" | null };
/** Differences are calculated here. A suggested reason is a hypothesis: checked for its citations, never merged with them. */
export function explainVariance(before: RunEvidence, after: RunEvidence, suggestion: { raw: unknown; origin: Origin } | null) {
  const link = ({ runId, receiptId, source }: RunEvidence) => ({ runId, receiptId, sourceId: source.sourceId, fingerprint: source.fingerprint });
  if (before.runId === after.runId || before.source.sourceId === after.source.sourceId) return refuse("runs_not_distinct");
  const old = new Map(before.source.payload.facts.map(fact => [fact.id, fact])), now = new Map(after.source.payload.facts.map(fact => [fact.id, fact]));
  const calculated = [...new Set([...old.keys(), ...now.keys()])].sort().flatMap((factId): Change[] => {
    const [a, b] = [old.get(factId), now.get(factId)], base = { factId, before: a?.value ?? null, after: b?.value ?? null };
    if (!a || !b || a.value === null || b.value === null) return [{ ...base, unit: (a ?? b)!.unit, change: null, reason: "value_missing" }];
    if (canonical([a.unit, a.currency, a.metric, a.basis]) !== canonical([b.unit, b.currency, b.metric, b.basis])) return [{ ...base, unit: null, change: null, reason: "not_comparable" }];
    return compareDecimals(a.value, b.value) === 0 ? [] : [{ ...base, unit: a.unit, change: subtract(b.value, a.value), reason: null }];
  });
  const sources = [before.source, after.source], checked = suggestion && checkAnswer(suggestion.raw, sources, Object.fromEntries(sources.map(source => [source.sourceId, source.fingerprint])), "between_sources");
  return { runs: { before: link(before), after: link(after) }, calculated,
    hypothesis: !checked ? null : checked.status === "supported" ? { status: "suggested" as const, origin: suggestion!.origin, statements: checked.statements, tested: false as const } : { status: checked.status, reason: checked.reason } };
}

const ScenarioSuggestion = z.strictObject({ changes: z.array(z.strictObject({ inputId: id, value: z.string().regex(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/) })).min(1).max(16) });
/** A suggested scenario holds inputs only. It becomes a run through the usual estimate and permission check, asked for by a person. */
export async function requestScenario<T>(raw: unknown, origin: Origin, permittedInputs: readonly string[], actorId: string, submit: (inputs: Record<string, string>) => Promise<T>, record: RecordReview): Promise<T> {
  const parsed = ScenarioSuggestion.safeParse(raw);
  if (!parsed.success) return refuse("scenario_invalid");
  const ids = parsed.data.changes.map(change => change.inputId);
  if (new Set(ids).size !== ids.length || ids.some(inputId => !permittedInputs.includes(inputId))) return refuse("input_not_permitted");
  const inputs = Object.fromEntries(parsed.data.changes.map(change => [change.inputId, change.value]));
  record({ step: "scenario", outcome: "requested", actorId, origin, references: ids, contentSha256: hash(inputs) });
  return submit(inputs);
}

// --- one report paragraph

const Paragraph = z.strictObject({ text: z.string().min(1).max(2048), cites: z.array(z.strictObject({ sourceId: id, factId: id })).min(1).max(16) });
export type Draft = { revision: number; raw: z.infer<typeof Paragraph>; editors: string[]; origin: Origin; fingerprints: Record<string, string>; approval: { reviewerId: string; revision: number } | null };
/** Approved evidence as it is now. A source that is revoked, or no longer approved, is absent. */
export type ApprovedSources = () => Promise<EvidenceSource[]>;

async function rendered(raw: Draft["raw"], fingerprints: Record<string, string> | null, approved: ApprovedSources) {
  const sources = await approved(), current = Object.fromEntries(sources.map(source => [source.sourceId, source.fingerprint]));
  const checked = checkAnswer({ status: "answered", claims: [{ kind: "prose", ...raw }] }, sources, fingerprints ?? current);
  if (checked.status !== "supported") return refuse(checked.reason);
  return { text: checked.statements[0]!, fingerprints: Object.fromEntries([...new Set(raw.cites.map(cite => cite.sourceId))].map(sourceId => [sourceId, current[sourceId]!])) };
}
const refs = (raw: Draft["raw"]) => raw.cites.map(cite => `${cite.sourceId}/${cite.factId}`);

/** Every save is a new revision without an approval, and everyone who edited the paragraph is remembered. */
export async function saveParagraph(previous: Draft | null, input: unknown, origin: Origin, actorId: string, approved: ApprovedSources, record: RecordReview): Promise<Draft> {
  const parsed = Paragraph.safeParse(input);
  if (!parsed.success) return refuse("paragraph_invalid");
  const { fingerprints } = await rendered(parsed.data, null, approved);
  const draft: Draft = { revision: (previous?.revision ?? 0) + 1, raw: parsed.data, editors: [...new Set([...(previous?.editors ?? []), actorId])], origin, fingerprints, approval: null };
  record({ step: "paragraph", outcome: "saved", actorId, origin, references: refs(parsed.data), contentSha256: sha(parsed.data.text) });
  return draft;
}
export async function approveParagraph(draft: Draft, revision: number, reviewerId: string, approved: ApprovedSources, record: RecordReview): Promise<Draft> {
  if (revision !== draft.revision) return refuse("revision_changed");
  if (draft.editors.includes(reviewerId)) return refuse("second_reviewer_required");
  await rendered(draft.raw, draft.fingerprints, approved);
  record({ step: "paragraph", outcome: "approved", actorId: reviewerId, origin: draft.origin, references: refs(draft.raw), contentSha256: sha(draft.raw.text) });
  return { ...draft, approval: { reviewerId, revision } };
}
/** The figures are filled in from current evidence. A changed, missing or conflicting source stops a draft copy and a release alike. */
export async function exportParagraph(draft: Draft, purpose: "draft" | "release", actorId: string, approved: ApprovedSources, record: RecordReview) {
  const { text } = await rendered(draft.raw, draft.fingerprints, approved);
  if (purpose === "release" && draft.approval?.revision !== draft.revision) return refuse("second_reviewer_required");
  record({ step: "paragraph", outcome: purpose === "release" ? "released" : "exported_as_draft", actorId, origin: draft.origin, references: refs(draft.raw), contentSha256: sha(text) });
  return { text, watermark: purpose === "release" ? null : "DRAFT" as const, revision: draft.revision, evidence: draft.fingerprints };
}
