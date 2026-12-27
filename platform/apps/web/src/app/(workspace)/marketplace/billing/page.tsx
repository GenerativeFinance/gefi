import { HeldDecisionPage } from "@/components/m8/held-decision-page";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Billing, subscriptions and payouts (held) — Marketplace — GeFi" };

// G07-S14 · Gated decision concept: GeFi charges nobody and pays nobody; no control here moves money.
export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = firstParam((await searchParams).state);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Billing and payouts (held)"]} role="Analyst">
      <HeldDecisionPage screen={g07Screen("billing")} defs={g07Definitions("billing")} requested={state} here="/marketplace/billing"
        nav="billing" reason="Held: the owner decided on 24 December 2026 that GeFi does not hold or move money and pays no creator rewards. No payout can be requested and nothing is charged or paid." />
    </Shell>
  );
}
