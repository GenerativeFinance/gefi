import { z } from "zod";
import { bytesDigest, canonical, immutable } from "@gefi/schemas/domain/common";

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const fraction = z.object({numerator:z.string().regex(/^-?\d+$/),denominator:z.string().regex(/^[1-9]\d*$/)}).strict();
const number = z.object({exact:fraction,value:z.number()}).strict();
const side = z.enum(["bid","ask"]);
const policy = z.enum(["touch","through"]);
const event = z.object({seq:z.number().int(),time:z.string(),price:z.string(),type:z.enum(["mid","trade"]),
  side:z.enum(["buy","sell"]).optional(),quantity:z.number().int().positive().optional()}).strict();
const input = z.object({instrumentId:z.string(),tickSize:z.string(),quoteSize:z.number().int().positive(),inventoryLimit:z.number().int().nonnegative().optional(),
  riskAversion:z.string(),volatility:z.string(),liquidityK:z.string(),horizonSeconds:z.string(),markoutSeconds:z.string(),initialCash:z.string(),initialInventory:z.number().int(),
  requestedAssurance:z.literal("none"),events:z.array(event),variants:z.array(z.object({id:policy,fillPolicy:policy,cancelLatencySeconds:z.string()}).strict())}).strict();
const fill = z.object({quoteId:z.string(),eventSeq:z.number().int(),time:number,side,price:number,quantity:z.number().int().positive(),midAtFill:number}).strict();
const quoteState = z.enum(["filled","cancelled","unfilled_at_end","suppressed_inventory_limit","rejected_invalid_price","rejected_self_cross"]);
const quote = z.object({id:z.string(),side,price:number,size:z.number().int().positive(),unfilled:z.number().int().nonnegative(),postedAt:number,
  reservationPrice:z.number(),optimalSpread:z.number(),state:quoteState,endedAt:number.nullable()}).strict();
const observed = z.object({id:policy,cancelLatencySeconds:number,fillPolicy:policy,finalCash:number,finalInventory:z.number().int(),finalMid:number,
  cashConservationResidual:number,inventoryConservationResidual:z.number().int(),pnl:z.object({total:number,spreadCapture:number,inventory:number,
    adverseSelectionCost:number,markoutsUnavailable:z.number().int().nonnegative()}).strict(),fillRate:number.nullable(),
  tail:z.object({maxAbsInventory:z.number().int(),maxMarkToMidDrawdown:number}).strict(),fills:z.array(fill),quotes:z.array(quote),
  quoteStateCounts:z.object({filled:z.number().int(),cancelled:z.number().int(),unfilled_at_end:z.number().int(),suppressed_inventory_limit:z.number().int(),
    rejected_invalid_price:z.number().int(),rejected_self_cross:z.number().int()}).strict()}).strict();
const trade = z.object({eventSeq:z.number().int(),received:z.number().int(),filled:z.number().int(),unfilled:z.number().int(),outcome:z.string(),quotesExpiredBeforeTrade:z.array(z.string())}).strict();
const error = z.object({code:z.enum(["INITIAL_INVENTORY_LIMIT","INPUT_FIELDS"]),field:z.string(),phase:z.literal("before_event_replay"),eventTime:z.null()}).strict();
const record = z.object({id:z.string(),kind:z.enum(["archive","control"]),caseId:z.string(),variant:policy,sourceKind:z.enum(["report","controls"]),sourcePointer:z.string(),
  status:z.enum(["simulated","configuration_refused"]),input,configurationSha256:sha,observed:observed.nullable(),tradeOutcomes:z.array(trade).nullable(),error:error.nullable()}).strict();
