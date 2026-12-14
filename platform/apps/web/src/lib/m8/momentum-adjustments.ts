import { canonical } from "@gefi/schemas/domain/common";
import { z } from "zod";
const fraction=z.object({numerator:z.string().regex(/^-?[0-9]+$/),denominator:z.string().regex(/^[1-9][0-9]*$/)});
const date=z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
const action=z.object({securityId:z.string(),sourceId:z.string(),exDate:date,splitRatio:z.string(),
  sourceRecord:z.object({recordId:z.string(),publishedAt:z.string(),availableAt:z.string(),auditIncluded:z.boolean()}).nullable()});
const price=z.object({date,close:z.string(),sourceRecordIds:z.array(z.string())});
const row=z.object({id:z.string(),rawStart:price.nullable(),rawEnd:price.nullable(),recordedReturn:fraction.nullable(),
  pricePosition:z.number().int().positive().nullable(),combinedPosition:z.number().int().positive().nullable(),
  excludedReasons:z.array(z.string()),delistDate:date.nullable(),
  delistingNotice:z.object({recordId:z.string(),publishedAt:z.string(),availableAt:z.string(),effectiveDate:date}).nullable(),
  terminal:z.object({entryAdjustedPrice:z.string(),exitAdjustedPrice:z.string(),entryDate:date,exitDate:date,
    availableAt:z.string(),terminalDelisting:z.literal(true)}).nullable()});
const recordSchema=z.object({id:z.string(),kind:z.enum(["study","missing-split-reference"]),label:z.string(),
  attempt:z.number().int(),outcome:z.enum(["passed","failed"]),arm:z.string(),sourceRevision:z.string(),
  source:z.object({path:z.string(),sha256:z.string(),bytes:z.number()}),originId:z.string(),cutoff:z.string(),
  asOfDate:date,modelVersion:z.literal("momentum-screener-1.0.0"),adapterVersion:z.string().nullable(),
  configurationSha256:z.string(),screenSha256:z.string(),adjustmentSnapshotSha256:z.string(),adjustmentTraceSha256:z.string(),
  projectionSha256:z.string(),adjustments:z.array(action).nullable(),knownMissingAdjustmentIds:z.array(z.string()),
  window:z.object({start:date,endInclusive:date,lookbackDays:z.number(),skipDays:z.number()}),
  rankings:z.object({priceOnly:z.array(z.string()),surpriseOnly:z.array(z.string()),combined:z.array(z.string())}),
  rows:z.array(row)});
