import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canonical,bytesDigest,digest} from '@gefi/schemas/domain/common';
import {verifyDocument,verifyExport,DocumentSelection,DocumentError,documentRecovery,sourceScopeDeclarations,factLabel,factValue} from './grounded-document.ts';
const evidence=issue=>JSON.parse(readFileSync(new URL(`../../../../../evaluation/results/document-workflows/${issue}/${{190:'report',192:'disclosure',189:'memo',191:'scenario'}[issue]}-workflow.json`,import.meta.url),'utf8'));
function saved(issue){
  const e=evidence(issue);
  if(issue===190){const original=e.observations.find(o=>o.case==='original_document');const record=e.observations.find(o=>o.case==='current_access_and_retention').records.find(r=>r.kind==='draft'&&r.sha256===original.digest);return {id:original.draftId,digest:record.sha256,...record.body,status:'approved'};}
  return e.observations.find(o=>o.path?.startsWith('drafts/')&&o.response?.draft)?.response;
}
const expected=d=>({id:d.id,projectId:d.context.projectId,organizationId:d.sources[0].manifest.body.scope.tenantId});
async function resign(d){const body={...d};delete body.id;delete body.digest;delete body.status;d.digest=await bytesDigest(new TextEncoder().encode(canonical(body)));return d;}

for(const issue of [190,192,189,191])test(`reader verifies actual Python/PostgreSQL #${issue} document and each included citation`,async()=>{
  const d=saved(issue),verified=await verifyDocument(d,expected(d));assert.equal(verified.data.id,d.id);assert.ok(verified.data.draft.facts.length>0);assert.equal(verified.data.draft.languageGeneration,'not_run');
});
test('a changed financial figure fails the saved record identity',async()=>{
  const d=structuredClone(saved(190));d.draft.facts[0].value='1234567';await assert.rejects(verifyDocument(d,expected(d)),{code:'document_digest_mismatch'});
});
test('a consistently rehashed packet cannot substitute a value or cross-run receipt citation',async()=>{
  const value=structuredClone(saved(191));value.draft.facts[0].value='999';await resign(value);await assert.rejects(verifyDocument(value,expected(value)),{code:'document_citation_mismatch'});
  const receipt=structuredClone(saved(191));receipt.draft.facts[0].receiptId=receipt.sources[1].receipt.id;await resign(receipt);await assert.rejects(verifyDocument(receipt,expected(receipt)),{code:'document_citation_mismatch'});
});
test('a valid digest under a different selected document, project or owner is refused',async()=>{
  const d=saved(192);for(const binding of [{id:crypto.randomUUID()},{projectId:'another-project'},{organizationId:crypto.randomUUID()}])await assert.rejects(verifyDocument(d,{...expected(d),...binding}),error=>error instanceof DocumentError&&error.status===502);
});
test('a consistently rehashed packet cannot silently omit an adverse covenant',async()=>{
  const d=structuredClone(saved(189));d.draft.facts=d.draft.facts.filter(f=>f.id!=='covenant-max-leverage');await resign(d);await assert.rejects(verifyDocument(d,expected(d)),{code:'document_critical_finding_missing'});
});
test('authorized export binds the package to the saved record and has a separate byte digest',async()=>{
  const d=saved(190),verified=await verifyDocument(d,expected(d));const raw=evidence(190).observations.find(o=>o.case==='recipient_export').export;
  const file=await verifyExport(raw,verified,true);assert.equal(file.recordDigest,d.digest);assert.notEqual(file.fileDigest,file.recordDigest);assert.equal(await bytesDigest(new TextEncoder().encode(file.text)),file.fileDigest);assert.match(file.filename,new RegExp(d.id));
  const substituted=structuredClone(raw);substituted.id=crypto.randomUUID();await assert.rejects(verifyExport(substituted,verified,true),{code:'document_export_mismatch'});
  const changed=structuredClone(raw);changed.draft.facts[0].value='999';await assert.rejects(verifyExport(changed,verified,true),{code:'document_export_mismatch'});
});
test('late read or download continuations lose authority after switching or clearing selection',async()=>{
  const selection=new DocumentSelection(),old=selection.begin(),current=selection.begin(),effects=[];
  await Promise.resolve();if(old.current())effects.push('old download');if(current.current())effects.push('selected read');assert.deepEqual(effects,['selected read']);assert.equal(old.signal.aborted,true);
  selection.clear();assert.equal(current.current(),false);assert.equal(current.signal.aborted,true);
});
test('owner failures retain access, stale, integrity and unavailable meanings',()=>{
  assert.match(documentRecovery(new DocumentError(403,'report_recipient_scope_required')).title,/Access/);
  assert.match(documentRecovery(new DocumentError(409,'stale_source_citation')).title,/fresh check/);
  assert.match(documentRecovery(new DocumentError(502,'document_citation_mismatch')).title,/identity/);
  assert.match(documentRecovery(new DocumentError(503,'grounding_or_policy_unavailable')).title,/unavailable/);
  assert.match(documentRecovery(new DocumentError(409,'unresolved_evidence_gaps')).title,/missing/);
});
test('large exact decimals, pp and missing baseline reasons are presented without floating point',()=>{
  assert.equal(factValue({value:'9007199254740993.01',unit:'currency_amount',currency:'USD',missingReason:null}),'9,007,199,254,740,993.01 USD');
  assert.equal(factValue({value:'-2.5',unit:'percentage_point',currency:null,missingReason:null}),'-2.5 percentage points');
  assert.equal(factValue({value:null,unit:'percent',currency:null,missingReason:'zero_baseline'}),'Unavailable · zero baseline');
});
test('actual source levels, deltas, thresholds and comparatives keep distinct financial labels',()=>{
  const scenario=saved(191).draft.facts,disclosure=saved(192).draft.facts;
  assert.equal(factLabel(scenario.find(f=>f.id==='net_income-delta-absolute')),'Absolute change in net income');
  assert.equal(factLabel(scenario.find(f=>f.id==='net_income-level'&&f.qualifiers.includes('baseline_level'))),'Baseline level: net income');
  assert.equal(factLabel(scenario.find(f=>f.id==='net_income-level'&&f.qualifiers.includes('scenario_level'))),'Scenario level: net income');
  assert.equal(factLabel(scenario.find(f=>f.id==='threshold-cet1-floor')),'Threshold: cet1 ratio');
  assert.equal(factLabel(disclosure.find(f=>f.id==='comparative-net_income')),'Prior-period comparative: net income');
  assert.equal(factLabel(disclosure.find(f=>f.id==='current-net_income')),'Current period: net income');
});

