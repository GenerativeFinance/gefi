import { ProviderAdoption } from "@/components/m8/provider-adoption";
import { Shell } from "@/components/m8/shell";
import { firstParam, g07Definitions, g07Screen } from "@/lib/m8/g07-board";

export const metadata = { title: "Adoption and coverage — Datasets — GeFi" };

// G07-S10 · platform/docs/design/g01-g10/g07-marketplace.md. Provider usage figures are demo fixtures.
export default async function AdoptionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const state = firstParam(params.state);
  const initial = {
    dataset: firstParam(params.dataset) || "DS-0131@1",
    from: firstParam(params.from).slice(0, 10) || "2026-12-02",
    to: firstParam(params.to).slice(0, 10) || "2026-12-10",
  };
  return (
    <Shell active="data" crumbs={["Northwind Analytics", "Datasets", "Adoption and coverage"]} role="Data provider">
      <ProviderAdoption key={state} screen={g07Screen("adoption")} defs={g07Definitions("adoption")} requested={state} initial={initial} />
    </Shell>
  );
}
