// G04 · Investor paper portfolio (#107): dated paper journal, month-end valuations, time-weighted performance
// against benchmark BM-01, November attribution and risk. Pure and deterministic.
// Every figure is computed from demo fixtures: PF_01 (frozen 30 Nov 2026 close) plus a proposed dated journal and
// proposed month-end closes (G04 spec, △ proposed fixture). No ledger, price or benchmark service exists.
import { PF_01, usd } from "./fixtures.ts";

export type JournalType = "Paper funding entry" | "Buy" | "Sell" | "Income" | "Fee" | "Paper withdrawal entry";
export type JournalEntry = {
  id: string; date: string; type: JournalType; symbol: string | null; quantity: number | null; unitPrice: number | null;
  /** null = fee not recorded (blocks reconciliation); 0 = a recorded zero. */
  fee: number | null; amount: number | null; alias?: string;
};

const cost = (symbol: string) => PF_01.holdings.find(h => h.symbol === symbol)!;
const buy = (id: string, date: string, symbol: string): JournalEntry =>
  ({ id, date, type: "Buy", symbol, quantity: cost(symbol).qty, unitPrice: cost(symbol).cost, fee: 0, amount: null, alias: "purchase" });

/** Nine dated entries (2 funding, 6 buys, 1 income) that reproduce PF_01 cash, net deposits, income, shares and cost. */
export const PF01_JOURNAL: readonly JournalEntry[] = [
  { id: "TXN-0001", date: "2026-07-01", type: "Paper funding entry", symbol: null, quantity: null, unitPrice: null, fee: 0, amount: 60_000, alias: "deposit cash in" },
  buy("TXN-0002", "2026-07-01", "VTI"), buy("TXN-0003", "2026-07-01", "BND"), buy("TXN-0004", "2026-07-01", "MSFT"),
  { id: "TXN-0005", date: "2026-09-01", type: "Paper funding entry", symbol: null, quantity: null, unitPrice: null, fee: 0, amount: 42_000, alias: "deposit cash in" },
  buy("TXN-0006", "2026-09-01", "AAPL"), buy("TXN-0007", "2026-09-01", "NVDA"), buy("TXN-0008", "2026-09-01", "GOOGL"),
  { id: "TXN-0009", date: "2026-10-15", type: "Income", symbol: "BND", quantity: null, unitPrice: null, fee: 0, amount: 13.5, alias: "distribution dividend interest" },
];

