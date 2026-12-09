import { z } from 'zod';
import { canonical } from '@gefi/schemas/domain/common';
import pin from './disclosure-lineage-manifest.json' with { type: 'json' };
import readinessFixture from './disclosure-readiness-fixture.json' with { type: 'json' };
const fact = z.looseObject({ id: z.string(), metric: z.string(), value: z.string().nullable(), unit: z.string(), currency: z.string().nullable() });
const draftBody = z.looseObject({ capability: z.literal('disclosure-drafter'), attemptId: z.string(), parentDraftId: z.string().nullable(),
    context: z.looseObject({ period: z.object({ start: z.string(), end: z.string() }), configuration: z.record(z.string(), z.unknown()) }),
    draft: z.looseObject({ facts: z.array(fact) }), specific: z.record(z.string(), z.unknown()) });
const record = z.object({ id: z.string(), organizationId: z.string(), modelId: z.string(), projectId: z.string(), kind: z.enum(['attempt', 'draft', 'review']), body: z.record(z.string(), z.unknown()), sha256: z.string(), createdBy: z.string(), createdAt: z.string() });
const response = z.looseObject({ id: z.string(), digest: z.string(), status: z.enum(['draft', 'approved', 'rejected']), watermark: z.enum(['DRAFT', 'REVIEWED']), draft: z.looseObject({ facts: z.array(fact) }), specific: z.record(z.string(), z.unknown()), distribution: z.literal('not_performed') });
const item = z.object({ id: z.string(), label: z.string(), draftId: z.string().nullable(), request: z.object({ recipientSubject: z.string(), approvedOnly: z.boolean() }).nullable(), status: z.number().int(), responseText: z.string(), responseSha256: z.string(), reviewEvents: z.array(record) });
const archive = z.object({ version: z.literal('disclosure-lineage-reference-v1'), scope: z.literal('public_synthetic_component'), sourceRevision: z.string(), cases: z.array(item), records: z.array(record), limitations: z.array(z.string()) });
const reviewEvidence = z.object({
    missingInformation: z.array(z.object({ role: z.string().min(1), status: z.string().min(1) })),
    approvalBlockedReasons: z.array(z.string().min(1)),
});
export type DisclosureArchive = z.infer<typeof archive>;
export const disclosureArchivePin = pin;
export const evidenceWaitingSelection = 'waiting-evidence';
export const disclosureReadinessFixture = readinessFixture;

export function disclosureReviewReadiness(draft: { status: string; specific: unknown } | null) {
    if (draft?.status !== 'draft')
        return { kind: 'unavailable' } as const;
    const evidence = reviewEvidence.safeParse(draft.specific);
    if (!evidence.success)
        return { kind: 'unavailable' } as const;
    const { missingInformation, approvalBlockedReasons } = evidence.data;
    if (!missingInformation.length && !approvalBlockedReasons.length)
        return { kind: 'ready' } as const;
    const missing = new Set(approvalBlockedReasons);
    for (const entry of missingInformation) {
        if (entry.status === 'missing_source')
            missing.add(`missing_${entry.role}`);
    }
    const reasons: string[] = [];
    if (missing.delete('missing_risk_evidence'))
        reasons.push('The draft needs an authorized risk evidence source for this reporting period.');
    if (missing.delete('missing_approved_financials'))
        reasons.push('The draft needs an approved financial source for this reporting period.');
    if (missing.size || missingInformation.some(entry => entry.status !== 'missing_source'))
        reasons.push('The saved draft records another unresolved requirement. Inspect its evidence checks before review.');
    return { kind: 'waiting', reasons } as const;
}
export async function bytesSha(text: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join(''); }
/** Reads only this build's public component reference. Not private evidence admission. */
export async function readDisclosureArchive(text: string) {
    if (new TextEncoder().encode(text).length !== pin.bytes || await bytesSha(text) !== pin.sha256)
        throw new Error('Reference bytes differ from the published archive. No disclosure is shown.');
    const a = archive.parse(JSON.parse(text));
    if (new Set(a.cases.map(c => c.id)).size !== a.cases.length || new Set(a.records.map(r => r.id)).size !== a.records.length)
        throw new Error('Duplicate lineage identity.');
    for (const row of a.records)
        if (await bytesSha(canonical(row.body)) !== row.sha256)
            throw new Error('Saved record digest mismatch.');
    for (const c of a.cases) {
        if (await bytesSha(c.responseText) !== c.responseSha256)
            throw new Error('Returned package bytes changed.');
        if (c.status !== 200)
            continue;
        const p = response.parse(JSON.parse(c.responseText));
        const saved = a.records.find(r => r.id === c.draftId && r.kind === 'draft');
        if (!saved || p.id !== saved.id || p.digest !== saved.sha256)
            throw new Error('Export does not name the selected saved revision.');
        const b = draftBody.parse(saved.body);
        if (canonical(p.draft) !== canonical(b.draft) || canonical(p.specific) !== canonical(b.specific))
            throw new Error('Exported facts differ from selected revision.');
        if ((p.status === 'approved') !== (p.watermark === 'REVIEWED'))
            throw new Error('Review label mismatch.');
        for (const r of c.reviewEvents)
            if (r.body.draftId !== saved.id || r.body.draftDigest !== saved.sha256 || await bytesSha(canonical(r.body)) !== r.sha256)
                throw new Error('Review belongs to another revision.');
        if (p.status === 'approved' && !c.reviewEvents.some(r => r.body.decision === 'approve' && r.createdBy !== saved.createdBy))
            throw new Error('No independent fixture review event.');
    }
    return a;
}
export function disclosureSelection(value: string | string[] | undefined) {
    if (value === undefined)
        return 'reviewed-original';
    if (Array.isArray(value))
        return null;
    return ['reviewed-original', 'corrected-draft', 'corrected-reviewed', 'revision-draft', evidenceWaitingSelection, 'held', 'unavailable'].includes(value) ? value : null;
}
export function disclosureCase(a: DisclosureArchive, id: string) {
    const c = a.cases.find(c => c.id === id);
    if (!c)
        throw new Error('Unknown reference case.');
    if (c.status !== 200)
        return { item: c, package: null, saved: null, attempt: null, body: null };
    const saved = a.records.find(r => r.id === c.draftId && r.kind === 'draft')!;
    const body = draftBody.parse(saved.body);
    return { item: c, package: response.parse(JSON.parse(c.responseText)), saved, body, attempt: a.records.find(r => r.id === body.attemptId && r.kind === 'attempt') ?? null };
}
