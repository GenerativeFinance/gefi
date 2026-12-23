import { EntitlementLedger } from "@/components/m8/entitlement-ledger";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Your entitlements — Marketplace — GeFi" };

// G07-S09 · platform/docs/design/g01-g10/g07-marketplace.md
export default async function EntitlementsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const state = firstParam((await searchParams).state);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Your entitlements"]} role="Analyst">
      <EntitlementLedger key={state} screen={g07Screen("entitlements")} defs={g07Definitions("entitlements")} requested={state} />
    </Shell>
  );
}
