import { HeldDecisionPage } from "@/components/m8/held-decision-page";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Licence terms and prices (held) — Marketplace — GeFi" };

// G07-S12 · Gated decision concept: no control here creates a licence or a charge.
export default async function LicenceTermsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = firstParam((await searchParams).state);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Licence terms (held)"]} role="Analyst">
      <HeldDecisionPage screen={g07Screen("licensing")} defs={g07Definitions("licensing")} requested={state} here="/marketplace/licences"
        nav="licensing" reason="Held: the owner decided on 24 December 2026 that the marketplace stays closed for 12 months. No price or licence terms are approved and no payment provider is connected, so nothing can be accepted, started or charged." />
    </Shell>
  );
}
