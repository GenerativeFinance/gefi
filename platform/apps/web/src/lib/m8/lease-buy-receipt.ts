import { z } from 'zod';
import { canonical, bytesDigest, digest, type Scope } from '@gefi/schemas/domain/common';
import { Attempt, OutputReceipt, verifyManifest } from '@gefi/schemas/domain/manifests';
import { leaseBuyResultView } from './lease-buy-result.ts';
const period = z.object({ date: z.iso.date(), replacementServiceMinor: z.string() }).passthrough();
const inputContext = z.object({ currency: z.string(), minorDigits: z.number().int(), valuationDate: z.iso.date(), periodDays: z.number().int().min(1).max(366), periods: z.array(period).min(1).max(120),
    discountRatePpmPerPeriod: z.number().int().min(-999999).max(10000000), purchaseResidualMinor: z.string().regex(/^(0|[1-9][0-9]*)$/), residualScenariosMinor: z.array(z.string()),
    economicPolicy: z.literal('unlevered_pre_tax_no_accounting_policy'), servicePolicy: z.literal('equivalent_service_horizon_explicit_replacements') }).passthrough();
const payload = z.object({ runId: z.string(), attemptId: z.string(), manifestId: z.string(), modelVersionId: z.literal('lease-buy-1_0_0'), output: z.unknown() }).strict();
export type LeaseComparisonExpectation = {
    scope: Scope;
    runId: string;
    attemptId: string;
    manifestId: string;
    receiptId: string;
    sourceDigest: string;
    sourceRevision: string;
};
export type LeaseComparisonBundle = {
    manifest: unknown;
    attempt: unknown;
    receipt: unknown;
    artifactText: string;
};
/** Read model-owned context from the selected accepted manifest, never a newer input.
 * Callers must obtain expected identity/current authority from the owner history path.
 * Public reference fixtures do not establish that production authority. */
export async function readLeaseComparison(bundle: LeaseComparisonBundle, expected: LeaseComparisonExpectation) {
    const manifest = await verifyManifest(bundle.manifest), attempt = Attempt.parse(bundle.attempt), receipt = OutputReceipt.parse(bundle.receipt);
    const bytes = new TextEncoder().encode(bundle.artifactText);
    if (bytes.length > 262144 || receipt.artifact.bytes !== bytes.length || receipt.artifact.sha256 !== await bytesDigest(bytes) || receipt.artifact.mediaType !== 'application/json')
        throw new Error('comparison_artifact_mismatch');
    if (canonical(manifest.body.scope) !== canonical(expected.scope) || canonical(receipt.scope) !== canonical(expected.scope) || manifest.manifestId !== expected.manifestId ||
        receipt.id !== expected.receiptId || receipt.runId !== expected.runId || receipt.attemptId !== expected.attemptId || receipt.manifestId !== expected.manifestId ||
        attempt.id !== expected.attemptId || attempt.runId !== expected.runId || attempt.manifestId !== expected.manifestId ||
        manifest.body.sourceDigest !== expected.sourceDigest || manifest.body.sourceRevision !== expected.sourceRevision || manifest.body.modelVersionId !== 'lease-buy-1_0_0' || manifest.body.numericalSemanticsId !== 'lease-buy-1_0_0' || receipt.modelVersionId !== 'lease-buy-1_0_0')
        throw new Error('comparison_identity_mismatch');
    const artifact = payload.parse(JSON.parse(bundle.artifactText));
    if (artifact.runId !== expected.runId || artifact.attemptId !== expected.attemptId || artifact.manifestId !== expected.manifestId)
        throw new Error('comparison_payload_identity_mismatch');
    if (manifest.body.parameters.input === undefined)
        return { kind: 'context_unavailable', reason: 'The original manifest does not retain input context. No current assumptions are attached.' as string, receiptId: receipt.id, artifactDigest: receipt.artifact.sha256, view: leaseBuyResultView(artifact.output) } as const;
    const input = inputContext.parse(manifest.body.parameters.input);
    if (input.periods.some((period, index) => Date.parse(period.date) - Date.parse(input.valuationDate) !== (index + 1) * input.periodDays * 86400000))
        throw new Error('comparison_context_mismatch');
    const view = leaseBuyResultView(artifact.output, input);
    if (view.kind !== 'result')
        throw new Error('comparison_context_mismatch');
    const end = input.periods.at(-1)!.date;
    const horizon = { valuationDate: input.valuationDate, periodDays: input.periodDays, dates: input.periods.map(p => p.date), servicePolicy: input.servicePolicy };
    const discount = { methodVersion: 'lease-buy-1.0.0', sourceDigest: manifest.body.sourceDigest, rateUnit: 'ratio_per_explicit_period', ratePpm: input.discountRatePpmPerPeriod, periodDays: input.periodDays, economicPolicy: input.economicPolicy };
    const residual = { terminalDate: end, amountMinor: input.purchaseResidualMinor, currency: input.currency, minorDigits: input.minorDigits, scenariosMinor: input.residualScenariosMinor };
    return { kind: 'bound', view, receiptId: receipt.id, runId: receipt.runId, attemptId: receipt.attemptId, manifestId: manifest.manifestId, artifactDigest: receipt.artifact.sha256,
        inputRevision: await digest('configuration', manifest.body.parameters.input), horizon: { ...horizon, revision: await digest('configuration', horizon) }, discount: { ...discount, revision: await digest('configuration', discount) }, residual: { ...residual, revision: await digest('configuration', residual) } } as const;
}
export type LeaseComparisonContext = Awaited<ReturnType<typeof readLeaseComparison>>;
export function parseLeaseComparison(value: string | string[] | undefined, ids: readonly string[]) { return value === undefined ? 'worked' : typeof value === 'string' && ids.includes(value) ? value : null; }
