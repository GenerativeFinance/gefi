import { AddressNotice } from "@/components/m8/address-notice";
import { validatePeriod } from "@/lib/m8/marketplace-board";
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
      <AddressNotice values={[
        { what: "dataset version", asked: params.dataset, known: ["DS-0131@1", "DS-0129@1"], shown: "DS-0131@1" },
        { what: "period", asked: params.from || params.to ? `${firstParam(params.from)} to ${firstParam(params.to)}` : undefined, known: () => validatePeriod(initial) === null, shown: "2 Dec to 10 Dec 2026" },
      ]} />
      <ProviderAdoption key={state} screen={g07Screen("adoption")} defs={g07Definitions("adoption")} requested={state} initial={initial} />
    </Shell>
  );
}
