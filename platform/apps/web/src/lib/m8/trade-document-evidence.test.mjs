import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    readTradeDocumentEvidence, tradeDocumentEvidenceHref, tradeDocumentSelection, tradeDraftSha256,
} from './trade-document-evidence.ts';

const bytes = readFileSync(new URL('./trade-document-conflict.json', import.meta.url));
const evidence = readTradeDocumentEvidence();
const transport = 'MATCH-TRANSPORT-MASS';
const inspection = 'MATCH-INSPECTION-MASS';
const bill = 'lantern-bill.quantity';
const certificate = 'lantern-inspection.quantity';
const select = (rule, source) => tradeDocumentSelection(evidence, rule, source);

test('the fixture is byte-identical to the retained draft and rejects substituted versions', () => {
    assert.equal(createHash('sha256').update(bytes).digest('hex'), tradeDraftSha256);
    assert.deepEqual(evidence.discrepancies.map(row => row.ruleId), [transport, inspection]);
    const substituted = JSON.parse(bytes);
    substituted.fieldEvidence[0].citation.receivedPage = 2;
    assert.throws(() => readTradeDocumentEvidence(substituted), /differs from its retained evidence/);
});

test('a shared page retains different originating discrepancies', () => {
    const first = select(transport, bill);
    const second = select(inspection, bill);
    assert.equal(first.kind, 'annotation');
    assert.equal(second.kind, 'annotation');
    assert.deepEqual(first.annotation, second.annotation);
    assert.equal(first.annotation.receivedPage, 2);
    assert.equal(first.annotation.manifestPage, 2);
    assert.deepEqual(first.annotation.bbox, ['0.39000000', '0.67000000', '0.78000000', '0.73000000']);
    assert.equal(first.annotation.pageAvailable, true);
    assert.notEqual(first.finding.ruleId, second.finding.ruleId);
    assert.equal(tradeDocumentEvidenceHref(second.finding.ruleId), '/reports/trade-document-evidence?rule=MATCH-INSPECTION-MASS');
});

test('a simulated inaccessible page preserves its citation and originating discrepancy', () => {
    const { annotation, finding, kind } = select(inspection, certificate);
    assert.equal(kind, 'annotation');
    assert.equal(annotation.pageAvailable, false);
    assert.equal(annotation.receivedPage, 1);
    assert.equal(annotation.manifestPage, 1);
    assert.equal(annotation.declaredArtifactSha256, '95e819834c90a2ed858e6f8317fd137b4a579810867377bc9484561f13fc9e69');
    assert.equal(annotation.declaredPageSha256, 'ff10b2f21da7d5463d771da2d900715eda8a8df616fcda527e32221ee931fbbc');
    assert.equal(finding.ruleId, inspection);
    assert.equal(select(transport, certificate).kind, 'unknown-source');
    assert.equal(select(undefined, bill).kind, 'unknown-finding');
    assert.equal(select([transport, inspection], bill).kind, 'unknown-finding');
    assert.equal(select(inspection, [bill, certificate]).kind, 'unknown-source');
});
