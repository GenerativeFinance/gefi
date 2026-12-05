// Local research consumer of the existing owner repositories; no payout authority.
import {bytesDigest, digest, type Admission} from '../../../packages/schemas/src/domain/common.ts';
import {ManifestRepository} from '../../../packages/schemas/src/domain/manifests.ts';
import {EvidenceRepository} from '../../../packages/schemas/src/domain/evidence.ts';

export const METHOD = 'exact-uniform-fixed-predictor-coalition-shapley-v1';
export const REVIEW_POLICY = Object.freeze({
    version: 'gefi.public-synthetic-contribution-review.v1',
    data: 'public_synthetic_only', payments: false, privateEvaluation: false, method: METHOD,
});
export const SCENARIOS = ['baseline', 'manipulated_count', 'duplicate_content_new_identity',
    'sybil_split_same_total_count', 'cohort_without_c'] as const;

/** Admission comes from the owner auth boundary, never from report fields.
 * Artifact identity establishes which producer output was reviewed, not that
 * producer computations are true or that payment/private release is approved.
 */
export async function reviewContribution(context: Admission, runs: ManifestRepository,
    repository: EvidenceRepository, resultId: string, reportBytes: Uint8Array) {
    const result = repository.get(context, resultId);
    const manifest = runs.get(context, result.manifestId);
    const policyDigest = await digest('policy', REVIEW_POLICY);
    if (manifest.body.modelDefinitionId !== 'bounded-contribution-research' ||
        manifest.body.modelVersionId !== 'fixed-predictors-v1' ||
        manifest.body.parameters.reviewPolicy !== REVIEW_POLICY.version ||
        manifest.body.parameters.method !== METHOD ||
        manifest.body.policies.length !== 1 || manifest.body.policies[0] !== policyDigest ||
        manifest.body.datasets.length !== 1 ||
        manifest.body.datasets[0]!.datasetId !== 'public-synthetic' ||
        manifest.body.datasets[0]!.snapshotId !== 'public-synthetic-v1' ||
        manifest.body.datasets[0]!.policyDigest !== policyDigest ||
        JSON.stringify(manifest.body.parameters.scenarios) !== JSON.stringify(SCENARIOS)) {
        throw new Error('contribution_review_policy_mismatch');
    }
    const reference = result.artifacts.find(a => a.role === 'research-report');
    if (!reference) throw new Error('contribution_report_missing');
    const receipt = runs.receipt(context, reference.receiptId);
    // The owner ingest already enforces these bindings. Recheck at consumption.
    if (receipt.manifestId !== manifest.manifestId || receipt.attemptId !== result.attemptId ||
        receipt.runId !== result.wire.runId || receipt.modelVersionId !== manifest.body.modelVersionId ||
        receipt.artifact.bytes !== reportBytes.byteLength || reportBytes.byteLength > manifest.body.ceilings.artifactBytes ||
        receipt.artifact.sha256 !== await bytesDigest(reportBytes)) {
        throw new Error('contribution_report_receipt_mismatch');
    }
    const report = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(reportBytes));
    const {reviewPolicy: _policy, method: _method, protocolDigest, scenarios: _scenarios, ...configuration} = manifest.body.parameters;
    if (report.source_revision !== manifest.body.sourceRevision ||
        report.snapshot_id !== manifest.body.datasets[0]!.snapshotId ||
        report.snapshot_digest !== manifest.body.datasets[0]!.snapshotDigest ||
        report.protocol_digest !== protocolDigest ||
        await digest('configuration', report.configuration) !== await digest('configuration', configuration)) {
        throw new Error('contribution_report_identity_mismatch');
    }
    if (report.method !== METHOD || !report.scenarios ||
        JSON.stringify(Object.keys(report.scenarios).sort()) !== JSON.stringify([...SCENARIOS].sort()) ||
        SCENARIOS.some(name => report.scenarios[name]?.method !== METHOD)) {
        throw new Error('contribution_report_method_mismatch');
    }
    if (report.access_cost?.private_data_read !== false || report.access_cost?.private_epsilon !== null ||
        report.access_cost?.production_disclosure_authorization !== 'unavailable' ||
        report.disclosure_inventory?.private_epsilon !== null ||
        SCENARIOS.some(name => report.scenarios[name]?.cost?.private_epsilon !== null ||
            report.scenarios[name]?.cost?.private_release !== 'unavailable')) {
        throw new Error('contribution_private_evaluation_unavailable');
    }
    // Use the existing permissioned whitelist exporter, including publish permission.
    const domainEvidence = new TextEncoder().encode(JSON.stringify(repository.export(context, resultId, () => true), null, 2));
    const review = {
        sourceRevision: result.wire.sourceRevision, manifestId: manifest.manifestId, resultId,
        attemptId: result.attemptId, policyVersion: REVIEW_POLICY.version, policyDigest,
        protocolDigest, snapshotDigest: manifest.body.datasets[0]!.snapshotDigest,
        evaluationEvidence: {file: 'domain-evidence.json', sha256: await bytesDigest(domainEvidence)},
        researchReport: {receiptId: receipt.id, bytes: reportBytes.byteLength, sha256: receipt.artifact.sha256},
        evaluation: {status: result.wire.status, method: METHOD,
            measures: 'declared_public_synthetic_evaluation_payoff',
            payoff: 'zero-baseline MSE minus uniform coalition MSE', unit: 'synthetic_target^2'},
        allocationReference: {method: 'unverified-declared-sample-weight-share-v1',
            measures: 'allocation_proxy', payoutEligible: false},
        privateEvaluation: {status: 'not_run', epsilon: null},
        payoutApproval: {status: 'not_authorized', reason: 'independent_authorization_required'},
    };
    return {review, domainEvidence};
}
