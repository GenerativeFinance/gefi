import { z } from 'zod';
import { canonical, immutable } from '@gefi/schemas/domain/common';
const decimal = z.string().regex(/^(0|[1-9][0-9]{0,18})(\.[0-9]{1,18})?$/);
const integer = z.string().regex(/^(0|[1-9][0-9]{0,18})$/);
const ratio = z.object({numerator:z.string().regex(/^(0|-?[1-9][0-9]{0,95})$/),denominator:z.string().regex(/^[1-9][0-9]{0,95}$/)});
const period=z.object({start:z.iso.date(),endExclusive:z.iso.date(),returnType:z.literal('simple')});
const record=z.object({id:z.string(),sourceKind:z.enum(['frozen_reference','new_synthetic_exit_control']),
 source:z.object({path:z.string(),sha256:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.number().int().positive()}),
 input:z.object({market:z.object({assetIds:z.array(z.string()).min(1).max(4),assetCurrencies:z.array(z.string()),currency:z.string(),minorDigits:z.number().int().min(0).max(6),asOfDate:z.iso.date(),period}).passthrough(),
 capitalMinor:integer,limits:z.object({currentWeights:z.array(decimal).nullable()}).passthrough()}).passthrough(),
 output:z.object({modelVersion:z.literal('portfolio-optimiser-1.0.0'),configurationSha256:z.string().regex(/^[a-f0-9]{64}$/),currency:z.string(),minorDigits:z.number().int(),period,
 computationStatus:z.literal('optimal'),weights:z.array(z.object({assetId:z.string(),weight:ratio,exposureMinor:ratio})),oneWayTurnover:ratio.nullable()}).passthrough()});
export type PortfolioTransitionRecord=z.infer<typeof record>;
type R={n:bigint;d:bigint};
const q=(r:z.infer<typeof ratio>):R=>({n:BigInt(r.numerator),d:BigInt(r.denominator)});
const plus=(a:R,b:R):R=>({n:a.n*b.d+b.n*a.d,d:a.d*b.d});
const minus=(a:R,b:R):R=>plus(a,{n:-b.n,d:b.d});
const times=(a:R,b:R):R=>({n:a.n*b.n,d:a.d*b.d});
const eq=(a:R,b:R)=>a.n*b.d===b.n*a.d;
const abs=(a:R):R=>({n:a.n<0n?-a.n:a.n,d:a.d});
const zero:R={n:0n,d:1n},one:R={n:1n,d:1n};
const sum=(a:R[])=>a.reduce(plus,zero);
const dec=(s:string):R=>{const [w,f='']=s.split('.');return{n:BigInt(w+f),d:10n**BigInt(f.length)};};
function wire(a:R){let n=a.n<0n?-a.n:a.n,d=a.d;while(d){const r=n%d;n=d;d=r;}const g=n||1n;return{numerator:String(a.n/g),denominator:String(a.d/g)};}
/** Presentation arithmetic only; no optimisation, covariance or constraint re-solving. */
export function portfolioTransition(raw:unknown){
 const r=record.parse(raw),{input,output}=r,{market}=input,ids=market.assetIds;
 if(new Set(ids).size!==ids.length||output.weights.length!==ids.length||new Set(output.weights.map(x=>x.assetId)).size!==ids.length||output.weights.some(x=>!ids.includes(x.assetId)))throw new Error('portfolio_transition_asset_identity');
 if(output.currency!==market.currency||market.assetCurrencies.length!==ids.length||market.assetCurrencies.some(c=>c!==market.currency)||output.minorDigits!==market.minorDigits||canonical(output.period)!==canonical(market.period))throw new Error('portfolio_transition_units');
 const weights=ids.map(id=>output.weights.find(x=>x.assetId===id)!);
 const target=weights.map(w=>q(w.weight));
 if(target.some(x=>x.n<0n||x.n>x.d)||!eq(sum(target),one))throw new Error('portfolio_transition_target_budget');
 const capital:R={n:BigInt(input.capitalMinor),d:1n};
 if(weights.some((w,i)=>!eq(q(w.exposureMinor),times(capital,target[i]))))throw new Error('portfolio_transition_exposure');
 const current=input.limits.currentWeights?.map(dec)??null;
 if(current&&(current.length!==ids.length||current.some(x=>x.n>x.d)||!eq(sum(current),one)))throw new Error('portfolio_transition_start_budget');
 const changes=current?target.map((v,i)=>minus(v,current[i])):null;
 const gross=changes?sum(changes.map(abs)):null;
 const turnover=gross?times(gross,{n:1n,d:2n}):null;
 if(turnover?output.oneWayTurnover===null||!eq(turnover,q(output.oneWayTurnover)):output.oneWayTurnover!==null)throw new Error('portfolio_transition_turnover');
 return immutable({record:r,rows:ids.map((id,i)=>({assetId:id,current:current?wire(current[i]):null,target:wire(target[i]),change:changes?wire(changes[i]):null,
 action:current===null?'Starting allocation unavailable':target[i].n===0n&&current[i].n>0n?'Full proposed exit':changes![i].n>0n?'Proposed increase':changes![i].n<0n?'Proposed decrease':'Unchanged'})),
 oneWayTurnover:turnover?wire(turnover):null,grossWeightChange:gross?wire(gross):null,turnoverMinor:turnover?wire(times(turnover,capital)):null,
 costs:{status:'unsupported' as const,amount:null,reason:'No transaction-cost model, prices, spread, impact, fees or tax assumptions are attached. A weight change is not a cost estimate.'}});
}
/** Half-even display only, retaining the exact fraction in the reader/download. */
export function transitionNumber(value:z.infer<typeof ratio>,multiplier=1n,digits=2){
 const v=q(value),negative=v.n<0n,n=(negative?-v.n:v.n)*multiplier*10n**BigInt(digits);let whole=n/v.d;
 const rest=n%v.d;if(rest*2n>v.d||(rest*2n===v.d&&whole%2n!==0n))whole++;
 const text=whole.toString().padStart(digits+1,'0');return(negative&&whole>0n?'−':'')+(digits?text.slice(0,-digits)+'.'+text.slice(-digits):text);
}
export const exactTransition=(value:z.infer<typeof ratio>)=>`${value.numerator}/${value.denominator}`;
export const transitionMoney=(value:z.infer<typeof ratio>,minorDigits:number)=>transitionNumber({numerator:value.numerator,denominator:String(BigInt(value.denominator)*10n**BigInt(minorDigits))});
