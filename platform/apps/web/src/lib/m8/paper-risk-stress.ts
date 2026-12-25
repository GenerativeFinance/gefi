// G04-S07 (#1545): what PF-01 would lose if its shares and its bond fund fell by amounts the reader types. Plain
// arithmetic on the frozen demo holdings: no scenario, probability, forecast, limit or model. Nothing is stored.
import { PF_01 } from "./fixtures.ts";
import { holdingsFor, parseReserve } from "./paper-rebalance.ts";

export type FallField = "shares" | "bond";
const FIELD_NAMES: Record<FallField, string> = { shares: "fall in shares", bond: "fall in the bond fund" };

/** A fall in percent, 0 to 100. Reads decimals and commas exactly as "Cash to keep" does, so "10,50" is refused. */
export function parseFall(raw: string, field: FallField): { ok: true; pct: number } | { ok: false; message: string } {
  if (!raw.trim()) return { ok: false, message: `Enter the ${FIELD_NAMES[field]}, from 0 to 100. Enter 0 for no fall.` };
  const read = parseReserve(raw);
  if (!read.ok) return { ok: false, message: `“${raw.trim()}” cannot be read as a percentage. Enter a number from 0 to 100 with up to two decimals and no % sign. Use a period for decimals, for example 10.50.` };
  if (read.usd > 100) return { ok: false, message: `${raw.trim()} is above 100. A holding cannot lose more than all of its value. Use 0 to 100.` };
  return { ok: true, pct: read.usd };
}

type Priced = { symbol: string; qty: number; price: number | null };
export type StressRow = { name: string; value: number; pct: number; loss: number; after: number };
export type StressResult = { ok: true; rows: StressRow[]; value: number; loss: number; after: number; share: number } | { ok: false; reason: string };

/** Loss per group and in total. Each group is rounded to the cent first, so the rows add up to the total. */
export function stressLoss(falls: Record<FallField, number>, holdings: readonly Priced[] = PF_01.holdings, cash = PF_01.cash): StressResult {
  const missing = holdings.filter(h => h.price === null).map(h => h.symbol);
  if (missing.length) return { ok: false, reason: `${missing.join(", ")} has no price, so the value that would fall is not known.` };
  const cents = (match: (h: Priced) => boolean) => Math.round(holdings.filter(match).reduce((s, h) => s + h.qty * h.price!, 0) * 100);
  const row = (name: string, value: number, pct: number): StressRow => {
    const loss = Math.round(value * Math.round(pct * 100) / 10_000);
    return { name, value: value / 100, pct, loss: loss / 100, after: (value - loss) / 100 };
  };
  const rows = [row("Shares (VTI and four stocks)", cents(h => h.symbol !== "BND"), falls.shares), row("Bond fund (BND)", cents(h => h.symbol === "BND"), falls.bond), row("Cash", Math.round(cash * 100), 0)];
  const total = (key: "value" | "loss" | "after") => Math.round(rows.reduce((s, r) => s + r[key] * 100, 0)) / 100;
  const value = total("value"), loss = total("loss");
  return { ok: true, rows, value, loss, after: total("after"), share: value === 0 ? 0 : loss / value };
}

/** The no-access reason. The page shows this alone: the form's labels would name what the account holds. */
export const STRESS_NO_ACCESS = "Your role in this project cannot read PF-01 risk, so nothing can be calculated.";

/** Why the calculation is off in one of the risk page's example states; null when PF-01's priced holdings apply. */
export function stressUnavailable(state: string): string | null {
  switch (state) {
    case "history": case "insufficient": case "short": case "offline": return null;
    case "missing": { const r = stressLoss({ shares: 0, bond: 0 }, holdingsFor("price_unavailable")); return r.ok ? null : r.reason; }
    case "flat": return "This example account holds only cash. It has no shares or bond fund to fall.";
    default: return STRESS_NO_ACCESS;
  }
}
