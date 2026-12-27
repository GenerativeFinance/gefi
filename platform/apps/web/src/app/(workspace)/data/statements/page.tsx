import { AddressNotice } from "@/components/m8/address-notice";
import { statementPeriodOk } from "@/lib/m8/marketplace-board";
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
      <AddressNotice values={[
        { what: "provider", asked: params.provider, known: ["PRV-0007"], shown: "PRV-0007" },
        { what: "statement for dataset version", asked: params.dataset, known: ["DS-0131@1"], shown: "DS-0131@1" },
        { what: "period", asked: params.from || params.to ? `${firstParam(params.from)} to ${firstParam(params.to)}` : undefined, known: () => statementPeriodOk(initial), shown: "2 Dec to 10 Dec 2026" },
      ]} />
      <ProviderStatement key={state} screen={g07Screen("statement")} defs={g07Definitions("statement")} requested={state} initial={initial} />
    </Shell>
  );
}
