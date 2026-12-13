import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeAllocationComparison, readAllocationComparison } from './carve-out-allocation-comparison.ts';
const load=p=>readFileSync(new URL(p,import.meta.url));
const raw=load('./carve-out-allocation-observed.json'),artifact=JSON.parse(raw);
const identity=JSON.parse(load('./carve-out-allocation-manifest.json'));
const specRaw=load('../../../../../evaluation/fixtures/carve-out-allocation-policies-v1.json'),spec=JSON.parse(specRaw);
const hash=x=>createHash('sha256').update(x).digest('hex');
const changeBlob=(blob,fn)=>{const x=JSON.parse(blob.json);fn(x);blob.json=JSON.stringify(x,null,2)+'\n';blob.sha256=hash(blob.json);};

test('artifact, original receipt, fixture policy revisions and source producer digests stay pinned',()=>{
 assert.equal(hash(raw),identity.artifactSha256);
 assert.equal(hash(specRaw),artifact.fixturePolicySpecSha256);
 assert.equal(identity.fixturePolicySpecSha256,artifact.fixturePolicySpecSha256);
 assert.equal(hash(load('../../../../../services/quant-engine/tests/reference_studies/carve-out-2026-12-04-observed.json')),artifact.originalStudySha256);
 for(const [path,sha]of Object.entries(artifact.sourceSha256))assert.equal(hash(load('../../../../../'+path)),sha);
 for(const pair of artifact.pairs){const x=decodeAllocationComparison(artifact,pair.id);assert.deepEqual(x.policies.map(p=>p.revision),['gf-m26-fixture-revenue-v1','gf-m26-fixture-usage-v1']);assert.notEqual(x.policies[0].inputSha256,x.policies[1].inputSha256);}
});
test('all independent preregistered allocation and stranded deltas agree without fitting or inferred effects',()=>{
 for(const planned of spec.pairs){const x=decodeAllocationComparison(artifact,planned.id),e=planned.expected;const [l,r]=x.policies;
 assert.equal(l.output.columns?.reportedHistory.directContributionMinor??null,e.reportedContributionMinor);
 assert.equal(l.output.columns?.allocatedHistory.allocatedSharedCostMinor??null,e.revenueAllocatedMinor);
 assert.equal(r.output.columns?.allocatedHistory.allocatedSharedCostMinor??null,e.usageAllocatedMinor);
 assert.equal(x.allocatedContributionChangeMinor,e.allocatedContributionChangeMinor);
 assert.equal(x.periods[0].strandedLeftMinor,e.strandedMinor);assert.equal(x.periods[0].strandedRightMinor,e.strandedMinor);assert.equal(x.periods[0].strandedChangeMinor,e.strandedChangeMinor);
 assert.equal(x.periods[0].cashLeftMinor,e.standaloneOperatingCashMinor);assert.equal(x.periods[0].cashRightMinor,e.standaloneOperatingCashMinor);
 }
});
test('unmapped rows stay null under both policies, and unresolved dependencies stay attributable',()=>{
 const x=decodeAllocationComparison(artifact,'unmapped-ledger');
 for(const p of x.policies){assert.equal(p.output.computationStatus,'blocked_unmapped_ledger');assert.equal(p.output.columns,null);assert.deepEqual(p.output.unmappedLedgerIds,['unknown']);assert.deepEqual(p.output.unresolvedDependencyIds,['erp','tsa']);}
 assert.equal(x.allocatedContributionChangeMinor,null);assert.equal(x.periods[0].strandedChangeMinor,null);
 assert.equal(x.source.ledgerLines.find(x=>x.id==='unknown').amountMinor,'5');
});
test('policy comparison rejects source and forecast substitution even under freshly hashed variant input',()=>{
 for(const fn of [x=>x.ledgerLines[0].amountMinor='901',x=>x.dependencies[0].status='resolved',x=>x.separation.periods[0].poolOutcomes[0].parentStrandedSubsetMinor='18',x=>x.separation.pools[0].costMinor='81',x=>x.separation.transitionEndExclusive='2026-01-01',x=>x.separation.currency='EUR']){
  const x=structuredClone(artifact);changeBlob(x.pairs[1].policies[1].input,fn);assert.throws(()=>decodeAllocationComparison(x,'independent-ledger'),/pinned source/);
 }
});
test('bad bytes, foreign revisions, model/units, horizons and false diligence resolution are withheld',()=>{
 const mutations=[x=>x.pairs[0].source.json+=' ',x=>x.pairs[0].policies[0].revision='approved-v99',x=>x.fixturePolicySpecSha256='0'.repeat(64),x=>changeBlob(x.pairs[0].policies[0].output,o=>o.modelVersion='other-1.0.0'),x=>changeBlob(x.pairs[0].policies[0].output,o=>o.currency='EUR'),x=>changeBlob(x.pairs[0].policies[0].output,o=>o.minorDigits=0),x=>changeBlob(x.pairs[0].policies[0].output,o=>o.columns.standaloneForecast[0].endExclusive='2027-01-02'),x=>changeBlob(x.pairs[0].policies[0].output,o=>o.computationStatus='computed'),x=>changeBlob(x.pairs[0].policies[0].output,o=>o.unresolvedDependencyIds=[]),x=>changeBlob(x.pairs[0].policies[0].output,o=>o.separation.historicalAllocations[0].basis='usage')];
 for(const mutate of mutations){const x=structuredClone(artifact);mutate(x);assert.throws(()=>decodeAllocationComparison(x,'frozen-ledger'));}
});
test('unknown/ambiguous selection returns unavailable and recovery never mutates retained results',()=>{
 const before=JSON.stringify(artifact);
 assert.equal(readAllocationComparison('missing').kind,'unavailable');assert.equal(readAllocationComparison(['frozen-ledger','independent-ledger']).kind,'unavailable');
 for(const id of ['independent-ledger','unmapped-ledger','frozen-ledger'])assert.equal(readAllocationComparison(id).kind,'ready');
 assert.equal(JSON.stringify(artifact),before);
});
