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
const costs = z.object({entryCrossingMajor:fraction,exitCrossingMajor:fraction,feesMajor:fraction,slippageMajor:fraction,marginFundingMajor:fraction,rollCostMajor:fraction}).strict();
const priceText=z.string().regex(/^-?\d+(\.\d+)?$/);
const marks = z.array(z.object({date,eventAt:z.iso.datetime(),quotes:z.array(z.object({contractId:z.string(),bid:priceText,ask:priceText,
  bidSize:z.number().int(),askSize:z.number().int(),sourceId:z.string(),availableAt:z.iso.datetime()}).strict())}).strict());
const ledgerView = z.object({ modelVersion: z.literal("futures-calendar-marks-1.0.0"), configurationSha256: sha,
  currency:z.string(),underlyingUnit:z.string(),minorDigits:z.number().int().nonnegative(),dayCount:z.literal("ACT/365F"),costs,
  entryDate: date, exitDate: date, entryCurve: curve, exitCurve: curve,
  summary: z.object({ exactGrossMajor: fraction, exactCostsMajor: fraction, exactNetMajor: fraction }).loose(),
  legs: z.array(z.object({ contractId: z.string(), quantity: z.number().int(), underlyingUnits: fraction, grossPnlMajor: fraction }).strict()).length(2) }).strict();
const record = z.object({ id: z.string(), sourceKind: z.enum(["example", "fixture"]), sourcePointer: z.string(), currency: z.string(), underlyingUnit: z.string(),
  entryDate: date, exitDate: date, plannedRollDate: date.nullable(), contracts: z.array(nativeContract).min(2).max(3),
  retainedStatus: z.string(), reason: z.string().nullable(), completedNetMajor: fraction.nullable(), completedGrossMajor: fraction.nullable(),
  completedCostsMajor: fraction.nullable(), openContracts: z.record(z.string(), z.number().int()).nullable(),
  knownCostsThroughBlockMajor: fraction.nullable(), ledgerViews: z.array(ledgerView),
  financialEvidence:z.object({minorDigits:z.number().int().nonnegative(),costs:costs.nullable(),marks,
    attribution:z.object({grossMajor:fraction,costsMajor:fraction,netMajor:fraction,costScope:z.literal("crossing_and_fees_only")}).strict().nullable()}).strict() }).strict();
