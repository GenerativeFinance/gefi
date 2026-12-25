// Reads the recorded paper replay reference (#1562) for the portfolio page. Nothing is calculated here beyond checking
// that each record agrees with its own input. The records come from platform/evaluation/market_replay_view.py.
import { createHash } from "node:crypto";
import { z } from "zod";
import observed from "./market-replay-observed.json" with { type: "json" };

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const whole = z.string().regex(/^-?(0|[1-9]\d*)$/);
const decimalText = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/);
const count = z.number().int().min(0);
const blob = z.object({ json: z.string(), sha256: digest }).strict();
const fraction = z.object({ numerator: whole, denominator: z.string().regex(/^[1-9]\d*$/) }).strict();

const windowPlan = z.object({ windowId: z.string(), startMs: count, endMs: count, openingMode: z.enum(["cash_only", "carry_confirmed_positions"]) }).strict();
const windowsInput = z.object({
  plan: z.object({ studyId: z.string(), calibration: z.array(windowPlan), replay: z.array(windowPlan).min(1) }).strict(),
  lockedScheduleSha256: digest,
  observations: z.array(z.object({
    windowId: z.string(), recordingReceiptId: z.string(), openingPositionReceiptId: z.string().nullable(), openingEquityMinor: whole, closingEquityMinor: whole,
  }).strict()),
}).strict();
const planned = { windowId: z.string(), startMs: count, endMs: count, openingMode: windowPlan.shape.openingMode };
const receipts = { recordingReceiptId: z.string(), openingPositionReceiptId: z.string().nullable() };
const windowReport = z.discriminatedUnion("status", [
  z.object({ ...planned, ...receipts, observed: z.literal(true), status: z.literal("scored"), returnFraction: fraction, carriedEquityGapMinor: whole.optional() }).strict(),
  z.object({ ...planned, observed: z.literal(false), status: z.literal("missing") }).strict(),
  z.object({ ...planned, ...receipts, observed: z.literal(true), status: z.literal("equity_exhausted"), equityMinor: whole, shortfallMinor: whole }).strict(),
  z.object({ ...planned, observed: z.boolean(), status: z.literal("excluded_after_equity_exhaustion") }).strict(),
]);
const windowsResult = z.object({
  version: z.string(), studyId: z.string(), lockedScheduleSha256: digest, scope: z.literal("synthetic_window_linking"), calibrationWindows: z.array(z.string()),
  plannedWindows: count, distinctPopulatedWindows: count, receivedRows: count, duplicateRows: count,
  status: z.enum(["complete", "incomplete", "equity_exhausted", "carried_equity_unexplained"]),
  firstExhaustedWindow: z.string().nullable(), linkedWindowReturnFraction: fraction.nullable(), windows: z.array(windowReport).min(1),
}).strict();
const windowsOutcome = z.discriminatedUnion("status", [
  z.object({ status: z.literal("computed"), result: windowsResult }).strict(),
  z.object({ status: z.literal("refused"), code: z.enum(["REPLAY_OBSERVATION_CONFLICT", "REPLAY_SCHEDULE_CHANGED"]), field: z.string() }).strict(),
]);

const fundingInput = z.object({
  availableCashMinor: whole, askMinor: whole, feeBps: decimalText, lotShares: z.number().int().min(1), requestedShares: z.number().int().min(1), displayedAskShares: count,
}).strict();
const fundingOutcome = z.object({
  status: z.literal("computed"),
  result: z.object({
    requestedShares: count, fundedShares: count, residualShares: count, fullRequestFundedAtAsk: z.boolean(), debitMinor: fraction, feeMinor: fraction, cashAfterMinor: fraction,
  }).strict(),
}).strict();

