import { z } from "zod";
import { bytesDigest, canonical, immutable } from "@gefi/schemas/domain/common";

const date = z.iso.date(); const sha = z.string().regex(/^[a-f0-9]{64}$/);
const fraction = z.object({ numerator: z.string().regex(/^-?\d+$/), denominator: z.string().regex(/^[1-9]\d*$/) }).strict();
const nativeContract = z.object({ contractId: z.string(), multiplier: z.string(), expiryDate: date, exitBeforeDate: date,
  deliveryStart: date, deliveryEnd: date, sourcePointer: z.string(), settlementType: z.null(),
  lastEligibleExitSession: z.null(), deliveryRestriction: z.null() }).strict();
const extraTerms = z.object({ contractId: z.string(), settlementType: z.enum(["cash", "physical"]).nullable(),
  lastEligibleExitSession: date.nullable(), deliveryRestriction: z.string().max(500).nullable() }).strict();
const instrument = z.object({ id: z.string(), revision: z.string(), sourceId: z.string(), publishedOn: date,
  observedOn: date, validThrough: date, contracts: z.array(extraTerms) }).strict();
const window = z.object({ id: z.string(), publishedOn: date, startDate: date, endDate: date,
  authority: z.literal("fixture_only_not_verified_approval") }).strict();
const control = z.object({ id: z.string(), episodeId: z.string(), asOfDate: date, proposedRollDate: date,
  instrumentRecord: instrument, rollWindow: window, expected: z.object({ freshness: z.string(), window: z.string(), dateChecks: z.string() }).strict() }).strict();
const curve = z.object({ spreadPerUnit: fraction, priceSlopePerCalendarYear: fraction,
  logCarry: z.object({ status: z.enum(["available", "unavailable"]), value: z.number().nullable(), reason: z.string().nullable() }).strict() }).strict();
const ledgerView = z.object({ modelVersion: z.literal("futures-calendar-marks-1.0.0"), configurationSha256: sha,
  entryDate: date, exitDate: date, entryCurve: curve, exitCurve: curve,
  summary: z.object({ exactGrossMajor: fraction, exactCostsMajor: fraction, exactNetMajor: fraction }).loose(),
  legs: z.array(z.object({ contractId: z.string(), quantity: z.number().int(), underlyingUnits: fraction, grossPnlMajor: fraction }).strict()).length(2) }).strict();
const record = z.object({ id: z.string(), sourceKind: z.enum(["example", "fixture"]), sourcePointer: z.string(), currency: z.string(), underlyingUnit: z.string(),
  entryDate: date, exitDate: date, plannedRollDate: date.nullable(), contracts: z.array(nativeContract).min(2).max(3),
  retainedStatus: z.string(), reason: z.string().nullable(), completedNetMajor: fraction.nullable(), completedGrossMajor: fraction.nullable(),
  completedCostsMajor: fraction.nullable(), openContracts: z.record(z.string(), z.number().int()).nullable(),
  knownCostsThroughBlockMajor: fraction.nullable(), ledgerViews: z.array(ledgerView) }).strict();
const source = z.object({ revision: z.string().regex(/^[a-f0-9]{40}$/), path: z.string(), sha256: sha }).strict();
const payload = z.object({ schema: z.literal("gefi.web.calendar-contracts.v1"), sources: z.object({ example: source, protocol: source, fixture: source, report: source }).strict(),
  producerVersion: z.literal("futures-calendar-marks-1.0.0"), attributionVersion: z.literal("calendar-spread-attribution-1.0.0"),
  study: z.object({ experimentId: z.literal("GF-M63-SYN-ROLL"), status: z.literal("passed"),
    registration: z.literal("c7bbb238b558c3f6395b82cfa93fbe20cdc46e75"), empiricalStatus: z.literal("not_run"),
    admission: z.literal("not_admitted"), descriptive: z.record(z.string(), z.unknown()), rule: z.record(z.string(), z.unknown()) }).strict(),
  records: z.array(record).length(9), controls: z.object({ schema: z.literal("gefi.gfm63.contract-reader-controls.v1"), scope: z.string(), datePolicy: z.string(),
    binding: z.object({ recordId: z.literal("held-contract-sizes"), producerVersion: z.literal("futures-calendar-marks-1.0.0"),
      reportSha256: z.literal("647d4e20ca63c283994386be18ceb0f0a4ac747717f8dd5fa61799c031efdf1c") }).strict(),
    cases: z.array(control).length(9) }).strict() }).strict();
export type CalendarArchive = z.infer<typeof payload>;
export type CalendarRecord = z.infer<typeof record>;
export type CalendarControl = z.infer<typeof control>;
export type CalendarRead = { state: "available"; archive: CalendarArchive } | { state: "unavailable"; reason: string };
export const CALENDAR_EXTRACT_SHA256 = "f084cc0b5db132d0a0733939d195b8b9acee64f25b0ec8997483cab678a3fd87";

export async function readCalendarArchive(value: unknown): Promise<CalendarRead> {
  try {
    const body = z.object({ payload, payloadSha256: sha }).strict().parse(value);
    if (body.payloadSha256 !== CALENDAR_EXTRACT_SHA256 || await bytesDigest(new TextEncoder().encode(canonical(body.payload))) !== CALENDAR_EXTRACT_SHA256)
      return { state: "unavailable", reason: "The contract archive does not match the pinned #723/#812 bytes." };
    return { state: "available", archive: immutable(body.payload) };
  } catch { return { state: "unavailable", reason: "Required contract evidence or its supported source/version identity is missing." }; }
}