const source = z.object({ revision: z.string().regex(/^[a-f0-9]{40}$/), path: z.string(), sha256: sha }).strict();
const payload = z.object({ schema: z.literal("gefi.web.calendar-contracts.v2"), sources: z.object({ example: source, protocol: source, fixture: source, report: source }).strict(),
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
export const CALENDAR_EXTRACT_SHA256 = "c2bfa0d9582d40da9260a623f62d0010d530627c0afe81c11c42846d1864339d";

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

type Rational = z.infer<typeof fraction>;
const add = (a:Rational,b:Rational):Rational=>({numerator:(BigInt(a.numerator)*BigInt(b.denominator)+BigInt(b.numerator)*BigInt(a.denominator)).toString(),denominator:(BigInt(a.denominator)*BigInt(b.denominator)).toString()});
const equal = (a:Rational,b:Rational)=>BigInt(a.numerator)*BigInt(b.denominator)===BigInt(b.numerator)*BigInt(a.denominator);
const sum = (rows:Rational[])=>rows.reduce(add,{numerator:"0",denominator:"1"});
const subtract = (a:Rational,b:Rational)=>add(a,{...b,numerator:(-BigInt(b.numerator)).toString()});
const decimalRatio=(s:string):Rational=>{const [whole,decimal=""]=s.split(".");return {numerator:whole+decimal,denominator:"1"+"0".repeat(decimal.length)};};

/** Exact retained-cost readback, not a strategy replay or another financial producer. */
export function calendarFinancialReadback(rawRecord:unknown){
  try{
    const r=record.parse(rawRecord),f=r.financialEvidence;
    if(!f.costs || !r.completedGrossMajor || !r.completedCostsMajor || !r.completedNetMajor)
      return {state:"unavailable" as const,reason:"A completed cost/net result is not retained for this excluded or blocked case.",knownCostsThroughBlockMajor:r.knownCostsThroughBlockMajor};
    if(Object.values(f.costs).some(v=>BigInt(v.numerator)<0n))throw new Error("A retained cost is negative.");
    if(!equal(sum(Object.values(f.costs)),r.completedCostsMajor) || !equal(subtract(r.completedGrossMajor,r.completedCostsMajor),r.completedNetMajor))
      throw new Error("Retained gross, six cost lines and net do not reconcile.");
    for(const l of r.ledgerViews){
      if(l.currency!==r.currency || l.underlyingUnit!==r.underlyingUnit || l.minorDigits!==f.minorDigits)throw new Error("Ledger currency, underlying units or minor digits differ.");
      for(const c of [l.entryCurve,l.exitCurve])if(c.logCarry.status==="unavailable" ? c.logCarry.value!==null || !c.logCarry.reason : c.logCarry.value===null || c.logCarry.reason!==null)
        throw new Error("Log carry availability and its retained value/reason disagree.");
      if(f.marks.length)for(const [day,c] of [[l.entryDate,l.entryCurve],[l.exitDate,l.exitCurve]] as const){
        const mark=f.marks.find(m=>m.date===day);
        const quotes=l.legs.map(leg=>mark?.quotes.find(q=>q.contractId===leg.contractId));
        if(quotes.some(q=>!q))throw new Error("A signed contract mark is missing at a retained ledger boundary.");
        if(quotes.some(q=>BigInt(add(decimalRatio(q!.bid),decimalRatio(q!.ask)).numerator)<=0n) && c.logCarry.status!=="unavailable")
          throw new Error("Nonpositive retained marks cannot become available log carry.");
      }
      if(!equal(sum(Object.values(l.costs)),l.summary.exactCostsMajor) || !equal(sum(l.legs.map(x=>x.grossPnlMajor)),l.summary.exactGrossMajor)
        || !equal(subtract(l.summary.exactGrossMajor,l.summary.exactCostsMajor),l.summary.exactNetMajor))throw new Error("A retained ledger does not reconcile.");
    }
    for(const key of Object.keys(f.costs) as (keyof typeof f.costs)[])
      if(!equal(sum(r.ledgerViews.map(l=>l.costs[key])),f.costs[key]))throw new Error("Ledger fees or financing differ from the whole-case cost scope.");
    if(!equal(sum(r.ledgerViews.map(l=>l.summary.exactGrossMajor)),r.completedGrossMajor)
      || !equal(sum(r.ledgerViews.map(l=>l.summary.exactNetMajor)),r.completedNetMajor))throw new Error("Segment P&L differs from the completed strategy.");
    if(f.attribution && (!equal(f.attribution.grossMajor,r.completedGrossMajor)
      || !equal(subtract(f.attribution.grossMajor,f.attribution.costsMajor),f.attribution.netMajor)
      || !equal(f.attribution.costsMajor,sum([f.costs.entryCrossingMajor,f.costs.exitCrossingMajor,f.costs.rollCostMajor,f.costs.feesMajor]))
      || !equal(subtract(f.attribution.netMajor,r.completedNetMajor),sum([f.costs.slippageMajor,f.costs.marginFundingMajor]))))
      throw new Error("The narrower attribution cost scope is inconsistent with strategy costs.");
    return {state:"available" as const,recordId:r.id,units:{money:`${r.currency}_major`,price:`${r.currency}_per_${r.underlyingUnit}`,
      spread:`${r.currency}_per_${r.underlyingUnit}`,slope:`${r.currency}_per_${r.underlyingUnit}_per_calendar_year`,multiplier:`${r.underlyingUnit}_per_contract`},
      minorDigits:f.minorDigits,grossMajor:r.completedGrossMajor,costs:f.costs,totalCostsMajor:r.completedCostsMajor,netMajor:r.completedNetMajor,
      marks:f.marks,ledgers:r.ledgerViews,attribution:f.attribution,
      financingScope:"explicit_total_scenario_amount_not_a_rate_or_funding_feasibility" as const};
  }catch(e){return {state:"unavailable" as const,reason:e instanceof z.ZodError?"Required cost, mark, unit or version evidence is missing.":e instanceof Error?e.message:"Financial readback unavailable."};}
}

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
    return { state: "available" as const, record: immutable(r), financial:calendarFinancialReadback(r), asOfDate, proposedRollDate, freshness, windowStatus, dateChecks,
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
