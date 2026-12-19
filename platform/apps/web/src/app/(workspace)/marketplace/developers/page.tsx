import { MarketplaceDevelopers } from "@/components/m8/marketplace-developers";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Developers — Marketplace — GeFi" };

// G07-S04 · platform/docs/design/g01-g10/g07-marketplace.md
export default async function MarketplaceDevelopersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = firstParam((await searchParams).state);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Developers"]} role="Analyst">
      <MarketplaceDevelopers key={state} screen={g07Screen("developers")} defs={g07Definitions("developers")} requested={state} />
    </Shell>
  );
}
