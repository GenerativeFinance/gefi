import { z } from "zod";
import { bytesDigest, canonical, digest, immutable, Scope, Digest, Id, type Scope as ProjectScope } from "@gefi/schemas/domain/common";
import { ExperimentResult } from "@gefi/schemas/domain/evidence";
import { Attempt, OutputReceipt, verifyManifest, type RunManifest } from "@gefi/schemas/domain/manifests";

export const PAIRS_UNWIND_ROLE = "pairs_unwind_receipt_check";
export const UNWIND_CHECKER_SHA256 = "94f0b67bb859f1192790ecbf92d15cdd9d492aae4dc41d479d88182dce8b8ce6";
export const PAIRS_PRIMARY_SHA256 = "5a19d45ed5ae863e80bcb8caee70db77a4de81eef7d0c94c747859786a18d137";
const format = "gfm58-unwind-receipt-v1";
const scopeName = "synthetic_receipt_validation_not_strategy_or_live_execution";
const date = z.iso.datetime({ precision: 0 });
const decimal = z.string().regex(/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$/);
const exact = z.string().regex(/^-?(?:0|[1-9][0-9]{0,39})(?:\/[1-9][0-9]{0,39})?$/);
const observation = z.string().regex(/^-?(?:0|[1-9][0-9]{0,39})(?:\.[0-9]{1,12}|\/[1-9][0-9]{0,39})?$/);
const minor = z.string().regex(/^(?:0|-?[1-9][0-9]*)$/).max(24);
const currency = z.string().regex(/^[A-Z]{3}$/);
const pair = <T extends z.ZodType>(value: T) => z.object({ y: value, x: value }).strict();
const claimSchema = z.object({ cashBalance: observation, cashMinor: minor, netAssetValue: observation, bookNetPnl: observation,
  grossPnl: observation, realizedGrossPnl: observation, unrealizedGrossPnl: observation, openPositionValue: observation,
  transactionCost: observation, slippageCost: observation, borrowCostByLeg: pair(observation), fundingCostByLeg: pair(observation),
  remainingQuantities: pair(observation), unwindComplete: z.boolean() }).strict();
const inputSchema = z.object({ receiptId: Id, currency, minorDigits: z.number().int().min(0).max(6), initialCash: decimal,
  parent: z.object({ modelVersion: z.literal("pairs-financing-ledger-1.0.0"), producerSha256: z.literal(PAIRS_PRIMARY_SHA256),
    direction: z.enum(["long_spread", "short_spread"]), hedgeRatio: decimal, decisionOn: date, entryOn: date }).strict(),
  marks: z.array(z.object({ at: date, y: decimal.nullable(), x: decimal.nullable() }).strict()).min(1).max(1000),
  terms: pair(z.object({ borrowPerBar: z.array(decimal.nullable()).max(999), fundingPerBar: z.array(decimal.nullable()).max(999) }).strict()),
  feesBps: decimal, slippageBps: decimal,
  exits: z.array(z.object({ id: Id, leg: z.enum(["y", "x"]), at: date, quantity: decimal, price: decimal, currency }).strict()).max(2000),
  observedReceipt: claimSchema }).strict();
const legSchema = z.object({ initialQuantity: exact, remainingQuantity: exact, lastExitAt: date.nullable(), closedAt: date.nullable(),
  accrualThrough: date.nullable(), markValue: exact.nullable(), borrowCost: exact.nullable(), fundingCost: exact.nullable() }).strict();
const rowSchema = z.object({ at: date, fillCashFlow: exact, transactionCost: exact, slippageCost: exact,
  borrowCostByLeg: pair(exact), fundingCostByLeg: pair(exact), cashChange: exact, cashBalance: exact,
  openPositionValue: exact, netAssetValue: exact, remainingQuantities: pair(exact) }).strict();