const currency = z.string().regex(/^[A-Z]{3}$/);
const level = z.object({ price: decimalText, size: decimalText }).strict();
const quotesInput = z.object({
  path: z.array(currency).length(4),
  config: z.object({
    depthInput: z.object({
      startCurrency: currency, notionals: z.array(decimalText).length(1), asOfTimestampMs: count, latencyMs: count, maxQuoteAgeMs: count, requestedAssurance: z.literal("none"),
      books: z.array(z.object({
        id: z.string(), base: currency, quote: currency, sourceId: z.string(), timestampMs: count, feeBps: decimalText, bids: z.array(level).min(1), asks: z.array(level).min(1),
      }).strict()).length(3),
    }).strict(),
    fundedStartAmount: decimalText, minimumNetBps: decimalText, maxBookSkewMs: count, partialFillFractions: z.array(decimalText).length(3),
  }).strict(),
}).strict();
const cycleShared = { path: z.array(currency).length(4), bookSkewMs: count, staleQuoteIds: z.array(z.string()), depthEvaluated: z.boolean() };
const cycle = z.discriminatedUnion("status", [
  z.object({
    ...cycleShared, status: z.literal("blocked"),
    reason: z.enum(["PARENT_STALE_QUOTE", "PARENT_NOT_ELIGIBLE", "BOOK_CLOCK_SKEW", "DEPTH_STALE_QUOTE", "SIZE_EXCEEDS_DISPLAYED_DEPTH", "SIZE_SPECIFIC_EDGE_BELOW_FLOOR"]),
  }).strict(),
  z.object({
    ...cycleShared, status: z.literal("eligible_paper_quote"), reason: z.null(), fullFillStartAmount: fraction, netBps: fraction,
    partial: z.object({
      status: z.enum(["incomplete_unmarked", "valued_in_start_currency"]), amountUnit: z.literal("unrounded_currency_units"), cashInStartCurrency: fraction,
      residualInventory: z.record(currency, fraction), unmarkedCurrencies: z.array(currency), portfolioPnlStartCurrency: fraction.nullable(),
    }).strict(),
  }).strict(),
]);
const quotesOutcome = z.object({
  status: z.literal("computed"),
  result: z.object({
    version: z.string(), scope: z.literal("synthetic_funded_fx_replay"), startCurrency: currency, requestedStartAmount: fraction, fundedStartAmount: fraction,
    status: z.literal("evaluated_paper_only"), cycles: z.array(cycle).min(1),
  }).strict(),
}).strict();

const KINDS = ["windows", "funding", "quotes"] as const;
const PRODUCER_PATHS = [
  "evaluation/market_replay_funding.py", "evaluation/fx_depth_admission_reference.py",
  "services/quant-engine/gefi_quant/fx_depth_ladder.py", "services/quant-engine/gefi_quant/fx_triangular.py",
] as const;
const reportSchema = z.object({
  schema: z.literal("gefi.market-replay-view.v1"), scope: z.literal("public_synthetic_reference_only"), minorDigits: z.literal(2),
  producers: z.array(z.object({ path: z.enum(PRODUCER_PATHS), sourceRevision: z.string().regex(/^[a-f0-9]{40}$/), sha256: digest, version: z.string() }).strict()).length(4),
  plan: z.object({ path: z.string(), sha256: digest }).strict(),
  cases: z.array(z.object({ id: z.string(), kind: z.enum(KINDS), label: z.string(), input: blob, outcome: blob }).strict()).min(1),
}).strict();

/** A reason that is safe to print. Anything else is reported as one plain sentence. */
class ReplayError extends Error {}
const disagree = (): never => { throw new ReplayError("The recorded replay does not agree with its own input."); };

function unpack(value: z.infer<typeof blob>): unknown {
  if (createHash("sha256").update(value.json).digest("hex") !== value.sha256) throw new ReplayError("A recorded case does not match its digest.");
  return JSON.parse(value.json);
}