/** Cash effect: funding and income +amount; buy −(qty × price) − fee; sell +(qty × price) − fee; fee and withdrawal −amount. */
export function cashEffect(e: JournalEntry): number {
  const fee = e.fee ?? 0;
  switch (e.type) {
    case "Paper funding entry": case "Income": return e.amount ?? 0;
    case "Buy": return -((e.quantity ?? 0) * (e.unitPrice ?? 0)) - fee;
    case "Sell": return (e.quantity ?? 0) * (e.unitPrice ?? 0) - fee;
    case "Fee": case "Paper withdrawal entry": return -(e.amount ?? 0);
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export type JournalRow = JournalEntry & { cashEffect: number; runningCash: number };
export type Reconciliation = {
  rows: JournalRow[]; funding: number; withdrawals: number; buys: number; sells: number; income: number; fees: number;
  feesRecorded: boolean; closingCash: number; portfolioCash: number; difference: number; reconciles: boolean;
  positions: { symbol: string; bought: number; sold: number; journal: number; portfolio: number; matches: boolean }[];
  holdingsAtCost: number; realised: "None" | "Not calculated";
};

/** Running cash from 0.00, totals, and the check of closing cash and positions against PF-01. */
export function reconcileJournal(entries: readonly JournalEntry[] = PF01_JOURNAL, portfolio = PF_01): Reconciliation {
  let running = 0;
  const rows = entries.map(e => { const effect = cashEffect(e); running = round2(running + effect); return { ...e, cashEffect: round2(effect), runningCash: running }; });
  const sum = (type: JournalType, f: (e: JournalEntry) => number) => round2(entries.filter(e => e.type === type).reduce((s, e) => s + f(e), 0));
  const notional = (e: JournalEntry) => (e.quantity ?? 0) * (e.unitPrice ?? 0);
  const funding = sum("Paper funding entry", e => e.amount ?? 0), withdrawals = sum("Paper withdrawal entry", e => e.amount ?? 0);
  const buys = sum("Buy", notional), sells = sum("Sell", notional), income = sum("Income", e => e.amount ?? 0);
  const fees = round2(entries.reduce((s, e) => s + (e.fee ?? 0), 0)) + sum("Fee", e => e.amount ?? 0);
  const feesRecorded = entries.every(e => e.fee !== null);
  const closingCash = running, difference = round2(closingCash - portfolio.cash);
  const positions = portfolio.holdings.map(h => {
    const bought = entries.filter(e => e.type === "Buy" && e.symbol === h.symbol).reduce((s, e) => s + (e.quantity ?? 0), 0);
    const sold = entries.filter(e => e.type === "Sell" && e.symbol === h.symbol).reduce((s, e) => s + (e.quantity ?? 0), 0);
    return { symbol: h.symbol, bought, sold, journal: bought - sold, portfolio: h.qty, matches: bought - sold === h.qty };
  });
  return { rows, funding, withdrawals, buys, sells, income, fees, feesRecorded, closingCash, portfolioCash: portfolio.cash, difference,
    reconciles: difference === 0 && feesRecorded && positions.every(p => p.matches),
    positions, holdingsAtCost: round2(portfolio.holdings.reduce((s, h) => s + h.qty * h.cost, 0)),
    realised: entries.some(e => e.type === "Sell") ? "Not calculated" : "None" };
}

/** The "Does not reconcile" example: the 15 Oct 2026 income entry is missing (difference −13.50). */
export const PF01_JOURNAL_MISSING_INCOME: readonly JournalEntry[] = PF01_JOURNAL.filter(e => e.id !== "TXN-0009");

/** Case-insensitive match on ID, date, type, symbol and alias. Blank matches everything. */
export function matchesJournal(e: JournalEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [e.id, e.date, e.type, e.symbol ?? "", e.alias ?? ""].some(v => v.toLowerCase().includes(q));
}

// ---------- Month-end valuations and performance ----------

export const MONTH_ENDS = ["2026-07-31", "2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"] as const;
/** Purchase price (1 Jul or 1 Sep) then the month-end closes; 30 Nov is the frozen PF-01 price, earlier closes are demo data. */
export const MONTH_END_CLOSES: Record<string, (number | null)[]> = {
  VTI: [274.6, 279.9, 271.3, 285.4, 292.8],
  BND: [74.1, 73.8, 73.6, 73.3, 73.1],
  MSFT: [410.2, 415.0, 402.9, 421.7, 430.1],
  AAPL: [null, null, 210.4, 224.8, 231.4],
  NVDA: [null, null, 120.6, 133.5, 141.2],
  GOOGL: [null, null, 176.9, 174.2, 176.5],
};

/** Shares held and cash at a date (inclusive), rebuilt from the journal. */
export function positionsAt(date: string, entries: readonly JournalEntry[] = PF01_JOURNAL) {
  const shares: Record<string, number> = {};
  let cash = 0;
  for (const e of entries) if (e.date <= date) {
    cash += cashEffect(e);
    if (e.symbol && (e.type === "Buy" || e.type === "Sell")) shares[e.symbol] = (shares[e.symbol] ?? 0) + (e.type === "Buy" ? 1 : -1) * (e.quantity ?? 0);
  }
  return { shares, cash: round2(cash) };
}

/** Σ shares × close + cash at each month end. A held symbol without a close makes that value null (never zero). */
export function monthEndValues(closes = MONTH_END_CLOSES, entries: readonly JournalEntry[] = PF01_JOURNAL) {
  return MONTH_ENDS.map((date, i) => {
    const { shares, cash } = positionsAt(date, entries);
    let holdings = 0; const missing: string[] = [];
    for (const [symbol, qty] of Object.entries(shares)) {
      if (!qty) continue;
      const close = closes[symbol]?.[i];
      if (close === null || close === undefined) missing.push(symbol); else holdings += qty * close;
    }
    return { date, holdings: missing.length ? null : round2(holdings), cash, value: missing.length ? null : round2(holdings + cash), missing };
  });
}

/** Funding entries dated in the month (applied at the start of their day, so at the start of the month here). */
function flowsInMonth(i: number, entries: readonly JournalEntry[]) {
  const start = i === 0 ? "2026-07-01" : MONTH_ENDS[i - 1];
  return entries.filter(e => (e.type === "Paper funding entry" || e.type === "Paper withdrawal entry") && (i === 0 ? e.date >= start : e.date > start) && e.date <= MONTH_ENDS[i])
    .reduce((s, e) => s + (e.type === "Paper funding entry" ? 1 : -1) * (e.amount ?? 0), 0);
}

export type MonthRow = { date: string; before: number | null; flow: number; end: number | null; gain: number | null; ret: number | null; bench: number | null; excess: number | null; index: number | null; benchIndex: number | null };

/** BM-01: 0.80 × VTI price return + 0.20 × BND price return, rebalanced monthly, first month from the 1 Jul purchase prices. */
export function benchmarkReturns(closes = MONTH_END_CLOSES): (number | null)[] {
  const start = { VTI: cost("VTI").cost, BND: cost("BND").cost };
  return MONTH_ENDS.map((_, i) => {
    const v0 = i === 0 ? start.VTI : closes.VTI[i - 1], v1 = closes.VTI[i], b0 = i === 0 ? start.BND : closes.BND[i - 1], b1 = closes.BND[i];
    if (v0 == null || v1 == null || b0 == null || b1 == null) return null;
    return 0.8 * (v1 / v0 - 1) + 0.2 * (b1 / b0 - 1);
  });
}

/** Monthly time-weighted returns, gains, excess and indices; a month after a missing value reads null ("Not calculated"). */
export function performance(opts: { closes?: typeof MONTH_END_CLOSES; entries?: readonly JournalEntry[]; benchmark?: boolean } = {}) {
  const entries = opts.entries ?? PF01_JOURNAL;
  const values = monthEndValues(opts.closes ?? MONTH_END_CLOSES, entries);
  const bench = opts.benchmark === false ? MONTH_ENDS.map(() => null) : benchmarkReturns(opts.closes ?? MONTH_END_CLOSES);
  let index: number | null = 100, benchIndex: number | null = 100;
  const months: MonthRow[] = values.map((v, i) => {
    const before = i === 0 ? 0 : values[i - 1].value;
    const flow = flowsInMonth(i, entries);
    const base = before === null ? null : before + flow;
    const ret = v.value === null || base === null || base === 0 ? null : v.value / base - 1;
    const gain = v.value === null || base === null ? null : round2(v.value - base);
    index = ret === null || index === null ? null : index * (1 + ret);
    benchIndex = bench[i] === null || benchIndex === null ? null : benchIndex * (1 + bench[i]!);
    return { date: v.date, before, flow, end: v.value, gain, ret, bench: bench[i], excess: ret === null || bench[i] === null ? null : ret - bench[i]!, index, benchIndex };
  });
  const complete = months.every(m => m.ret !== null);
  const linked = complete ? months.reduce((p, m) => p * (1 + m.ret!), 1) - 1 : null;
  const benchLinked = months.every(m => m.bench !== null) ? months.reduce((p, m) => p * (1 + m.bench!), 1) - 1 : null;
  const netDeposits = months.reduce((s, m) => s + m.flow, 0);
  const finalValue = months[months.length - 1].end;
  return { months, linked, benchLinked, difference: linked === null || benchLinked === null ? null : linked - benchLinked,
    gain: finalValue === null ? null : round2(finalValue - netDeposits), netDeposits,
    mwr: finalValue === null ? null : moneyWeighted(entries, finalValue), observations: months.filter(m => m.ret !== null).length };
}

/** Money-weighted return over five months: monthly rate r solving Σ flow × (1 + r)^(months to 30 Nov) = end value, then compounded. */
export function moneyWeighted(entries: readonly JournalEntry[], endValue: number): number {
  const flows = MONTH_ENDS.map((_, i) => ({ amount: flowsInMonth(i, entries), months: MONTH_ENDS.length - i })).filter(f => f.amount);
  const fv = (r: number) => flows.reduce((s, f) => s + f.amount * (1 + r) ** f.months, 0) - endValue;
  let lo = -0.5, hi = 0.5;
  for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2; if (fv(mid) > 0) hi = mid; else lo = mid; }
  return (1 + (lo + hi) / 2) ** MONTH_ENDS.length - 1;
}

/** November attribution: start weight, holding return, gain and contribution, plus BM-01 active weight and active contribution. */
export function novemberAttribution(closes = MONTH_END_CLOSES) {
  const i = MONTH_ENDS.length - 1;
  const { shares, cash } = positionsAt(MONTH_ENDS[i - 1]);
  const startValues = Object.entries(shares).map(([symbol, qty]) => ({ symbol, qty, start: closes[symbol][i - 1]!, end: closes[symbol][i]! }));
  const startTotal = startValues.reduce((s, h) => s + h.qty * h.start, 0) + cash;
  const benchWeight: Record<string, number> = { VTI: 0.8, BND: 0.2 };
  const benchRet = benchmarkReturns(closes)[i]!;
  const rows = startValues.map(h => {
    const weight = h.qty * h.start / startTotal, ret = h.end / h.start - 1, gain = round2(h.qty * (h.end - h.start));
    const bw = benchWeight[h.symbol] ?? 0, active = weight - bw;
    return { symbol: h.symbol, weight, start: h.start, end: h.end, ret, gain, contribution: gain / startTotal, benchWeight: bw, active, activeContribution: active * ret };
  });
  const cashWeight = cash / startTotal;
  const gain = round2(rows.reduce((s, r) => s + r.gain, 0));
  // Active contribution = active weight × holding return; cash earns 0, so its active contribution is a real zero.
  // Σ active contribution = PF-01 return − benchmark return (both price returns over the month).
  return { rows, cashWeight, startTotal, gain, ret: gain / startTotal, benchRet,
    activeTotal: rows.reduce((s, r) => s + r.activeContribution, 0) };
}

/** Sample standard deviation (n − 1). */
export function sampleStdev(xs: readonly number[]) {
  if (xs.length < 2) return null;
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1));
}