const outputSchema = z.object({ format: z.literal(format), checkerVersion: z.literal("gfm58-unwind-receipt-check-1.0.0"), scope: z.literal(scopeName),
  primaryModelVersion: z.literal("pairs-financing-ledger-1.0.0"), primaryProducerSha256: z.literal(PAIRS_PRIMARY_SHA256), configurationSha256: Digest,
  receiptId: Id, currency, minorDigits: z.number().int().min(0).max(6), asOf: date,
  units: z.object({ rates: z.literal("fraction_per_supplied_bar_opening_mark"), cash: z.string(),
    positions: z.literal("signed_asset_units"), posting: z.literal("half_even_final_cash_and_book_net_once") }).strict(),
  executionStatus: z.literal("paper_receipt_only"), primaryExperimentStatus: z.literal("not_run"),
  checkStatus: z.enum(["validated", "unavailable_missing_input"]), missingFields: z.array(z.string()), unwindComplete: z.boolean(), legs: pair(legSchema),
  rows: z.array(rowSchema).max(1000), cashBalance: exact.nullable(), cashMinor: minor.nullable(), openPositionValue: exact.nullable(),
  netAssetValue: exact.nullable(), bookNetPnl: exact.nullable(), bookNetPnlMinor: minor.nullable(), grossPnl: exact.nullable(),
  realizedGrossPnl: exact.nullable(), unrealizedGrossPnl: exact.nullable(), transactionCost: exact.nullable(), slippageCost: exact.nullable(),
  cashBridgeResidual: exact.nullable(), equityBridgeResidual: exact.nullable(), pnlSplitResidual: exact.nullable(), cashShortfallObserved: z.boolean().nullable() }).strict();
const referenceSchema = z.object({ pr: z.literal(835), head: z.literal("782e630f32bed6503d2ba69c9681444fffbd5d95"),
  protocolSha256: z.literal("0ed08cb29c8df2627c1d8826366fb6c3c5010a16bbfd5323a3a5f9878a03880e"),
  receiptSha256: z.literal("af0be139aa8e997c4c80ba432342dbd3ea12c02aeaf749dab9e7423615e8f3c9"),
  bytes: z.literal(43015), syntheticOutcome: z.literal("inconclusive"), sampleSize: z.literal(6), empiricalExperiment: z.literal("not_run"),
  runtimeDependency: z.literal(false), policy: z.string().min(1) }).strict();
const parametersSchema = z.object({ scope: z.literal(scopeName), input: inputSchema, referenceEvidence: referenceSchema }).strict();
const envelopeSchema = z.object({ runId: Id, attemptId: Id, manifestId: Digest, modelVersionId: Id, output: outputSchema }).strict();
const selectionSchema = z.object({ scope: Scope, resultId: Id, receiptId: Id, asOf: date, configurationSha256: Digest }).strict();
export type PairsUnwindSelection = z.infer<typeof selectionSchema>;
export type PairsUnwindReadPorts = {
  // Trusted server-composed CURRENT authorized reads. This component grants no
  // permission, records no fill and issues no approval/model activation.
  getResult(scope: ProjectScope, id: string): Promise<unknown>;
  getRun(scope: ProjectScope, runId: string): Promise<{ manifest: RunManifest; attempts: Attempt[] }>;
  retrieveArtifact(scope: ProjectScope, resultId: string, role: string): Promise<{ receipt: OutputReceipt; bytes: Uint8Array }>;
};
const fail = (code: string): never => { throw new Error(`pairs_unwind_${code}`); };
const hash = (v: unknown) => bytesDigest(new TextEncoder().encode(canonical(v)));
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
type R = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => b ? gcd(b, a % b) : a < 0n ? -a : a;
function f(n: bigint, d = 1n): R {
  if (!d) fail("zero_denominator"); if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d); return { n: n / g, d: d / g };
}
function r(v: string): R {
  if (v.includes("/")) { const [a,b] = v.split("/"); return f(BigInt(a!),BigInt(b!)); }
  const neg = v.startsWith("-"), [whole, dec = ""] = (neg ? v.slice(1) : v).split(".");
  return f(BigInt(whole! + dec) * (neg ? -1n : 1n), 10n ** BigInt(dec.length));
}
const add = (a: R, b: R) => f(a.n*b.d+b.n*a.d,a.d*b.d);
const mul = (a: R, b: R) => f(a.n*b.n,a.d*b.d);
const sub = (a: R, b: R) => add(a,f(-b.n,b.d));
const abs = (a: R) => f(a.n<0n?-a.n:a.n,a.d);
const str = (a: R) => a.d===1n?a.n.toString():`${a.n}/${a.d}`;
const sum = (a: R[]) => a.reduce(add,r("0"));
const equal = (actual: string | null, wanted: R) => { if (actual===null || str(r(actual))!==str(wanted)) fail("cash_reconciliation"); };
const legs = ["y","x"] as const;
function post(a: R, digits: number) {
  const n=(a.n<0n?-a.n:a.n)*10n**BigInt(digits), q=n/a.d, rem=n%a.d;
  const posted=(q+(2n*rem>a.d||(2n*rem===a.d&&q%2n)?1n:0n))*(a.n<0n?-1n:1n);
  if(posted<-(1n<<63n)||posted>=(1n<<63n)) fail("input_semantics");
  return posted.toString();
}

