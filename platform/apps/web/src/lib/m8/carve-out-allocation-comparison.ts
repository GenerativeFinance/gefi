// Server-side reference projection: no authorized execution or baseline reconciliation.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import artifact from './carve-out-allocation-observed.json' with { type: 'json' };
import identity from './carve-out-allocation-manifest.json' with { type: 'json' };
import spec from '../../../../../evaluation/fixtures/carve-out-allocation-policies-v1.json' with { type: 'json' };
const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const amount = z.string().regex(/^-?(0|[1-9]\d*)$/);
const blob = z.object({ json:z.string(), sha256:digest });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const inputSchema = z.object({
  separation:z.object({ currency:z.string(), minorDigits:z.number().int().min(0).max(6), history:z.object({parentRevenueMinor:amount,spinRevenueMinor:amount}).passthrough(),
    pools:z.array(z.object({id:z.string(),costMinor:amount,basis:z.enum(['revenue','headcount','usage']),parentDriver:amount,spinDriver:amount})),
    periods:z.array(z.object({startDate:date,endExclusive:date}).passthrough()).min(1),
  }).passthrough(),
  ledgerLines:z.array(z.object({id:z.string(),perimeter:z.string(),kind:z.string(),amountMinor:amount}).passthrough()),
  dependencies:z.array(z.object({id:z.string(),kind:z.string(),status:z.enum(['resolved','unresolved'])})),
}).passthrough();
const outputSchema = z.object({
  model:z.literal('GF-M26'),modelVersion:z.literal('carve-out-1.0.0'),experimentStatus:z.literal('not_run'),currency:z.string(),minorDigits:z.number(),
  computationStatus:z.enum(['computed','computed_with_diligence_gaps','blocked_funding','blocked_unmapped_ledger']),
  unmappedLedgerIds:z.array(z.string()),unresolvedDependencyIds:z.array(z.string()),unresolvedDiligenceCount:z.number().int(),
  columns:z.object({reportedHistory:z.object({directContributionMinor:amount}).passthrough(),allocatedHistory:z.object({allocatedSharedCostMinor:amount,allocatedContributionMinor:amount}),standaloneForecast:z.array(z.object({endExclusive:date,operatingCashMinor:amount}).passthrough())}).nullable(),
  separation:z.object({modelVersion:z.literal('spin-off-1.0.0'),historicalAllocations:z.array(z.object({id:z.string(),basis:z.string()}).passthrough()),periods:z.array(z.object({endExclusive:date,parentStrandedCostMinor:amount}).passthrough())}).nullable(),
}).passthrough();
const reportSchema = z.object({schema:z.literal('gefi.public.carve-out-allocation-comparison.v1'),scope:z.literal('synthetic_development_conformance_not_approved_policy'),modelVersion:z.literal('carve-out-1.0.0'),modelSourceRevision:z.string(),originalStudySha256:digest,fixturePolicySpecSha256:digest,sourceSha256:z.record(z.string(),digest),pairs:z.array(z.object({id:z.string(),source:blob,policies:z.array(z.object({id:z.string(),revision:z.string(),input:blob,output:blob})).length(2)}))});
const parseBlob = (b:z.infer<typeof blob>) => {
  if(hash(b.json)!==b.sha256)throw new Error('Recorded bytes do not match their digest');
  return JSON.parse(b.json);
};
export const carveAllocationPairs = spec.pairs.map(x=>({id:x.id,label:x.id==='frozen-ledger'?'Frozen reference ledger':x.id==='independent-ledger'?'Independent synthetic ledger':'Unmapped synthetic ledger'}));

