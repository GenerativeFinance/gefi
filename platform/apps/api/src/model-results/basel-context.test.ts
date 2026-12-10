import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, it } from 'vitest';
import { DOMAIN_VERSION, authorize, bytesDigest, canonical, digest, type Admission } from '@gefi/schemas/domain/common';
import { EvidenceRepository, type ExperimentPlan, type ExperimentResult } from '@gefi/schemas/domain/evidence';
import { ManifestRepository, buildManifest, type OutputReceipt } from '@gefi/schemas/domain/manifests';
import { reconcileBaselCapitalContext, type BaselAcceptedCredit, type BaselContextPorts, type BaselContextSelection, type BaselReconciliationContext } from './basel-context.js';
type Row = {
    id: string;
    creditInput: Record<string, any>;
    creditOutput: Record<string, any>;
    aggregateInput: Record<string, any>;
    aggregateOutput: Record<string, any>;
};
type Exported = {
    startedAt: string;
    completedAt: string;
    python: string;
    platform: string;
    sourcePins: Record<string, {
        sha256: string;
        bytes: number;
    }>;
    cases: Row[];
};
const root = new URL('../../../../', import.meta.url), quant = new URL('services/quant-engine/', root), script = new URL('evaluation/basel_context_reference.py', root);
const python = process.env.TEST_BASEL_CONTEXT_PYTHON ?? 'python3';
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
let exported: Exported;
function calculate(input: unknown) {
    return JSON.parse(execFileSync(python, ['-B', fileURLToPath(script), '--calculate', 'aggregate'], {
        cwd: fileURLToPath(root), env: { ...process.env, PYTHONPATH: fileURLToPath(quant) }, input: JSON.stringify(input), encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024
    }));
}
beforeAll(() => {
    // Missing Python/producer fails this required process-boundary test; no skips.
    exported = JSON.parse(execFileSync(python, ['-B', fileURLToPath(script)], { cwd: fileURLToPath(root), env: { ...process.env, PYTHONPATH: fileURLToPath(quant) }, encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024 }));
    if (process.env.TEST_BASEL_CONTEXT_EVIDENCE_DIR) {
        mkdirSync(process.env.TEST_BASEL_CONTEXT_EVIDENCE_DIR);
        writeFileSync(join(process.env.TEST_BASEL_CONTEXT_EVIDENCE_DIR, 'producer-replay.json'), JSON.stringify(exported, null, 2) + '\n', { flag: 'wx' });
    }
});
const scope = { tenantId: 'synthetic-basel-tenant', projectId: 'synthetic-basel-project' };
const admission: Admission = { subjectId: 'synthetic-basel-reader', tenantId: scope.tenantId, projectIds: [scope.projectId], permissions: ['runs:read', 'runs:write', 'evidence:read', 'evidence:write'] };
async function fixture(original: Row) {
    const { startedAt, completedAt } = exported;
    const row = clone(original), producer = readFileSync(new URL('gefi_quant/basel_rwa.py', quant));
    const manifest = await buildManifest({ schemaVersion: DOMAIN_VERSION, scope, modelDefinitionId: 'model-basel-rwa-capital-calculator', modelVersionId: 'basel-rwa-1_0_0',
        sourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(root), encoding: 'utf8' }).trim(), sourceDigest: await digest('configuration', exported.sourcePins),
        environmentDigest: await digest('environment', { python: exported.python, platform: exported.platform }), engine: { id: 'gefi_quant-basel-rwa', sha256: await bytesDigest(producer), bytes: producer.length, mediaType: 'text/x-python' },
        datasets: [], transforms: [], numericalSemanticsId: 'basel-rwa-1_0_0', parameters: { scope: 'synthetic_capital_context', input: row.creditInput }, policies: [await digest('configuration', row.creditInput.rulePack)],
        ceilings: { cpuSeconds: 10, memoryBytes: 268435456, wallSeconds: 15, artifactBytes: 4194304, gpuCount: 0, spendingMicros: '0' }, requestedAssurance: 'none' });
    const runs = new ManifestRepository(), evidence = new EvidenceRepository(runs);
    await runs.admit(admission, manifest);
    const attempt = { id: row.id + '-attempt', runId: row.id + '-run', manifestId: manifest.manifestId, parentAttemptId: null, createdAt: startedAt };
    runs.attempt(admission, attempt);
    const bytes = new TextEncoder().encode(canonical({ runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId, output: row.creditOutput }));
    const receipt: OutputReceipt = { id: row.id + '-credit-receipt', scope, runId: attempt.runId, attemptId: attempt.id, manifestId: manifest.manifestId, modelVersionId: manifest.body.modelVersionId,
        artifact: { id: row.id + '-artifact', sha256: await bytesDigest(bytes), bytes: bytes.length, mediaType: 'application/json' }, createdAt: completedAt };
    await runs.recordOutput(admission, receipt, bytes);
    const plan: ExperimentPlan = { schemaVersion: DOMAIN_VERSION, id: 'basel-context-conformance', version: 'v1', scope, manifestId: manifest.manifestId,
        criteria: [{ id: 'producer-output', metricId: 'producer-output', unit: 'outputs', operator: 'eq', threshold: 1, description: 'A positive synthetic producer output, not historical GF-M84 acceptance.' }], requiredArtifactRoles: ['valuation_result'], requiredSuite: false };
    const criteriaDigest = await evidence.registerPlan(admission, plan);
    const result: ExperimentResult = { schemaVersion: DOMAIN_VERSION, id: row.id + '-result', experimentId: plan.id, experimentVersion: plan.version, scope,
        wire: { schemaVersion: 'gefi.contracts.v1', runId: attempt.runId, status: 'passed', sourceRevision: manifest.body.sourceRevision }, attemptId: attempt.id, parentAttemptId: null, manifestId: manifest.manifestId,
        environmentDigest: manifest.body.environmentDigest, dataVersions: [], configurationDigest: await digest('configuration', manifest.body.parameters), criteriaDigest,
        metrics: [{ id: 'producer-output', value: 1, unit: 'outputs', denominator: 1, interval: null }], artifacts: [{ role: 'valuation_result', receiptId: receipt.id }], suite: null, processExitCode: 0, startedAt, completedAt,
        states: { computation: 'passed', proof: 'not_run', privacy: 'not_run', review: 'unreviewed' }, limitations: ['Synthetic in-memory reference admission only; no regulatory review, registry activation, durable service or historical GF-M84 re-admission.'] };
    await evidence.ingest(admission, result);
    let current = admission, executions = 0;
    const observed: BaselReconciliationContext[] = [];
    const ports: BaselContextPorts = {
        readAcceptedCredit: async (requested, id) => {
            authorize(current, requested, 'evidence:read');
            const stored = evidence.get(current, id), reference = stored.artifacts.find(a => a.role === 'valuation_result')!;
            const retained = runs.receipt(current, reference.receiptId), source = runs.get(current, stored.manifestId);
            if (await bytesDigest(bytes) !== retained.artifact.sha256 || bytes.length !== retained.artifact.bytes)
                throw new Error('artifact_identity');
            const envelope = JSON.parse(new TextDecoder().decode(bytes));
            if (envelope.runId !== retained.runId || envelope.attemptId !== retained.attemptId || envelope.manifestId !== source.manifestId || envelope.modelVersionId !== source.body.modelVersionId)
                throw new Error('artifact_binding');
            return { identity: { scope: stored.scope, resultId: stored.id, runId: retained.runId, attemptId: retained.attemptId, manifestId: retained.manifestId, receiptId: retained.id, artifactSha256: retained.artifact.sha256, modelVersionId: retained.modelVersionId }, input: source.body.parameters.input, output: envelope.output } as BaselAcceptedCredit;
        },
        calculateAggregate: async (input, context) => { executions++; observed.push(context); return calculate(input); },
    };
    const selection: BaselContextSelection = { scope, resultId: result.id, baseCurrency: 'EUR', minorDigits: 2, reportingDate: row.creditInput.reportingDate,
        exposureRuleContextDigest: await digest('configuration', row.creditInput.rulePack), aggregatePolicyContextDigest: await digest('configuration', row.aggregateInput.policy) };
    return { row, manifest, attempt, receipt, result, bytes, selection, ports, observed, executions: () => executions, revoke: () => { current = { ...admission, permissions: [] }; } };
}
function retain(f: Awaited<ReturnType<typeof fixture>>, read: unknown) { if (process.env.TEST_BASEL_CONTEXT_EVIDENCE_DIR)
    writeFileSync(join(process.env.TEST_BASEL_CONTEXT_EVIDENCE_DIR, f.row.id + '-admission-reconciliation.json'), JSON.stringify({ manifest: f.manifest, attempt: f.attempt, receipt: f.receipt, result: f.result, artifactContent: new TextDecoder().decode(f.bytes), read }, null, 2) + '\n', { flag: 'wx' }); }