/** Reconcile deterministic receipt cash; never reselect a hedge or invoke the
 * primary model/study. All monetary operations use BigInt rational arithmetic. */
function reconcile(c: z.infer<typeof inputSchema>, o: z.infer<typeof outputSchema>) {
  // Match the checked Python receipt contract, including invalid-but-coherent
  // rehashed inputs. Arithmetic identities alone do not admit negative costs.
  const bound=(value:string,maximum:bigint,nonnegative=false)=>{
    const v=r(value);if(abs(v).n>maximum*v.d||(nonnegative&&v.n<0n)) fail("input_semantics");
  };
  bound(c.initialCash,10n**15n);bound(c.parent.hedgeRatio,1000n);
  bound(c.feesBps,1000n,true);bound(c.slippageBps,1000n,true);
  for(const leg of legs) {
    for(const mark of c.marks) if(mark[leg]!==null) {bound(mark[leg],10n**15n,true);if(r(mark[leg]).n<=0n) fail("input_semantics");}
    for(const kind of ["borrowPerBar","fundingPerBar"] as const) for(const value of c.terms[leg][kind]) if(value!==null) {
      const rate=r(value);if(rate.n<0n||10n*rate.n>rate.d) fail("input_semantics");
    }
  }
  for(const value of [c.observedReceipt.cashBalance,c.observedReceipt.netAssetValue,c.observedReceipt.bookNetPnl,c.observedReceipt.grossPnl,
    c.observedReceipt.realizedGrossPnl,c.observedReceipt.unrealizedGrossPnl,c.observedReceipt.openPositionValue,c.observedReceipt.transactionCost,
    c.observedReceipt.slippageCost,...Object.values(c.observedReceipt.borrowCostByLeg),...Object.values(c.observedReceipt.fundingCostByLeg)]) bound(value,10n**15n);
  const sign=r(c.parent.direction==="long_spread"?"1":"-1"), initial={y:sign,x:mul(f(-sign.n,sign.d),r(c.parent.hedgeRatio))};
  const clock=c.marks.map(m=>m.at), ids=new Set<string>();
  if (new Set(clock).size!==clock.length || clock.some((at,i)=>i>0&&at<=clock[i-1]!) || c.parent.entryOn!==clock[0]
    || c.parent.decisionOn>=c.parent.entryOn) fail("clock");
  const q={...initial}, closed:{y:string|null;x:string|null}={y:null,x:null}, last={...closed};
  const states: typeof q[] = [], missing=new Set<string>();
  const fills=c.marks.map(m=>c.exits.filter(e=>e.at===m.at));
  for(const e of c.exits) {
    if(ids.has(e.id)||!clock.includes(e.at)||e.currency!==c.currency||r(e.price).n<=0n) fail("fill_identity"); ids.add(e.id);
  }
  for(const leg of legs) for(const kind of ["borrowPerBar","fundingPerBar"] as const)
    if(c.terms[leg][kind].length!==clock.length-1) fail("rate_dimension");
  for(let i=0;i<clock.length;i++) {
    if(i) for(const leg of legs) {
      const prior=states[i-1]![leg]; if(prior.n) {
        if(c.marks[i-1]![leg]===null) missing.add(`marks[${i-1}].${leg}`);
        const kind=prior.n<0n?"borrowPerBar":"fundingPerBar";
        if(c.terms[leg][kind][i-1]===null) missing.add(`terms.${leg}.${kind}[${i-1}]`);
      }
    }
    for(const e of fills[i]!) {
      const delta=r(e.quantity), before=q[e.leg];
      if(!before.n||!delta.n||before.n*delta.n>=0n||abs(delta).n*before.d>abs(before).n*delta.d) fail("position_flip");
      q[e.leg]=add(before,delta); last[e.leg]=e.at; if(!q[e.leg].n) closed[e.leg]=e.at;
      if(c.marks[i]![e.leg]===null) missing.add(`marks[${i}].${e.leg}`);
      else equal(e.price,r(c.marks[i]![e.leg]!));
    }
    states.push({...q});
    for(const leg of legs) if((q[leg].n||(i===0&&initial[leg].n))&&c.marks[i]![leg]===null) missing.add(`marks[${i}].${leg}`);
  }
  const complete=legs.every(k=>!q[k].n);
  if(o.unwindComplete!==complete||c.observedReceipt.unwindComplete!==complete||o.asOf!==clock.at(-1)
    ||o.receiptId!==c.receiptId||o.currency!==c.currency||o.minorDigits!==c.minorDigits||o.units.cash!==c.currency+"_major") fail("receipt_identity");
  for(const leg of legs) {
    equal(o.legs[leg].initialQuantity,initial[leg]); equal(o.legs[leg].remainingQuantity,q[leg]); equal(c.observedReceipt.remainingQuantities[leg],q[leg]);
    const l=o.legs[leg], mark=c.marks.at(-1)![leg];
    if(l.closedAt!==closed[leg]||l.lastExitAt!==last[leg]||l.accrualThrough!==(initial[leg].n?closed[leg]??o.asOf:null)) fail("leg_exit_clock");
    const value=mark===null&&q[leg].n?null:mul(q[leg],r(mark??"0"));
    if(value===null) {if(l.markValue!==null) fail("open_exposure_unavailable");} else equal(l.markValue,value);
  }
  if(!same(o.missingFields,[...missing].sort())||o.checkStatus!==(missing.size?"unavailable_missing_input":"validated")) fail("missing_input_state");
  if(missing.size) {
    if(o.rows.length || [o.cashBalance,o.cashMinor,o.netAssetValue,o.bookNetPnl,o.bookNetPnlMinor,o.grossPnl,o.realizedGrossPnl,o.unrealizedGrossPnl,
      o.transactionCost,o.slippageCost,o.cashBridgeResidual,o.equityBridgeResidual,o.pnlSplitResidual,o.cashShortfallObserved].some(v=>v!==null)
      ||legs.some(k=>o.legs[k].borrowCost!==null||o.legs[k].fundingCost!==null)) fail("unavailable_cash");
    if(legs.some(k=>o.legs[k].markValue===null)) {if(o.openPositionValue!==null) fail("open_exposure_unavailable");}
    else equal(o.openPositionValue,sum(legs.map(k=>r(o.legs[k].markValue!))));
    return;
  }
  if(o.rows.length!==clock.length) fail("row_count");
  const fee=mul(r(c.feesBps),f(1n,10000n)), slip=mul(r(c.slippageBps),f(1n,10000n));
  let cash=r(c.initialCash), realized=r("0"), fees=r("0"), slips=r("0"), negativeCash=false;
  const borrow={y:r("0"),x:r("0")}, funding={y:r("0"),x:r("0")};
  for(let i=0;i<clock.length;i++) {
    const row=o.rows[i]!;if(row.at!==clock[i]) fail("row_clock");
    const b={y:r("0"),x:r("0")}, d={y:r("0"),x:r("0")};
    for(const leg of legs) if(i&&states[i-1]![leg].n) {
      const prior=states[i-1]![leg], notional=mul(abs(prior),r(c.marks[i-1]![leg]!));
      if(prior.n<0n) b[leg]=mul(notional,r(c.terms[leg].borrowPerBar[i-1]!));
      else d[leg]=mul(notional,r(c.terms[leg].fundingPerBar[i-1]!));
    }
    let flow=r("0"), traded=r("0");
    if(!i) for(const leg of legs) if(initial[leg].n) {
      const amount=mul(initial[leg],r(c.marks[0]![leg]!));flow=sub(flow,amount);traded=add(traded,abs(amount));
    }
    for(const e of fills[i]!) {
      const delta=r(e.quantity), price=r(e.price);flow=sub(flow,mul(delta,price));traded=add(traded,mul(abs(delta),price));
      realized=sub(realized,mul(delta,sub(price,r(c.marks[0]![e.leg]!))));
    }
    const fc=mul(traded,fee), sc=mul(traded,slip), change=sub(sub(sub(sub(flow,fc),sc),sum(legs.map(k=>b[k]))),sum(legs.map(k=>d[k])));
    cash=add(cash,change);fees=add(fees,fc);slips=add(slips,sc);negativeCash ||= cash.n<0n;
    equal(row.fillCashFlow,flow);equal(row.transactionCost,fc);equal(row.slippageCost,sc);equal(row.cashChange,change);equal(row.cashBalance,cash);
    for(const leg of legs) {
      equal(row.remainingQuantities[leg],states[i]![leg]);equal(row.borrowCostByLeg[leg],b[leg]);equal(row.fundingCostByLeg[leg],d[leg]);
      borrow[leg]=add(borrow[leg],b[leg]);funding[leg]=add(funding[leg],d[leg]);
    }
    const value=sum(legs.filter(k=>states[i]![k].n).map(k=>mul(states[i]![k],r(c.marks[i]![k]!))));
    equal(row.openPositionValue,value);equal(row.netAssetValue,add(cash,value));
  }
  const value=sum(legs.filter(k=>q[k].n).map(k=>mul(q[k],r(c.marks.at(-1)![k]!))));
  const unrealized=sum(legs.filter(k=>q[k].n).map(k=>mul(q[k],sub(r(c.marks.at(-1)![k]!),r(c.marks[0]![k]!)))));
  const equity=add(cash,value), net=sub(equity,r(c.initialCash)), gross=add(realized,unrealized);
  const expected={cashBalance:cash,netAssetValue:equity,bookNetPnl:net,openPositionValue:value,grossPnl:gross,
    realizedGrossPnl:realized,unrealizedGrossPnl:unrealized,transactionCost:fees,slippageCost:slips};
  for(const key of Object.keys(expected) as (keyof typeof expected)[]) {
    equal(o[key],expected[key]);equal(c.observedReceipt[key],expected[key]);
  }
  for(const leg of legs) {
    equal(o.legs[leg].borrowCost,borrow[leg]);equal(o.legs[leg].fundingCost,funding[leg]);
    equal(c.observedReceipt.borrowCostByLeg[leg],borrow[leg]);equal(c.observedReceipt.fundingCostByLeg[leg],funding[leg]);
  }
  if(o.cashMinor!==post(cash,c.minorDigits)||c.observedReceipt.cashMinor!==o.cashMinor||o.bookNetPnlMinor!==post(net,c.minorDigits)
    ||o.cashShortfallObserved!==negativeCash) fail("posting");
  equal(o.cashBridgeResidual,r("0"));equal(o.equityBridgeResidual,sub(net,sub(sub(sub(sub(gross,fees),slips),sum(legs.map(k=>borrow[k]))),sum(legs.map(k=>funding[k])))));
  equal(o.pnlSplitResidual,r("0"));
}

