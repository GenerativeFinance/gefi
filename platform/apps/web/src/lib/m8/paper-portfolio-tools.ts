// G04 · Investor paper portfolio (#107): drift per holding, drift-threshold and manual-override recalculations of the
// paper rebalance, sleeve weights for model allocations, and the watchlist list logic. Pure and deterministic.
// Everything runs on the frozen PF_01 fixture. Nothing reaches a broker, price feed, account or storage.
import { PF_01, usd } from "./fixtures.ts";
import { MONTH_END_CLOSES } from "./paper-portfolio-history.ts";
import { parseFee, parseReserve, proposeRebalance, type Proposal } from "./paper-rebalance.ts";

const start = () => {
  const holdings = PF_01.holdings.reduce((s, h) => s + h.qty * h.price, 0);
  return { holdings, cash: PF_01.cash, total: holdings + PF_01.cash };
};

/** Weight − target per holding and for cash (cash target = 1 − Σ targets), before any trade. Fractions, not points. */
export function currentDrift() {
  const { total, cash } = start();
  const rows = PF_01.holdings.map(h => { const weight = h.qty * h.price / total; return { symbol: h.symbol, value: h.qty * h.price, weight, target: h.target, drift: weight - h.target }; });
  const cashTarget = 1 - PF_01.holdings.reduce((s, h) => s + h.target, 0);
  const cashRow = { symbol: "Cash", value: cash, weight: cash / total, target: cashTarget, drift: cash / total - cashTarget };
  return { rows, cash: cashRow, total, totalAbsDrift: rows.reduce((s, r) => s + Math.abs(r.drift), 0) + Math.abs(cashRow.drift) };
}

/** Signed percentage points with a true minus, 2 decimals: 0.0240 → "+2.40", −0.0919 → "−9.19", ~0 → "0.00". */
export function formatPp(fraction: number, digits = 2): string {
  const text = Math.abs(fraction * 100).toFixed(digits);
  if (Number(text) === 0) return (0).toFixed(digits);
  return `${fraction > 0 ? "+" : "−"}${text}`;
}

export type RecalcRow = {
  symbol: string; price: number; qtyBefore: number; exact: number; proposed: number; change: number; qtyAfter: number; valueAfter: number;
  target: number; weightBefore: number; weightAfter: number; drift: number; fee: number; notional: number; source: "Proposal" | "Manual override" | "Left alone";
};
export type Recalc = {
  ok: true; feeBps: number; reserve: number; rows: RecalcRow[]; fees: number; buys: number; sells: number; endCash: number; endHoldings: number;
  cashWeightAfter: number; cashTarget: number; cashDrift: number; totalAbsDrift: number; orders: number;
  reconciliation: { sum: number; startTotal: number; reconciles: boolean };
};
export type RecalcRefused =
  | { ok: false; reason: "field"; field: "fee" | "reserve" | "band" | "chg" | "why" | "sym"; message: string }
  | { ok: false; reason: "oversell"; field: "chg"; message: string; held: number }
  | { ok: false; reason: "reserve"; field: "reserve"; message: string; endCash: number; reserve: number }
  | { ok: false; reason: "blocked"; field: null; message: string };