const source = z.object({revision:z.string().regex(/^[a-f0-9]{40}$/),path:z.string(),sha256:sha}).strict();
const payload = z.object({schema:z.literal("gefi.web.market-making-receipt.v1"),sources:z.object({protocol:source,report:source,declaration:source,fixture:source,controls:source}).strict(),
  producerVersion:z.literal("avellaneda-stoikov-replay-1.0.0"),units:z.object({position:z.literal("instrument_units"),time:z.literal("seconds"),
    price:z.literal("synthetic_currency_per_instrument_unit"),money:z.literal("synthetic_currency_units")}).strict(),
  study:z.object({studyId:z.literal("GF-M65-PAPER-QUOTING-V1"),attemptId:z.literal("paired-quote-fixtures-001"),registrationCommit:z.literal("232fbc64ce98761bc9dbce3b092e82ac043b1d7a"),
    status:z.literal("passed"),empiricalStatus:z.literal("not_run"),measured:z.record(z.string(),z.number()),unmeasured:z.array(z.string()),outputSha256ByCase:z.record(z.string(),sha)}).strict(),
  fixture:z.object({schema:z.literal("gefi.gfm65.inventory-reader-fixtures.v1"),scope:z.string(),producerVersion:z.literal("avellaneda-stoikov-replay-1.0.0"),
    positionUnit:z.string(),timeUnit:z.string(),priceUnit:z.string(),moneyUnit:z.string(),comparison:z.string(),baseInput:input,
    cases:z.array(z.object({id:z.string(),overrides:z.record(z.string(),z.unknown()),remove:z.array(z.string()),expected:z.record(z.string(),z.unknown())}).strict()).length(4)}).strict(),
  records:z.array(record).length(14)}).strict();
export type MakingArchive = z.infer<typeof payload>;
export type MakingRecord = z.infer<typeof record>;
export type MakingRead = {state:"available";archive:MakingArchive}|{state:"unavailable";reason:string};
export const MAKING_PAYLOAD_SHA256 = "180819b236b2f906255d9f244530c5696bf98b4b3d51296039232f7af9979ef2";

export async function readMakingArchive(value:unknown):Promise<MakingRead>{
  try {
    const parsed=z.object({payload,payloadSha256:sha}).strict().parse(value);
    if(parsed.payloadSha256!==MAKING_PAYLOAD_SHA256 || await bytesDigest(new TextEncoder().encode(canonical(parsed.payload)))!==MAKING_PAYLOAD_SHA256)
      throw new Error("The receipt projection differs from the pinned source bytes.");
    for(const r of parsed.payload.records){
      if(await bytesDigest(new TextEncoder().encode(canonical(r.input)))!==r.configurationSha256)throw new Error("Configuration identity mismatch.");
      if(r.status==="configuration_refused" ? r.observed!==null || r.error===null : r.observed===null || r.error!==null || r.input.inventoryLimit===undefined
        || r.observed.id!==r.variant || r.observed.fillPolicy!==r.variant)throw new Error("The refusal or simulation identity is inconsistent.");
    }
    return {state:"available",archive:immutable(parsed.payload)};
  }catch(e){return {state:"unavailable",reason:e instanceof z.ZodError?"Required quote/fill evidence or its model, units, time or configuration identity is missing.":e instanceof Error?e.message:"Receipt evidence unavailable."};}
}

type Ratio = {numerator:string;denominator:string};
const pair = (f:Ratio) => [BigInt(f.numerator),BigInt(f.denominator)] as const;
const same = (a:Ratio,b:Ratio) => {const [n,d]=pair(a);const [m,e]=pair(b);return n*e===m*d;};
function clock(s:string):Ratio {if(!/^-?\d+(\.\d+)?$/.test(s))throw new Error("Invalid exact clock.");const [a,b=""]=s.split(".");return {numerator:a+(b||""),denominator:"1"+"0".repeat(b.length)};}
/** Exact finite decimal or rational display; no monetary/clock conversion through Number. */
export function makingExact(f:Ratio){const [n,d]=pair(f);let r=(n<0n?-n:n)%d;const whole=(n<0n?-n:n)/d;let decimals="";
  for(let i=0;r!==0n&&i<12;i++){r*=10n;decimals+=(r/d).toString();r%=d;}
  if(r!==0n)return `${n}/${d}`;
  return `${n<0n?"-":""}${whole}${decimals?"."+decimals:""}`;
}
const refused = (s:string) => s==="suppressed_inventory_limit"||s==="rejected_invalid_price"||s==="rejected_self_cross";

