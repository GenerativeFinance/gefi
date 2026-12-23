import { ProviderStatement } from "@/components/m8/provider-statement";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Usage and revenue statement — Datasets — GeFi" };

// G07-S11 · platform/docs/design/g01-g10/g07-marketplace.md. Every amount is unavailable: no agreement, price or payout exists.
export default async function StatementPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const state = firstParam(params.state);
  const initial = { from: firstParam(params.from).slice(0, 10) || "2026-12-02", to: firstParam(params.to).slice(0, 10) || "2026-12-10" };
  return (
    <Shell active="data" crumbs={["Northwind Analytics", "Datasets", "Usage and revenue statement"]} role="Data provider">
      <ProviderStatement key={state} screen={g07Screen("statement")} defs={g07Definitions("statement")} requested={state} initial={initial} />
    </Shell>
  );
}
