// Reads the recorded project funding reference (#1560) for the project finance page. Nothing is calculated here beyond
// checking that recorded figures agree with each other. The records come from platform/evaluation/project_funding_view.py.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./project-funding-observed.json" with { type: "json" };
import { formatMinor } from "./report-format.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const minor = z.string().regex(/^-?(0|[1-9]\d*)$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const usd = { currency: z.literal("USD"), minorDigits: z.literal(2) };
const refused = <C extends [string, ...string[]]>(codes: C) => z.object({ status: z.literal("refused"), code: z.enum(codes), field: z.string() }).strict();
const computed = <T extends z.ZodTypeAny>(result: T) => z.object({ status: z.literal("computed"), result }).strict();

// GF-M42 payment cases. Only the fields the page states are read; each is checked against the others below.
const FEES_EXCLUDED = "cfads_over_due_interest_and_mandatory_principal_excludes_fees_sweep";
const paymentInput = z.object({
  ...usd, openingCashMinor: minor, reserveCashMinor: minor, dscrDefinition: z.literal(FEES_EXCLUDED), dscrMinimumPpm: z.number().int().positive(),
  periods: z.array(z.object({ startDate: date, endExclusive: date }).passthrough()).min(1), facilities: z.array(z.object({ id: z.string() }).passthrough()).length(1),
}).passthrough();
const paymentResult = z.object({
  ...usd, model: z.literal("GF-M42"), modelVersion: z.literal("project-finance-1.0.0"), experimentStatus: z.literal("not_run"),
  computationStatus: z.enum(["computed", "blocked_default_terms_required"]),
  periods: z.array(z.object({
    startDate: date, endExclusive: date, phase: z.literal("operation"), cfadsMinor: minor, debtServiceDueMinor: minor,
    dscr: z.object({ status: z.literal("finite"), numerator: minor, denominator: minor }).strict(),
    covenantStatus: z.literal("compliant_with_declared_definitions"), cashTrap: z.boolean(), sponsorDistributionMinor: minor,
    closingReserveMinor: minor, reserveShortfallMinor: minor,
    debt: z.object({
      openingCashMinor: minor, cashPaidMinor: minor, unpaidMandatoryMinor: minor,
      cashEvents: z.array(z.object({ id: z.string(), date, amountMinor: minor }).passthrough()),
      facilities: z.array(z.object({
        facilityId: z.string(), interestDueMinor: minor, interestPaidMinor: minor, feesDueMinor: minor, feesPaidMinor: minor,
        mandatoryPrincipalDueMinor: minor, mandatoryPrincipalPaidMinor: minor, sweepPrincipalPaidMinor: minor,
        segments: z.array(z.object({ effectiveRatePpm: z.number().int() }).passthrough()).min(1),
      }).passthrough()).length(1),
    }).passthrough(),
  }).passthrough()).length(1),
}).passthrough();

// Draw availability cases.
const BLOCKERS = {
  outside_draw_term: "The settlement date is outside the period in which this loan can be drawn.",
  draw_conditions_unconfirmed: "The conditions for drawing are not confirmed.",
  collateral_certificate_not_current: "The collateral certificate is not valid through the settlement date.",
} as const;
const DRAW_REFUSALS = {
  DUPLICATE_COLLATERAL_POOL: "Refused: one collateral pool is pledged to two loans. No amount is shown for either loan.",
  DUPLICATE_COLLATERAL_CERTIFICATE: "Refused: one collateral certificate is used for two loans. No amount is shown for either loan.",
} as const;
const blockerCodes = Object.keys(BLOCKERS) as [keyof typeof BLOCKERS, ...(keyof typeof BLOCKERS)[]];
const refusalCodes = Object.keys(DRAW_REFUSALS) as [keyof typeof DRAW_REFUSALS, ...(keyof typeof DRAW_REFUSALS)[]];
const drawInput = z.object({
  ...usd, asOfDate: date, requestedSettlementDate: date, facilities: z.array(z.object({ id: z.string() }).passthrough()).min(1),
}).strict();
const drawResult = z.object({
  ...usd, calculationVersion: z.literal("project-draw-availability-1.0.0"), experimentStatus: z.literal("not_run"),
  asOfDate: date, requestedSettlementDate: date, settledCashMinor: z.literal("0"),
  facilities: z.array(z.object({
    facilityId: z.string(), termsEvidenceId: z.string(), conditionsEvidenceId: z.string().nullable(), effectiveDate: date, maturityDate: date,
    drawPolicy: z.enum(["redrawable", "non_redrawable"]), commitmentMinor: minor, outstandingPrincipalMinor: minor, cumulativeDrawsMinor: minor,
    nominalUndrawnMinor: minor, contractHeadroomMinor: minor,
    collateral: z.object({
      poolId: z.string(), certificateEvidenceId: z.string(), expiresExclusive: date, eligibleCollateralMinor: minor,
      advanceRatePpm: z.number().int().min(0).max(1_000_000), reserveMinor: minor, netBorrowingBaseMinor: minor, collateralHeadroomMinor: minor,
    }).strict().nullable(),
    drawBlockers: z.array(z.enum(blockerCodes)), drawablePrincipalMinor: minor, requestedDrawMinor: minor, requestedDrawShortfallMinor: minor,
    fixedDrawFeeMinor: minor, netCashIfRequestSettlesMinor: minor.nullable(), settledCashMinor: z.literal("0"),
  }).strict()).length(1),
}).strict();