/** Apply explicit whole-share changes at the frozen prices and recompute fees, cash, weights and drift. */
export function recalculate(base: Proposal, changes: Record<string, number>, sources: Record<string, RecalcRow["source"]> = {}): Recalc | RecalcRefused {
  const s = start();
  const rows = base.rows.map(r => {
    const change = changes[r.symbol] ?? r.shares;
    if (r.qtyBefore + change < 0) return null;
    const notional = change * r.price;
    return { symbol: r.symbol, price: r.price, qtyBefore: r.qtyBefore, exact: r.exactShares, proposed: r.shares, change, qtyAfter: r.qtyBefore + change,
      valueAfter: (r.qtyBefore + change) * r.price, target: r.target, weightBefore: r.weightBefore, weightAfter: 0, drift: 0,
      fee: Math.abs(notional) * base.feeBps / 10_000, notional, source: sources[r.symbol] ?? "Proposal" as RecalcRow["source"] };
  });
  const bad = rows.findIndex(r => r === null);
  if (bad >= 0) { const r = base.rows[bad]; return { ok: false, reason: "oversell", field: "chg", held: r.qtyBefore, message: `You cannot sell more shares than are held (${r.symbol}: ${r.qtyBefore}).` }; }
  const list = rows as RecalcRow[];
  const fees = list.reduce((t, r) => t + r.fee, 0);
  const buys = list.reduce((t, r) => t + Math.max(0, r.notional), 0), sells = list.reduce((t, r) => t + Math.max(0, -r.notional), 0);
  const endCash = s.cash - buys + sells - fees;
  if (endCash < base.reserve) return { ok: false, reason: "reserve", field: "reserve", endCash, reserve: base.reserve,
    message: `Cash after would be ${usd(endCash, 4)}, below the ${usd(base.reserve, 2)} you asked to keep. The recalculation is refused; nothing was trimmed automatically.` };
  const endHoldings = list.reduce((t, r) => t + r.valueAfter, 0);
  const post = endHoldings + endCash;
  for (const r of list) { r.weightAfter = r.valueAfter / post; r.drift = r.weightAfter - r.target; }
  const cashTarget = 1 - list.reduce((t, r) => t + r.target, 0);
  const cashWeightAfter = endCash / post;
  const sum = endCash + endHoldings + fees;
  return { ok: true, feeBps: base.feeBps, reserve: base.reserve, rows: list, fees, buys, sells, endCash, endHoldings, cashWeightAfter, cashTarget,
    cashDrift: cashWeightAfter - cashTarget, totalAbsDrift: list.reduce((t, r) => t + Math.abs(r.drift), 0) + Math.abs(cashWeightAfter - cashTarget),
    orders: list.filter(r => r.change !== 0).length, reconciliation: { sum, startTotal: s.total, reconciles: Math.abs(sum - s.total) < 1e-6 } };
}

/** Parse the drift threshold in percentage points: 0 trades every holding, otherwise 0.01 to 20.00. */
export function parseBand(raw: string): { ok: true; pp: number } | { ok: false; message: string } {
  const text = raw.trim();
  if (!/^(20(\.0{1,2})?|1?[0-9](\.[0-9]{1,2})?)$/.test(text)) return { ok: false, message: "Enter 0 to trade every holding, or a threshold from 0.01 to 20.00." };
  return { ok: true, pp: Number(text) };
}

/** Drift preview with a one-off threshold: holdings whose drift now is under the threshold are left alone. */
export function previewWithBand(input: { fee: string; reserve: string; band: string }): Recalc | RecalcRefused {
  const fee = parseFee(input.fee);
  if (!fee.ok) return { ok: false, reason: "field", field: "fee", message: fee.error.message };
  const reserve = parseReserve(input.reserve);
  if (!reserve.ok) return { ok: false, reason: "field", field: "reserve", message: reserve.error.message };
  const band = parseBand(input.band);
  if (!band.ok) return { ok: false, reason: "field", field: "band", message: band.message };
  const base = proposeRebalance({ fee: input.fee, reserve: "0", condition: "complete" });
  if (!base.ok) return { ok: false, reason: "blocked", field: null, message: "The frozen PF-01 snapshot could not produce a proposal." };
  const changes: Record<string, number> = {}, sources: Record<string, RecalcRow["source"]> = {};
  for (const r of base.rows) if (band.pp > 0 && Math.abs(r.weightBefore - r.target) * 100 < band.pp) { changes[r.symbol] = 0; sources[r.symbol] = "Left alone"; }
  return recalculate({ ...base, reserve: reserve.usd }, changes, sources);
}

/** Parse a whole-share change; accepts a true minus or a hyphen. */
export function parseChange(raw: string): { ok: true; shares: number } | { ok: false; message: string } {
  const text = raw.trim();
  if (!/^[\u2212-]?[0-9]{1,4}$/.test(text)) return { ok: false, message: "Enter a whole number of shares with no decimals, for example −18, 0 or 5." };
  return { ok: true, shares: Number(text.replace("\u2212", "-")) || 0 };
}

/** Manual override of one holding's whole-share change on the 10 bps proposal. Refuses, never trims. */
export function applyOverride(input: { symbol: string; change: string; reason: string; fee?: string; reserve?: string }): Recalc | RecalcRefused {
  const base = proposeRebalance({ fee: input.fee ?? "10", reserve: "0", condition: "complete" });
  if (!base.ok) return { ok: false, reason: "blocked", field: null, message: "The frozen PF-01 snapshot could not produce a proposal." };
  if (!base.rows.some(r => r.symbol === input.symbol)) return { ok: false, reason: "field", field: "sym", message: "Choose one holding." };
  const change = parseChange(input.change);
  if (!change.ok) return { ok: false, reason: "field", field: "chg", message: change.message };
  if (!/^.{5,120}$/.test(input.reason.trim())) return { ok: false, reason: "field", field: "why", message: "Give a reason of 5 to 120 characters; it is shown on the review and the receipt." };
  const reserve = parseReserve(input.reserve ?? "0");
  if (!reserve.ok) return { ok: false, reason: "field", field: "reserve", message: reserve.error.message };
  const proposed = base.rows.find(r => r.symbol === input.symbol)!.shares;
  return recalculate({ ...base, reserve: reserve.usd }, { [input.symbol]: change.shares }, change.shares === proposed ? {} : { [input.symbol]: "Manual override" });
}