export function decodeAllocationComparison(data:unknown, id:string) {
  const report=reportSchema.parse(data);
  if(report.originalStudySha256!==spec.sourceStudySha256 || report.fixturePolicySpecSha256!==identity.fixturePolicySpecSha256 || new Set(report.pairs.map(x=>x.id)).size!==report.pairs.length)throw new Error('Reference source identity mismatch');
  const pair=report.pairs.find(x=>x.id===id);
  if(!pair || !spec.pairs.some(x=>x.id===id))throw new Error('Selected comparison unavailable');
  const source=inputSchema.parse(parseBlob(pair.source));
  const policies=pair.policies.map((p,i)=>{
    const rule=spec.policies[i];
    if(p.id!==rule.id || p.revision!==rule.revision)throw new Error('Unsupported fixture policy revision');
    const supplied=inputSchema.parse(parseBlob(p.input));
    const expected=structuredClone(source);
    expected.separation.pools.forEach(pool=>{
      pool.basis=rule.id as 'revenue'|'usage';
      pool.parentDriver=rule.id==='revenue'?source.separation.history.parentRevenueMinor:rule.parentDriver!;
      pool.spinDriver=rule.id==='revenue'?source.separation.history.spinRevenueMinor:rule.spinDriver!;
    });
    if(!isDeepStrictEqual(supplied,expected))throw new Error('Policy pair changes pinned source or standalone assumptions');
    const output=outputSchema.parse(parseBlob(p.output));
    if(output.currency!==source.separation.currency || output.minorDigits!==source.separation.minorDigits)throw new Error('Money identity mismatch');
    const unmapped=source.ledgerLines.filter(x=>x.perimeter==='unmapped').map(x=>x.id).sort();
    const unresolved=source.dependencies.filter(x=>x.status==='unresolved').map(x=>x.id).sort();
    if(!isDeepStrictEqual(output.unmappedLedgerIds,unmapped)||!isDeepStrictEqual(output.unresolvedDependencyIds,unresolved)||output.unresolvedDiligenceCount!==unmapped.length+unresolved.length)throw new Error('Unresolved diagnostics do not match source');
    if(unmapped.length){
      if(output.computationStatus!=='blocked_unmapped_ledger'||output.columns!==null||output.separation!==null)throw new Error('Unmapped source presented as financial result');
    }else{
      if(!output.columns||!output.separation||output.computationStatus==='blocked_unmapped_ledger')throw new Error('Financial columns unavailable');
      if(unresolved.length && output.computationStatus==='computed')throw new Error('Open diligence presented as resolved');
      const dates=source.separation.periods.map(x=>x.endExclusive);
      if(!isDeepStrictEqual(output.columns.standaloneForecast.map(x=>x.endExclusive),dates)||!isDeepStrictEqual(output.separation.periods.map(x=>x.endExclusive),dates))throw new Error('Forecast horizon mismatch');
      if(!isDeepStrictEqual(output.separation.historicalAllocations.map(x=>[x.id,x.basis]),supplied.separation.pools.map(x=>[x.id,x.basis])))throw new Error('Allocation basis mismatch');
    }
    return {id:p.id,revision:p.revision,inputSha256:p.input.sha256,outputSha256:p.output.sha256,input:supplied,output};
  });
  const [left,right]=policies;
  if(left.output.columns&&right.output.columns&&!isDeepStrictEqual(left.output.columns.reportedHistory,right.output.columns.reportedHistory))throw new Error('Reported source history changed');
  const delta=(a:string|undefined,b:string|undefined)=>a===undefined||b===undefined?null:(BigInt(b)-BigInt(a)).toString();
  return {id,pairSourceSha256:pair.source.sha256,report,source,policies,
    allocatedContributionChangeMinor:delta(left.output.columns?.allocatedHistory.allocatedContributionMinor,right.output.columns?.allocatedHistory.allocatedContributionMinor),
    periods:source.separation.periods.map((p,i)=>({endExclusive:p.endExclusive,
      strandedLeftMinor:left.output.separation?.periods[i].parentStrandedCostMinor??null,
      strandedRightMinor:right.output.separation?.periods[i].parentStrandedCostMinor??null,
      strandedChangeMinor:delta(left.output.separation?.periods[i].parentStrandedCostMinor,right.output.separation?.periods[i].parentStrandedCostMinor),
      cashLeftMinor:left.output.columns?.standaloneForecast[i].operatingCashMinor??null,
      cashRightMinor:right.output.columns?.standaloneForecast[i].operatingCashMinor??null,
    }))};
}
export function readAllocationComparison(id:string|string[]|undefined) {
  try { if(Array.isArray(id))throw new Error('Ambiguous comparison identity');return {kind:'ready' as const,value:decodeAllocationComparison(artifact,id??'frozen-ledger')}; }
  catch(error){return {kind:'unavailable' as const,message:error instanceof Error?error.message:'Comparison unavailable'};}
}
