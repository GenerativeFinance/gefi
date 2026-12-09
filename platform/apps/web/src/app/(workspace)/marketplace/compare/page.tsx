import { MarketplaceVersionComparison } from "@/components/m8/marketplace-version-comparison";
import { Shell } from "@/components/m8/shell";
import { marketplaceComparison } from "@/lib/m8/marketplace-comparison";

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
  const { listing, pair } = marketplaceComparison(query);
  return (
    <Shell active="market" crumbs={["Northwind Analytics", "Marketplace", "Compare versions"]} role="Analyst">
      <MarketplaceVersionComparison
        key={query.toString()}
        listing={listing}
        first={pair?.first}
        second={pair?.second}
      />
    </Shell>
  );
}