/** Stable ID for a recalculated proposal (FNV-1a over its orders); differs from the unmodified proposal's ID. */
export function recalcId(r: Recalc) {
  const text = JSON.stringify(["override", r.feeBps, r.reserve, r.rows.map(x => [x.symbol, x.change, x.price])]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return `PF01-${hash.toString(16).padStart(8, "0").toUpperCase()}`;
}

// ---------- Display rows (pinned to the design fixture by tests) ----------

const signedInt = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : "0");
const signed3 = (n: number) => `${n > 0 ? "+" : n < 0 ? "\u2212" : ""}${Math.abs(n).toFixed(3)}`;
const pct2 = (f: number) => `${(f * 100).toFixed(2)}%`;
const signedUsd = (n: number, digits: number) => { const t = usd(n, digits); return n > 0 && Number(t.replaceAll(",", "")) !== 0 ? `+${t}` : t; };

/** Drift preview table: Holding, Price, Shares before, Exact change, Whole-share change, Shares after, Weight before, Target, Weight after, Residual drift, Fee. */
export function driftTableRows(r: Recalc): string[][] {
  const s = start();
  const rows = r.rows.map(x => [x.symbol, usd(x.price, 2), String(x.qtyBefore), signed3(x.exact), signedInt(x.change), String(x.qtyAfter),
    pct2(x.weightBefore), `${Math.round(x.target * 100)}%`, pct2(x.weightAfter), formatPp(x.drift), usd(x.fee, 4)]);
  rows.push(["Cash", "\u2014", usd(s.cash, 2), "\u2014", signedUsd(r.endCash - s.cash, 4), usd(r.endCash, 4), pct2(s.cash / s.total),
    `${Math.round(r.cashTarget * 100)}%`, pct2(r.cashWeightAfter), formatPp(r.cashDrift), "\u2014"]);
  rows.push(["Total", "\u2014", usd(s.total, 2), "\u2014", "\u2014", `${usd(r.endHoldings + r.endCash, 4)} + fees ${usd(r.fees, 4)}`, "100.00%", "100%", "100.00%",
    `${(r.totalAbsDrift * 100).toFixed(2)} in total`, usd(r.fees, 4)]);
  return rows;
}

/** Manual override table: Holding, Proposed change, Your change, Shares after, Value after, Target, Weight after, Residual drift, Fee, Source. */
export function overrideTableRows(r: Recalc): string[][] {
  const s = start();
  const proposedCash = -r.rows.reduce((t, x) => t + x.proposed * x.price + Math.abs(x.proposed * x.price) * r.feeBps / 10_000, 0);
  const rows = r.rows.map(x => [x.symbol, signedInt(x.proposed), signedInt(x.change), String(x.qtyAfter), usd(x.valueAfter, 2), `${Math.round(x.target * 100)}%`,
    pct2(x.weightAfter), formatPp(x.drift), usd(x.fee, 4), x.source]);
  rows.push(["Cash", signedUsd(proposedCash, 4), signedUsd(r.endCash - s.cash, 4), "\u2014", usd(r.endCash, 4), `${Math.round(r.cashTarget * 100)}%`,
    pct2(r.cashWeightAfter), formatPp(r.cashDrift), "\u2014", "Result"]);
  rows.push(["Total", "\u2014", "\u2014", "\u2014", `${usd(r.endHoldings + r.endCash, 4)} + fees ${usd(r.fees, 4)}`, "100%", "100.00%",
    `${(r.totalAbsDrift * 100).toFixed(2)} in total`, usd(r.fees, 4), "\u2014"]);
  return rows;
}

