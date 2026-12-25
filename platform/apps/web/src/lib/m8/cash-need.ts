// Reads the recorded cash-order and group-cash references (#1550) for /scenarios/observed. Nothing is calculated here
// beyond checking that the recorded figures agree with each other and with their inputs. The records come from
// platform/evaluation/cash_need_view.py. Synthetic reference only: not a cash review, a treasury plan or a registered model.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./cash-need-observed.json" with { type: "json" };
import { formatAmount, formatMinor } from "./report-format.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const minor = z.string().regex(/^(0|-?[1-9]\d*)$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const ORDER_PATH = "services/quant-engine/gefi_quant/cash_order_gap.py";
const GROUP_PATH = "services/quant-engine/gefi_quant/group_cash.py";

const eventSchema = z.object({ id: z.string(), date, kind: z.enum(["receipt", "payment"]), amountMinor: minor, order: z.number().int().nullable() }).strict();
const bookSchema = z.object({
  currency, minorDigits: z.number().int().min(0).max(6), entityId: z.string(), scenarioId: z.string(), startDate: date, endDate: date,
  bookCashMinor: minor, restrictedCashMinor: minor, floorMinor: minor, bridgeMinor: minor, events: z.array(eventSchema),
}).strict();
const needSchema = z.object({ minimumMinor: minor, maximumMinor: minor, minimumDate: date.nullable(), maximumDate: date.nullable() }).strict();
const needResultSchema = z.object({
  version: z.string(), entityId: z.string(), scenarioId: z.string(), currency, minorDigits: z.number().int(), openingSpendableMinor: minor, closingMinor: minor,
  days: z.array(z.object({ date, bestLowMinor: minor, worstLowMinor: minor, closeMinor: minor }).strict()),
  orderKnown: z.boolean(), need: needSchema, uncoveredAfterBridge: z.object({ minimumMinor: minor, maximumMinor: minor }).strict(),
}).strict();

const groupInputSchema = z.object({
  book: z.object({
    groupId: z.string(), scenarioId: z.string(), reportingCurrency: currency, reportingMinorDigits: z.number().int().min(0).max(6), startDate: date, endDate: date,
    entities: z.array(z.object({
      entityId: z.string(), currency, minorDigits: z.number().int().min(0).max(6), bookCashMinor: minor, restrictedCashMinor: minor, floorMinor: minor, events: z.array(eventSchema),
    }).strict()).min(2),
    transfers: z.array(z.object({
      id: z.string(), kind: z.enum(["funding", "fee"]), fromEntityId: z.string(), toEntityId: z.string(), sentMinor: minor, receivedMinor: minor, sentOn: date, settledOn: date,
    }).strict()),
    rates: z.array(z.object({ currency, date, rate: z.string().regex(/^\d+(\.\d+)?$/), source: z.string() }).strict()),
  }).strict(),
  cutoffs: z.array(date).min(1),
}).strict();
const groupResultSchema = z.object({
  version: z.string(), groupId: z.string(), scenarioId: z.string(), reportingCurrency: currency, reportingMinorDigits: z.number().int(),
  entities: z.array(needResultSchema).min(2),
  cutoffs: z.array(z.object({
    date, entities: z.array(z.object({ entityId: z.string(), currency, closeMinor: minor, translatedMinor: minor }).strict()),
    inTransitMinor: minor, inTransitIds: z.array(z.string()), groupMinor: minor, roundingMinor: minor,
    eliminated: z.object({ paidMinor: minor, receivedMinor: minor, conversionMinor: minor }).strict(),
  }).strict()).min(1),
  breaches: z.array(needSchema.extend({ entityId: z.string(), currency }).strict()),
  status: z.enum(["entity_breach", "within_floors"]), groupPositive: z.boolean(), rateSources: z.array(z.string()),
}).strict();
const refusedSchema = z.object({ status: z.literal("refused"), code: z.literal("RATE_MISSING"), field: z.string().regex(/^[A-Z]{3}@\d{4}-\d{2}-\d{2}$/) }).strict();
const companyOutcomeSchema = z.object({ status: z.literal("computed"), result: needResultSchema }).strict();
const groupOutcomeSchema = z.discriminatedUnion("status", [z.object({ status: z.literal("computed"), result: groupResultSchema }).strict(), refusedSchema]);