/** Largest fall from a running peak of the index (as a negative fraction), with the months it spans. */
export function maxDrawdown(indexValues: readonly number[], dates: readonly string[]) {
  let peak = 100, peakDate = "2026-06-30", worst = 0, from = "", to = "";
  indexValues.forEach((v, i) => {
    if (v > peak) { peak = v; peakDate = dates[i]; }
    const dd = v / peak - 1;
    if (dd < worst) { worst = dd; from = peakDate; to = dates[i]; }
  });
  return { drawdown: worst, from, to };
}

/** Risk at current weights: monthly volatility, drawdown, concentration and each holding's share of variance over Sep–Nov. */
export function riskSummary(closes = MONTH_END_CLOSES) {
  const perf = performance({ closes });
  const rets = perf.months.map(m => m.ret).filter((r): r is number => r !== null);
  const total = PF_01.holdings.reduce((s, h) => s + h.qty * h.price, 0) + PF_01.cash;
  const weights = PF_01.holdings.map(h => ({ symbol: h.symbol, weight: h.qty * h.price / total }));
  const sorted = [...weights].sort((a, b) => b.weight - a.weight);
  // Three monthly returns (Sep, Oct, Nov) per holding; the Sep return of 1 Sep purchases starts from the purchase price.
  const holdingReturns = Object.fromEntries(PF_01.holdings.map(h => {
    const c = closes[h.symbol];
    const sepStart = c[1] ?? h.cost;
    return [h.symbol, [c[2]! / sepStart - 1, c[3]! / c[2]! - 1, c[4]! / c[3]! - 1]];
  })) as Record<string, number[]>;
  const port = [0, 1, 2].map(k => weights.reduce((s, w) => s + w.weight * holdingReturns[w.symbol][k], 0));
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const pm = mean(port);
  const cov = (xs: number[]) => { const m = mean(xs); return xs.reduce((s, x, k) => s + (x - m) * (port[k] - pm), 0) / (xs.length - 1); };
  const varP = cov(port);
  const shares = weights.map(w => ({ symbol: w.symbol, weight: w.weight, vol: sampleStdev(holdingReturns[w.symbol])!, share: w.weight * cov(holdingReturns[w.symbol]) / varP }));
  const dd = maxDrawdown(perf.months.map(m => m.index!), perf.months.map(m => m.date));
  return { monthlyVol: sampleStdev(rets), observations: rets.length, annualised: rets.length >= 12 ? sampleStdev(rets)! * Math.sqrt(12) : null,
    largest: sorted[0], topThree: sorted.slice(0, 3), topThreeWeight: sorted.slice(0, 3).reduce((s, w) => s + w.weight, 0),
    drawdown: dd, shares, portfolioReturns: port, portfolioVol: sampleStdev(port) };
}