/** Summary lines for a recalculated proposal (orders, fees, cash after, drift left, reconciliation). */
export function recalcSummary(r: Recalc): [string, string][] {
  const traded = r.rows.filter(x => x.change !== 0);
  const sells = traded.filter(x => x.change < 0).length, buys = traded.length - sells;
  const largest = [...r.rows.map(x => ({ s: x.symbol, d: x.drift })), { s: "cash", d: r.cashDrift }].sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
  const overridden = r.rows.filter(x => x.source === "Manual override");
  return [
    ["Override", overridden.length ? overridden.map(x => `${x.symbol}: ${signedInt(x.proposed)} → ${signedInt(x.change)} shares`).join("; ") : "None"],
    ["Orders", `${traded.length} (${sells} sell${sells === 1 ? "" : "s"}, ${buys} buy${buys === 1 ? "" : "s"})`],
    ["Fees", `USD ${usd(r.fees, 4)}`],
    ["Cash after", `USD ${usd(r.endCash, 4)} (${pct2(r.cashWeightAfter)}; target ${Math.round(r.cashTarget * 100)}%)`],
    ["Drift you are leaving", `${(r.totalAbsDrift * 100).toFixed(2)} pp in total · largest ${largest.s} ${formatPp(largest.d)} pp`],
    ["Reconciles", `${usd(r.endCash, 4)} + ${usd(r.endHoldings, 4)} + ${usd(r.fees, 4)} = ${usd(r.reconciliation.sum, 4)}`],
  ];
}

// ---------- Sleeves ----------

export const SLEEVES = [
  { id: "STR-04", name: "STR-04 momentum sleeve", symbols: ["MSFT", "AAPL", "NVDA", "GOOGL"] },
  { id: "CORE", name: "Core holdings", symbols: ["VTI", "BND"] },
] as const;

/** Sleeve target, value, weight now and drift from the frozen holdings; cash target is implied. */
export function sleeveWeights() {
  const { total, cash } = start();
  const rows = SLEEVES.map(s => {
    const hs = PF_01.holdings.filter(h => (s.symbols as readonly string[]).includes(h.symbol));
    const value = hs.reduce((t, h) => t + h.qty * h.price, 0), target = hs.reduce((t, h) => t + h.target, 0);
    return { id: s.id, name: s.name, symbols: s.symbols.join(", "), target, value, weight: value / total, drift: value / total - target };
  });
  const cashTarget = 1 - rows.reduce((t, r) => t + r.target, 0);
  return { rows, cash: { value: cash, weight: cash / total, target: cashTarget, drift: cash / total - cashTarget }, total };
}

// ---------- Watchlist ----------

export type PriceStatus = "Priced" | "Priced, no earlier close" | "Missing price" | "Marked stale" | "Unsupported";
export type Instrument = { symbol: string; name: string; status: PriceStatus; last: number | null; previous: number | null; time: string | null; note?: string };

const held = (symbol: string) => PF_01.holdings.find(h => h.symbol === symbol);
const priced = (symbol: string, name: string): Instrument =>
  ({ symbol, name, status: "Priced", last: held(symbol)!.price, previous: MONTH_END_CLOSES[symbol][3], time: "Nov 30, 2026 close" });

/** The supported instrument list (demo reference; no quote service). Prices are the frozen 30 Nov 2026 closes. */
export const INSTRUMENTS: readonly Instrument[] = [
  priced("NVDA", "NVIDIA"), priced("BND", "Vanguard Total Bond Market ETF"), priced("VTI", "Vanguard Total Stock Market ETF"),
  priced("MSFT", "Microsoft"), priced("AAPL", "Apple"), priced("GOOGL", "Alphabet Class A"),
  { symbol: "VXUS", name: "Vanguard Total International Stock ETF", status: "Priced, no earlier close", last: 64.2, previous: null, time: "Nov 30, 2026 close" },
  { symbol: "IEF", name: "iShares 7–10 Year Treasury Bond ETF", status: "Missing price", last: null, previous: null, time: null },
  { symbol: "SCHD", name: "Schwab U.S. Dividend Equity ETF", status: "Marked stale", last: 27.9, previous: null, time: "Nov 27, 2026 close" },
  { symbol: "BTC", name: "Bitcoin", status: "Unsupported", last: null, previous: null, time: null, note: "crypto is not supported by the paper equity/ETF simulator" },
  { symbol: "VEA", name: "Vanguard FTSE Developed Markets ETF", status: "Missing price", last: null, previous: null, time: null },
];

export type WatchEntry = { symbol: string; note: string };
export const EXAMPLE_WATCHLIST: readonly WatchEntry[] = [
  { symbol: "NVDA", note: "Largest single-stock drift" }, { symbol: "BND", note: "Bond sleeve under target" },
  { symbol: "VXUS", note: "" }, { symbol: "IEF", note: "" }, { symbol: "SCHD", note: "" }, { symbol: "BTC", note: "" },
];