// Funding gap cases.
const INSTRUMENTS = ["operating", "grant", "credit", "equity", "other"] as const;
const restriction = z.enum(["unrestricted", "restricted"]);
const place = z.number().int();
const event = z.object({
  id: z.string(), date, order: place, kind: z.enum(["payment", "receipt"]), state: z.string(), restriction, instrument: z.enum(INSTRUMENTS),
  amountMinor: minor, cashDeltaMinor: minor, sourceRef: z.string(), closingMinor: minor,
}).strict();
const at = { date, order: place, eventId: z.string().nullable() };
const ladder = z.object({
  eventReconciliation: z.array(event), closingMinor: minor, minimum: z.object({ ...at, balanceMinor: minor }).strict(),
  firstReserveBreach: z.object({ ...at, shortfallMinor: minor }).strict().nullable(), minimumTimelyContributionMinor: minor,
}).strict();
const gapInput = z.object({
  start: date, openingSpendableMinor: minor, reserveMinor: minor,
  datedSource: z.object({ ...usd, artifactSha256: digest }).passthrough(), monthlySource: z.object({ ...usd, artifactSha256: digest }).passthrough(),
  contributionScenarios: z.array(z.object({ id: z.string(), date, order: place, amountMinor: minor }).passthrough()).min(1),
}).passthrough();
const gapResult = z.object({
  version: z.literal("project-funding-gap-reference-1.0.0"), start: date, endExclusive: date, openingSpendableMinor: minor, reserveMinor: minor,
  sources: z.object({ dated: z.object({ ...usd, artifactSha256: digest }).passthrough(), monthly: z.object({ ...usd, artifactSha256: digest }).passthrough() }).strict(),
  monthlyOverlap: z.array(z.object({ start: date, endExclusive: date, receiptsMinor: minor, paymentsMinor: minor, netMinor: minor }).strict()).min(1),
  base: ladder, hypotheticalScenarios: z.record(z.string(), ladder), calculationSha256: digest,
}).strict();
// A refused input can be wrong in the very fields a computed one must have right (the currency, for example), so it has
// its own schema. It still names every field the stated cause is read from.
const GAP_REFUSAL_FIELDS = {
  SOURCE_CONTEXT_MISMATCH: "monthlySource", LOOK_AHEAD_CUTOFF: "cutoff", AMBIGUOUS_INTRADAY_ORDER: "events", MONTHLY_OVERLAP_MISMATCH: "monthlySlices",
} as const;
const gapRefusalCodes = Object.keys(GAP_REFUSAL_FIELDS) as [keyof typeof GAP_REFUSAL_FIELDS, ...(keyof typeof GAP_REFUSAL_FIELDS)[]];
const refusedSource = z.object({
  projectId: z.string(), entityId: z.string(), scenarioId: z.string(), cutoff: date, currency: z.string(), minorDigits: z.number().int(),
  runId: z.string(), artifactSha256: digest,
}).strict();
const refusedGapInput = z.object({
  start: date, datedSource: refusedSource, monthlySource: refusedSource,
  events: z.array(z.object({
    id: z.string(), date, order: place, kind: z.enum(["payment", "receipt"]), state: z.string(), restriction, instrument: z.enum(INSTRUMENTS), amountMinor: minor,
  }).passthrough()),
  monthlySlices: z.array(z.object({ start: date, endExclusive: date, receiptsMinor: minor, paymentsMinor: minor }).strict()).min(1),
}).passthrough();

