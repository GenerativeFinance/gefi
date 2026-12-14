import { createHash } from 'node:crypto';
import { canonical } from '@gefi/schemas/domain/common';
import { z } from 'zod';
import retainedDraft from './trade-document-conflict.json' with { type: 'json' };

export const tradeEvidencePath = '/reports/trade-document-evidence';
export const tradeDraftSha256 = '97586b8b9300c8583a44a6e4f9313b6919466665cec2a3bc65122127b8f497ba';
const withheldPageSha256 = 'ff10b2f21da7d5463d771da2d900715eda8a8df616fcda527e32221ee931fbbc';
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const coordinate = z.string().regex(/^(0\.\d{8}|1\.00000000)$/);
const bounds = z.tuple([coordinate, coordinate, coordinate, coordinate])
    .refine(([left, top, right, bottom]) => Number(left) < Number(right) && Number(top) < Number(bottom));
const citation = z.object({
    documentId: z.string().min(1),
    field: z.string().min(1),
    declaredArtifactSha256: sha256,
    declaredPageSha256: sha256,
    receivedPage: z.number().int().positive(),
    manifestPage: z.number().int().positive().nullable(),
    bbox: bounds,
});
const draft = z.object({
    model: z.literal('GF-M13'),
    modelVersion: z.literal('trade-document-review-1.0.0'),
    reviewState: z.literal('draft'),
    exportApproval: z.literal('not_recorded'),
    experimentStatus: z.literal('not_run'),
    sourceIdentity: z.literal('caller_declared_ocr_and_page_metadata'),
    fieldEvidence: z.array(z.object({
        documentId: z.string(), field: z.string(), documentType: z.string(),
        status: z.string(), rawValue: z.string(), citation,
    })),
    findings: z.array(z.object({
        stage: z.string(), ruleId: z.string(), status: z.string(), ruleCitation: z.string(),
        sources: z.array(citation),
    })),
});

export function readTradeDocumentEvidence(input: unknown = retainedDraft) {
    if (createHash('sha256').update(canonical(input)).digest('hex') !== tradeDraftSha256)
        throw new Error('The synthetic draft differs from its retained evidence.');

    const { modelVersion, fieldEvidence, findings } = draft.parse(input);
    const discrepancies = findings.filter(row => row.stage === 'reconciliation' && row.status === 'discrepancy');
    if (new Set(discrepancies.map(row => row.ruleId)).size !== discrepancies.length)
        throw new Error('The draft repeats a discrepancy identity.');

    return { modelVersion, discrepancies: discrepancies.map(row => ({
        ruleId: row.ruleId,
        ruleCitation: row.ruleCitation,
        sources: row.sources.map(ref => {
            const evidence = fieldEvidence.filter(field =>
                field.documentId === ref.documentId && field.field === ref.field &&
                field.status === 'eligible_for_reconciliation' && canonical(field.citation) === canonical(ref));
            if (evidence.length !== 1)
                throw new Error('The discrepancy has no unique accepted annotation for its exact source.');
            return {
                ...ref,
                key: `${ref.documentId}.${ref.field}`,
                documentType: evidence[0].documentType,
                rawValue: evidence[0].rawValue,
                // This only simulates a withheld page in the public synthetic fixture.
                pageAvailable: ref.declaredPageSha256 !== withheldPageSha256,
            };
        }),
    })) };
}

type QueryValue = string | string[] | undefined;
export type TradeDocumentEvidence = ReturnType<typeof readTradeDocumentEvidence>;

export function tradeDocumentSelection(evidence: TradeDocumentEvidence, rule: QueryValue, source: QueryValue) {
    if (rule === undefined && source === undefined)
        return { kind: 'list' } as const;
    const finding = evidence.discrepancies.find(row => row.ruleId === rule);
    if (!finding)
        return { kind: 'unknown-finding' } as const;
    if (source === undefined)
        return { kind: 'finding', finding } as const;
    const annotation = finding.sources.find(row => row.key === source);
    if (!annotation)
        return { kind: 'unknown-source', finding } as const;
    return { kind: 'annotation', finding, annotation } as const;
}

export function tradeDocumentEvidenceHref(ruleId: string, source?: string) {
    const params = new URLSearchParams({ rule: ruleId });
    if (source)
        params.set('source', source);
    return `${tradeEvidencePath}?${params}`;
}
