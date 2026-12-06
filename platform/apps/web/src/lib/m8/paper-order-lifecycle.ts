/** A bounded PF-01/BND teaching example, not an execution, reservation or account ledger. */
import { PF_01 } from "./fixtures.ts";
export type PaperOrderState = "pending" | "partial" | "filled" | "rejected" | "cancelled";
export const PAPER_ORDER_POLICY = { symbol: "BND", priceDate: "2026-11-30", price: "73.10 USD", feeBps: 10 } as const;
// PF-01 supplies two-decimal fixture prices. Conversion happens once; ledger identities use integers.
const cents = (value: number) => BigInt(Math.round(value * 100));
const START_CASH = cents(PF_01.cash) * 100n;
const START_HOLDINGS = PF_01.holdings.reduce((sum, h) => sum + BigInt(h.qty) * cents(h.price) * 100n, 0n);
const PRICE = 731_000n, FEE_PER_SHARE = 731n; // Pinned BND price and exact 10 bps, in USD × 10,000.

export function paperAmount(units: bigint) {
  const absolute = units < 0n ? -units : units;
  return `${units < 0n ? "−" : ""}${(absolute / 10_000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${(absolute % 10_000n).toString().padStart(4, "0")} USD`;
}

export function paperOrderExample(quantityText: string, state: PaperOrderState, cancelledAfterPartial = false) {
  if (!["pending", "partial", "filled", "rejected", "cancelled"].includes(state) || (cancelledAfterPartial && state !== "cancelled"))
    return { ok: false as const, error: "This paper lifecycle configuration is unavailable. Choose a supported state." };
  if (PF_01.holdings.find(h => h.symbol === "BND")?.price !== 73.10)
    return { ok: false as const, error: "The BND fixture no longer matches this pinned 73.10 USD example. Review its price policy before continuing." };
  const text = quantityText.trim();
  if (!/^[1-9][0-9]{0,3}$/.test(text)) return { ok: false as const, error: "Enter 1 to 9999 whole BND shares. Blank, zero, negative and fractional sizes cannot create this paper example." };
  const requested = BigInt(text);
  const requestedCost = requested * (PRICE + FEE_PER_SHARE);
  if (requestedCost > START_CASH) return { ok: false as const, error: `Insufficient paper cash: ${paperAmount(requestedCost)} including 10 bps fees is more than ${paperAmount(START_CASH)}. No example order or fill was created.` };
  if ((state === "partial" || cancelledAfterPartial) && requested < 2n)
    return { ok: false as const, error: "A partial-fill example needs at least 2 whole shares. Use a larger size or choose pending/full fill." };
  const filled = state === "filled" ? requested : state === "partial" || (state === "cancelled" && cancelledAfterPartial) ? requested * 2n / 3n : 0n;
  const remaining = state === "pending" || state === "partial" ? requested - filled : 0n;
  const cancelled = state === "cancelled" ? requested - filled : 0n;
  const rejected = state === "rejected" ? requested : 0n;
  const notional = filled * PRICE, fees = filled * FEE_PER_SHARE;
  const endCash = START_CASH - notional - fees, endHoldings = START_HOLDINGS + notional;
  return { ok: true as const, state, requested: Number(requested), filled: Number(filled), remaining: Number(remaining), cancelled: Number(cancelled), rejected: Number(rejected),
    notional, fees, startCash: START_CASH, startHoldings: START_HOLDINGS, startTotal: START_CASH + START_HOLDINGS,
    endCash, endHoldings, sum: endCash + endHoldings + fees,
    id: `EX-PF01-BND-${requested}-${state}${cancelledAfterPartial ? "-after-partial" : ""}` };
}