/** Latest calendar date allowed by an exclusive date-only cutoff; never an inferred exchange session. */
export function lastCalendarExit(cutoff: string) {
  date.parse(cutoff); const day = new Date(cutoff + "T00:00:00Z"); day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}
export const calendarExact = (v: { numerator: string; denominator: string }) => v.denominator === "1" ? v.numerator : `${v.numerator}/${v.denominator}`;

/** Supplemental metadata review. It cannot approve a trade or alter the archived study outcome. */
export function reviewCalendarContract(rawRecord: unknown, asOfDate: string, proposedRollDate: string, rawControl: unknown = null) {
  try {
    const r = record.parse(rawRecord); date.parse(asOfDate); date.parse(proposedRollDate);
    const c = rawControl === null ? null : control.parse(rawControl);
    if (c && c.episodeId !== r.id) throw new Error("The synthetic metadata control belongs to a different retained episode.");
    const m = c?.instrumentRecord ?? null; const w = c?.rollWindow ?? null;
    if (m && (m.observedOn > m.publishedOn || m.validThrough < m.observedOn || new Set(m.contracts.map((x) => x.contractId)).size !== m.contracts.length
      || m.contracts.length !== r.contracts.length || m.contracts.some((x) => !r.contracts.some((v) => v.contractId === x.contractId))))
      throw new Error("The instrument revision, dates or contract identities are contradictory.");
    if (w && w.startDate > w.endDate) throw new Error("The declared roll window has reversed endpoints.");
    const freshness = !m ? "unavailable_not_supplied" : m.publishedOn > asOfDate ? "not_public_as_of" : asOfDate > m.validThrough ? "stale" : "current";
    const publishedMetadata = m && m.publishedOn <= asOfDate ? m : null;
    const declaredWindow = w && w.publishedOn <= asOfDate ? w : null;
    const windowStatus = !declaredWindow ? "unavailable_not_supplied" : proposedRollDate < declaredWindow.startDate || proposedRollDate > declaredWindow.endDate ? "outside_declared_window" : "inside_declared_window";
    const dateChecks = r.contracts.every((x) => proposedRollDate < x.exitBeforeDate) ? "within_native_cutoffs" : "at_or_after_native_cutoff";
    const contracts = r.contracts.map((v) => {
      const terms = publishedMetadata?.contracts.find((x) => x.contractId === v.contractId) ?? null;
      if (terms?.lastEligibleExitSession && terms.lastEligibleExitSession >= v.exitBeforeDate)
        throw new Error("A declared last exit session conflicts with the retained exclusive exit cutoff.");
      return { ...v, lastAllowedCalendarExit: lastCalendarExit(v.exitBeforeDate),
        supplementalTerms: terms, termsState: !terms ? "unavailable_not_supplied" : freshness === "stale" ? "historical_stale" : "synthetic_control_only",
        proposedDateCheck: proposedRollDate < v.exitBeforeDate ? "before_exclusive_cutoff" : "blocked_exclusive_cutoff",
        lastSessionCheck: !terms?.lastEligibleExitSession ? "unavailable" : proposedRollDate <= terms.lastEligibleExitSession ? "within_declared_session_bound" : "after_declared_last_session" };
    });
    return { state: "available" as const, record: immutable(r), asOfDate, proposedRollDate, freshness, windowStatus, dateChecks,
      instrumentRecord: publishedMetadata ? { id: publishedMetadata.id, revision: publishedMetadata.revision, sourceId: publishedMetadata.sourceId,
        observedOn: publishedMetadata.observedOn, publishedOn: publishedMetadata.publishedOn, validThrough: publishedMetadata.validThrough } : null,
      declaredWindow, contracts, authority: "unavailable_no_verified_approval" as const,
      execution: "unavailable_retained_research_only" as const,
      reviewState: freshness === "stale" || windowStatus === "outside_declared_window" || dateChecks === "at_or_after_native_cutoff"
        || contracts.some((v) => v.lastSessionCheck === "after_declared_last_session")
        ? "blocked_reporting_checks" : "unavailable_authority_and_source_qualification" };
  } catch (error) {
    return { state: "unavailable" as const, reason: error instanceof z.ZodError ? "Select a retained case and valid ISO dates; required contract metadata or version is missing or invalid."
      : error instanceof Error ? error.message : "Contract review unavailable." };
  }
}
export function calendarContractView(a: CalendarArchive, id: string, asOf: string, proposed: string, controlId = "none") {
  const r = a.records.find((x) => x.id === id);
  const c = controlId === "none" ? null : a.controls.cases.find((x) => x.id === controlId);
  if (controlId !== "none" && !c) return { state: "unavailable" as const, reason: "The selected metadata control is absent from this archive." };
  return reviewCalendarContract(r, asOf, proposed, c);
}
export function calendarSource(a: CalendarArchive, kind: keyof CalendarArchive["sources"]) {
  const s = a.sources[kind]; return `https://github.com/GenerativeFinance/gefi/blob/${s.revision}/${s.path}`;
}
