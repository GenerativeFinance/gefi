import { createHash } from 'node:crypto';
import { canonical } from '@gefi/schemas/domain/common';
import attempt from '../../../../../evaluation/results/gfm09-reviewer-case/attempt-1.json' with { type: 'json' };

export const vendorCasePath = '/governance/vendor-cases';
export const vendorCaseAttemptSha256 = '810528f0034ad81ef417326c4a43271a87ac2f960dae263d2bf8e5cb7250bb69';
export const vendorCaseObservationSha256 = 'd0b1bba5b06933626709db6613d7264a952bb3c4ada47c13d6c5105d79ab03be';
export const vendorCaseEvidenceUrl = 'https://github.com/GenerativeFinance/gefi/tree/e48df393146410b74c2c88ef9d692d7fa728ef09/platform/evaluation/results/gfm09-reviewer-case';
type Observation = typeof attempt.observation;
type SourceMetadata = Observation['sources'][keyof Observation['sources']];
type Source = {
    id: string;
    label: string;
    use: 'Used in assessment' | 'Historical context' | 'Expired · excluded';
    metadata: SourceMetadata;
} | {
    id: string;
    label: string;
    use: 'Unavailable at assessment cutoff';
    metadata: null;
};

export function readVendorCases(observation: Observation = attempt.observation) {
    if (createHash('sha256').update(canonical(observation)).digest('hex') !== vendorCaseObservationSha256)
        throw new Error('Vendor case evidence differs from the retained observation.');

    const { portfolio, unscored } = observation;
    const retainedSources: Record<string, SourceMetadata> = observation.sources;
    function source(id: string, label: string, use: Exclude<Source['use'], 'Unavailable at assessment cutoff'>): Source {
        const metadata = retainedSources[id];
        if (!metadata)
            throw new Error('Vendor case cites an unknown source record.');
        return { id, label, use, metadata };
    }
    const pending = { state: 'open' } as const;
    const aurora = {
        id: portfolio.caseId,
        assessmentCaseId: portfolio.caseId,
        title: 'Aurora · material incident',
        summary: 'Stale cyber evidence',
        review: pending,
        reason: 'The proposed score change met the recorded review threshold. The expired cyber assessment was excluded.',
        modelVersion: observation.producerOutputs.portfolio.version,
        openedOn: portfolio.case.openedOn,
        ruleVersion: portfolio.case.ruleVersion,
        proposedScore: portfolio.case.proposedScore,
        publishedScore: portfolio.held.publishedScore,
        contributions: portfolio.contributions,
        sources: [
            ...portfolio.incidentSourceIds.map(id => source(id, 'Material incident', 'Used in assessment')),
            source(portfolio.selectedFinancial.evidenceId, 'Financial assessment', 'Used in assessment'),
            source(portfolio.staleCyber.evidenceId, 'Cyber assessment', 'Expired · excluded'),
            source('prior-aurora-main', 'Previous assessment', 'Historical context'),
        ],
    };
    const boreal = {
        id: unscored.caseId,
        assessmentCaseId: unscored.caseId,
        title: 'Boreal · unscored assessment',
        summary: 'Proposed score unavailable',
        review: pending,
        reason: 'The only positive-weight evidence had expired. No current evidence could contribute a score.',
        modelVersion: observation.producerOutputs.unscored.version,
        openedOn: unscored.case.openedOn,
        ruleVersion: unscored.case.ruleVersion,
        proposedScore: unscored.explanation.candidateScore,
        publishedScore: unscored.explanation.publishedScore,
        contributions: null,
        sources: [
            source('boreal-stale', 'Cyber assessment', 'Expired · excluded'),
            { id: 'boreal-current-cyber', label: 'Current cyber assessment', use: 'Unavailable at assessment cutoff', metadata: null } satisfies Source,
            source('prior-boreal-cache', 'Previous assessment', 'Historical context'),
        ],
    };
    // A separate UI example exercises resolved display without altering the retained open case.
    const resolved = {
        ...aurora,
        id: 'practice-aurora-resolution',
        title: 'Aurora · resolution example',
        summary: 'Simulated resolution',
        review: { state: 'resolved', resolvedOn: '2026-11-22', scope: 'simulated' } as const,
    };
    return [boreal, aurora, resolved];
}

export function selectVendorCase(cases: ReturnType<typeof readVendorCases>, id: string | string[] | undefined) {
    if (id === undefined)
        return { kind: 'queue' } as const;
    const selected = cases.find(row => row.id === id);
    return selected ? { kind: 'case', selected } as const : { kind: 'unavailable' } as const;
}
