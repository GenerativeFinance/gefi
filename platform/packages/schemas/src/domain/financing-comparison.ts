/** Ways to close a stored funding gap, side by side (#1568): a grant, a credit draw or new shares, each with its fees, settlement days, repayments, debt limit
 * and dilution. All terms are typed in from a document or a guess. Nothing here changes the gap, counts as cash, or says that anyone will provide the money. */
import { z } from "zod";
import { bytesDigest, canonical, Digest } from "./common";
import { addDays, checked, Currency, Day, GapRefusal, ladder, Minor, Name, type Entry, type ProjectFundingGap } from "./project-funding-gap";

export const FINANCING_VERSION = "financing-comparison-1.0.0";
const Positive = Minor.refine(value => value !== "0", "above zero"), Shares = z.string().regex(/^[1-9][0-9]{0,17}$/), Source = z.string().trim().min(1).max(200);
const common = { id: Name, entityId: Name, currency: Currency, source: Source, amountMinor: Positive,
  /** The day it is agreed or paid out, and the calendar days until it can be spent. */ expectedOn: Day, settlementDays: z.number().int().min(0).max(365),
  /** A fee without a day is kept back from the amount. One with a day is a payment of its own. */ fees: z.array(z.strictObject({ amountMinor: Positive, paidOn: Day.nullable() })).max(10) };
export const FinancingOption = z.discriminatedUnion("instrument", [
  z.strictObject({ ...common, instrument: z.literal("grant"), awarded: z.boolean(), restricted: z.boolean() }),
  z.strictObject({ ...common, instrument: z.literal("credit"), /** The most the company may owe, and what it owes already. */ limitMinor: Minor.nullable(), owedMinor: Minor,
    repayments: z.array(z.strictObject({ paidOn: Day, principalMinor: Minor, costMinor: Minor })).max(60) }),
  z.strictObject({ ...common, instrument: z.literal("equity"), sharesBefore: Shares, sharesIssued: Shares, /** In hundredths of a percent. */ maxDilutionBps: z.number().int().min(1).max(10_000).nullable() }),
]);
export type FinancingOption = z.infer<typeof FinancingOption>;
export const FinancingOptions = z.array(FinancingOption).min(1).max(12);
/** `blocked` ends an option. `open` is what somebody still has to find out before its figures mean anything. */
export type Blocked = "currency_mismatch" | "entity_mismatch" | "after_window" | "restricted_use" | "debt_limit_exceeded" | "repaid_before_received" | "repaid_too_much" | "dilution_limit_exceeded";
export type Open = "not_awarded" | "no_debt_limit" | "repayment_incomplete" | "no_dilution_limit" | "costs_after_window";

const refuse = (code: string, field: string): never => { throw new GapRefusal(code, field); };
const total = (values: readonly string[]) => checked(values.reduce((sum, value) => sum + BigInt(value), 0n));

