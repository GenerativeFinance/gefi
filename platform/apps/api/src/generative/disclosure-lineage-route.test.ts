/** Route conformance on public synthetic facts. Not language or delivery evaluation. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createMemoryStore, memoryRepository } from '@gefi/db';
import { createApp } from '../index.js';
import type { ApiSecurity } from '../authorization.js';
import { GroundingPayload, hash, type SourceBundle } from './grounding.js';
import { disclosurePolicyFor, paragraphDigest } from './disclosure.js';
import type { GroundedOptions } from './service.js';
import { sourceBundle } from './test-support.js';
const worked = JSON.parse(readFileSync(new URL('../../../../docs/financial/examples/disclosure-approved-chain.json', import.meta.url), 'utf8'));
const tenant = 'synthetic-disclosure', project = 'lineage-project';
const modelId = '00000000-0000-4000-8000-000000000080';
const subjects: Record<string, string> = { author: 'github|1481', reviewer: 'github|1482', recipient: 'github|1483', outsider: 'github|1484' };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
async function fixture({ planner = true, backend = true, missingRisk = false, contradiction = false } = {}) {
    const state = createMemoryStore(), createdAt = new Date('2026-12-08T00:00:00Z');
    for (const [id, subject] of Object.entries(subjects)) {
        state.users.push({ id, email: `${id}@example.invalid`, displayName: id, identitySubject: subject, disabledAt: null, createdAt });
        state.memberships.push({ id, userId: id, organizationId: tenant, role: id === 'author' ? 'analyst' : id === 'reviewer' ? 'reviewer' : 'viewer', createdAt });
    }
    state.models.push({ id: modelId, projectId: project, organizationId: tenant, name: 'Synthetic disclosure lineage', version: 1, status: 'draft', contentHash: null, createdAt, updatedAt: createdAt });
    const memory = memoryRepository(state), repository = { ...memory, transaction<T>(id: string | null, work: Parameters<typeof memory.transaction<T>>[1]) {
            if (id !== tenant)
                throw new Error('fixture_tenant_mismatch');
            return memory.transaction(null, work);
        } };
    const sources = new Map<string, SourceBundle>();
    const corrected = GroundingPayload.parse(worked.expected.financialsPayload);
    const original = GroundingPayload.parse({ ...corrected, facts: corrected.facts.filter(f => ['current-net_income', 'comparative-net_income', 'change-net_income'].includes(f.id)).map(f => f.id === 'comparative-net_income' ? { ...f, value: '400', qualifiers: ['comparative_prior_period', 'version_fy2025-v1'] } :
            f.id === 'change-net_income' ? { ...f, value: '100' } : f) });
    const basic = (facts: GroundingPayload['facts'] = []) => GroundingPayload.parse({ period: corrected.period, facts, paragraphs: [], limitations: ['Synthetic component fixture; not legal advice.'] });
    await put('financial-v1', original, 'financials');
    await put('prior_filing', GroundingPayload.parse(worked.expected.priorFilingPayload), 'prior_filing');
    await put('requirements', basic([{ id: 'sections', metric: 'fixture_sections', value: '1', unit: 'requirement_count', currency: null, basis: 'requirement', severity: 'normal', missingReason: null, qualifiers: [] }]), 'requirements');
    if (!missingRisk)
        await put('risk', basic([{ id: 'risk', metric: 'fixture_risk', value: '1', unit: 'risk_indicator', currency: null, basis: 'historical', severity: 'normal', missingReason: null, qualifiers: [] },
            // Same figure, period, unit and quantity as the approved financials, with another value.
            ...(contradiction ? [{ ...original.facts.find(f => f.id === 'current-net_income')!, value: '1' }] : [])]), 'risk');
    async function put(id: string, payload: GroundingPayload, role: string) {
        sources.set(id, await sourceBundle(tenant, project, id, payload, { evidenceRole: role, reviewed: true, jurisdiction: 'CH', filingType: 'annual', requirementsVersion: 'fixture-v1', effectiveFrom: '2026-01-01', effectiveUntil: '2027-01-01' }));
    }
    let recipientAllowed = true, reviewerAllowed = true, financialId = 'financial-v1';
    const citation = () => ({ sourceId: financialId, factId: 'current-net_income', unit: 'currency_amount', currency: 'USD' });
    // A supplied risk source must be cited by a redline, or approval is blocked as an omitted risk section.
    const riskCitation = { sourceId: 'risk', factId: 'risk', unit: 'risk_indicator', currency: null };
    const plan = () => ({ citations: [citation(), { ...citation(), factId: 'comparative-net_income' }, ...(missingRisk ? [] : [riskCitation])], quotes: [] });
    const options: GroundedOptions = { sourceRevision: '6625746095e8f4ce96f0085d9c2d002ed41f4d4f',
        resolveAdmission: (_s, actor, p) => ({ subjectId: actor.userId, tenantId: tenant,
            projectIds: p === project && actor.userId !== 'outsider' && (actor.userId !== 'recipient' || recipientAllowed) ? [project] : [],
            permissions: ['runs:read', 'evidence:read', 'drafts:read', 'disclosures:CH:read', ...(actor.userId === 'author' ? ['drafts:write', 'drafts:export'] : []), ...(actor.userId === 'reviewer' && reviewerAllowed ? ['drafts:review'] : [])] }),
        loadSource: (_s, a, id) => a.projectIds.includes(project) ? sources.get(id) : undefined,
        policies: { 'disclosure-drafter': disclosurePolicyFor(() => createdAt) }, planner: planner ? async () => plan() : undefined };
    const security: ApiSecurity = { mode: 'authenticated', identityEnvironment: 'dev', audience: 'synthetic-disclosure-lineage', verifyIdentity: async (req) => {
            const actor = req.headers.get('authorization')?.replace('Bearer gho_', '') ?? '';
            return { active: true, credential_type: 'user', claims: { iss: 'https://github.com', sub: subjects[actor], aud: 'synthetic-disclosure-lineage', iat: Math.floor(Date.now() / 1000) - 1, exp: Math.floor(Date.now() / 1000) + 60 } };
        } };
    const app = createApp(repository, tenant, security, undefined, undefined, undefined, undefined, undefined, undefined, backend ? options : undefined);
    const request = (path: string, body?: unknown, actor = 'author') => app.request('/v1/generative/' + path, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: 'Bearer gho_' + actor, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const generate = async (parentAttemptId: string | null = null) => {
        const response = await request('attempts', { capability: 'disclosure-drafter', question: 'Assemble pinned synthetic financial facts.', proofRequired: false, parentAttemptId,
            context: { modelId, projectId: project, period: corrected.period, units: ['currency_amount', 'percent', 'flag', 'requirement_count', 'risk_indicator'], sourceIds: [...sources.keys()].filter(id => !id.startsWith('financial-') || id === financialId),
                configuration: { filingType: 'annual', jurisdiction: 'CH', requirementsVersion: 'fixture-v1', priorFilingSourceId: 'prior_filing', priorPeriod: worked.input.priorPeriod,
                    redlines: [{ paragraphId: 'mdna-results', beforeDigest: paragraphDigest(worked.expected.priorFilingPayload.paragraphs[0].text), citations: plan().citations }] } } });
        expect(response.status).toBe(200);
        return response.json();
    };
    const approve = (id: string) => request(`drafts/${id}/reviews`, { decision: 'approve', reason: 'Independent synthetic fixture event; not professional review.' }, 'reviewer');
    const exportTo = (id: string, approvedOnly = true, recipientSubject = subjects.recipient) => request(`drafts/${id}/exports`, { recipientSubject, approvedOnly });
    const snapshot = (id: string) => structuredClone(state.groundedRecords.find(r => r.id === id)!);
    return { state, sources, request, generate, approve, exportTo, snapshot, plan,
        correct: async () => { financialId = 'financial-v2'; await put(financialId, corrected, 'financials'); },
        substitute: () => put('financial-v1', corrected, 'financials'), revokeRecipient: () => { recipientAllowed = false; }, revokeReviewer: () => { reviewerAllowed = false; } };
}
type Capture = {
    id: string;
    label: string;
    draftId: string | null;
    request: {
        recipientSubject: string;
        approvedOnly: boolean;
    } | null;
    status: number;
    responseText: string;
    responseSha256: string;
    reviewEvents: unknown[];
};
it('retains exact reviewed revision, corrected retry and same-source revision without inherited approval', async () => {
    const f = await fixture(), captures: Capture[] = [];
    async function capture(id: string, label: string, draftId: string | null, response: Response, request: Capture['request']) {
        const responseText = await response.text();
        captures.push({ id, label, draftId, request, status: response.status, responseText, responseSha256: sha(responseText), reviewEvents: structuredClone(f.state.groundedRecords.filter(r => r.kind === 'review' && r.body.draftId === draftId)) });
        return JSON.parse(responseText);
    }
    const req = { recipientSubject: subjects.recipient, approvedOnly: true };
    const first = await f.generate();
    expect((await f.approve(first.draftId)).status).toBe(200);
    const old = f.snapshot(first.draftId), oldReviews = structuredClone(f.state.groundedRecords.filter(r => r.kind === 'review'));
    const exported = await capture('reviewed-original', 'Reviewed original', first.draftId, await f.exportTo(first.draftId), req);
    expect(exported).toMatchObject({ id: old.id, digest: old.sha256, status: 'approved', watermark: 'REVIEWED', distribution: 'not_performed' });
    expect(exported.period).toEqual(worked.input.currentPeriod);
    expect(exported.specific).toEqual(old.body.specific);
    expect(exported.draft.watermark).toBe('DRAFT');
    expect(exported.draft.facts.find((r: {
        id: string;
    }) => r.id === 'comparative-net_income').value).toBe('400');
    expect(hash(old.body)).toBe(old.sha256);
    expect(sha(captures[0].responseText)).not.toBe(old.sha256);
    // The request destination is not a server-recorded artifact/delivery receipt.
    expect(exported.recipientSubject).toBeUndefined();
    expect(exported.deliveryReceipt).toBeUndefined();
    await f.correct();
    const second = await f.generate(first.attemptId);
    expect(second.draftId).not.toBe(first.draftId);
    const attempt = f.state.groundedRecords.find(r => r.id === second.attemptId)!;
    expect(attempt.body.parentAttemptId).toBe(first.attemptId);
    const corrected = f.snapshot(second.draftId);
    expect(corrected.body.parentDraftId).toBeNull();
    expect((await f.exportTo(second.draftId)).status).toBe(409);
    const draft = await capture('corrected-draft', 'Correction awaiting review', second.draftId, await f.exportTo(second.draftId, false), { ...req, approvedOnly: false });
    expect(draft).toMatchObject({ status: 'draft', watermark: 'DRAFT' });
    expect(draft.draft.facts.find((r: {
        id: string;
    }) => r.id === 'comparative-net_income').value).toBe('390');
    expect((await f.approve(second.draftId)).status).toBe(200);
    await capture('corrected-reviewed', 'Correction independently reviewed', second.draftId, await f.exportTo(second.draftId), req);
    const revisedResponse = await f.request(`drafts/${second.draftId}/revisions`, { ...f.plan(), quotes: [{ sourceId: 'prior_filing', paragraphId: 'liquidity' }] });
    expect(revisedResponse.status).toBe(200);
    const revised = await revisedResponse.json();
    expect(f.snapshot(revised.id).body.parentDraftId).toBe(second.draftId);
    expect(revised.status).toBe('draft');
    await capture('revision-draft', 'New source selection awaiting review', revised.id, await f.exportTo(revised.id, false), { ...req, approvedOnly: false });
    expect((await f.exportTo(revised.id)).status).toBe(409);
    expect(f.snapshot(first.draftId)).toEqual(old);
    expect(f.state.groundedRecords.filter(r => r.kind === 'review' && r.body.draftId === first.draftId)).toEqual(oldReviews);
    const oldRead = await f.request(`drafts/${first.draftId}`);
    expect(oldRead.status).toBe(200);
    expect((await oldRead.json()).digest).toBe(old.sha256);
    for (const c of captures) {
        if (c.status === 200)
            expect(JSON.parse(c.responseText).digest).toBe(f.snapshot(c.draftId!).sha256);
    }
    expect(f.state.groundedRecords.every(r => ['attempt', 'draft', 'review'].includes(r.kind))).toBe(true);
    const held = await fixture({ missingRisk: true }), h = await held.generate();
    expect((await held.approve(h.draftId)).status).toBe(409);
    const heldResponse = await held.exportTo(h.draftId);
    expect(heldResponse.status).toBe(409);
    await capture('held', 'Held: unresolved review', h.draftId, heldResponse, req);
    const unavailable = await fixture({ backend: false });
    const ur = await unavailable.request(`drafts/${first.draftId}/exports`, req);
    expect(ur.status).toBe(503);
    await capture('unavailable', 'Delivery backend unavailable', null, ur, req);
    const archive = { version: 'disclosure-lineage-reference-v1', scope: 'public_synthetic_component', sourceRevision: optionsSourceRevision,
        cases: captures, records: structuredClone(f.state.groundedRecords), limitations: ['Synthetic identity/scope/planner and serialized in-memory repository. No PostgreSQL or production authorization acceptance.', 'REVIEWED is a synthetic independent API event, not legal approval.', 'No durable artifact identity or destination record; distribution not_performed.', '#795 omission result and original studies unchanged.'] };
    if (process.env.GEFI_DISCLOSURE_LINEAGE_ARCHIVE)
        writeFileSync(process.env.GEFI_DISCLOSURE_LINEAGE_ARCHIVE, JSON.stringify(archive, null, 2) + '\n', { flag: 'wx' });
});
const optionsSourceRevision = '6625746095e8f4ce96f0085d9c2d002ed41f4d4f';
it('blocks substituted old financial source while retaining its saved review history', async () => {
    const f = await fixture(), d = await f.generate();
    expect((await f.approve(d.draftId)).status).toBe(200);
    const before = structuredClone(f.state.groundedRecords);
    await f.substitute();
    for (const r of [await f.request(`drafts/${d.draftId}`), await f.exportTo(d.draftId)]) {
        expect(r.status).toBe(409);
        expect(await r.json()).toEqual({ error: 'stale_source_citation' });
    }
    expect(f.state.groundedRecords).toEqual(before);
});
it('requires the current recipient and reviewer authority for reviewed export', async () => {
    const f = await fixture(), d = await f.generate();
    expect((await f.approve(d.draftId)).status).toBe(200);
    expect((await f.exportTo(d.draftId, true, subjects.outsider)).status).toBe(403); // recipient scope denial is an explicit 403 (memo export binding), no package
    f.revokeRecipient();
    expect((await f.exportTo(d.draftId)).status).toBe(403);
    const g = await fixture(), gd = await g.generate();
    await g.approve(gd.draftId);
    g.revokeReviewer();
    expect((await g.exportTo(gd.draftId)).status).toBe(409);
});
it('missing planner retains blocked attempt without a draft or successful delivery', async () => {
    const f = await fixture({ planner: false }), d = await f.generate();
    expect(d).toMatchObject({ draftId: null, wire: { status: 'blocked', reason: 'model_provider_unavailable' } });
    expect(f.state.groundedRecords.map(r => r.kind)).toEqual(['attempt']);
});
it('unreviewed draft export stays DRAFT and author cannot manufacture its review', async () => {
    const f = await fixture(), d = await f.generate();
    expect((await f.exportTo(d.draftId)).status).toBe(409);
    const r = await f.request(`drafts/${d.draftId}/reviews`, { decision: 'approve', reason: 'self approval' });
    expect(r.status).toBe(403);
    const exported = await (await f.exportTo(d.draftId, false)).json();
    expect(exported).toMatchObject({ watermark: 'DRAFT', status: 'draft', distribution: 'not_performed' });
});
it('refuses approval while the risk source contradicts the approved financials', async () => {
    const f = await fixture({ contradiction: true }), { draftId } = await f.generate();
    const refused = await f.approve(draftId);
    expect([refused.status, await refused.json()]).toEqual([409, { error: 'contradictory_evidence' }]);
    expect(f.state.groundedRecords.some(r => r.kind === 'review')).toBe(false);
    expect((await f.exportTo(draftId)).status).toBe(409);
});
it('reads a draft waiting for risk evidence and refuses approval before recording a decision', async () => {
    const f = await fixture({ missingRisk: true });
    const { draftId, draftDigest } = await f.generate();
    const read = await f.request(`drafts/${draftId}`);
    expect(read.status).toBe(200);
    const draft = await read.json();
    expect(draft).toMatchObject({ id: draftId, digest: draftDigest, status: 'draft' });
    expect(draftDigest).toBe(hash(f.snapshot(draftId).body));
    const { missingInformation, approvalBlockedReasons } = draft.specific;
    expect(missingInformation).toEqual([{ role: 'risk_evidence', status: 'missing_source' }]);
    expect(approvalBlockedReasons).toEqual(['missing_risk_evidence']);

    const attemptedReview = await f.approve(draftId);
    expect(attemptedReview.status).toBe(409);
    const refusal = await attemptedReview.json();
    expect(refusal).toEqual({ error: 'unresolved_evidence_gaps' });
    const recordedReviews = f.state.groundedRecords.filter(r => r.kind === 'review').length;
    expect(recordedReviews).toBe(0);
    expect(await (await f.request(`drafts/${draftId}`)).json()).toEqual(draft);

    const capturePath = process.env.GEFI_DISCLOSURE_READINESS_FIXTURE;
    if (capturePath) {
        const capture = {
            version: 'disclosure-draft-readiness-v1',
            scope: 'public_synthetic_component',
            draft: {
                id: draft.id,
                digest: draft.digest,
                status: draft.status,
                period: draft.context.period,
                specific: { missingInformation, approvalBlockedReasons },
            },
            approvalAttempt: { status: attemptedReview.status, reason: refusal.error, recordedReviews },
        };
        writeFileSync(capturePath, JSON.stringify(capture, null, 2) + '\n', { flag: 'wx' });
    }
});