/** Display values for one watchlist row. Unknown prices never read 0.00. */
export function watchRow(symbol: string, prices: "read" | "loading" | "unavailable" = "read") {
  const i = INSTRUMENTS.find(x => x.symbol === symbol)!;
  const h = held(symbol);
  const base = { symbol, name: i.name, inPf: h ? `${h.qty} shares` : "Not held", status: i.status === "Unsupported" ? `Unsupported — ${i.note}` : i.status };
  if (prices === "loading") return { ...base, last: "Loading", time: "—", change: "Not calculated" };
  if (prices === "unavailable") return { ...base, last: "Unavailable", time: "—", change: "Not calculated" };
  const last = i.status === "Missing price" ? "No price in this snapshot" : i.status === "Unsupported" ? "Not shown"
    : i.status === "Marked stale" ? `${i.last!.toFixed(2)} (stale, not used)` : i.last!.toFixed(2);
  let change = "Not calculated";
  if (i.status === "Priced" && i.previous !== null) {
    const d = i.last! - i.previous, pct = d / i.previous * 100;
    const sign = (n: number) => (Number(Math.abs(n).toFixed(2)) === 0 ? "" : n > 0 ? "+" : "\u2212");
    change = `${sign(d)}${Math.abs(d).toFixed(2)} (${sign(pct)}${Math.abs(pct).toFixed(2)}%)`;
  } else if (i.status === "Priced, no earlier close") change = "Unavailable — one observation";
  return { ...base, last, time: i.time ?? "—", change };
}

export type WatchAdd =
  | { ok: true; list: WatchEntry[]; symbol: string }
  | { ok: false; reason: "invalid"; field: "sym" | "note"; message: string }
  | { ok: false; reason: "unknown"; message: string }
  | { ok: false; reason: "duplicate"; symbol: string; message: string };

/** Validate then add at the top. Not recognised and duplicate entries add nothing; no look-alike is substituted. */
export function addToWatchlist(list: readonly WatchEntry[], rawSymbol: string, rawNote: string): WatchAdd {
  const text = rawSymbol.trim();
  if (!/^[A-Za-z]{1,5}$/.test(text)) return { ok: false, reason: "invalid", field: "sym", message: "Enter a symbol of 1 to 5 letters with no spaces or digits, for example VEA." };
  if (rawNote.length > 80) return { ok: false, reason: "invalid", field: "note", message: "Keep the note to 80 characters or fewer, or leave it empty." };
  const symbol = text.toUpperCase();
  if (list.some(e => e.symbol === symbol)) return { ok: false, reason: "duplicate", symbol, message: `${symbol} is already on your watchlist. No second row was created.` };
  if (!INSTRUMENTS.some(i => i.symbol === symbol)) return { ok: false, reason: "unknown", message: `“${text}” is not in the supported instrument list. Nothing was added and no look-alike symbol was substituted.` };
  return { ok: true, symbol, list: [{ symbol, note: rawNote.trim() }, ...list] };
}

export function removeFromWatchlist(list: readonly WatchEntry[], symbol: string) {
  const index = list.findIndex(e => e.symbol === symbol);
  if (index < 0) return { list: [...list], removed: null };
  return { list: list.filter(e => e.symbol !== symbol), removed: { entry: list[index], index } };
}

export function undoRemove(list: readonly WatchEntry[], removed: { entry: WatchEntry; index: number }) {
  if (list.some(e => e.symbol === removed.entry.symbol)) return [...list];
  const next = [...list]; next.splice(Math.min(removed.index, next.length), 0, removed.entry); return next;
}

/** Status counts for the summary: priced, missing, stale, unsupported. */
export function watchCounts(list: readonly WatchEntry[]) {
  const st = list.map(e => INSTRUMENTS.find(i => i.symbol === e.symbol)!.status);
  return { total: list.length, priced: st.filter(s => s.startsWith("Priced")).length, missing: st.filter(s => s === "Missing price").length,
    stale: st.filter(s => s === "Marked stale").length, unsupported: st.filter(s => s === "Unsupported").length };
}

export function matchesWatch(e: WatchEntry, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const i = INSTRUMENTS.find(x => x.symbol === e.symbol);
  return [e.symbol, i?.name ?? "", e.note].some(v => v.toLowerCase().includes(q));
}

