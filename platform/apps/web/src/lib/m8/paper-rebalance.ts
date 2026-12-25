// PF-01 paper rebalance (#107): proposal, review inputs, reconciliation and simulated order receipt.
// Pure and deterministic. Nothing here reaches a broker, price feed or account: prices are frozen fixture values.
import { PF_01, usd } from "./fixtures.ts";

export const CURRENCY = "USD";
export const PRICE_DATE = "2026-11-30";
export const PRICE_DATE_LABEL = "Nov 30, 2026 close";
export const MAX_FEE_BPS = 100;

/** Which fixture data condition the proposal runs against. Each is a labelled demo state, not a service response. */
export type DataCondition = "complete" | "price_unavailable" | "prices_loading" | "stale_price" | "unsupported_asset";
export const DATA_CONDITIONS: readonly { id: DataCondition; label: string; detail: string }[] = [
  { id: "complete", label: "PF-01 · all six prices at Nov 30, 2026 close",
    detail: "Every holding has a frozen fixture price." },
  { id: "price_unavailable", label: "Demo condition · NVDA price unavailable",
    detail: "The fixture snapshot has no NVDA price, as when a quote is still loading or stale." },
  { id: "prices_loading", label: "Demo condition · NVDA price loading",
    detail: "No NVDA quote has arrived in this labelled sample. A loading price is not zero." },
  { id: "stale_price", label: "Demo condition · NVDA quote marked stale",
    detail: "The supplied example marks the NVDA quote stale and unusable. No maximum-age policy or live quote refresh is invented." },
  { id: "unsupported_asset", label: "Demo condition · imported BTC position",
    detail: "An imported crypto position the paper equity/ETF simulator does not support." },
];

export type PaperHolding = {
  symbol: string; name: string; qty: number; price: number | null; target: number;
  supported: boolean; unsupportedReason?: string;
};

const NAMES: Record<string, string> = {
  VTI: "Vanguard Total Stock Market ETF", MSFT: "Microsoft", AAPL: "Apple", NVDA: "NVIDIA",
  BND: "Vanguard Total Bond Market ETF", GOOGL: "Alphabet Class A", BTC: "Bitcoin (imported)",
};

export function holdingsFor(condition: DataCondition): PaperHolding[] {
  const rows: PaperHolding[] = PF_01.holdings.map(h => ({
    symbol: h.symbol, name: NAMES[h.symbol] ?? h.symbol, qty: h.qty, target: h.target, supported: true,
    price: (condition === "price_unavailable" || condition === "prices_loading") && h.symbol === "NVDA" ? null : h.price,
  }));
  if (condition === "unsupported_asset")
    rows.push({ symbol: "BTC", name: NAMES.BTC, qty: 0.25, price: 96_400, target: 0, supported: false,
      unsupportedReason: "Crypto is not supported by the paper equity/ETF simulator; fractional units cannot be rounded to whole shares." });
  return rows;
}

export type FieldError = { field: "fee" | "reserve"; message: string };
export type HoldingBlocker = { symbol: string; reason: "price_unavailable" | "price_loading" | "stale_price" | "unsupported_asset" | "snapshot_unavailable"; message: string };

/** Parse the fee exactly as typed; the raw text is never rewritten. */
export function parseFee(raw: string): { ok: true; bps: number } | { ok: false; error: FieldError } {
  const text = raw.trim();
  if (!text) return { ok: false, error: { field: "fee", message: "Enter a fee assumption from 0 to 100 basis points." } };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text))
    return { ok: false, error: { field: "fee", message: `“${raw}” is not a number of basis points. Use 0 to 100, with up to two decimals.` } };
  const bps = Number(text);
  if (bps > MAX_FEE_BPS)
    return { ok: false, error: { field: "fee", message: `${text} basis points is above the 100 basis-point maximum. Use 0 to 100.` } };
  return { ok: true, bps };
}

// Up to nine whole digits. Grouping is checked while the commas are still present, so "10,50" is refused, not read as 1050.
const reserveEntry = /^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/;

