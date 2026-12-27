/** Dated project funding gap (#1568). `projectFundingGap` returns exactly what `gefi_quant.project_funding_gap` returns, digest
 * included; both read the same committed fixture. `gapConfig` builds its input from stored cash results. Money is in minor units. */
import { z } from "zod";
import type { CashFlowArtifactV1 } from "../financial-cash-v1";
import { bytesDigest, canonical, Digest, Id } from "./common";

export const FUNDING_GAP_VERSION = "project-funding-gap-reference-1.0.0", GAP_DAYS = 91;
export class GapRefusal extends Error { constructor(readonly code: string, readonly field: string) { super(`${code}: ${field}`); } }
const refuse = (code: string, field: string): never => { throw new GapRefusal(code, field); };

export const Minor = z.string().regex(/^(?:0|[1-9][0-9]{0,18})$/), Day = z.iso.date(), Currency = z.string().regex(/^[A-Z]{3}$/);
const Restriction = z.enum(["unrestricted", "restricted"]), Instrument = z.enum(["operating", "grant", "credit", "equity", "other"]);
const ReceiptState = z.enum(["settled", "scheduled", "conditional", "hypothetical", "unawarded"]);
/** Python also allows dots and colons here. */
export const Name = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/), Order = z.number().int().min(1).max(10_000);
const Source = z.strictObject({ projectId: Name, entityId: Name, scenarioId: Name, cutoff: Day, currency: Currency, minorDigits: z.number().int().min(0).max(6), runId: Name, artifactSha256: Digest });
const Event = z.strictObject({ id: Name, date: Day, order: Order, kind: z.enum(["payment", "receipt"]), state: z.enum(["due", ...ReceiptState.options]), restriction: Restriction, instrument: Instrument, amountMinor: Minor, sourceRef: Name });
const Contribution = z.strictObject({ id: Name, date: Day, order: Order, instrument: Instrument, amountMinor: Minor, sourceRef: Name });
const Slice = z.strictObject({ start: Day, endExclusive: Day, receiptsMinor: Minor, paymentsMinor: Minor });
export const GapConfig = z.strictObject({ datedSource: Source, monthlySource: Source, start: Day, openingSpendableMinor: Minor, reserveMinor: Minor,
  events: z.array(Event).max(10_000), monthlySlices: z.array(Slice).max(5), contributionScenarios: z.array(Contribution).max(12).default([]) });
export type GapConfig = z.input<typeof GapConfig>;
export type Entry = z.infer<typeof Event> & { cashDeltaMinor: string };

const I64 = 2n ** 63n - 1n;
export const checked = (value: bigint) => value > I64 || value < -I64 - 1n ? refuse("AMOUNT_RANGE", "amountMinor") : value;
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const nextMonth = (date: string) => { const [y, m] = date.split("-").map(Number) as [number, number]; return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); };

