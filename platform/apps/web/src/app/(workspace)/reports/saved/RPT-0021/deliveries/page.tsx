import { G08Screen } from "@/components/m8/g08-screen";
import { Shell } from "@/components/m8/shell";
import { g08Screen } from "@/lib/m8/g08-fixture";
export const metadata = { title: "Delivery history — GeFi" };

// Design source: G08-S08 (platform/docs/design/g01-g10/g08-reports.md). Delivery is held: no delivery service exists, so every row is a labelled demo fixture.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { state } = await searchParams;
  return <Shell project="Atlas Runway Plan" active="reports" crumbs={["Northwind Analytics", "Reports", "RPT-0021", "Deliveries"]} role="Analyst">
    <G08Screen screenKey="delivery" screen={g08Screen("delivery")} initialState={typeof state === "string" ? state : undefined} />
  </Shell>;
}
