import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readVendorCases, selectVendorCase, vendorCaseAttemptSha256, vendorCaseObservationSha256 } from './vendor-case-triage.ts';

const root = new URL('../../../../../evaluation/results/', import.meta.url);
const attemptBytes = readFileSync(new URL('gfm09-reviewer-case/attempt-1.json', root));
const attempt = JSON.parse(attemptBytes);
const receipt = JSON.parse(readFileSync(new URL('gfm09-reviewer-case/authorized-readback.json', root)));
const [unscored, stale, resolved] = readVendorCases();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('case projection keeps the failed reviewer attempt, authorized observation and inconclusive incident archive', () => {
    const historical = readFileSync(new URL('gfm09-vendor-incident-replay/final-attempt-1.json', root));
    assert.equal(sha(attemptBytes), vendorCaseAttemptSha256);
    assert.equal(attempt.status, 'failed');
    assert.equal(attempt.checksMatched, 35);
    assert.equal(receipt.observationSha256, vendorCaseObservationSha256);
    assert.equal(sha(historical), attempt.observation.historical.sha256);
    assert.equal(attempt.observation.historical.status, 'inconclusive');
    const substituted = structuredClone(attempt.observation);
    substituted.sources['main-material'].sourceVersion = 'unrelated-source';
    assert.throws(() => readVendorCases(substituted), /differs from the retained observation/);
});

test('unscored and stale cases retain exact score and unavailable source states', () => {
    assert.equal(unscored.proposedScore, null);
    assert.deepEqual(unscored.publishedScore, { numerator: '3', denominator: '10' });
    assert.equal(unscored.ruleVersion, 'cyber-only-1');
    assert.deepEqual(unscored.sources.find(row => row.metadata === null), {
        id: 'boreal-current-cyber', label: 'Current cyber assessment',
        use: 'Unavailable at assessment cutoff', metadata: null,
    });
    assert.deepEqual(stale.proposedScore, { numerator: '9', denominator: '20' });
    assert.deepEqual(stale.publishedScore, { numerator: '3', denominator: '20' });
    assert.equal(stale.ruleVersion, 'review-rule-3');
    assert.equal(stale.contributions.cyber, null);
    assert.equal(stale.sources.find(row => row.id === 'cyber-expired').use, 'Expired · excluded');
    assert.deepEqual(stale.sources.find(row => row.id === 'main-material').metadata, {
        sourceId: 'synthetic-incident-log', sourceVersion: '2026-11-06-r1',
        observedOn: '2026-11-04', availableOn: '2026-11-06',
    });
});

test('the resolved display has a separate selection and preserves the original open case', () => {
    const cases = [unscored, stale, resolved];
    assert.equal(selectVendorCase(cases, undefined).kind, 'queue');
    assert.equal(selectVendorCase(cases, [stale.id, resolved.id]).kind, 'unavailable');
    assert.equal(selectVendorCase(cases, 'absent').kind, 'unavailable');
    assert.equal(selectVendorCase(cases, stale.id).selected.review.state, 'open');
    assert.equal(selectVendorCase(cases, resolved.id).selected.review.state, 'resolved');
    assert.equal(resolved.review.scope, 'simulated');
    assert.equal(resolved.assessmentCaseId, stale.id);
    assert.deepEqual(resolved.sources, stale.sources);
    assert.deepEqual(resolved.publishedScore, stale.publishedScore);
});
