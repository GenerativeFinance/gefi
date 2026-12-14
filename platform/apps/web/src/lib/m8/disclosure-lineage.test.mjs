import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bytesSha,readDisclosureArchive,disclosureCase,disclosureSelection,disclosureReadinessFixture,disclosureReviewReadiness } from './disclosure-lineage.ts';
const text=await readFile(new URL('../../../public/evidence/disclosures/lineage-v1.json',import.meta.url),'utf8');
const archive=await readDisclosureArchive(text);
test('reviewed response binds original draft and distinct exported-byte digest',async()=>{
 const c=disclosureCase(archive,'reviewed-original');assert.equal(c.package.digest,c.saved.sha256);assert.notEqual(c.saved.sha256,c.item.responseSha256);assert.equal(await bytesSha(c.item.responseText),c.item.responseSha256);assert.equal(c.package.watermark,'REVIEWED');assert.equal(c.item.reviewEvents[0].body.draftId,c.saved.id);
});
test('corrected source is another attempt/version with its own review history',()=>{
 const old=disclosureCase(archive,'reviewed-original'),draft=disclosureCase(archive,'corrected-draft'),reviewed=disclosureCase(archive,'corrected-reviewed');assert.notEqual(draft.saved.id,old.saved.id);assert.equal(draft.attempt.body.parentAttemptId,old.body.attemptId);assert.equal(draft.package.watermark,'DRAFT');assert.equal(draft.item.reviewEvents.length,0);assert.equal(reviewed.package.watermark,'REVIEWED');assert.equal(old.package.draft.facts.find(f=>f.id==='comparative-net_income').value,'400');assert.equal(draft.package.draft.facts.find(f=>f.id==='comparative-net_income').value,'390');
});
test('citation revision has explicit parentDraftId and never inherits approval',()=>{const c=disclosureCase(archive,'revision-draft');assert.equal(c.body.parentDraftId,disclosureCase(archive,'corrected-reviewed').saved.id);assert.equal(c.package.status,'draft');assert.equal(c.item.reviewEvents.length,0);});
test('requested recipient never becomes a recorded delivery destination',()=>{for(const item of archive.cases.filter(c=>c.status===200)){const c=disclosureCase(archive,item.id);assert.equal(c.item.request.recipientSubject,'github|1483');assert.equal(c.package.distribution,'not_performed');assert.equal(c.package.deliveryReceipt,undefined);assert.equal(c.package.recipientSubject,undefined);}assert.ok(archive.records.every(r=>['attempt','draft','review'].includes(r.kind)));});
test('held and unavailable cases have no downloadable response package',()=>{for(const id of ['held','unavailable']){const c=disclosureCase(archive,id);assert.equal(c.package,null);assert.equal(c.saved,null);}assert.equal(disclosureCase(archive,'held').item.status,409);assert.equal(disclosureCase(archive,'unavailable').item.status,503);});
test('changed archive, unknown and repeated selections withhold values',async()=>{await assert.rejects(readDisclosureArchive(text.replace('400','401')));assert.throws(()=>disclosureCase(archive,'foreign'));assert.equal(disclosureSelection(['corrected-reviewed','reviewed-original']),null);assert.equal(disclosureSelection('foreign'),null);assert.equal(disclosureSelection(undefined),'reviewed-original');});

test('captured draft source checks distinguish reviewer readiness and an unresolved source', () => {
    const ready = disclosureCase(archive, 'corrected-draft');
    assert.equal(ready.package.status, 'draft');
    assert.deepEqual(disclosureReviewReadiness(ready.package), { kind: 'ready' });
    assert.equal(ready.item.reviewEvents.length, 0);

    const held = disclosureReadinessFixture;
    assert.equal(disclosureSelection('waiting-evidence'), 'waiting-evidence');
    assert.equal(held.scope, 'public_synthetic_component');
    assert.equal(held.version, 'disclosure-draft-readiness-v1');
    assert.equal(held.draft.status, 'draft');
    assert.match(held.draft.digest, /^[a-f0-9]{64}$/);
    assert.notEqual(held.draft.id, disclosureCase(archive, 'held').item.draftId);
    assert.deepEqual(held.approvalAttempt, { status: 409, reason: 'unresolved_evidence_gaps', recordedReviews: 0 });
    assert.deepEqual(disclosureReviewReadiness(held.draft), {
        kind: 'waiting',
        reasons: ['The draft needs an authorized risk evidence source for this reporting period.'],
    });
});

test('refused exports and incomplete readiness metadata do not imply a ready draft', () => {
    assert.deepEqual(disclosureReviewReadiness(disclosureCase(archive, 'held').package), { kind: 'unavailable' });
    assert.deepEqual(disclosureReviewReadiness({ status: 'draft', specific: { missingInformation: [] } }), { kind: 'unavailable' });
    assert.deepEqual(disclosureReviewReadiness({
        status: 'draft', specific: { missingInformation: [], approvalBlockedReasons: ['other_gap'] },
    }), {
        kind: 'waiting',
        reasons: ['The saved draft records another unresolved requirement. Inspect its evidence checks before review.'],
    });
});
