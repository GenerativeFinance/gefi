import { z } from "zod";
import { bytesDigest, canonical, immutable } from "@gefi/schemas/domain/common";

const date = z.iso.date();
const decimal = z.string().regex(/^-?\d+(?:\.\d+)?$/);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const fraction = z.object({ numerator: z.string().regex(/^-?\d+$/), denominator: z.string().regex(/^[1-9]\d*$/) }).strict();
const pointer = z.string().startsWith("/deals/");
const term = z.object({ id: z.string(), effectiveDate: date, publishedDate: date, cashPerShare: decimal, exchangeRatio: decimal, sourcePointer: pointer }).strict();
const schedule = z.object({ publishedDate: date, expectedCloseDate: date, outsideDate: date, sourcePointer: pointer }).strict();
const retained = z.object({
  modelVersion: z.literal("merger-arbitrage-spread-1.0.0"), cutoff: date, activeTermsId: z.string(),
  signalSha256: sha, configurationSha256: sha, sourceIdentityStatus: z.literal("caller_declared_not_registry_verified"),
  signalStatus: z.literal("computed_provisional"), consideration: fraction, spread: fraction, closeNet: fraction,
  failureNet: fraction, sourcePointer: pointer, quoteDate: date,
}).strict();
const deal = z.object({
  id: z.string(), caseNumber: z.number().int(), cutoff: date, terms: z.array(term).min(1), schedule: z.array(schedule).min(1),
  market: z.object({ publishedDate: date, quoteDate: date, targetPrice: decimal, acquirerPrice: decimal, sourcePointer: pointer }).strict(),
  terminal: z.object({ status: z.enum(["completed", "withdrawn"]), effectiveDate: date, publishedDate: date, settledValuePerShare: decimal, sourcePointer: pointer }).strict(),
  retained: retained.nullable(), signalUnavailable: z.string().nullable(), unscoredReason: z.string().nullable(),
}).strict();
const recordedNumber = z.object({ exact: fraction, value: z.number() }).strict();
const source = z.object({ path: z.string(), sha256: sha }).strict();
const payload = z.object({
  schema: z.literal("gefi.web.merger-timeline.v1"), studyId: z.literal("GF-M61-MERGER-AVAILABILITY-V1"),
  attemptId: z.literal("synthetic-availability-001"), registrationCommit: z.literal("f90354f8d26ea4f48c69d14dc84a2ed0e7dec3e9"),
  sourceRevision: z.literal("b80cdbbf3195b02f6cd059d795f1562417a49735"),
  producer: z.object({ version: z.literal("merger-arbitrage-spread-1.0.0") }).loose(),
  sources: z.object({ protocol: source, report: source }).strict(),
  dataClass: z.literal("public_synthetic_hand_constructed"), empiricalStatus: z.literal("not_run"),
  labelCutoff: date, status: z.literal("passed"), measured: z.record(z.string(), z.number().int()), unmeasured: z.array(z.string()),
  scenarioAssumptions: z.object({ currency: z.literal("USD"), minorDigits: z.literal(2), fixedCostPerShare: decimal,
    discountFactor: decimal, maxQuoteAgeDays: z.number(), maxTermsAgeDays: z.number() }).strict(),
  counts: z.record(z.string(), z.number().int()),
  brier: z.object({ resolvedScored: z.number().int(), suppliedForecastBrier: recordedNumber,
    walkForwardBrier: recordedNumber, fixedBaselineBrier: recordedNumber,
    fixedSensitivityBrier: z.record(z.string(), recordedNumber), cases: z.array(z.object({ dealId: z.string() }).loose()), mismatches: z.number().int() }).strict(),
  deals: z.array(deal).length(7),
}).strict();
export type MergerArchive = z.infer<typeof payload>;
export type MergerDeal = MergerArchive["deals"][number];
export type MergerRead = { state: "available"; archive: MergerArchive } | { state: "unavailable"; reason: string };

/** Only the shipped #823 extract is accepted. This is an archive integrity check, not source authentication. */
export async function readMergerTimeline(value: unknown): Promise<MergerRead> {
  try {
    const envelope = z.object({ payload, payloadSha256: sha }).strict().parse(value);
    if (envelope.payloadSha256 !== MERGER_EXTRACT_SHA256 || await bytesDigest(new TextEncoder().encode(canonical(envelope.payload))) !== MERGER_EXTRACT_SHA256)
      return { state: "unavailable", reason: "The retained timeline does not match its pinned archive digest." };
    return { state: "available", archive: immutable(envelope.payload) };
  } catch {
    return { state: "unavailable", reason: "The retained timeline is missing or has an unsupported archive identity or shape." };
  }
}
export const MERGER_EXTRACT_SHA256 = "c1270f6a37e5da3e682679938a58bff890a67843c6546d640c23177382d27cc6";