function entry(event: z.infer<typeof Event>, start: string, end: string): Entry {
  if (event.date < start || event.date >= end) refuse("EVENT_OUTSIDE_HORIZON", "event.date");
  const face = checked(BigInt(event.amountMinor));
  if (face === 0n) refuse("ZERO_EVENT", "event.amountMinor");
  let delta: bigint;
  if (event.kind === "payment" && (event.state === "due" || event.state === "settled")) delta = -face;
  else if (event.kind === "receipt" && event.state !== "due") delta = event.state === "settled" || event.instrument === "operating" && event.state === "scheduled" ? face : 0n;
  else return refuse("INVALID_EVENT_CLASSIFICATION", "event");
  // Money that may be spent only on something else neither pays these costs nor is spent by them.
  return { ...event, cashDeltaMinor: (event.restriction === "restricted" ? 0n : delta).toString() };
}
function ordered(entries: readonly Entry[]) {
  const rows = [...entries].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order);
  if (new Set(rows.map(row => row.id)).size !== rows.length) refuse("DUPLICATE_EVENT_ID", "events");
  if (new Set(rows.map(row => `${row.date}/${row.order}`)).size !== rows.length) refuse("AMBIGUOUS_INTRADAY_ORDER", "events");
  return rows;
}
/** Gross receipts and payments of each overlapping calendar slice must equal the plan. The plan is never added to the events. */
function reconcile(plan: readonly z.infer<typeof Slice>[], entries: readonly Entry[], start: string, end: string) {
  const rows = [];
  let position = start;
  for (const expected of plan) {
    const next = nextMonth(position), until = next < end ? next : end;
    if (position >= end || expected.start !== position || expected.endExclusive !== until) refuse("MONTHLY_OVERLAP_COVERAGE", "monthlySlices");
    let receipts = 0n, payments = 0n;
    for (const row of entries) if (row.date >= position && row.date < until) { const delta = BigInt(row.cashDeltaMinor); if (delta > 0n) receipts += delta; else payments -= delta; }
    if (checked(receipts).toString() !== expected.receiptsMinor || checked(payments).toString() !== expected.paymentsMinor) refuse("MONTHLY_OVERLAP_MISMATCH", "monthlySlices");
    rows.push({ start: position, endExclusive: until, receiptsMinor: receipts.toString(), paymentsMinor: payments.toString(), netMinor: (receipts - payments).toString() });
    position = until;
  }
  if (position !== end) refuse("MONTHLY_OVERLAP_COVERAGE", "monthlySlices");
  return rows;
}
export function ladder(entries: readonly Entry[], opening: bigint, reserve: bigint, start: string) {
  let closing = opening, minimum = opening, minimumAt: { date: string; order: number; eventId: string | null } = { date: start, order: 0, eventId: null };
  let breach = opening < reserve ? { ...minimumAt, shortfallMinor: (reserve - opening).toString() } : null;
  const steps = entries.map(row => {
    closing = checked(closing + BigInt(row.cashDeltaMinor));
    const at = { date: row.date, order: row.order, eventId: row.id };
    if (closing < minimum) { minimum = closing; minimumAt = at; }
    if (breach === null && closing < reserve) breach = { ...at, shortfallMinor: checked(reserve - closing).toString() };
    return { ...row, closingMinor: closing.toString() };
  });
  return { eventReconciliation: steps, closingMinor: closing.toString(), minimum: { ...minimumAt, balanceMinor: minimum.toString() }, firstReserveBreach: breach,
    minimumTimelyContributionMinor: checked(reserve > minimum ? reserve - minimum : 0n).toString() };
}

export async function projectFundingGap(raw: GapConfig) {
  const config = GapConfig.parse(raw), { datedSource: dated, monthlySource: monthly, start } = config, end = addDays(start, GAP_DAYS);
  for (const key of ["projectId", "entityId", "scenarioId", "cutoff", "currency", "minorDigits"] as const) if (dated[key] !== monthly[key]) refuse("SOURCE_CONTEXT_MISMATCH", key);
  if (dated.cutoff > start) refuse("LOOK_AHEAD_CUTOFF", "cutoff");
  const opening = checked(BigInt(config.openingSpendableMinor)), reserve = checked(BigInt(config.reserveMinor));
  const entries = ordered(config.events.map(event => entry(event, start, end)));
  const monthlyOverlap = reconcile(config.monthlySlices, entries, start, end), base = ladder(entries, opening, reserve, start);
  const hypotheticalScenarios: Record<string, ReturnType<typeof ladder>> = {};
  for (const candidate of config.contributionScenarios) {
    if (Object.hasOwn(hypotheticalScenarios, candidate.id)) refuse("DUPLICATE_SCENARIO_ID", "contributionScenarios");
    const row = entry({ ...candidate, kind: "receipt", state: "hypothetical", restriction: "unrestricted" }, start, end);
    hypotheticalScenarios[candidate.id] = ladder(ordered([...entries, { ...row, cashDeltaMinor: row.amountMinor }]), opening, reserve, start);
  }
  const result = { version: FUNDING_GAP_VERSION, sources: { dated, monthly }, start, endExclusive: end, openingSpendableMinor: opening.toString(), reserveMinor: reserve.toString(), monthlyOverlap, base, hypotheticalScenarios };
  return { ...result, calculationSha256: await bytesDigest(new TextEncoder().encode(canonical(result))) };
}
export type ProjectFundingGap = Awaited<ReturnType<typeof projectFundingGap>>;

/* ---------- From stored cash results ---------- */

/** What a one-off receipt inside a cash result is. A grant that nobody has awarded is still in that result's balance. */
export const ReceiptClass = z.strictObject({ eventId: Id, state: ReceiptState, restriction: Restriction, instrument: Instrument });
export const GapRequest = z.strictObject({
  datedRunId: z.uuid(), planRunId: z.uuid(), entityId: Name, cutoff: Day, start: Day, reserveMinor: Minor,
  /** The part of the opening balance that may not be spent on these costs, and where that is recorded. */
  restrictedOpeningMinor: Minor, restrictedOpeningSource: Name,
  datedReceipts: z.array(ReceiptClass).max(200), planReceipts: z.array(ReceiptClass).max(200), contributions: GapConfig.shape.contributionScenarios,
});
export type GapRequest = z.infer<typeof GapRequest>;
type Run = { artifact: CashFlowArtifactV1; sha256: string; scenarioId: string };

