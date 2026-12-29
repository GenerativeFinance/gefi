// Reads the recorded fund reconciliation checks (#1563) for the Fund Performance Engine page. Nothing is calculated here
// beyond checking that the recorded figures agree with each other. The records come from
// platform/evaluation/fund_reconciliation_view.py. Amounts carry no currency in the reference code, so they are shown as
// plain numbers of the smallest currency unit.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./fund-reconciliation-observed.json" with { type: "json" };

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.string().regex(/^[a-f0-9]{40}$/);
const whole = z.string().regex(/^-?(0|[1-9]\d*)$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const rateText = z.string().regex(/^-?\d+(\.\d+)?$/);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const exact = z.object({ numerator: whole, denominator: z.string().regex(/^[1-9]\d*$/) }).strict();
const refused = z.object({ status: z.literal("refused"), code: z.string(), field: z.string() }).strict();
const computed = <T extends z.ZodType>(result: T) => z.object({ status: z.literal("computed"), result }).strict();
const record = z.object({ id: z.string(), label: z.string(), input: blob, outcome: blob }).strict();
const records = z.array(record).min(1);

const valueInput = z.object({
  mark: z.object({ date: day, valueMinor: whole, paidInMinor: whole, distributedMinor: whole }).strict(),
  movements: z.array(z.object({ id: z.string(), date: day, kind: z.literal("payout_from_marked_assets"), amountMinor: whole, evidenceId: z.null() }).strict()).min(1),
  asOf: day, reportedResidual: whole,
}).strict();
const valueResult = z.object({
  status: z.enum(["explained", "blocked_unexplained_residual"]), expectedResidualMinor: whole, reportedResidualMinor: whole, unexplainedMinor: whole,
  paidInMinor: whole, distributedMinor: whole, tvpi: exact.nullable(),
}).strict();
const contrastResult = z.object({ netTvpi: exact, netMarkFreshness: z.string() }).strict();
const contrastSide = z.object({
  residualValueMinor: whole, markDate: day,
  flows: z.array(z.object({ date: day, contributionMinor: whole, distributionMinor: whole }).passthrough()).min(1),
}).passthrough();
const contrastInput = z.object({ asOfDate: day, gross: contrastSide, net: contrastSide }).passthrough();

const event = z.discriminatedUnion("type", [
  z.object({ id: z.string(), date: day, type: z.literal("split"), payload: z.object({ numerator: z.number().int().positive(), denominator: z.number().int().positive() }).strict() }).strict(),
  z.object({ id: z.string(), date: day, type: z.literal("transfer"), payload: z.object({ from: z.string(), to: z.string(), shares: whole }).strict() }).strict(),
]);
const orderInput = z.object({
  config: z.object({ positions: z.array(z.object({ holder: z.string(), shares: whole }).strict()).min(1), events: z.array(event).min(1) }).passthrough(),
  effectiveOrder: z.record(z.string(), z.number().int().nullable()),
}).strict();
const orderResult = z.object({
  status: z.enum(["established", "withheld"]), sequencesTried: z.number().int().positive(), refusedOrders: z.array(z.string()),
  withheld: z.array(z.object({ kind: z.string(), id: z.string() }).strict()), holdings: z.record(z.string(), whole),
}).strict();

const conversionInput = z.object({
  note: z.object({ id: z.string(), principalMinor: whole, priceMinorPerShare: whole, fractionPolicy: z.enum(["cash_in_lieu", "not_agreed"]) }).strict(),
  requests: z.array(z.object({ id: z.string(), noteId: z.string(), allocations: z.array(z.object({ holder: z.string(), shares: whole }).strict()) }).strict()),
}).strict();
const conversionResult = z.object({
  entitlementShares: whole, issuedShares: whole, remainingShares: whole, status: z.enum(["retired", "open"]),
  requests: z.array(z.object({ id: z.string(), status: z.enum(["accepted", "refused_exceeds_entitlement"]), shares: whole, remainingShares: whole, delivery: z.enum(["first", "repeated"]) }).strict()),
  cashInLieuMinor: whole, unresolvedFractionMinor: whole,
}).strict();

const INSTALLMENT_STATUS = {
  payable: "Can be paid",
  withheld_rounding_policy: "Withheld: a displayed payout would fall",
  withheld_entitlement_fall: "Withheld: an exact entitlement falls",
} as const;
const installmentsInput = z.object({ terms: z.object({ classes: z.array(z.object({ id: z.string() }).passthrough()).min(1) }).passthrough(), installments: z.array(whole).min(1) }).strict();
const installmentsResult = z.object({
  status: z.enum(["reconciled", "withheld"]), cumulativeProceedsMinor: whole,
  installments: z.array(z.object({
    installment: z.number().int().positive(), proceedsMinor: whole, cumulativeProceedsMinor: whole, changeMinor: z.record(z.string(), whole), fallingClasses: z.array(z.string()),
    roundingResidual: z.record(z.string(), exact), status: z.enum(["payable", "withheld_rounding_policy", "withheld_entitlement_fall"]),
  }).strict()).min(1),
  cumulativePayoutMinor: z.record(z.string(), whole),
  waterfallAtCumulative: z.array(z.object({ cumulativeProceedsMinor: whole, classes: z.array(z.object({ classId: z.string(), payoutMinor: whole, payoutExactMinor: exact }).strict()).min(1) }).strict()).min(1),
}).strict();

const bridgeInput = z.object({ gross: whole, fees: whole, carry: whole, net: whole }).strict();
const bridgeResult = z.object({ grossMinor: whole, feesMinor: whole, carryMinor: whole, netMinor: whole }).strict();

const flows = z.array(z.tuple([day, whole])).min(1);
const RATE_REASONS: Record<string, string> = {
  rate_not_exported: "No rate was reported",
  nonconventional_cashflows_require_all_root_method: "These cash flows fit more than one rate, so no single rate is stated",
  no_opposite_sign_cashflows: "Cash flows in one direction only have no rate",
};
const rateResult = z.object({
  cashGainMinor: whole, annualRate: rateText.nullable(), residualMinor: z.string().regex(/^-?\d+(\.\d+)?(E[-+]?\d+)?$/).nullable(), toleranceMinor: whole,
  status: z.enum(["verified", "failed_residual", "unavailable"]), reason: z.string().nullable(),
}).strict();
const rateInput = z.object({ flows, exportedRate: rateText.nullable(), toleranceMinor: whole }).strict();
const side = z.object({ flows, annualRate: rateText.nullable() }).strict();
const facilityInput = z.object({ without: side, withFacility: side, toleranceMinor: whole }).strict();
const facilityResult = z.object({ withoutFacility: rateResult, withFacility: rateResult, gainChangeMinor: whole, ratesComparable: z.boolean() }).strict();

const pinnedFile = z.object({ path: z.string(), sha256: digest }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.fund-reconciliation-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(pinnedFile.extend({ sourceRevision: revision }).strict()).min(1), plan: pinnedFile,
  value: records, order: records, conversion: records, installments: records, bridge: records, rates: records, facility: record, producerContrast: record,
}).strict();
type Report = z.infer<typeof reportSchema>;
type Stored = z.infer<typeof record>;

