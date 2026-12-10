import { z } from 'zod';
import { canonical, digest, immutable, Scope, type Scope as ProjectScope } from '@gefi/schemas/domain/common';
const minor = z.string().regex(/^(0|-?[1-9][0-9]*)$/), date = z.iso.date(), hash = z.string().regex(/^[a-f0-9]{64}$/);
const rule = z.object({ id: z.string(), version: z.string(), jurisdiction: z.string(), effectiveFrom: date, effectiveUntil: date.nullable() }).passthrough();
const policy = rule.extend({ sourceId: z.string(), effectiveUntil: date }).passthrough();
const sourceSchema = z.object({ identity: z.object({ scope: Scope, resultId: z.string(), runId: z.string(), attemptId: z.string(), manifestId: hash, receiptId: z.string(), artifactSha256: hash, modelVersionId: z.literal('basel-rwa-1_0_0') }),
    input: z.object({ currency: z.string(), minorDigits: z.number().int().min(0).max(6), reportingDate: date, rulePack: rule, exposures: z.array(z.object({ id: z.string(), approach: z.literal('sa') }).passthrough()).min(1) }).passthrough(),
    output: z.object({ modelVersion: z.literal('basel-rwa-1.0.0'), computationStatus: z.literal('computed'), currency: z.string(), minorDigits: z.number().int(), rulePack: rule.extend({ sha256: hash }),
        totalRwaMinor: minor, capitalBridgeMinor: z.object({ cet1: minor, at1: minor, tier2: minor }).passthrough(), regulatoryStatus: z.literal('rule_pack_supplied_not_reviewed') }).passthrough() });
const aggregateInputSchema = z.object({ currency: z.string(), minorDigits: z.number().int(), reportingDate: date, policy,
    riskComponents: z.object({ credit: z.object({ sourceId: z.string(), preFloorMinor: minor, standardizedMinor: minor }) }).passthrough(),
    capital: z.object({ cet1Minor: minor, at1Minor: minor, tier2Minor: minor }) }).passthrough();
const aggregateOutputSchema = z.object({ modelVersion: z.literal('aggregate-capital-1.0.0'), currency: z.string(), minorDigits: z.number().int(), reportingDate: date,
    policyIdentity: policy, riskSourceIds: z.object({ credit: z.string() }).passthrough(), regulatoryStatus: z.literal('research_assumptions_unreviewed') }).passthrough();
const selectionSchema = z.object({ scope: Scope, resultId: z.string(), baseCurrency: z.string(), minorDigits: z.number().int().min(0).max(6), reportingDate: date,
    exposureRuleContextDigest: hash, aggregatePolicyContextDigest: hash, currentExposureRuleContextDigest: hash.optional(), currentAggregatePolicyContextDigest: hash.optional() }).strict();
export type BaselContextSelection = z.infer<typeof selectionSchema>;
export type BaselAcceptedCredit = z.input<typeof sourceSchema>;
type Identity = Pick<z.infer<typeof rule>, 'id' | 'version' | 'jurisdiction' | 'effectiveFrom' | 'effectiveUntil'>;
export type BaselReconciliationContext = {
    currency: string;
    minorDigits: number;
    reportingDate: string;
    exposureCurrencyById: Record<string, string>;
    monetaryConvention: 'declared_book_currency_minor_units_no_per_exposure_FX';
    source: z.infer<typeof sourceSchema>['identity'];
    exposureRule: Identity & {
        contextDigest: string;
        producerRulePackSha256: string;
    };
    aggregatePolicy: Identity & {
        sourceId: string;
        contextDigest: string;
    };
    currentExposurePolicyRelation: 'not_assessed' | 'same_context' | 'historical_context_differs';
    currentAggregatePolicyRelation: 'not_assessed' | 'same_context' | 'historical_context_differs';
    regulatoryReview: 'reviewed_effective_jurisdiction_and_eligibility_pack_required';
};
/** Server-composed ports, never callbacks/accepted records supplied by HTTP callers.
 * Owner reader enforces CURRENT access and accepted artifact/manifest decoding.
 * No generic reader, new model activation, ledger or regulatory approval is provided here. */
export type BaselContextPorts = {
    readAcceptedCredit(scope: ProjectScope, id: string): Promise<BaselAcceptedCredit>;
    calculateAggregate(input: Record<string, unknown>, context: BaselReconciliationContext): Promise<unknown>;
};
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const fail = (reason: string): never => { throw new Error('basel_context_' + reason); };
const effective = (r: Identity, asOf: string) => r.effectiveFrom <= asOf && (r.effectiveUntil === null || asOf < r.effectiveUntil);
const identity = (r: Identity): Identity => ({ id: r.id, version: r.version, jurisdiction: r.jurisdiction, effectiveFrom: r.effectiveFrom, effectiveUntil: r.effectiveUntil });
const relation = (selected: string, current?: string) => current === undefined ? 'not_assessed' as const : current === selected ? 'same_context' as const : 'historical_context_differs' as const;
/** Bind the supported SA-only book to #700's supplied aggregate input.
 * Numerical amounts, coverage and policy eligibility are owned by existing producers.
 * This checks equal passthrough values; it neither recomputes RWA nor chooses FX/rules. */
