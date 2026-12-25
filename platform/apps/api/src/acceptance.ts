import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GenuineVerifyResultV2, GenuineVerifierErrorV2 } from '@gefi/schemas/verifier-v2';
import { appendAuditEvent } from '@gefi/audit-events';
import type { Repository, MemoryStore, RoundOperation, RoundEffect } from '@gefi/db';
import { canonical } from './contributions';
import { currentPrincipal, authorizeRoute, type Principal } from './authorization';
import { verifyAggregationProof } from './zk-verify-client';
import { canSpend, spendEpsilon } from './privacy-budget';
import { financialProjectAllowed, financialProjectOf } from './project-admission';
const hash = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
const sha = z.string().regex(/^[0-9a-f]{64}$/), uri = z.string().min(1).max(2048);
const contextSchema = z.object({ approved: z.boolean(), policyId: z.string().min(1).max(128), backend: z.string().min(1).max(128), keyId: z.string().min(1).max(128), expectedStatementHash: sha, accountantVersion: z.string().min(1).max(128), privacyMode: z.enum(['simulation', 'approved', 'unavailable']) }).strict();
export type AcceptanceContext = z.infer<typeof contextSchema>;
const preparedSchema = z.object({ ok: z.literal(true), contextHash: sha, proofUri: uri, artifactDigest: sha, simulated: z.boolean() }).strict();
const verifiedSchema = z.object({ verified: z.boolean(), contextHash: sha, statementHash: sha, keyId: z.string(), prover: z.enum(['ezkl', 'deterministic_stub']), proofUri: uri, detail: z.string().max(512) }).strict();
const evaluatedSchema = z.object({ passed: z.boolean(), contextHash: sha, evidenceDigest: sha }).strict();
const publishedSchema = z.object({ published: z.literal(true), contextHash: sha, receiptId: z.string().min(1).max(256), artifactUri: uri }).strict();
const normalizeOutput = (kind: EffectKind, value: Record<string, unknown>) => {
    if (kind === 'verify') {
        const numeric = GenuineVerifyResultV2.safeParse(value);
        if (numeric.success) return numeric.data;
        const unavailable = GenuineVerifierErrorV2.safeParse(value);
        if (unavailable.success) return unavailable.data;
    }
    const parsed = { prepare: preparedSchema, verify: verifiedSchema, evaluate: evaluatedSchema, publish: publishedSchema }[kind].safeParse(value);
    return parsed.success ? parsed.data as Record<string, unknown> : { invalid: true };
};
export type EffectKind = 'prepare' | 'verify' | 'evaluate' | 'publish';
export interface AcceptanceDriver {
    /** Trusted server-side policy resolver. No HTTP body can supply/approve this. */
    context(input: Record<string, unknown>): AcceptanceContext;
    perform(kind: EffectKind, input: Record<string, unknown>, idempotencyKey: string): Promise<Record<string, unknown>>;
    /** Return undefined for an unknown outcome. Never blindly replay an uncertain effect. */
    reconcile?(kind: EffectKind, idempotencyKey: string): Promise<Record<string, unknown> | undefined>;
}
export type AcceptanceOptions = {
    driver?: AcceptanceDriver;
    allowSimulation?: boolean;
    now?: () => number;
    fault?: (point: string) => void;
    leaseMs?: number;
};
type Status = 200 | 202 | 400 | 403 | 404 | 409 | 422 | 503;
export type AcceptanceReply = {
    status: Status;
    body: Record<string, unknown>;
};
class Rejected extends Error {
    constructor(public status: Status, message: string) { super(message); }
}
const reply = (op: RoundOperation): AcceptanceReply => op.stage === 'accepted' ? { status: 200, body: op.result! } : { status: op.httpStatus as Status, body: { operationId: op.id, stage: op.stage, error: op.failure ?? undefined, recoverable: !['accepted', 'failed'].includes(op.stage), reviewRequired: op.stage === 'failed' } };
const defaultDriver = (demo: boolean): AcceptanceDriver => ({
    context: input => ({ approved: false, policyId: demo ? 'explicit-simulation' : 'unconfigured', backend: demo ? 'simulation' : 'unavailable', keyId: demo ? 'simulation' : 'unconfigured', expectedStatementHash: hash(input), accountantVersion: String(input.accountantVersion), privacyMode: demo ? 'simulation' : 'unavailable' }),
    async perform(kind, input, key) {
        if (!demo)
            return { ok: false, error: 'approved_context_unavailable' };
        if (kind === 'prepare')
            return { ok: true, contextHash: input.contextHash, proofUri: `r2://gefi-proofs/agg/${input.roundId}/${String(input.aggregateCommitment).slice(0, 16)}.proof`, artifactDigest: hash({ simulation: key }), simulated: true };
        if (kind === 'verify') {
            const result = await verifyAggregationProof({ roundId: String(input.roundId), aggregateCommitment: String(input.aggregateCommitment), cohortSize: Number(input.cohortSize), minCohortSize: Number(input.minCohortSize), modelVersionHash: String(input.modelVersionHash), proofUri: String(input.proofUri) }, { allowSimulation: true });
            return { verified: result.verified, contextHash: input.contextHash, statementHash: (input.context as AcceptanceContext).expectedStatementHash, keyId: (input.context as AcceptanceContext).keyId, prover: result.prover, proofUri: result.proofUri, detail: result.detail };
        }
        if (kind === 'evaluate')
            return { passed: true, contextHash: input.contextHash, evidenceDigest: hash({ simulation: key }) };
        return { published: true, contextHash: input.contextHash, receiptId: `simulation:${key}`, artifactUri: input.proofUri };
    },
});
/** Durable coordinator. Network/external effects always run OUTSIDE SQL transactions. */
export function acceptanceCoordinator(repository: Repository, tenantId: string | null, demo: boolean, principal: Principal | null, options: AcceptanceOptions = {}) {
    const driver = options.driver ?? defaultDriver(demo), now = options.now ?? Date.now, leaseMs = options.leaseMs ?? 30000;
    if (!Number.isFinite(leaseMs) || leaseMs < 100 || leaseMs > 60000)
        throw new Error('invalid_effect_lease');
    const fault = (point: string) => options.fault?.(point);
    const tx = <T>(work: (state: MemoryStore) => Promise<T>) => repository.transaction(tenantId, async (state) => {
        if (!demo) {
            if (!principal || !tenantId)
                throw new Rejected(403, 'membership_required');
            const current = currentPrincipal(state, principal.subject, tenantId);
            authorizeRoute(current, 'POST', '/v1/federation/rounds/operation/aggregate');
        }
        return work(state);
    });
    function event(state: MemoryStore, op: RoundOperation, kind: string, stage: string, payload: Record<string, unknown> = {}) {
        op.revision++;
        op.stage = stage;
        op.updatedAt = new Date(now());
        state.roundEvents.push({ id: randomUUID(), organizationId: op.organizationId, operationId: op.id, roundId: op.roundId, kind, stage, revision: op.revision, payload, createdAt: new Date(now()) });
    }
    function currentPolicy(input: Record<string, unknown>): boolean {
        const { context, contextHash, ...core } = input;
        try {
            return hash(contextSchema.parse(driver.context(core))) === hash(context);
        }
        catch {
            return false;
        }
    }
    function rosterCurrent(state: MemoryStore, roundId: string): boolean {
        if (demo)
            return true;
        const round = state.trainingRounds.find(r => r.id === roundId)!;
        const roster = state.roundRoster.filter(r => r.roundId === roundId);
        return roster.length === round.minCohortSize && roster.every(r => state.participants.some(p => p.id === r.participantId && p.publicKey === r.publicKey && ['active', 'enrolled'].includes(p.status)));
    }
    function ledgerCurrent(state: MemoryStore, roundId: string, input: Record<string, unknown>): boolean {
        const round = state.trainingRounds.find(r => r.id === roundId), budget = state.privacyBudgets.find(b => b.modelId === round?.modelId), reservation = state.budgetReservations.find(r => r.roundId === roundId);
        return !!budget && !!reservation && budget.accountantVersion === input.accountantVersion && budget.delta === input.delta && reservation.epsilon === input.reservedEpsilon;
    }
    function fail(state: MemoryStore, op: RoundOperation, reason: string, status: Status) { if (op.stage === 'accepted' || op.stage === 'failed')
        return reply(op); op.failure = reason; op.httpStatus = status; event(state, op, 'evidence.quarantined', 'failed', { reason }); const round = state.trainingRounds.find(r => r.id === op.roundId)!; round.status = 'aborted'; return reply(op); }
    function effect(state: MemoryStore, op: RoundOperation, kind: EffectKind, input: Record<string, unknown>): RoundEffect {
        const existing = state.roundEffects.find(e => e.operationId === op.id && e.kind === kind);
        if (existing)
            return existing;
        const row: RoundEffect = { id: randomUUID(), organizationId: op.organizationId, operationId: op.id, roundId: op.roundId, effectKey: `${op.id}:${kind}`, kind, state: 'pending', attempts: 0, leaseToken: null, leaseUntil: null, input, output: null, createdAt: new Date(now()), updatedAt: new Date(now()) };
        state.roundEffects.push(row);
        return row;
    }
    async function execute(operationId: string, kind: EffectKind, input: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
        const claim = await tx(async (state) => {
            const op = state.roundOperations.find(o => o.id === operationId)!;
            if (op.stage === 'accepted' || op.stage === 'failed')
                return {};
            const row = effect(state, op, kind, input);
            if (row.state === 'completed')
                return { output: row.output! };
            if (row.state === 'inflight' && row.leaseUntil!.getTime() > now())
                return {};
            const reconcile = row.state === 'inflight' || row.state === 'uncertain';
            if (reconcile && !driver.reconcile)
                return {};
            const token = randomUUID();
            row.state = 'inflight';
            row.leaseToken = token;
            row.leaseUntil = new Date(now() + leaseMs);
            row.attempts++;
            row.updatedAt = new Date(now());
            event(state, op, 'effect.claimed', op.stage, { kind, effectKey: row.effectKey, attempt: row.attempts });
            return { token, key: row.effectKey, input: row.input, reconcile };
        });
        if ('output' in claim)
            return claim.output;
        if (!claim.token)
            return undefined;
        let output: Record<string, unknown> | undefined;
        try {
            output = claim.reconcile ? await driver.reconcile!(kind, claim.key!) : await driver.perform(kind, claim.input!, claim.key!);
        }
        catch {
            output = undefined;
        }
        // Deliberately outside the catch: fault injection models an abrupt worker loss.
        fault(`after_${kind}_external`);
        if (output !== undefined)
            output = normalizeOutput(kind, output);
        await tx(async (state) => {
            const op = state.roundOperations.find(o => o.id === operationId)!, row = state.roundEffects.find(e => e.operationId === operationId && e.kind === kind)!;
            if (row.leaseToken !== claim.token)
                throw new Rejected(409, 'effect_lease_lost');
            row.leaseToken = null;
            row.leaseUntil = null;
            row.updatedAt = new Date(now());
            if (output === undefined) {
                row.state = 'uncertain';
                op.httpStatus = 202;
                event(state, op, 'effect.outcome_unknown', 'recovering', { effectKey: row.effectKey, kind });
            }
            else {
                row.output = output;
                row.state = 'completed';
                event(state, op, 'effect.completed', op.stage, { effectKey: row.effectKey, kind });
            }
        });
        return output;
    }
    return { async accept(roundId: string, key: string | undefined): Promise<AcceptanceReply> {
            try {
                const admitted = await tx(async (state) => {
                    const round = state.trainingRounds.find(r => r.id === roundId);
                    if (!round)
                        throw new Rejected(404, 'not_found');
                    // The round's model project, current at admission; also guards replay of a stored result (#63).
                    if (!demo && !financialProjectAllowed(state, currentPrincipal(state, principal!.subject, tenantId!), financialProjectOf(state, { modelId: round.modelId }), 'models:write'))
                        throw new Rejected(404, 'not_found');
                    const previous = state.roundOperations.find(o => o.roundId === roundId);
                    if (previous) {
                        if (previous.stage === 'accepted' || previous.stage === 'failed')
                            return { op: previous };
                        if (previous.idempotencyKey !== (key ?? `demo:${roundId}`))
                            throw new Rejected(409, 'operation_key_conflict');
                        return { op: previous };
                    }
                    if (round.status === 'completed') {
                        const proof = state.proofArtifacts.find(p => p.roundId === roundId && p.kind === 'aggregation'), commit = state.aggregationCommitments.find(a => a.roundId === roundId);
                        if (proof && commit)
                            return { legacy: { round, proof, aggregateCommitment: commit.aggregateCommitment, participantSetHash: commit.participantSetHash } };
                    }
                    if (round.status !== 'enrolling')
                        throw new Rejected(409, 'round_closed');
                    const updates = state.clientUpdates.filter(u => u.roundId === roundId), roster = state.roundRoster.filter(r => r.roundId === roundId);
                    if (!demo && (roster.length !== round.minCohortSize || roster.some(r => !state.participants.some(p => p.id === r.participantId && p.publicKey === r.publicKey && ['active', 'enrolled'].includes(p.status))) || updates.some(u => !roster.some(r => r.participantId === u.participantId))))
                        throw new Rejected(409, 'frozen_roster_requires_review');
                    if (updates.length < round.minCohortSize)
                        throw new Rejected(409, 'cohort_too_small');
                    // An unconfigured demo has no permission to run a simulation.
                    // Fail before admitting an operation or recording any exposure.
                    if (demo && !options.driver && (!options.allowSimulation || process.env.ZK_VERIFIER_URL || process.env.NODE_ENV === 'production'))
                        throw new Rejected(503, 'verification_unavailable');
                    const idempotencyKey = key ?? (demo ? `demo:${roundId}` : '');
                    if (!/^[A-Za-z0-9:_-]{1,128}$/.test(idempotencyKey))
                        throw new Rejected(400, 'idempotency_key_required');
                    if (state.roundOperations.some(o => o.idempotencyKey === idempotencyKey))
                        throw new Rejected(409, 'idempotency_conflict');
                    const model = state.models.find(m => m.id === round.modelId)!, budget = state.privacyBudgets.find(b => b.modelId === round.modelId), reservation = state.budgetReservations.find(r => r.roundId === roundId && r.status === 'reserved');
                    if (!budget || !reservation || !canSpend(budget, reservation.epsilon))
                        throw new Rejected(409, 'budget_or_reservation_missing');
                    const core = { roundId, modelVersionHash: round.modelVersionHash, aggregateCommitment: createHash('sha256').update(updates.map(u => u.updateCommitment).sort().join('|')).digest('hex'), participantSetHash: createHash('sha256').update(updates.map(u => u.participantId).sort().join('|')).digest('hex'), cohortSize: updates.length, minCohortSize: round.minCohortSize, manifestHash: hash(state.roundManifests.find(m => m.roundId === roundId)?.manifest ?? {}), accountantVersion: budget.accountantVersion, reservedEpsilon: reservation.epsilon, delta: budget.delta };
                    const context = contextSchema.parse(driver.context(core));
                    if (context.accountantVersion !== budget.accountantVersion)
                        throw new Rejected(409, 'accountant_policy_mismatch');
                    const contextHash = hash({ core, context }), input = { ...core, context, contextHash }, timestamp = new Date(now());
                    const op: RoundOperation = { id: randomUUID(), organizationId: model.organizationId, roundId, idempotencyKey, inputHash: hash(core), contextHash, stage: 'admitted', revision: 0, result: null, failure: null, httpStatus: 202, createdAt: timestamp, updatedAt: timestamp };
                    state.roundOperations.push(op);
                    event(state, op, 'operation.admitted', 'admitted', { actorId: principal?.userId ?? 'simulation', inputHash: op.inputHash });
                    event(state, op, 'commitments.prepared', 'executing', core);
                    event(state, op, 'proof.requested', 'proving');
                    effect(state, op, 'prepare', input);
                    round.status = 'proving';
                    return { op };
                });
                if (admitted.legacy)
                    return { status: 200, body: admitted.legacy };
                const op = admitted.op!;
                if (op.stage === 'accepted' || op.stage === 'failed')
                    return reply(op);
                fault('after_intent_commit');
                const input = await tx(async (s) => s.roundEffects.find(e => e.operationId === op.id && e.kind === 'prepare')!.input);
                const context = contextSchema.parse(input.context);
                if (!currentPolicy(input))
                    return tx(async (s) => fail(s, s.roundOperations.find(o => o.id === op.id)!, 'context_policy_changed', 409));
                if (!demo && (!context.approved || context.privacyMode !== 'approved'))
                    return tx(async (s) => fail(s, s.roundOperations.find(o => o.id === op.id)!, 'approved_context_unavailable', 503));
                // Preparation may upload artifacts or send sensitive inputs to a prover. Charge
                // conservatively BEFORE any external call, independently of eventual acceptance.
                const exposureGate = await tx(async (s) => {
                    const current = s.roundOperations.find(o => o.id === op.id)!;
                    if (current.stage === 'accepted' || current.stage === 'failed')
                        return reply(current);
                    if (!currentPolicy(input) || !rosterCurrent(s, roundId) || !ledgerCurrent(s, roundId, input))
                        return fail(s, current, 'context_or_roster_changed', 409);
                    if (s.exposureEvents.some(e => e.operationId === op.id))
                        return;
                    const round = s.trainingRounds.find(r => r.id === roundId)!, reservation = s.budgetReservations.find(r => r.roundId === roundId)!, budget = s.privacyBudgets.find(b => b.modelId === round.modelId)!;
                    if (reservation.status !== 'reserved')
                        throw new Rejected(409, 'reservation_not_available');
                    spendEpsilon(budget, reservation.epsilon);
                    reservation.status = 'spent';
                    const out = s.roundEffects.find(e => e.operationId === op.id && e.kind === 'prepare')!;
                    s.exposureEvents.push({ id: randomUUID(), organizationId: current.organizationId, modelId: round.modelId, roundId, operationId: op.id, effectKey: out.effectKey, epsilon: reservation.epsilon, accountantVersion: budget.accountantVersion, mode: demo ? 'simulation' : 'conservative_policy_reservation', state: 'possible', artifactReferences: { aggregateCommitment: input.aggregateCommitment, contextHash: op.contextHash, expectedStatementHash: context.expectedStatementHash }, createdAt: new Date(now()) });
                    event(s, current, 'exposure.possible', current.stage, { effectKey: out.effectKey, epsilon: reservation.epsilon });
                });
                if (exposureGate)
                    return exposureGate;
                fault('after_exposure_commit');
                const prepared = await execute(op.id, 'prepare', input);
                if (!prepared)
                    return tx(async (s) => reply(s.roundOperations.find(o => o.id === op.id)!));
                const p = preparedSchema.safeParse(prepared);
                if (!p.success || p.data.contextHash !== op.contextHash || (!demo && p.data.simulated))
                    return tx(async (s) => fail(s, s.roundOperations.find(o => o.id === op.id)!, 'preparation_rejected', 503));
                await tx(async (s) => { const current = s.roundOperations.find(o => o.id === op.id)!; if (current.stage === 'accepted' || current.stage === 'failed')
                    return; if (!s.roundEffects.some(e => e.operationId === op.id && e.kind === 'verify')) {
                    event(s, current, 'verification.requested', 'verifying');
                    effect(s, current, 'verify', { ...input, ...p.data });
                } });
                const verified = await execute(op.id, 'verify', { ...input, ...p.data });
                if (!verified)
                    return tx(async (s) => reply(s.roundOperations.find(o => o.id === op.id)!));
                const numeric = GenuineVerifyResultV2.safeParse(verified);
                if (numeric.success) return tx(async s => fail(s, s.roundOperations.find(o => o.id === op.id)!, numeric.data.status === 'passed' ? 'numeric_statement_does_not_prove_application_round' : numeric.data.reason, numeric.data.status === 'failed' ? 422 : 503));
                const unavailable = GenuineVerifierErrorV2.safeParse(verified);
                if (unavailable.success) return tx(async s => fail(s, s.roundOperations.find(o => o.id === op.id)!, unavailable.data.code, unavailable.data.status === 'failed' ? 422 : 503));
                const v = verifiedSchema.safeParse(verified);
                if (!v.success || !v.data.verified || v.data.contextHash !== op.contextHash || v.data.statementHash !== context.expectedStatementHash || v.data.keyId !== context.keyId || v.data.proofUri !== p.data.proofUri || (!demo && v.data.prover === 'deterministic_stub'))
                    return tx(async (s) => fail(s, s.roundOperations.find(o => o.id === op.id)!, 'verification_rejected', 422));
                await tx(async (s) => { const current = s.roundOperations.find(o => o.id === op.id)!; if (current.stage === 'accepted' || current.stage === 'failed')
                    return; if (!s.roundEffects.some(e => e.operationId === op.id && e.kind === 'evaluate')) {
                    event(s, current, 'evaluation.requested', 'evaluating');
                    effect(s, current, 'evaluate', { ...input, ...p.data, verification: v.data });
                } });
                const evaluated = await execute(op.id, 'evaluate', { ...input, ...p.data, verification: v.data });
                if (!evaluated)
                    return tx(async (s) => reply(s.roundOperations.find(o => o.id === op.id)!));
                const e = evaluatedSchema.safeParse(evaluated);
                if (!e.success || !e.data.passed || e.data.contextHash !== op.contextHash)
                    return tx(async (s) => fail(s, s.roundOperations.find(o => o.id === op.id)!, 'evaluation_rejected', 422));
                const publicationGate = await tx(async (s) => {
                    const current = s.roundOperations.find(o => o.id === op.id)!;
                    if (current.stage === 'accepted' || current.stage === 'failed')
                        return reply(current);
                    if (!currentPolicy(input) || !rosterCurrent(s, roundId) || !ledgerCurrent(s, roundId, input))
                        return fail(s, current, 'context_or_roster_changed', 409);
                    if (s.roundEffects.some(e => e.operationId === op.id && e.kind === 'publish'))
                        return;
                    effect(s, current, 'publish', { ...input, ...p.data, verification: v.data, evaluation: e.data });
                    event(s, current, 'publication.requested', 'publishing');
                });
                if (publicationGate)
                    return publicationGate;
                const published = await execute(op.id, 'publish', { ...input, ...p.data, verification: v.data, evaluation: e.data });
                if (!published)
                    return tx(async (s) => reply(s.roundOperations.find(o => o.id === op.id)!));
                const publishedResult = publishedSchema.safeParse(published);
                if (!publishedResult.success || publishedResult.data.contextHash !== op.contextHash)
                    return tx(async (s) => fail(s, s.roundOperations.find(o => o.id === op.id)!, 'publication_rejected_exposure_retained', 422));
                fault('before_accept_commit');
                return tx(async (s) => {
                    const current = s.roundOperations.find(o => o.id === op.id)!;
                    if (current.stage === 'accepted' || current.stage === 'failed')
                        return reply(current);
                    if (!currentPolicy(input) || !rosterCurrent(s, roundId) || !ledgerCurrent(s, roundId, input))
                        return fail(s, current, 'context_or_roster_changed_exposure_retained', 409);
                    const round = s.trainingRounds.find(r => r.id === roundId)!, budget = s.privacyBudgets.find(b => b.modelId === round.modelId)!;
                    const proof = { id: randomUUID(), roundId, kind: 'aggregation', prover: v.data.prover, proofUri: v.data.proofUri, publicInputsHash: String(input.aggregateCommitment), verified: true, verifiedAt: new Date(now()), createdAt: new Date(now()) };
                    s.proofArtifacts.push(proof);
                    s.aggregationCommitments.push({ id: randomUUID(), roundId, modelVersionHash: round.modelVersionHash, participantSetHash: String(input.participantSetHash), aggregateCommitment: String(input.aggregateCommitment), cohortSize: Number(input.cohortSize), minCohortSize: round.minCohortSize, createdAt: new Date(now()) });
                    round.status = 'completed';
                    round.completedAt = new Date(now());
                    round.privacy = { ...round.privacy, epsilonSpent: budget.epsilonSpent };
                    current.result = JSON.parse(JSON.stringify({ round, proof, aggregateCommitment: input.aggregateCommitment, participantSetHash: input.participantSetHash, publication: publishedResult.data, operationId: current.id, simulation: demo, privacyClaim: demo ? "Simulation receipt; no genuine proof or production privacy guarantee." : `Accepted under context ${context.policyId}; see the recorded mechanism and evidence.` }));
                    current.httpStatus = 200;
                    event(s, current, 'operation.accepted', 'accepted', { contextHash: op.contextHash, publicationReceipt: publishedResult.data.receiptId });
                    appendAuditEvent(s, { organizationId: current.organizationId, actorId: principal?.userId ?? 'simulation', kind: 'federation.round.aggregated', subjectType: 'training_round', subjectId: roundId, payload: { operationId: current.id, contextHash: op.contextHash, epsilonSpent: budget.epsilonSpent, simulation: demo }, createdAt: new Date(now()) });
                    return reply(current);
                });
            }
            catch (error) {
                if (error instanceof Rejected)
                    return { status: error.status, body: { error: error.message } };
                throw error;
            }
        } };
}
