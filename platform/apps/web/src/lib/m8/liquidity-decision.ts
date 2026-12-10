import { z } from 'zod';
import { formatMinor } from './report-format.ts';
import pin from './liquidity-decision-pin.json' with { type: 'json' };
import retained from '../../../../../evaluation/results/gfm07-liquidity-readback/archived-attempts.json' with { type: 'json' };
const integer = z.string().regex(/^(0|-?[1-9][0-9]*)$/), date = z.iso.date();
const pool = z.object({ openingMinor: integer, availableInflowsMinor: integer, paidOutflowsMinor: integer, closingMinor: integer });
const obligation = z.object({ id: z.string(), date, account: z.enum(['free', 'restricted']), requiredMinor: integer, availableMinor: integer, gapMinor: integer, sourceId: z.string() });
const output = z.looseObject({ model: z.literal('GF-M07'), modelVersion: z.literal('liquidity-stress-1.0.0'), currency: z.string(), minorDigits: z.number().int().min(0).max(6), configurationSha256: z.string(),
    computationStatus: z.enum(['computed_provisional', 'truncated_first_unmet_obligation']), daysCovered: z.number().int().nonnegative(), firstUnmetObligation: obligation.nullable(),
    periods: z.array(z.looseObject({ date, free: pool, restricted: pool, contractualCoverageRatio: z.object({ numerator: integer, denominator: integer }).nullable() })).min(1),
    unprocessedEvents: z.array(z.record(z.string(), z.unknown())), closingFreeMinor: integer, closingRestrictedMinor: integer,
    regulatory: z.object({ LCR: z.null(), NSFR: z.null(), reason: z.literal('approved_jurisdiction_rule_pack_required') }) });
const record = z.object({ id: z.string(), label: z.string(), family: z.string(), comparisonIds: z.array(z.string()).min(1), output,
    context: z.object({ asOfDate: date, horizonEndExclusive: date, scenarioId: z.string(), scenarioOwner: z.string(), scenarioSource: z.string(), scenarioEffectiveDate: date,
        stressWithdrawalDates: z.array(date), runoffRates: z.record(z.string(), z.string()), contractualScenario: z.record(z.string(), z.unknown()), configurationSha256: z.string(), inputSource: z.string() }),
    sourceCoverage: z.object({ status: z.enum(['complete_fixture', 'incomplete']), basis: z.literal('explicit_public_synthetic_adapter_fixture_not_institutional_attestation'), missingSources: z.array(z.string()) }) });