export const FUND_CHECKS = [
  { id: "value", label: "Value left after a payout" },
  { id: "order", label: "Two ownership events on the same day" },
  { id: "conversion", label: "Converting a note into shares" },
  { id: "installments", label: "Payouts made in installments" },
  { id: "rates", label: "Annual rate against cash gain" },
] as const;
export type FundCheck = (typeof FUND_CHECKS)[number]["id"];
export const DEFAULT_FUND_CHECK: FundCheck = "value";
export const FUND_MODEL_SLUG = "fund-performance-engine";
/** Shown as plain text with a reason, never as a control. */
export const FUND_UNAVAILABLE_ACTIONS = [
  { name: "Create draft report input", reason: "Unavailable. The fund reporting workflow is not confirmed, and no service stores fund reports." },
  { name: "Share or export", reason: "Unavailable. Nothing on this page is stored, so there is nothing to share or export." },
  { name: "Release distribution", reason: "Unavailable. This page pays nobody and converts nothing. No service stores ownership records or agreements." },
] as const;
/** The catalogue filters this model page already carries, so choosing a check keeps the way back to the catalogue. */
export const catalogueValues = (params: Record<string, string | string[] | undefined>) =>
  (["q", "family", "evidence", "availability"] as const).flatMap((key): [string, string][] => { const value = params[key]; return typeof value === "string" ? [[key, value]] : []; });

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function unpack(value: { json: string; sha256: string }): unknown {
  if (sha(value.json) !== value.sha256) throw new Error("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}
const disagree = (): never => { throw new Error("The recorded figures do not agree with each other."); };
const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** A whole amount or share count with thousands separators: "-2000" → "−2,000". */
export const wholeText = (value: string | bigint) => { const n = BigInt(value); return `${n < 0n ? "−" : ""}${group((n < 0n ? -n : n).toString())}`; };
/** An exact multiple to two decimals, rounded half up: 6/5 → "1.20×". */
export function multipleText(value: z.infer<typeof exact>): string {
  const n = BigInt(value.numerator), d = BigInt(value.denominator);
  if (n < 0n) throw new Error("Not a multiple.");
  const text = ((n * 200n + d) / (2n * d)).toString().padStart(3, "0");
  return `${group(text.slice(0, -2))}.${text.slice(-2)}×`;
}
/** A decimal rate as a percentage to two decimals, rounded half up: "0.4586885265" → "45.87%". Null stays null; it is never 0%. */
export function rateText2(value: string | null): string | null {
  if (value === null) return null;
  const negative = value.startsWith("-");
  const [w, f = ""] = value.replace("-", "").split(".");
  const scaled = BigInt(w + f) * 10000n, unit = 10n ** BigInt(f.length);
  const text = ((2n * scaled + unit) / (2n * unit)).toString().padStart(3, "0");
  return `${negative ? "−" : ""}${group(text.slice(0, -2))}.${text.slice(-2)}%`;
}
/** A decimal rate as an exact pair, for comparing two rates without floating point. */
const decimalValue = (value: string): [bigint, bigint] => { const [w, f = ""] = value.split("."); return [BigInt(w + f), 10n ** BigInt(f.length)]; };
/** An exact amount as a whole number and a fraction: 30/7 → "4 2/7". */
export function exactText(value: z.infer<typeof exact>): string {
  const n = BigInt(value.numerator), d = BigInt(value.denominator);
  const sign = n < 0n ? "−" : "", a = n < 0n ? -n : n;
  const rest = a % d;
  return rest === 0n ? `${sign}${group((a / d).toString())}` : a < d ? `${sign}${rest}/${d}` : `${sign}${group((a / d).toString())} ${rest}/${d}`;
}
/** The first two decimals of a recorded leftover, cut and not rounded, so the text never overstates agreement. */
function leftoverText(value: string): string {
  if (/E/.test(value)) return /E-/.test(value) || /^-?0/.test(value) ? "less than 0.01" : disagree();
  const [w, f = ""] = value.replace("-", "").split(".");
  return `${value.startsWith("-") ? "−" : ""}${group(w)}.${f.padEnd(2, "0").slice(0, 2)}`;
}
const digests = (item: Stored) => ({ id: item.id, label: item.label, inputSha256: item.input.sha256, outcomeSha256: item.outcome.sha256 });

function decodeValue(report: Report) {
  const rows = report.value.map((item) => {
    const input = valueInput.parse(unpack(item.input));
    const r = computed(valueResult).parse(unpack(item.outcome)).result;
    const paidOut = input.movements.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n);
    const explained = r.status === "explained";
    if (BigInt(r.expectedResidualMinor) !== BigInt(input.mark.valueMinor) - paidOut || r.reportedResidualMinor !== input.reportedResidual) disagree();
    if (BigInt(r.unexplainedMinor) !== BigInt(r.reportedResidualMinor) - BigInt(r.expectedResidualMinor) || explained !== (r.unexplainedMinor === "0") || explained !== (r.tvpi !== null)) disagree();
    if (r.tvpi && BigInt(r.tvpi.numerator) * BigInt(r.paidInMinor) !== (BigInt(r.distributedMinor) + BigInt(r.expectedResidualMinor)) * BigInt(r.tvpi.denominator)) disagree();
    return { ...digests(item), explained, markDate: input.mark.date, asOf: input.asOf, payoutDate: input.movements[0].date, marked: wholeText(input.mark.valueMinor), paidIn: wholeText(r.paidInMinor),
      paidOut: wholeText(paidOut), expected: wholeText(r.expectedResidualMinor), reported: wholeText(r.reportedResidualMinor), unexplained: wholeText(r.unexplainedMinor),
      // A blocked value has no multiple at all.
      multiple: r.tvpi ? multipleText(r.tvpi) : null };
  });
  const contrast = computed(contrastResult).parse(unpack(report.producerContrast.outcome)).result;
  const lead = rows.find((row) => row.explained), blocked = rows.find((row) => !row.explained);
  if (!lead || !blocked || !lead.multiple) throw new Error("The payout case is not recorded.");
  // The page says the existing code was given the same facts as the blocked case, so the recorded input must be those facts
  // and the multiple it returned must be the one those facts give.
  const given = contrastInput.parse(unpack(report.producerContrast.input));
  const paidIn = given.net.flows.reduce((sum, flow) => sum + BigInt(flow.contributionMinor), 0n);
  const paidOut = given.net.flows.reduce((sum, flow) => sum + BigInt(flow.distributionMinor), 0n);
  const residual = BigInt(given.net.residualValueMinor);
  if (wholeText(residual) !== blocked.reported || wholeText(paidIn) !== blocked.paidIn || wholeText(paidOut) !== blocked.paidOut) disagree();
  if (given.net.markDate !== blocked.markDate || given.asOfDate !== blocked.asOf) disagree();
  if (paidIn <= 0n || BigInt(contrast.netTvpi.numerator) * paidIn !== (paidOut + residual) * BigInt(contrast.netTvpi.denominator)) disagree();
  return { check: "value" as const, rows, lead: { ...lead, multiple: lead.multiple }, blocked,
    contrast: { ...digests(report.producerContrast), multiple: multipleText(contrast.netTvpi), markAccepted: contrast.netMarkFreshness === "fresh" } };
}

function orderRow(item: Stored) {
  const input = orderInput.parse(unpack(item.input));
  const r = computed(orderResult).parse(unpack(item.outcome)).result;
  const { events, positions } = input.config;
  if (events.some((e) => !(e.id in input.effectiveOrder)) || Object.keys(input.effectiveOrder).length !== events.length) disagree();
  const ranks = events.map((e) => input.effectiveOrder[e.id]);
  const known = ranks.every((rank) => rank !== null);
  const names = { split: "split", transfer: "transfer" } as const;
  const stated = known ? [...events].sort((a, b) => input.effectiveOrder[a.id]! - input.effectiveOrder[b.id]!).map((e) => names[e.type]).join(", then ") : "Not recorded";
  const withheld = new Set(r.withheld.filter((row) => row.kind === "holder").map((row) => row.id));
  if ((r.status === "established") !== (r.withheld.length === 0)) disagree();
  const holders = positions.map((position) => {
    const shares = r.holdings[position.holder];
    if ((shares === undefined) !== withheld.has(position.holder)) disagree();
    return { holder: position.holder, before: wholeText(position.shares), after: shares === undefined ? null : wholeText(shares) };
  });
  return { ...digests(item), stated: stated[0].toUpperCase() + stated.slice(1), established: r.status === "established", holders, ordersTried: r.sequencesTried,
    listed: events.map((e) => `${e.id} (${names[e.type]})`).join(", "),
    events: events.map((e) => e.type === "split" ? `a ${e.payload.numerator}-for-${e.payload.denominator} share split` : `a transfer of ${wholeText(e.payload.shares)} shares from ${e.payload.from} to ${e.payload.to}`) };
}
function decodeOrder(report: Report) {
  const all = report.order.map(orderRow);
  // The renamed case repeats the first one with other event names and list order; it is kept in secondary details.
  const renamed = all.find((row) => row.id === "renamed-and-relisted") ?? null;
  const rows = all.filter((row) => row !== renamed);
  return { check: "order" as const, rows, renamed, date: orderInput.parse(unpack(report.order[0].input)).config.events[0].date };
}

function decodeConversion(report: Report) {
  const rows = report.conversion.map((item) => {
    const input = conversionInput.parse(unpack(item.input));
    const r = computed(conversionResult).parse(unpack(item.outcome)).result;
    const principal = BigInt(input.note.principalMinor), price = BigInt(input.note.priceMinorPerShare);
    const leftover = principal % price;
    if (BigInt(r.entitlementShares) !== principal / price || BigInt(r.issuedShares) + BigInt(r.remainingShares) !== BigInt(r.entitlementShares)) disagree();
    if ((r.status === "retired") !== (r.remainingShares === "0") || BigInt(r.cashInLieuMinor) + BigInt(r.unresolvedFractionMinor) > leftover) disagree();
    if (r.requests.length !== input.requests.length) disagree();
    const accepted = r.requests.filter((row) => row.delivery === "first" && row.status === "accepted").reduce((sum, row) => sum + BigInt(row.shares), 0n);
    if (accepted !== BigInt(r.issuedShares)) disagree();
    const requests = r.requests.map((row, index) => ({
      key: `${item.id}-${index}`, name: row.id, shares: wholeText(row.shares),
      result: row.delivery === "repeated" ? "Repeat of an earlier request: nothing changes"
        : row.status === "accepted" ? `Accepted. ${wholeText(row.remainingShares)} shares left to issue` : "Refused whole: more than the note allows",
    }));
    return { ...digests(item), principal: wholeText(principal), price: wholeText(price), entitlement: wholeText(r.entitlementShares), issued: wholeText(r.issuedShares),
      remaining: wholeText(r.remainingShares), converted: r.status === "retired", requests, leftover: wholeText(leftover),
      leftoverResult: leftover === 0n ? "Nothing left over" : r.cashInLieuMinor !== "0" ? `${wholeText(r.cashInLieuMinor)} owed in cash, once`
        : r.unresolvedFractionMinor !== "0" ? `${wholeText(r.unresolvedFractionMinor)} left open: no rule was agreed` : "Not owed until the last share is issued" };
  });
  return { check: "conversion" as const, rows };
}

function decodeInstallments(report: Report) {
  const cases = report.installments.map((item) => {
    const input = installmentsInput.parse(unpack(item.input));
    const r = computed(installmentsResult).parse(unpack(item.outcome)).result;
    if (r.installments.length !== input.installments.length || r.waterfallAtCumulative.length !== r.installments.length) disagree();
    let before: Record<string, bigint> = {};
    const rows = r.installments.flatMap((row, index) => {
      const payouts = r.waterfallAtCumulative[index];
      if (row.proceedsMinor !== input.installments[index] || payouts.cumulativeProceedsMinor !== row.cumulativeProceedsMinor) disagree();
      let paid = 0n;
      const lines = payouts.classes.map((line) => {
        const residual = row.roundingResidual[line.classId], change = row.changeMinor[line.classId];
        if (!residual || change === undefined) disagree();
        const displayed = BigInt(line.payoutMinor), en = BigInt(line.payoutExactMinor.numerator), ed = BigInt(line.payoutExactMinor.denominator);
        // Displayed payout less exact payout must be the adjustment the check reports.
        if ((displayed * ed - en) * BigInt(residual.denominator) !== BigInt(residual.numerator) * ed) disagree();
        if (BigInt(change) !== displayed - (before[line.classId] ?? 0n) || row.fallingClasses.includes(line.classId) !== (BigInt(change) < 0n)) disagree();
        paid += BigInt(change);
        const adjustment = exactText(residual);
        return { key: `${item.id}-${row.installment}-${line.classId}`, installment: row.installment, proceeds: wholeText(row.proceedsMinor), cumulative: wholeText(row.cumulativeProceedsMinor),
          classId: line.classId, exact: exactText(line.payoutExactMinor), displayed: wholeText(displayed), adjustment: /^[−0]/.test(adjustment) ? adjustment : `+${adjustment}`,
          change: wholeText(change), falls: BigInt(change) < 0n, status: INSTALLMENT_STATUS[row.status], payable: row.status === "payable" };
      });
      if (paid !== BigInt(row.proceedsMinor) || (row.status === "payable") !== (row.fallingClasses.length === 0)) disagree();
      before = Object.fromEntries(payouts.classes.map((line) => [line.classId, BigInt(line.payoutMinor)]));
      return lines;
    });
    if ((r.status === "reconciled") !== rows.every((row) => row.payable)) disagree();
    return { ...digests(item), reconciled: r.status === "reconciled", rows, total: wholeText(r.cumulativeProceedsMinor) };
  });
  return { check: "installments" as const, cases };
}

function rateRow(r: z.infer<typeof rateResult>, reported: string | null) {
  if ((r.status === "verified") !== (r.annualRate !== null) || (r.status === "unavailable") !== (r.residualMinor === null) || (r.status === "unavailable") !== (r.reason !== null)) disagree();
  if (r.annualRate !== null && r.annualRate !== reported) disagree();
  const reason = r.reason === null ? null : RATE_REASONS[r.reason] ?? disagree();
  return { gain: wholeText(r.cashGainMinor), reported: rateText2(reported),
    // Only a rate that satisfies its own cash flows is shown as the rate. Otherwise the cell gives the reason.
    rate: rateText2(r.annualRate), tolerance: wholeText(r.toleranceMinor),
    result: r.status === "verified" ? "Agrees with the cash flows" : r.status === "failed_residual" ? `Does not agree: ${leftoverText(r.residualMinor!)} is left over` : `Unavailable: ${reason}`,
    leftover: r.residualMinor === null ? null : leftoverText(r.residualMinor), verified: r.status === "verified" };
}
function decodeRates(report: Report) {
  const rows = report.rates.map((item) => {
    const input = rateInput.parse(unpack(item.input));
    const r = computed(rateResult).parse(unpack(item.outcome)).result;
    if (BigInt(r.cashGainMinor) !== input.flows.reduce((sum, [, value]) => sum + BigInt(value), 0n)) disagree();
    return { ...digests(item), ...rateRow(r, input.exportedRate), flows: input.flows.map(([date, value]) => `${date}: ${wholeText(value)}`).join("; ") };
  });
  const input = facilityInput.parse(unpack(report.facility.input));
  const r = computed(facilityResult).parse(unpack(report.facility.outcome)).result;
  if (BigInt(r.gainChangeMinor) !== BigInt(r.withFacility.cashGainMinor) - BigInt(r.withoutFacility.cashGainMinor)) disagree();
  const sides = ([["Capital called at the start", input.without, r.withoutFacility], ["Facility delays the capital call", input.withFacility, r.withFacility]] as const).map(([name, given, result]) =>
    ({ name, ...rateRow(result, given.annualRate), paidOn: given.flows[0][0], paid: wholeText((-BigInt(given.flows[0][1])).toString()), received: wholeText(given.flows[given.flows.length - 1][1]) }));
  if (r.ratesComparable !== sides.every((row) => row.verified)) disagree();
  // The caption says the rate rises while the gain falls. That must be what the record shows, not an assumption.
  const [plain, delayed] = [r.withoutFacility.annualRate, r.withFacility.annualRate].map((rate) => (rate === null ? null : decimalValue(rate)));
  if (plain === null || delayed === null || BigInt(r.gainChangeMinor) >= 0n || delayed[0] * plain[1] <= plain[0] * delayed[1]) disagree();
  return { check: "rates" as const, rows, facility: { ...digests(report.facility), sides, gainChange: wholeText(r.gainChangeMinor), comparable: r.ratesComparable } };
}

function decodeBridge(report: Report) {
  return report.bridge.map((item) => {
    const input = bridgeInput.parse(unpack(item.input));
    const outcome = z.discriminatedUnion("status", [computed(bridgeResult), refused]).parse(unpack(item.outcome));
    const gap = BigInt(input.gross) - BigInt(input.fees) - BigInt(input.carry) - BigInt(input.net);
    if ((outcome.status === "computed") !== (gap === 0n) || (outcome.status === "refused" && (outcome.code !== "PERSPECTIVE_BRIDGE" || outcome.field !== gap.toString()))) disagree();
    return { ...digests(item), gross: wholeText(input.gross), fees: wholeText(input.fees), carry: wholeText(input.carry), net: wholeText(input.net),
      result: gap === 0n ? "Adds up exactly" : `Refused: the four amounts differ by ${wholeText(gap < 0n ? -gap : gap)}` };
  });
}

export function decodeFundReconciliation(raw: unknown, selection?: string | string[]) {
  if (Array.isArray(selection)) throw new Error("The address names more than one fund check.");
  const report = reportSchema.parse(raw);
  const check = FUND_CHECKS.find((item) => item.id === (selection ?? DEFAULT_FUND_CHECK));
  if (!check) throw new Error("The address names a fund check that is not recorded.");
  const view = check.id === "value" ? decodeValue(report) : check.id === "order" ? decodeOrder(report) : check.id === "conversion" ? decodeConversion(report)
    : check.id === "installments" ? decodeInstallments(report) : decodeRates(report);
  return { ...view, label: check.label, bridge: decodeBridge(report), producers: report.producers, plan: report.plan };
}
export type FundReconciliationView = ReturnType<typeof decodeFundReconciliation>;

export function readFundReconciliation(selection?: string | string[]) {
  try { return { kind: "ready" as const, value: decodeFundReconciliation(observed, selection) }; }
  catch (error) {
    // Schema and digest failures get one plain sentence; the page never shows part of a record.
    const message = error instanceof z.ZodError || !(error instanceof Error) ? "The recorded fund check could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}
