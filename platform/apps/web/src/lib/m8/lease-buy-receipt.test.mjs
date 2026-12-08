import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical,bytesDigest } from '@gefi/schemas/domain/common';
import { buildManifest } from '@gefi/schemas/domain/manifests';
import { leaseReferenceReceipts,legacyLeaseArtifact } from './lease-buy-reference-receipts.ts';
import { readLeaseComparison,parseLeaseComparison } from './lease-buy-receipt.ts';
const rows=await leaseReferenceReceipts(),base=rows[0];
test('shared receipt binds exact input horizon, explicit discount period and terminal residual',()=>{
 const c=base.context;assert.equal(c.kind,'bound');assert.deepEqual([c.horizon.valuationDate,c.horizon.dates[0],c.horizon.periodDays],['2026-01-01','2027-01-01',365]);assert.equal(c.discount.ratePpm,100000);assert.equal(c.discount.rateUnit,'ratio_per_explicit_period');assert.equal(c.residual.amountMinor,'22');assert.equal(c.view.difference,'USD 0.20');assert.equal(c.manifestId,base.expected.manifestId);
});
test('changing only rate or residual changes its revision and receipt without relabeling other assumptions',()=>{
 const b=base.bundle.manifest.body.parameters.input;
 for(const [id,field] of [['receipt-rate','discountRatePpmPerPeriod'],['receipt-residual','purchaseResidualMinor']]){
  const row=rows.find(r=>r.id===id),other=row.bundle.manifest.body.parameters.input;
  assert.deepEqual(Object.keys(b).filter(k=>canonical(b[k])!==canonical(other[k])),[field]);assert.notEqual(row.context.manifestId,base.context.manifestId);assert.notEqual(row.context.inputRevision,base.context.inputRevision);assert.equal(row.context.horizon.revision,base.context.horizon.revision);
  if(field==='discountRatePpmPerPeriod'){assert.notEqual(row.context.discount.revision,base.context.discount.revision);assert.equal(row.context.residual.revision,base.context.residual.revision);assert.equal(row.context.view.difference,'USD 0.32');}
  else{assert.equal(row.context.discount.revision,base.context.discount.revision);assert.notEqual(row.context.residual.revision,base.context.residual.revision);assert.equal(row.context.view.difference,'USD 0.00');}
 }
});
test('a dated-grid change cannot retain prior horizon or discount-period/residual-date revisions',()=>{const c=rows.find(r=>r.id==='receipt-grid').context;assert.equal(c.horizon.dates[0],'2026-06-30');for(const key of ['horizon','discount','residual'])assert.notEqual(c[key].revision,base.context[key].revision);assert.equal(c.view.difference,base.context.view.difference);});
test('reopening original bytes after newer comparison retains all original identities',async()=>{const before=canonical(base);await readLeaseComparison(rows[1].bundle,rows[1].expected);const again=await readLeaseComparison(base.bundle,base.expected);assert.deepEqual(again,base.context);assert.equal(canonical(base),before);});
test('substituted artifact, manifest input, receipt, selected scope/run/attempt or manifest are rejected',async()=>{
 const input=structuredClone(base.bundle);input.manifest.body.parameters.input.purchaseResidualMinor='0';await assert.rejects(readLeaseComparison(input,base.expected));
 await assert.rejects(readLeaseComparison({...base.bundle,artifactText:base.bundle.artifactText.replace('100','101')},base.expected));
 await assert.rejects(readLeaseComparison({...base.bundle,receipt:rows[1].bundle.receipt},base.expected));
 for(const patch of [{scope:{...base.expected.scope,projectId:'foreign'}},{runId:'f'.repeat(64)},{attemptId:'foreign'},{manifestId:'f'.repeat(64)},{receiptId:'foreign'},{sourceDigest:'f'.repeat(64)},{sourceRevision:'f'.repeat(40)}])await assert.rejects(readLeaseComparison(base.bundle,{...base.expected,...patch}));
});
test('unsupported numerical policy refuses even a freshly hashed internally consistent fixture',async()=>{
 const m=await buildManifest({...base.bundle.manifest.body,parameters:{input:{...base.bundle.manifest.body.parameters.input,economicPolicy:'approved-accounting'}}});
 const text=canonical({...JSON.parse(base.bundle.artifactText),manifestId:m.manifestId});const r={...base.bundle.receipt,manifestId:m.manifestId,artifact:{...base.bundle.receipt.artifact,bytes:new TextEncoder().encode(text).length,sha256:await bytesDigest(new TextEncoder().encode(text))}};
 await assert.rejects(readLeaseComparison({manifest:m,attempt:{...base.bundle.attempt,manifestId:m.manifestId},receipt:r,artifactText:text},{...base.expected,manifestId:m.manifestId}));
});
test('legacy original artifact keeps exact old hash and unavailable context with no current residual/rate',async()=>{const c=legacyLeaseArtifact();assert.equal(new TextEncoder().encode(c.artifactText).length,1486);assert.equal(await bytesDigest(new TextEncoder().encode(c.artifactText)),c.context.artifactDigest);assert.equal(c.context.kind,'context_unavailable');assert.equal(c.view.residual,null);assert.equal('discount' in c.context,false);});
test('unknown and repeated version selections have no fallback',()=>{const ids=['worked',...rows.map(r=>r.id),'legacy-artifact'];assert.equal(parseLeaseComparison(undefined,ids),'worked');assert.equal(parseLeaseComparison(['receipt-base','receipt-rate'],ids),null);assert.equal(parseLeaseComparison('foreign',ids),null);assert.equal(parseLeaseComparison('receipt-base',ids),'receipt-base');});

test('missing original manifest input stays unavailable and an inconsistent dated grid is refused',async()=>{
 for(const mode of ['missing','bad-grid']){
  const parameters=mode==='missing'?{referenceOnly:true}:{input:{...base.bundle.manifest.body.parameters.input,periodDays:180}};
  const manifest=await buildManifest({...base.bundle.manifest.body,parameters});
  const text=canonical({...JSON.parse(base.bundle.artifactText),manifestId:manifest.manifestId});
  const receipt={...base.bundle.receipt,manifestId:manifest.manifestId,artifact:{...base.bundle.receipt.artifact,bytes:new TextEncoder().encode(text).length,sha256:await bytesDigest(new TextEncoder().encode(text))}};
  const bundle={manifest,attempt:{...base.bundle.attempt,manifestId:manifest.manifestId},receipt,artifactText:text};
  const expected={...base.expected,manifestId:manifest.manifestId};
  if(mode==='missing'){const result=await readLeaseComparison(bundle,expected);assert.equal(result.kind,'context_unavailable');assert.equal(result.view.residual,null);assert.equal('discount' in result,false);}
  else await assert.rejects(readLeaseComparison(bundle,expected),/comparison_context_mismatch/);
 }
});