const invoiceInputSchema = z.object({
  invoice: z.object({ id: z.string(), faceMinor: minor, issuedOn: date }).passthrough(),
  cutoffs: z.array(date).min(1), payment: z.object({ id: z.string() }).passthrough(), paymentCutoffs: z.array(date).min(1),
  forecastCutoffs: z.array(date), outcomeObservedOn: date,
}).strict();
const invoiceOutcomeSchema = z.object({
  views: z.array(z.object({
    version: z.string(), invoiceId: z.string(), cutoff: date, faceMinor: minor, cashReceivedMinor: minor, writtenOffMinor: minor, outstandingMinor: minor,
    expected: z.array(z.object({ promiseId: z.string(), revision: z.number().int().min(1), dueOn: date, amountMinor: minor, overdue: z.boolean() }).strict()),
    unresolvedMinor: minor,
  }).strict()).min(1),
  paymentStatus: z.array(z.object({ cutoff: date, status: z.enum(["awaiting_approval", "approved", "settled"]) }).strict()).min(1),
  accuracy: z.object({ status: z.enum(["assessable", "unassessed"]), reason: z.string().nullable(), forecastCutoffs: z.array(date) }).strict(),
}).strict();

const producerSchema = z.object({ path: z.string(), sourceRevision: z.string().regex(/^[a-f0-9]{40}$/), sha256: digest, version: z.string() }).strict();
const reportSchema = z.object({
  schema: z.literal("gefi.cash-need-view.v1"), scope: z.literal("public_synthetic_reference_only"),
  producers: z.array(producerSchema).length(2), plan: z.object({ path: z.string(), sha256: digest }).strict(),
  cases: z.array(z.object({ id: z.string(), label: z.string(), kind: z.enum(["company", "group"]), input: blob, outcome: blob }).strict()).min(1),
  invoice: z.object({ input: blob, outcome: blob }).strict(),
}).strict();

type Book = z.infer<typeof bookSchema>;
type NeedResult = z.infer<typeof needResultSchema>;
type GroupInput = z.infer<typeof groupInputSchema>;
export type CashNeedParams = Record<string, string | string[] | undefined>;

export const DEFAULT_NEED_CASE = "payroll-first";
export const NEED_CASES = observed.cases.map(({ id, label }) => ({ id, label }));
/** The address values of the comparison form above this section. Each form carries the other's values. */
const COMPARISON_KEYS = ["baseline", "comparison", "runtime"];
export const comparisonValues = (params: CashNeedParams) =>
  COMPARISON_KEYS.flatMap((key): [string, string][] => { const value = params[key]; return typeof value === "string" ? [[key, value]] : []; });

