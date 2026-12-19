import reference from '../../../../../evaluation/fixtures/lease-buy-receipt-context-v1.json' with { type: 'json' };
import worked from '../../../../../docs/financial/examples/lease-buy-worked-example.json' with { type: 'json' };
import { canonical, bytesDigest, digest } from '@gefi/schemas/domain/common';
import { buildManifest } from '@gefi/schemas/domain/manifests';
import { readLeaseComparison, type LeaseComparisonBundle, type LeaseComparisonContext } from './lease-buy-receipt.ts';
import { leaseBuyResultView } from './lease-buy-result.ts';
/** Synthetic accepted-contract fixtures; not admitted project execution receipts. */
export async function leaseReferenceReceipts() {
    const cases = [];
    for (const row of reference.cases) {
        const scope = { tenantId: 'public-reference', projectId: 'lease-context-reference' };
        const manifest = await buildManifest({ schemaVersion: 'gefi.domain.v1', scope, modelDefinitionId: 'lease-vs-buy-analyzer', modelVersionId: 'lease-buy-1_0_0',
            sourceRevision: '6625746095e8f4ce96f0085d9c2d002ed41f4d4f', sourceDigest: reference.sourceSha256, environmentDigest: 'e'.repeat(64),
            engine: { id: 'fixture-python', sha256: 'f'.repeat(64), bytes: 1, mediaType: 'application/octet-stream' }, datasets: [], transforms: [], numericalSemanticsId: 'lease-buy-1_0_0', parameters: { input: row.input, referenceOnly: true }, policies: [await digest('configuration', { referenceOnly: true, economicPolicy: row.input.economicPolicy, servicePolicy: row.input.servicePolicy })],
            ceilings: { cpuSeconds: 1, memoryBytes: 1048576, wallSeconds: 1, artifactBytes: 262144, gpuCount: 0, spendingMicros: '0' }, requestedAssurance: 'none' });
        const runId = await digest('configuration', { reference: row.id }), attemptId = row.id + '-attempt';
        const artifactText = canonical({ runId, attemptId, manifestId: manifest.manifestId, modelVersionId: 'lease-buy-1_0_0', output: row.output });
        const attempt = { id: attemptId, runId, manifestId: manifest.manifestId, parentAttemptId: null, createdAt: '2026-12-08T00:00:00Z' };
        const receipt = { id: row.id + '-receipt', scope, runId, attemptId, manifestId: manifest.manifestId, modelVersionId: 'lease-buy-1_0_0', createdAt: '2026-12-08T00:00:00Z',
            artifact: { id: row.id + '-artifact', sha256: await bytesDigest(new TextEncoder().encode(artifactText)), bytes: new TextEncoder().encode(artifactText).length, mediaType: 'application/json' } };
        const bundle: LeaseComparisonBundle = { manifest, attempt, receipt, artifactText }, expected = { scope, runId, attemptId, manifestId: manifest.manifestId, receiptId: receipt.id, sourceDigest: manifest.body.sourceDigest, sourceRevision: manifest.body.sourceRevision };
        const context = await readLeaseComparison(bundle, expected);
        cases.push({ id: row.id, label: row.label, view: context.view, context, bundle, expected });
    }
    return cases;
}
export function legacyLeaseArtifact() {
    const artifactText = canonical({ runId: 'ae38c1fd11c89f3a53f81ced45fb427e05b41a50c3f230b38320800659b5cf06', attemptId: '72f8ca77-d969-4483-8424-cd6c9cdac27d', manifestId: '84ffa2d8f987234c4006b6fbe87eaf42036a2f732a850de21a0e0e3a5c033b1a', modelVersionId: 'lease-buy-1_0_0', output: worked.expected });
    const context: LeaseComparisonContext = { kind: 'context_unavailable', reason: 'Older #713 artifact: original manifest input, policy revisions and residual context are not supplied. Current example assumptions are not historical context.', receiptId: 'Original receipt not supplied in this archive', artifactDigest: '51fd93a433b81d7a2417a632893f5d4d0e8ff4a40ea53130a024e659f091883c', view: leaseBuyResultView(worked.expected) };
    return { id: 'legacy-artifact', label: 'Older #713 artifact · context unavailable', view: context.view, context, artifactText };
}
