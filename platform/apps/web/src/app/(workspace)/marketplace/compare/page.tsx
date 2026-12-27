import { AddressNotice } from "@/components/m8/address-notice";
import { MarketplaceVersionComparison } from "@/components/m8/marketplace-version-comparison";
import { Shell } from "@/components/m8/shell";
import { marketplaceComparison } from "@/lib/m8/marketplace-comparison";
import { g07Screen } from "@/lib/m8/g07-board";
import { LISTING } from "@/lib/m8/listing-publication";
import { MODELS } from "@/lib/m8/model-workspace";

export const metadata = { title: "Compare marketplace versions — GeFi" };

export default async function MarketplaceComparisonPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      query.append(key, entry);
    }
  }
  const { listing, pair, chosen } = marketplaceComparison(query);
  // G07-S03: a model other than the listed one has a single registered version in this workspace.
  const requested = MODELS.find((m) => m.id === query.get("model"));
  const single = requested && requested.id !== LISTING.model ? { id: requested.id, name: requested.name, version: requested.version } : undefined;
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Compare versions"]} role="Analyst">
      <AddressNotice values={[{ what: "model", asked: query.getAll("model"), known: MODELS.map((m) => m.id), shown: LISTING.model }]} />
      <MarketplaceVersionComparison
        listing={listing}
        first={pair?.first}
        second={pair?.second}
        chosen={chosen}
        screen={g07Screen("compare")}
        single={single}
        unavailable={query.get("state") === "unavailable"}
      />
    </Shell>
  );
}
