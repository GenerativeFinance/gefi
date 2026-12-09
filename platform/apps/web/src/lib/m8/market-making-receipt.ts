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

type CancellationEvidence = {
  variant:string; configurationSha256:string;
  input:{events:{seq:number;time:string;type:"mid"|"trade"}[];horizonSeconds:string;variants:{id:string;cancelLatencySeconds:string}[]};
  observed:{quotes:Pick<NonNullable<MakingRecord["observed"]>["quotes"][number],"id"|"size"|"unfilled"|"postedAt"|"state"|"endedAt">[];
    fills:Pick<NonNullable<MakingRecord["observed"]>["fills"][number],"quoteId"|"eventSeq"|"time"|"quantity">[]}|null;
};
const compareClock=(a:Ratio,b:Ratio)=>{const [n,d]=pair(a),[m,e]=pair(b);return n*e<m*d?-1:n*e>m*d?1:0;};
const addClock=(a:Ratio,b:Ratio):Ratio=>{const [n,d]=pair(a),[m,e]=pair(b);return {numerator:(n*e+m*d).toString(),denominator:(d*e).toString()};};

/** Temporal readback only: requests are reconstructed, never asserted as native acknowledgements.
 * Call after the pinned archive reader. Independent tests may supply explicitly unadmitted fragments.
 * No quote generation, price eligibility, fill allocation or financial scoring occurs here. */
export function makingQuoteCancellation(r:CancellationEvidence,quoteId:string){
  try{
    if(!r.observed)throw new Error("No simulated quote ledger is available.");
    const v=r.observed, matches=v.quotes.filter(q=>q.id===quoteId);
    if(matches.length!==1)throw new Error("The selected quote is missing or ambiguous.");
    const q=matches[0], ownFills=v.fills.filter(f=>f.quoteId===quoteId);
    if(refused(q.state)){
      if(ownFills.length)throw new Error("A refused proposal cannot have a fill.");
      return {state:"not_posted" as const,quoteId,reason:"A refused proposal has no live cancellation interval."};
    }
    const events=r.input.events.map(e=>({...e,clock:clock(e.time)}));
    if(!events.length || events.some((e,i)=>!Number.isSafeInteger(e.seq) || i>0 && (e.seq<=events[i-1].seq || compareClock(e.clock,events[i-1].clock)<=0)))
      throw new Error("Strictly ordered, unique retained event clocks are required for cancellation reconstruction.");
    const variants=r.input.variants.filter(x=>x.id===r.variant);
    if(variants.length!==1)throw new Error("Cancellation latency identity is missing or ambiguous.");
    const latency=clock(variants[0].cancelLatencySeconds),horizon=clock(r.input.horizonSeconds),created=q.postedAt.exact;
    if(compareClock(latency,clock("0"))<0)throw new Error("Cancellation latency cannot be negative.");
    const creation=events.filter(e=>same(e.clock,created));
    if(creation.length!==1 || compareClock(created,horizon)>=0)throw new Error("Quote creation is not bound to a pre-horizon input event.");
    for(const f of v.fills){
      const e=events.find(e=>e.seq===f.eventSeq);
      if(!e || e.type!=="trade" || !same(e.clock,f.time.exact) || !Number.isSafeInteger(f.quantity) || f.quantity<=0
        || !v.quotes.some(x=>x.id===f.quoteId && !refused(x.state)))
        throw new Error("A retained fill lacks its exact trade event or quantity.");
    }
    if(creation[0].type!=="mid" && !v.fills.some(f=>f.eventSeq===creation[0].seq))throw new Error("Creation lacks its retained refresh trigger.");
    const end=q.endedAt?.exact??null,tapeEnd=events.at(-1)!.clock;
    if(q.state==="unfilled_at_end" ? end!==null : end===null)throw new Error("Terminal clock is missing or contradicts the retained quote state.");
    if(end && (compareClock(end,created)<0 || compareClock(end,tapeEnd)>0))throw new Error("Terminal clock is outside the observed lifetime.");
    if(!Number.isSafeInteger(q.size)||!Number.isSafeInteger(q.unfilled)||q.size<=0||q.unfilled<0 || q.state!=="filled" && q.unfilled===0
      || ownFills.reduce((n,f)=>n+f.quantity,0)!==q.size-q.unfilled)
      throw new Error("Retained fill quantities do not reconcile to remaining quote size.");
    const ordered=ownFills.slice().sort((a,b)=>a.eventSeq-b.eventSeq);
    const finalFill=q.state==="filled"?ordered.at(-1)??null:null;
    if(q.state==="filled" && (q.unfilled!==0 || !finalFill || !end || !same(finalFill.time.exact,end)))
      throw new Error("Filled terminal state lacks its final fill.");
    // Full fills are removed before the same event's refresh. Partial fills remain
    // cancellable; later refreshes never replace the first scheduled deadline.
    const request=events.find(e=>e.seq>creation[0].seq && compareClock(e.clock,horizon)<0
      && (!finalFill || e.seq<finalFill.eventSeq) && (e.type==="mid" || v.fills.some(f=>f.eventSeq===e.seq)));
    const scheduled=request?addClock(request.clock,latency):null;
    if(q.state==="cancelled" && (!scheduled || !end || !same(scheduled,end)))throw new Error("Effective cancellation differs from the first request plus latency.");
    if(q.state==="unfilled_at_end" && scheduled && compareClock(scheduled,tapeEnd)<=0)throw new Error("An observed expiry cannot remain pending at tape end.");
    for(const f of ordered)if(compareClock(f.time.exact,created)<0 || scheduled && compareClock(f.time.exact,scheduled)>=0 || end && compareClock(f.time.exact,end)>0)
      throw new Error("A fill is outside the live interval; expiry precedes trades at the deadline.");
    function stateAt(time:Ratio){
      if(compareClock(time,created)<0)return "not_created";
      if(end && compareClock(end,time)<=0)return q.state==="filled"?"filled":"cancelled";
      if(compareClock(time,tapeEnd)>0)return "unobserved_tape_ends_before_horizon";
      return request && compareClock(request.clock,time)<=0?"pending_cancellation":"live_no_cancellation_request";
    }
    return {state:"traceable" as const,quoteId,configurationSha256:r.configurationSha256,timeUnit:"seconds" as const,
      createdAt:created,creationEventSeq:creation[0].seq,
      request:request?{time:request.clock,eventSeq:request.seq,evidence:"reconstructed_from_retained_input_and_fills" as const}:null,
      scheduledEffectiveAt:scheduled,effectiveCancellationAt:q.state==="cancelled"?end:null,terminalFillAt:finalFill?.time.exact??null,
      terminalEvidence:"retained_simulator_quote_state_not_exchange_acknowledgement" as const,
      observedThrough:tapeEnd,atHorizon:stateAt(horizon),atTapeEnd:stateAt(tapeEnd),
      fills:ordered.map(f=>({eventSeq:f.eventSeq,time:f.time.exact,quantity:f.quantity,withinLiveInterval:true as const}))};
  }catch(e){return {state:"unavailable" as const,quoteId,reason:e instanceof Error?e.message:"Cancellation evidence unavailable."};}
}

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
        changedPrice:previous?!same(q.price.exact,previous.price.exact):false,
        cancellation:makingQuoteCancellation(r,q.id)};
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