export async function reconcileBaselCapitalContext(ports: BaselContextPorts, rawSelection: BaselContextSelection, rawAggregateInput: unknown) {
    const selected = selectionSchema.parse(rawSelection), aggregateSnapshot = immutable(rawAggregateInput);
    const rawSource = immutable(await ports.readAcceptedCredit(selected.scope, selected.resultId)), source = sourceSchema.parse(rawSource);
    if (!same(source.identity.scope, selected.scope) || source.identity.resultId !== selected.resultId)
        fail('source_identity');
    const input = source.input, output = source.output, aggregate = aggregateInputSchema.parse(aggregateSnapshot);
    if (input.currency !== selected.baseCurrency || output.currency !== input.currency || aggregate.currency !== input.currency)
        fail('base_currency_mismatch');
    if (input.minorDigits !== selected.minorDigits || output.minorDigits !== input.minorDigits || aggregate.minorDigits !== input.minorDigits)
        fail('scale_mismatch');
    if (input.reportingDate !== selected.reportingDate || aggregate.reportingDate !== input.reportingDate)
        fail('reporting_date_mismatch');
    if (!same(identity(input.rulePack), identity(output.rulePack)))
        fail('exposure_rule_identity');
    if (input.rulePack.jurisdiction !== aggregate.policy.jurisdiction)
        fail('jurisdiction_mismatch');
    if (!effective(input.rulePack, input.reportingDate) || !effective(aggregate.policy, input.reportingDate))
        fail('rule_not_effective');
    const exposureDigest = await digest('configuration', input.rulePack), aggregateDigest = await digest('configuration', aggregate.policy);
    if (exposureDigest !== selected.exposureRuleContextDigest || aggregateDigest !== selected.aggregatePolicyContextDigest)
        fail('selected_rule_content_mismatch');
    const component = aggregate.riskComponents.credit, capital = output.capitalBridgeMinor;
    if (component.sourceId !== source.identity.receiptId || component.preFloorMinor !== output.totalRwaMinor || component.standardizedMinor !== output.totalRwaMinor)
        fail('credit_passthrough_mismatch');
    if (!same(aggregate.capital, { cet1Minor: capital.cet1, at1Minor: capital.at1, tier2Minor: capital.tier2 }))
        fail('capital_passthrough_mismatch');
    const context: BaselReconciliationContext = { currency: input.currency, minorDigits: input.minorDigits, reportingDate: input.reportingDate,
        exposureCurrencyById: Object.fromEntries(input.exposures.map(e => [e.id, input.currency])), monetaryConvention: 'declared_book_currency_minor_units_no_per_exposure_FX', source: source.identity,
        exposureRule: { ...identity(input.rulePack), contextDigest: exposureDigest, producerRulePackSha256: output.rulePack.sha256 },
        aggregatePolicy: { ...identity(aggregate.policy), sourceId: aggregate.policy.sourceId, contextDigest: aggregateDigest },
        currentExposurePolicyRelation: relation(exposureDigest, selected.currentExposureRuleContextDigest), currentAggregatePolicyRelation: relation(aggregateDigest, selected.currentAggregatePolicyContextDigest),
        regulatoryReview: 'reviewed_effective_jurisdiction_and_eligibility_pack_required' };
    const rawOutput = immutable(await ports.calculateAggregate(aggregateSnapshot as Record<string, unknown>, immutable(context)));
    const calculated = aggregateOutputSchema.parse(rawOutput);
    if (calculated.currency !== context.currency || calculated.minorDigits !== context.minorDigits || calculated.reportingDate !== context.reportingDate)
        fail('downstream_money_context');
    if (!same(calculated.policyIdentity, { ...identity(aggregate.policy), sourceId: aggregate.policy.sourceId }) || calculated.riskSourceIds.credit !== source.identity.receiptId)
        fail('downstream_rule_or_source_context');
    // Recheck owner access/immutable selected source after potentially delayed execution.
    if (!same(await ports.readAcceptedCredit(selected.scope, selected.resultId), rawSource))
        fail('source_changed_during_reconciliation');
    return immutable({ context, creditOutput: rawSource.output, aggregateOutput: rawOutput });
}