/** Publication is inclusive at date precision, as registered in #823. No valuation, replay or scoring occurs here. */
export function mergerAsOf(archive: MergerArchive, dealId: string, asOf: string) {
  if (!date.safeParse(asOf).success) return { state: "unavailable" as const, reason: "Enter a valid as-of date." };
  const selected = archive.deals.find((d) => d.id === dealId);
  if (!selected) return { state: "unavailable" as const, reason: "This synthetic case is absent from the retained archive." };
  const terms = selected.terms.filter((t) => t.publishedDate <= asOf);
  // A publication can precede effectiveness. Show it in history, but do not treat it as already effective.
  const activeTerms = terms.filter((t) => t.effectiveDate <= asOf).toSorted((a, b) => a.effectiveDate.localeCompare(b.effectiveDate)).at(-1) ?? null;
  const schedules = selected.schedule.filter((s) => s.publishedDate <= asOf).toSorted((a, b) => a.publishedDate.localeCompare(b.publishedDate));
  const terminal = selected.terminal.publishedDate <= asOf ? selected.terminal : null;
  const market = selected.market.publishedDate <= asOf ? selected.market : null;
  const result = selected.cutoff <= asOf ? selected.retained : null;
  const state = terminal?.status ?? (terms.length === 0 ? "not_announced" : schedules.length > 1 ? "delayed" : terms.length > 1 ? "repriced" : "announced");
  const events = [
    ...terms.map((t, i) => ({ id: `${selected.id}${t.sourcePointer}`, publishedDate: t.publishedDate, effectiveDate: t.effectiveDate,
      title: i === 0 ? `Announcement · terms ${t.id}` : `Terms revision ${t.id}`,
      detail: `${t.cashPerShare} USD cash + ${t.exchangeRatio} acquirer shares per target share`, sourcePointer: t.sourcePointer })),
    ...schedules.map((s, i) => ({ id: `${selected.id}${s.sourcePointer}`, publishedDate: s.publishedDate, effectiveDate: null,
      title: i === 0 ? "Initial schedule" : "Deadline extension", detail: `Expected close ${s.expectedCloseDate}; outside date ${s.outsideDate}`, sourcePointer: s.sourcePointer })),
    ...(market ? [{ id: `${selected.id}${market.sourcePointer}`, publishedDate: market.publishedDate, effectiveDate: market.quoteDate,
      title: "Recorded market observation", detail: `Target ${market.targetPrice} USD; acquirer ${market.acquirerPrice} USD; quote date shown separately`, sourcePointer: market.sourcePointer }] : []),
    ...(terminal ? [{ id: `${selected.id}${terminal.sourcePointer}`, publishedDate: terminal.publishedDate, effectiveDate: terminal.effectiveDate,
      title: `Public outcome · ${terminal.status}`, detail: `Recorded settlement value ${terminal.settledValuePerShare} USD per target share (evaluation only)`, sourcePointer: terminal.sourcePointer }] : []),
  ].toSorted((a, b) => a.publishedDate.localeCompare(b.publishedDate) || a.id.localeCompare(b.id));
  return { state: "available" as const, asOf, lifecycle: state, terms, activeTerms, schedule: schedules.at(-1) ?? null,
    terminal, market, result, events,
    resultState: selected.cutoff > asOf ? "signal_cutoff_after_view_date" : selected.signalUnavailable ?? "retained",
    // A conditional stock consideration at an old quote is not a present settlement estimate.
    considerationState: terminal ? "recorded_settlement" : "unresolved",
    retainedTermsChanged: result !== null && activeTerms !== null && result.activeTermsId !== activeTerms.id };
}

export const exactReading = (value: { numerator: string; denominator: string }) => value.denominator === "1" ? value.numerator : `${value.numerator}/${value.denominator}`;
export function mergerSource(archive: MergerArchive, kind: "protocol" | "report") {
  return `https://github.com/GenerativeFinance/gefi/blob/${archive.sourceRevision}/${archive.sources[kind].path}`;
}