function compare(gap: ProjectFundingGap, option: FinancingOption) {
  const { entityId, currency } = gap.sources.dated, blocked: Blocked[] = [], open: Open[] = [], arrivesOn = addDays(option.expectedOn, option.settlementDays), arrives = arrivesOn < gap.endExclusive;
  const amount = BigInt(option.amountMinor), net = amount - total(option.fees.filter(fee => fee.paidOn === null).map(fee => fee.amountMinor));
  if (net <= 0n) refuse("FINANCING_FEES_TOO_HIGH", option.id);
  const repayments = option.instrument === "credit" ? option.repayments : [], principal = total(repayments.map(row => row.principalMinor));
  // Money or a payment from before the window belongs in the cash result, not here.
  if ([arrivesOn, ...option.fees.map(fee => fee.paidOn), ...repayments.map(row => row.paidOn)].some(day => day !== null && day < gap.start)) refuse("FINANCING_BEFORE_WINDOW", option.id);
  if (option.currency !== currency) blocked.push("currency_mismatch");
  if (option.entityId !== entityId) blocked.push("entity_mismatch");
  const about = { id: option.id, instrument: option.instrument, arrivesOn, netMinor: net.toString() };
  // Amounts in another currency, or for another company, cannot be set against this gap at all.
  if (blocked.length) return { ...about, closes: false, blocked, open, figures: null, dilution: null };

  if (!arrives) blocked.push("after_window");
  let dilution = null, countsMinor = net;
  if (option.instrument === "grant") { if (!option.awarded) open.push("not_awarded"); if (option.restricted) { blocked.push("restricted_use"); countsMinor = 0n; } }
  if (option.instrument === "credit") {
    if (option.limitMinor === null) open.push("no_debt_limit"); else if (BigInt(option.owedMinor) + amount > BigInt(option.limitMinor)) blocked.push("debt_limit_exceeded");
    if (principal > amount) blocked.push("repaid_too_much"); else if (principal < amount) open.push("repayment_incomplete");
    if (repayments.some(row => row.paidOn < arrivesOn)) blocked.push("repaid_before_received");
  }
  if (option.instrument === "equity") {
    const issued = BigInt(option.sharesIssued), after = BigInt(option.sharesBefore) + issued;
    // The limit is compared exactly. The rounded share is only for reading.
    if (option.maxDilutionBps === null) open.push("no_dilution_limit"); else if (issued * 10_000n > BigInt(option.maxDilutionBps) * after) blocked.push("dilution_limit_exceeded");
    dilution = { sharesIssued: issued.toString(), sharesAfter: after.toString(), bpsRoundedDown: Number(issued * 10_000n / after) };
  }
  const paid = [...option.fees.flatMap((fee, i) => fee.paidOn === null ? [] : [{ id: `${option.id}:fee-${i + 1}`, date: fee.paidOn, minor: BigInt(fee.amountMinor) }]), ...repayments.map((row, i) => ({ id: `${option.id}:repayment-${i + 1}`, date: row.paidOn, minor: BigInt(row.principalMinor) + BigInt(row.costMinor) }))].filter(row => row.minor > 0n);
  const inside = (day: string) => day < gap.endExclusive, own = { state: "hypothetical", restriction: "unrestricted", instrument: option.instrument, sourceRef: "financing-terms" } as const;
  if (paid.some(row => !inside(row.date))) open.push("costs_after_window");
  // A day has no hours here, so what has to be paid on a day comes before it, and the money after everything else.
  const rows: Entry[] = [...paid.filter(row => inside(row.date)).map(row => ({ id: row.id, date: row.date, order: 0, kind: "payment" as const, ...own, amountMinor: row.minor.toString(), cashDeltaMinor: (-row.minor).toString() })),
    ...gap.base.eventReconciliation.map(({ closingMinor: _closing, ...row }) => row), ...(arrives ? [{ id: `${option.id}:money`, date: arrivesOn, order: 10_001, kind: "receipt" as const, ...own, amountMinor: net.toString(), cashDeltaMinor: countsMinor.toString() }] : [])];
  const sorted = rows.map((row, i) => ({ row, i })).sort((a, b) => a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1 : a.row.order - b.row.order || a.i - b.i).map(({ row }) => row);
  const steps = ladder(sorted, BigInt(gap.openingSpendableMinor), BigInt(gap.reserveMinor), gap.start), sum = (values: { paidOn: string | null; minor: string }[], within: boolean) => total(values.filter(row => row.paidOn !== null && inside(row.paidOn) === within).map(row => row.minor)).toString();
  const costs = [...option.fees.map(fee => ({ paidOn: fee.paidOn, minor: fee.amountMinor })), ...repayments.map(row => ({ paidOn: row.paidOn, minor: row.costMinor }))], back = repayments.map(row => ({ paidOn: row.paidOn, minor: row.principalMinor }));
  const figures = { firstReserveBreach: steps.firstReserveBreach, stillNeededMinor: steps.minimumTimelyContributionMinor, minimum: steps.minimum, closingMinor: steps.closingMinor,
    keptBackMinor: (amount - net).toString(), costsInWindowMinor: sum(costs, true), costsLaterMinor: sum(costs, false), repaidInWindowMinor: sum(back, true),
    owedAtEndMinor: option.instrument === "credit" ? checked(BigInt(option.owedMinor) + (arrives ? amount : 0n) - BigInt(sum(back, true))).toString() : null,
    movements: steps.eventReconciliation.filter(row => row.sourceRef === own.sourceRef && row.id.startsWith(`${option.id}:`)).map(({ id, date, cashDeltaMinor, closingMinor }) => ({ id, date, cashDeltaMinor, closingMinor })) };
  return { ...about, closes: blocked.length === 0 && steps.firstReserveBreach === null, blocked, open, figures, dilution };
}

export async function financingComparison(gap: ProjectFundingGap, input: unknown) {
  const options = FinancingOptions.parse(input), { base, start, sources: { dated } } = gap;
  if (new Set(options.map(option => option.id)).size !== options.length) refuse("DUPLICATE_SCENARIO_ID", "options");
  const breach = base.firstReserveBreach?.date ?? null, sha = (value: unknown) => bytesDigest(new TextEncoder().encode(canonical(value)));
  const result = { version: FINANCING_VERSION, gapSha256: Digest.parse(gap.calculationSha256), termsSha256: await sha(options), entityId: dated.entityId, currency: dated.currency, minorDigits: dated.minorDigits, neededMinor: base.minimumTimelyContributionMinor, firstBreachOn: breach,
    /** The last day on which money can arrive and still be there first. Null when nothing is missing, or when it is missing from the first day. */ lastUsefulDay: breach === null || breach === start ? null : addDays(breach, -1), options: options.map(option => compare(gap, option)) };
  return { ...result, comparisonSha256: await sha(result) };
}
export type FinancingComparison = Awaited<ReturnType<typeof financingComparison>>;