// Exact fractions, so no figure on the page is a rounded guess.
type Exact = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));
function exact(n: bigint, d: bigint = 1n): Exact {
  if (d === 0n) return disagree();
  const sign = d < 0n ? -1n : 1n;
  const divisor = gcd(n, d) || 1n;
  return { n: (sign * n) / divisor, d: (sign * d) / divisor };
}
const read = (value: z.infer<typeof fraction>) => exact(BigInt(value.numerator), BigInt(value.denominator));
const same = (a: Exact, b: Exact) => a.n === b.n && a.d === b.d;
const add = (a: Exact, b: Exact) => exact(a.n * b.d + b.n * a.d, a.d * b.d);
const times = (a: Exact, b: Exact) => exact(a.n * b.n, a.d * b.d);
const over = (a: Exact, b: Exact) => exact(a.n * b.d, a.d * b.n);
function fromDecimal(text: string): Exact {
  const [units, places = ""] = text.split(".");
  return exact(BigInt(units + places), 10n ** BigInt(places.length));
}
/** Writes an exact fraction as a decimal with at least `places` places. A value that does not end is refused, not rounded. */
export function exactDecimal(value: Exact, places: number): string {
  let { d } = value;
  let scale = 0;
  while (d % 10n === 0n) { d /= 10n; scale += 1; }
  let factor = 1n;
  while (d % 2n === 0n) { d /= 2n; factor *= 5n; scale += 1; }
  while (d % 5n === 0n) { d /= 5n; factor *= 2n; scale += 1; }
  if (d !== 1n) return disagree();
  const shown = Math.max(scale, places);
  const scaled = value.n * factor * 10n ** BigInt(shown - scale);
  const digits = (scaled < 0n ? -scaled : scaled).toString().padStart(shown + 1, "0");
  const units = (shown ? digits.slice(0, -shown) : digits).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${scaled < 0n ? "−" : ""}${units}${shown ? "." + digits.slice(-shown) : ""}`;
}
const minorUnits = (value: Exact) => exactDecimal(exact(value.n, value.d * 100n), 2);
const money = (code: string, value: Exact) => `${code} ${exactDecimal(value, 2)}`;
const percent = (value: Exact) => `${exactDecimal(times(value, exact(100n)), 2)}%`;

/** The lock is Python's json.dumps(plan, sort_keys=True, separators=(",", ":")). The plan holds only ASCII text and whole numbers. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
export const scheduleDigest = (plan: unknown) => createHash("sha256").update(canonical(plan)).digest("hex");

export type ReplayKind = (typeof KINDS)[number];
export type ReplayFact = { name: string; value: string };
/** `numeric` names the columns (counted from 0) that hold figures, so the page can line them up on the right. */
export type ReplayTable = { caption: string; columns: string[]; numeric: number[]; rows: string[][] };
type Body = { state: "answer" | "withheld" | "refused"; heading: string; reason: string; code?: string; facts: ReplayFact[]; table?: ReplayTable; note?: string };

export const REPLAY_GROUPS: Record<ReplayKind, string> = { windows: "Replay windows", funding: "Funded shares", quotes: "Quote checks" };
export const DEFAULT_REPLAY_CASE = "windows-repeat";
export const REPLAY_CASES = observed.cases.map(({ id, label, kind }) => ({ id, label, kind: kind as ReplayKind }));
/** The /portfolio address values the replay form carries, so choosing a case changes nothing else on the page. */
export const PORTFOLIO_KEYS = ["step", "drift", "override", "receipt", "state"] as const;
export const WITHHELD = "Withheld";

const OPENING = { cash_only: "Cash only", carry_confirmed_positions: "Carries confirmed positions" } as const;
const WINDOW_COLUMNS = ["Window", "Synthetic clock, ms", "How it opens", "Result", "Opening value", "Closing value", "Return"];

function windowsBody(input: z.infer<typeof windowsInput>, outcome: z.infer<typeof windowsOutcome>, version: string): Body {
  const locked = scheduleDigest(input.plan) === input.lockedScheduleSha256;
  if (outcome.status === "refused") {
    if (outcome.code === "REPLAY_SCHEDULE_CHANGED") {
      if (locked) disagree();
      return { state: "refused", code: outcome.code, facts: [],
        heading: "Replay refused: the window plan changed after it was locked",
        reason: "The plan sent with the results is not the plan that was locked before the replay. No window is scored and no return is shown." };
    }
    const first = new Map<string, string>();
    const clash = input.observations.find((row) => {
      const before = first.get(row.windowId);
      first.set(row.windowId, before ?? JSON.stringify(row));
      return before !== undefined && before !== JSON.stringify(row);
    });
    if (!locked || !clash) disagree();
    return { state: "refused", code: outcome.code, facts: [],
      heading: `Replay refused: window ${clash!.windowId} arrived twice with different values`,
      reason: "A repeat of a window must be the same row. The code does not pick one, so no window is scored and no return is shown." };
  }
  const { result } = outcome;
  const rowsById = new Map(input.observations.map((row) => [row.windowId, row]));
  if (!locked || result.lockedScheduleSha256 !== input.lockedScheduleSha256 || result.version !== version || result.studyId !== input.plan.studyId) disagree();
  if (result.plannedWindows !== input.plan.replay.length || result.windows.map((row) => row.windowId).join() !== input.plan.replay.map((row) => row.windowId).join()) disagree();
  if (result.receivedRows !== input.observations.length || result.distinctPopulatedWindows !== rowsById.size
    || result.duplicateRows !== result.receivedRows - result.distinctPopulatedWindows) disagree();
  let linked: Exact = exact(1n);
  // What the reference code would have to say, worked out from the rows alone: which window ran out of money first,
  // and what a carried window should have opened with.
  let ranOut: string | null = null;
  let lastClose: bigint | null = null;
  const rows = result.windows.map((report, index) => {
    const plan = input.plan.replay[index];
    if (plan.startMs !== report.startMs || plan.endMs !== report.endMs || plan.openingMode !== report.openingMode) disagree();
    const row = rowsById.get(report.windowId);
    if (report.observed !== (row !== undefined) || (report.status === "excluded_after_equity_exhaustion") !== (ranOut !== null)) disagree();
    const closeBefore = lastClose;
    lastClose = row ? BigInt(row.closingEquityMinor) : null;
    const opening = row ? minorUnits(exact(BigInt(row.openingEquityMinor))) : "No row received";
    const closing = row ? minorUnits(exact(BigInt(row.closingEquityMinor))) : "No row received";
    const start = [report.windowId, `${report.startMs} to ${report.endMs}`, OPENING[report.openingMode]];
    if (report.status === "missing") {
      if (row) disagree();
      return [...start, "Missing", opening, closing, "Not scored"];
    }
    if (report.status === "excluded_after_equity_exhaustion") {
      if (result.firstExhaustedWindow === null) disagree();
      return [...start, `Left out: the money ran out in window ${result.firstExhaustedWindow}`, opening, closing, "Not scored"];
    }
    if (!row || BigInt(row.openingEquityMinor) < 0n) return disagree();
    if (report.status === "equity_exhausted") {
      if (result.firstExhaustedWindow !== report.windowId || (BigInt(row.openingEquityMinor) > 0n && BigInt(row.closingEquityMinor) > 0n)) disagree();
      ranOut = report.windowId;
      return [...start, "Money ran out", opening, closing, "Not scored"];
    }
    if (BigInt(row.openingEquityMinor) <= 0n || BigInt(row.closingEquityMinor) <= 0n) disagree();
    if (row.recordingReceiptId !== report.recordingReceiptId || row.openingPositionReceiptId !== report.openingPositionReceiptId) disagree();
    const factor = over(exact(BigInt(row.closingEquityMinor)), exact(BigInt(row.openingEquityMinor)));
    if (!same(read(report.returnFraction), add(factor, exact(-1n)))) disagree();
    linked = times(linked, factor);
    const opened = BigInt(row.openingEquityMinor);
    const expectedGap = report.openingMode === "carry_confirmed_positions" && closeBefore !== null && closeBefore !== opened ? String(opened - closeBefore) : undefined;
    if (report.carriedEquityGapMinor !== expectedGap) disagree();
    const gap = report.carriedEquityGapMinor === undefined ? null : exact(BigInt(report.carriedEquityGapMinor));
    const note = gap === null ? "Scored" : `Scored, but it opened ${minorUnits(exact(gap.n < 0n ? -gap.n : gap.n))} ${gap.n < 0n ? "below" : "above"} the last close`;
    return [...start, note, opening, closing, percent(read(report.returnFraction))];
  });
  const complete = result.status === "complete";
  const expectedStatus = ranOut !== null ? "equity_exhausted"
    : result.windows.some((row) => row.status === "scored" && row.carriedEquityGapMinor !== undefined) ? "carried_equity_unexplained"
      : result.windows.every((row) => row.status === "scored") ? "complete" : "incomplete";
  if (result.status !== expectedStatus || result.firstExhaustedWindow !== ranOut) disagree();
  if (complete !== (result.linkedWindowReturnFraction !== null) || (result.status === "equity_exhausted") !== (result.firstExhaustedWindow !== null)) disagree();
  if (complete && (!same(read(result.linkedWindowReturnFraction!), add(linked, exact(-1n))) || result.windows.some((row) => row.status !== "scored" || row.carriedEquityGapMinor !== undefined))) disagree();
  if (result.status === "incomplete" && !result.windows.some((row) => row.status === "missing")) disagree();
  if (result.status === "carried_equity_unexplained" && !result.windows.some((row) => row.status === "scored" && row.carriedEquityGapMinor !== undefined)) disagree();
  const missing = result.windows.filter((row) => row.status === "missing").map((row) => row.windowId);
  const gapWindow = result.windows.find((row) => row.status === "scored" && row.carriedEquityGapMinor !== undefined);
  const said = {
    complete: {
      heading: `Linked return across ${result.plannedWindows} windows: ${complete ? percent(read(result.linkedWindowReturnFraction!)) : ""}`,
      reason: result.duplicateRows ? `${result.duplicateRows} repeated row was counted once, so it could not raise the return.` : "Every planned window has one row.",
    },
    incomplete: {
      heading: `Linked return withheld: window ${missing.join(", ")} has no recorded result`,
      reason: "A missing window stays in the table as missing. The windows that were received are not linked into a return on their own.",
    },
    equity_exhausted: {
      heading: `Linked return withheld: the money ran out in window ${result.firstExhaustedWindow}`,
      reason: "Once the account has nothing left, later windows are left out. No return is worked out from them.",
    },
    carried_equity_unexplained: {
      heading: `Linked return withheld: window ${gapWindow?.windowId} did not open at the last close`,
      reason: "This window carries its positions forward, so it should open with what the last window closed with. A change in between was seen by no window.",
    },
  }[result.status];
  return {
    state: complete ? "answer" : "withheld", ...said,
    facts: [
      { name: "Windows planned", value: String(result.plannedWindows) }, { name: "Rows received", value: String(result.receivedRows) },
      { name: "Distinct windows with a row", value: String(result.distinctPopulatedWindows) }, { name: "Repeated rows", value: String(result.duplicateRows) },
      { name: "Linked return", value: complete ? percent(read(result.linkedWindowReturnFraction!)) : WITHHELD },
    ],
    table: { caption: "Each planned window", columns: WINDOW_COLUMNS, numeric: [4, 5, 6], rows },
  };
}

function fundingBody(input: z.infer<typeof fundingInput>, { result }: z.infer<typeof fundingOutcome>): Body {
  const cash = exact(BigInt(input.availableCashMinor));
  const perShare = times(exact(BigInt(input.askMinor)), add(exact(1n), over(fromDecimal(input.feeBps), exact(10000n))));
  const debit = times(exact(BigInt(result.fundedShares)), perShare);
  if (result.requestedShares !== input.requestedShares || result.fundedShares + result.residualShares !== result.requestedShares) disagree();
  if (result.fundedShares % input.lotShares !== 0 || result.fundedShares > input.displayedAskShares) disagree();
  if (!same(read(result.debitMinor), debit) || !same(add(read(result.debitMinor), read(result.cashAfterMinor)), cash) || read(result.cashAfterMinor).n < 0n) disagree();
  if (!same(add(read(result.feeMinor), times(exact(BigInt(result.fundedShares)), exact(BigInt(input.askMinor)))), debit)) disagree();
  if (result.fullRequestFundedAtAsk !== (result.residualShares === 0)) disagree();
  // The funded count must be the most whole lots that the request, the shares on offer and the cash each allow.
  const affordable = (cash.n * perShare.d) / (cash.d * perShare.n);
  const ceiling = [BigInt(input.requestedShares), BigInt(input.displayedAskShares), affordable].reduce((a, b) => (b < a ? b : a));
  if (BigInt(result.fundedShares) !== (ceiling / BigInt(input.lotShares)) * BigInt(input.lotShares)) disagree();
  const shares = (value: number) => value.toLocaleString("en-US");
  const limits = [
    result.fundedShares + input.lotShares > input.displayedAskShares ? (input.displayedAskShares === 0 ? "no shares are on offer" : `only ${shares(input.displayedAskShares)} shares are on offer`) : "",
    read(result.cashAfterMinor).n * perShare.d < perShare.n * BigInt(input.lotShares) ? "the cash left does not cover one more lot with its fee" : "",
  ].filter(Boolean);
  return {
    state: "answer",
    heading: `${shares(result.fundedShares)} of ${shares(result.requestedShares)} shares funded; ${shares(result.residualShares)} not funded`,
    reason: result.residualShares === 0 ? "The whole request is paid for in cash at the asking price."
      : `The rest is not bought on credit: ${limits.join(" and ") || "only whole lots are bought"}.`,
    facts: [
      { name: "Cash available", value: minorUnits(cash) }, { name: "Asking price a share", value: minorUnits(exact(BigInt(input.askMinor))) },
      { name: "Fee", value: `${input.feeBps} basis points of the price` }, { name: "Lot size", value: `${shares(input.lotShares)} ${input.lotShares === 1 ? "share" : "shares"}` },
      { name: "Shares on offer", value: shares(input.displayedAskShares) }, { name: "Shares wanted", value: shares(result.requestedShares) },
      { name: "Shares funded", value: shares(result.fundedShares) }, { name: "Shares not funded", value: shares(result.residualShares) },
      { name: "Cost with fee", value: minorUnits(read(result.debitMinor)) }, { name: "Fee paid", value: minorUnits(read(result.feeMinor)) },
      { name: "Cash left", value: minorUnits(read(result.cashAfterMinor)) },
    ],
  };
}

const NOT_SHOWN = "Not shown: the quote was refused";
function quotesBody(input: z.infer<typeof quotesInput>, { result }: z.infer<typeof quotesOutcome>, version: string): Body {
  const { config } = input;
  const request = config.depthInput;
  const start = request.startCurrency;
  const asked = fromDecimal(request.notionals[0]);
  const target = result.cycles.find((item) => item.path.join() === input.path.join());
  if (!target || input.path[0] !== start || input.path[3] !== start || result.version !== version || result.startCurrency !== start) return disagree();
  if (!same(read(result.requestedStartAmount), asked) || !same(read(result.fundedStartAmount), fromDecimal(config.fundedStartAmount))) disagree();
  // Every pair on the path must have exactly one book, so the three books are the three exchanges.
  const pairs = [0, 1, 2].map((index) => [input.path[index], input.path[index + 1]].sort().join("/"));
  if (request.books.map((book) => [book.base, book.quote].sort().join("/")).sort().join() !== [...pairs].sort().join()) disagree();
  const used = request.asOfTimestampMs + request.latencyMs;
  const books = request.books.map((book) => ({ ...book, age: used - book.timestampMs }));
  const stale = books.filter((book) => book.age > request.maxQuoteAgeMs).map((book) => book.id);
  const clocks = books.map((book) => book.timestampMs);
  const skew = Math.max(...clocks) - Math.min(...clocks);
  if ([...target.staleQuoteIds].sort().join() !== [...stale].sort().join() || target.bookSkewMs !== skew) disagree();
  const oldest = books.reduce((a, b) => (b.age > a.age ? b : a));
  const table: ReplayTable = {
    caption: "The three synthetic quotes", columns: ["Quote", "Currencies", "Synthetic clock, ms", "Age when used, ms", "Within the age limit"], numeric: [2, 3],
    rows: books.map((book) => [book.id, `${book.base} and ${book.quote}`, String(book.timestampMs), String(book.age), book.age > request.maxQuoteAgeMs ? "No" : "Yes"]),
  };
  const facts = (rest: ReplayFact[]): ReplayFact[] => [
    { name: "Exchange path", value: input.path.join(" to ") }, { name: "Amount requested", value: money(start, asked) },
    { name: "Cash available to start", value: money(start, read(result.fundedStartAmount)) },
    { name: "Oldest quote when used", value: `${oldest.age} ms; the limit is ${request.maxQuoteAgeMs} ms` },
    { name: "Gap between quote clocks", value: `${skew} ms; the limit is ${config.maxBookSkewMs} ms` },
    { name: "Size on offer checked", value: target.depthEvaluated ? "Yes" : "No" }, ...rest,
  ];
  if (target.status === "blocked") {
    const blockedBeforeDepth = ["PARENT_STALE_QUOTE", "PARENT_NOT_ELIGIBLE", "BOOK_CLOCK_SKEW"].includes(target.reason);
    if (blockedBeforeDepth === target.depthEvaluated || (target.reason === "PARENT_STALE_QUOTE") !== (stale.length > 0)) disagree();
    if (target.reason === "BOOK_CLOCK_SKEW" && skew <= config.maxBookSkewMs) disagree();
    const said: Record<typeof target.reason, [string, string]> = {
      PARENT_STALE_QUOTE: [`quote ${stale.join(", ")} is ${oldest.age} ms old and the limit is ${request.maxQuoteAgeMs} ms`,
        "The first check failed, so the size on offer was never looked at. No amount is shown for this path."],
      BOOK_CLOCK_SKEW: [`the quote clocks are ${skew} ms apart and the limit is ${config.maxBookSkewMs} ms`,
        "Each quote is fresh enough on its own, but they were not taken at the same moment. The size on offer was never looked at."],
      SIZE_EXCEEDS_DISPLAYED_DEPTH: [`${money(start, asked)} is more than the size on offer`,
        "The best prices would allow the exchange, but the quotes do not show enough size for the whole amount. No part fill is assumed."],
      PARENT_NOT_ELIGIBLE: ["the best prices give no gain on this path", "The size on offer was never looked at."],
      DEPTH_STALE_QUOTE: ["a quote was too old when the size on offer was checked", "No amount is shown for this path."],
      SIZE_SPECIFIC_EDGE_BELOW_FLOOR: ["the gain at this size is below the minimum set", "No amount is shown for this path."],
    };
    const rest = ["Amount returned if every exchange fills", `Cash in ${start}`, "Profit or loss"].map((name) => ({ name, value: NOT_SHOWN }));
    return { state: "refused", code: target.reason, heading: `Quote refused: ${said[target.reason][0]}`, reason: said[target.reason][1], facts: facts(rest), table };
  }
  const { partial } = target;
  const full = read(target.fullFillStartAmount);
  const cash = read(partial.cashInStartCurrency);
  const held = Object.entries(partial.residualInventory).filter(([code]) => code !== start);
  if (!target.depthEvaluated || stale.length || skew > config.maxBookSkewMs) disagree();
  if (partial.unmarkedCurrencies.join() !== held.map(([code]) => code).sort().join() || (partial.status === "incomplete_unmarked") !== (held.length > 0)) disagree();
  if ((partial.portfolioPnlStartCurrency === null) !== (held.length > 0)) disagree();
  if (partial.portfolioPnlStartCurrency && !same(read(partial.portfolioPnlStartCurrency), add(cash, exact(-asked.n, asked.d)))) disagree();
  const everyFill = config.partialFillFractions.every((value) => same(fromDecimal(value), exact(1n)));
  if (everyFill && (!same(cash, full) || held.length)) disagree();
  const heldText = held.map(([code, value]) => money(code, read(value))).join("; ");
  const rest = [
    { name: "Amount returned if every exchange fills", value: money(start, full) }, { name: `Cash in ${start}`, value: money(start, cash) },
    { name: "Held in another currency, with no price", value: heldText || "None" },
    { name: "Profit or loss", value: partial.portfolioPnlStartCurrency ? money(start, read(partial.portfolioPnlStartCurrency)) : WITHHELD },
  ];
  if (!partial.portfolioPnlStartCurrency) {
    return { state: "withheld", facts: facts(rest), table,
      heading: `Profit withheld: ${heldText} is held and has no price`,
      reason: `One exchange on the path was not filled. The amount left in another currency is kept apart from cash and is not turned into ${start} at a guessed rate.` };
  }
  const gain = read(partial.portfolioPnlStartCurrency);
  return { state: "answer", facts: facts(rest), table,
    heading: `Quote qualifies on paper: ${money(start, asked)} comes back as ${money(start, cash)}`,
    reason: `The oldest quote is ${oldest.age === request.maxQuoteAgeMs ? "exactly at" : "within"} the ${request.maxQuoteAgeMs} ms limit, the clocks agree and the size on offer covers the amount.`,
    note: `The ${money(start, gain)} difference is a hand-made control built into these synthetic quotes. It is not a result and says nothing about any market.` };
}

export function decodeMarketReplay(raw: unknown, selection?: string | string[]) {
  if (Array.isArray(selection)) throw new ReplayError("The address names more than one replay case.");
  const report = reportSchema.parse(raw);
  if (PRODUCER_PATHS.some((path, index) => report.producers[index].path !== path)) disagree();
  const record = report.cases.find((item) => item.id === (selection ?? DEFAULT_REPLAY_CASE));
  if (!record) throw new ReplayError("The address names a replay case that is not recorded.");
  const [input, outcome] = [unpack(record.input), unpack(record.outcome)];
  const [funding, quoting] = report.producers;
  const body = record.kind === "windows" ? windowsBody(windowsInput.parse(input), windowsOutcome.parse(outcome), funding.version)
    : record.kind === "funding" ? fundingBody(fundingInput.parse(input), fundingOutcome.parse(outcome))
      : quotesBody(quotesInput.parse(input), quotesOutcome.parse(outcome), quoting.version);
  return { id: record.id, label: record.label, kind: record.kind, group: REPLAY_GROUPS[record.kind], ...body,
    producers: report.producers, plan: report.plan, inputSha256: record.input.sha256, outcomeSha256: record.outcome.sha256 };
}
export type MarketReplayView = ReturnType<typeof decodeMarketReplay>;

export function readMarketReplay(selection?: string | string[]) {
  try { return { kind: "ready" as const, value: decodeMarketReplay(observed, selection) }; }
  catch (error) {
    // Schema, digest and agreement failures get one plain sentence; the page never shows part of a record.
    return { kind: "unavailable" as const, message: error instanceof ReplayError ? error.message : "The recorded replay case could not be read." };
  }
}