/** Existing model identity is the family UNDER CHECK, not a claim the native
 * joint-close producer emitted these exits. Engine/role identify this checker.
 * No new route, registry, fill issuer or durable production activation here. */
export async function readPairsUnwind(ports: PairsUnwindReadPorts, raw: PairsUnwindSelection) {
  const s=selectionSchema.parse(raw), result=ExperimentResult.parse(await ports.getResult(s.scope,s.resultId));
  if(result.id!==s.resultId||!same(result.scope,s.scope)) fail("result_identity");
  const run=await ports.getRun(s.scope,result.wire.runId), manifest=await verifyManifest(run.manifest), b=manifest.body;
  const attempt=run.attempts.map(a=>Attempt.parse(a)).find(a=>a.id===result.attemptId)??fail("attempt");
  if(attempt.runId!==result.wire.runId||attempt.manifestId!==manifest.manifestId||attempt.parentAttemptId!==result.parentAttemptId
    ||result.manifestId!==manifest.manifestId||!same(b.scope,s.scope)) fail("lineage");
  if(b.modelDefinitionId!=="model-pairs-trading-engine"||b.modelVersionId!=="pairs-financing-ledger-1_0_0"||b.numericalSemanticsId!==format
    ||b.engine.id!=="gfm58-unwind-receipt-check"||b.engine.sha256!==UNWIND_CHECKER_SHA256||b.engine.mediaType!=="text/x-python"
    ||b.requestedAssurance!=="none") fail("checker_not_native_engine");
  if(result.environmentDigest!==b.environmentDigest||result.wire.sourceRevision!==b.sourceRevision||result.configurationDigest!==await digest("configuration",b.parameters)
    ||!same(result.dataVersions,b.datasets.map(d=>d.snapshotId))) fail("provenance");
  const params=parametersSchema.parse(b.parameters), c=params.input;
  if(c.receiptId!==s.receiptId||c.marks.at(-1)!.at!==s.asOf||await hash(c)!==s.configurationSha256) fail("selection");
  const retrieved=await ports.retrieveArtifact(s.scope,result.id,PAIRS_UNWIND_ROLE), receipt=OutputReceipt.parse(retrieved.receipt);
  if(retrieved.bytes.byteLength>Math.min(b.ceilings.artifactBytes,1048576)) fail("artifact_size");
  const bytes=new Uint8Array(retrieved.bytes); // One snapshot for async hash AND parse.
  if(!same(receipt.scope,s.scope)||receipt.manifestId!==manifest.manifestId||receipt.attemptId!==attempt.id||receipt.runId!==attempt.runId
    ||receipt.modelVersionId!==b.modelVersionId||!result.artifacts.some(a=>a.role===PAIRS_UNWIND_ROLE&&a.receiptId===receipt.id)) fail("receipt_binding");
  if(receipt.artifact.sha256!==await bytesDigest(bytes)||receipt.artifact.bytes!==bytes.byteLength||receipt.artifact.mediaType!=="application/json") fail("artifact_bytes");
  const wire=envelopeSchema.parse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))), o=wire.output;
  if(wire.runId!==attempt.runId||wire.attemptId!==attempt.id||wire.manifestId!==manifest.manifestId||wire.modelVersionId!==b.modelVersionId
    ||o.configurationSha256!==s.configurationSha256) fail("artifact_binding");
  reconcile(c,o);
  const metrics=[{id:"receipt-reconciled",value:o.checkStatus==="validated"?1:null,unit:"indicator",denominator:1,interval:null},
    {id:"unwind-complete",value:Number(o.unwindComplete),unit:"indicator",denominator:1,interval:null},
    {id:"open-leg-count",value:legs.filter(k=>r(o.legs[k].remainingQuantity).n!==0n).length,unit:"legs",denominator:1,interval:null}];
  const status=o.checkStatus==="validated"?"passed":"inconclusive";
  if(!same(metrics,result.metrics)||result.wire.status!==status||result.states.computation!==status) fail("result_status");
  if(!same(await ports.getResult(s.scope,s.resultId),result)) fail("result_changed");
  return immutable({resultId:result.id,runId:attempt.runId,attemptId:attempt.id,manifestId:manifest.manifestId,
    receiptId:receipt.id,artifactSha256:receipt.artifact.sha256,referenceEvidence:params.referenceEvidence,output:o,
    scope:"synthetic_receipt_validation_not_strategy_or_live_execution" as const});
}