/** Split each posting day of a cash result into its one-off events and the rest. A result records a day, not an hour, so payments
 * come first: a receipt on the same day is never assumed to arrive in time. */
function dayEvents({ artifact, sha256 }: Run, classes: readonly z.infer<typeof ReceiptClass>[]) {
  const { input, result } = artifact, known = new Map(classes.map(item => [item.eventId, item])), events: z.infer<typeof Event>[] = [];
  if (known.size !== classes.length || classes.some(item => !input.events.some(e => e.id === item.eventId && BigInt(e.amountMinor) > 0n))) refuse("RECEIPT_CLASS_UNKNOWN", "receipts");
  for (const point of result.points) {
    if (point.kind !== "posting") continue;
    const own = input.events.filter(e => e.date === point.date && BigInt(e.amountMinor) !== 0n).sort((a, b) => a.id < b.id ? -1 : 1);
    const paid = own.filter(e => BigInt(e.amountMinor) < 0n), received = own.filter(e => BigInt(e.amountMinor) > 0n), sum = (rows: typeof own) => rows.reduce((total, e) => total + BigInt(e.amountMinor), 0n);
    const otherPaid = BigInt(point.outflowsMinor) + sum(paid), otherReceived = BigInt(point.inflowsMinor) - sum(received);
    if (otherPaid < 0n || otherReceived < 0n) refuse("RUN_POINT_MISMATCH", point.date);
    let order = 0;
    const add = (id: string, amount: bigint, rest: Pick<z.infer<typeof Event>, "kind" | "state" | "restriction" | "instrument">) => { events.push({ id, date: point.date, order: ++order, amountMinor: amount.toString(), sourceRef: `run:${sha256}`, ...rest }); };
    const ordinary = { restriction: "unrestricted", instrument: "operating" } as const;
    for (const e of paid) add(`event:${e.id}`, -BigInt(e.amountMinor), { kind: "payment", state: "due", ...ordinary });
    if (otherPaid > 0n) add(`payments:${point.date}`, otherPaid, { kind: "payment", state: "due", ...ordinary });
    for (const e of received) { const { eventId: _id, ...as } = known.get(e.id) ?? refuse("RECEIPT_NOT_CLASSIFIED", e.id); add(`event:${e.id}`, BigInt(e.amountMinor), { kind: "receipt", ...as }); }
    if (otherReceived > 0n) add(`receipts:${point.date}`, otherReceived, { kind: "receipt", state: "scheduled", ...ordinary });
  }
  return events;
}
const counted = (event: z.infer<typeof Event>) => BigInt(entry(event, event.date, addDays(event.date, 1)).cashDeltaMinor);

/** The calculation's input from two approved cash results of one scenario: a dated schedule and the plan it must agree with. */
export function gapConfig(request: GapRequest, dated: Run, plan: Run): GapConfig {
  const { start } = request, end = addDays(start, GAP_DAYS);
  for (const { artifact } of [dated, plan]) if (start < artifact.input.startDate || end > artifact.result.endExclusive) refuse("RUN_DOES_NOT_COVER_WINDOW", artifact.runId);
  const source = ({ artifact, sha256, scenarioId }: Run) => ({ projectId: artifact.scope.projectId, entityId: request.entityId, scenarioId, cutoff: request.cutoff, currency: artifact.input.currency, minorDigits: artifact.input.minorDigits, runId: artifact.runId, artifactSha256: sha256 });
  const events = dayEvents(dated, request.datedReceipts), planned = dayEvents(plan, request.planReceipts);
  const opening = events.filter(e => e.date < start).reduce((sum, e) => sum + counted(e), BigInt(dated.artifact.input.openingCashMinor) - BigInt(request.restrictedOpeningMinor));
  if (opening < 0n) refuse("NEGATIVE_AMOUNT", "openingSpendableMinor");
  const monthlySlices = [];
  for (let from = start; from < end;) {
    const next = nextMonth(from), until = next < end ? next : end, deltas = planned.filter(e => e.date >= from && e.date < until).map(counted);
    const total = (sign: 1n | -1n) => deltas.reduce((sum, d) => d * sign > 0n ? sum + d * sign : sum, 0n).toString();
    monthlySlices.push({ start: from, endExclusive: until, receiptsMinor: total(1n), paymentsMinor: total(-1n) });
    from = until;
  }
  return { datedSource: source(dated), monthlySource: source(plan), start, openingSpendableMinor: opening.toString(), reserveMinor: request.reserveMinor,
    events: events.filter(e => e.date >= start && e.date < end), monthlySlices, contributionScenarios: request.contributions };
}