export function parseReserve(raw: string): { ok: true; usd: number } | { ok: false; error: FieldError } {
  const text = raw.trim();
  if (!reserveEntry.test(text))
    return { ok: false, error: { field: "reserve", message: "Enter the cash to keep after the rebalance in USD, from 0 to 999,999,999.99 (for example 0 or 5000). Use a period for decimals, and commas only to group digits in threes." } };
  return { ok: true, usd: Number(text.replaceAll(",", "")) };
}

export type ProposalRow = {
  symbol: string; name: string; price: number; qtyBefore: number; valueBefore: number; weightBefore: number;
  target: number; targetValue: number; exactShares: number; shares: number; side: "buy" | "sell" | "none";
  qtyAfter: number; valueAfter: number; weightAfter: number; drift: number; notional: number; fee: number;
};
export type Proposal = {
  ok: true; feeBps: number; reserve: number; currency: string; priceDate: string; condition: DataCondition;
  startCash: number; startHoldings: number; startTotal: number; rows: ProposalRow[];
  buys: number; sells: number; fees: number; endCash: number; endHoldings: number;
  cashTarget: number; cashWeightAfter: number; cashDrift: number; maxDrift: number; totalAbsDrift: number;
  reconciliation: { endCash: number; endHoldings: number; fees: number; sum: number; startTotal: number; difference: number; reconciles: boolean };
};
export type Blocked = {
  ok: false; fieldErrors: FieldError[]; holdingBlockers: HoldingBlocker[]; cashShortfall?: { endCash: number; reserve: number; buys: number; sells: number; fees: number };
};

/** Why cash blocks the proposal. Adds decimals only when both amounts would otherwise read the same. */
export function shortfallMessage({ endCash, reserve }: { endCash: number; reserve: number }) {
  const digits = [2, 4, 8].find(d => usd(endCash, d) !== usd(reserve, d)) ?? 8;
  return `Ending cash would be ${CURRENCY} ${usd(endCash, digits)}, below the ${CURRENCY} ${usd(reserve, digits)} you asked to keep.`;
}

/**
 * Whole-share rebalance toward target weights of the starting total, rounding each change toward zero, at frozen prices.
 * The implied cash target is 1 − Σ targets. Blocks (never guesses) on bad inputs, missing prices, unsupported assets
 * and insufficient cash, naming the field or holding.
 */