const reportSchema = z.object({
  schema: z.literal("gefi.project-funding-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(z.object({ path: z.string(), sourceRevision: z.string().regex(/^[a-f0-9]{40}$/), sha256: digest }).strict()).min(1),
  plan: z.object({ path: z.string(), sha256: digest }).strict(),
  cases: z.array(z.object({ id: z.string(), kind: z.enum(["payment", "draw", "gap"]), label: z.string(), input: blob, outcome: blob }).strict()).min(1),
}).strict();
type CaseRecord = z.infer<typeof reportSchema>["cases"][number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2028-01-01" → "1 Jan 2028". */
export function fundingDay(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}
/** Cents, as recorded: "1000000" → "USD 10,000.00". */
export const fundingMoney = (value: string) => formatMinor(value, 2, "USD");
/** An exact ratio as a multiple when it has at most two decimal places (5/4 → "1.25x"); otherwise the recorded fraction. */
export function ratioText(numerator: bigint, denominator: bigint) {
  if (denominator <= 0n || numerator < 0n || (numerator * 100n) % denominator !== 0n) return `${numerator}/${denominator}`;
  const hundredths = (numerator * 100n) / denominator;
  return `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, "0")}x`;
}

const DISAGREE = "The recorded project funding figures do not agree with each other.";
const BAD_DIGEST = "A recorded case does not match its digest.";
const OWN_MESSAGES = new Set([DISAGREE, BAD_DIGEST]);
function fail(): never { throw new Error(DISAGREE); }
const big = (value: string) => BigInt(value);
const most = (a: bigint, b: bigint) => (a > b ? a : b);
function unpack(value: z.infer<typeof blob>): unknown {
  if (createHash("sha256").update(value.json).digest("hex") !== value.sha256) throw new Error(BAD_DIGEST);
  return JSON.parse(value.json);
}

function paymentCase(record: CaseRecord) {
  const input = paymentInput.parse(unpack(record.input));
  const outcome = computed(paymentResult).parse(unpack(record.outcome));
  const { result } = outcome;
  const [row] = result.periods;
  const [loan] = row.debt.facilities;
  const stopped = result.computationStatus === "blocked_default_terms_required";
  const unpaid = big(row.debt.unpaidMandatoryMinor);
  const service = row.debt.cashEvents.filter((item) => item.id.startsWith("service_"));
  const [numerator, denominator] = [big(row.dscr.numerator), big(row.dscr.denominator)];
  const minimum = BigInt(input.dscrMinimumPpm);
  // The page says this loan has no interest, that fees are outside the ratio, that fees are paid first and that the
  // ratio meets the supplied minimum. Each statement must hold in the record or nothing is shown.
  if (loan.facilityId !== input.facilities[0].id || row.debt.openingCashMinor !== input.openingCashMinor) fail();
  if (stopped ? input.periods.length <= result.periods.length : input.periods.length !== result.periods.length) fail();
  // The page says "the later year": a stopped case has exactly one year calculated and one year left out.
  if (stopped && (unpaid <= 0n || input.periods.length !== 2)) fail();
  if (loan.interestDueMinor !== "0" || loan.interestPaidMinor !== "0" || loan.sweepPrincipalPaidMinor !== "0" || loan.segments.some((item) => item.effectiveRatePpm !== 0)) fail();
  if (big(loan.feesPaidMinor) + big(loan.mandatoryPrincipalPaidMinor) !== big(row.debt.cashPaidMinor)) fail();
  if (big(loan.feesDueMinor) - big(loan.feesPaidMinor) + big(loan.mandatoryPrincipalDueMinor) - big(loan.mandatoryPrincipalPaidMinor) !== unpaid) fail();
  if (big(loan.feesPaidMinor) !== big(loan.feesDueMinor) && loan.mandatoryPrincipalPaidMinor !== "0") fail();
  if (big(loan.mandatoryPrincipalDueMinor) !== big(row.debtServiceDueMinor) || numerator * big(row.debtServiceDueMinor) !== denominator * big(row.cfadsMinor)) fail();
  if (numerator * 1_000_000n < denominator * minimum) fail();
  if (service.length !== 1 || service[0].date !== row.endExclusive) fail();
  if (unpaid > 0n && row.sponsorDistributionMinor !== "0") fail();
  if (big(row.closingReserveMinor) + big(row.reserveShortfallMinor) !== big(input.reserveCashMinor)) fail();
  return {
    id: record.id, label: record.label, stopped, status: result.computationStatus, inputPeriods: input.periods.length, serviceDate: row.endExclusive,
    openingCashMinor: input.openingCashMinor, reserveRequiredMinor: input.reserveCashMinor, unpaidMinor: row.debt.unpaidMandatoryMinor,
    feesPaidMinor: loan.feesPaidMinor, principalPaidMinor: loan.mandatoryPrincipalPaidMinor, principalDueMinor: loan.mandatoryPrincipalDueMinor,
    ratio: ratioText(numerator, denominator), minimumRatio: ratioText(minimum, 1_000_000n), cashForDebtMinor: row.cfadsMinor, ratioDueMinor: row.debtServiceDueMinor,
    distributionMinor: row.sponsorDistributionMinor, held: row.cashTrap, reserveHeldMinor: row.closingReserveMinor, reserveShortMinor: row.reserveShortfallMinor,
  };
}
type PaymentCase = ReturnType<typeof paymentCase>;

/** The reading order of the payment case: what is unpaid comes before the ratio, and the distribution comes last. */
function paymentFacts(view: PaymentCase) {
  const day = fundingDay(view.serviceDate);
  return [
    { id: "unpaid", name: "First unpaid debt", value: `${fundingMoney(view.unpaidMinor)} on ${day}`,
      detail: `Debt due on ${day} that the project's cash did not pay.` },
    { id: "paid", name: "Paid, in order", value: `Fees ${fundingMoney(view.feesPaidMinor)}, then ${fundingMoney(view.principalPaidMinor)} of ${fundingMoney(view.principalDueMinor)} principal`,
      detail: "Fees are paid first. What is left goes to the principal that is due. This loan has zero interest." },
    { id: "ratio", name: "Debt service coverage ratio", value: view.ratio,
      detail: `${fundingMoney(view.cashForDebtMinor)} of cash for debt, divided by ${fundingMoney(view.ratioDueMinor)} of principal due. The supplied terms leave fees out of this ratio, `
        + `so it meets the supplied ${view.minimumRatio} minimum while debt is unpaid. This is the reference code's result under the supplied definitions, not a lender's decision.` },
    { id: "distribution", name: "Distribution to owners", value: `${fundingMoney(view.distributionMinor)}${view.held ? ", held" : ""}`,
      detail: view.held ? "Cash is held while debt is unpaid or the reserve is short." : "Cash is not held in this case." },
  ];
}

function drawCase(record: CaseRecord) {
  const input = drawInput.parse(unpack(record.input));
  const outcome = z.discriminatedUnion("status", [computed(drawResult), refused(refusalCodes)]).parse(unpack(record.outcome));
  const shared = { id: record.id, label: record.label, asOfDate: input.asOfDate, settlementDate: input.requestedSettlementDate };
  if (outcome.status === "refused") {
    if (input.facilities.length < 2) fail();
    return { ...shared, status: "refused" as const, code: outcome.code, reason: DRAW_REFUSALS[outcome.code], evidenceId: outcome.field };
  }
  const { result } = outcome;
  const [loan] = result.facilities;
  const pledge = loan.collateral;
  const [limit, owed, drawable, asked] = [big(loan.commitmentMinor), big(loan.outstandingPrincipalMinor), big(loan.drawablePrincipalMinor), big(loan.requestedDrawMinor)];
  let capacity = big(loan.contractHeadroomMinor);
  if (input.facilities.length !== 1 || input.facilities[0].id !== loan.facilityId) fail();
  if (result.asOfDate !== input.asOfDate || result.requestedSettlementDate !== input.requestedSettlementDate) fail();
  if (big(loan.nominalUndrawnMinor) !== most(0n, limit - owed) || capacity > big(loan.nominalUndrawnMinor)) fail();
  if (pledge) {
    const base = most(0n, (big(pledge.eligibleCollateralMinor) * BigInt(pledge.advanceRatePpm)) / 1_000_000n - big(pledge.reserveMinor));
    if (big(pledge.netBorrowingBaseMinor) !== base || big(pledge.collateralHeadroomMinor) !== most(0n, base - owed)) fail();
    if (big(pledge.collateralHeadroomMinor) < capacity) capacity = big(pledge.collateralHeadroomMinor);
  }
  if (drawable !== (loan.drawBlockers.length ? 0n : capacity) || big(loan.requestedDrawShortfallMinor) !== most(0n, asked - drawable)) fail();
  const settles = asked > 0n && loan.requestedDrawShortfallMinor === "0";
  if (loan.netCashIfRequestSettlesMinor !== (settles ? (asked - big(loan.fixedDrawFeeMinor)).toString() : null)) fail();
  const reasons: string[] = loan.drawBlockers.map((code) => BLOCKERS[code]);
  if (!reasons.length && loan.drawPolicy === "non_redrawable" && big(loan.contractHeadroomMinor) < big(loan.nominalUndrawnMinor)) {
    reasons.push("Amounts repaid on this loan cannot be drawn again.");
  }
  if (!reasons.length && pledge && big(pledge.collateralHeadroomMinor) < big(loan.contractHeadroomMinor)) {
    reasons.push("The borrowing base allows less than the unused limit.");
  }
  return { ...shared, status: "computed" as const, loan, reasons, blocked: loan.drawBlockers.length > 0 };
}

type Ladder = z.infer<typeof ladder>;
type LadderStep = Ladder["eventReconciliation"][number];
const RECEIPT_STATES = ["settled", "scheduled", "conditional", "hypothetical", "unawarded"];
/** Cash one recorded event adds or takes, under the reference code's rule. An event the rule does not know fails the read. */
function countedCash(step: LadderStep): bigint {
  const paid = step.kind === "payment" ? ["due", "settled"].includes(step.state) : RECEIPT_STATES.includes(step.state);
  if (!paid) return fail();
  if (step.restriction === "restricted") return 0n;
  if (step.kind === "payment") return -big(step.amountMinor);
  return step.state === "settled" || (step.state === "scheduled" && step.instrument === "operating") ? big(step.amountMinor) : 0n;
}
function testCash(step: LadderStep): bigint {
  if (step.kind !== "receipt" || step.state !== "hypothetical" || step.restriction !== "unrestricted") return fail();
  return big(step.amountMinor);
}
type Place = { date: string; order: number };
const earlier = (a: Place, b: Place) => a.date < b.date || (a.date === b.date && a.order < b.order);
/** The recorded steps in order, each checked against the one before it, with the recorded lowest point and first breach. */
function shortfalls(steps: Ladder, opening: bigint, reserve: bigint, start: string, added?: string) {
  let balance = opening;
  let lowest = opening;
  let lowestAt: { date: string; order: number; eventId: string | null } = { date: start, order: 0, eventId: null };
  let firstAt = opening < reserve ? { ...lowestAt, shortfallMinor: (reserve - opening).toString() } : null;
  let previous: Place = lowestAt;
  if (new Set(steps.eventReconciliation.map((step) => step.id)).size !== steps.eventReconciliation.length) fail();
  const rows = steps.eventReconciliation.map((step) => {
    // Two steps never share a date and place in the day, so the order on the page is the recorded one.
    if (!earlier(previous, step)) fail();
    previous = step;
    const delta = big(step.cashDeltaMinor);
    // "Counted as cash" must be what the reference code's rule gives for the recorded kind, state and restriction.
    // The one test amount (added) is the only hypothetical receipt that counts.
    if (delta !== (step.id === added ? testCash(step) : countedCash(step))) fail();
    balance += delta;
    if (big(step.closingMinor) !== balance) fail();
    const here = { date: step.date, order: step.order, eventId: step.id };
    if (balance < lowest) { lowest = balance; lowestAt = here; }
    if (firstAt === null && balance < reserve) firstAt = { ...here, shortfallMinor: (reserve - balance).toString() };
    return {
      id: step.id, date: step.date, order: step.order, kind: step.kind, instrument: step.instrument, amountMinor: step.amountMinor,
      cashDeltaMinor: step.cashDeltaMinor, closingMinor: step.closingMinor, belowReserve: balance < reserve,
    };
  });
  const { minimum, firstReserveBreach: breach } = steps;
  if (big(steps.closingMinor) !== balance || big(minimum.balanceMinor) !== lowest) fail();
  if (minimum.date !== lowestAt.date || minimum.order !== lowestAt.order || minimum.eventId !== lowestAt.eventId) fail();
  if (big(steps.minimumTimelyContributionMinor) !== most(0n, reserve - lowest)) fail();
  if ((breach === null) !== (firstAt === null) || (breach === null) !== (steps.minimumTimelyContributionMinor === "0")) fail();
  if (breach && firstAt && (breach.date !== firstAt.date || breach.order !== firstAt.order || breach.eventId !== firstAt.eventId || breach.shortfallMinor !== firstAt.shortfallMinor)) fail();
  return {
    first: breach && { date: breach.date, amountMinor: breach.shortfallMinor },
    // The largest shortfall is one recorded balance, the lowest. Month-end shortfalls are never added together.
    largest: breach && { date: minimum.date, amountMinor: steps.minimumTimelyContributionMinor },
    firstAt: breach && { date: breach.date, order: breach.order, eventId: breach.eventId },
    closingMinor: steps.closingMinor, steps: rows,
  };
}

/** Python's json.dumps(value, sort_keys=True, separators=(",", ":")) for the plain ASCII records the reference code writes. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const fields = value as Record<string, unknown>;
    return `{${Object.keys(fields).sort().map((key) => `${JSON.stringify(key)}:${canonical(fields[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const gapOutcome = z.discriminatedUnion("status", [computed(gapResult), refused(gapRefusalCodes)]);
type GapResult = z.infer<typeof gapResult>;
// Why a receipt adds no cash, as the reference code decides it. A receipt in any other state with no cash is not shown.
const NO_CASH_STATES = ["conditional", "hypothetical", "unawarded"] as const;
type NoCashReason = (typeof NO_CASH_STATES)[number] | "restricted";

function gapCase(record: CaseRecord, outcome: unknown, result: GapResult) {
  const input = gapInput.parse(unpack(record.input));
  const [opening, reserve] = [big(result.openingSpendableMinor), big(result.reserveMinor)];
  if (result.start !== input.start || result.openingSpendableMinor !== input.openingSpendableMinor || result.reserveMinor !== input.reserveMinor) fail();
  if (result.sources.dated.artifactSha256 !== input.datedSource.artifactSha256 || result.sources.monthly.artifactSha256 !== input.monthlySource.artifactSha256) fail();
  // The calculation digest is the reference code's own digest of this result. It is checked, and it is not a stored run.
  const digested = { ...(outcome as { result: Record<string, unknown> }).result };
  delete digested.calculationSha256;
  if (createHash("sha256").update(canonical(digested)).digest("hex") !== result.calculationSha256) fail();
  const base = shortfalls(result.base, opening, reserve, result.start);
  let carried = opening;
  const monthEnds = result.monthlyOverlap.map((slice) => {
    const within = result.base.eventReconciliation.filter((step) => step.date < slice.endExclusive);
    const balance = within.length ? within[within.length - 1].closingMinor : result.openingSpendableMinor;
    carried += big(slice.netMinor);
    if (big(balance) !== carried || big(slice.receiptsMinor) - big(slice.paymentsMinor) !== big(slice.netMinor)) fail();
    // The 13 weeks can end inside a month; that last row is then the end of the 13 weeks and not a month end.
    return { endExclusive: slice.endExclusive, balanceMinor: balance, shortfallMinor: most(0n, reserve - big(balance)).toString(), monthEnd: slice.endExclusive.endsWith("-01") };
  });
  if (monthEnds[monthEnds.length - 1].endExclusive !== result.endExclusive) fail();
  if (Object.keys(result.hypotheticalScenarios).length !== input.contributionScenarios.length) fail();
  const tests = input.contributionScenarios.map((scenario) => {
    const steps = result.hypotheticalScenarios[scenario.id];
    const index = steps ? steps.eventReconciliation.findIndex((step) => step.id === scenario.id) : -1;
    if (!steps || index < 0) return fail();
    const added = steps.eventReconciliation[index];
    if (added.cashDeltaMinor !== scenario.amountMinor || added.date !== scenario.date || added.order !== scenario.order) fail();
    // Before or after the first breach is read from the date and place in the day, and must be where the recorded steps put it.
    const breach = base.firstAt;
    const timing = breach === null ? "no_breach" as const : earlier(scenario, breach) ? "before" as const : "after" as const;
    if (breach && breach.eventId !== null) {
      const breachIndex = steps.eventReconciliation.findIndex((step) => step.id === breach.eventId);
      if (breachIndex < 0 || (index < breachIndex) !== (timing === "before")) fail();
    }
    if (steps.eventReconciliation.length !== result.base.eventReconciliation.length + 1) fail();
    // The table "with test cash" is the same events with one receipt added: nothing else may differ but the balances.
    const event = (step: LadderStep) => canonical({ ...step, closingMinor: null });
    const others = steps.eventReconciliation.filter((_, position) => position !== index).map(event);
    if (others.some((text, position) => text !== event(result.base.eventReconciliation[position]))) fail();
    return { id: scenario.id, date: scenario.date, order: scenario.order, amountMinor: scenario.amountMinor, timing, ...shortfalls(steps, opening, reserve, result.start, scenario.id) };
  });
  const receipts = result.base.eventReconciliation.filter((step) => step.kind === "receipt");
  const notCounted = receipts.filter((step) => step.cashDeltaMinor === "0").map((step) => {
    // The page gives the reason in words, so only the reference code's own reasons are accepted: one of its three no-cash
    // states, or a paid receipt that is restricted (the page says "paid"). Any other receipt with no cash fails the read.
    const state = NO_CASH_STATES.find((name) => name === step.state);
    const reason: NoCashReason | undefined = state ?? (step.restriction === "restricted" && step.state === "settled" ? "restricted" : undefined);
    if (!reason) return fail();
    return { id: step.id, date: step.date, state: step.state, restriction: step.restriction, instrument: step.instrument, amountMinor: step.amountMinor, reason };
  });
  // Funding receipts (not ordinary operating receipts) that do count, so the page can say which figures they change.
  const counted = receipts.filter((step) => step.cashDeltaMinor !== "0" && step.instrument !== "operating").map((step) => {
    if (step.state !== "settled" || step.restriction !== "unrestricted") fail();
    return { id: step.id, date: step.date, instrument: step.instrument, amountMinor: step.amountMinor };
  });
  // "The same shortfall" is said only when every period end shows the cash needed itself; "grows" only when it never falls.
  const same = monthEnds.every((row) => row.shortfallMinor === result.base.minimumTimelyContributionMinor);
  const grows = monthEnds.every((row, position) => position === 0 || big(row.shortfallMinor) >= big(monthEnds[position - 1].shortfallMinor))
    && monthEnds[monthEnds.length - 1].shortfallMinor === result.base.minimumTimelyContributionMinor;
  const allMonthEnds = monthEnds.every((row) => row.monthEnd);
  const breachStep = base.firstAt && result.base.eventReconciliation.find((step) => step.id === base.firstAt?.eventId);
  const laterSameDay = breachStep && result.base.eventReconciliation.some((step) => step.date === breachStep.date && step.order > breachStep.order && big(step.cashDeltaMinor) > 0n);
  return {
    id: record.id, label: record.label, openingMinor: result.openingSpendableMinor, reserveMinor: result.reserveMinor, monthEnds, tests, notCounted,
    first: base.first, largest: base.largest, requirementMinor: result.base.minimumTimelyContributionMinor,
    // Placeholder source digests are a single repeated character; the page says so instead of presenting them as evidence.
    placeholderSources: [result.sources.dated.artifactSha256, result.sources.monthly.artifactSha256].every((value) => /^(.)\1{63}$/.test(value)),
    note: base.first === null ? "No shortfall is recorded."
      : monthEnds.every((row) => row.shortfallMinor === "0")
        ? `No period end shows a shortfall. The balance falls below the reserve on ${fundingDay(base.first.date)}${laterSameDay ? ", before a receipt of the same day" : " and recovers before the period ends"}.`
        : same ? `The same shortfall stays open at every ${allMonthEnds ? "month" : "period"} end. It is one amount and is not added up.`
          : grows ? `The shortfall grows, so the cash needed is the largest shortfall, not the first one and not the ${allMonthEnds ? "month" : "period"} ends added together.`
            : "The shortfall is not the same at every period end. The cash needed is the largest shortfall, not the first one and not the period ends added together.",
    firstAt: base.firstAt, closingMinor: base.closingMinor, steps: base.steps, counted, calculationSha256: result.calculationSha256,
  };
}

const SCOPE_WORDS = {
  projectId: ["The two schedules name different projects.", "Project"], entityId: ["The two schedules name different entities.", "Entity"],
  scenarioId: ["The two schedules name different scenarios.", "Scenario"], cutoff: ["The two schedules have different cutoff dates.", "Cutoff date"],
  currency: ["The two schedules are in different currencies.", "Currency"], minorDigits: ["The two schedules count a different number of decimal places.", "Decimal places"],
} as const;
const SCOPE_KEYS = Object.keys(SCOPE_WORDS) as (keyof typeof SCOPE_WORDS)[];
type RefusedInput = z.infer<typeof refusedGapInput>;
/** Gross receipts and payments the dated events give for one period, under the reference code's rule for what counts as cash. */
function countedGross(events: RefusedInput["events"], from: string, endExclusive: string) {
  let [receipts, payments] = [0n, 0n];
  for (const item of events) {
    if (item.date < from || item.date >= endExclusive || item.restriction === "restricted") continue;
    if (item.kind === "payment") {
      if (!["due", "settled"].includes(item.state)) fail();
      payments += big(item.amountMinor);
    } else if (item.state === "settled" || (item.state === "scheduled" && item.instrument === "operating")) receipts += big(item.amountMinor);
    else if (!["scheduled", ...NO_CASH_STATES].includes(item.state)) fail();
  }
  return { receipts, payments };
}
/**
 * A refused funding gap case. Two different faults can share one code, so the reason is read from the recorded input and
 * never from the case label. If the input does not show the cause the code stands for, the whole read fails.
 */
function refusedGapCase(record: CaseRecord, code: keyof typeof GAP_REFUSAL_FIELDS, field: string) {
  const input = refusedGapInput.parse(unpack(record.input));
  if (field !== GAP_REFUSAL_FIELDS[code]) fail();
  const { datedSource: dated, monthlySource: monthly, events } = input;
  const differing = SCOPE_KEYS.filter((key) => dated[key] !== monthly[key]);
  const shown = (key: keyof typeof SCOPE_WORDS, source: typeof dated) => (key === "cutoff" ? fundingDay(source.cutoff) : String(source[key]));
  const pairs = new Map<string, string>();
  let shared: { first: string; second: string; date: string; order: number } | null = null;
  for (const item of events) {
    const key = `${item.date} ${item.order}`;
    const first = pairs.get(key);
    if (first !== undefined && shared === null) shared = { first, second: item.id, date: item.date, order: item.order };
    pairs.set(key, item.id);
  }
  const row = (reason: string, changed: string) => ({ id: record.id, label: record.label, code, reason, changed });
  if (code === "SOURCE_CONTEXT_MISMATCH") {
    if (!differing.length) return fail();
    return row(differing.map((key) => SCOPE_WORDS[key][0]).join(" "),
      differing.map((key) => `${SCOPE_WORDS[key][1]}: ${shown(key, dated)} in the dated schedule, ${shown(key, monthly)} in the monthly plan.`).join(" "));
  }
  // The reference code checks in this order, so a later reason is only true when the earlier ones do not apply.
  if (differing.length) return fail();
  if (code === "LOOK_AHEAD_CUTOFF") {
    if (!(dated.cutoff > input.start)) return fail();
    return row("The cutoff date of the schedules is later than the start of the 13 weeks.", `Cutoff ${fundingDay(dated.cutoff)}; start ${fundingDay(input.start)}.`);
  }
  if (dated.cutoff > input.start || new Set(events.map((item) => item.id)).size !== events.length) return fail();
  if (code === "AMBIGUOUS_INTRADAY_ORDER") {
    if (shared === null) return fail();
    return row("Two events have the same date and the same place in the day, so their order is not known.",
      `${shared.first} and ${shared.second}: ${fundingDay(shared.date)}, place ${shared.order} in the day.`);
  }
  if (shared !== null) return fail();
  // The periods must follow each other from the start; otherwise the reference code gives another refusal.
  if (input.monthlySlices.some((slice, position) => slice.start !== (position ? input.monthlySlices[position - 1].endExclusive : input.start) || slice.endExclusive <= slice.start)) return fail();
  for (const slice of input.monthlySlices) {
    const gross = countedGross(events, slice.start, slice.endExclusive);
    const [receipts, payments] = [big(slice.receiptsMinor), big(slice.paymentsMinor)];
    if (gross.receipts === receipts && gross.payments === payments) continue;
    const day = new Date(`${slice.endExclusive}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - 1);
    return row(`The receipts and payments in the monthly plan are not the ones the dated events give for the same period.${
      gross.receipts - gross.payments === receipts - payments ? " The net amount is the same, and that is not enough." : ""}`,
    `${fundingDay(slice.start)} to ${fundingDay(day.toISOString().slice(0, 10))}: the plan has receipts ${fundingMoney(slice.receiptsMinor)} and payments ${fundingMoney(slice.paymentsMinor)}; `
      + `the dated events give ${fundingMoney(gross.receipts.toString())} and ${fundingMoney(gross.payments.toString())}.`);
  }
  return fail();
}

export function decodeProjectFunding(raw: unknown) {
  const report = reportSchema.parse(raw);
  if (new Set(report.cases.map((item) => item.id)).size !== report.cases.length) fail();
  const of = <T>(kind: CaseRecord["kind"], read: (record: CaseRecord) => T) => report.cases.filter((item) => item.kind === kind).map(read);
  const payments = of("payment", paymentCase);
  const headline = payments.find((item) => !item.stopped && item.reserveRequiredMinor === "0" && item.openingCashMinor === "0");
  const stopped = payments.find((item) => item.stopped);
  if (!headline || !stopped) return fail();
  if (headline.unpaidMinor === "0" || stopped.unpaidMinor !== headline.unpaidMinor) fail();
  const edges = payments.filter((item) => item !== headline && item !== stopped);
  const draws = of("draw", drawCase);
  // Computed and refused funding gap cases are kept apart: a refused case has no amount, and at least one computed case must exist.
  const gaps: ReturnType<typeof gapCase>[] = [];
  const refusedGaps: ReturnType<typeof refusedGapCase>[] = [];
  for (const record of report.cases.filter((item) => item.kind === "gap")) {
    const raw = unpack(record.outcome);
    const outcome = gapOutcome.parse(raw);
    if (outcome.status === "computed") gaps.push(gapCase(record, raw, outcome.result));
    else refusedGaps.push(refusedGapCase(record, outcome.code, outcome.field));
  }
  if (!edges.length || !draws.length || !gaps.length || new Set(edges.map((item) => item.reserveRequiredMinor)).size !== 1) fail();
  return {
    payment: { ...headline, facts: paymentFacts(headline) }, stopped, edges, edgeReserveMinor: edges[0].reserveRequiredMinor, draws, gaps, refusedGaps,
    producers: report.producers, plan: report.plan,
    digests: report.cases.map((item) => ({ id: item.id, label: item.label, inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256 })),
  };
}
export type ProjectFunding = ReturnType<typeof decodeProjectFunding>;

export function readProjectFunding() {
  try { return { kind: "ready" as const, value: decodeProjectFunding(observed) }; }
  catch (error) {
    // Schema and digest failures get one plain sentence; the page never shows part of a record.
    // Only this file's own two sentences are passed on; any other error (a parser message, for example) is not page text.
    const message = error instanceof Error && !(error instanceof z.ZodError) && OWN_MESSAGES.has(error.message) ? error.message : "The recorded cases could not be read.";
    return { kind: "unavailable" as const, message };
  }
}