/** A retained model-specific read projection. This never creates or authorizes a shared run receipt. */
export function makingReceiptView(a:MakingArchive,id:string){
  const r=a.records.find(r=>r.id===id);
  if(!r)return {state:"unavailable" as const,reason:"The selected result is absent. Choose a retained receipt; no empty result is substituted."};
  if(r.status==="configuration_refused")return {state:"configuration_refused" as const,record:r,refusal:r.error!,eventTime:null,
    fillAvailability:"unavailable_no_simulation" as const};
  const v=r.observed!;
  try{
    const rows=v.quotes.map((q,index)=>{
      const events=r.input.events.filter(e=>same(clock(e.time),q.postedAt.exact));
      if(events.length!==1)throw new Error("Quote decision cannot be uniquely bound to an input event clock.");
      const e=events[0];
      const priorFills=v.fills.filter(f=>f.eventSeq<=e.seq);
      const inventory=r.input.initialInventory+priorFills.reduce((n,f)=>n+(f.side==="bid"?f.quantity:-f.quantity),0);
      const previous=v.quotes.slice(0,index).filter(x=>x.side===q.side).at(-1)??null;
      const filledNow=priorFills.some(f=>f.eventSeq===e.seq);
      return {...q,eventSeq:e.seq,decisionTime:q.postedAt.exact,refusalTime:refused(q.state)?q.endedAt?.exact??null:null,
        classification:refused(q.state)?"quote_policy_refusal":"posted_quote",inventoryAtDecision:inventory,inventoryLimit:r.input.inventoryLimit!,
        trigger:filledNow?"inventory_event_refresh":e.type==="mid"?"market_event_refresh":"event_refresh",
        previousProposal:previous?{id:previous.id,price:previous.price.exact}:null,
        changedPrice:previous?!same(q.price.exact,previous.price.exact):false};
    });
    const trades=r.input.events.filter(e=>e.type==="trade").map(e=>{
      const archived=r.tradeOutcomes?.find(t=>t.eventSeq===e.seq)??null;
      const filled=v.fills.filter(f=>f.eventSeq===e.seq).reduce((n,f)=>n+f.quantity,0);
      if(archived && (archived.received!==e.quantity||archived.filled!==filled))throw new Error("Trade quantity differs from the retained fill ledger.");
      return {eventSeq:e.seq,time:clock(e.time),received:e.quantity!,filled,unfilled:e.quantity!-filled,
        classification:filled===0?"no_fill_under_declared_policy":filled<e.quantity!?"partial_fill":"filled",
        reason:archived?.outcome??"reason_unavailable_in_native_output",reasonSource:archived?"archived_independent_audit":"not_recorded",
        quotesExpiredBeforeTrade:archived?.quotesExpiredBeforeTrade??null};
    });
    return {state:"simulated" as const,record:r,inventoryLimit:r.input.inventoryLimit!,units:a.units,quotes:rows,trades,
      policyRefusalCount:rows.filter(q=>q.classification==="quote_policy_refusal").length,
      noFillCount:trades.filter(t=>t.classification==="no_fill_under_declared_policy").length,
      execution:"unavailable_retained_paper_evidence_only" as const};
  }catch(e){return {state:"unavailable" as const,reason:e instanceof Error?e.message:"Quote decision context unavailable."};}
}
export function makingSource(a:MakingArchive,kind:keyof MakingArchive["sources"]){const s=a.sources[kind];return `https://github.com/GenerativeFinance/gefi/blob/${s.revision}/${s.path}`;}