const archive = z.object({ version: z.literal('liquidity-decision-reference-v1'), scope: z.literal('public_synthetic_exact_fixture_readback'), sourcePins: z.record(z.string(), z.object({ sha256: z.string(), bytes: z.number() })), records: z.array(record), limitations: z.array(z.string()) });
export type LiquidityDecisionArchive = z.infer<typeof archive>;
export const liquidityDecisionPin = pin;
export const retainedLiquidityStudy = retained;
export async function liquidityBytesSha(text: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join(''); }
export async function readLiquidityDecisionArchive(text: string) {
    if (new TextEncoder().encode(text).length !== pin.bytes || await liquidityBytesSha(text) !== pin.sha256)
        throw new Error('Public fixture bytes changed. Decision values withheld.');
    const a = archive.parse(JSON.parse(text));
    if (new Set(a.records.map(r => r.id)).size !== a.records.length)
        throw new Error('Duplicate fixture identity.');
    for (const r of a.records) {
        const o = r.output, c = r.context, first = o.firstUnmetObligation;
        if (c.asOfDate >= c.horizonEndExclusive || c.scenarioEffectiveDate > c.asOfDate || o.periods.some((p, i) => Date.parse(p.date) !== Date.parse(c.asOfDate) + i * 86400000))
            throw new Error('Inconsistent scenario date/horizon.');
        const expectedDays = (Date.parse(first?.date ?? c.horizonEndExclusive) - Date.parse(c.asOfDate)) / 86400000;
        if (o.daysCovered !== expectedDays || Boolean(first) !== (o.computationStatus === 'truncated_first_unmet_obligation') || first && o.periods.at(-1)!.date !== first.date)
            throw new Error('Inconsistent first-obligation coverage.');
        if (!first && o.periods.length !== expectedDays)
            throw new Error('Incomplete computed horizon.');
        if (first && (BigInt(first.gapMinor) <= 0n || BigInt(first.requiredMinor) - BigInt(first.availableMinor) !== BigInt(first.gapMinor)))
            throw new Error('Inconsistent recorded funding gap.');
        for (const p of o.periods)
            for (const pool of [p.free, p.restricted])
                if (BigInt(pool.openingMinor) + BigInt(pool.availableInflowsMinor) - BigInt(pool.paidOutflowsMinor) !== BigInt(pool.closingMinor))
                    throw new Error('Cash pool does not reconcile.');
        if ((r.sourceCoverage.status === 'incomplete') !== (r.sourceCoverage.missingSources.length > 0))
            throw new Error('Inconsistent source coverage.');
    }
    for (const r of a.records)
        liquidityDecision(a, r.id);
    return a;
}
export function liquidityDecisionSelection(value: string | string[] | undefined) { return value === undefined ? 'runoff-severe' : typeof value === 'string' && ['runoff-severe', 'runoff-adverse', 'runoff-baseline', 'clustered', 'no-breach', 'incomplete-clustered', 'incomplete-no-breach'].includes(value) ? value : null; }
export function liquidityDecision(a: LiquidityDecisionArchive, id: string) {
    const r = a.records.find(r => r.id === id);
    if (!r)
        throw new Error('Unknown decision fixture.');
    const comparisons = r.comparisonIds.map(id => a.records.find(row => row.id === id));
    if (new Set(r.comparisonIds).size !== r.comparisonIds.length || comparisons.some(c => !c || c.family !== r.family || c.output.currency !== r.output.currency || c.output.minorDigits !== r.output.minorDigits || c.context.asOfDate !== r.context.asOfDate || c.context.horizonEndExclusive !== r.context.horizonEndExclusive))
        throw new Error('Incomplete or incompatible comparison set.');
    const rows = comparisons.filter((c): c is NonNullable<typeof c> => Boolean(c));
    const complete = rows.every(c => c.sourceCoverage.status === 'complete_fixture');
    const gaps = rows.filter(c => c.output.firstUnmetObligation !== null);
    const mostMaterial = gaps.reduce<typeof gaps[number] | null>((best, c) => !best || BigInt(c.output.firstUnmetObligation!.gapMinor) > BigInt(best.output.firstUnmetObligation!.gapMinor) ? c : best, null);
    const money = (v: string) => formatMinor(v, r.output.minorDigits, r.output.currency);
    const first = r.output.firstUnmetObligation;
    return { record: r, comparisons: rows, overall: r.sourceCoverage.status === 'incomplete' ? 'incomplete_source_coverage' : first ? 'unmet_obligation' : 'no_breach_in_supplied_horizon',
        first: first ? { ...first, required: money(first.requiredMinor), available: money(first.availableMinor), gap: money(first.gapMinor) } : null,
        material: !complete ? { status: 'unavailable_incomplete_coverage' as const } : mostMaterial ? { status: 'recorded_first_obligation_gap' as const, profile: mostMaterial.context.scenarioId, date: mostMaterial.output.firstUnmetObligation!.date, amount: money(mostMaterial.output.firstUnmetObligation!.gapMinor) } : { status: 'none_recorded_in_supplied_horizon' as const },
        fullHorizonMaximumAvailable: complete && rows.every(c => c.output.firstUnmetObligation === null), closingFree: money(r.output.closingFreeMinor), closingRestricted: money(r.output.closingRestrictedMinor) };
}