export function proposeRebalance(input: { fee: string; reserve: string; condition: DataCondition }): Proposal | Blocked {
  if (!DATA_CONDITIONS.some(condition => condition.id === input.condition)) return { ok: false, fieldErrors: [], holdingBlockers: [{ symbol: "Snapshot", reason: "snapshot_unavailable", message: "The requested snapshot is not supported. Choose one of the labelled fixture snapshots; no baseline was substituted." }] };
  const fee = parseFee(input.fee), reserve = parseReserve(input.reserve);
  const fieldErrors = [fee, reserve].flatMap(r => r.ok ? [] : [r.error]);
  const holdings = holdingsFor(input.condition);
  const holdingBlockers = holdings.flatMap((h): HoldingBlocker[] =>
    !h.supported ? [{ symbol: h.symbol, reason: "unsupported_asset", message: `${h.symbol}: ${h.unsupportedReason}` }]
    : input.condition === "stale_price" && h.symbol === "NVDA" ? [{ symbol: h.symbol, reason: "stale_price", message: "NVDA: this labelled quote is marked stale, so its order and the whole proposal are withheld. No refresh service is connected; choose the frozen priced fixture to continue the example." }]
    : input.condition === "prices_loading" && h.symbol === "NVDA" ? [{ symbol: h.symbol, reason: "price_loading", message: "NVDA: the quote is loading in this example. No zero price, order or whole-portfolio valuation is substituted." }]
    : h.price === null ? [{ symbol: h.symbol, reason: "price_unavailable",
        message: `${h.symbol}: no price in this snapshot. Its value, target and order cannot be calculated, so no proposal is made.` }]
    : []);
  if (!fee.ok || !reserve.ok || holdingBlockers.length) return { ok: false, fieldErrors, holdingBlockers };
  const priced = holdings as (PaperHolding & { price: number })[];
  const startCash = PF_01.cash;
  const startHoldings = priced.reduce((s, h) => s + h.qty * h.price, 0);
  const startTotal = startHoldings + startCash;
  const base = priced.map(h => {
    const valueBefore = h.qty * h.price, targetValue = startTotal * h.target;
    const exactShares = (targetValue - valueBefore) / h.price;
    const shares = Math.trunc(exactShares) || 0;
    const notional = shares * h.price;
    return { symbol: h.symbol, name: h.name, price: h.price, qtyBefore: h.qty, valueBefore, weightBefore: valueBefore / startTotal,
      target: h.target, targetValue, exactShares, shares, side: shares > 0 ? "buy" as const : shares < 0 ? "sell" as const : "none" as const,
      qtyAfter: h.qty + shares, valueAfter: (h.qty + shares) * h.price, notional, fee: Math.abs(notional) * fee.bps / 10_000 };
  });
  const fees = base.reduce((s, r) => s + r.fee, 0);
  const buys = base.reduce((s, r) => s + Math.max(0, r.notional), 0);
  const sells = base.reduce((s, r) => s + Math.max(0, -r.notional), 0);
  const endCash = startCash - buys + sells - fees;
  if (endCash < reserve.usd)
    return { ok: false, fieldErrors: [], holdingBlockers: [], cashShortfall: { endCash, reserve: reserve.usd, buys, sells, fees } };
  const endHoldings = base.reduce((s, r) => s + r.valueAfter, 0);
  const postValue = endHoldings + endCash; // = startTotal − fees
  const rows = base.map(r => ({ ...r, weightAfter: r.valueAfter / postValue, drift: r.valueAfter / postValue - r.target }));
  const cashTarget = 1 - priced.reduce((s, h) => s + h.target, 0);
  const cashWeightAfter = endCash / postValue;
  const sum = endCash + endHoldings + fees;
  const difference = sum - startTotal;
  return {
    ok: true, feeBps: fee.bps, reserve: reserve.usd, currency: CURRENCY, priceDate: PRICE_DATE, condition: input.condition,
    startCash, startHoldings, startTotal, rows, buys, sells, fees, endCash, endHoldings,
    cashTarget, cashWeightAfter, cashDrift: cashWeightAfter - cashTarget,
    maxDrift: Math.max(...rows.map(r => Math.abs(r.drift)), Math.abs(cashWeightAfter - cashTarget)),
    totalAbsDrift: rows.reduce((s, r) => s + Math.abs(r.drift), 0) + Math.abs(cashWeightAfter - cashTarget),
    reconciliation: { endCash, endHoldings, fees, sum, startTotal, difference, reconciles: Math.abs(difference) < 1e-6 },
  };
}

/** Stable short id for a proposal's exact content (FNV-1a over its orders, fee and inputs). */
export function proposalId(p: Proposal) {
  const text = JSON.stringify([p.condition, p.feeBps, p.reserve, p.priceDate, p.rows.map(r => [r.symbol, r.shares, r.price])]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return `PF01-${hash.toString(16).padStart(8, "0").toUpperCase()}`;
}

export type SimulatedReceipt = {
  receiptId: string; proposalId: string; label: "Simulated order receipt"; priceDate: string; currency: string; feeBps: number;
  orders: { symbol: string; side: "buy" | "sell"; qty: number; price: number; notional: number; fee: number; outcome: "simulated_fill" }[];
  unchanged: string[]; fees: number; endCash: number; startTotal: number; endHoldings: number;
};

/** Simulated submission: every order "fills" at its frozen price. No order, broker, account or message is involved. */
export function simulateOrders(p: Proposal): SimulatedReceipt {
  const id = proposalId(p);
  const traded = p.rows.filter(r => r.side !== "none");
  return {
    receiptId: `SIM-${id}`, proposalId: id, label: "Simulated order receipt", priceDate: p.priceDate, currency: p.currency, feeBps: p.feeBps,
    // Sells before buys, as the cash they release funds the buys.
    orders: [...traded.filter(r => r.side === "sell"), ...traded.filter(r => r.side === "buy")].map(r => ({
      symbol: r.symbol, side: r.side as "buy" | "sell", qty: Math.abs(r.shares), price: r.price, notional: Math.abs(r.notional), fee: r.fee,
      outcome: "simulated_fill" as const })),
    unchanged: p.rows.filter(r => r.side === "none").map(r => r.symbol),
    fees: p.fees, endCash: p.endCash, startTotal: p.startTotal, endHoldings: p.endHoldings,
  };
}
