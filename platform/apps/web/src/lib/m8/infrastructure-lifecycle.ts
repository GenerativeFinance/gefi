import { z } from 'zod';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
});
const money = z.string().regex(/^(0|[1-9]\d*)$/).refine(value => BigInt(value) <= 9223372036854775807n);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const period = z.object({ startDate: date, endExclusive: date, maintenanceCapexMinor: money }).passthrough();
const record = z.object({
  id: z.string(), origin: z.enum(['original_frozen_case', 'synthetic_development_conformance']),
  input: z.object({
    completionDate: date, concessionEndExclusive: date, terminationDate: date.nullable(),
    handbackCostMinor: money, terminationCompensationMinor: money, pricingBasis: z.literal('nominal_supplied_tariff_path_no_inferred_escalation'),
    project: z.object({ currency: z.literal('USD'), minorDigits: z.literal(2), periods: z.array(period).min(1).max(120) }).passthrough(),
  }).passthrough(),
  output: z.object({
    model: z.literal('GF-M43'), modelVersion: z.literal('infrastructure-1.0.0'), experimentStatus: z.literal('not_run'),
    currency: z.literal('USD'), minorDigits: z.literal(2),
    computationStatus: z.enum(['computed', 'blocked_terminal_debt', 'blocked_default_terms_required', 'blocked_negative_cash_terms_required']),
    operatingTimeline: z.array(z.object({ startDate: date, endExclusive: date, handbackCostMinor: money, terminationCompensationMinor: money }).passthrough()).min(1),
    projectFinance: z.object({ periods: z.array(z.object({ startDate: date, endExclusive: date }).passthrough()).min(1) }).passthrough(),
  }).passthrough(),
});
const bundle = z.object({
  schema: z.literal('gefi.public.infrastructure-lifecycle-reference.v1'),
  scope: z.literal('public_synthetic_development_readback_not_shared_run'),
  modelSourceRevision: z.string().regex(/^[0-9a-f]{40}$/), preregisteredPlanCommit: z.string(), python: z.string(),
  sourceSha256: z.record(z.string(), digest),
  originalStudy: z.object({ path: z.string(), sha256: digest, sourceRevision: z.string(), scope: z.literal('public_synthetic_numerical_reference'), status: z.literal('passed'), experimentStatus: z.literal('not_run') }),
  cases: z.array(record).min(1),
});
export type LifecycleBundle = z.infer<typeof bundle>;
export type LifecycleCase = LifecycleBundle['cases'][number];

/** Display projection only; no covenant, payment, provision or authorization inference. */
export function lifecycleRows(item: LifecycleCase) {
  const end = item.input.terminationDate ?? item.input.concessionEndExclusive;
  const schedule = item.input.project.periods.filter(p => p.startDate < end);
  const timeline = item.output.operatingTimeline;
  const finance = item.output.projectFinance.periods;
  if (schedule.length !== timeline.length || schedule.at(-1)?.endExclusive !== end || finance.length > timeline.length ||
      (item.output.computationStatus === 'computed' && finance.length !== timeline.length)) throw new Error('Incomplete or inconsistent effective horizon');
  let previousEnd: string | undefined;
  return item.input.project.periods.map((p, i) => {
    if (p.startDate >= p.endExclusive || (previousEnd !== undefined && p.startDate !== previousEnd)) throw new Error('Invalid source grid');
    previousEnd = p.endExclusive;
    const outside = p.startDate >= end;
    const t = outside ? undefined : timeline[i];
    const f = outside ? undefined : finance[i];
    const terminal = !outside && p.endExclusive === end;
    const handback = terminal ? item.input.handbackCostMinor : '0';
    const compensation = terminal ? item.input.terminationCompensationMinor : '0';
    if (!outside && (!t || t.startDate !== p.startDate || t.endExclusive !== p.endExclusive || t.handbackCostMinor !== handback || t.terminationCompensationMinor !== compensation)) throw new Error('Timeline does not belong to selected assumptions');
    if (f && (f.startDate !== p.startDate || f.endExclusive !== p.endExclusive)) throw new Error('Financial prefix does not match selected timeline');
    const total = outside ? null : (BigInt(p.maintenanceCapexMinor) + BigInt(handback)).toString();
    return {
      startDate: p.startDate, endExclusive: p.endExclusive,
      maintenanceMinor: p.maintenanceCapexMinor,
      handbackMinor: outside ? null : handback,
      composedMinor: total,
      includedMinor: f ? total : null,
      recognition: outside ? 'outside_effective_horizon' as const : f ? 'included_not_payment_confirmation' as const : 'scheduled_only_after_financing_stop' as const,
      terminalEvent: terminal ? item.input.terminationDate ? 'early_termination' : 'concession_handback' : null,
      inputPointer: `/input/project/periods/${i}/maintenanceCapexMinor`,
      handbackPointer: '/input/handbackCostMinor',
    };
  });
}
export function decodeLifecycle(raw: string): LifecycleBundle {
  const parsed = bundle.parse(JSON.parse(raw));
  if (new Set(parsed.cases.map(x => x.id)).size !== parsed.cases.length) throw new Error('Duplicate reference identity');
  parsed.cases.forEach(lifecycleRows);
  return parsed;
}
export function lifecycleAt(item: LifecycleCase, when: string) {
  date.parse(when);
  const end = item.input.terminationDate ?? item.input.concessionEndExclusive;
  if (when < item.input.project.periods[0].startDate) return 'before_modeled_horizon';
  if (when >= end) return 'outside_effective_horizon';
  return lifecycleRows(item).find(p => p.startDate <= when && when < p.endExclusive)?.recognition ?? 'unavailable_period';
}
export function lifecycleMoney(value: string | null) {
  if (value === null) return 'Unavailable · not an observed zero';
  money.parse(value);
  return `${BigInt(value) / 100n}.${(BigInt(value) % 100n).toString().padStart(2, '0')} USD (${value} minor)`;
}