export type MomentumRecord=z.infer<typeof recordSchema>;
export type MomentumCatalog={records:MomentumRecord[]};
export async function momentumSha(value:unknown){
  const zero=(x:unknown):unknown=>typeof x==="number"&&Object.is(x,-0)?0:Array.isArray(x)?x.map(zero):
    x&&typeof x==="object"?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,zero(v)])):x;
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(zero(value))))),
    n=>n.toString(16).padStart(2,"0")).join("");
}
export function momentumProjection(record:MomentumRecord){
  const {adjustments,projectionSha256,...rest}=record;void adjustments;void projectionSha256;return rest;
}
type Q={n:bigint;d:bigint};
const reduce=(n:bigint,d:bigint):Q=>{
  if(d===0n)throw new Error("Zero rational denominator");if(d<0n){n=-n;d=-d;}
  let a=n<0n?-n:n,b=d;while(b){const next=a%b;a=b;b=next;}
  return {n:n/(a||1n),d:d/(a||1n)};
};
const mul=(a:Q,b:Q)=>reduce(a.n*b.n,a.d*b.d);
const div=(a:Q,b:Q)=>reduce(a.n*b.d,a.d*b.n);
const text=(q:Q)=>q.n+"/"+q.d;
export function momentumDecimal(value:string):Q{
  if(!/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value))throw new Error("Invalid exact decimal");
  const [whole,tail=""]=value.split(".");const sign=value.startsWith("-")?-1n:1n;
  return reduce(BigInt(whole.replace("-","")+tail)*sign,10n**BigInt(tail.length));
}
/** Deterministic readback reconciliation only; no signal, percentile or rank calculation. */
export function momentumPriceTrace(rawStart:{date:string;close:string},rawEnd:{date:string;close:string},
  adjustments:{securityId:string;sourceId:string;exDate:string;splitRatio:string}[],id:string,asOf:string){
  const applicable=adjustments.filter(a=>a.securityId===id&&a.exDate<=asOf);
  const factor=(when:string)=>applicable.filter(a=>when<a.exDate).reduce((q,a)=>{
    const r=momentumDecimal(a.splitRatio);if(r.n<=0n)throw new Error("Split ratio must be positive");return mul(q,r);
  },{n:1n,d:1n});
  const sf=factor(rawStart.date),ef=factor(rawEnd.date),start=div(momentumDecimal(rawStart.close),sf),end=div(momentumDecimal(rawEnd.close),ef);
  if(start.n<=0n||end.n<=0n)throw new Error("Boundary price must be positive");
  const r=div(end,start);
  return {rawStart:rawStart.close,rawEnd:rawEnd.close,startFactor:text(sf),endFactor:text(ef),
    adjustedStart:text(start),adjustedEnd:text(end),return:text(reduce(r.n-r.d,r.d)),
    applicableActions:applicable.map(a=>({sourceId:a.sourceId,effectiveDate:a.exDate,splitRatio:a.splitRatio})),
    futureActions:adjustments.filter(a=>a.securityId===id&&a.exDate>asOf).map(a=>a.sourceId)};
}
export async function momentumAdjustmentView(catalog:MomentumCatalog,id:string,supplied?:unknown){
  try{
    const expected=catalog.records.find(r=>r.id===id);
    if(!expected)throw new Error("Selected momentum result is missing.");
    const record=recordSchema.parse(supplied??expected);
    if(record.id!==expected.id||record.projectionSha256!==expected.projectionSha256||
      await momentumSha(momentumProjection(record))!==expected.projectionSha256)
      throw new Error("The selected report, origin, ranking or configuration identity differs from the retained result.");
    if(record.adjustments!==null&&await momentumSha(record.adjustments)!==expected.adjustmentTraceSha256)
      throw new Error("Adjustment records or effective dates differ from the retained adjustment snapshot. No alternate version is substituted.");
    const missing=record.adjustments===null;
    const rows=record.rows.map(r=>{
      const knownMissing=record.knownMissingAdjustmentIds.includes(r.id);
      const trace=missing||knownMissing||!r.rawStart||!r.rawEnd?null:
        momentumPriceTrace(r.rawStart,r.rawEnd,record.adjustments!,r.id,record.asOfDate);
      if(trace&&r.recordedReturn&&trace.return!==text(reduce(BigInt(r.recordedReturn.numerator),BigInt(r.recordedReturn.denominator))))
        throw new Error("Raw prices and retained split inputs do not reconcile to the exact recorded return.");
      const position=record.rankings.priceOnly.indexOf(r.id)+1;
      if(r.pricePosition!==(position||null))throw new Error("Retained price-ranking position does not match this result.");
      const terminal=r.terminal?(()=>{
        const entry=momentumDecimal(r.terminal!.entryAdjustedPrice),exit=momentumDecimal(r.terminal!.exitAdjustedPrice);
        const q=div(exit,entry);return {...r.terminal,return:text(reduce(q.n-q.d,q.d))};
      })():null;
      return {...r,trace,terminal,adjustmentQualification:missing?"unavailable_missing_adjustment_records":
        knownMissing?"unavailable_known_missing_split":!r.rawStart||!r.rawEnd?"unavailable_no_retained_price_window":"bound_to_supplied_split_snapshot_only",
        completeness:"Unavailable: no authenticated action-coverage, dividend/total-return or vendor-adjustment-version declaration is retained."};
    });
    return {status:missing||record.knownMissingAdjustmentIds.length?"incomplete" as const:"bound" as const,record,rows,
      adjustmentVersion:null,currency:null,admission:"not_admitted" as const,
      reason:missing?"Adjustment metadata unavailable. Archived ranks/returns remain historical source observations, not qualified adjusted results.":
        record.knownMissingAdjustmentIds.length?"Original reference deliberately omits a required split. Keep its recorded negative return visible and unqualified.":null};
  }catch(e){return {status:"unavailable" as const,reason:e instanceof z.ZodError?
    "Required momentum result or adjustment metadata is missing or invalid.":e instanceof Error?e.message:"Momentum trace unavailable."};}
}