// ---------- Display rows (the same strings the design shows; tests pin them to the design fixture) ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-07-01" → "1 Jul 2026". */
export function dayMonthYear(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
/** Money with a sign: +60,000.00 / −24,309.00 / 0.00. */
export function signedMoney(n: number, digits = 2) {
  const text = usd(n, digits);
  return n > 0 && Number(text.replaceAll(",", "")) !== 0 ? `+${text}` : text;
}
const signedPct = (fraction: number) => { const t = (fraction * 100).toFixed(2); return Number(t) === 0 ? "0.00" : `${fraction > 0 ? "+" : "\u2212"}${Math.abs(fraction * 100).toFixed(2)}`; };

/** Journal table rows: ID, date, type, symbol, quantity, unit price, fee, cash effect, running cash (+ search aliases). */
export function journalTableRows(rec: Reconciliation = reconcileJournal()) {
  const rows = rec.rows.map(r => [r.id, dayMonthYear(r.date), r.type, r.symbol ?? "\u2014", r.quantity === null ? "\u2014" : String(r.quantity),
    r.unitPrice === null ? "\u2014" : usd(r.unitPrice, 2), r.fee === null ? "Not recorded" : usd(r.fee, 2), signedMoney(r.cashEffect), usd(r.runningCash, 2),
    { alias: r.alias ?? "" }] as (string | { alias: string })[]);
  // A difference is listed, never balanced away with an invented entry.
  if (rec.difference !== 0) rows.push(["\u2014", "30 Nov 2026", "Unexplained difference", "\u2014", "\u2014", "\u2014", "\u2014", signedMoney(rec.difference), `Portfolio ${usd(rec.portfolioCash, 2)}`]);
  return rows;
}

/** Performance table rows: one per month end, the unfinished December, and the period total. */
export function performanceTableRows(perf = performance()) {
  const flowText = (m: MonthRow) => m.flow ? `${signedMoney(m.flow)} (${dayMonthYear(m.date.slice(0, 8) + "01").replace(/ 2026$/, "")})` : "0.00";
  const label = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  const nc = "Not calculated";
  const rows = perf.months.map(m => [label(m.date), m.before === null ? "Unavailable" : usd(m.before, 2), flowText(m), m.end === null ? "Unavailable" : usd(m.end, 2),
    m.gain === null ? nc : signedMoney(m.gain), m.ret === null ? nc : signedPct(m.ret), m.bench === null ? "Unavailable" : signedPct(m.bench),
    m.excess === null ? nc : signedPct(m.excess), m.index === null ? "\u2014" : m.index.toFixed(2), m.benchIndex === null ? "\u2014" : m.benchIndex.toFixed(2)]);
  const last = perf.months[perf.months.length - 1];
  rows.push(["Dec 2026", last.end === null ? "Unavailable" : usd(last.end, 2), "0.00", "No month-end valuation yet", nc, nc, nc, nc, "\u2014", "\u2014"]);
  rows.push(["1 Jul \u2013 30 Nov", "\u2014", signedMoney(perf.netDeposits), last.end === null ? "Unavailable" : usd(last.end, 2), perf.gain === null ? nc : signedMoney(perf.gain),
    perf.linked === null ? nc : signedPct(perf.linked), perf.benchLinked === null ? "Unavailable" : signedPct(perf.benchLinked),
    perf.difference === null ? nc : signedPct(perf.difference), last.index === null ? "\u2014" : last.index.toFixed(2), last.benchIndex === null ? "\u2014" : last.benchIndex.toFixed(2)]);
  return rows;
}