it('passes both actual positive Python outputs through shared reference admission and real aggregate execution unchanged', async () => {
    for (const row of exported.cases) {
        const f = await fixture(row), read = await reconcileBaselCapitalContext(f.ports, f.selection, row.aggregateInput);
        expect(read.creditOutput).toEqual(row.creditOutput);
        expect(read.aggregateOutput).toEqual(row.aggregateOutput);
        expect(f.executions()).toBe(1);
        expect(f.observed).toEqual([read.context]);
        expect(read.context).toMatchObject({ currency: 'EUR', minorDigits: 2, reportingDate: row.creditInput.reportingDate, exposureCurrencyById: { exposure: 'EUR' },
            monetaryConvention: 'declared_book_currency_minor_units_no_per_exposure_FX', source: { receiptId: f.receipt.id, artifactSha256: f.receipt.artifact.sha256 },
            exposureRule: { version: row.creditInput.rulePack.version, contextDigest: f.selection.exposureRuleContextDigest, producerRulePackSha256: row.creditOutput.rulePack.sha256 },
            aggregatePolicy: { version: row.aggregateInput.policy.version, contextDigest: f.selection.aggregatePolicyContextDigest }, regulatoryReview: 'reviewed_effective_jurisdiction_and_eligibility_pack_required' });
        expect(read.creditOutput.sourceReferences).toEqual(row.creditOutput.sourceReferences);
        expect(Object.isFrozen(read.context)).toBe(true);
        retain(f, read);
    }
});
it('keeps the archived context and exact original result after a later policy is selected', async () => {
    const old = await fixture(exported.cases[0]), later = await fixture(exported.cases[1]);
    const first = await reconcileBaselCapitalContext(old.ports, old.selection, old.row.aggregateInput);
    await reconcileBaselCapitalContext(later.ports, later.selection, later.row.aggregateInput);
    const reopened = await reconcileBaselCapitalContext(old.ports, { ...old.selection, currentExposureRuleContextDigest: later.selection.exposureRuleContextDigest, currentAggregatePolicyContextDigest: later.selection.aggregatePolicyContextDigest }, old.row.aggregateInput);
    expect(reopened.creditOutput).toEqual(first.creditOutput);
    expect(reopened.aggregateOutput).toEqual(first.aggregateOutput);
    expect(reopened.context.exposureRule).toEqual(first.context.exposureRule);
    expect(reopened.context.aggregatePolicy).toEqual(first.context.aggregatePolicy);
    expect(reopened.context.currentExposurePolicyRelation).toBe('historical_context_differs');
    expect(reopened.context.currentAggregatePolicyRelation).toBe('historical_context_differs');
    expect(reopened.context.reportingDate).toBe('2026-06-30');
    expect(reopened.context.exposureRule.effectiveUntil).toBe('2026-07-01');
});
it.each([['baseCurrency', 'USD', 'base_currency_mismatch'], ['minorDigits', 0, 'scale_mismatch'], ['reportingDate', '2026-07-01', 'reporting_date_mismatch']] as const)('rejects selected %s mismatch before aggregate execution', async (key, value, reason) => {
    const f = await fixture(exported.cases[0]);
    await expect(reconcileBaselCapitalContext(f.ports, { ...f.selection, [key]: value }, f.row.aggregateInput)).rejects.toThrow('basel_context_' + reason);
    expect(f.executions()).toBe(0);
});
it.each(['currency', 'date', 'jurisdiction', 'pack-content', 'aggregate-content', 'credit-source', 'credit-amount', 'capital', 'expired-rule'])('rejects %s substitution before aggregate execution', async (kind) => {
    const f = await fixture(exported.cases[0]), aggregate = clone(f.row.aggregateInput);
    let ports = f.ports;
    if (kind === 'currency')
        aggregate.currency = 'USD';
    if (kind === 'date')
        aggregate.reportingDate = '2026-08-01';
    if (kind === 'jurisdiction')
        aggregate.policy.jurisdiction = 'another';
    if (kind === 'aggregate-content')
        aggregate.policy.floorFactor = '0.1';
    if (kind === 'credit-source')
        aggregate.riskComponents.credit.sourceId = 'other-attempt-receipt';
    if (kind === 'credit-amount')
        aggregate.riskComponents.credit.preFloorMinor = '1';
    if (kind === 'capital')
        aggregate.capital.cet1Minor = '20';
    if (kind === 'pack-content' || kind === 'expired-rule')
        ports = { ...ports, readAcceptedCredit: async (...args) => {
                const source = clone(await f.ports.readAcceptedCredit(...args));
                if (kind === 'pack-content')
                    (source.input.rulePack.saRiskWeights as any).corporate.obligor = '1.5';
                else {
                    source.input.rulePack.effectiveUntil = '2026-06-30';
                    source.output.rulePack.effectiveUntil = '2026-06-30';
                }
                return source;
            } };
    await expect(reconcileBaselCapitalContext(ports, f.selection, aggregate)).rejects.toThrow();
    expect(f.executions()).toBe(0);
});
it.each(['currency', 'policy', 'source'])('rejects faulty downstream %s after actual execution', async (kind) => {
    const f = await fixture(exported.cases[0]), ports = { ...f.ports, calculateAggregate: async (...args: Parameters<BaselContextPorts['calculateAggregate']>) => {
            const output = await f.ports.calculateAggregate(...args) as any;
            if (kind === 'currency')
                output.currency = 'USD';
            if (kind === 'policy')
                output.policyIdentity.version = 'research-2';
            if (kind === 'source')
                output.riskSourceIds.credit = 'other-attempt-receipt';
            return output;
        } };
    await expect(reconcileBaselCapitalContext(ports, f.selection, f.row.aggregateInput)).rejects.toThrow('basel_context_downstream_');
    expect(f.executions()).toBe(1);
});
it('rechecks current access after execution and rejects cross-scope reads before execution', async () => {
    const f = await fixture(exported.cases[0]);
    await expect(reconcileBaselCapitalContext(f.ports, { ...f.selection, scope: { ...scope, tenantId: 'foreign' } }, f.row.aggregateInput)).rejects.toThrow('not_found');
    expect(f.executions()).toBe(0);
    const ports = { ...f.ports, calculateAggregate: async (...args: Parameters<BaselContextPorts['calculateAggregate']>) => { const output = await f.ports.calculateAggregate(...args); f.revoke(); return output; } };
    await expect(reconcileBaselCapitalContext(ports, f.selection, f.row.aggregateInput)).rejects.toThrow('not_found');
    expect(f.executions()).toBe(1);
});
it('rejects a changed accepted source during delayed execution without returning reconciliation', async () => {
    const f = await fixture(exported.cases[0]);
    let reads = 0;
    const ports = { ...f.ports, readAcceptedCredit: async (...args: Parameters<BaselContextPorts['readAcceptedCredit']>) => {
            const value = clone(await f.ports.readAcceptedCredit(...args));
            if (reads++)
                value.identity.receiptId = 'other-attempt-receipt';
            return value;
        } };
    await expect(reconcileBaselCapitalContext(ports, f.selection, f.row.aggregateInput)).rejects.toThrow('basel_context_source_changed_during_reconciliation');
    expect(f.executions()).toBe(1);
});
it('pins the actual two producers and original fixture without re-scoring historical GF-M84', async () => {
    for (const [path, pin] of Object.entries(exported.sourcePins)) {
        const bytes = readFileSync(new URL(path, root));
        expect(await bytesDigest(bytes)).toBe(pin.sha256);
        expect(bytes.length).toBe(pin.bytes);
    }
    expect(exported.cases).toHaveLength(2);
});
it('snapshots aggregate input before a delayed owner read can mutate caller-owned objects', async () => {
    const f = await fixture(exported.cases[0]), supplied = clone(f.row.aggregateInput);
    const ports = { ...f.ports, readAcceptedCredit: async (...args: Parameters<BaselContextPorts['readAcceptedCredit']>) => {
        const source = await f.ports.readAcceptedCredit(...args);
        supplied.currency = 'USD'; supplied.policy.floorFactor = '0.1';
        return source;
    } };
    const read = await reconcileBaselCapitalContext(ports, f.selection, supplied);
    expect(read.aggregateOutput).toEqual(f.row.aggregateOutput);
    expect(read.context.currency).toBe('EUR');
    expect(f.executions()).toBe(1);
});