function unpack(value: z.infer<typeof blob>): unknown {
  if (createHash("sha256").update(value.json).digest("hex") !== value.sha256) throw new Error("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}
const fail = (): never => { throw new Error("The recorded cash figures do not agree with each other."); };
const big = (value: string) => BigInt(value);
const least = (values: bigint[]) => values.reduce((low, value) => (value < low ? value : low));
const above = (value: bigint) => (value > 0n ? value : 0n);
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "2027-02-05" → "Friday 2027-02-05". */
export const dayName = (value: string) => `${WEEKDAYS[new Date(`${value}T00:00:00Z`).getUTCDay()]} ${value}`;

/** Checks one company's recorded need against its own book, and returns the lowest balance in the best and worst order. */
function checkNeed(book: Book, result: NeedResult, version: string) {
  if (result.version !== version || result.entityId !== book.entityId || result.scenarioId !== book.scenarioId) fail();
  if (result.currency !== book.currency || result.minorDigits !== book.minorDigits) fail();
  const opening = big(book.bookCashMinor) - big(book.restrictedCashMinor);
  if (big(result.openingSpendableMinor) !== opening) fail();
  const dates = [...new Set(book.events.map((event) => event.date))].sort();
  if (dates.join() !== result.days.map((row) => row.date).join()) fail();
  let balance = opening;
  for (const row of result.days) {
    for (const event of book.events) if (event.date === row.date) balance += event.kind === "receipt" ? big(event.amountMinor) : -big(event.amountMinor);
    if (big(row.closeMinor) !== balance || big(row.bestLowMinor) < big(row.worstLowMinor) || big(row.bestLowMinor) > balance) fail();
  }
  if (big(result.closingMinor) !== balance) fail();
  const bestLow = least([opening, ...result.days.map((row) => big(row.bestLowMinor))]);
  const worstLow = least([opening, ...result.days.map((row) => big(row.worstLowMinor))]);
  const floor = big(book.floorMinor);
  const [low, high] = [above(floor - bestLow), above(floor - worstLow)];
  const { need, uncoveredAfterBridge: left } = result;
  if (big(need.minimumMinor) !== low || big(need.maximumMinor) !== high || result.orderKnown !== (low === high)) fail();
  if ((need.minimumDate === null) !== (low === 0n) || (need.maximumDate === null) !== (high === 0n)) fail();
  const bridge = big(book.bridgeMinor);
  if (big(left.minimumMinor) !== above(low - bridge) || big(left.maximumMinor) !== above(high - bridge)) fail();
  return { bestLowMinor: bestLow.toString(), worstLowMinor: worstLow.toString() };
}

const range = (low: string, high: string, show: (value: string) => string) => (low === high ? show(low) : `${show(low)} to ${show(high)}`);

function companyRow(book: Omit<Book, "scenarioId" | "startDate" | "endDate" | "bridgeMinor">, result: NeedResult, lows: { bestLowMinor: string; worstLowMinor: string }) {
  const money = (value: string) => formatMinor(value, book.minorDigits, book.currency);
  return {
    entityId: book.entityId, currency: book.currency,
    bookCash: money(book.bookCashMinor), restricted: money(book.restrictedCashMinor), spendable: money(result.openingSpendableMinor), minimum: money(book.floorMinor),
    // The worst order gives the lower balance, so it is written first.
    lowest: range(lows.worstLowMinor, lows.bestLowMinor, money), close: money(result.closingMinor),
    short: result.need.maximumMinor === "0" ? "Not short" : range(result.need.minimumMinor, result.need.maximumMinor, money),
    shortOn: result.need.maximumDate,
  };
}

function shortSentence(entityId: string, need: z.infer<typeof needSchema>, money: (value: string) => string) {
  if (need.maximumMinor === "0" || need.maximumDate === null) return null;
  if (need.minimumMinor === need.maximumMinor) return `${entityId} is short of its minimum by ${money(need.maximumMinor)} on ${dayName(need.maximumDate)}.`;
  return `${entityId} may be short of its minimum by anything from ${money(need.minimumMinor)} to ${money(need.maximumMinor)} on ${dayName(need.maximumDate)}. ` +
    "It depends on which same-day item clears first, and that order is not recorded.";
}

function decodeCompany(record: { input: z.infer<typeof blob>; outcome: z.infer<typeof blob> }, version: string) {
  const book = bookSchema.parse(unpack(record.input));
  const { result } = companyOutcomeSchema.parse(unpack(record.outcome));
  const lows = checkNeed(book, result, version);
  const money = (value: string) => formatMinor(value, book.minorDigits, book.currency);
  const short = shortSentence(book.entityId, result.need, money);
  const dayClose = result.days.find((row) => row.date === result.need.maximumDate)?.closeMinor;
  const funded = book.bridgeMinor !== "0";
  const stated = short === null ? `Nobody is short: ${book.entityId} stays at or above its minimum of ${money(book.floorMinor)} on every day of this case.`
    : dayClose !== undefined && big(dayClose) >= big(book.floorMinor) ? `${short} The same day still closes at ${money(dayClose)}, so a closing balance alone would not show it.` : short;
  // The need is measured before any funding, so a funded case must not lead with an unqualified "is short".
  const lead = funded && short !== null ? `Before the funding recorded as in place: ${stated}` : stated;
  const left = result.uncoveredAfterBridge;
  return {
    kind: "company" as const, status: "computed" as const, lead, row: companyRow(book, result, lows),
    period: `${book.startDate} to ${book.endDate}`,
    events: book.events.map((event) => ({
      id: event.id, text: `${event.kind === "receipt" ? "Money in" : "Money out"} of ${money(event.amountMinor)} on ${dayName(event.date)}`,
      order: event.order === null ? "Order within the day not recorded" : `Position ${event.order} within the day`,
    })),
    funding: funded ? {
      inPlace: money(book.bridgeMinor),
      uncovered: left.maximumMinor === "0" ? "Nothing is left uncovered." : `${range(left.minimumMinor, left.maximumMinor, money)} is left uncovered.`,
    } : null,
  };
}

function rateSummary(rates: GroupInput["book"]["rates"], reporting: string) {
  const byCurrency = new Map<string, Map<string, string[]>>();
  for (const row of rates) {
    const table = byCurrency.get(row.currency) ?? new Map<string, string[]>();
    table.set(row.rate, [...(table.get(row.rate) ?? []), row.date]);
    byCurrency.set(row.currency, table);
  }
  return [...byCurrency].sort(([a], [b]) => a.localeCompare(b)).map(([name, table]) => {
    const [usual, ...others] = [...table].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const exceptions = others.map(([rate, dates]) => `${rate} on ${dates.sort().join(", ")}`).join("; ");
    return `1 ${name} = ${usual[0]} ${reporting}${exceptions ? ` (${exceptions})` : ""}`;
  });
}

function decodeGroup(record: { input: z.infer<typeof blob>; outcome: z.infer<typeof blob> }, groupVersion: string, needVersion: string) {
  const { book, cutoffs } = groupInputSchema.parse(unpack(record.input));
  const outcome = groupOutcomeSchema.parse(unpack(record.outcome));
  const reporting = (value: string) => formatMinor(value, book.reportingMinorDigits, book.reportingCurrency);
  const transfers = book.transfers.map((transfer) => {
    const [payer, payee] = [transfer.fromEntityId, transfer.toEntityId].map((id) => book.entities.find((entity) => entity.entityId === id) ?? fail());
    return {
      id: transfer.id, kind: transfer.kind === "funding" ? "Funding" : "Fee",
      text: `${payer.entityId} sends ${formatMinor(transfer.sentMinor, payer.minorDigits, payer.currency)} on ${dayName(transfer.sentOn)}. ` +
        `${payee.entityId} receives ${formatMinor(transfer.receivedMinor, payee.minorDigits, payee.currency)} on ${dayName(transfer.settledOn)}.`,
    };
  });
  const common = { kind: "group" as const, period: `${book.startDate} to ${book.endDate}`, transfers, reportingCurrency: book.reportingCurrency,
    rateSources: [...new Set(book.rates.map((row) => row.source))].sort(), rates: rateSummary(book.rates, book.reportingCurrency) };
  if (outcome.status === "refused") {
    const [name, when] = outcome.field.split("@");
    if (book.rates.some((row) => row.currency === name && row.date === when)) fail();
    return { ...common, status: "refused" as const, code: outcome.code,
      lead: `Results withheld: there is no ${name} exchange rate for ${dayName(when)}.`,
      reason: "A rate from another day is never carried forward, so no company or group figure is shown for this case." };
  }
  const { result } = outcome;
  if (result.version !== groupVersion || result.groupId !== book.groupId || result.scenarioId !== book.scenarioId) fail();
  if (result.reportingCurrency !== book.reportingCurrency || result.reportingMinorDigits !== book.reportingMinorDigits) fail();
  if (result.entities.map((row) => row.entityId).join() !== book.entities.map((row) => row.entityId).join()) fail();
  if (result.cutoffs.map((row) => row.date).join() !== cutoffs.join() || result.rateSources.join() !== common.rateSources.join()) fail();
  const digitsOf = new Map(book.entities.map((entity) => [entity.entityId, entity]));
  for (const row of result.cutoffs) {
    if (row.entities.map((cell) => `${cell.entityId}:${cell.currency}`).join() !== book.entities.map((entity) => `${entity.entityId}:${entity.currency}`).join()) fail();
    const lines = row.entities.reduce((sum, cell) => sum + big(cell.translatedMinor), 0n) + big(row.inTransitMinor) + big(row.roundingMinor);
    if (lines !== big(row.groupMinor)) fail();
    if (row.entities.some((cell) => cell.currency === book.reportingCurrency && cell.closeMinor !== cell.translatedMinor)) fail();
    if (row.inTransitIds.some((id) => !book.transfers.some((transfer) => transfer.id === id && transfer.sentOn <= row.date && row.date < transfer.settledOn))) fail();
  }
  const short = result.entities.filter((row) => row.need.maximumMinor !== "0");
  const breachKey = (row: { entityId: string; currency: string } & z.infer<typeof needSchema>) =>
    [row.entityId, row.currency, row.minimumMinor, row.maximumMinor, row.minimumDate, row.maximumDate].join("|");
  if (result.breaches.map(breachKey).join() !== short.map((row) => breachKey({ entityId: row.entityId, currency: row.currency, ...row.need })).join()) fail();
  if (result.status !== (short.length ? "entity_breach" : "within_floors")) fail();
  if (result.groupPositive !== result.cutoffs.every((row) => big(row.groupMinor) > 0n)) fail();
  // Transfer legs are added to each company's own book by the reference code, so only the totals it reports are checked here.
  const rows = book.entities.map((entity, index) => {
    const own = result.entities[index];
    if (own.version !== needVersion || own.currency !== entity.currency || own.minorDigits !== entity.minorDigits) fail();
    const opening = big(entity.bookCashMinor) - big(entity.restrictedCashMinor);
    if (big(own.openingSpendableMinor) !== opening) fail();
    const bestLow = least([opening, ...own.days.map((day) => big(day.bestLowMinor))]);
    const worstLow = least([opening, ...own.days.map((day) => big(day.worstLowMinor))]);
    const floor = big(entity.floorMinor);
    if (big(own.need.minimumMinor) !== above(floor - bestLow) || big(own.need.maximumMinor) !== above(floor - worstLow)) fail();
    if (result.cutoffs.at(-1)?.date === book.endDate && result.cutoffs.at(-1)?.entities[index].closeMinor !== own.closingMinor) fail();
    return companyRow(entity, own, { bestLowMinor: bestLow.toString(), worstLowMinor: worstLow.toString() });
  });
  const lowestGroup = result.cutoffs.reduce((low, row) => (big(row.groupMinor) < big(low.groupMinor) ? row : low));
  const sentences = result.breaches.map((breach) => {
    const entity = digitsOf.get(breach.entityId) ?? fail();
    const sentence = shortSentence(breach.entityId, breach, (value) => formatMinor(value, entity.minorDigits, entity.currency)) ?? fail();
    const groupThatDay = result.cutoffs.find((row) => row.date === breach.maximumDate);
    return groupThatDay ? `${sentence} The group total that day is ${reporting(groupThatDay.groupMinor)}.` : sentence;
  });
  const lead = sentences.length ? sentences.join(" ") : `Nobody is short: every company stays at or above its own minimum on every day of this case.`;
  return {
    ...common, status: "computed" as const, lead, rows,
    groupNote: result.groupPositive
      ? `The group total stays above zero on every day shown; its lowest value is ${reporting(lowestGroup.groupMinor)} on ${dayName(lowestGroup.date)}.${short.length ? " A positive group total does not cover a company that is short." : ""}`
      : `The group total is at or below zero on at least one day; its lowest value is ${reporting(lowestGroup.groupMinor)} on ${dayName(lowestGroup.date)}.`,
    entityHeads: book.entities.map((entity) => ({ entityId: entity.entityId, currency: entity.currency })),
    days: result.cutoffs.map((row) => ({
      date: row.date,
      entities: row.entities.map((cell) => {
        const entity = digitsOf.get(cell.entityId) ?? fail();
        return { entityId: cell.entityId, own: formatMinor(cell.closeMinor, entity.minorDigits, entity.currency),
          translated: cell.currency === book.reportingCurrency ? null : reporting(cell.translatedMinor) };
      }),
      inTransit: reporting(row.inTransitMinor), inTransitIds: row.inTransitIds, conversion: reporting(row.eliminated.conversionMinor),
      rounding: reporting(row.roundingMinor), group: reporting(row.groupMinor),
    })),
  };
}

const PAYMENT_STATUS = {
  awaiting_approval: "Waiting for approval",
  approved: "Approved. No settlement has been seen at the bank",
  settled: "Settled: approved, and separately seen at the bank",
} as const;

function decodeInvoice(record: { input: z.infer<typeof blob>; outcome: z.infer<typeof blob> }, version: string) {
  const input = invoiceInputSchema.parse(unpack(record.input));
  const outcome = invoiceOutcomeSchema.parse(unpack(record.outcome));
  if (outcome.views.map((view) => view.cutoff).join() !== input.cutoffs.join()) fail();
  if (outcome.paymentStatus.map((row) => row.cutoff).join() !== input.paymentCutoffs.join()) fail();
  const units = (value: string) => formatAmount(value, 0);
  const rows = outcome.views.map((view) => {
    if (view.version !== version || view.invoiceId !== input.invoice.id || view.faceMinor !== input.invoice.faceMinor) fail();
    const promised = view.expected.reduce((sum, row) => sum + big(row.amountMinor), 0n);
    if (big(view.cashReceivedMinor) + big(view.writtenOffMinor) + promised + big(view.unresolvedMinor) !== big(view.faceMinor)) fail();
    if (big(view.faceMinor) - big(view.cashReceivedMinor) - big(view.writtenOffMinor) !== big(view.outstandingMinor)) fail();
    return {
      date: view.cutoff, received: units(view.cashReceivedMinor), writtenOff: units(view.writtenOffMinor), owed: units(view.outstandingMinor),
      unresolved: units(view.unresolvedMinor),
      promise: view.expected.length
        ? view.expected.map((row) => `${units(row.amountMinor)} still to come, due ${row.dueOn} (promise ${row.promiseId}, revision ${row.revision}${row.overdue ? ", overdue" : ""})`).join("; ")
        : "No promise in force",
    };
  });
  if (outcome.accuracy.status !== "unassessed" || outcome.accuracy.forecastCutoffs.length) fail();
  return {
    invoiceId: input.invoice.id, face: units(input.invoice.faceMinor), rows,
    payment: outcome.paymentStatus.map((row) => ({ date: row.cutoff, status: PAYMENT_STATUS[row.status] })),
    accuracy: "Accuracy: not assessed. No forecast was fixed before the outcome was seen, so there is nothing to score.",
    inputSha256: record.input.sha256, outcomeSha256: record.outcome.sha256,
  };
}

export function decodeCashNeed(raw: unknown, selection?: string | string[]) {
  if (Array.isArray(selection)) throw new Error("The address names more than one case.");
  const report = reportSchema.parse(raw);
  const producer = (path: string) => report.producers.find((item) => item.path === path) ?? fail();
  const [orderCode, groupCode] = [producer(ORDER_PATH), producer(GROUP_PATH)];
  const record = report.cases.find((item) => item.id === (selection ?? DEFAULT_NEED_CASE));
  if (!record) throw new Error("The address names a case that is not recorded.");
  const body = record.kind === "company" ? decodeCompany(record, orderCode.version) : decodeGroup(record, groupCode.version, orderCode.version);
  return {
    id: record.id, label: record.label, producers: [orderCode, groupCode], plan: report.plan,
    inputSha256: record.input.sha256, outcomeSha256: record.outcome.sha256, body, invoice: decodeInvoice(report.invoice, orderCode.version),
  };
}
export type CashNeedView = ReturnType<typeof decodeCashNeed>;

export function readCashNeed(selection?: string | string[]) {
  try { return { kind: "ready" as const, value: decodeCashNeed(observed, selection) }; }
  catch (error) {
    // Schema and digest failures get one plain sentence; the page never shows part of a record.
    const message = error instanceof z.ZodError || !(error instanceof Error) ? "The recorded case could not be read." : error.message;
    return { kind: "unavailable" as const, message };
  }
}