test('source scope quotes actual fixture declarations without assigning them to unrelated future data',async()=>{
  const d=(await verifyDocument(saved(190),expected(saved(190)))).data;
  const declarations=sourceScopeDeclarations(d);assert.ok(declarations.some(x=>/synthetic/i.test(x.value)));
  for(const x of declarations){const s=d.sources.find(s=>s.sourceId===x.sourceId);assert.ok(s.payload.limitations.includes(x.value)||s.manifest.body.parameters.publicSynthetic===true);}
  for(const issue of [190,192,189,191]){const savedDocument=saved(issue);const sourceData=(await verifyDocument(savedDocument,expected(savedDocument))).data;assert.ok(sourceScopeDeclarations(sourceData).some(x=>/synthetic/i.test(x.value)));}
  const ordinary=structuredClone(d);for(const s of ordinary.sources){s.payload.limitations=['No valuation judgment is produced.'];s.manifest.body.parameters.publicSynthetic=false;delete s.manifest.body.parameters.runRecordScope;}assert.deepEqual(sourceScopeDeclarations(ordinary),[]);
});

const thresholdDocument=()=>{const evidence=JSON.parse(readFileSync(new URL('../../../../../evaluation/results/document-workflows/189-thresholds/document-189.json',import.meta.url),'utf8'));return evidence.observations.find(o=>o.path?.startsWith('drafts/')&&o.response?.draft).response;};
test('reader accepts actual1.1 threshold packet with supplied requirements distinct from historical ratios',async()=>{
  const d=thresholdDocument(),verified=await verifyDocument(d,expected(d));
  const term=verified.data.draft.facts.find(f=>f.id==='covenant-max-leverage-limit');
  assert.equal(term.value,'3.5');assert.equal(term.basis,'requirement');assert.equal(factLabel(term),'Threshold: covenant max-leverage limit');
  const source=verified.data.sources.find(s=>s.sourceId===term.citation.sourceId);
  assert.equal(source.manifest.body.parameters.producerVersion,'credit-memo-facts-1.1.0');
  assert.equal(source.manifest.body.parameters.suppliedCovenantDefinitions.find(c=>c.id==='max-leverage').threshold,term.value);
  assert.equal(verified.data.draft.facts.find(f=>f.id==='covenant-max-leverage').basis,'historical');
});
test('rehashed packets cannot suppress or substitute a material covenant threshold',async()=>{
  const omitted=structuredClone(thresholdDocument());omitted.draft.facts=omitted.draft.facts.filter(f=>f.id!=='covenant-max-leverage-limit');await resign(omitted);
  await assert.rejects(verifyDocument(omitted,expected(omitted)),{code:'document_critical_finding_missing'});
  const changed=structuredClone(thresholdDocument());changed.draft.facts.find(f=>f.id==='covenant-max-leverage-limit').value='4.5';await resign(changed);
  await assert.rejects(verifyDocument(changed,expected(changed)),{code:'document_citation_mismatch'});
});

const boundScenarioEvidence=()=>JSON.parse(readFileSync(new URL('../../../../../evaluation/results/document-workflows/191-bound/document-191.json',import.meta.url),'utf8'));
test('reader verifies actual1.1 full comparison terms with the accepted serializer',async()=>{
  const raw=boundScenarioEvidence().observations.find(o=>o.path?.startsWith('drafts/')&&o.response?.draft).response;
  const verified=await verifyDocument(raw,expected(raw)),parameters=verified.data.sources[0].manifest.body.parameters;
  assert.equal(parameters.producerVersion,'scenario-comparison-1.1.0');assert.equal(parameters.comparisonManifest.algorithmVersion,'scenario-comparison-1.1.0');
  assert.equal(parameters.comparisonManifestDigest,await digest('scenario-comparison',parameters.comparisonManifest));
  assert.ok(parameters.comparisonManifest.scenarioThresholds.length);assert.ok(parameters.comparisonManifest.scenarioContributors.length);
});
test('reader retains exact small baseline, delta and direction in the actual1.1 packet',async()=>{
  const raw=boundScenarioEvidence().observations.find(o=>o.path?.startsWith('drafts/')&&o.response?.sources?.[0]?.manifest.body.parameters.caseId==='positive-baseline-below-display-precision').response;
  const verified=await verifyDocument(raw,expected(raw));
  assert.equal(verified.data.draft.facts.find(f=>f.id==='net_income-level'&&f.qualifiers.includes('baseline_level')).value,'0.125');
  assert.equal(verified.data.draft.facts.find(f=>f.id==='net_income-delta-absolute').value,'0.125');
  assert.ok(verified.data.specific.statements.some(s=>s.value==='100'&&s.direction==='increase'));
});
